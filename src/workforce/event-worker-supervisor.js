import { runOutboxBatch, createWorkerId } from "../integration/outbox-relay.js";
import { consumeWorkforceAssignmentEvent } from "./event-consumer.js";

const WORKER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,127}$/;
const ERROR_CODE_PATTERN = /^[A-Z0-9_]{1,64}$/;

function assertBoundedInteger(name, value, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new TypeError(name + " must be an integer between " + minimum + " and " + maximum);
  }
}

function safeErrorCode(error) {
  return typeof error?.code === "string" && ERROR_CODE_PATTERN.test(error.code)
    ? error.code
    : "WORKFORCE_EVENT_BATCH_FAILED";
}

function emitSafely(callback, value) {
  try { callback(Object.freeze(value)); }
  catch { /* Logging must never change delivery or shutdown semantics. */ }
}

export function createWorkforceEventWorkerSupervisor({
  relayPool,
  consumerPool,
  workerId = createWorkerId("medflow-workforce-events"),
  intervalMs = 1000,
  batchSize = 25,
  maxAttempts = 8,
  runBatch = runOutboxBatch,
  consumeEvent = consumeWorkforceAssignmentEvent,
  onBatch = () => {},
  onError = () => {},
  onStopped = () => {}
} = {}) {
  if (!relayPool || typeof relayPool.end !== "function") {
    throw new TypeError("A relay pool with an end() method is required");
  }
  if (!consumerPool || typeof consumerPool.end !== "function") {
    throw new TypeError("A consumer pool with an end() method is required");
  }
  if (typeof workerId !== "string" || !WORKER_ID_PATTERN.test(workerId)) {
    throw new TypeError("workerId must be a bounded non-secret worker identifier");
  }
  if (typeof runBatch !== "function" || typeof consumeEvent !== "function") {
    throw new TypeError("Trusted batch and consumer adapters are required");
  }
  if (typeof onBatch !== "function" || typeof onError !== "function" || typeof onStopped !== "function") {
    throw new TypeError("Worker lifecycle observers must be functions");
  }
  assertBoundedInteger("intervalMs", intervalMs, 250, 30000);
  assertBoundedInteger("batchSize", batchSize, 1, 100);
  assertBoundedInteger("maxAttempts", maxAttempts, 1, 100);

  const state = {
    started: false,
    stopping: false,
    stopped: false,
    running: false,
    completedBatches: 0,
    failedBatches: 0,
    lastErrorCode: null
  };
  let timer = null;
  let activeBatch = null;
  let shutdownPromise = null;

  function snapshot() {
    return Object.freeze({ ...state, workerId });
  }

  async function executeBatch() {
    if (!state.started || state.stopping || activeBatch) return null;

    state.running = true;
    const execution = (async () => {
      try {
        const result = await runBatch(relayPool, {
          workerId,
          batchSize,
          maxAttempts,
          aggregateTypes: ["workforce_assignment"],
          publish: async event => {
            const consumed = await consumeEvent(consumerPool, event);
            if (consumed.status === "processed" || consumed.status === "duplicate_suppressed") return;
            throw Object.assign(new Error("Workforce inbox result: " + consumed.status), {
              code: String(consumed.status || "UNKNOWN").toUpperCase(),
              permanent: consumed.status !== "deferred_version_gap"
            });
          }
        });
        state.completedBatches += 1;
        state.lastErrorCode = null;
        if (result && result.claimed > 0) {
          emitSafely(onBatch, { event: "workforce_event_batch", worker_id: workerId, ...result });
        }
        return result;
      } catch (error) {
        state.failedBatches += 1;
        state.lastErrorCode = safeErrorCode(error);
        emitSafely(onError, {
          event: "workforce_event_batch_failed",
          worker_id: workerId,
          error_code: state.lastErrorCode
        });
        return null;
      } finally {
        state.running = false;
        activeBatch = null;
      }
    })();
    activeBatch = execution;
    return execution;
  }

  function start() {
    if (state.started || state.stopping || state.stopped) {
      throw new Error("Workforce event worker can only be started once");
    }
    state.started = true;
    void executeBatch();
    timer = setInterval(() => { void executeBatch(); }, intervalMs);
    return snapshot();
  }

  function stop() {
    if (shutdownPromise) return shutdownPromise;
    state.stopping = true;
    if (timer) clearInterval(timer);
    shutdownPromise = (async () => {
      if (activeBatch) await activeBatch;
      const results = await Promise.allSettled([relayPool.end(), consumerPool.end()]);
      state.stopped = true;
      emitSafely(onStopped, { event: "workforce_event_worker_stopped", worker_id: workerId });
      const failures = results
        .filter(result => result.status === "rejected")
        .map(result => result.reason);
      if (failures.length) {
        throw new AggregateError(failures, "One or more Workforce worker database pools failed to close");
      }
      return snapshot();
    })();
    return shutdownPromise;
  }

  return Object.freeze({ start, stop, snapshot });
}
