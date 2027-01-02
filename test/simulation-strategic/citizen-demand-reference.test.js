import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCitizenDemandCalibrationPack,
  buildStateComparatorCsvRows,
  MEXICO_SYNTHETIC_STATE_COMPARATORS,
  QUERETARO_CITIZEN_PRIORITY_REFERENCE
} from "../../simulation/strategic/government/citizen-demand-reference.js";

test("Querétaro citizen priority shares are preserved as priorities, not utilization", () => {
  const priorities = QUERETARO_CITIZEN_PRIORITY_REFERENCE.priorities;
  assert.deepEqual(priorities.map(item => item.priorityWeightPct), [62, 14, 24]);
  assert.equal(priorities.reduce((sum, item) => sum + item.priorityWeight, 0), 1);
  assert.equal(QUERETARO_CITIZEN_PRIORITY_REFERENCE.healthPriorityTopicCount, 12);
  assert.equal(QUERETARO_CITIZEN_PRIORITY_REFERENCE.evidenceBoundary.priorityWeightsAreUtilizationRates, false);
  assert.equal(QUERETARO_CITIZEN_PRIORITY_REFERENCE.evidenceBoundary.priorityWeightsAreServiceDemandMultipliers, false);
  assert.deepEqual(priorities[2].serviceDomains, []);
});

test("youth addiction scenario keeps the PED age band and never manufactures a demand uplift", () => {
  const pack = buildCitizenDemandCalibrationPack();
  const scenario = pack.priorityScenarioCatalog.find(item => item.id === "qro_youth_addiction_prevention_and_referral");
  assert.equal(scenario.targetAgeMin, 12);
  assert.equal(scenario.targetAgeMax, 29);
  assert.equal(scenario.demandVolumeAdjustment, null);
  assert.equal(scenario.requiresAgeSpecificPopulationAndServiceEvidence, true);
});

test("state comparators preserve source universes and do not import comparator capacity or volumes", () => {
  const pack = buildCitizenDemandCalibrationPack();
  assert.equal(pack.stateComparators.length, 5);
  assert.equal(pack.metadata.sourcePopulationUniverse, "EIC 2025 residents in occupied private dwellings");
  for (const item of pack.stateComparators) {
    assert.ok(item.populationScaleRelativeToQuerétaro > 0);
    assert.equal(item.capacityParametersImportedFromComparator, false);
    assert.equal(item.serviceVolumeImportedFromComparator, false);
    assert.equal(item.accessGapIndicator.permittedUse, "contextual_gap_signal_and_sensitivity_stratification");
    assert.match(item.accessGapIndicator.prohibitedUse, /direct_multiplier/);
  }
  assert.equal(MEXICO_SYNTHETIC_STATE_COMPARATORS.find(item => item.stateCode === "22").populationPrivateDwellings2025, 2599947);
  assert.equal(MEXICO_SYNTHETIC_STATE_COMPARATORS.find(item => item.stateCode === "24").annualPopulationGrowth2020To2025Pct, 0.4);
  assert.equal(MEXICO_SYNTHETIC_STATE_COMPARATORS.find(item => item.stateCode === "13").healthAccessDeprivation2024Pct, 43.5);
  assert.equal(MEXICO_SYNTHETIC_STATE_COMPARATORS.find(item => item.stateCode === "15").populationPrivateDwellings2025, 17561797);
});

test("comparator CSV output labels context indicators and excludes hidden volume calibration", () => {
  const rows = buildStateComparatorCsvRows();
  assert.equal(rows.length, 5);
  assert.ok(rows.every(row => row.evidence_class === "observed_state_level_context_not_hospital_calibration"));
  assert.ok(rows.every(row => row.capacity_parameters_imported === false));
  assert.ok(rows.every(row => row.service_volume_imported === false));
});

test("package remains a prototype prior and does not claim institutional calibration", () => {
  const pack = buildCitizenDemandCalibrationPack();
  assert.equal(pack.metadata.nonForecast, true);
  assert.ok(pack.limitations.some(item => item.includes("does not estimate real patient demand")));
  assert.ok(pack.calibrationRules.some(item => item.includes("never as an encounter-rate multiplier")));
});
