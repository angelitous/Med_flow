import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import {
  buildVersionedDataset,
  iterateMiniBatches,
  parseCsvRecords,
  readVersionedDatasetManifest,
  runDatasetBatchAudit
} from "../../src/data-sources/versioned-dataset.js";
import { generateSyntheticCriticalCare } from "../../src/data-sources/synthetic-critical-care/generator.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");

async function generatedRoot(t, { patients = 24, seed = 20261226 } = {}) {
  const root = await mkdtemp(join(tmpdir(), "medflow-versioned-dataset-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const generated = join(root, "synthetic");
  await generateSyntheticCriticalCare({
    profile: "both",
    patients,
    seed,
    hospitalCount: 4,
    unitCount: 8,
    periodicIntervalMinutes: 5,
    outputDir: generated
  });
  return { root, generated };
}

async function collectSplitAssignments(options, tables) {
  const assignments = new Map();
  for (const table of tables) {
    for (const split of ["train", "validation", "test", "context"]) {
      for await (const event of iterateMiniBatches({
        ...options,
        table,
        split,
        batchSize: 17
      })) {
        if (event.kind !== "batch") continue;
        for (const record of event.records) {
          if (record.entity.id === null) continue;
          const prior = assignments.get(record.entity.id);
          assert.ok(!prior || prior === split,
            "the same patient/person must not occur in more than one split across tables");
          assignments.set(record.entity.id, split);
        }
      }
    }
  }
  return assignments;
}

test("CSV record parser preserves quoted commas, escaped quotes and embedded newlines across chunks", async () => {
  const chunks = ["id,note,value\r\n1,\"line one", "\nline two, with comma\",3\r\n2,\"say \"", "\"hello\"\"\",4"];
  const readable = (async function* () {
    for (const chunk of chunks) yield Buffer.from(chunk);
  })();
  const rows = [];
  for await (const row of parseCsvRecords(readable)) rows.push(row);
  assert.deepEqual(rows, [
    ["id", "note", "value"],
    ["1", "line one\nline two, with comma", "3"],
    ["2", 'say "hello"', "4"]
  ]);
});

test("MIMIC-IV streaming dataset is content-addressed, patient-split and preserves naive source timestamps", async t => {
  const { root, generated } = await generatedRoot(t, { patients: 32, seed: 711 });
  const sourceRoot = join(generated, "mimic-iv-3.1-synthetic");
  const outputA = join(root, "datasets-a");
  const outputB = join(root, "datasets-b");
  const tables = ["hosp.admissions", "icu.icustays", "icu.chartevents"];
  const buildArgs = {
    sourceId: "mimic_iv",
    sourceVersion: "3.1",
    sourceRoot,
    tables,
    seed: 9917,
    syntheticOnly: true
  };
  const first = await buildVersionedDataset({ ...buildArgs, datasetOutputRoot: outputA });
  const second = await buildVersionedDataset({ ...buildArgs, datasetOutputRoot: outputB });
  assert.equal(first.status, "BUILT");
  assert.equal(first.datasetVersion, second.datasetVersion,
    "identical original bytes and transformation/split contracts must yield the same dataset version");
  assert.equal(first.manifest.classification, "SYNTHETIC_ONLY");
  assert.equal(first.manifest.storage.originalSourceFilesCopied, false);
  assert.equal(first.manifest.storage.canonicalRowsMaterialized, false);
  assert.equal(first.manifest.governance.clinicalCoreWritebackAllowed, false);
  assert.equal(first.manifest.governance.modelTrainingStatus, "NOT_ASSESSED");
  assert.equal(first.manifest.governance.clinicalPredictionTrainingAllowed, false);
  assert.equal(first.manifest.canonical.eventLabels, "NOT_INFERRED");

  const manifest = await readVersionedDatasetManifest(join(first.datasetDirectory, "dataset-manifest.json"));
  assert.equal(manifest.manifest.datasetVersion, first.datasetVersion);
  assert.ok(manifest.manifest.tables.every(item => item.rowCount > 0));
  assert.ok(manifest.manifest.tables.every(item => item.quality.globalPrimaryKeyUniqueness === "NOT_CHECKED_IN_STREAMING_V0_1"));

  const mimicTable = first.manifest.tables.find(item => item.key === "icu.chartevents");
  assert.equal(mimicTable.timeModel, "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE");
  const assignments = await collectSplitAssignments({
    manifestPath: join(first.datasetDirectory, "dataset-manifest.json"),
    sourceRoot
  }, tables);
  assert.ok(assignments.size > 0);

  const audit = await runDatasetBatchAudit({
    manifestPath: join(first.datasetDirectory, "dataset-manifest.json"),
    sourceRoot,
    table: "icu.chartevents",
    split: "train",
    batchSize: 13
  });
  assert.equal(audit.sourceSha256Verified, true);
  assert.ok(audit.batches > 0);
  assert.ok(audit.rows > 0);
  assert.ok(audit.maxRecordsInBatch <= 13);
  assert.equal(audit.temporalSemantics, "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE");
  assert.equal(audit.supervision, "NOT_CONFIGURED_NO_LABELS_INFERRED");

  let inspected = 0;
  for await (const item of iterateMiniBatches({
    manifestPath: join(first.datasetDirectory, "dataset-manifest.json"),
    sourceRoot,
    table: "icu.chartevents",
    split: "train",
    batchSize: 7
  })) {
    if (item.kind === "batch") {
      inspected += item.records.length;
      const record = item.records[0];
      assert.equal(record.schemaVersion, "medflow.canonical-research-row.v1");
      assert.equal(record.temporal.basis, "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE");
      assert.equal(record.temporal.timezone, "UNSPECIFIED_SOURCE");
      assert.equal(record.temporal.eventTimeValue, record.values.charttime);
      assert.equal(record.provenance.sourceFileSha256, mimicTable.sha256);
      assert.equal(record.supervision.status, "NOT_CONFIGURED");
    } else {
      assert.equal(item.sourceHashVerified, true);
      assert.equal(item.selectedRows, inspected);
    }
  }

  const persistedFiles = await readdir(first.datasetDirectory, { recursive: true });
  assert.ok(persistedFiles.includes("dataset-manifest.json"));
  assert.ok(persistedFiles.includes(join("indexes", "entity-index.jsonl.gz")));
  assert.equal(persistedFiles.some(path => path.endsWith(".csv.gz")), false,
    "the versioned dataset must reference original files rather than duplicate the 74GB-scale source package");
});

test("eICU mini-batches keep patientUnitStayID minute offsets and group repeated stays by uniquePid", async t => {
  const { root, generated } = await generatedRoot(t, { patients: 48, seed: 712 });
  const sourceRoot = join(generated, "eicu-crd-2.0-synthetic");
  const result = await buildVersionedDataset({
    sourceId: "eicu_crd",
    sourceVersion: "2.0",
    sourceRoot,
    datasetOutputRoot: join(root, "datasets"),
    tables: ["eicu.patient", "eicu.vitalperiodic"],
    seed: 123456,
    syntheticOnly: true
  });
  const manifestPath = join(result.datasetDirectory, "dataset-manifest.json");
  const assignments = await collectSplitAssignments({
    manifestPath,
    sourceRoot
  }, ["eicu.patient", "eicu.vitalperiodic"]);
  assert.ok(assignments.size > 0);

  const audit = await runDatasetBatchAudit({
    manifestPath,
    sourceRoot,
    table: "eicu.vitalperiodic",
    split: "train",
    batchSize: 11
  });
  assert.equal(audit.sourceSha256Verified, true);
  assert.equal(audit.temporalSemantics, "SOURCE_RELATIVE_MINUTES_FROM_UNIT_ADMISSION");
  assert.ok(audit.batches > 0);
  assert.ok(audit.rows > 0);
  assert.ok(audit.maxRecordsInBatch <= 11);

  let sawRelativeOffset = false;
  for await (const item of iterateMiniBatches({
    manifestPath, sourceRoot,
    table: "eicu.vitalperiodic", split: "train", batchSize: 9
  })) {
    for (const record of item.records ?? []) {
      sawRelativeOffset = true;
      assert.equal(record.temporal.basis, "SOURCE_RELATIVE_MINUTES_FROM_UNIT_ADMISSION");
      assert.equal(record.temporal.unit, "minutes");
      assert.equal(record.temporal.originKey, "patientUnitStayID");
      assert.equal(record.temporal.originId, record.values.patientunitstayid);
      assert.equal(record.temporal.eventTimeValue, record.values.observationoffset);
      assert.equal(record.temporal.timezone, undefined);
    }
  }
  assert.equal(sawRelativeOffset, true);
});

test("DataLoader rejects altered original bytes after dataset versioning", async t => {
  const { root, generated } = await generatedRoot(t, { patients: 16, seed: 713 });
  const sourceRoot = join(generated, "mimic-iv-3.1-synthetic");
  const result = await buildVersionedDataset({
    sourceId: "mimic_iv",
    sourceVersion: "3.1",
    sourceRoot,
    datasetOutputRoot: join(root, "datasets"),
    tables: ["hosp.admissions"],
    seed: 42,
    syntheticOnly: true
  });
  const entry = result.manifest.tables.find(item => item.key === "hosp.admissions");
  const path = join(sourceRoot, entry.relativePath);
  const original = await readFile(path);
  const changed = gzipSync(Buffer.from("hadm_id,subject_id,admittime,dischtime,deathtime,admission_type,admit_provider_id,admission_location,discharge_location,insurance,language,marital_status,race,edregtime,edouttime,hospital_expire_flag\n999999,999999,2026-01-01 00:00:00,2026-01-01 01:00:00,,,," + ",".repeat(12)));
  await writeFile(path, changed);
  await assert.rejects(async () => {
    for await (const _item of iterateMiniBatches({
      manifestPath: join(result.datasetDirectory, "dataset-manifest.json"),
      sourceRoot,
      table: "hosp.admissions",
      split: "train",
      batchSize: 8,
      allowQualityFailures: true
    })) { /* consume to EOF so the original-file digest is finalized */ }
  }, error => error.code === "SOURCE_FILE_SHA256_MISMATCH");
  await writeFile(path, original);
});

test("restricted research sources cannot be versioned without a local staging authorization manifest", async t => {
  const { root, generated } = await generatedRoot(t, { patients: 8, seed: 714 });
  const sourceRoot = join(generated, "mimic-iv-3.1-synthetic");
  await assert.rejects(buildVersionedDataset({
    sourceId: "mimic_iv",
    sourceVersion: "3.1",
    sourceRoot,
    datasetOutputRoot: join(root, "datasets"),
    tables: ["hosp.admissions"],
    syntheticOnly: false
  }), error => error.code === "SOURCE_STAGING_MANIFEST_REQUIRED");
});

test("a source manifest cannot change after dataset version creation", async t => {
  const { root, generated } = await generatedRoot(t, { patients: 16, seed: 715 });
  const sourceRoot = join(generated, "eicu-crd-2.0-synthetic");
  const result = await buildVersionedDataset({
    sourceId: "eicu_crd",
    sourceVersion: "2.0",
    sourceRoot,
    datasetOutputRoot: join(root, "datasets"),
    tables: ["eicu.patient"],
    syntheticOnly: true
  });
  const manifestPath = join(result.datasetDirectory, "dataset-manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.versionInputs.splitSeed = 7;
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(readVersionedDatasetManifest(manifestPath),
    error => error.code === "DATASET_MANIFEST_VERSION_INVALID");
});
