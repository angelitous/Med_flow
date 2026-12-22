#!/usr/bin/env node
import { lstat, realpath } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createPostgresPool } from "../src/infrastructure/postgres/pool.js";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import { createOidcAccessTokenVerifier } from "../src/infrastructure/identity/oidc-access-token.js";
import { createFileBackedMtlsCredentialProvider, createMtlsFhirTransport } from "../src/integration/partner-sandbox/mtls-transport.js";
import { createPartnerSandboxWorkerSupervisor, parsePartnerWorkerScopes } from "../src/integration/partner-sandbox/worker-supervisor.js";

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function trustedModulePath(filePath) {
  if (typeof filePath !== "string" || !isAbsolute(filePath)) {
    throw fail("WORKER_PORTS_MODULE_INVALID", "MEDFLOW_PARTNER_WORKER_PORTS_MODULE_FILE must be an absolute file path");
  }
  const absolute = resolve(filePath);
  const info = await lstat(absolute).catch(() => null);
  if (!info?.isFile() || info.isSymbolicLink() || info.size < 1 || info.size > 256 * 1024 ||
      (info.mode & 0o022) !== 0) {
    throw fail("WORKER_PORTS_MODULE_UNSAFE", "The partner ports module must be a small, regular, non-group/world-writable file");
  }
  const actual = await realpath(absolute);
  if (actual !== absolute) throw fail("WORKER_PORTS_MODULE_UNSAFE", "The partner ports module cannot resolve through a symbolic link");

  let parent = dirname(absolute);
  while (true) {
    const directory = await lstat(parent).catch(() => null);
    if (!directory?.isDirectory() || directory.isSymbolicLink() || (directory.mode & 0o022) !== 0) {
      throw fail("WORKER_PORTS_MODULE_UNSAFE", "Parent directories of the partner ports module must be real and non-writable by group/other");
    }
    const next = dirname(parent);
    if (next === parent) break;
    parent = next;
  }
  if (!absolute.endsWith(".mjs")) {
    throw fail("WORKER_PORTS_MODULE_INVALID", "The institutional partner ports module must use the .mjs extension");
  }
  return actual;
}

await loadFileSecrets(process.env);

const required = [
  "MEDFLOW_DATABASE_URL",
  "MEDFLOW_OIDC_ISSUER",
  "MEDFLOW_OIDC_AUDIENCE",
  "MEDFLOW_OIDC_JWKS_URL",
  "MEDFLOW_PARTNER_WORKER_ACCESS_TOKEN_FILE",
  "MEDFLOW_PARTNER_WORKER_SCOPES_JSON",
  "MEDFLOW_PARTNER_WORKER_PORTS_MODULE_FILE",
  "MEDFLOW_PARTNER_MTLS_SECRET_ROOT"
];
const missing = required.filter(name => typeof process.env[name] !== "string" || !process.env[name].trim());
if (missing.length) throw fail("WORKER_CONFIGURATION_MISSING", "Missing required institutional worker configuration: " + missing.join(", "));

const scopes = parsePartnerWorkerScopes(process.env.MEDFLOW_PARTNER_WORKER_SCOPES_JSON);
const verifyAccessToken = createOidcAccessTokenVerifier({
  issuer: process.env.MEDFLOW_OIDC_ISSUER,
  audience: process.env.MEDFLOW_OIDC_AUDIENCE,
  jwksUrl: process.env.MEDFLOW_OIDC_JWKS_URL,
  maxTokenLifetimeSeconds: 600
});
const modulePath = await trustedModulePath(process.env.MEDFLOW_PARTNER_WORKER_PORTS_MODULE_FILE);
const institutionalModule = await import(pathToFileURL(modulePath).href);
if (typeof institutionalModule.createPartnerSandboxPorts !== "function") {
  throw fail("WORKER_PORTS_MODULE_INVALID", "The institutional ports module must export createPartnerSandboxPorts()");
}

const pool = createPostgresPool(process.env, { applicationName: "medflow-partner-sandbox-worker" });
let supervisor;
let stopping = false;
let shutdownPromise = null;

try {
  const institutionalPorts = await institutionalModule.createPartnerSandboxPorts({
    pool,
    env: process.env,
    scopes
  });
  if (!institutionalPorts || typeof institutionalPorts !== "object" ||
      typeof institutionalPorts.resourceReferenceStore?.resolve !== "function" ||
      typeof institutionalPorts.resolveEncounter !== "function" ||
      typeof institutionalPorts.resolveLocation !== "function" ||
      typeof institutionalPorts.networkPolicy?.resolveAllowedCidrs !== "function") {
    throw fail("WORKER_PORTS_MODULE_INVALID", "The institutional ports module must provide protected references, trusted crosswalks and facility-scoped egress CIDR policy");
  }

  const credentialProvider = createFileBackedMtlsCredentialProvider({
    rootDirectory: process.env.MEDFLOW_PARTNER_MTLS_SECRET_ROOT
  });
  const transportProvider = {
    async getTransport({ connector, profile }) {
      return createMtlsFhirTransport({
        connector,
        profile,
        credentialProvider,
        networkPolicy: institutionalPorts.networkPolicy
      });
    }
  };

  supervisor = createPartnerSandboxWorkerSupervisor({
    pool,
    scopes,
    tokenFile: process.env.MEDFLOW_PARTNER_WORKER_ACCESS_TOKEN_FILE,
    verifyAccessToken,
    ports: institutionalPorts,
    transportProvider,
    intervalMs: Number(process.env.MEDFLOW_PARTNER_WORKER_INTERVAL_MS || 15000),
    healthPort: Number(process.env.MEDFLOW_PARTNER_WORKER_HEALTH_PORT || 4190),
    batchLimit: Number(process.env.MEDFLOW_PARTNER_WORKER_BATCH_LIMIT || 4),
    leaseSeconds: Number(process.env.MEDFLOW_PARTNER_WORKER_LEASE_SECONDS || 120),
    concurrency: Number(process.env.MEDFLOW_PARTNER_WORKER_CONCURRENCY || 2)
  });

  const shutdown = () => {
    if (shutdownPromise) return shutdownPromise;
    stopping = true;
    shutdownPromise = (async () => {
      await supervisor.stop();
      await pool.end();
      process.stdout.write(JSON.stringify({ event: "partner_worker_process_stopped" }) + "\n");
    })();
    return shutdownPromise;
  };

  process.once("SIGTERM", () => { void shutdown(); });
  process.once("SIGINT", () => { void shutdown(); });
  await supervisor.start();
  process.stdout.write(JSON.stringify({ event: "partner_worker_process_started" }) + "\n");

  while (!stopping) {
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  await shutdown();
} catch (error) {
  if (supervisor) await supervisor.stop().catch(() => {});
  await pool.end().catch(() => {});
  const code = typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code : "WORKER_STARTUP_FAILED";
  process.stderr.write(JSON.stringify({ event: "partner_worker_startup_blocked", errorCode: code }) + "\n");
  process.exitCode = 1;
}
