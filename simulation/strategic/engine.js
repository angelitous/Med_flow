import { createHash } from "node:crypto";

export const STRATEGIC_SIMULATION_VERSION = "0.2.0";

const SUPPLY_CATEGORIES = new Set([
  "medical_consumable",
  "ppe_biosecurity",
  "laboratory_consumable",
  "cleaning_sanitation",
  "linen_laundry",
  "food_service",
  "medical_gas",
  "utilities",
  "maintenance_spare",
  "equipment_asset",
  "it_digital"
]);
const CRITICALITY_RANK = { critical: 0, essential: 1, routine: 2 };
const DATA_CLASSIFICATIONS = new Set([
  "synthetic_only",
  "public_data_baseline",
  "public_data_seeded_synthetic",
  "site_calibrated",
  "institution_validated"
]);

export const STRATEGIC_SCENARIOS = Object.freeze([
  {
    id: "baseline",
    label: "Baseline",
    assumptions: "Current declared assumptions continue without an additional shock or intervention.",
    populationGrowthAdd: 0,
    agingGrowthAdd: 0,
    epidemiologyGrowthAdd: 0,
    policyDemandAdd: 0,
    budgetMultiplier: 1,
    budgetGrowthAdjustment: 0,
    priceInflationAdd: 0,
    disruptionProbability: 0,
    disruptionDelayMonths: 0,
    supplierReliabilityMultiplier: 1,
    reorderPolicyMultiplier: 1,
    capacityGrowthBonus: 0,
    storageExpansionBonusGb: 0,
    writeCapacityGrowthBonus: 0,
    concurrencyCapacityGrowthBonus: 0
  },
  {
    id: "demographic_pressure",
    label: "Demographic pressure",
    assumptions: "Higher population growth and additional aging-related service demand; exploratory deltas, not a demographic forecast.",
    populationGrowthAdd: 0.012,
    agingGrowthAdd: 0.008,
    epidemiologyGrowthAdd: 0,
    policyDemandAdd: 0,
    budgetMultiplier: 1,
    budgetGrowthAdjustment: 0,
    priceInflationAdd: 0,
    disruptionProbability: 0,
    disruptionDelayMonths: 0,
    supplierReliabilityMultiplier: 1,
    reorderPolicyMultiplier: 1,
    capacityGrowthBonus: 0,
    storageExpansionBonusGb: 0,
    writeCapacityGrowthBonus: 0,
    concurrencyCapacityGrowthBonus: 0
  },
  {
    id: "epidemiological_pressure",
    label: "Epidemiological pressure",
    assumptions: "Additional annual service-demand growth representing a synthetic epidemiological pressure scenario.",
    populationGrowthAdd: 0,
    agingGrowthAdd: 0,
    epidemiologyGrowthAdd: 0.018,
    policyDemandAdd: 0,
    budgetMultiplier: 1,
    budgetGrowthAdjustment: 0,
    priceInflationAdd: 0,
    disruptionProbability: 0,
    disruptionDelayMonths: 0,
    supplierReliabilityMultiplier: 1,
    reorderPolicyMultiplier: 1,
    capacityGrowthBonus: 0,
    storageExpansionBonusGb: 0,
    writeCapacityGrowthBonus: 0,
    concurrencyCapacityGrowthBonus: 0
  },
  {
    id: "budget_squeeze",
    label: "Budget squeeze",
    assumptions: "Lower procurement budget, slower budget growth and higher price inflation; illustrative fiscal stress.",
    populationGrowthAdd: 0,
    agingGrowthAdd: 0,
    epidemiologyGrowthAdd: 0,
    policyDemandAdd: 0,
    budgetMultiplier: 0.7,
    budgetGrowthAdjustment: -0.025,
    priceInflationAdd: 0.03,
    disruptionProbability: 0,
    disruptionDelayMonths: 0,
    supplierReliabilityMultiplier: 1,
    reorderPolicyMultiplier: 1,
    capacityGrowthBonus: 0,
    storageExpansionBonusGb: 0,
    writeCapacityGrowthBonus: 0,
    concurrencyCapacityGrowthBonus: 0
  },
  {
    id: "supplier_disruption",
    label: "Supplier disruption",
    assumptions: "More frequent delivery disruption, longer lead times and reduced supplier reliability.",
    populationGrowthAdd: 0,
    agingGrowthAdd: 0,
    epidemiologyGrowthAdd: 0,
    policyDemandAdd: 0,
    budgetMultiplier: 1,
    budgetGrowthAdjustment: 0,
    priceInflationAdd: 0,
    disruptionProbability: 0.18,
    disruptionDelayMonths: 2,
    supplierReliabilityMultiplier: 0.82,
    reorderPolicyMultiplier: 1,
    capacityGrowthBonus: 0,
    storageExpansionBonusGb: 0,
    writeCapacityGrowthBonus: 0,
    concurrencyCapacityGrowthBonus: 0
  },
  {
    id: "resilience_investment",
    label: "Resilience investment",
    assumptions: "Higher safety stock and investment in hospital and digital capacity; implementation costs are not yet optimized.",
    populationGrowthAdd: 0,
    agingGrowthAdd: 0,
    epidemiologyGrowthAdd: 0,
    policyDemandAdd: 0,
    budgetMultiplier: 1.15,
    budgetGrowthAdjustment: 0,
    priceInflationAdd: 0,
    disruptionProbability: 0,
    disruptionDelayMonths: 0,
    supplierReliabilityMultiplier: 1,
    reorderPolicyMultiplier: 1.35,
    capacityGrowthBonus: 0.025,
    storageExpansionBonusGb: 30,
    writeCapacityGrowthBonus: 0.08,
    concurrencyCapacityGrowthBonus: 0.08
  },
  {
    id: "combined_stress",
    label: "Combined stress",
    assumptions: "Concurrent demographic, epidemiological, fiscal, inflationary and supplier pressures.",
    populationGrowthAdd: 0.01,
    agingGrowthAdd: 0.004,
    epidemiologyGrowthAdd: 0.012,
    policyDemandAdd: 0,
    budgetMultiplier: 0.75,
    budgetGrowthAdjustment: -0.015,
    priceInflationAdd: 0.025,
    disruptionProbability: 0.12,
    disruptionDelayMonths: 2,
    supplierReliabilityMultiplier: 0.86,
    reorderPolicyMultiplier: 1,
    capacityGrowthBonus: 0,
    storageExpansionBonusGb: 0,
    writeCapacityGrowthBonus: 0,
    concurrencyCapacityGrowthBonus: 0
  }
]);

function fail(path, message) {
  throw new TypeError(path + ": " + message);
}

function requireObject(value, path) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path, "must be an object");
}

function requireNumber(value, path, { min = 0, max = Number.POSITIVE_INFINITY, exclusiveMin = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      (exclusiveMin ? value <= min : value < min) || value > max) {
    fail(path, "must be a finite number in the permitted range");
  }
}

function requireRate(value, path, min = -0.25, max = 0.5) {
  requireNumber(value, path, { min, max });
}

function requiredText(value, path) {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > 120) {
    fail(path, "must be a non-empty string of at most 120 characters");
  }
}

function assertUnique(items, key, path) {
  const seen = new Set();
  for (const item of items) {
    const value = item?.[key];
    if (seen.has(value)) fail(path, "contains duplicate " + key + ": " + String(value));
    seen.add(value);
  }
}

export function validateStrategicConfig(config) {
  requireObject(config, "config");
  requireObject(config.metadata, "metadata");
  requiredText(config.metadata.modelName, "metadata.modelName");
  if (!DATA_CLASSIFICATIONS.has(config.metadata.dataClassification)) {
    fail("metadata.dataClassification", "unsupported evidence classification");
  }
  if (config.metadata.dataClassification === "institution_validated") {
    fail("metadata.dataClassification", "institutional validation is an external governance outcome and cannot be asserted by a simulation configuration");
  }
  if (config.metadata.dataClassification === "site_calibrated") {
    requiredText(config.metadata.calibrationEvidenceReference, "metadata.calibrationEvidenceReference");
  }

  requireNumber(config.baseYear, "baseYear", { min: 2000, max: 2200 });
  if (!Number.isInteger(config.baseYear)) fail("baseYear", "must be an integer");
  requireNumber(config.horizonYears, "horizonYears", { min: 1, max: 25 });
  if (!Number.isInteger(config.horizonYears)) fail("horizonYears", "must be an integer between 1 and 25");

  requireObject(config.demography, "demography");
  requireNumber(config.demography.population, "demography.population", { min: 1 });
  requireRate(config.demography.annualPopulationGrowthRate, "demography.annualPopulationGrowthRate", -0.1, 0.2);
  requireRate(config.demography.annualAgingDemandGrowthRate, "demography.annualAgingDemandGrowthRate", -0.1, 0.2);

  requireObject(config.epidemiology, "epidemiology");
  requireRate(config.epidemiology.annualServiceDemandGrowthRate, "epidemiology.annualServiceDemandGrowthRate", -0.2, 0.3);

  requireObject(config.policy, "policy");
  requireRate(config.policy.annualServiceDemandAdjustmentRate, "policy.annualServiceDemandAdjustmentRate", -0.2, 0.2);

  requireObject(config.economy, "economy");
  requireNumber(config.economy.annualProcurementBudgetMxn, "economy.annualProcurementBudgetMxn", { min: 1 });
  requireRate(config.economy.annualProcurementBudgetGrowthRate, "economy.annualProcurementBudgetGrowthRate", -0.5, 0.5);
  requireRate(config.economy.annualPriceInflationRate, "economy.annualPriceInflationRate", -0.1, 0.8);

  if (!Array.isArray(config.supplies) || config.supplies.length === 0 || config.supplies.length > 500) {
    fail("supplies", "must contain between 1 and 500 supply items");
  }
  assertUnique(config.supplies, "code", "supplies");
  for (const [index, item] of config.supplies.entries()) {
    const path = "supplies[" + index + "]";
    requireObject(item, path);
    requiredText(item.code, path + ".code");
    requiredText(item.label, path + ".label");
    if (!SUPPLY_CATEGORIES.has(item.category)) fail(path + ".category", "is not an approved general hospital supply category");
    if (!Object.hasOwn(CRITICALITY_RANK, item.criticality)) fail(path + ".criticality", "must be critical, essential or routine");
    requireNumber(item.baseMonthlyDemandUnits, path + ".baseMonthlyDemandUnits", { min: 0, exclusiveMin: true });
    requireNumber(item.initialOnHandUnits, path + ".initialOnHandUnits");
    requireNumber(item.reorderPointUnits, path + ".reorderPointUnits");
    requireNumber(item.orderQuantityUnits, path + ".orderQuantityUnits", { min: 0, exclusiveMin: true });
    requireNumber(item.maxStorageUnits, path + ".maxStorageUnits", { min: 0, exclusiveMin: true });
    if (item.initialOnHandUnits > item.maxStorageUnits) fail(path, "initial stock exceeds maxStorageUnits");
    requireNumber(item.averageLeadTimeMonths, path + ".averageLeadTimeMonths", { min: 0, max: 24 });
    requireNumber(item.leadTimeStdDevMonths, path + ".leadTimeStdDevMonths", { min: 0, max: 12 });
    requireNumber(item.supplierReliability, path + ".supplierReliability", { min: 0, max: 1 });
    requireNumber(item.demandVolatility, path + ".demandVolatility", { min: 0, max: 1 });
    requireNumber(item.demandElasticity, path + ".demandElasticity", { min: 0, max: 3 });
    requireNumber(item.unitCostMxn, path + ".unitCostMxn", { min: 0, exclusiveMin: true });
    requireNumber(item.maxDeliveryRetries, path + ".maxDeliveryRetries", { min: 0, max: 5 });
    if (!Number.isInteger(item.maxDeliveryRetries)) fail(path + ".maxDeliveryRetries", "must be an integer");
  }

  if (!Array.isArray(config.hospitalCapacity) || config.hospitalCapacity.length === 0 || config.hospitalCapacity.length > 100) {
    fail("hospitalCapacity", "must contain between 1 and 100 capacity resources");
  }
  assertUnique(config.hospitalCapacity, "code", "hospitalCapacity");
  for (const [index, resource] of config.hospitalCapacity.entries()) {
    const path = "hospitalCapacity[" + index + "]";
    requireObject(resource, path);
    requiredText(resource.code, path + ".code");
    requiredText(resource.label, path + ".label");
    requireNumber(resource.baselineCapacityUnits, path + ".baselineCapacityUnits", { min: 0, exclusiveMin: true });
    requireNumber(resource.baselineDemandUnits, path + ".baselineDemandUnits", { min: 0 });
    requireRate(resource.annualCapacityGrowthRate, path + ".annualCapacityGrowthRate", -0.25, 0.5);
    requireNumber(resource.demandElasticity, path + ".demandElasticity", { min: 0, max: 3 });
    requireNumber(resource.warningUtilization, path + ".warningUtilization", { min: 0.5, max: 1.5 });
  }

  requireObject(config.workforce, "workforce");
  const workforce = config.workforce;
  requireNumber(workforce.annualPayrollBudgetMxn, "workforce.annualPayrollBudgetMxn", { min: 1 });
  requireRate(workforce.annualPayrollBudgetGrowthRate, "workforce.annualPayrollBudgetGrowthRate", -0.5, 0.5);
  requireRate(workforce.annualWageInflationRate, "workforce.annualWageInflationRate", -0.1, 0.8);
  if (!Array.isArray(workforce.roles) || workforce.roles.length === 0 || workforce.roles.length > 100) {
    fail("workforce.roles", "must contain between 1 and 100 staffing roles");
  }
  assertUnique(workforce.roles, "code", "workforce.roles");
  for (const [index, role] of workforce.roles.entries()) {
    const path = "workforce.roles[" + index + "]";
    requireObject(role, path);
    requiredText(role.code, path + ".code");
    requiredText(role.label, path + ".label");
    requireNumber(role.baselineFundedFte, path + ".baselineFundedFte", { min: 0, exclusiveMin: true });
    requireNumber(role.baselineFilledFte, path + ".baselineFilledFte", { min: 0 });
    if (role.baselineFilledFte > role.baselineFundedFte) {
      fail(path, "baselineFilledFte cannot exceed baselineFundedFte");
    }
    requireNumber(role.baselineDemandFte, path + ".baselineDemandFte", { min: 0, exclusiveMin: true });
    requireNumber(role.annualHiringCapacityFte, path + ".annualHiringCapacityFte");
    requireRate(role.annualHiringCapacityGrowthRate, path + ".annualHiringCapacityGrowthRate", -0.2, 1);
    requireNumber(role.annualAttritionRate, path + ".annualAttritionRate", { min: 0, max: 0.5 });
    requireNumber(role.annualAttritionStdDev, path + ".annualAttritionStdDev", { min: 0, max: 0.25 });
    requireNumber(role.monthlyAbsenceRate, path + ".monthlyAbsenceRate", { min: 0, max: 0.5 });
    requireNumber(role.monthlyAbsenceStdDev, path + ".monthlyAbsenceStdDev", { min: 0, max: 0.25 });
    requireRate(role.annualCapacityGrowthRate, path + ".annualCapacityGrowthRate", -0.25, 0.5);
    requireNumber(role.demandElasticity, path + ".demandElasticity", { min: 0, max: 3 });
    requireNumber(role.monthlySalaryMxn, path + ".monthlySalaryMxn", { min: 0, exclusiveMin: true });
    requireNumber(role.warningUtilization, path + ".warningUtilization", { min: 0.5, max: 1.5 });
  }

  requireObject(config.platformCapacity, "platformCapacity");
  const platform = config.platformCapacity;
  for (const key of [
    "initialStorageUsedGb", "baseStorageCapacityGb", "annualStorageExpansionGb",
    "basePeakWritesPerSecond", "baseWriteCapacityPerSecond",
    "annualPeakWriteDemandGrowthRate", "annualWriteCapacityGrowthRate",
    "basePeakConcurrentUsers", "baseConcurrentUserCapacity",
    "annualConcurrentUserGrowthRate", "annualConcurrentCapacityGrowthRate"
  ]) {
    if (!Object.hasOwn(platform, key)) fail("platformCapacity." + key, "is required");
  }
  requireNumber(platform.initialStorageUsedGb, "platformCapacity.initialStorageUsedGb");
  requireNumber(platform.baseStorageCapacityGb, "platformCapacity.baseStorageCapacityGb", { min: 0, exclusiveMin: true });
  if (platform.initialStorageUsedGb > platform.baseStorageCapacityGb) fail("platformCapacity", "initial storage exceeds base storage capacity");
  requireNumber(platform.annualStorageExpansionGb, "platformCapacity.annualStorageExpansionGb");
  requireNumber(platform.basePeakWritesPerSecond, "platformCapacity.basePeakWritesPerSecond", { min: 0, exclusiveMin: true });
  requireNumber(platform.baseWriteCapacityPerSecond, "platformCapacity.baseWriteCapacityPerSecond", { min: 0, exclusiveMin: true });
  requireRate(platform.annualPeakWriteDemandGrowthRate, "platformCapacity.annualPeakWriteDemandGrowthRate", -0.2, 1);
  requireRate(platform.annualWriteCapacityGrowthRate, "platformCapacity.annualWriteCapacityGrowthRate", -0.2, 1);
  requireNumber(platform.basePeakConcurrentUsers, "platformCapacity.basePeakConcurrentUsers", { min: 0, exclusiveMin: true });
  requireNumber(platform.baseConcurrentUserCapacity, "platformCapacity.baseConcurrentUserCapacity", { min: 0, exclusiveMin: true });
  requireRate(platform.annualConcurrentUserGrowthRate, "platformCapacity.annualConcurrentUserGrowthRate", -0.2, 1);
  requireRate(platform.annualConcurrentCapacityGrowthRate, "platformCapacity.annualConcurrentCapacityGrowthRate", -0.2, 1);
  if (!Array.isArray(platform.recordDomains) || platform.recordDomains.length === 0 || platform.recordDomains.length > 100) {
    fail("platformCapacity.recordDomains", "must contain between 1 and 100 record domains");
  }
  assertUnique(platform.recordDomains, "code", "platformCapacity.recordDomains");
  for (const [index, domain] of platform.recordDomains.entries()) {
    const path = "platformCapacity.recordDomains[" + index + "]";
    requireObject(domain, path);
    requiredText(domain.code, path + ".code");
    requiredText(domain.label, path + ".label");
    requireNumber(domain.baselineAnnualRecords, path + ".baselineAnnualRecords", { min: 0 });
    requireRate(domain.annualGrowthRate, path + ".annualGrowthRate", -0.5, 1);
    requireNumber(domain.activityElasticity, path + ".activityElasticity", { min: 0, max: 3 });
    requireNumber(domain.averageRecordBytes, path + ".averageRecordBytes", { min: 1, max: 100000000 });
    const minimumDemandGrowth = config.demography.annualPopulationGrowthRate +
      config.demography.annualAgingDemandGrowthRate +
      config.epidemiology.annualServiceDemandGrowthRate +
      config.policy.annualServiceDemandAdjustmentRate;
    if (domain.annualGrowthRate + minimumDemandGrowth * domain.activityElasticity <= -0.95) {
      fail(path, "combined annual record growth must remain above -95%");
    }
  }

  return structuredClone(config);
}

export function createSeededRandom(seed) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("seed must be an unsigned 32-bit integer");
  }
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function normalRandom(random) {
  const u1 = Math.max(Number.EPSILON, random());
  const u2 = random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function quantile(values, probability) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return Number(sorted[lower].toFixed(6));
  const value = sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
  return Number(value.toFixed(6));
}

function summarize(values) {
  const clean = values.filter(Number.isFinite);
  if (clean.length === 0) return { p05: null, p50: null, p95: null, mean: null };
  const mean = clean.reduce((sum, value) => sum + value, 0) / clean.length;
  return {
    p05: quantile(clean, 0.05),
    p50: quantile(clean, 0.5),
    p95: quantile(clean, 0.95),
    mean: Number(mean.toFixed(6))
  };
}

function scenarioDemandGrowth(config, scenario) {
  return config.demography.annualPopulationGrowthRate +
    config.demography.annualAgingDemandGrowthRate +
    config.epidemiology.annualServiceDemandGrowthRate +
    config.policy.annualServiceDemandAdjustmentRate +
    scenario.populationGrowthAdd + scenario.agingGrowthAdd +
    scenario.epidemiologyGrowthAdd + scenario.policyDemandAdd;
}

function simulateWorkforceYear(config, scenario, yearOffset, demandFactor, workforceState, random) {
  const model = config.workforce;
  // Procurement budget shocks do not implicitly rewrite the payroll envelope.
  // Workforce fiscal assumptions are controlled by the separate payroll inputs
  // and the workforce-specific sensitivity factors.
  const payrollBudgetMxn = model.annualPayrollBudgetMxn *
    Math.pow(1 + model.annualPayrollBudgetGrowthRate, yearOffset);
  const wageFactor = Math.pow(1 + model.annualWageInflationRate, yearOffset);
  const roles = model.roles.map(role => {
    const openingFilledFte = workforceState.get(role.code);
    const attritionRate = Math.max(0, Math.min(1,
      role.annualAttritionRate + role.annualAttritionStdDev * normalRandom(random)
    ));
    const leaversFte = openingFilledFte * attritionRate;
    const retainedFte = Math.max(0, openingFilledFte - leaversFte);
    const capacityGrowth = role.annualCapacityGrowthRate + scenario.capacityGrowthBonus;
    const fundedFte = role.baselineFundedFte * Math.pow(1 + capacityGrowth, yearOffset);
    const hiringCapacityFte = role.annualHiringCapacityFte *
      Math.pow(1 + role.annualHiringCapacityGrowthRate, yearOffset);
    const hiresFte = Math.min(Math.max(0, fundedFte - retainedFte), hiringCapacityFte);
    const endingFilledFte = retainedFte + hiresFte;
    const averageFilledFte = (openingFilledFte + endingFilledFte) / 2;
    const absenceRate = Math.max(0, Math.min(0.75,
      role.monthlyAbsenceRate + role.monthlyAbsenceStdDev * normalRandom(random)
    ));
    const availableFte = averageFilledFte * (1 - absenceRate);
    const demandFte = role.baselineDemandFte * Math.pow(demandFactor, role.demandElasticity);
    // Keep the ratio finite so p95 aggregation does not discard a zero-staffing
    // role; the very large value intentionally surfaces a hard capacity breach.
    const utilization = demandFte > 0 ? demandFte / Math.max(availableFte, 1e-6) : 0;
    const payrollCostMxn = averageFilledFte * role.monthlySalaryMxn * 12 * wageFactor;
    const vacancyFte = Math.max(0, fundedFte - endingFilledFte);
    workforceState.set(role.code, endingFilledFte);
    return {
      code: role.code,
      label: role.label,
      municipalityCode: role.municipalityCode ?? null,
      municipalityName: role.municipalityName ?? null,
      warningUtilization: role.warningUtilization,
      openingFilledFte,
      fundedFte,
      filledFte: endingFilledFte,
      averageFilledFte,
      availableFte,
      demandFte,
      utilization,
      gapFte: Math.max(0, demandFte - availableFte),
      vacancyFte,
      vacancyRate: fundedFte > 0 ? vacancyFte / fundedFte : 0,
      leaversFte,
      hiresFte,
      attritionRate,
      absenceRate,
      payrollCostMxn
    };
  });
  const total = key => roles.reduce((sum, role) => sum + role[key], 0);
  const payrollSpendMxn = total("payrollCostMxn");
  const demandFte = total("demandFte");
  const availableFte = total("availableFte");
  const fundedFte = total("fundedFte");
  const filledFte = total("filledFte");
  const vacancyFte = total("vacancyFte");
  return {
    demandFte,
    availableFte,
    fundedFte,
    filledFte,
    vacancyFte,
    vacancyRate: fundedFte > 0 ? vacancyFte / fundedFte : 0,
    gapFte: Math.max(0, demandFte - availableFte),
    utilization: demandFte > 0 ? demandFte / Math.max(availableFte, 1e-6) : 0,
    payrollSpendMxn,
    payrollBudgetMxn,
    payrollBudgetUtilization: payrollBudgetMxn > 0 ? payrollSpendMxn / payrollBudgetMxn : Number.POSITIVE_INFINITY,
    payrollBudgetGapMxn: Math.max(0, payrollSpendMxn - payrollBudgetMxn),
    leaversFte: total("leaversFte"),
    hiresFte: total("hiresFte"),
    roles
  };
}

function leadTimeMonths(item, scenario, random) {
  const sampled = item.averageLeadTimeMonths +
    item.leadTimeStdDevMonths * normalRandom(random);
  return Math.max(1, Math.min(36, Math.round(sampled))) +
    (random() < scenario.disruptionProbability ? scenario.disruptionDelayMonths : 0);
}

function simulateReplication(config, scenario, seed) {
  const random = createSeededRandom(seed);
  const stock = new Map(config.supplies.map(item => [item.code, item.initialOnHandUnits]));
  const pipeline = new Map(config.supplies.map(item => [item.code, []]));
  const workforceState = new Map(config.workforce.roles.map(role => [role.code, role.baselineFilledFte]));
  const itemAnnual = new Map();
  let cumulativeRecords = 0;
  let cumulativeStorageGb = config.platformCapacity.initialStorageUsedGb;
  const demandGrowth = scenarioDemandGrowth(config, scenario);
  const criticalityOrdered = [...config.supplies].sort((a, b) =>
    CRITICALITY_RANK[a.criticality] - CRITICALITY_RANK[b.criticality] ||
    a.code.localeCompare(b.code)
  );

  const annualRows = [];
  for (let yearOffset = 0; yearOffset < config.horizonYears; yearOffset++) {
    const year = config.baseYear + yearOffset;
    const demandFactor = Math.pow(1 + demandGrowth, yearOffset);
    const priceFactor = Math.pow(
      1 + config.economy.annualPriceInflationRate + scenario.priceInflationAdd,
      yearOffset
    );
    const budgetFactor = Math.pow(
      1 + config.economy.annualProcurementBudgetGrowthRate + scenario.budgetGrowthAdjustment,
      yearOffset
    );
    const annualBudget = Math.max(0,
      config.economy.annualProcurementBudgetMxn * budgetFactor * scenario.budgetMultiplier
    );

    const annual = {
      year,
      estimatedPopulation: config.demography.population * Math.pow(
        1 + config.demography.annualPopulationGrowthRate + scenario.populationGrowthAdd,
        yearOffset
      ),
      supply: {
        demandUnits: 0, fulfilledUnits: 0, shortageUnits: 0, monthsWithStockout: 0,
        criticalStockoutMonths: 0, procurementSpendMxn: 0, budgetAvailableMxn: annualBudget,
        budgetConstrainedOrders: 0, failedDeliveries: 0, averageOnHandUnits: 0,
        items: new Map(config.supplies.map(item => [item.code, {
          code: item.code, label: item.label, criticality: item.criticality,
          demandUnits: 0, fulfilledUnits: 0, shortageUnits: 0, stockoutMonths: 0,
          averageOnHandUnits: 0, procurementSpendMxn: 0, ordersPlaced: 0,
          budgetConstrainedOrders: 0, failedDeliveries: 0
        }]))
      },
      capacity: [],
      platform: null
    };

    for (let monthInYear = 0; monthInYear < 12; monthInYear++) {
      const absoluteMonth = yearOffset * 12 + monthInYear;
      let monthlyBudgetRemaining = annualBudget / 12;
      let monthHadStockout = false;
      let monthHadCriticalStockout = false;

      for (const item of criticalityOrdered) {
        const itemPipeline = pipeline.get(item.code);
        let pendingIndex = 0;
        while (pendingIndex < itemPipeline.length) {
          const order = itemPipeline[pendingIndex];
          if (order.dueMonth > absoluteMonth) {
            pendingIndex++;
            continue;
          }
          if (random() <= order.deliveryReliability) {
            const availableSpace = Math.max(0, item.maxStorageUnits - stock.get(item.code));
            const received = Math.min(availableSpace, order.quantity);
            stock.set(item.code, stock.get(item.code) + received);
            itemPipeline.splice(pendingIndex, 1);
          } else if (order.retryCount < item.maxDeliveryRetries) {
            order.retryCount++;
            order.dueMonth = absoluteMonth + 1;
            pendingIndex++;
          } else {
            annual.supply.failedDeliveries++;
            annual.supply.items.get(item.code).failedDeliveries++;
            itemPipeline.splice(pendingIndex, 1);
          }
        }
      }

      for (const item of criticalityOrdered) {
        const itemStock = stock.get(item.code);
        const sampledDemand = Math.max(0, Math.round(
          item.baseMonthlyDemandUnits * Math.pow(demandFactor, item.demandElasticity) *
          Math.max(0, 1 + item.demandVolatility * normalRandom(random))
        ));
        const fulfilled = Math.min(itemStock, sampledDemand);
        const shortage = Math.max(0, sampledDemand - fulfilled);
        stock.set(item.code, itemStock - fulfilled);

        const metric = annual.supply.items.get(item.code);
        metric.demandUnits += sampledDemand;
        metric.fulfilledUnits += fulfilled;
        metric.shortageUnits += shortage;
        metric.averageOnHandUnits += stock.get(item.code);
        if (shortage > 0) {
          metric.stockoutMonths++;
          monthHadStockout = true;
          if (item.criticality === "critical") monthHadCriticalStockout = true;
        }

        annual.supply.demandUnits += sampledDemand;
        annual.supply.fulfilledUnits += fulfilled;
        annual.supply.shortageUnits += shortage;
      }

      if (monthHadStockout) annual.supply.monthsWithStockout++;
      if (monthHadCriticalStockout) annual.supply.criticalStockoutMonths++;

      for (const item of criticalityOrdered) {
        const currentStock = stock.get(item.code);
        const pendingUnits = pipeline.get(item.code).reduce((sum, order) => sum + order.quantity, 0);
        const inventoryPosition = currentStock + pendingUnits;
        const reorderPoint = item.reorderPointUnits * scenario.reorderPolicyMultiplier;
        if (inventoryPosition > reorderPoint) continue;

        const storageHeadroom = Math.max(0, item.maxStorageUnits - inventoryPosition);
        const desiredOrder = Math.min(
          item.orderQuantityUnits * scenario.reorderPolicyMultiplier,
          storageHeadroom
        );
        if (desiredOrder <= 0) continue;

        const unitCost = item.unitCostMxn * priceFactor;
        const affordableUnits = Math.floor(monthlyBudgetRemaining / unitCost);
        const orderQuantity = Math.min(desiredOrder, affordableUnits);
        if (orderQuantity < desiredOrder) {
          annual.supply.budgetConstrainedOrders++;
          annual.supply.items.get(item.code).budgetConstrainedOrders++;
        }
        if (orderQuantity <= 0) continue;

        const disruption = random() < scenario.disruptionProbability;
        const delay = leadTimeMonths(item, { ...scenario, disruptionProbability: 0 }, random) +
          (disruption ? scenario.disruptionDelayMonths : 0);
        const deliveryReliability = Math.max(0, Math.min(1,
          item.supplierReliability * scenario.supplierReliabilityMultiplier
        ));
        pipeline.get(item.code).push({
          quantity: orderQuantity,
          dueMonth: absoluteMonth + delay,
          retryCount: 0,
          deliveryReliability
        });
        const spend = orderQuantity * unitCost;
        monthlyBudgetRemaining -= spend;
        annual.supply.procurementSpendMxn += spend;
        annual.supply.items.get(item.code).procurementSpendMxn += spend;
        annual.supply.items.get(item.code).ordersPlaced++;
      }

      annual.supply.averageOnHandUnits += [...stock.values()].reduce((sum, value) => sum + value, 0);
    }

    for (const metric of annual.supply.items.values()) {
      metric.averageOnHandUnits /= 12;
    }
    annual.supply.averageOnHandUnits /= 12;
    annual.supply.fillRate = annual.supply.demandUnits > 0
      ? annual.supply.fulfilledUnits / annual.supply.demandUnits : 1;
    annual.supply.budgetUtilization = annualBudget > 0
      ? annual.supply.procurementSpendMxn / annualBudget : 0;

    annual.capacity = config.hospitalCapacity.map(resource => {
      const capacityGrowth = resource.annualCapacityGrowthRate + scenario.capacityGrowthBonus;
      const capacityUnits = resource.baselineCapacityUnits * Math.pow(1 + capacityGrowth, yearOffset);
      const demandUnits = resource.baselineDemandUnits *
        Math.pow(demandFactor, resource.demandElasticity);
      return {
        code: resource.code,
        label: resource.label,
        warningUtilization: resource.warningUtilization,
        capacityUnits,
        demandUnits,
        utilization: capacityUnits > 0 ? demandUnits / capacityUnits : Number.POSITIVE_INFINITY,
        gapUnits: Math.max(0, demandUnits - capacityUnits)
      };
    });

    annual.workforce = simulateWorkforceYear(
      config, scenario, yearOffset, demandFactor, workforceState, random
    );

    const platform = config.platformCapacity;
    const recordDomains = platform.recordDomains.map(domain => {
      const domainGrowth = domain.annualGrowthRate + demandGrowth * domain.activityElasticity;
      const annualRecords = Math.round(domain.baselineAnnualRecords * Math.pow(1 + domainGrowth, yearOffset));
      const storageGb = annualRecords * domain.averageRecordBytes / (1024 ** 3);
      return { code: domain.code, label: domain.label, annualRecords, storageGb };
    });
    const annualRecords = recordDomains.reduce((sum, domain) => sum + domain.annualRecords, 0);
    const annualStorageGb = recordDomains.reduce((sum, domain) => sum + domain.storageGb, 0);
    cumulativeRecords += annualRecords;
    cumulativeStorageGb += annualStorageGb;

    const storageCapacityGb = platform.baseStorageCapacityGb +
      (platform.annualStorageExpansionGb + scenario.storageExpansionBonusGb) * yearOffset;
    const peakWriteGrowth = platform.annualPeakWriteDemandGrowthRate + demandGrowth;
    const writeCapacityGrowth = platform.annualWriteCapacityGrowthRate + scenario.writeCapacityGrowthBonus;
    const concurrentDemandGrowth = platform.annualConcurrentUserGrowthRate + demandGrowth;
    const concurrentCapacityGrowth = platform.annualConcurrentCapacityGrowthRate +
      scenario.concurrencyCapacityGrowthBonus;
    const peakWritesPerSecond = platform.basePeakWritesPerSecond * Math.pow(1 + peakWriteGrowth, yearOffset);
    const writeCapacityPerSecond = platform.baseWriteCapacityPerSecond *
      Math.pow(1 + writeCapacityGrowth, yearOffset);
    const peakConcurrentUsers = platform.basePeakConcurrentUsers *
      Math.pow(1 + concurrentDemandGrowth, yearOffset);
    const concurrentUserCapacity = platform.baseConcurrentUserCapacity *
      Math.pow(1 + concurrentCapacityGrowth, yearOffset);

    annual.platform = {
      annualRecords,
      cumulativeRecords,
      recordDomains,
      annualStorageGb,
      storageUsedGb: cumulativeStorageGb,
      storageCapacityGb,
      storageUtilization: storageCapacityGb > 0 ? cumulativeStorageGb / storageCapacityGb : Number.POSITIVE_INFINITY,
      peakWritesPerSecond,
      writeCapacityPerSecond,
      writeUtilization: peakWritesPerSecond / writeCapacityPerSecond,
      peakConcurrentUsers,
      concurrentUserCapacity,
      concurrentUtilization: peakConcurrentUsers / concurrentUserCapacity
    };

    annualRows.push(annual);
  }
  return annualRows;
}

function summarizeRows(rows, config, scenario) {
  return Array.from({ length: config.horizonYears }, (_, yearIndex) => {
    const replications = rows.map(replication => replication[yearIndex]);
    const supplyKeys = [
      "demandUnits", "fulfilledUnits", "shortageUnits", "monthsWithStockout",
      "criticalStockoutMonths", "procurementSpendMxn", "budgetAvailableMxn",
      "budgetConstrainedOrders", "failedDeliveries", "averageOnHandUnits",
      "fillRate", "budgetUtilization"
    ];
    const supply = {};
    for (const key of supplyKeys) supply[key] = summarize(replications.map(row => row.supply[key]));
    supply.items = config.supplies.map(item => {
      const metrics = replications.map(row => row.supply.items.get(item.code));
      const keys = [
        "demandUnits", "fulfilledUnits", "shortageUnits", "stockoutMonths",
        "averageOnHandUnits", "procurementSpendMxn", "ordersPlaced",
        "budgetConstrainedOrders", "failedDeliveries"
      ];
      const result = { code: item.code, label: item.label, category: item.category, criticality: item.criticality };
      for (const key of keys) result[key] = summarize(metrics.map(metric => metric[key]));
      result.fillRate = summarize(metrics.map(metric =>
        metric.demandUnits > 0 ? metric.fulfilledUnits / metric.demandUnits : 1
      ));
      return result;
    });

    const capacity = config.hospitalCapacity.map(resource => {
      const metrics = replications.map(row => row.capacity.find(entry => entry.code === resource.code));
      return {
        code: resource.code,
        label: resource.label,
        warningUtilization: resource.warningUtilization,
        demandUnits: summarize(metrics.map(metric => metric.demandUnits)),
        capacityUnits: summarize(metrics.map(metric => metric.capacityUnits)),
        utilization: summarize(metrics.map(metric => metric.utilization)),
        gapUnits: summarize(metrics.map(metric => metric.gapUnits))
      };
    });

    const workforceKeys = [
      "demandFte", "availableFte", "fundedFte", "filledFte", "vacancyFte",
      "vacancyRate", "gapFte", "utilization", "payrollSpendMxn", "payrollBudgetMxn",
      "payrollBudgetUtilization", "payrollBudgetGapMxn", "leaversFte", "hiresFte"
    ];
    const workforce = {};
    for (const key of workforceKeys) {
      workforce[key] = summarize(replications.map(row => row.workforce[key]));
    }
    workforce.roles = config.workforce.roles.map(role => {
      const metrics = replications.map(row => row.workforce.roles.find(item => item.code === role.code));
      const keys = [
        "openingFilledFte", "fundedFte", "filledFte", "averageFilledFte", "availableFte",
        "demandFte", "utilization", "gapFte", "vacancyFte", "vacancyRate",
        "leaversFte", "hiresFte", "attritionRate", "absenceRate", "payrollCostMxn"
      ];
      const result = {
        code: role.code,
        label: role.label,
        municipalityCode: role.municipalityCode ?? null,
        municipalityName: role.municipalityName ?? null,
        warningUtilization: role.warningUtilization
      };
      for (const key of keys) result[key] = summarize(metrics.map(metric => metric[key]));
      return result;
    });

    const platformKeys = [
      "annualRecords", "cumulativeRecords", "annualStorageGb", "storageUsedGb",
      "storageCapacityGb", "storageUtilization", "peakWritesPerSecond",
      "writeCapacityPerSecond", "writeUtilization", "peakConcurrentUsers",
      "concurrentUserCapacity", "concurrentUtilization"
    ];
    const platform = {};
    for (const key of platformKeys) platform[key] = summarize(replications.map(row => row.platform[key]));
    platform.recordDomains = config.platformCapacity.recordDomains.map(domain => {
      const metrics = replications.map(row => row.platform.recordDomains.find(entry => entry.code === domain.code));
      return {
        code: domain.code,
        label: domain.label,
        annualRecords: summarize(metrics.map(metric => metric.annualRecords)),
        storageGb: summarize(metrics.map(metric => metric.storageGb))
      };
    });

    const riskFlags = [];
    const criticalSupplyRisk = supply.items.filter(item =>
      item.criticality === "critical" && item.stockoutMonths.p95 > 0
    );
    for (const item of criticalSupplyRisk) {
      riskFlags.push({
        domain: "supply",
        code: item.code,
        status: "critical_stockout_risk",
        evidence: "p95_stockout_months_gt_zero"
      });
    }
    if (supply.budgetConstrainedOrders.p95 > 0) {
      riskFlags.push({
        domain: "supply",
        code: "procurement-budget",
        status: "procurement_budget_constrained",
        evidence: "p95_budget_constrained_orders_gt_zero"
      });
    }
    for (const resource of capacity) {
      if (resource.utilization.p95 >= resource.warningUtilization) {
        riskFlags.push({
          domain: "hospital_capacity",
          code: resource.code,
          status: resource.utilization.p95 >= 1 ? "capacity_exceeded" : "approaching_capacity",
          evidence: "p95_utilization_at_or_above_warning_threshold"
        });
      }
    }
    for (const role of workforce.roles) {
      if (role.utilization.p95 >= role.warningUtilization) {
        riskFlags.push({
          domain: "workforce",
          code: role.code,
          status: role.utilization.p95 >= 1 ? "staffing_capacity_exceeded" : "staffing_capacity_pressure",
          evidence: "p95_staffing_utilization_at_or_above_warning_threshold"
        });
      }
    }
    if (workforce.payrollBudgetUtilization.p95 > 1) {
      riskFlags.push({
        domain: "workforce",
        code: "payroll-budget",
        status: "payroll_budget_exceeded",
        evidence: "p95_payroll_spend_exceeds_annual_payroll_budget"
      });
    }

    for (const [key, label, value] of [
      ["storageUtilization", "storage", platform.storageUtilization.p95],
      ["writeUtilization", "write_throughput", platform.writeUtilization.p95],
      ["concurrentUtilization", "concurrency", platform.concurrentUtilization.p95]
    ]) {
      if (value >= 0.8) {
        riskFlags.push({
          domain: "platform_capacity",
          code: label,
          status: value >= 1 ? "capacity_exceeded" : "approaching_capacity",
          evidence: "p95_" + key + "_at_or_above_0_80"
        });
      }
    }

    return {
      year: replications[0].year,
      estimatedPopulation: summarize(replications.map(row => row.estimatedPopulation)),
      supply,
      hospitalCapacity: capacity,
      workforce,
      platform,
      riskFlags
    };
  });
}

function firstBreachByDomain(years) {
  const result = {
    supply: null,
    hospitalCapacity: null,
    workforce: null,
    platformCapacity: null
  };
  for (const year of years) {
    for (const flag of year.riskFlags) {
      const domain = flag.domain === "platform_capacity" ? "platformCapacity" :
        flag.domain === "hospital_capacity" ? "hospitalCapacity" : flag.domain;
      if (result[domain] === null) {
        result[domain] = { year: year.year, code: flag.code, status: flag.status };
      }
    }
  }
  return result;
}

export function runStrategicSimulation(configInput, {
  seed = 20270101,
  replications = 30,
  scenarioIds = STRATEGIC_SCENARIOS.map(scenario => scenario.id),
  generatedAt = null,
  sourceCommit = "not-provided"
} = {}) {
  const config = validateStrategicConfig(configInput);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("seed must be an unsigned 32-bit integer");
  }
  if (!Number.isInteger(replications) || replications < 1 || replications > 500) {
    throw new RangeError("replications must be an integer between 1 and 500");
  }
  if (!Array.isArray(scenarioIds) || scenarioIds.length === 0) {
    throw new TypeError("scenarioIds must contain at least one scenario");
  }
  const selectedScenarios = scenarioIds.map(id => {
    const scenario = STRATEGIC_SCENARIOS.find(entry => entry.id === id);
    if (!scenario) throw new TypeError("Unknown strategic scenario: " + id);
    return scenario;
  });
  assertUnique(selectedScenarios, "id", "scenarioIds");

  const configSha256 = createHash("sha256").update(JSON.stringify(config)).digest("hex");
  const scenarios = selectedScenarios.map((scenario, scenarioIndex) => {
    const replicationsOutput = [];
    for (let replicationIndex = 0; replicationIndex < replications; replicationIndex++) {
      const replicationSeed = (
        seed + Math.imul(scenarioIndex + 1, 1000003) + Math.imul(replicationIndex + 1, 9973)
      ) >>> 0;
      replicationsOutput.push(simulateReplication(config, scenario, replicationSeed));
    }
    const years = summarizeRows(replicationsOutput, config, scenario);
    return {
      id: scenario.id,
      label: scenario.label,
      assumptions: scenario.assumptions,
      replications,
      years,
      firstBreach: firstBreachByDomain(years)
    };
  });

  return {
    metadata: {
      modelName: config.metadata.modelName,
      modelVersion: STRATEGIC_SIMULATION_VERSION,
      configurationVersion: config.metadata.configurationVersion || "unversioned",
      dataClassification: config.metadata.dataClassification,
      baseYear: config.baseYear,
      horizonYears: config.horizonYears,
      seed,
      replications,
      configSha256,
      sourceCommit,
      generatedAt
    },
    limitations: [
      "This is a planning simulator, not an operational procurement, inventory, financial or clinical decision system.",
      "Scenario deltas and default fixture inputs are exploratory synthetic assumptions, not calibrated forecasts.",
      "Supply availability uses a simplified monthly inventory and replenishment abstraction; contracts, minimum order quantities, expiry, cold-chain, transport capacity and supplier networks require later modeling.",
      "Hospital capacity indicators are resource-level demand/capacity ratios, not validated staffing schedules or patient-flow predictions.",
      "Platform capacity is an analytical projection; only reproducible benchmarks on the target on-premises hardware can establish actual MEDFLOW limits.",
      "No institutional, clinical, procurement or budget action is executed by this simulation."
    ],
    scenarios
  };
}
