import test from "node:test";
import assert from "node:assert/strict";
import { runCriticalCareQualityStressCampaign } from "../../src/data-sources/synthetic-critical-care/quality-stress.js";

test("critical-care quality campaign detects injected defects and preserves source-specific timelines", () => {
  const report = runCriticalCareQualityStressCampaign({
    seed: 20261226,
    patients: 96,
    hospitalCount: 8,
    unitCount: 16,
    periodicIntervalMinutes: 5,
    patientScales: [16, 32, 64]
  });

  assert.equal(report.classification, "SYNTHETIC_ONLY");
  assert.equal(report.methodology.injectedDefectFrequency, "ENGINEERING_TEST_CASE_SELECTION_NOT_SOURCE_PREVALENCE");
  assert.equal(report.methodology.sourceTimeModelsPreserved, true);
  assert.equal(report.methodology.clinicalCorrectnessAssessment, "NOT_ASSESSABLE_FROM_SYNTHETIC_FIXTURES");

  assert.equal(report.baseline.mimicValid, true);
  assert.equal(report.baseline.eicuValid, true);
  assert.equal(report.scenarioSummary.total, 8);
  assert.equal(report.scenarioSummary.detected, 8);
  assert.equal(report.scenarioSummary.missed, 0);
  assert.ok(report.scenarios.every(item => item.passed));

  assert.equal(report.recordingTimeLag.mimicChartToStore.unit, "minutes");
  assert.equal(report.recordingTimeLag.eicuRelevantToEntryOffset.unit, "minutes-from-unit-admission");
  assert.ok(report.recordingTimeLag.mimicChartToStore.observations > 0);
  assert.ok(report.recordingTimeLag.eicuRelevantToEntryOffset.observations > 0);
  assert.equal(report.recordingTimeLag.mimicChartToStore.negativeLagCount, 0);
  assert.equal(report.recordingTimeLag.eicuRelevantToEntryOffset.negativeLagCount, 0);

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

  assert.deepEqual(report.loadSweep.map(item => item.patientsRequestedPerSource), [16, 32, 64]);
  assert.ok(report.loadSweep.every(item =>
    item.mimicValid && item.eicuValid && item.totalRows > 0 &&
    Number.isFinite(item.generationAndValidationMs) &&
    item.generationAndValidationMs >= 0
  ));

  assert.ok(Object.values(report.recovery).every(value => value === true));
});

test("quality campaign rejects invalid scales rather than silently changing them", () => {
  assert.throws(() => runCriticalCareQualityStressCampaign({
    seed: 1,
    patients: 16,
    hospitalCount: 8,
    unitCount: 8,
    patientScales: [4]
  }), /patientScales/);
});
