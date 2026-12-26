import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { Pool } from "pg";
import {
  buildIngestionPlan,
  buildProvenanceChain,
  persistIngestionBatch,
  persistIngestionBatchWithRetry
} from "../../src/data-sources/acquisition-resilience.js";

function assertDisposableDatabase(connectionString) {
  const url = new URL(connectionString);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !["127.0.0.1", "localhost", "::1"].includes(url.hostname) || database !== "medflow") {
    throw new Error("Acquisition resilience integration is restricted to loopback PostgreSQL database /medflow; refusing a non-disposable target.");
  }
}

test("PostgreSQL ingestion is atomic, restart-idempotent, correction-safe and preserves eICU source clock", {
  skip: !process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL
}, async t => {
  const connectionString = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
  assertDisposableDatabase(connectionString);
  const schema = "mf_acq_" + randomUUID().replaceAll("-", "").slice(0, 16);
  const pool = new Pool({ connectionString, max: 2, application_name: "medflow-acquisition-resilience-test" });
  let client = await pool.connect();
  t.after(async () => {
    if (client) client.release();
    const cleanup = await pool.connect();
    try { await cleanup.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE'); }
    finally { cleanup.release(); await pool.end(); }
  });

  const originalDigest = "1".repeat(64);
  const originalPlan = buildIngestionPlan({
    batchId: "mimic-import-20261226-001", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: originalDigest, receivedAt: "2026-12-26T16:00:00.000Z", closeBatch: true,
    events: [
      { sourceEntity: "chartevents", sourceEventId: "chartevent-1", eventTime: "2026-12-26T14:00:00.000Z", payload: { itemid: 220045, valuenum: 80 } },
      { sourceEntity: "chartevents", sourceEventId: "chartevent-2", eventTime: "2026-12-26T14:05:00.000Z", payload: { itemid: 220045, valuenum: 80 } }
    ]
  });
  const originalProvenance = buildProvenanceChain({
    sourceId: "mimic_iv", sourceVersion: "3.1", sourceFileSha256: originalDigest,
    transformations: [{
      name: "parse-chartevents", version: "git:ingest-a1", outputSha256: "2".repeat(64),
      rowCount: 2, executedAt: "2026-12-26T16:01:00.000Z"
    }]
  });
  const first = await persistIngestionBatch(client, { schema, plan: originalPlan, provenanceChain: originalProvenance });
  assert.equal(first.status, "COMMITTED");
  assert.equal(first.eventRowsInserted, 2);
  assert.equal(first.provenanceRowsInserted, 2);

  // CI opts into a real PostgreSQL container restart. Local runs can still
  // exercise application-client reconnection without controlling Docker.
  if (process.env.MEDFLOW_TEST_RESTART_POSTGRES === "1") {
    const containerId = execFileSync("docker", [
      "ps", "--filter", "ancestor=postgres:17", "--format", "{{.ID}}"
    ], { encoding: "utf8" }).trim().split(/\s+/)[0];
    if (!containerId || !/^[a-f0-9]{12,64}$/i.test(containerId)) {
      throw new Error("Could not identify the disposable postgres:17 CI service container");
    }
    client.release(true);
    client = null;
    execFileSync("docker", ["restart", containerId], { stdio: "pipe" });
    let restarted = false;
    let lastRestartError = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try {
        const candidate = await pool.connect();
        await candidate.query("SELECT 1");
        client = candidate;
        restarted = true;
        break;
      } catch (error) {
        lastRestartError = error;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }
    assert.equal(restarted, true, "PostgreSQL must accept connections after container restart: " + (lastRestartError?.message || ""));
    const durableRows = await client.query(
      'SELECT (SELECT count(*)::int FROM "' + schema + '".ingest_batches) AS batches, ' +
      '(SELECT count(*)::int FROM "' + schema + '".ingest_events) AS events, ' +
      '(SELECT count(*)::int FROM "' + schema + '".provenance_nodes) AS provenance'
    );
    assert.deepEqual(durableRows.rows[0], { batches: 1, events: 2, provenance: 2 },
      "committed rows and provenance must survive PostgreSQL container restart");
  }

  const correctionPlan = buildIngestionPlan({
    batchId: "mimic-import-20261226-001-late-01", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "3".repeat(64), receivedAt: "2026-12-26T18:00:00.000Z",
    correctionOf: originalPlan.batchId,
    events: [{
      sourceEntity: "chartevents", sourceEventId: "chartevent-late-77",
      eventTime: "2026-12-26T13:55:00.000Z", payload: { itemid: 220045, valuenum: 78 }
    }]
  });
  const correctionProvenance = buildProvenanceChain({
    sourceId: "mimic_iv", sourceVersion: "3.1", sourceFileSha256: "3".repeat(64),
    transformations: [{
      name: "parse-late-chartevents", version: "git:ingest-a1", outputSha256: "4".repeat(64),
      rowCount: 1, executedAt: "2026-12-26T18:01:00.000Z"
    }]
  });

  await assert.rejects(
    persistIngestionBatch(client, {
      schema, plan: correctionPlan, provenanceChain: correctionProvenance, faultAt: "AFTER_EVENTS"
    }),
    error => error.code === "INJECTED_POSTGRES_FAILURE"
  );
  let counts = await client.query(
    'SELECT (SELECT count(*)::int FROM "' + schema + '".ingest_batches) AS batches, ' +
    '(SELECT count(*)::int FROM "' + schema + '".ingest_events) AS events, ' +
    '(SELECT count(*)::int FROM "' + schema + '".provenance_nodes) AS provenance'
  );
  assert.deepEqual(counts.rows[0], { batches: 1, events: 2, provenance: 2 },
    "the injected partial write must roll back as one transaction");

  // Simulate process restart: discard the original connection and acquire a fresh one.
  client.release();
  client = await pool.connect();
  const recovered = await persistIngestionBatch(client, {
    schema, plan: correctionPlan, provenanceChain: correctionProvenance
  });
  assert.equal(recovered.status, "COMMITTED");
  assert.equal(recovered.eventRowsInserted, 1);
  assert.equal(recovered.provenanceRowsInserted, 2);

  const replay = await persistIngestionBatch(client, {
    schema, plan: correctionPlan, provenanceChain: correctionProvenance
  });
  assert.equal(replay.status, "IDEMPOTENT_REPLAY");
  counts = await client.query(
    'SELECT (SELECT count(*)::int FROM "' + schema + '".ingest_batches) AS batches, ' +
    '(SELECT count(*)::int FROM "' + schema + '".ingest_events) AS events, ' +
    '(SELECT count(*)::int FROM "' + schema + '".provenance_nodes) AS provenance'
  );
  assert.deepEqual(counts.rows[0], { batches: 2, events: 3, provenance: 4 });

  const parent = await client.query(
    'SELECT status, closed_at FROM "' + schema + '".ingest_batches WHERE batch_id = $1',
    [originalPlan.batchId]
  );
  assert.equal(parent.rows[0].status, "CLOSED");
  assert.ok(parent.rows[0].closed_at);
  const lateEvent = await client.query(
    'SELECT event_time, received_at, is_late, batch_id FROM "' + schema + '".ingest_events WHERE source_event_id = $1',
    ["chartevent-late-77"]
  );
  assert.equal(lateEvent.rows[0].event_time.toISOString(), "2026-12-26T13:55:00.000Z");
  assert.equal(lateEvent.rows[0].received_at.toISOString(), "2026-12-26T18:00:00.000Z");
  assert.equal(lateEvent.rows[0].is_late, true);
  assert.equal(lateEvent.rows[0].batch_id, correctionPlan.batchId);

  const eicuPlan = buildIngestionPlan({
    batchId: "eicu-import-20261226-001", sourceId: "eicu_crd", sourceVersion: "2.0",
    sourceFileSha256: "5".repeat(64), receivedAt: "2026-12-26T19:00:00.000Z",
    watermark: {
      value: 240, unit: "minutes-from-unit-admission",
      originKey: "patientUnitStayID", originId: 7001
    },
    events: [{
      sourceEntity: "vitalPeriodic", sourceEventId: "eicu-vital-1",
      sourceEventTime: {
        value: 250, unit: "minutes-from-unit-admission",
        originKey: "patientUnitStayID", originId: 7001
      },
      payload: { heartRate: 88 }
    }]
  });
  const eicuProvenance = buildProvenanceChain({
    sourceId: "eicu_crd", sourceVersion: "2.0", sourceFileSha256: "5".repeat(64),
    transformations: [{
      name: "parse-eicu-vitalPeriodic", version: "git:eicu-test-v1", outputSha256: "6".repeat(64),
      rowCount: 1, executedAt: "2026-12-26T19:01:00.000Z"
    }]
  });
  await persistIngestionBatch(client, { schema, plan: eicuPlan, provenanceChain: eicuProvenance });
  const eicuEvent = await client.query(
    'SELECT event_time, source_event_time, event_time_basis, is_late FROM "' + schema + '".ingest_events WHERE source_event_id = $1',
    ["eicu-vital-1"]
  );
  assert.equal(eicuEvent.rows[0].event_time, null,
    "eICU unit-relative time must not be coerced into a false UTC timestamp");
  assert.equal(eicuEvent.rows[0].source_event_time.originId, "7001");
  assert.equal(eicuEvent.rows[0].event_time_basis, "SOURCE_RELATIVE_OFFSET");
  assert.equal(eicuEvent.rows[0].is_late, false);

  const conflictingReplay = buildIngestionPlan({
    batchId: correctionPlan.batchId, sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "3".repeat(64), receivedAt: correctionPlan.receivedAt,
    correctionOf: originalPlan.batchId,
    events: [{
      sourceEntity: "chartevents", sourceEventId: "chartevent-late-77",
      eventTime: "2026-12-26T13:55:00.000Z", payload: { itemid: 220045, valuenum: 79 }
    }]
  });
  await assert.rejects(
    persistIngestionBatch(client, { schema, plan: conflictingReplay }),
    error => error.code === "BATCH_ID_CONTENT_CONFLICT"
  );
  counts = await client.query(
    'SELECT (SELECT count(*)::int FROM "' + schema + '".ingest_batches) AS batches, ' +
    '(SELECT count(*)::int FROM "' + schema + '".ingest_events) AS events, ' +
    '(SELECT count(*)::int FROM "' + schema + '".provenance_nodes) AS provenance'
  );
  assert.deepEqual(counts.rows[0], { batches: 3, events: 4, provenance: 6 });

  const concurrentPlan = buildIngestionPlan({
    batchId: "concurrent-replay-20261226-001", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "7".repeat(64), receivedAt: "2026-12-26T20:00:00.000Z",
    events: [{ sourceEntity: "labevents", sourceEventId: "concurrent-lab-row-1",
      eventTime: "2026-12-26T19:55:00.000Z", payload: { itemid: 50809, valuenum: 7.4 } }]
  });
  const concurrentProvenance = buildProvenanceChain({
    sourceId: "mimic_iv", sourceVersion: "3.1", sourceFileSha256: "7".repeat(64),
    transformations: [{ name: "parse-labevents", version: "git:ingest-a1",
      outputSha256: "8".repeat(64), rowCount: 1, executedAt: "2026-12-26T20:01:00.000Z" }]
  });
  client.release();
  client = null;
  const concurrentResults = await Promise.all([1, 2].map(() =>
    persistIngestionBatchWithRetry({ clientFactory: () => pool.connect(), schema,
      plan: concurrentPlan, provenanceChain: concurrentProvenance })
  ));
  assert.deepEqual(concurrentResults.map(item => item.status).sort(), ["COMMITTED", "IDEMPOTENT_REPLAY"]);
  client = await pool.connect();
  counts = await client.query(
    'SELECT (SELECT count(*)::int FROM "' + schema + '".ingest_batches) AS batches, ' +
    '(SELECT count(*)::int FROM "' + schema + '".ingest_events) AS events, ' +
    '(SELECT count(*)::int FROM "' + schema + '".provenance_nodes) AS provenance'
  );
  assert.deepEqual(counts.rows[0], { batches: 4, events: 5, provenance: 8 });
});
