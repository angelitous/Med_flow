import os from "node:os";
import path from "node:path";
import { access, stat, statfs } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { Client } from "pg";
import { createIdentifierKeyring } from "../patient-administration/identifier-tokenization.js";

const REQUIRED_OIDC = Object.freeze([
  "MEDFLOW_OIDC_ISSUER",
  "MEDFLOW_OIDC_AUDIENCE",
  "MEDFLOW_OIDC_JWKS_URL"
]);

const REQUIRED_RLS_TABLES = Object.freeze([
  ["patient_administration", "patients"],
  ["organization", "institution_profiles"],
  ["organization", "institution_profile_revisions"],
  ["audit", "access_events"]
]);

function add(checks, id, status, summary, detail = undefined) {
  checks.push({ id, status, summary, ...(detail ? { detail } : {}) });
}

function configured(env, name) {
  return typeof env[name] === "string" && env[name].trim().length > 0;
}

function boundedNumber(value, fallback, minimum, maximum) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new TypeError("Preflight threshold is outside its permitted range");
  }
  return parsed;
}

export function inspectDatabaseUrl(value) {
  if (typeof value !== "string" || value.length < 12 || value.length > 4096) {
    throw new TypeError("MEDFLOW_DATABASE_URL must be a valid PostgreSQL connection URL");
  }
  let url;
  try { url = new URL(value); }
  catch { throw new TypeError("MEDFLOW_DATABASE_URL must be an absolute PostgreSQL URL"); }
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !url.hostname || !url.pathname || url.pathname === "/" ||
      url.searchParams.has("password")) {
    throw new TypeError("MEDFLOW_DATABASE_URL must identify a PostgreSQL host and database");
  }
  return Object.freeze({
    configured: true,
    secureTransportRequested: url.searchParams.get("sslmode") === "require" ||
      url.searchParams.get("sslmode") === "verify-ca" ||
      url.searchParams.get("sslmode") === "verify-full",
    remoteHost: !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)
  });
}

async function inspectDirectory(env, variable, label, production, checks) {
  if (!configured(env, variable)) {
    add(checks, variable, production ? "blocked" : "warning",
      label + " is not configured.");
    return null;
  }

  const directory = path.resolve(env[variable]);
  try {
    const info = await stat(directory);
    if (!info.isDirectory()) {
      add(checks, variable, "blocked", label + " is not a directory.");
      return null;
    }
    await access(directory, fsConstants.R_OK | fsConstants.W_OK | fsConstants.X_OK);
    const capacity = await statfs(directory);
    const freeBytes = Number(capacity.bavail) * Number(capacity.bsize);
    const minFreeGb = boundedNumber(env.MEDFLOW_PREFLIGHT_MIN_FREE_GB, 10, 1, 10240);
    const freeGb = freeBytes / (1024 ** 3);
    add(checks, variable, freeGb >= minFreeGb ? "pass" : "warning",
      label + " exists and is readable/writable.",
      "Available space: " + freeGb.toFixed(1) + " GiB; configured warning threshold: " + minFreeGb + " GiB.");
    return { path: directory, device: info.dev, freeBytes };
  } catch {
    add(checks, variable, "blocked", label + " is absent or does not have read/write/search permission.");
    return null;
  }
}

async function inspectRuntimeDatabase(connectionString) {
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 3000,
    query_timeout: 5000,
    statement_timeout: 5000,
    application_name: "medflow-host-preflight"
  });
  try {
    await client.connect();
    const roleResult = await client.query(
      `SELECT current_user AS role_name,
              current_setting('server_version_num')::integer AS server_version_num,
              r.rolsuper, r.rolbypassrls, r.rolcanlogin,
              pg_has_role(current_user, 'medflow_app', 'member') AS app_role_member
         FROM pg_roles r
        WHERE r.rolname = current_user`
    );
    if (roleResult.rowCount !== 1) {
      return { ok: false, reason: "The database runtime role could not be verified." };
    }
    const role = roleResult.rows[0];
    const rlsResult = await client.query(
      `SELECT n.nspname AS schema_name, c.relname AS table_name,
              c.relrowsecurity AS row_security,
              c.relforcerowsecurity AS force_row_security
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE (n.nspname, c.relname) IN (
          ('patient_administration', 'patients'),
          ('organization', 'institution_profiles'),
          ('organization', 'institution_profile_revisions'),
          ('audit', 'access_events')
        )`
    );
    const tableStates = new Map(rlsResult.rows.map(row => [
      row.schema_name + "." + row.table_name, row
    ]));
    const missing = REQUIRED_RLS_TABLES
      .map(([schema, table]) => schema + "." + table)
      .filter(name => !tableStates.has(name) ||
        !tableStates.get(name).row_security || !tableStates.get(name).force_row_security);
    const safeRole = role.rolcanlogin && !role.rolsuper && !role.rolbypassrls &&
      role.app_role_member && Number(role.server_version_num) >= 160000;
    return {
      ok: safeRole && missing.length === 0,
      roleSafe: safeRole,
      missingRls: missing,
      serverMajor: Math.floor(Number(role.server_version_num) / 10000)
    };
  } finally {
    await client.end().catch(() => {});
  }
}

export async function runHostPreflight({
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  nodeVersion = process.versions.node,
  totalMemoryBytes = os.totalmem(),
  cpuCount = os.availableParallelism ? os.availableParallelism() : os.cpus().length,
  uid = typeof process.getuid === "function" ? process.getuid() : null,
  production = false,
  verifyDatabase = false
} = {}) {
  const checks = [];
  const nodeMajor = Number(String(nodeVersion).split(".")[0]);

  add(checks, "runtime.node", nodeMajor >= 20 ? "pass" : "blocked",
    nodeMajor >= 20 ? "Node.js runtime is supported." : "Node.js 20 or later is required.",
    "Detected version: " + nodeVersion + "; Node.js 22 is the deployment baseline.");
  add(checks, "runtime.architecture", ["x64", "arm64"].includes(arch) ? "pass" : "blocked",
    ["x64", "arm64"].includes(arch) ? "CPU architecture is supported." : "Only x64 and arm64 are supported.",
    "Detected architecture: " + arch + ".");
  add(checks, "runtime.operating_system", platform === "linux" ? "pass" : "warning",
    platform === "linux" ? "Linux host detected." : "Linux is the reference on-premises deployment platform.",
    "Detected platform: " + platform + ".");
  add(checks, "runtime.cpu", cpuCount >= 4 ? "pass" : "warning",
    cpuCount >= 4 ? "CPU count meets the provisional planning threshold." : "CPU count is below the provisional planning threshold.",
    "Logical CPU count: " + cpuCount + "; initial planning threshold: 4. This threshold is not a capacity guarantee.");
  const memoryGb = totalMemoryBytes / (1024 ** 3);
  add(checks, "runtime.memory", memoryGb >= 8 ? "pass" : "warning",
    memoryGb >= 8 ? "Memory meets the provisional planning threshold." : "Memory is below the provisional planning threshold.",
    "Detected RAM: " + memoryGb.toFixed(1) + " GiB; initial planning threshold: 8 GiB. Workload sizing requires measurement.");
  add(checks, "runtime.privilege", uid === null ? "warning" : uid === 0
    ? (production ? "blocked" : "warning") : "pass",
    uid === null ? "Process identity could not be inspected on this platform." :
      uid === 0 ? "MEDFLOW is running as root." : "MEDFLOW is not running as root.",
    "Production application processes must use a dedicated unprivileged operating-system identity.");

  const databaseConfigured = configured(env, "MEDFLOW_DATABASE_URL");
  if (!databaseConfigured) {
    add(checks, "config.database_url", production ? "blocked" : "warning",
      "MEDFLOW_DATABASE_URL is not configured.");
  } else {
    try {
      const info = inspectDatabaseUrl(env.MEDFLOW_DATABASE_URL);
      add(checks, "config.database_url", "pass", "PostgreSQL connection URL is structurally valid.",
        info.remoteHost && !info.secureTransportRequested
          ? "Remote database URL does not request TLS through sslmode. Confirm the connection's effective TLS configuration."
          : "Connection details and credentials are not included in this report.");
      if (info.remoteHost && !info.secureTransportRequested) {
        add(checks, "security.database_transport", production ? "blocked" : "warning",
          "Remote PostgreSQL URL does not declare sslmode=require, verify-ca or verify-full.");
      }
    } catch {
      add(checks, "config.database_url", "blocked",
        "MEDFLOW_DATABASE_URL is not a valid PostgreSQL connection URL. Its value was not logged.");
    }
  }

  const configuredOidc = REQUIRED_OIDC.filter(name => configured(env, name));
  if (configuredOidc.length === 0) {
    add(checks, "config.oidc", production ? "blocked" : "warning",
      "Institutional OIDC is not configured.");
  } else if (configuredOidc.length !== REQUIRED_OIDC.length) {
    add(checks, "config.oidc", "blocked",
      "Institutional OIDC configuration is partial.",
      "Missing variables: " + REQUIRED_OIDC.filter(name => !configured(env, name)).join(", ") + ".");
  } else {
    try {
      for (const variable of ["MEDFLOW_OIDC_ISSUER", "MEDFLOW_OIDC_JWKS_URL"]) {
        const url = new URL(env[variable]);
        if (url.protocol !== "https:" || url.username || url.password || url.hash) {
          throw new Error("invalid OIDC endpoint");
        }
      }
      if (env.MEDFLOW_OIDC_AUDIENCE.length > 512) throw new Error("invalid OIDC audience");
      add(checks, "config.oidc", "pass",
        "Institutional OIDC endpoint URLs are HTTPS and the audience is present.",
        "Reachability, issuer metadata, token issuance, key rotation and revocation are not validated by this host check.");
    } catch {
      add(checks, "config.oidc", "blocked",
        "Institutional OIDC configuration contains an invalid issuer, audience or JWKS endpoint. Values were not logged.");
    }
  }

  const hmacConfigured = configured(env, "MEDFLOW_IDENTITY_HMAC_KEYS_JSON") &&
    configured(env, "MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION");
  if (!hmacConfigured) {
    add(checks, "config.identity_hmac", production ? "blocked" : "warning",
      "Identity HMAC key configuration is incomplete.",
      "Secret values are never included in the report.");
  } else {
    try {
      createIdentifierKeyring({
        keys: JSON.parse(env.MEDFLOW_IDENTITY_HMAC_KEYS_JSON),
        activeVersion: env.MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION
      });
      add(checks, "config.identity_hmac", "pass",
        "Institutional identity tokenization keyring has a valid structure.",
        "Secret values are never included in the report.");
    } catch {
      add(checks, "config.identity_hmac", "blocked",
        "Institutional identity tokenization keyring is invalid. Secret values were not logged.");
    }
  }

  const data = await inspectDirectory(env, "MEDFLOW_DATA_DIR", "Institutional data directory", production, checks);
  const backups = await inspectDirectory(env, "MEDFLOW_BACKUP_DIR", "Institutional backup directory", production, checks);

  if (data && backups) {
    const overlap = data.path === backups.path ||
      data.path.startsWith(backups.path + path.sep) ||
      backups.path.startsWith(data.path + path.sep);
    add(checks, "storage.separation", overlap ? "blocked" : data.device === backups.device
      ? "warning" : "pass",
      overlap ? "Data and backup directories overlap." :
        data.device === backups.device ? "Data and backup directories are on the same filesystem." :
          "Data and backup directories are on different filesystems.",
      "A separate directory is not proof of an independent backup failure domain.");
  }

  if (verifyDatabase) {
    if (!databaseConfigured) {
      add(checks, "database.runtime_role", "blocked", "Database verification was requested but MEDFLOW_DATABASE_URL is absent.");
    } else {
      try {
        const result = await inspectRuntimeDatabase(env.MEDFLOW_DATABASE_URL);
        if (!result.ok) {
          add(checks, "database.runtime_role", "blocked",
            "PostgreSQL runtime role or row-level security controls failed verification.",
            JSON.stringify({ role_safe: result.roleSafe, tables_missing_forced_rls: result.missingRls }));
        } else {
          add(checks, "database.runtime_role", "pass",
            "PostgreSQL runtime role is unprivileged, inherits medflow_app, and required tables enforce RLS.",
            "PostgreSQL major version: " + result.serverMajor + ".");
        }
      } catch {
        add(checks, "database.runtime_role", "blocked",
          "PostgreSQL runtime connection or privilege verification failed. Connection details were not logged.");
      }
    }
  } else {
    add(checks, "database.runtime_role", "skipped",
      "Database privileges were not probed. Re-run with --verify-database to test the runtime connection.");
  }

  const blocked = checks.filter(item => item.status === "blocked").length;
  const warnings = checks.filter(item => item.status === "warning").length;
  const skipped = checks.filter(item => item.status === "skipped").length;
  return Object.freeze({
    schema_version: "medflow.host-preflight.v1",
    inspected_at: new Date().toISOString(),
    environment: production ? "production-commissioning" : "technical-preflight",
    overall_status: blocked ? "blocked" : warnings || skipped ? "conditional" : "technical_checks_passed",
    counts: { passed: checks.filter(item => item.status === "pass").length, warnings, blocked, skipped },
    checks,
    limitations: [
      "This is a read-only host and configuration preflight, not a production certification or commissioning approval.",
      "It does not run migrations, provision users, change firewall rules, scan networks, activate integrations or modify hospital records.",
      "It does not prove backup recoverability, object-store durability, clock synchronization, TLS certificate trust, clinical safety, regulatory compliance or workload capacity.",
      "Provisional CPU, RAM and free-space thresholds are planning guardrails, not validated sizing specifications."
    ]
  });
}
