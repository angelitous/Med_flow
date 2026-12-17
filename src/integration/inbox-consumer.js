import { sha256Canonical } from "./domain-events.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONSUMER_ID_PATTERN = /^[a-z][a-z0-9._-]{1,63}$/;

function assertEventEnvelope(event) {
  if (
    !event ||
    event.specversion !== "1.0" ||
    typeof event.id !== "string" ||
    !event.id || event.id.length > 256 ||
    typeof event.source !== "string" ||
    !event.source || event.source.length > 512 ||
    typeof event.type !== "string" ||
    !/^com\.medflow(?:\.[a-z0-9-]+)+\.v[1-9][0-9]*$/.test(event.type) ||
    !UUID_PATTERN.test(event.tenantid || "") ||
    !UUID_PATTERN.test(event.facilityid || "") ||
    !["patient", "encounter", "capture_import", "capture_media_object", "workflow", "clinical_document"].includes(event.aggregatetype) ||
    !UUID_PATTERN.test(event.aggregateid || "") ||
    !Number.isInteger(event.aggregateversion) ||
    event.aggregateversion < 1 ||
    !event.data ||
    typeof event.data.payload_ref !== "string" ||
    !/^[a-f0-9]{64}$/.test(event.data.sha256 || "")
  ) {
    const error = new TypeError("Invalid or unsupported MEDFLOW event envelope");
    error.code = "INVALID_EVENT_ENVELOPE";
    error.status = 400;
    throw error;
  }
}

async function withConsumerTransaction(pool, tenantId, consumerId, callback) {
  const client = await pool.connect();
  let destroy = false;
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE medflow_consumer");
    await client.query(
      "SELECT set_config('medflow.tenant_id', $1, true), " +
      "set_config('medflow.consumer_id', $2, true)",
      [tenantId, consumerId]
    );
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

export async function processInboxEvent(pool, {
  consumerId,
  event,
  authorizeEvent,
  applyEffect
}) {
  if (typeof consumerId !== "string" || !CONSUMER_ID_PATTERN.test(consumerId)) {
    throw new TypeError("consumerId must be a stable consumer identifier");
  }
  if (typeof authorizeEvent !== "function") throw new TypeError("A trusted event-authorization port is required");
  if (typeof applyEffect !== "function") throw new TypeError("A domain-owned consumer effect is required");
  assertEventEnvelope(event);
  const eventSha256 = sha256Canonical(event);

  return withConsumerTransaction(pool, event.tenantid, consumerId, async client => {
    const authorized = await authorizeEvent(client, event, { consumerId });
    if (authorized !== true) {
      const error = new Error("The event producer or event scope is not authorized for this consumer");
      error.code = "EVENT_AUTHORIZATION_DENIED";
      error.status = 403;
      throw error;
    }

    const lockKey = [
      consumerId, event.tenantid, event.aggregatetype, event.aggregateid
    ].join(":");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [lockKey]
    );

    const duplicate = await client.query(
      "SELECT event_sha256, status FROM integration.inbox_messages " +
      "WHERE consumer_id = $1 AND source = $2 AND event_id = $3",
      [consumerId, event.source, event.id]
    );
    if (duplicate.rowCount === 1) {
      if (duplicate.rows[0].event_sha256 !== eventSha256) {
        const error = new Error("An event identity was reused with a different envelope");
        error.code = "EVENT_ID_PAYLOAD_CONFLICT";
        error.status = 409;
        throw error;
      }
      return { status: "duplicate_suppressed", effectApplied: false };
    }

    const position = await client.query(
      "SELECT aggregate_version FROM integration.consumer_aggregate_positions " +
      "WHERE consumer_id = $1 AND tenant_id = $2 " +
      "AND aggregate_type = $3 AND aggregate_id = $4 FOR UPDATE",
      [consumerId, event.tenantid, event.aggregatetype, event.aggregateid]
    );
    const lastVersion = position.rowCount === 1 ? position.rows[0].aggregate_version : 0;

    if (event.aggregateversion <= lastVersion) {
      await client.query(
        "INSERT INTO integration.inbox_messages (" +
        "consumer_id, source, event_id, tenant_id, facility_id, " +
        "aggregate_type, aggregate_id, aggregate_version, event_sha256, status" +
        ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'stale_rejected')",
        [
          consumerId, event.source, event.id, event.tenantid, event.facilityid,
          event.aggregatetype, event.aggregateid, event.aggregateversion, eventSha256
        ]
      );
      return { status: "stale_event_rejected", effectApplied: false, lastVersion };
    }

    if (event.aggregateversion !== lastVersion + 1) {
      return {
        status: "deferred_version_gap",
        effectApplied: false,
        lastVersion,
        receivedVersion: event.aggregateversion
      };
    }

    await client.query(
      "INSERT INTO integration.inbox_messages (" +
      "consumer_id, source, event_id, tenant_id, facility_id, " +
      "aggregate_type, aggregate_id, aggregate_version, event_sha256, status" +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'processed')",
      [
        consumerId, event.source, event.id, event.tenantid, event.facilityid,
        event.aggregatetype, event.aggregateid, event.aggregateversion, eventSha256
      ]
    );

    // The trusted callback must write only through this transaction client.
    // A thrown error rolls back both this inbox receipt and the domain effect.
    await applyEffect(client, event);

    await client.query(
      "INSERT INTO integration.consumer_aggregate_positions (" +
      "consumer_id, tenant_id, aggregate_type, aggregate_id, aggregate_version" +
      ") VALUES ($1, $2, $3, $4, $5) " +
      "ON CONFLICT (consumer_id, tenant_id, aggregate_type, aggregate_id) " +
      "DO UPDATE SET aggregate_version = EXCLUDED.aggregate_version, updated_at = now()",
      [consumerId, event.tenantid, event.aggregatetype, event.aggregateid, event.aggregateversion]
    );

    return {
      status: "processed",
      effectApplied: true,
      aggregateVersion: event.aggregateversion
    };
  });
}
