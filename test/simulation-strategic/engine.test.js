import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  STRATEGIC_SCENARIOS,
  runStrategicSimulation,
  validateStrategicConfig
} from "../../simulation/strategic/engine.js";

const fixtureUrl = new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url);
const fixture = JSON.parse(await readFile(fixtureUrl, "utf8"));

test("validates the synthetic hospital configuration and excludes medication inventory scope", () => {
  const validated = validateStrategicConfig(fixture);
  assert.equal(validated.metadata.dataClassification, "synthetic_only");
  assert.equal(validated.supplies.length, 7);
  assert.equal(validated.workforce.roles.length, 4);
  assert.equal(validated.equipmentAssets.length, 4);
  assert.ok(validated.equipmentAssets.every(asset => asset.capacityCode));
  assert.ok(validated.workforce.roles.every(role => role.baselineFilledFte <= role.baselineFundedFte));
  assert.equal(STRATEGIC_SCENARIOS.length, 7);

  const medication = structuredClone(fixture);
  medication.supplies[0].category = "medication";
  assert.throws(() => validateStrategicConfig(medication), /approved general hospital supply category/);
});

test("rejects unsupported horizon, duplicate resources and unsubstantiated institutional validation", () => {
  const tooLong = structuredClone(fixture);
  tooLong.horizonYears = 26;
  assert.throws(() => validateStrategicConfig(tooLong), /horizonYears/);

  const duplicate = structuredClone(fixture);
  duplicate.supplies[1].code = duplicate.supplies[0].code;
  assert.throws(() => validateStrategicConfig(duplicate), /duplicate code/);

  const unsubstantiated = structuredClone(fixture);
  unsubstantiated.metadata.dataClassification = "institution_validated";
  assert.throws(() => validateStrategicConfig(unsubstantiated), /external governance outcome/);
});

test("same configuration and seed produce byte-for-byte equivalent scenario results", () => {
  const options = { seed: 20270101, replications: 8, scenarioIds: ["baseline", "supplier_disruption"] };
  const first = runStrategicSimulation(fixture, options);
  const second = runStrategicSimulation(fixture, options);
  assert.deepEqual(first, second);
  assert.match(first.metadata.configSha256, /^[a-f0-9]{64}$/);
});

test("projects annual hospital demand, supply demand and cumulative platform records", () => {
  const result = runStrategicSimulation(fixture, {
    seed: 701,
    replications: 12,
    scenarioIds: ["baseline"]
  });
  const years = result.scenarios[0].years;
  assert.equal(years.length, 14);
  assert.equal(years[0].year, 2027);
  assert.equal(years.at(-1).year, 2040);
  assert.ok(years.at(-1).estimatedPopulation.p50 > years[0].estimatedPopulation.p50);
  assert.ok(years.at(-1).supply.demandUnits.p50 > years[0].supply.demandUnits.p50);
  assert.ok(years.at(-1).platform.cumulativeRecords.p50 > years[0].platform.cumulativeRecords.p50);
  assert.ok(years.at(-1).platform.storageUsedGb.p50 > years[0].platform.storageUsedGb.p50);
});

test("budget constraints are explicit and monthly procurement spend never exceeds its budget", () => {
  const constrained = structuredClone(fixture);
  constrained.horizonYears = 2;
  constrained.supplies = [{
    code: "CRITICAL-ITEM",
    label: "Synthetic critical consumable",
    category: "medical_consumable",
    criticality: "critical",
    baseMonthlyDemandUnits: 10,
    initialOnHandUnits: 0,
    reorderPointUnits: 100,
    orderQuantityUnits: 100,
    maxStorageUnits: 500,
    averageLeadTimeMonths: 1,
    leadTimeStdDevMonths: 0,
    supplierReliability: 1,
    demandVolatility: 0,
    demandElasticity: 1,
    unitCostMxn: 1000,
    maxDeliveryRetries: 0
  }];
  constrained.economy.annualProcurementBudgetMxn = 120000;
  const result = runStrategicSimulation(constrained, {
    seed: 123,
    replications: 5,
    scenarioIds: ["baseline", "budget_squeeze"]
  });
  for (const scenario of result.scenarios) {
    for (const year of scenario.years) {
      assert.ok(year.supply.procurementSpendMxn.p95 <= year.supply.budgetAvailableMxn.p95 + 0.01);
    }
  }
  const fiscal = result.scenarios.find(scenario => scenario.id === "budget_squeeze");
  assert.ok(fiscal.years[0].supply.budgetConstrainedOrders.p50 > 0);
});

test("detects hospital capacity pressure and reports the first risk year", () => {
  const constrained = structuredClone(fixture);
  constrained.horizonYears = 5;
  constrained.hospitalCapacity = [{
    code: "BEDS",
    label: "Synthetic bed-days",
    baselineCapacityUnits: 100,
    baselineDemandUnits: 96,
    annualCapacityGrowthRate: 0,
    demandElasticity: 1,
    warningUtilization: 0.9
  }];
  constrained.equipmentAssets = [{
    ...constrained.equipmentAssets[0],
    code: "BEDS-EQUIPMENT",
    capacityCode: "BEDS"
  }];
  const result = runStrategicSimulation(constrained, {
    seed: 8,
    replications: 10,
    scenarioIds: ["baseline"]
  });
  assert.equal(result.scenarios[0].firstBreach.hospitalCapacity.year, 2027);
  assert.ok(result.scenarios[0].years[0].riskFlags.some(flag => flag.code === "BEDS"));
});

test("equipment downtime reduces dependent hospital capacity and underfunded maintenance/replacement creates separate risks", () => {
  const constrained = structuredClone(fixture);
  constrained.horizonYears = 5;
  constrained.equipment.annualMaintenanceBudgetMxn = 1;
  constrained.equipment.annualCapitalReplacementBudgetMxn = 1;
  constrained.equipmentAssets = [{
    code: "CRITICAL-EQUIPMENT",
    label: "Synthetic critical equipment group",
    capacityCode: "INPATIENT-BED-DAYS",
    baselineInstalledUnits: 10,
    initialMeanAgeYears: 14,
    usefulLifeYears: 10,
    annualFailuresPerUnit: 2,
    ageRelatedFailureRatePerYear: 0.5,
    meanTimeToRepairDays: 12,
    preventiveMaintenanceDaysPerUnitYear: 30,
    annualReplacementRate: 0.5,
    replacementLeadTimeMonths: 24,
    replacementUnitCostMxn: 1000000,
    annualMaintenanceCostPerUnitMxn: 1000000,
    capacityDependencyWeight: 1,
    warningAvailability: 0.99
  }];
  const result = runStrategicSimulation(constrained, {
    seed: 177,
    replications: 30,
    scenarioIds: ["baseline"]
  });
  const scenario = result.scenarios[0];
  const firstYear = scenario.years[0];
  const asset = firstYear.equipment.assets[0];
  const bedCapacity = firstYear.hospitalCapacity.find(item => item.code === "INPATIENT-BED-DAYS");

  assert.ok(asset.availability.p05 < 0.99);
  assert.ok(asset.correctiveDowntimeDays.p95 > 0);
  assert.ok(asset.maintenanceBudgetCoverage.p05 < 0.01);
  assert.ok(firstYear.equipment.maintenanceBudgetUtilization.p95 > 1);
  assert.ok(firstYear.equipment.replacementBacklogUnits.p95 > 0);
  assert.ok(bedCapacity.equipmentAvailabilityFactor.p50 < 1);
  assert.ok(bedCapacity.capacityUnits.p50 < constrained.hospitalCapacity[0].baselineCapacityUnits);
  assert.ok(firstYear.riskFlags.some(flag => flag.domain === "equipment"));
  assert.ok(firstYear.riskFlags.some(flag => flag.domain === "maintenance_budget"));
  assert.equal(scenario.firstBreach.equipment.year, constrained.baseYear);
  assert.equal(scenario.firstBreach.maintenanceBudget.year, constrained.baseYear);
  assert.equal(scenario.firstBreach.equipmentReplacement.year, constrained.baseYear);
});

test("equipment replacement pipeline respects delivery lead time instead of restoring assets immediately", () => {
  const constrained = structuredClone(fixture);
  constrained.horizonYears = 4;
  constrained.equipment.annualMaintenanceBudgetMxn = 100000000;
  constrained.equipment.annualCapitalReplacementBudgetMxn = 100000000;
  constrained.equipmentAssets = [{
    code: "LONG-LEAD-ASSET",
    label: "Synthetic long-lead equipment",
    capacityCode: "INPATIENT-BED-DAYS",
    baselineInstalledUnits: 10,
    initialMeanAgeYears: 9,
    usefulLifeYears: 10,
    annualFailuresPerUnit: 0,
    ageRelatedFailureRatePerYear: 0,
    meanTimeToRepairDays: 0,
    preventiveMaintenanceDaysPerUnitYear: 0,
    annualReplacementRate: 0.2,
    replacementLeadTimeMonths: 24,
    replacementUnitCostMxn: 1000,
    annualMaintenanceCostPerUnitMxn: 0,
    capacityDependencyWeight: 1,
    warningAvailability: 0.8
  }];
  const result = runStrategicSimulation(constrained, {
    seed: 19,
    replications: 4,
    scenarioIds: ["baseline"]
  });
  const years = result.scenarios[0].years;
  assert.ok(years[0].equipment.assets[0].replacementOrderedUnits.p50 > 0);
  assert.equal(years[0].equipment.assets[0].replacementDeliveredUnits.p50, 0);
  assert.equal(years[1].equipment.assets[0].replacementDeliveredUnits.p50, 0);
  assert.ok(years[2].equipment.assets[0].replacementDeliveredUnits.p50 > 0);
});

test("projects staffing availability, vacancies, attrition, recruitment and payroll separately from procurement", () => {
  const constrained = structuredClone(fixture);
  constrained.horizonYears = 5;
  const baseline = runStrategicSimulation(constrained, {
    seed: 811,
    replications: 30,
    scenarioIds: ["baseline"]
  });
  const fiscal = runStrategicSimulation(constrained, {
    seed: 811,
    replications: 30,
    scenarioIds: ["budget_squeeze"]
  });
  const first = baseline.scenarios[0].years[0];
  const fiscalFirst = fiscal.scenarios[0].years[0];

  assert.equal(first.workforce.roles.length, constrained.workforce.roles.length);
  assert.ok(first.workforce.filledFte.p50 > 0);
  assert.ok(first.workforce.availableFte.p50 < first.workforce.filledFte.p50);
  assert.ok(first.workforce.vacancyFte.p50 >= 0);
  assert.ok(first.workforce.hiresFte.p50 >= 0);
  assert.ok(first.workforce.leaversFte.p50 >= 0);
  assert.ok(first.workforce.payrollSpendMxn.p95 > 0);
  assert.ok(first.workforce.payrollBudgetMxn.p95 > 0);
  assert.equal(
    fiscalFirst.workforce.payrollBudgetMxn.p50,
    first.workforce.payrollBudgetMxn.p50,
    "procurement budget squeeze must not silently reduce the payroll envelope"
  );
  assert.ok(fiscalFirst.supply.budgetAvailableMxn.p50 <
    first.supply.budgetAvailableMxn.p50);
  assert.ok(baseline.scenarios[0].firstBreach.workforce);
  assert.ok(first.riskFlags.some(flag => flag.domain === "workforce"));
  assert.notEqual(first.workforce.payrollSpendMxn.p95, first.supply.procurementSpendMxn.p95);
});

test("workforce hiring is capped by recruitment capacity and demand pressure is visible as a role-level gap", () => {
  const constrained = structuredClone(fixture);
  constrained.horizonYears = 3;
  for (const role of constrained.workforce.roles) {
    role.annualHiringCapacityFte = 0;
    role.annualAttritionRate = 0;
    role.annualAttritionStdDev = 0;
    role.monthlyAbsenceRate = 0;
    role.monthlyAbsenceStdDev = 0;
    role.annualCapacityGrowthRate = 0;
  }
  const result = runStrategicSimulation(constrained, {
    seed: 17,
    replications: 2,
    scenarioIds: ["baseline"]
  });
  const roles = result.scenarios[0].years[0].workforce.roles;
  assert.ok(roles.every(role => role.hiresFte.p50 === 0));
  assert.ok(roles.every(role => role.filledFte.p50 === role.openingFilledFte?.p50 || role.filledFte.p50 <= role.openingFilledFte?.p50));
  assert.ok(roles.some(role => role.gapFte.p50 > 0));
});

test("detects platform storage and write-capacity pressure as separate dimensions", () => {
  const constrained = structuredClone(fixture);
  constrained.horizonYears = 3;
  constrained.platformCapacity.initialStorageUsedGb = 9;
  constrained.platformCapacity.baseStorageCapacityGb = 10;
  constrained.platformCapacity.annualStorageExpansionGb = 0;
  constrained.platformCapacity.basePeakWritesPerSecond = 50;
  constrained.platformCapacity.baseWriteCapacityPerSecond = 40;
  const result = runStrategicSimulation(constrained, {
    seed: 44,
    replications: 8,
    scenarioIds: ["baseline"]
  });
  const scenario = result.scenarios[0];
  assert.equal(scenario.firstBreach.platformCapacity.code, "storage");
  assert.ok(scenario.years[0].riskFlags.some(flag => flag.domain === "platform_capacity" && flag.code === "write_throughput"));
});

test("scenario catalogue covers demographic, epidemiological, fiscal, supplier and investment shocks", () => {
  const ids = STRATEGIC_SCENARIOS.map(scenario => scenario.id);
  assert.deepEqual(ids, [
    "baseline",
    "demographic_pressure",
    "epidemiological_pressure",
    "budget_squeeze",
    "supplier_disruption",
    "resilience_investment",
    "combined_stress"
  ]);
  const result = runStrategicSimulation(fixture, {
    seed: 909,
    replications: 6,
    scenarioIds: ["baseline", "resilience_investment"]
  });
  const investment = result.scenarios.find(scenario => scenario.id === "resilience_investment");
  assert.ok(investment.years[1].hospitalCapacity[0].capacityUnits.p50 >
    result.scenarios[0].years[1].hospitalCapacity[0].capacityUnits.p50);
});
