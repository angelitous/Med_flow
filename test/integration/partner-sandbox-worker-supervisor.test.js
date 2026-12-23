import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, chmod, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import {
  createPartnerSandboxWorkerSupervisor,
  parsePartnerWorkerScopes,
  readPartnerWorkerAccessTokenFile
} from "../../src/integration/partner-sandbox/worker-supervisor.js";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const FACILITY_A = "22222222-2222-4222-8222-222222222222";
const TENANT_B = "33333333-3333-4333-8333-333333333333";
const FACILITY_B = "44444444-4444-4444-8444-444444444444";
const b64urlJson = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const SYNTHETIC_ACCESS_TOKEN = [
  b64urlJson({ alg: "RS256", typ: "at+jwt" }),
  b64urlJson({ sub: "worker" }),
  Buffer.from("synthetic-test-signature").toString("base64url")
].join(".");

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

async function waitFor(predicate, timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for supervisor test condition");
}

test("worker scope parser accepts only explicit unique tenant/facility pairs", () => {
  const scopes = parsePartnerWorkerScopes(JSON.stringify([
    { tenantId: TENANT_A, facilityId: FACILITY_A },
    { tenantId: TENANT_B, facilityId: FACILITY_B }
  ]));
  assert.equal(scopes.length, 2);
  assert.throws(
    () => parsePartnerWorkerScopes(JSON.stringify([{ tenantId: TENANT_A, facilityId: FACILITY_A, role: "admin" }])),
    error => error.code === "WORKER_SCOPES_INVALID"
  );
  assert.throws(
    () => parsePartnerWorkerScopes(JSON.stringify([
      { tenantId: TENANT_A, facilityId: FACILITY_A },
      { tenantId: TENANT_A.toUpperCase(), facilityId: FACILITY_A }
    ])),
    error => error.code === "WORKER_SCOPES_DUPLICATE"
  );
  assert.throws(() => parsePartnerWorkerScopes("[]"), error => error.code === "WORKER_SCOPES_INVALID");
});

test("worker token reader rejects symlinks, broad permissions and malformed bearer files", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-worker-token-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tokenPath = join(root, "worker.token");
  await writeFile(tokenPath, SYNTHETIC_ACCESS_TOKEN + "\n");
  await chmod(tokenPath, 0o400);
  assert.equal(await readPartnerWorkerAccessTokenFile(tokenPath), SYNTHETIC_ACCESS_TOKEN);

  await chmod(tokenPath, 0o644);
  await assert.rejects(
    () => readPartnerWorkerAccessTokenFile(tokenPath),
    error => error.code === "WORKER_TOKEN_FILE_UNSAFE"
  );
  await chmod(tokenPath, 0o400);
  const symlinkPath = join(root, "worker-link.token");
  await symlink(tokenPath, symlinkPath);
  await assert.rejects(
    () => readPartnerWorkerAccessTokenFile(symlinkPath),
    error => error.code === "WORKER_TOKEN_FILE_UNSAFE"
  );
  await chmod(tokenPath, 0o600);
  await writeFile(tokenPath, "not-a-valid-header.not-a-valid-payload.not-a-valid-signature");
  await chmod(tokenPath, 0o400);
  await assert.rejects(
    () => readPartnerWorkerAccessTokenFile(tokenPath),
    error => error.code === "WORKER_TOKEN_INVALID"
  );
});

test("supervisor verifies one service token and runs only explicitly configured facility scopes serially", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-worker-supervisor-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tokenFile = join(root, "worker.token");
  await writeFile(tokenFile, SYNTHETIC_ACCESS_TOKEN);
  await chmod(tokenFile, 0o400);
  const healthPort = await freePort();
  const calls = [];
  let active = 0;
  let maxActive = 0;
  const scopes = [
    { tenantId: TENANT_A, facilityId: FACILITY_A },
    { tenantId: TENANT_B, facilityId: FACILITY_B }
  ];
  const supervisor = createPartnerSandboxWorkerSupervisor({
    pool: { connect() {} },
    scopes,
    tokenFile,
    verifyAccessToken: async token => {
      assert.equal(token, SYNTHETIC_ACCESS_TOKEN);
      return {
        issuer: "https://identity.medflow.test/",
        subject: "partner-worker",
        tokenJti: "worker-token-123",
        expiresAt: Date.now() / 1000 + 300
      };
    },
    ports: {
      resourceReferenceStore: { resolve: async () => "enc-synthetic" },
      resolveEncounter: async () => ({ aggregateId: "55555555-5555-4555-8555-555555555555" }),
      resolveLocation: async () => ({ locationId: "66666666-6666-4666-8666-666666666666" })
    },
    transportProvider: { getTransport: async () => ({}) },
    resolveContext: async input => {
      assert.equal(input.purposeCode, "operations");
      assert.equal(input.permissionCode, "integration.partner.sandbox.process");
      return {
        tenantId: input.tenantId,
        facilityId: input.facilityId,
        purposeCode: input.purposeCode,
        permissionCode: input.permissionCode
      };
    },
    runBatch: async (_pool, context) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      calls.push(context.facilityId);
      await new Promise(resolve => setTimeout(resolve, 20));
      active -= 1;
      return {
        claimed: 2, scheduled: 2, retryScheduled: 0,
        quarantined: 0, workerErrors: 0
      };
    },
    intervalMs: 5000,
    healthPort,
    batchLimit: 4,
    leaseSeconds: 90,
    concurrency: 2,
    onLog: () => {}
  });

  t.after(() => supervisor.stop());
  await supervisor.start();
  await waitFor(() => supervisor.state.completedCycles >= 1);
  assert.deepEqual(calls.slice(0, 2), [FACILITY_A, FACILITY_B]);
  assert.equal(maxActive, 1);
  assert.equal(supervisor.state.lastErrorCode, null);
  const health = await fetch("http://127.0.0.1:" + healthPort + "/healthz");
  const ready = await fetch("http://127.0.0.1:" + healthPort + "/readyz");
  assert.equal(health.status, 200);
  assert.equal(ready.status, 200);
  const readyBody = await ready.json();
  assert.equal(readyBody.status, "ready");
  assert.equal(readyBody.completedCycles, 1);

  await supervisor.stop();
  assert.equal(supervisor.state.stopping, true);
  await assert.rejects(() => fetch("http://127.0.0.1:" + healthPort + "/healthz"));
});

test("supervisor isolates one tenant/facility authorization failure from healthy scopes", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-worker-isolated-scope-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tokenFile = join(root, "worker.token");
  await writeFile(tokenFile, SYNTHETIC_ACCESS_TOKEN);
  await chmod(tokenFile, 0o400);
  const healthPort = await freePort();
  const batchCalls = [];
  const supervisor = createPartnerSandboxWorkerSupervisor({
    pool: { connect() {} },
    scopes: [
      { tenantId: TENANT_A, facilityId: FACILITY_A },
      { tenantId: TENANT_B, facilityId: FACILITY_B }
    ],
    tokenFile,
    verifyAccessToken: async () => ({
      issuer: "https://identity.medflow.test/",
      subject: "partner-worker",
      tokenJti: "worker-token-123",
      expiresAt: Date.now() / 1000 + 300
    }),
    ports: {
      resourceReferenceStore: { resolve: async () => "enc-synthetic" },
      resolveEncounter: async () => ({ aggregateId: "55555555-5555-4555-8555-555555555555" }),
      resolveLocation: async () => ({ locationId: "66666666-6666-4666-8666-666666666666" })
    },
    transportProvider: { getTransport: async () => ({}) },
    resolveContext: async input => {
      if (input.facilityId === FACILITY_A) {
        const error = new Error("scope A authorization denied");
        error.code = "AUTHORIZATION_DENIED";
        throw error;
      }
      return {
        tenantId: input.tenantId,
        facilityId: input.facilityId,
        purposeCode: input.purposeCode,
        permissionCode: input.permissionCode
      };
    },
    runBatch: async (_pool, context) => {
      batchCalls.push(context.facilityId);
      return { claimed: 0, scheduled: 0, retryScheduled: 0, quarantined: 0, workerErrors: 0 };
    },
    intervalMs: 5000,
    healthPort,
    batchLimit: 4,
    leaseSeconds: 90,
    concurrency: 2,
    onLog: () => {}
  });
  t.after(() => supervisor.stop());
  await supervisor.start();
  await waitFor(() => supervisor.state.completedCycles >= 1);
  assert.deepEqual(batchCalls, [FACILITY_B]);
  assert.equal(supervisor.state.failedScopes, 1);
  assert.equal(supervisor.state.successfulScopes, 1);
  assert.equal(supervisor.state.openCircuitScopes, 1);
  assert.equal(supervisor.state.lastErrorCode, "AUTHORIZATION_DENIED");
  const ready = await fetch("http://127.0.0.1:" + healthPort + "/readyz");
  assert.equal(ready.status, 200);
  const payload = await ready.json();
  assert.equal(payload.status, "degraded");
  assert.equal(payload.failedScopes, 1);
  await supervisor.stop();
});

test("supervisor propagates shutdown to an active scoped batch before closing", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-worker-shutdown-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tokenFile = join(root, "worker.token");
  await writeFile(tokenFile, SYNTHETIC_ACCESS_TOKEN);
  await chmod(tokenFile, 0o400);
  const healthPort = await freePort();
  let batchStarted = false;
  let observedAbort = false;
  const supervisor = createPartnerSandboxWorkerSupervisor({
    pool: { connect() {} },
    scopes: [{ tenantId: TENANT_A, facilityId: FACILITY_A }],
    tokenFile,
    verifyAccessToken: async () => ({
      issuer: "https://identity.medflow.test/",
      subject: "partner-worker",
      tokenJti: "worker-token-123",
      expiresAt: Date.now() / 1000 + 300
    }),
    ports: {
      resourceReferenceStore: { resolve: async () => "enc-synthetic" },
      resolveEncounter: async () => ({ aggregateId: "55555555-5555-4555-8555-555555555555" }),
      resolveLocation: async () => ({ locationId: "66666666-6666-4666-8666-666666666666" })
    },
    transportProvider: { getTransport: async () => ({}) },
    resolveContext: async input => ({
      tenantId: input.tenantId,
      facilityId: input.facilityId,
      purposeCode: input.purposeCode,
      permissionCode: input.permissionCode
    }),
    runBatch: async (_pool, _context, _ports, options) => {
      assert.ok(options.signal);
      batchStarted = true;
      await new Promise(resolve => {
        if (options.signal.aborted) {
          observedAbort = true;
          resolve();
          return;
        }
        options.signal.addEventListener("abort", () => {
          observedAbort = true;
          resolve();
        }, { once: true });
      });
      return { claimed: 0, scheduled: 0, retryScheduled: 0, quarantined: 0, workerErrors: 0 };
    },
    intervalMs: 5000,
    healthPort,
    batchLimit: 4,
    leaseSeconds: 90,
    concurrency: 2,
    onLog: () => {}
  });
  t.after(() => supervisor.stop());
  await supervisor.start();
  await waitFor(() => batchStarted);
  await supervisor.stop();
  assert.equal(observedAbort, true);
  assert.equal(supervisor.state.stopping, true);
});

test("supervisor fails readiness closed on token/authorization failure and logs only sanitized codes", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-worker-degraded-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const tokenFile = join(root, "worker.token");
  await writeFile(tokenFile, SYNTHETIC_ACCESS_TOKEN);
  await chmod(tokenFile, 0o400);
  const healthPort = await freePort();
  const logs = [];
  const supervisor = createPartnerSandboxWorkerSupervisor({
    pool: { connect() {} },
    scopes: [{ tenantId: TENANT_A, facilityId: FACILITY_A }],
    tokenFile,
    verifyAccessToken: async () => {
      const error = new Error("Do not log the raw token: secret-token-value");
      error.code = "AUTHENTICATION_FAILED";
      throw error;
    },
    ports: {
      resourceReferenceStore: { resolve: async () => "enc-synthetic" },
      resolveEncounter: async () => ({ aggregateId: "55555555-5555-4555-8555-555555555555" }),
      resolveLocation: async () => ({ locationId: "66666666-6666-4666-8666-666666666666" })
    },
    transportProvider: { getTransport: async () => ({}) },
    intervalMs: 5000,
    healthPort,
    onLog: line => logs.push(line)
  });
  t.after(() => supervisor.stop());
  await supervisor.start();
  await waitFor(() => supervisor.state.lastErrorCode !== null);
  const ready = await fetch("http://127.0.0.1:" + healthPort + "/readyz");
  assert.equal(ready.status, 503);
  assert.equal(supervisor.state.lastErrorCode, "AUTHENTICATION_FAILED");
  assert.equal(logs.join("\n").includes("secret-token-value"), false);
  await supervisor.stop();
});
