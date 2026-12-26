import test from "node:test";
import assert from "node:assert/strict";
import { createWorkforceEventWorkerSupervisor } from "../../src/workforce/event-worker-supervisor.js";

const delay = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

async function waitFor(predicate, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(10);
  }
  throw new Error("Timed out waiting for Workforce worker lifecycle condition");
}

function fakePool(onEnd = () => {}) {
  return { end: async () => { onEnd(); } };
}

test("worker serializes batches and graceful shutdown drains the active batch before closing pools", async () => {
  let releaseBatch;
  const gate = new Promise(resolve => { releaseBatch = resolve; });
  let batches = 0;
  let relayClosed = 0;
  let consumerClosed = 0;
  let stopped = false;
  const supervisor = createWorkforceEventWorkerSupervisor({
    relayPool: fakePool(() => { relayClosed += 1; }),
    consumerPool: fakePool(() => { consumerClosed += 1; }),
    workerId: "medflow-workforce-test:drain",
    intervalMs: 250,
    runBatch: async () => {
      batches += 1;
      await gate;
      return { claimed: 0, published: 0, retryable: 0, deadLettered: 0, rejected: 0 };
    },
    onStopped: () => { stopped = true; }
  });

  supervisor.start();
  await waitFor(() => batches === 1);
  await delay(550);
  assert.equal(batches, 1, "timer ticks must not overlap the active batch");

  let shutdownResolved = false;
  const shutdown = supervisor.stop().then(() => { shutdownResolved = true; });
  await delay(30);
  assert.equal(shutdownResolved, false, "shutdown must wait for the in-flight batch");
  assert.equal(relayClosed, 0);
  assert.equal(consumerClosed, 0);

  releaseBatch();
  await shutdown;
  await delay(300);

  assert.equal(batches, 1, "no new batch may start after shutdown begins");
  assert.equal(relayClosed, 1);
  assert.equal(consumerClosed, 1);
  assert.equal(stopped, true);
  assert.equal(supervisor.snapshot().stopped, true);
  assert.equal(supervisor.snapshot().running, false);
});

test("a fresh supervisor instance can start after a previous worker has stopped", async () => {
  const instances = [];
  for (const workerId of ["medflow-workforce-test:restart-a", "medflow-workforce-test:restart-b"]) {
    let batches = 0;
    const supervisor = createWorkforceEventWorkerSupervisor({
      relayPool: fakePool(),
      consumerPool: fakePool(),
      workerId,
      intervalMs: 250,
      runBatch: async () => {
        batches += 1;
        return { claimed: 0, published: 0, retryable: 0, deadLettered: 0, rejected: 0 };
      }
    });
    supervisor.start();
    await waitFor(() => batches >= 1);
    await supervisor.stop();
    assert.equal(supervisor.snapshot().stopped, true);
    instances.push({ workerId, batches });
  }
  assert.deepEqual(instances.map(item => item.workerId), [
    "medflow-workforce-test:restart-a",
    "medflow-workforce-test:restart-b"
  ]);
  assert.ok(instances.every(item => item.batches >= 1));
});

test("a failed batch emits only a sanitized error code and the worker retries on a later tick", async () => {
  let batches = 0;
  const errors = [];
  const supervisor = createWorkforceEventWorkerSupervisor({
    relayPool: fakePool(),
    consumerPool: fakePool(),
    workerId: "medflow-workforce-test:retry",
    intervalMs: 250,
    runBatch: async () => {
      batches += 1;
      if (batches === 1) {
        throw Object.assign(new Error("database password must never be logged"), { code: "DB_UNAVAILABLE" });
      }
      return { claimed: 0, published: 0, retryable: 0, deadLettered: 0, rejected: 0 };
    },
    onError: entry => errors.push(entry)
  });

  supervisor.start();
  await waitFor(() => batches >= 2);
  await supervisor.stop();

  assert.equal(errors.length, 1);
  assert.deepEqual(errors[0], {
    event: "workforce_event_batch_failed",
    worker_id: "medflow-workforce-test:retry",
    error_code: "DB_UNAVAILABLE"
  });
  assert.equal(JSON.stringify(errors).includes("password"), false);
  assert.equal(supervisor.snapshot().failedBatches, 1);
  assert.ok(supervisor.snapshot().completedBatches >= 1);
  assert.equal(supervisor.snapshot().lastErrorCode, null);
});

test("worker configuration and lifecycle transitions fail closed", async () => {
  const pools = { relayPool: fakePool(), consumerPool: fakePool() };
  assert.throws(() => createWorkforceEventWorkerSupervisor({ ...pools, intervalMs: 100 }), /intervalMs/);
  assert.throws(() => createWorkforceEventWorkerSupervisor({ ...pools, batchSize: 101 }), /batchSize/);
  assert.throws(() => createWorkforceEventWorkerSupervisor({ ...pools, workerId: "x" }), /workerId/);

  const supervisor = createWorkforceEventWorkerSupervisor({
    ...pools,
    workerId: "medflow-workforce-test:lifecycle",
    intervalMs: 250,
    runBatch: async () => ({ claimed: 0 })
  });
  supervisor.start();
  await supervisor.stop();
  assert.throws(() => supervisor.start(), /only be started once/);
  await supervisor.stop();
});

test("worker publisher accepts processed and duplicate events and emits only bounded batch metadata", async () => {
  for (const status of ["processed", "duplicate_suppressed"]) {
    const batches = [];
    let attempts = 0;
    const supervisor = createWorkforceEventWorkerSupervisor({
      relayPool: fakePool(),
      consumerPool: fakePool(),
      workerId: "medflow-workforce-test:publisher-" + status,
      intervalMs: 250,
      batchSize: 7,
      maxAttempts: 3,
      runBatch: async (_pool, options) => {
        attempts += 1;
        assert.equal(options.batchSize, 7);
        assert.equal(options.maxAttempts, 3);
        assert.deepEqual(options.aggregateTypes, ["workforce_assignment"]);
        await options.publish({ id: "synthetic-event" });
        return { claimed: 1, published: 1, retryable: 0, deadLettered: 0, rejected: 0 };
      },
      consumeEvent: async (_pool, event) => {
        assert.deepEqual(event, { id: "synthetic-event" });
        return { status };
      },
      onBatch: entry => batches.push(entry)
    });

    supervisor.start();
    await waitFor(() => supervisor.snapshot().completedBatches === 1);
    await supervisor.stop();

    assert.equal(attempts, 1);
    assert.equal(batches.length, 1);
    assert.equal(batches[0].event, "workforce_event_batch");
    assert.equal(batches[0].claimed, 1);
    assert.equal(supervisor.snapshot().failedBatches, 0);
  }
});

test("deferred version gaps stay retryable while other consumer rejections are permanent", async () => {
  for (const status of ["deferred_version_gap", "invalid_event"]) {
    const errors = [];
    let publishError;
    const supervisor = createWorkforceEventWorkerSupervisor({
      relayPool: fakePool(),
      consumerPool: fakePool(),
      workerId: "medflow-workforce-test:consumer-" + status,
      intervalMs: 250,
      runBatch: async (_pool, options) => {
        try {
          await options.publish({ id: "synthetic-event" });
        } catch (error) {
          publishError = error;
          throw error;
        }
        return { claimed: 1, published: 1, retryable: 0, deadLettered: 0, rejected: 0 };
      },
      consumeEvent: async () => ({ status }),
      onError: entry => {
        errors.push(entry);
        throw new Error("Logging adapter failure must be isolated");
      },
      onStopped: () => {
        throw new Error("Stopped logger failure must be isolated");
      }
    });

    supervisor.start();
    await waitFor(() => supervisor.snapshot().failedBatches === 1);
    await supervisor.stop();

    assert.equal(publishError.code, status.toUpperCase());
    assert.equal(publishError.permanent, status !== "deferred_version_gap");
    assert.equal(errors.length, 1);
    assert.equal(errors[0].error_code, status.toUpperCase());
    assert.equal(supervisor.snapshot().stopped, true);
  }
});

test("supervisor validates adapters and observers and reports pool-close failures after closing both pools", async () => {
  const relayPool = fakePool();
  const consumerPool = fakePool();
  assert.throws(
    () => createWorkforceEventWorkerSupervisor({ consumerPool }),
    /relay pool/
  );
  assert.throws(
    () => createWorkforceEventWorkerSupervisor({ relayPool }),
    /consumer pool/
  );
  assert.throws(
    () => createWorkforceEventWorkerSupervisor({ relayPool, consumerPool, runBatch: null }),
    /adapters/
  );
  assert.throws(
    () => createWorkforceEventWorkerSupervisor({ relayPool, consumerPool, consumeEvent: null }),
    /adapters/
  );
  assert.throws(
    () => createWorkforceEventWorkerSupervisor({ relayPool, consumerPool, onBatch: null }),
    /observers/
  );

  let relayCloseCalls = 0;
  let consumerCloseCalls = 0;
  const failing = createWorkforceEventWorkerSupervisor({
    relayPool: {
      end: async () => {
        relayCloseCalls += 1;
        throw new Error("relay pool close failed");
      }
    },
    consumerPool: {
      end: async () => {
        consumerCloseCalls += 1;
      }
    },
    workerId: "medflow-workforce-test:pool-close",
    intervalMs: 250,
    runBatch: async () => ({ claimed: 0 })
  });
  failing.start();
  await assert.rejects(() => failing.stop(), AggregateError);
  assert.equal(relayCloseCalls, 1);
  assert.equal(consumerCloseCalls, 1);
  assert.equal(failing.snapshot().stopped, true);
});

