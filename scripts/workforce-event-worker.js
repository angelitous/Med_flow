#!/usr/bin/env node
import { createOutboxRelayPool, createInboxConsumerPool } from "../src/infrastructure/postgres/pool.js";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import { createWorkforceEventWorkerSupervisor } from "../src/workforce/event-worker-supervisor.js";
import { createWorkerId } from "../src/integration/outbox-relay.js";

function fail(code, message) {
  return Object.assign(new Error(message), { code });
}

function bounded(value, fallback, min, max, name) {
  const parsed = value === undefined || value === "" ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw fail("INVALID_WORKFORCE_WORKER_CONFIG", name + " must be between " + min + " and " + max);
  }
  return parsed;
}

await loadFileSecrets(process.env);
const required = ["MEDFLOW_RELAY_DATABASE_URL", "MEDFLOW_CONSUMER_DATABASE_URL"];
const missing = required.filter(name =>
  typeof process.env[name] !== "string" || !process.env[name].trim()
);
if (missing.length) {
  throw fail("WORKFORCE_WORKER_CONFIG_MISSING", "Missing database URLs: " + missing.join(", "));
}

const relayPool = createOutboxRelayPool(process.env);
const consumerPool = createInboxConsumerPool(process.env);
const workerId = createWorkerId("medflow-workforce-events");
const supervisor = createWorkforceEventWorkerSupervisor({
  relayPool,
  consumerPool,
  workerId,
  intervalMs: bounded(
    process.env.MEDFLOW_WORKFORCE_EVENT_INTERVAL_MS, 1000, 250, 30000,
    "MEDFLOW_WORKFORCE_EVENT_INTERVAL_MS"
  ),
  batchSize: bounded(
    process.env.MEDFLOW_WORKFORCE_EVENT_BATCH_SIZE, 25, 1, 100,
    "MEDFLOW_WORKFORCE_EVENT_BATCH_SIZE"
  ),
  maxAttempts: bounded(
    process.env.MEDFLOW_WORKFORCE_EVENT_MAX_ATTEMPTS, 8, 1, 100,
    "MEDFLOW_WORKFORCE_EVENT_MAX_ATTEMPTS"
  ),
  onBatch: entry => process.stdout.write(JSON.stringify(entry) + "\n"),
  onError: entry => process.stderr.write(JSON.stringify(entry) + "\n"),
  onStopped: entry => process.stdout.write(JSON.stringify(entry) + "\n")
});

let resolveSignal;
const signalReceived = new Promise(resolve => { resolveSignal = resolve; });
const onSigterm = () => resolveSignal("SIGTERM");
const onSigint = () => resolveSignal("SIGINT");
process.once("SIGTERM", onSigterm);
process.once("SIGINT", onSigint);

supervisor.start();
const signal = await signalReceived;
process.removeListener("SIGTERM", onSigterm);
process.removeListener("SIGINT", onSigint);
process.stdout.write(JSON.stringify({
  event: "workforce_event_worker_shutdown_requested",
  worker_id: workerId,
  signal
}) + "\n");

try {
  await supervisor.stop();
} catch (error) {
  const code = typeof error?.code === "string" && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : "WORKFORCE_EVENT_WORKER_SHUTDOWN_FAILED";
  process.stderr.write(JSON.stringify({
    event: "workforce_event_worker_shutdown_failed",
    worker_id: workerId,
    error_code: code
  }) + "\n");
  process.exitCode = 1;
}
