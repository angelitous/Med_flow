import { createServer } from "node:http";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { resolveAuthorizationContext } from "../../infrastructure/identity/resolve-authorization-context.js";
import { runPartnerSandboxBatch } from "./poll-worker.js";
import { createScopeCircuitBreaker } from "./worker-resilience.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const ERROR_CODE = /^[A-Z0-9_]{1,64}$/;

function supervisorError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function boundedInteger(value, fallback, min, max, name) {
  if (value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw supervisorError("WORKER_CONFIGURATION_INVALID", name + " must be an integer between " + min + " and " + max);
  }
  return number;
}

export function parsePartnerWorkerScopes(value) {
  if (typeof value !== "string" || value.length < 2 || value.length > 65536) {
    throw supervisorError("WORKER_SCOPES_INVALID", "An explicit JSON list of tenant/facility scopes is required");
  }
  let scopes;
  try { scopes = JSON.parse(value); }
  catch { throw supervisorError("WORKER_SCOPES_INVALID", "Partner worker scopes must be valid JSON"); }
  if (!Array.isArray(scopes) || scopes.length < 1 || scopes.length > 100) {
    throw supervisorError("WORKER_SCOPES_INVALID", "Partner worker must be configured for 1 to 100 explicit tenant/facility scopes");
  }
  const seen = new Set();
  return Object.freeze(scopes.map(scope => {
    if (!scope || typeof scope !== "object" || Array.isArray(scope) ||
        Object.keys(scope).some(key => !["tenantId", "facilityId"].includes(key)) ||
        !UUID.test(scope.tenantId || "") || !UUID.test(scope.facilityId || "")) {
      throw supervisorError("WORKER_SCOPES_INVALID", "Every worker scope must contain only valid tenantId and facilityId UUIDs");
    }
    const key = scope.tenantId.toLowerCase() + ":" + scope.facilityId.toLowerCase();
    if (seen.has(key)) throw supervisorError("WORKER_SCOPES_DUPLICATE", "Duplicate tenant/facility worker scopes are not permitted");
    seen.add(key);
    return Object.freeze({ tenantId: scope.tenantId.toLowerCase(), facilityId: scope.facilityId.toLowerCase() });
  }));
}

export async function readPartnerWorkerAccessTokenFile(filePath) {
  if (typeof filePath !== "string" || !isAbsolute(filePath)) {
    throw supervisorError("WORKER_TOKEN_FILE_INVALID", "The worker access-token file path must be absolute");
  }
  let handle;
  let token;
  try {
    // Open the protected token inode without following a final-component symlink.
    handle = await open(filePath, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const before = await handle.stat();
    if (!before.isFile() || before.size < 32 || before.size > 8192 || (before.mode & 0o077) !== 0) {
      throw supervisorError("WORKER_TOKEN_FILE_UNSAFE", "The worker access-token file must be a small, regular file with owner-only permissions");
    }
    token = (await handle.readFile("utf8")).trim();
    const after = await handle.stat();
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
      throw supervisorError("WORKER_TOKEN_FILE_CHANGED", "The worker access-token file changed while being read");
    }
  } catch (error) {
    if (typeof error?.code === "string" && error.code.startsWith("WORKER_")) throw error;
    throw supervisorError("WORKER_TOKEN_FILE_UNSAFE", "The worker access-token file could not be opened safely");
  } finally {
    await handle?.close().catch(() => {});
  }
  if (!JWT.test(token) || token.length > 8192) {
    throw supervisorError("WORKER_TOKEN_INVALID", "The worker access-token file does not contain one compact JWT");
  }
  try {
    const [encodedHeader, encodedPayload, encodedSignature] = token.split(".");
    const decodeObject = encoded => {
      const bytes = Buffer.from(encoded, "base64url");
      if (bytes.toString("base64url") !== encoded) throw new Error("non-canonical JWT encoding");
      const value = JSON.parse(bytes.toString("utf8"));
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("JWT segment must be an object");
      return value;
    };
    const header = decodeObject(encodedHeader);
    decodeObject(encodedPayload);
    const signature = Buffer.from(encodedSignature, "base64url");
    if (signature.length < 1 ||
        signature.toString("base64url") !== encodedSignature ||
        !["RS256", "ES256"].includes(header.alg) ||
        !["at+jwt", "application/at+jwt"].includes(header.typ)) {
      throw new Error("JWT header or signature segment is invalid");
    }
  } catch {
    throw supervisorError("WORKER_TOKEN_INVALID", "The worker access-token file does not contain a structurally valid OIDC access token");
  }
  return token;
}

function delay(ms, signal) {
  return new Promise(resolve => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      signal.removeEventListener("abort", abort);
      resolve();
    }
    function abort() {
      clearTimeout(timer);
      done();
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

function healthPayload(state, ready) {
  return {
    status: state.stopping ? "stopping" :
      (ready ? ((state.failedScopes > 0 || state.skippedScopes > 0) ? "degraded" : "ready") : "starting_or_degraded"),
    service: "medflow-partner-sandbox-worker",
    lastSuccessfulCycleAt: state.lastSuccessfulCycleAt,
    completedCycles: state.completedCycles,
    lastErrorCode: state.lastErrorCode,
    successfulScopes: state.successfulScopes,
    failedScopes: state.failedScopes,
    skippedScopes: state.skippedScopes,
    openCircuitScopes: state.openCircuitScopes
  };
}

function createHealthServer(state, freshnessMs) {
  const server = createServer((request, response) => {
    response.setHeader("content-type", "application/json; charset=utf-8");
    response.setHeader("cache-control", "no-store");
    if (request.method !== "GET" || !["/healthz", "/readyz"].includes(request.url)) {
      response.writeHead(404);
      return response.end(JSON.stringify({ status: "not_found" }));
    }
    if (request.url === "/healthz") {
      const live = !state.stopping;
      response.writeHead(live ? 200 : 503);
      return response.end(JSON.stringify({ status: live ? "ok" : "stopping" }));
    }
    const ready = !state.stopping &&
      state.lastSuccessfulCycleAt !== null &&
      Date.now() - state.lastSuccessfulCycleAt <= freshnessMs;
    response.writeHead(ready ? 200 : 503);
    return response.end(JSON.stringify(healthPayload(state, ready)));
  });
  server.maxHeadersCount = 16;
  server.headersTimeout = 5000;
  server.requestTimeout = 5000;
  return server;
}

/**
 * Institution-scoped worker supervisor.
 *
 * - Reads a rotatable short-lived OIDC access token from a protected file on
 *   each cycle and verifies it through MEDFLOW's normal verifier.
 * - Resolves the standard facility membership, permission grant and RLS
 *   context separately for each explicitly configured scope.
 * - Never enumerates all tenants, uses an elevated SQL role or keeps a DB
 *   transaction open while the FHIR network request is in flight.
 * - Runs one tenant/facility scope at a time; per-scope concurrency is bounded.
 */
export function createPartnerSandboxWorkerSupervisor({
  pool,
  scopes,
  tokenFile,
  verifyAccessToken,
  ports,
  transportProvider,
  runBatch = runPartnerSandboxBatch,
  resolveContext = resolveAuthorizationContext,
  intervalMs = 15000,
  healthPort = 4190,
  batchLimit = 4,
  leaseSeconds = 120,
  concurrency = 2,
  onLog = line => process.stdout.write(line + "\n")
}) {
  if (!pool || typeof pool.connect !== "function" ||
      !Array.isArray(scopes) || scopes.length < 1 || scopes.length > 100 ||
      typeof verifyAccessToken !== "function" ||
      typeof ports?.resourceReferenceStore?.resolve !== "function" ||
      typeof ports?.resolveEncounter !== "function" ||
      typeof ports?.resolveLocation !== "function" ||
      typeof transportProvider?.getTransport !== "function" ||
      typeof runBatch !== "function" || typeof resolveContext !== "function") {
    throw supervisorError("WORKER_DEPENDENCY_INVALID", "The supervisor requires PostgreSQL, explicit scopes, verified OIDC, a transport provider and institution reference/crosswalk ports");
  }
  if (typeof tokenFile !== "string" || !isAbsolute(tokenFile)) {
    throw supervisorError("WORKER_TOKEN_FILE_INVALID", "An absolute protected worker token file is required");
  }
  intervalMs = boundedInteger(intervalMs, 15000, 5000, 300000, "intervalMs");
  healthPort = boundedInteger(healthPort, 4190, 1024, 65535, "healthPort");
  batchLimit = boundedInteger(batchLimit, 4, 1, 8, "batchLimit");
  leaseSeconds = boundedInteger(leaseSeconds, 120, 60, 900, "leaseSeconds");
  concurrency = boundedInteger(concurrency, 2, 1, 4, "concurrency");
  const maximumRequestWaves = Math.ceil(batchLimit / concurrency);
  const worstCaseBatchMs = maximumRequestWaves * 30000;
  const requiredLeaseSeconds = Math.ceil((worstCaseBatchMs + 30000) / 1000);
  if (worstCaseBatchMs > 60000) {
    throw supervisorError("WORKER_SHUTDOWN_BOUND_EXCEEDED", "Batch size and concurrency must keep worst-case 30-second partner requests within the 60-second drain budget");
  }
  if (leaseSeconds < requiredLeaseSeconds) {
    throw supervisorError("WORKER_LEASE_SAFETY_MARGIN_INVALID", "The lease must exceed the worst-case batch duration by at least 30 seconds");
  }
  const normalizedScopes = parsePartnerWorkerScopes(JSON.stringify(scopes));
  const scopeBreaker = createScopeCircuitBreaker({
    failureThreshold: 3, baseCooldownMs: 30000, maxCooldownMs: 300000
  });
  const state = {
    stopping: false,
    lastSuccessfulCycleAt: null,
    completedCycles: 0,
    lastErrorCode: null,
    successfulScopes: 0,
    failedScopes: 0,
    skippedScopes: 0,
    openCircuitScopes: 0
  };
  const abortController = new AbortController();
  const healthServer = createHealthServer(state, Math.max(60000, intervalMs * 4));
  let loopPromise = null;
  let started = false;
  let stopped = false;

  async function runCycle() {
    const token = await readPartnerWorkerAccessTokenFile(tokenFile);
    const verifiedToken = await verifyAccessToken(token);
    let processedScopes = 0;
    let successfulScopes = 0;
    let failedScopes = 0;
    let skippedScopes = 0;
    let claimed = 0;
    let scheduled = 0;
    let retryScheduled = 0;
    let quarantined = 0;
    let workerErrors = 0;
    let lastScopeErrorCode = null;

    for (const scope of normalizedScopes) {
      if (abortController.signal.aborted) break;
      const scopeKey = scope.tenantId + ":" + scope.facilityId;
      const admission = scopeBreaker.acquire(scopeKey);
      if (!admission.allowed) {
        skippedScopes += 1;
        continue;
      }
      try {
        const context = await resolveContext({
          pool,
          verifiedToken,
          tenantId: scope.tenantId,
          facilityId: scope.facilityId,
          purposeCode: "operations",
          permissionCode: "integration.partner.sandbox.process"
        });
        if (abortController.signal.aborted) {
          scopeBreaker.abandon(scopeKey);
          break;
        }
        const result = await runBatch(
          pool,
          context,
          { ...ports, transportProvider },
          { limit: batchLimit, leaseSeconds, concurrency, signal: abortController.signal }
        );
        if (!result || typeof result !== "object") {
          throw supervisorError("WORKER_BATCH_RESULT_INVALID", "The scoped worker batch returned an invalid result");
        }
        processedScopes += 1;
        const scopeClaimed = Number.isSafeInteger(result.claimed) ? result.claimed : 0;
        const scopeScheduled = Number.isSafeInteger(result.scheduled) ? result.scheduled : 0;
        const scopeRetries = Number.isSafeInteger(result.retryScheduled) ? result.retryScheduled : 0;
        const scopeQuarantined = Number.isSafeInteger(result.quarantined) ? result.quarantined : 0;
        const scopeErrors = Number.isSafeInteger(result.workerErrors) ? result.workerErrors : 0;
        claimed += scopeClaimed;
        scheduled += scopeScheduled;
        retryScheduled += scopeRetries;
        quarantined += scopeQuarantined;
        workerErrors += scopeErrors;
        if (scopeClaimed > 0 && scopeRetries + scopeErrors >= scopeClaimed) {
          scopeBreaker.recordFailure(scopeKey);
          failedScopes += 1;
          lastScopeErrorCode = "PARTNER_SCOPE_BATCH_DEGRADED";
        } else {
          scopeBreaker.recordSuccess(scopeKey);
          successfulScopes += 1;
        }
      } catch (error) {
        if (abortController.signal.aborted) {
          scopeBreaker.abandon(scopeKey);
          break;
        }
        const code = typeof error?.code === "string" && ERROR_CODE.test(error.code)
          ? error.code : "PARTNER_SCOPE_EXECUTION_FAILED";
        scopeBreaker.recordFailure(scopeKey, {
          openImmediately: code === "AUTHORIZATION_DENIED" || code === "REQUEST_CONTEXT_INVALID"
        });
        failedScopes += 1;
        lastScopeErrorCode = code;
        onLog(JSON.stringify({ event: "partner_sandbox_scope_failed", errorCode: code }));
      }
    }
    if (!abortController.signal.aborted) {
      const breakerState = scopeBreaker.snapshot();
      state.successfulScopes = successfulScopes;
      state.failedScopes = failedScopes;
      state.skippedScopes = skippedScopes;
      state.openCircuitScopes = breakerState.openScopes;
      if (successfulScopes > 0) state.lastSuccessfulCycleAt = Date.now();
      state.completedCycles += 1;
      state.lastErrorCode = lastScopeErrorCode ||
        (skippedScopes > 0 && successfulScopes === 0 ? "PARTNER_SCOPE_CIRCUIT_OPEN" : null);
      onLog(JSON.stringify({
        event: "partner_sandbox_cycle_completed",
        scopes: processedScopes,
        successfulScopes,
        failedScopes,
        skippedScopes,
        openCircuitScopes: breakerState.openScopes,
        claimed,
        scheduled,
        retryScheduled,
        quarantined,
        workerErrors
      }));
    }
  }

  async function loop() {
    while (!abortController.signal.aborted) {
      try {
        await runCycle();
      } catch (error) {
        const code = typeof error?.code === "string" && ERROR_CODE.test(error.code)
          ? error.code : "PARTNER_WORKER_CYCLE_FAILED";
        state.lastErrorCode = code;
        onLog(JSON.stringify({ event: "partner_sandbox_cycle_failed", errorCode: code }));
      }
      await delay(intervalMs, abortController.signal);
    }
  }

  return Object.freeze({
    state,
    async start() {
      if (started) throw supervisorError("WORKER_ALREADY_STARTED", "Partner worker supervisor has already started");
      if (stopped) throw supervisorError("WORKER_ALREADY_STOPPED", "A stopped supervisor cannot be restarted");
      started = true;
      await new Promise((resolve, reject) => {
        healthServer.once("error", reject);
        healthServer.listen(healthPort, "127.0.0.1", () => {
          healthServer.removeListener("error", reject);
          resolve();
        });
      });
      loopPromise = loop();
      onLog(JSON.stringify({
        event: "partner_sandbox_supervisor_started",
        scopes: normalizedScopes.length,
        intervalMs,
        batchLimit,
        concurrency,
        healthPort
      }));
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      state.stopping = true;
      abortController.abort();
      if (loopPromise) await loopPromise;
      if (healthServer.listening) {
        await new Promise(resolve => healthServer.close(() => resolve()));
      }
      onLog(JSON.stringify({ event: "partner_sandbox_supervisor_stopped" }));
    },
    healthServer
  });
}
