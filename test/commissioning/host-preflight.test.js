import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import { readFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectDatabaseUrl, runHostPreflight } from "../../src/commissioning/host-preflight.js";
const reportSchema = JSON.parse(await readFile(new URL("../../contracts/commissioning/v1/host-preflight-report.schema.json", import.meta.url), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: false });
const validateReport = ajv.compile(reportSchema);

test("database URL inspection accepts PostgreSQL URLs without exposing credentials", () => {
  const result = inspectDatabaseUrl("postgresql://medflow:do-not-print@db.internal:5432/hospital?sslmode=verify-full");
  assert.equal(result.configured, true);
  assert.equal(result.secureTransportRequested, true);
  assert.equal(result.remoteHost, true);
  assert.equal(JSON.stringify(result).includes("do-not-print"), false);
});

test("database URL inspection rejects non-PostgreSQL URLs and malformed values", () => {
  assert.throws(() => inspectDatabaseUrl("https://example.org"), /PostgreSQL/);
  assert.throws(() => inspectDatabaseUrl("postgres://"), /PostgreSQL/);
  assert.throws(() => inspectDatabaseUrl("postgres://user:secret@db:5432/hospital?password=leak"), /PostgreSQL/);
});

test("developer preflight is non-blocking when infrastructure has not been configured", async () => {
  const report = await runHostPreflight({
    env: {},
    platform: "linux",
    arch: "x64",
    nodeVersion: "22.0.0",
    totalMemoryBytes: 16 * 1024 ** 3,
    cpuCount: 8,
    uid: 1001
  });
  assert.equal(report.environment, "technical-preflight");
  assert.equal(report.overall_status, "conditional");
  assert.ok(report.checks.some(item => item.id === "config.database_url" && item.status === "warning"));
  assert.ok(report.checks.some(item => item.id === "config.oidc" && item.status === "warning"));
  assert.ok(report.checks.some(item => item.id === "database.runtime_role" && item.status === "skipped"));
});

test("production commissioning preflight blocks missing identity, database and storage configuration", async () => {
  const report = await runHostPreflight({
    env: {},
    platform: "linux",
    arch: "x64",
    nodeVersion: "22.0.0",
    totalMemoryBytes: 32 * 1024 ** 3,
    cpuCount: 16,
    uid: 1001,
    production: true,
    verifyDatabase: true
  });
  assert.equal(report.overall_status, "blocked");
  for (const id of ["config.database_url", "config.oidc", "config.identity_hmac",
    "MEDFLOW_DATA_DIR", "MEDFLOW_BACKUP_DIR", "database.runtime_role"]) {
    assert.ok(report.checks.some(item => item.id === id && item.status === "blocked"), id);
  }
});

test("directory checks verify writable storage and detect data/backup overlap", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-preflight-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const shared = join(root, "shared");
  await mkdir(shared);
  const report = await runHostPreflight({
    env: {
      MEDFLOW_DATA_DIR: shared,
      MEDFLOW_BACKUP_DIR: shared,
      MEDFLOW_DATABASE_URL: "postgres://safe-user:not-printed@localhost:5432/medflow",
      MEDFLOW_OIDC_ISSUER: "https://issuer.example.org/",
      MEDFLOW_OIDC_AUDIENCE: "medflow-core",
      MEDFLOW_OIDC_JWKS_URL: "https://issuer.example.org/.well-known/jwks.json",
      MEDFLOW_IDENTITY_HMAC_KEYS_JSON: "{\"v1\":\"<redacted>\"}",
      MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION: "v1"
    },
    platform: "linux",
    arch: "x64",
    nodeVersion: "22.0.0",
    totalMemoryBytes: 32 * 1024 ** 3,
    cpuCount: 16,
    uid: 1001
  });
  assert.ok(report.checks.some(item => item.id === "storage.separation" && item.status === "blocked"));
  assert.equal(JSON.stringify(report).includes("not-printed"), false);
  assert.equal(JSON.stringify(report).includes("<redacted>"), false);
});

test("preflight never treats a root Linux process as acceptable for production", async () => {
  const report = await runHostPreflight({
    env: {},
    platform: "linux",
    arch: "x64",
    nodeVersion: "22.0.0",
    totalMemoryBytes: 32 * 1024 ** 3,
    cpuCount: 16,
    uid: 0,
    production: true
  });
  assert.ok(report.checks.some(item => item.id === "runtime.privilege" && item.status === "blocked"));
});


test("preflight report conforms to the versioned commissioning report contract", async () => {
  const report = await runHostPreflight({ env: {} });
  assert.equal(validateReport(report), true, JSON.stringify(validateReport.errors));
});

test("PostgreSQL preflight verifies the restricted runtime role and forced RLS when CI provides a database", {
  skip: !process.env.MEDFLOW_DATABASE_URL ? "requires MEDFLOW_DATABASE_URL" : false
}, async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-preflight-db-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dataPath = join(root, "data");
  const backupPath = join(root, "backups");
  await Promise.all([mkdir(dataPath), mkdir(backupPath)]);
  const report = await runHostPreflight({
    env: {
      ...process.env,
      MEDFLOW_DATABASE_URL: process.env.MEDFLOW_DATABASE_URL,
      MEDFLOW_OIDC_ISSUER: "https://issuer.example.test/",
      MEDFLOW_OIDC_AUDIENCE: "medflow-test",
      MEDFLOW_OIDC_JWKS_URL: "https://issuer.example.test/.well-known/jwks.json",
      MEDFLOW_IDENTITY_HMAC_KEYS_JSON: JSON.stringify({ v1: "a".repeat(64) }),
      MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION: "v1",
      MEDFLOW_DATA_DIR: dataPath,
      MEDFLOW_BACKUP_DIR: backupPath
    },
    platform: "linux",
    arch: "x64",
    nodeVersion: "22.0.0",
    totalMemoryBytes: 32 * 1024 ** 3,
    cpuCount: 8,
    uid: 1001,
    verifyDatabase: true
  });
  const dbCheck = report.checks.find(item => item.id === "database.runtime_role");
  assert.equal(dbCheck.status, "pass", dbCheck.summary + " " + dbCheck.detail);
});
