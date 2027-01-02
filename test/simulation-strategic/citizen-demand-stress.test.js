import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateStrategicConfig } from "../../simulation/strategic/engine.js";
import {
  applyCitizenDemandStressCase,
  buildCitizenDemandStressCases,
  buildCitizenDemandStressCsvRows,
  buildCitizenDemandMunicipalCapacityCsvRows,
  CITIZEN_DEMAND_STRESS_PROFILES,
  runCitizenDemandStressStudy
} from "../../simulation/strategic/government/citizen-demand-stress.js";
import { buildCitizenDemandCalibrationPack } from "../../simulation/strategic/government/citizen-demand-reference.js";
import { buildQueretaroGovernmentConfig } from "../../simulation/strategic/government/queretaro-config.js";

const template = JSON.parse(await readFile(new URL(
  "../../simulation/strategic/fixtures/synthetic-hospital.json",
  import.meta.url
), "utf8"));

function baseConfig() {
  return buildQueretaroGovernmentConfig(template, { horizonYears: 2 });
}

test("all six citizen-signal profiles map to evidence scenario IDs and three synthetic stress bands", () => {
  const evidenceIds = new Set(buildCitizenDemandCalibrationPack()
    .crossStateCitizenDemandScenarioCatalog.map(item => item.id));
  assert.equal(CITIZEN_DEMAND_STRESS_PROFILES.length, 6);
  for (const profile of CITIZEN_DEMAND_STRESS_PROFILES) {
    assert.ok(evidenceIds.has(profile.sourceScenarioId));
    assert.deepEqual(Object.keys(profile.levels), ["low", "medium", "high"]);
    assert.ok(profile.notModeled.length > 0);
    assert.ok(profile.calibrationInputs.length > 0);
  }
  const cases = buildCitizenDemandStressCases();
  assert.equal(cases.length, 19);
  assert.equal(cases[0].profileId, "baseline");
});

test("stress transformation is deterministic, validates, and never mutates the base configuration", () => {
  const config = baseConfig();
  const original = JSON.stringify(config);
  const stressCase = buildCitizenDemandStressCases({ profileIds: ["medicine_and_supply_availability"] })
    .find(item => item.intensity === "high");
  const first = applyCitizenDemandStressCase(config, stressCase);
  const second = applyCitizenDemandStressCase(config, stressCase);
  assert.equal(JSON.stringify(config), original);
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(validateStrategicConfig(first).metadata.citizenDemandStress.caseId, stressCase.id);
  assert.ok(first.supplies[0].averageLeadTimeMonths > config.supplies[0].averageLeadTimeMonths);
  assert.ok(first.supplies[0].supplierReliability < config.supplies[0].supplierReliability);
});

test("service hours and infrastructure remain capacity-equivalent proxies", () => {
  const config = baseConfig();
  const cases = buildCitizenDemandStressCases();
  const hours = cases.find(item => item.profileId === "delayed_access_and_limited_hours" && item.intensity === "high");
  const infrastructure = cases.find(item => item.profileId === "hospital_infrastructure_and_territorial_coverage" && item.intensity === "high");
  const hoursConfig = applyCitizenDemandStressCase(config, hours);
  const infrastructureConfig = applyCitizenDemandStressCase(config, infrastructure);
  assert.equal(hoursConfig.hospitalCapacity[0].baselineCapacityUnits, config.hospitalCapacity[0].baselineCapacityUnits * 0.85);
  assert.equal(infrastructureConfig.equipmentAssets[0].baselineInstalledUnits, config.equipmentAssets[0].baselineInstalledUnits * 0.88);
  assert.ok(hours.notModeled.includes("arrival queues"));
  assert.ok(infrastructure.notModeled.includes("facility siting"));
});

test("workforce pressure changes filled FTE and absence but does not fabricate a psychologist roster", () => {
  const config = baseConfig();
  const stressCase = buildCitizenDemandStressCases({ profileIds: ["workforce_and_psychological_care_capacity"] })
    .find(item => item.intensity === "high");
  const stressed = applyCitizenDemandStressCase(config, stressCase);
  assert.ok(stressed.workforce.roles.every((role, index) =>
    role.baselineFilledFte <= config.workforce.roles[index].baselineFilledFte
  ));
  assert.ok(stressed.workforce.roles.every((role, index) =>
    role.monthlyAbsenceRate >= config.workforce.roles[index].monthlyAbsenceRate
  ));
  assert.ok(stressCase.notModeled.includes("psychologist-specific roster"));
});

test("demand pressure is incremental general demand, while territorial access uses a density-only proxy", () => {
  const config = baseConfig();
  const cases = buildCitizenDemandStressCases();
  const demand = cases.find(item => item.profileId === "chronic_disability_mental_health_and_emergency_pressure" && item.intensity === "high");
  const access = cases.find(item => item.profileId === "primary_care_equity_and_prehospital_referral" && item.intensity === "high");
  const demandConfig = applyCitizenDemandStressCase(config, demand);
  const accessConfig = applyCitizenDemandStressCase(config, access);
  assert.equal(
    demandConfig.epidemiology.annualServiceDemandGrowthRate,
    config.epidemiology.annualServiceDemandGrowthRate + 0.02
  );
  assert.equal(accessConfig.metadata.citizenDemandStress.affectedMunicipalityCodes.length, 6);
  assert.ok(access.notModeled.includes("Indigenous population identification or allocation"));
  assert.ok(access.notModeled.includes("travel-time matrices"));
});

test("end-to-end stress study emits baseline plus selected stress cases and reproducible CSV rows", () => {
  const config = buildQueretaroGovernmentConfig(template, { horizonYears: 1 });
  const study = runCitizenDemandStressStudy(config, {
    seed: 123456,
    replications: 2,
    profileIds: [
      "medicine_and_supply_availability",
      "workforce_and_psychological_care_capacity",
      "primary_care_equity_and_prehospital_referral"
    ]
  });
  assert.equal(study.cases.length, 10);
  assert.equal(study.metadata.noCitizenPrioritySharesUsedAsDemandMultipliers, true);
  assert.equal(study.metadata.randomNumberComparisonMethod, "same_seed_and_replication_seed_schedule_per_case");
  assert.equal(study.metadata.drawLevelAlignmentGuaranteed, false);
  assert.equal(study.metadata.comparisonInterpretation, "conditional_synthetic_sensitivity_comparison_not_paired_causal_estimate");
  assert.equal(study.cases[0].caseId, "citizen_demand_reference_baseline");
  const rows = buildCitizenDemandStressCsvRows(study);
  assert.equal(rows.length, 10);
  assert.ok(rows.every(row => row.year === 2025));
  assert.ok(rows.every(row => row.risk_flags.length >= 2));
  assert.equal(rows[0].delta_supply_shortage_units_p95, 0);
  const highSupplyStress = rows.find(row =>
    row.profile_id === "medicine_and_supply_availability" && row.intensity === "high"
  );
  assert.ok(highSupplyStress.delta_supply_shortage_units_p95 > 0);
  const highWorkforceStress = rows.find(row =>
    row.profile_id === "workforce_and_psychological_care_capacity" && row.intensity === "high"
  );
  assert.ok(highWorkforceStress.delta_workforce_gap_fte_p95 > 0);

  assert.equal(study.municipalCapacityRows.length, 10 * 72);
  const municipalRows = buildCitizenDemandMunicipalCapacityCsvRows(study);
  assert.equal(municipalRows.length, 10 * 72);
  const accessCase = study.cases.find(item =>
    item.profileId === "primary_care_equity_and_prehospital_referral" && item.intensity === "high"
  );
  const baselineMap = new Map(study.municipalCapacityRows
    .filter(row => row.caseId === "citizen_demand_reference_baseline")
    .map(row => [row.municipalityCode + "|" + row.resourceCode, row.capacityP50]));
  const stressedTargetRows = study.municipalCapacityRows.filter(row =>
    row.caseId === accessCase.caseId &&
    accessCase.affectedMunicipalityCodes.includes(row.municipalityCode)
  );
  assert.equal(stressedTargetRows.length, 6 * 4);
  assert.ok(stressedTargetRows.every(row =>
    row.capacityP50 < baselineMap.get(row.municipalityCode + "|" + row.resourceCode)
  ));
});
