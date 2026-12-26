import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import {
  buildVersionedDataset,
  readVersionedDatasetManifest
} from "../../src/data-sources/versioned-dataset.js";
import { generateSyntheticCriticalCare } from "../../src/data-sources/synthetic-critical-care/generator.js";
import {
  createSyntheticCohortAuditExperiment,
  readResearchCohortAudit,
  runResearchCohortAudit,
  writeResearchCohortAudit
} from "../../src/research/cohort-audit.js";
import { validateResearchExperiment } from "../../src/research/experiment-contract.js";

async function buildEicuPatientDataset(t, { patients = 96, seed = 20261226 } = {}) {
  const root = await mkdtemp(join(tmpdir(), "medflow-cohort-audit-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const generated = join(root, "synthetic-source");
  await generateSyntheticCriticalCare({
    profile: "eicu",
    patients,
    seed,
    hospitalCount: 4,
    unitCount: 8,
    periodicIntervalMinutes: 60,
    outputDir: generated,
    interfaceCoverage: {
      lab: 0,
      vitalPeriodic: 0,
      medication: 0,
      intakeOutput: 0
    }
  });
  const sourceRoot = join(generated, "eicu-crd-2.0-synthetic");
  const built = await buildVersionedDataset({
    sourceId: "eicu_crd",
    sourceVersion: "2.0",
    sourceRoot,
    datasetOutputRoot: join(root, "datasets"),
    tables: ["eicu.patient"],
    seed,
    syntheticOnly: true
  });
  return {
    root,
    sourceRoot,
    manifestPath: join(built.datasetDirectory, "dataset-manifest.json")
  };
}

test("builds an eICU contract with explicit patient-unit-stay and person grouping keys", async t => {
  const fixture = await buildEicuPatientDataset(t);
  const loaded = await readVersionedDatasetManifest(fixture.manifestPath);
  const experiment = createSyntheticCohortAuditExperiment(loaded.manifest);
  const gate = validateResearchExperiment({
    experiment,
    datasetManifest: loaded.manifest
  });
  assert.equal(experiment.analysisUnit.type, "PATIENT_UNIT_STAY");
  assert.equal(experiment.analysisUnit.keyField, "patientunitstayid");
  assert.equal(experiment.analysisUnit.groupingKeyField, "uniquepid");
  assert.equal(experiment.outcome.field, "hospitaldischargestatus");
  assert.equal(experiment.outcome.positiveLabel, "Expired");
  assert.equal(experiment.outcome.negativeLabel, "Alive");
  assert.equal(gate.status, "READY_FOR_SYNTHETIC_SOFTWARE_VALIDATION");
  assert.equal(gate.clinicalPredictionTrainingAllowed, false);
});

test("audits source hashes, source fields and patient splits without persisting row-level data", async t => {
  const fixture = await buildEicuPatientDataset(t);
  const result = await runResearchCohortAudit({
    manifestPath: fixture.manifestPath,
    sourceRoot: fixture.sourceRoot,
    batchSize: 13
  });
  const report = result.report;
  assert.equal(result.status, "COHORT_AUDIT_PASS_SYNTHETIC_SOFTWARE_VALIDATION_ONLY");
  assert.equal(report.execution.trainingStarted, false);
  assert.equal(report.execution.modelFitted, false);
  assert.equal(report.execution.performanceMetricsProduced, false);
  assert.equal(report.execution.clinicalPredictionTrainingAllowed, false);
  assert.equal(report.splitAudit.patientOverlapDetected, false);
  assert.equal(report.splitAudit.sourceHashesVerifiedForEverySplit, true);

  const manifest = (await readVersionedDatasetManifest(fixture.manifestPath)).manifest;
  for (const split of ["train", "validation", "test"]) {
    assert.equal(report.splitAudit.splits[split].sourceSha256Verified, true);
    assert.equal(report.splitAudit.splits[split].qualityIssueCount, 0);
    assert.equal(
      report.splitAudit.splits[split].recordsRead,
      manifest.tables[0].splitCounts[split]
    );
  }
  assert.ok(report.totals.rowsAudited > 0);
  assert.ok(report.totals.uniquePatients > 0);
  assert.ok(report.outcome.observedRows > 0);
  assert.equal(report.predictors.length, 6);
  assert.equal(report.temporal.indexField, "hospitaladmitoffset");
  assert.equal(report.source.classification, "SYNTHETIC_ONLY");

  const outputPath = join(fixture.root, "output", "cohort-audit.json");
  await writeResearchCohortAudit({ outputPath, report });
  const saved = await readResearchCohortAudit(outputPath);
  assert.equal(saved.auditSha256, report.auditSha256);
  const serialized = await readFile(outputPath, "utf8");
  assert.doesNotMatch(serialized, /SYN\d{7}/);
  assert.equal((await stat(outputPath)).mode & 0o777, 0o600);
});

test("blocks implicit cross-table joins and clinical-purpose use on synthetic rows", async t => {
  const fixture = await buildEicuPatientDataset(t);
  const loaded = await readVersionedDatasetManifest(fixture.manifestPath);
  const experiment = createSyntheticCohortAuditExperiment(loaded.manifest);
  experiment.predictors[0].table = "eicu.vitalperiodic";
  await assert.rejects(
    runResearchCohortAudit({
      manifestPath: fixture.manifestPath,
      sourceRoot: fixture.sourceRoot,
      experiment
    }),
    error => error.code === "RESEARCH_EXPERIMENT_GATE_BLOCKED" ||
      error.code === "COHORT_AUDIT_CROSS_TABLE_JOIN_UNSUPPORTED"
  );

  experiment.predictors[0].table = "eicu.patient";
  experiment.purpose = "CLINICAL_PREDICTION_RESEARCH";
  await assert.rejects(
    runResearchCohortAudit({
      manifestPath: fixture.manifestPath,
      sourceRoot: fixture.sourceRoot,
      experiment
    }),
    error => error.code === "COHORT_AUDIT_PURPOSE_PROHIBITED"
  );
});

test("consumes source streams to EOF and detects altered source bytes", async t => {
  const fixture = await buildEicuPatientDataset(t);
  const loaded = await readVersionedDatasetManifest(fixture.manifestPath);
  const entry = loaded.manifest.tables[0];
  const sourcePath = join(fixture.sourceRoot, entry.relativePath);
  const original = await readFile(sourcePath);
  await writeFile(sourcePath, gzipSync(Buffer.concat([gunzipSync(original), Buffer.from("\n")])));
  await assert.rejects(
    runResearchCohortAudit({
      manifestPath: fixture.manifestPath,
      sourceRoot: fixture.sourceRoot
    }),
    error => error.code === "SOURCE_FILE_SHA256_MISMATCH"
  );
});
