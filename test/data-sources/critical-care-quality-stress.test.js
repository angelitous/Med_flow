import test from "node:test";
import assert from "node:assert/strict";
import {
  runCriticalCareQualityStressCampaign,
  summarizeEicuEntryLag,
  summarizeMimicRecordingLag
} from "../../src/data-sources/synthetic-critical-care/quality-stress.js";
import {
  buildEicuSyntheticForTests,
  buildMimicSyntheticForTests
} from "../../src/data-sources/synthetic-critical-care/generator.js";

test("MIMIC chart-to-store and eICU relevant-to-entry clocks remain source-specific", () => {
  const mimic = buildMimicSyntheticForTests({ seed: 20261226, patients: 96 });
  const eicu = buildEicuSyntheticForTests({
    seed: 20261226,
    patients: 96,
    hospitalCount: 8,
    unitCount: 16,
    periodicIntervalMinutes: 5,
    interfaceCoverage: { lab: 1, vitalPeriodic: 1, medication: 1, intakeOutput: 1 },
    unitTransferProbability: 1
  });
  const mimicLag = summarizeMimicRecordingLag(mimic);
  const eicuLag = summarizeEicuEntryLag(eicu);
  assert.ok(mimicLag.observations > 0);
  assert.ok(eicuLag.observations > 0);
  assert.equal(mimicLag.negativeLagCount, 0);
  assert.equal(eicuLag.negativeLagCount, 0);
  assert.equal(mimicLag.unit, "minutes");
  assert.equal(eicuLag.unit, "minutes-from-unit-admission");
});

test("interface availability sweep distinguishes missing interface from zero clinical events", () => {
  const report = runCriticalCareQualityStressCampaign({
    seed: 404,
    patients: 64,
    hospitalCount: 8,
    unitCount: 16,
    patientScales: [16, 32]
  });
  assert.equal(report.classification, "SYNTHETIC_ONLY");
  assert.equal(report.interfaceCoverageSweep.length, 3);
  const noInterface = report.interfaceCoverageSweep.find(item => item.configuredInterfaceAvailabilityProbability === 0);
  const allInterfaces = report.interfaceCoverageSweep.find(item => item.configuredInterfaceAvailabilityProbability === 1);
  assert.deepEqual(noInterface.emittedRows, {
    lab: 0,
    vitalPeriodic: 0,
    medication: 0,
    infusionDrug: 0,
    intakeOutput: 0
  });
  assert.ok(Object.values(allInterfaces.observed).every(item => item.availableHospitals === 8));
  assert.ok(report.interfaceCoverageSweep.every(item => item.valid));
  assert.match(noInterface.interpretation, /does not establish/i);
});

test("fault-injection campaign detects duplicate, orphan, late-entry and temporal-boundary defects", () => {
  const report = runCriticalCareQualityStressCampaign({
    seed: 20261226,
    patients: 96,
    hospitalCount: 8,
    unitCount: 16,
    patientScales: [16, 32]
  });
  assert.equal(report.scenarioSummary.total, 8);
  assert.equal(report.scenarioSummary.detected, 8);
  assert.equal(report.scenarioSummary.missed, 0);
  assert.ok(report.scenarios.every(item => item.passed));
  assert.ok(report.scenarios.some(item => item.id === "mimic-duplicate-transfer-identifier"));
  assert.ok(report.scenarios.some(item => item.id === "eicu-duplicate-patient-unit-stay-id"));
  assert.ok(report.scenarios.some(item => item.id === "eicu-overlapping-unit-transfer-boundary"));
  assert.equal(report.recovery.originalMimicUnchanged, true);
  assert.equal(report.recovery.originalEicuUnchanged, true);
  assert.equal(report.recovery.deterministicMimicRegeneration, true);
  assert.equal(report.recovery.deterministicEicuRegeneration, true);
  assert.equal(report.recovery.baselineStillValid, true);
});

test("multi-scale load sweep remains structurally and temporally valid without hard-coded speed claims", () => {
  const report = runCriticalCareQualityStressCampaign({
    seed: 8128,
    patients: 32,
    hospitalCount: 4,
    unitCount: 8,
    patientScales: [16, 32, 64]
  });
  assert.deepEqual(report.loadSweep.map(item => item.patientsRequestedPerSource), [16, 32, 64]);
  assert.ok(report.loadSweep.every(item =>
    item.mimicValid && item.eicuValid && item.totalRows > 0 &&
    Number.isFinite(item.generationAndValidationMs) &&
    item.generationAndValidationMs >= 0
  ));
});
