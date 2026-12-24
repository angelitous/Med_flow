import { randomUUID } from "node:crypto";
import { sha256Canonical } from "./domain-events.js";
import { isSupportedAggregateType } from "./event-catalog.js";

const WORKER_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{1,127}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function assertInteger(name, value, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new TypeError(name + " must be an integer between " + minimum + " and " + maximum);
  }
}

async function withRelayTransaction(pool, callback) {
  const client = await pool.connect();
  let destroy = false;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE medflow_relay");
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { destroy = true; }
    throw error;
  } finally {
    client.release(destroy);
  }
}

export async function claimOutboxBatch(pool, {
  workerId,
  batchSize = 25,
  leaseMs = 30000,
  tenantId = null,
  aggregateTypes = null
}) {
  if (typeof workerId !== "string" || !WORKER_ID_PATTERN.test(workerId)) {
    throw new TypeError("workerId must be a stable non-secret worker identifier");
  }
  assertInteger("batchSize", batchSize, 1, 100);
  assertInteger("leaseMs", leaseMs, 100, 300000);
  if (tenantId !== null && !UUID_PATTERN.test(tenantId)) {
    throw new TypeError("tenantId must be null or a UUID");
  }
  if (aggregateTypes !== null &&
      (!Array.isArray(aggregateTypes) || aggregateTypes.length < 1 ||
       aggregateTypes.length > 20 || new Set(aggregateTypes).size !== aggregateTypes.length ||
       aggregateTypes.some(value => !isSupportedAggregateType(value)))) {
    throw new TypeError("aggregateTypes must contain unique supported aggregate types");
  }

  return withRelayTransaction(pool, async client => {
    const claimed = await client.query(
      "WITH candidates AS (" +
      " SELECT candidate.id FROM integration.outbox_events AS candidate" +
      " WHERE candidate.status = 'pending' AND candidate.next_attempt_at <= now()" +
      " AND (candidate.lease_expires_at IS NULL OR candidate.lease_expires_at <= now())" +
      " AND ($4::uuid IS NULL OR candidate.tenant_id = $4::uuid)" +
      " AND ($5::text[] IS NULL OR candidate.aggregate_type = ANY($5::text[]))" +
      " AND NOT EXISTS (" +
      "   SELECT 1 FROM integration.outbox_events AS earlier" +
      "    WHERE earlier.tenant_id = candidate.tenant_id" +
      "      AND earlier.aggregate_type = candidate.aggregate_type" +
      "      AND earlier.aggregate_id = candidate.aggregate_id" +
      "      AND earlier.aggregate_version < candidate.aggregate_version" +
      "      AND earlier.status <> 'published'" +
      " )" +
      " ORDER BY candidate.next_attempt_at, candidate.created_at, candidate.id" +
      " FOR UPDATE SKIP LOCKED LIMIT $1" +
      ") UPDATE integration.outbox_events AS event" +
      " SET lease_owner = $2, lease_token = gen_random_uuid()," +
      " lease_expires_at = now() + ($3 * interval '1 millisecond')," +
      " attempt_count = event.attempt_count + 1" +
      " FROM candidates WHERE event.id = candidates.id" +
      " RETURNING event.id, event.envelope, event.envelope_sha256," +
      " event.attempt_count, event.lease_token",
      [batchSize, workerId, leaseMs, tenantId, aggregateTypes]
    );
    return claimed.rows;
  });
}

async function markPublished(pool, { id, leaseToken, workerId }) {
  return withRelayTransaction(pool, async client => {
    const result = await client.query(
      "UPDATE integration.outbox_events SET status = 'published'," +
      " published_at = now(), lease_owner = NULL, lease_token = NULL," +
      " lease_expires_at = NULL, last_error_code = NULL" +
      " WHERE id = $1 AND lease_token = $2 AND lease_owner = $3 AND status = 'pending'",
      [id, leaseToken, workerId]
    );
    if (result.rowCount !== 1) throw new Error("Outbox lease was lost before acknowledgement");
  });
}

async function markFailed(pool, {
  id, leaseToken, workerId, attemptCount, maxAttempts, baseBackoffMs, maxBackoffMs, errorCode
}) {
  const delay = Math.min(maxBackoffMs, baseBackoffMs * (2 ** Math.min(attemptCount - 1, 20)));
  const nextStatus = attemptCount >= maxAttempts ? "dead_lettered" : "pending";
  return withRelayTransaction(pool, async client => {
    const result = await client.query(
      "UPDATE integration.outbox_events SET status = $4," +
      " next_attempt_at = now() + ($5 * interval '1 millisecond')," +
      " last_error_code = $6, lease_owner = NULL, lease_token = NULL, lease_expires_at = NULL" +
      " WHERE id = $1 AND lease_token = $2 AND lease_owner = $3 AND status = 'pending'",
      [id, leaseToken, workerId, nextStatus, delay, errorCode]
    );
    if (result.rowCount !== 1) throw new Error("Outbox lease was lost while recording publish failure");
    return { status: nextStatus, delayMs: delay };
  });
}

function normalizePublisherError(error) {
  const code = error && typeof error.code === "string" ? error.code : "";
  return /^[A-Z0-9_]{1,64}$/.test(code) ? code : "PUBLISH_FAILED";
}

export async function runOutboxBatch(pool, {
  publish,
  workerId,
  batchSize = 25,
  leaseMs = 30000,
  maxAttempts = 8,
  baseBackoffMs = 1000,
  maxBackoffMs = 300000,
  tenantId = null,
  aggregateTypes = null
}) {
  if (typeof publish !== "function") throw new TypeError("A trusted publisher adapter is required");
  assertInteger("maxAttempts", maxAttempts, 1, 100);
  assertInteger("baseBackoffMs", baseBackoffMs, 0, 300000);
  assertInteger("maxBackoffMs", maxBackoffMs, 0, 3600000);
  const claimed = await claimOutboxBatch(pool, { workerId, batchSize, leaseMs, tenantId, aggregateTypes });
  const result = {
    claimed: claimed.length,
    published: 0,
    retryable: 0,
    deadLettered: 0,
    rejected: 0
  };

  for (const row of claimed) {
    if (!row.envelope || row.envelope.id !== row.id ||
        sha256Canonical(row.envelope) !== row.envelope_sha256) {
      const failed = await markFailed(pool, {
        id: row.id,
        leaseToken: row.lease_token,
        workerId,
        attemptCount: row.attempt_count,
        maxAttempts: 1,
        baseBackoffMs: 0,
        maxBackoffMs: 0,
        errorCode: "EVENT_HASH_MISMATCH"
      });
      result.deadLettered += failed.status === "dead_lettered" ? 1 : 0;
      result.rejected += 1;
      continue;
    }

    try {
      await publish(row.envelope);
    } catch (error) {
      const failed = await markFailed(pool, {
        id: row.id,
        leaseToken: row.lease_token,
        workerId,
        attemptCount: row.attempt_count,
        maxAttempts: error?.permanent === true ? row.attempt_count : maxAttempts,
        baseBackoffMs,
        maxBackoffMs,
        errorCode: normalizePublisherError(error)
      });
      if (failed.status === "dead_lettered") result.deadLettered += 1;
      else result.retryable += 1;
      continue;
    }

    // If this acknowledgement fails, the external publish may already have succeeded.
    // Let the lease expire: a duplicate delivery is expected and handled by the consumer inbox.
    await markPublished(pool, {
      id: row.id,
      leaseToken: row.lease_token,
      workerId
    });
    result.published += 1;
  }
  return result;
}

export function createWorkerId(prefix = "medflow-relay") {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,80}$/.test(prefix)) {
    throw new TypeError("Invalid worker id prefix");
  }
  return prefix + ":" + randomUUID();
}
