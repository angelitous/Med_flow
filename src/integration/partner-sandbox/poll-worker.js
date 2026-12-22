import {
  claimDuePartnerPollJobs,
  completePartnerPollJob,
  retryPartnerPollJob,
  releasePartnerPollJob,
  quarantinePartnerPollJob,
  createPartnerSandboxPersistencePorts
} from "./persistence-repository.js";
import { executeFhirSandboxPull, computeSandboxRetryPlan } from "./runtime.js";

const SAFE_ERROR_CODE = /^[A-Z0-9_]{1,64}$/;
const SUCCESS_STATUSES = new Set([
  "shadow_recorded", "shadow_non_discharge_recorded", "not_modified"
]);
const RETRY_STATUSES = new Set([
  "retry_scheduled", "retry_exhausted", "shadow_sink_unavailable",
  "cursor_conflict"
]);

function workerError(message, code = "PARTNER_SANDBOX_WORKER_INVALID") {
  const error = new TypeError(message);
  error.code = code;
  return error;
}

function assertWorkerScope(context) {
  if (context?.permissionCode !== "integration.partner.sandbox.process" ||
      context?.purposeCode !== "operations") {
    throw workerError("The scoped partner sandbox process permission is required", "AUTHORIZATION_DENIED");
  }
}

function boundedInteger(value, fallback, minimum, maximum, name) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw workerError(name + " must be between " + minimum + " and " + maximum, "INVALID_WORKER_CONFIGURATION");
  }
  return value;
}

function sanitizedErrorCode(error) {
  return typeof error?.code === "string" && SAFE_ERROR_CODE.test(error.code)
    ? error.code
    : "PARTNER_WORKER_EXECUTION_ERROR";
}

async function runBounded(items, concurrency, operation, { signal, onSkipped } = {}) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      if (signal?.aborted) {
        results[index] = await onSkipped(items[index]);
        continue;
      }
      results[index] = await operation(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

async function releaseClaimedJob(pool, context, job) {
  const lease = { jobId: job.id, leaseToken: job.leaseToken, leaseGeneration: job.leaseGeneration };
  try {
    const released = await releasePartnerPollJob(pool, context, { ...lease, errorCode: "WORKER_SHUTDOWN" });
    return { jobId: job.id, status: released.status, reasonCode: "WORKER_SHUTDOWN", attemptCount: released.attemptCount };
  } catch (error) {
    if (error?.code === "PARTNER_POLL_LEASE_LOST") return { jobId: job.id, status: "lease_lost" };
    return { jobId: job.id, status: "worker_error", errorCode: sanitizedErrorCode(error) };
  }
}

async function processClaimedJob(pool, context, job, ports, signal) {
  const lease = {
    jobId: job.id,
    leaseToken: job.leaseToken,
    leaseGeneration: job.leaseGeneration
  };
  try {
    if (signal?.aborted) return await releaseClaimedJob(pool, context, job);
    const resourceId = await ports.resourceReferenceStore.resolve({
      tenantId: context.tenantId,
      facilityId: context.facilityId,
      connectorId: job.connectorId,
      sourceReferenceDigest: job.sourceReferenceDigest,
      protectedReferenceRef: job.protectedReferenceRef
    });
    const transport = await ports.transportProvider.getTransport({
      tenantId: context.tenantId,
      facilityId: context.facilityId,
      connector: job.connector,
      profile: job.profile
    });
    const persistence = createPartnerSandboxPersistencePorts(pool, context, {
      connectorId: job.connectorId,
      targetId: job.targetId
    });
    const result = await executeFhirSandboxPull({
      connector: job.connector,
      profile: job.profile,
      trustedResourceId: resourceId,
      trustedSourceReferenceDigest: job.sourceReferenceDigest,
      transport,
      ...persistence,
      resolveEncounter: ports.resolveEncounter,
      resolveLocation: ports.resolveLocation,
      attempt: job.attempt,
      signal
    });

    if (signal?.aborted && RETRY_STATUSES.has(result.status)) {
      return await releaseClaimedJob(pool, context, job);
    }
    if (SUCCESS_STATUSES.has(result.status)) {
      const scheduled = await completePartnerPollJob(pool, context, {
        ...lease,
        pollIntervalSeconds: job.connector.pollIntervalSeconds
      });
      return {
        jobId: job.id,
        status: "scheduled",
        observationStatus: result.status,
        nextAttemptAt: scheduled.nextAttemptAt,
        cursorRevision: result.cursorRevision ?? null
      };
    }

    if (RETRY_STATUSES.has(result.status)) {
      const retry = await retryPartnerPollJob(pool, context, {
        ...lease,
        delayMs: Number.isInteger(result.delayMs) ? result.delayMs : 1000,
        errorCode: sanitizedErrorCode({ code: result.reasonCode })
      });
      return {
        jobId: job.id,
        status: retry.status,
        reasonCode: result.reasonCode,
        nextAttemptAt: retry.nextAttemptAt ?? null
      };
    }

    const quarantined = await quarantinePartnerPollJob(pool, context, {
      ...lease,
      errorCode: sanitizedErrorCode({ code: result.reasonCode })
    });
    return {
      jobId: job.id,
      status: quarantined.status,
      reasonCode: result.reasonCode || "PARTNER_SOURCE_REJECTED"
    };
  } catch (error) {
    if (signal?.aborted) return await releaseClaimedJob(pool, context, job);
    if (error?.code === "PARTNER_POLL_LEASE_LOST") {
      return { jobId: job.id, status: "lease_lost" };
    }
    try {
      const retryPlan = computeSandboxRetryPlan(job.connector, job.profile, {
        attempt: job.attempt
      });
      const retry = await retryPartnerPollJob(pool, context, {
        ...lease,
        delayMs: retryPlan.retryable ? retryPlan.delayMs : 0,
        errorCode: sanitizedErrorCode(error)
      });
      return {
        jobId: job.id,
        status: retry.status,
        reasonCode: sanitizedErrorCode(error),
        nextAttemptAt: retry.nextAttemptAt ?? null
      };
    } catch (retryError) {
      if (retryError?.code === "PARTNER_POLL_LEASE_LOST") {
        return { jobId: job.id, status: "lease_lost" };
      }
      return {
        jobId: job.id,
        status: "worker_error",
        errorCode: sanitizedErrorCode(retryError)
      };
    }
  }
}

/**
 * Runs one tenant/facility-scoped scheduler batch.
 *
 * The caller must obtain context from MEDFLOW's normal verified-token /
 * authorization resolver. Resource-reference resolution and mTLS transport
 * are institution-managed ports. No global connector scan or BYPASSRLS role
 * is used. Work is claimed in PostgreSQL with SKIP LOCKED and fenced leases.
 */
export async function runPartnerSandboxBatch(pool, context, ports, {
  limit = 10,
  leaseSeconds = 120,
  concurrency = 3,
  correlationId,
  signal
} = {}) {
  assertWorkerScope(context);
  if (typeof ports?.resourceReferenceStore?.resolve !== "function" ||
      typeof ports?.transportProvider?.getTransport !== "function" ||
      typeof ports?.resolveEncounter !== "function" ||
      typeof ports?.resolveLocation !== "function") {
    throw workerError("Protected source-reference, mTLS transport and trusted crosswalk ports are required", "MISSING_PARTNER_WORKER_PORT");
  }
  const boundedLimit = boundedInteger(limit, 10, 1, 50, "limit");
  const boundedLease = boundedInteger(leaseSeconds, 120, 30, 900, "leaseSeconds");
  const boundedConcurrency = boundedInteger(concurrency, 3, 1, 8, "concurrency");

  if (signal?.aborted) {
    return { claimed: 0, scheduled: 0, retryScheduled: 0, dead: 0, quarantined: 0, leaseLost: 0, shutdownReleased: 0, workerErrors: 0, exhaustedToDead: 0, capacity: null, results: [] };
  }
  const batch = await claimDuePartnerPollJobs(pool, context, {
    limit: boundedLimit,
    leaseSeconds: boundedLease,
    correlationId
  });
  const results = await runBounded(
    batch.claimed,
    boundedConcurrency,
    job => processClaimedJob(pool, context, job, ports, signal),
    { signal, onSkipped: job => releaseClaimedJob(pool, context, job) }
  );
  const summary = {
    claimed: batch.claimed.length,
    scheduled: results.filter(result => result.status === "scheduled").length,
    retryScheduled: results.filter(result => result.status === "pending").length,
    dead: results.filter(result => result.status === "dead").length,
    quarantined: results.filter(result => result.status === "quarantined").length,
    leaseLost: results.filter(result => result.status === "lease_lost").length,
    shutdownReleased: results.filter(result => result.reasonCode === "WORKER_SHUTDOWN").length,
    workerErrors: results.filter(result => result.status === "worker_error").length,
    exhaustedToDead: batch.exhaustedToDead,
    capacity: batch.capacity,
    results
  };
  return summary;
}
