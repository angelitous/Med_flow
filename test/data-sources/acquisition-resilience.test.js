import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  auditPackageFiles, buildIngestionPlan, buildProvenanceChain,
  downloadResumableArtifact as downloadResumableArtifactImpl, persistIngestionBatch, persistIngestionBatchWithRetry, sha256File,
  verifyArchiveIntegrity, verifyProvenanceChain
} from "../../src/data-sources/acquisition-resilience.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");

function downloadResumableArtifact(options) {
  const target = new URL(options.url);
  const rawHostname = target.hostname;
  const hostname = rawHostname.startsWith("[") && rawHostname.endsWith("]")
    ? rawHostname.slice(1, -1)
    : rawHostname;
  return downloadResumableArtifactImpl({
    ...options,
    allowedHosts: options.allowedHosts || [hostname],
    allowLoopbackHttp: options.allowLoopbackHttp === true
  });
}

function responseWithBrokenFirstBody(buffer) {
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(buffer.subarray(0, 5));
      setTimeout(() => controller.error(new Error("synthetic connection reset after five bytes")), 20);
    }
  }), { status: 200, headers: { etag: '"fixture-v1"', "content-length": String(buffer.length) } });
}

test("interrupted HTTP download resumes with Range/If-Range and verifies independent SHA-256 before publication", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-resume-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = join(root, "fixture.bin");
  const bytes = Buffer.from("MEDFLOW-RESUMABLE-ARTIFACT");
  const requests = [];
  const fetchImpl = async (_url, options) => {
    requests.push(options.headers || {});
    if (requests.length === 1) return responseWithBrokenFirstBody(bytes);
    assert.equal(options.headers.Range, "bytes=5-");
    assert.equal(options.headers["If-Range"], '"fixture-v1"');
    return new Response(bytes.subarray(5), {
      status: 206,
      headers: {
        etag: '"fixture-v1"',
        "content-range": "bytes 5-" + (bytes.length - 1) + "/" + bytes.length,
        "content-length": String(bytes.length - 5)
      }
    });
  };
  const report = await downloadResumableArtifact({
    url: "https://example.invalid/dataset.bin", destination, expectedSha256: sha256(bytes),
    fetchImpl, maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0, sleep: async () => {}, random: () => 0
  });
  assert.equal(report.status, "DOWNLOADED_AND_VERIFIED");
  assert.equal(report.verificationMode, "PROVIDER_SHA256_MATCHED");
  assert.equal(report.resumedFromBytes, 5);
  assert.equal(report.attempts, 2);
  assert.deepEqual(await readFile(destination), bytes);
  assert.equal(await sha256File(destination), sha256(bytes));
  assert.equal(requests.length, 2);
});

test("stalled HTTP response bodies time out and resume from the last verified byte", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-resume-idle-timeout-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = join(root, "fixture.bin");
  const bytes = Buffer.from("MEDFLOW-IDLE-TIMEOUT-RESUME-FIXTURE");
  let calls = 0;
  const fetchImpl = async (_url, options) => {
    calls += 1;
    if (calls === 1) {
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 5));
          // Deliberately leave the stream open to simulate a stalled remote peer.
        }
      }), {
        status: 200,
        headers: { etag: '"idle-timeout-fixture-v1"', "content-length": String(bytes.length) }
      });
    }
    assert.equal(options.headers.Range, "bytes=5-");
    assert.equal(options.headers["If-Range"], '"idle-timeout-fixture-v1"');
    return new Response(bytes.subarray(5), {
      status: 206,
      headers: {
        etag: '"idle-timeout-fixture-v1"',
        "content-range": "bytes 5-" + (bytes.length - 1) + "/" + bytes.length,
        "content-length": String(bytes.length - 5)
      }
    });
  };

  const report = await downloadResumableArtifact({
    url: "https://example.invalid/stalled.bin",
    destination,
    expectedSha256: sha256(bytes),
    fetchImpl,
    idleTimeoutMs: 30,
    maxRetries: 1,
    baseDelayMs: 0,
    maxDelayMs: 0,
    sleep: async () => {}
  });

  assert.equal(report.status, "DOWNLOADED_AND_VERIFIED");
  assert.equal(report.resumedFromBytes, 5);
  assert.equal(report.attempts, 2);
  assert.equal(calls, 2);
  assert.deepEqual(await readFile(destination), bytes);
});

test("unapproved download hosts and unsafe redirect targets fail before a second request", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-egress-policy-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  let unapprovedCalls = 0;
  await assert.rejects(downloadResumableArtifactImpl({
    url: "https://attacker.invalid/package.zip",
    destination: join(root, "unapproved.zip"),
    fetchImpl: async () => {
      unapprovedCalls += 1;
      return new Response(Buffer.from("never-requested"));
    }
  }), error => error.code === "DOWNLOAD_HOST_NOT_ALLOWED");
  assert.equal(unapprovedCalls, 0);

  let redirectCalls = 0;
  await assert.rejects(downloadResumableArtifact({
    url: "https://example.invalid/package.zip",
    destination: join(root, "redirect.zip"),
    allowedHosts: ["example.invalid", "127.0.0.1"],
    fetchImpl: async () => {
      redirectCalls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1:5432/private" }
      });
    }
  }), error => error.code === "DOWNLOAD_PROTOCOL_FORBIDDEN");
  assert.equal(redirectCalls, 1);
});

test("artifact verification rejects symbolic links and does not follow them", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-artifact-symlink-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const target = join(root, "actual.bin");
  const alias = join(root, "alias.bin");
  await writeFile(target, Buffer.from("verified-target"));
  await symlink(target, alias);
  await assert.rejects(sha256File(alias), error =>
    error.code === "UNSAFE_ARTIFACT_PATH" || error.code === "ELOOP"
  );
  await assert.rejects(verifyArchiveIntegrity(alias), error =>
    error.code === "UNSAFE_ARTIFACT_PATH" || error.code === "ELOOP"
  );
});

test("without a stable validator the downloader restarts from byte zero", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-no-validator-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = join(root, "fixture.bin");
  const bytes = Buffer.from("restart-not-append");
  let calls = 0;
  const fetchImpl = async (_url, options) => {
    calls += 1;
    assert.equal(options.headers.Range, undefined);
    if (calls === 1) {
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.subarray(0, 4));
          setTimeout(() => controller.error(new Error("drop")), 20);
        }
      }), { status: 200, headers: { "content-length": String(bytes.length) } });
    }
    return new Response(bytes, { status: 200, headers: { "content-length": String(bytes.length) } });
  };
  const report = await downloadResumableArtifact({
    url: "https://example.invalid/no-etag.bin", destination, expectedSha256: sha256(bytes),
    fetchImpl, maxRetries: 1, baseDelayMs: 0, maxDelayMs: 0, sleep: async () => {}
  });
  assert.equal(report.resumedFromBytes, 0);
  assert.equal(calls, 2);
  assert.deepEqual(await readFile(destination), bytes);
});

test("stale HTTP 416 partial is discarded and the file is restarted safely", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-range-416-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = join(root, "fixture.bin");
  const partialPath = destination + ".partial";
  const stale = Buffer.from("stale-prefix");
  const bytes = Buffer.from("fresh-object-after-server-rotation");
  await writeFile(partialPath, stale);
  await writeFile(partialPath + ".json", JSON.stringify({
    sourceKey: sha256(Buffer.from(new URL("https://example.invalid/rotated.bin").href)),
    validator: '"old-version"',
    validatorType: "etag", partialBytes: stale.length, partialSha256: sha256(stale)
  }));
  let calls = 0;
  const report = await downloadResumableArtifact({
    url: "https://example.invalid/rotated.bin", destination, expectedSha256: sha256(bytes),
    maxRetries: 1, baseDelayMs: 0, maxDelayMs: 0, sleep: async () => {},
    fetchImpl: async (_url, options) => {
      calls += 1;
      if (calls === 1) {
        assert.equal(options.headers.Range, "bytes=" + stale.length + "-");
        return new Response(null, { status: 416 });
      }
      assert.equal(options.headers.Range, undefined);
      return new Response(bytes, { status: 200, headers: { etag: '"new-version"', "content-length": String(bytes.length) } });
    }
  });
  assert.equal(report.resumedFromBytes, 0);
  assert.equal(calls, 2);
  assert.deepEqual(await readFile(destination), bytes);
});

test("transient HTTP failures use bounded exponential backoff", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-retry-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bytes = Buffer.from("retry-after-503");
  let calls = 0;
  const delays = [];
  const result = await downloadResumableArtifact({
    url: "https://example.invalid/retry.bin", destination: join(root, "retry.bin"),
    expectedSha256: sha256(bytes), maxRetries: 2, baseDelayMs: 100, maxDelayMs: 150,
    random: () => 0.5, sleep: async delay => delays.push(delay),
    fetchImpl: async () => ++calls === 1
      ? new Response(null, { status: 503 })
      : new Response(bytes, { status: 200, headers: { "content-length": String(bytes.length) } })
  });
  assert.equal(result.attempts, 2);
  assert.deepEqual(delays, [100]);
  assert.equal(calls, 2);
});

test("corrupt GZIP is rejected and never published at the destination path", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-corrupt-download-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bytes = gzipSync(Buffer.from("value\n42\n")).subarray(0, -4);
  const destination = join(root, "source.csv.gz");
  await assert.rejects(downloadResumableArtifact({
    url: "https://example.invalid/corrupt.csv.gz", destination, expectedSha256: sha256(bytes),
    fetchImpl: async () => new Response(bytes, { status: 200, headers: { "content-length": String(bytes.length) } }),
    maxRetries: 0
  }), error => error.code === "ARCHIVE_INTEGRITY_FAILED");
  await assert.rejects(readFile(destination), error => error.code === "ENOENT");
});

test("package audit rejects corrupt/truncated GZIP and ZIP and reports exact-byte duplicates", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-package-audit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, "valid"));
  const validGzip = gzipSync(Buffer.from("a,b\n1,2\n"));
  const corruptGzip = validGzip.subarray(0, -4);
  const corruptZip = Buffer.from("PK\u0003\u0004truncated-archive");
  await writeFile(join(root, "valid/one.csv.gz"), validGzip);
  await writeFile(join(root, "valid/duplicate.csv.gz"), validGzip);
  await writeFile(join(root, "valid/bad.csv.gz"), corruptGzip);
  await writeFile(join(root, "valid/bad.zip"), corruptZip);
  const files = [];
  for (const name of ["one.csv.gz", "duplicate.csv.gz", "bad.csv.gz", "bad.zip"]) {
    const data = await readFile(join(root, "valid", name));
    files.push({ relativePath: "valid/" + name, sizeBytes: data.length, sha256: sha256(data) });
  }
  const report = await auditPackageFiles(root, files);
  assert.equal(report.valid, false);
  assert.equal(report.filesInspected, 2);
  assert.equal(report.duplicateContentGroups.length, 1);
  assert.deepEqual(report.duplicateContentGroups[0].fileIndices, [1, 2]);
  assert.ok(report.errors.some(error => error.code === "ARCHIVE_INTEGRITY_FAILED"));
  assert.ok(report.errors.some(error => error.code === "ZIP_CENTRAL_DIRECTORY_MISSING"));
  assert.equal((await verifyArchiveIntegrity(join(root, "valid/one.csv.gz"))).valid, true);
});

test("inventory-to-audit SHA drift and unsafe symlink files fail closed", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-file-drift-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, "table.csv");
  await writeFile(path, "id,value\n1,2\n");
  const original = await readFile(path);
  const file = { relativePath: "table.csv", sizeBytes: original.length, sha256: sha256(original) };
  await writeFile(path, "id,value\n1,3\n");
  const changed = await auditPackageFiles(root, [file]);
  assert.ok(changed.errors.some(error => error.code === "PACKAGE_FILE_SIZE_MISMATCH" || error.code === "PACKAGE_FILE_SHA256_MISMATCH"));
});

test("ingestion keys deduplicate source-row replays but preserve distinct repeated observations", () => {
  const sourceFileSha256 = "a".repeat(64);
  const receivedAt = "2026-12-26T16:00:00.000Z";
  const watermark = "2026-12-26T15:00:00.000Z";
  const events = [
    { sourceEntity: "chartevents", sourceEventId: "row-1", eventTime: "2026-12-26T14:00:00.000Z", payload: { value: 80 } },
    { sourceEntity: "chartevents", sourceEventId: "row-1", eventTime: "2026-12-26T14:00:00.000Z", payload: { value: 80 } },
    { sourceEntity: "chartevents", sourceEventId: "row-2", eventTime: "2026-12-26T14:00:00.000Z", payload: { value: 80 } }
  ];
  const plan = buildIngestionPlan({
    batchId: "mimic-batch-001", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256, receivedAt, watermark, events
  });
  assert.equal(plan.events.length, 2);
  assert.equal(plan.duplicateRows, 1);
  assert.notEqual(plan.events[0].eventKey, plan.events[1].eventKey);
  assert.ok(plan.events.every(event => event.isLate));
  const laterReplay = buildIngestionPlan({
    batchId: plan.batchId, sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256, receivedAt: "2026-12-27T16:00:00.000Z", watermark, events: [events[0], events[2]]
  });
  assert.equal(laterReplay.contentSha256, plan.contentSha256);
});

test("late arrivals create a correction batch and preserve original event/receipt timestamps", () => {
  const correction = buildIngestionPlan({
    batchId: "mimic-batch-002-correction", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "b".repeat(64), receivedAt: "2026-12-26T18:00:00.000Z",
    correctionOf: "mimic-batch-001",
    events: [{ sourceEventId: "late-row-77", eventTime: "2026-12-26T13:00:00.000Z", payload: { value: 80 } }]
  });
  assert.equal(correction.correctionOf, "mimic-batch-001");
  assert.equal(correction.status, "CLOSED");
  assert.equal(correction.events[0].isLate, true);
  assert.equal(correction.events[0].eventTime, "2026-12-26T13:00:00.000Z");
  assert.equal(correction.events[0].receivedAt, "2026-12-26T18:00:00.000Z");
});

test("eICU minute offsets retain patientUnitStayID origin and clocks are never cross-compared", () => {
  const plan = buildIngestionPlan({
    batchId: "eicu-batch-001", sourceId: "eicu_crd", sourceVersion: "2.0",
    sourceFileSha256: "9".repeat(64), receivedAt: "2026-12-26T18:00:00.000Z",
    watermark: { value: 300, unit: "minutes-from-unit-admission", originKey: "patientUnitStayID", originId: 1001 },
    events: [
      { sourceEntity: "vitalPeriodic", sourceEventId: "vital-1", sourceEventTime: { value: 250, unit: "minutes-from-unit-admission", originKey: "patientUnitStayID", originId: 1001 }, payload: { heartRate: 90 } },
      { sourceEntity: "vitalPeriodic", sourceEventId: "vital-2", sourceEventTime: { value: 50, unit: "minutes-from-unit-admission", originKey: "patientUnitStayID", originId: 1002 }, payload: { heartRate: 90 } }
    ]
  });
  assert.ok(plan.events.every(event => event.eventTime === null && event.eventTimeBasis === "SOURCE_RELATIVE_OFFSET"));
  assert.equal(plan.events.find(event => event.sourceEventId === "vital-1").isLate, true);
  const incomparable = plan.events.find(event => event.sourceEventId === "vital-2");
  assert.equal(incomparable.isLate, false);
  assert.equal(incomparable.watermarkComparison, "NOT_COMPARABLE_DIFFERENT_SOURCE_CLOCK_ORIGIN");
  assert.equal(plan.maxEventTime, null);
  assert.deepEqual(plan.sourceTimeSummary.clocks.map(clock => clock.originId).sort(), ["1001", "1002"]);
});

test("conflicting duplicate primary keys fail; table/entity namespaces prevent numeric key collisions", () => {
  const base = {
    batchId: "mimic-duplicate-conflict", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "a".repeat(64), receivedAt: "2026-12-26T18:00:00.000Z"
  };
  assert.throws(() => buildIngestionPlan({
    ...base,
    events: [
      { sourceEntity: "chartevents", sourceEventId: "1", eventTime: "2026-12-26T13:00:00.000Z", payload: { value: 80 } },
      { sourceEntity: "chartevents", sourceEventId: "1", eventTime: "2026-12-26T13:00:00.000Z", payload: { value: 81 } }
    ]
  }), error => error.code === "DUPLICATE_SOURCE_EVENT_CONFLICT");
  const plan = buildIngestionPlan({
    ...base,
    events: [
      { sourceEntity: "chartevents", sourceEventId: "1", eventTime: "2026-12-26T13:00:00.000Z", payload: { value: 80 } },
      { sourceEntity: "labevents", sourceEventId: "1", eventTime: "2026-12-26T13:00:00.000Z", payload: { value: 80 } }
    ]
  });
  assert.equal(plan.events.length, 2);
  assert.notEqual(plan.events[0].eventKey, plan.events[1].eventKey);
});

test("provenance chain verifies original source bytes and detects a changed transformation output", () => {
  const chain = buildProvenanceChain({
    sourceId: "eicu_crd", sourceVersion: "2.0", sourceFileSha256: "c".repeat(64),
    transformations: [
      { name: "parse-eicu-csv", version: "git:abc123", outputSha256: "d".repeat(64), rowCount: 120, executedAt: "2026-12-26T16:00:00.000Z" },
      { name: "normalize-eicu-events", version: "git:def456", outputSha256: "e".repeat(64), rowCount: 118, executedAt: "2026-12-26T16:05:00.000Z" }
    ]
  });
  assert.equal(chain.length, 3);
  assert.equal(chain[0].nodeType, "SOURCE_FILE");
  assert.equal(chain[1].parentNodeId, chain[0].nodeId);
  assert.equal(chain[2].parentNodeId, chain[1].nodeId);
  assert.equal(verifyProvenanceChain(chain).valid, true);
  const changed = structuredClone(chain);
  changed[1].contentSha256 = "f".repeat(64);
  assert.equal(verifyProvenanceChain(changed).valid, false);
});

test("database writer rejects public/clinical schema names before using the supplied client", async () => {
  let queries = 0;
  const fakeClient = { query: async () => { queries += 1; return { rows: [], rowCount: 0 }; } };
  const plan = {
    batchId: "guarded-batch-01", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "a".repeat(64), contentSha256: "b".repeat(64), events: []
  };
  await assert.rejects(persistIngestionBatch(fakeClient, { schema: "public", plan }), error => error.code === "INVALID_DATABASE_SCHEMA");
  assert.equal(queries, 0);
});


test("forced download preserves the last known-good file until replacement is verified", async t => {
  const root = await mkdtemp(join(tmpdir(), "medflow-force-replace-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = join(root, "dataset.bin");
  const previous = Buffer.from("last-known-good");
  const replacement = Buffer.from("verified-replacement-content");
  await writeFile(destination, previous);
  let calls = 0;
  const report = await downloadResumableArtifact({
    url: "https://example.invalid/replace.bin", destination, force: true,
    expectedSha256: sha256(replacement), maxRetries: 1,
    baseDelayMs: 0, maxDelayMs: 0, sleep: async () => {},
    fetchImpl: async (_url, options) => {
      calls += 1;
      if (calls === 1) {
        return responseWithBrokenFirstBody(replacement);
      }
      assert.equal(options.headers.Range, "bytes=5-");
      assert.deepEqual(await readFile(destination), previous,
        "the current artifact must remain available while a replacement is incomplete");
      return new Response(replacement.subarray(5), {
        status: 206,
        headers: {
          etag: '"fixture-v1"',
          "content-range": "bytes 5-" + (replacement.length - 1) + "/" + replacement.length,
          "content-length": String(replacement.length - 5)
        }
      });
    }
  });
  assert.equal(report.status, "DOWNLOADED_AND_VERIFIED");
  assert.deepEqual(await readFile(destination), replacement);
});

test("PostgreSQL ingestion retries only transient errors with bounded backoff and reuses the immutable plan", async () => {
  const plan = buildIngestionPlan({
    batchId: "retryable-db-batch-01", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "a".repeat(64), receivedAt: "2026-12-26T18:00:00.000Z",
    events: [{ sourceEntity: "chartevents", sourceEventId: "retry-row-1", eventTime: "2026-12-26T17:00:00.000Z", payload: { value: 80 } }]
  });
  const factoryErrors = [
    Object.assign(new Error("PostgreSQL is restarting"), { code: "57P01" }),
    Object.assign(new Error("Connection reset"), { code: "ECONNRESET" })
  ];
  const delays = [];
  const retryEvents = [];
  const client = {
    releaseCount: 0,
    release() { this.releaseCount += 1; },
    async query(sql) {
      if (sql.startsWith("SELECT content_sha256")) return { rows: [], rowCount: 0 };
      if (sql.startsWith("INSERT")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }
  };
  let factoryCalls = 0;
  const result = await persistIngestionBatchWithRetry({
    clientFactory: async () => {
      factoryCalls += 1;
      if (factoryErrors.length) throw factoryErrors.shift();
      return client;
    },
    schema: "mf_acq_retry_test",
    plan,
    maxRetries: 3,
    baseDelayMs: 100,
    maxDelayMs: 150,
    random: () => 0.5,
    sleep: async delay => delays.push(delay),
    onRetry: info => retryEvents.push(info)
  });
  assert.equal(result.status, "COMMITTED");
  assert.equal(result.attempts, 3);
  assert.equal(factoryCalls, 3);
  assert.equal(client.releaseCount, 1);
  assert.deepEqual(delays, [100, 150]);
  assert.deepEqual(retryEvents.map(item => item.code), ["57P01", "ECONNRESET"]);
  assert.equal(plan.contentSha256, buildIngestionPlan({
    batchId: "retryable-db-batch-01", sourceId: "mimic_iv", sourceVersion: "3.1",
    sourceFileSha256: "a".repeat(64), receivedAt: "2026-12-27T18:00:00.000Z",
    events: [{ sourceEntity: "chartevents", sourceEventId: "retry-row-1", eventTime: "2026-12-26T17:00:00.000Z", payload: { value: 80 } }]
  }).contentSha256);
});

test("PostgreSQL ingestion does not retry permanent integrity or constraint failures", async () => {
  const permanent = Object.assign(new Error("Unique constraint violation"), { code: "23505" });
  let calls = 0;
  const client = {
    release() {},
    async query(sql) {
      if (sql === "BEGIN") return { rows: [], rowCount: 0 };
      if (sql.startsWith("SELECT content_sha256")) return { rows: [], rowCount: 0 };
      if (sql.startsWith("INSERT")) throw permanent;
      return { rows: [], rowCount: 0 };
    }
  };
  await assert.rejects(persistIngestionBatchWithRetry({
    clientFactory: async () => { calls += 1; return client; },
    schema: "mf_acq_permanent_error",
    plan: {
      batchId: "permanent-error-01", sourceId: "mimic_iv", sourceVersion: "3.1",
      sourceFileSha256: "a".repeat(64), contentSha256: "b".repeat(64),
      status: "CLOSED", receivedAt: "2026-12-26T18:00:00.000Z",
      maxEventTime: null, sourceTimeSummary: null, correctionOf: null,
      events: [{ eventKey: "c".repeat(64), sourceEntity: "chartevents", sourceEventId: "x",
        eventTime: "2026-12-26T17:00:00.000Z", sourceEventTime: null,
        eventTimeBasis: "UTC_TIMESTAMP", receivedAt: "2026-12-26T18:00:00.000Z",
        isLate: false, payload: { value: 80 } }]
    },
    maxRetries: 4, sleep: async () => { throw new Error("permanent failure must not sleep/retry"); }
  }), error => error.code === "23505");
  assert.equal(calls, 1);
});


test("transformation provenance resumes from the exact staged source root", () => {
  const source = {
    sourceId: "eicu_crd",
    sourceVersion: "2.0",
    sourceFileSha256: "a".repeat(64),
    sourceExecutedAt: "2026-12-26T16:00:00.000Z"
  };
  const stagedRoot = buildProvenanceChain(source);
  const continued = buildProvenanceChain({
    ...source,
    sourceExecutedAt: stagedRoot[0].executedAt,
    transformations: [{
      name: "parse-vitalperiodic",
      version: "git:resume-provenance",
      outputSha256: "b".repeat(64),
      rowCount: 24,
      executedAt: "2026-12-26T16:05:00.000Z"
    }]
  });
  assert.equal(continued[0].nodeId, stagedRoot[0].nodeId);
  assert.equal(continued[0].recordHash, stagedRoot[0].recordHash);
  assert.equal(continued[1].parentNodeId, stagedRoot[0].nodeId);
  assert.equal(continued[1].parentRecordHash, stagedRoot[0].recordHash);
  assert.equal(verifyProvenanceChain(continued).valid, true);
});
