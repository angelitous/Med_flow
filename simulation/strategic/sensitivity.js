import {
  runStrategicSimulation,
  STRATEGIC_SIMULATION_VERSION,
  validateStrategicConfig
} from "./engine.js";

export const STRATEGIC_SENSITIVITY_VERSION = "0.4.0";

const FACTORS = Object.freeze([
  {
    id: "population_growth_rate",
    label: "Annual population growth rate",
    unit: "percentage_points",
    delta: 0.005,
    min: -0.1,
    max: 0.2,
    read: config => config.demography.annualPopulationGrowthRate,
    mutate: (config, delta) => { config.demography.annualPopulationGrowthRate += delta; }
  },
  {
    id: "aging_demand_growth_rate",
    label: "Annual aging-related service-demand growth",
    unit: "percentage_points",
    delta: 0.003,
    min: -0.1,
    max: 0.2,
    read: config => config.demography.annualAgingDemandGrowthRate,
    mutate: (config, delta) => { config.demography.annualAgingDemandGrowthRate += delta; }
  },
  {
    id: "epidemiological_demand_growth_rate",
    label: "Annual epidemiological service-demand growth",
    unit: "percentage_points",
    delta: 0.005,
    min: -0.2,
    max: 0.3,
    read: config => config.epidemiology.annualServiceDemandGrowthRate,
    mutate: (config, delta) => { config.epidemiology.annualServiceDemandGrowthRate += delta; }
  },
  {
    id: "policy_demand_adjustment_rate",
    label: "Annual policy-related service-demand adjustment",
    unit: "percentage_points",
    delta: 0.003,
    min: -0.2,
    max: 0.2,
    read: config => config.policy.annualServiceDemandAdjustmentRate,
    mutate: (config, delta) => { config.policy.annualServiceDemandAdjustmentRate += delta; }
  },
  {
    id: "procurement_budget_growth_rate",
    label: "Annual procurement-budget growth",
    unit: "percentage_points",
    delta: 0.01,
    min: -0.5,
    max: 0.5,
    read: config => config.economy.annualProcurementBudgetGrowthRate,
    mutate: (config, delta) => { config.economy.annualProcurementBudgetGrowthRate += delta; }
  },
  {
    id: "price_inflation_rate",
    label: "Annual procurement price inflation",
    unit: "percentage_points",
    delta: 0.01,
    min: -0.1,
    max: 0.8,
    read: config => config.economy.annualPriceInflationRate,
    mutate: (config, delta) => { config.economy.annualPriceInflationRate += delta; }
  },
  {
    id: "initial_procurement_budget",
    label: "Initial annual procurement-budget envelope",
    unit: "relative_percent",
    delta: config => config.economy.annualProcurementBudgetMxn * 0.1,
    min: 1,
    max: Number.POSITIVE_INFINITY,
    read: config => config.economy.annualProcurementBudgetMxn,
    mutate: (config, delta) => { config.economy.annualProcurementBudgetMxn += delta; }
  },
  {
    id: "supplier_reliability",
    label: "Mean supplier delivery reliability",
    unit: "probability_points",
    delta: 0.05,
    min: 0,
    max: 1,
    read: config => mean(config.supplies.map(item => item.supplierReliability)),
    mutate: (config, delta) => {
      for (const item of config.supplies) item.supplierReliability = clamp(item.supplierReliability + delta, 0, 1);
    }
  },
  {
    id: "supplier_lead_time_months",
    label: "Mean supplier lead time",
    unit: "months",
    delta: 0.5,
    min: 0,
    max: 24,
    read: config => mean(config.supplies.map(item => item.averageLeadTimeMonths)),
    mutate: (config, delta) => {
      for (const item of config.supplies) item.averageLeadTimeMonths = clamp(item.averageLeadTimeMonths + delta, 0, 24);
    }
  },
  {
    id: "demand_volatility",
    label: "Mean monthly supply-demand volatility",
    unit: "probability_points",
    delta: 0.05,
    min: 0,
    max: 1,
    read: config => mean(config.supplies.map(item => item.demandVolatility)),
    mutate: (config, delta) => {
      for (const item of config.supplies) item.demandVolatility = clamp(item.demandVolatility + delta, 0, 1);
    }
  },
  {
    id: "physical_capacity_growth_rate",
    label: "Mean annual physical-capacity growth",
    unit: "percentage_points",
    delta: 0.005,
    min: -0.25,
    max: 0.5,
    read: config => mean(config.hospitalCapacity.map(resource => resource.annualCapacityGrowthRate)),
    mutate: (config, delta) => {
      for (const resource of config.hospitalCapacity) {
        resource.annualCapacityGrowthRate = clamp(resource.annualCapacityGrowthRate + delta, -0.25, 0.5);
      }
    }
  },
  {
    id: "digital_record_growth_rate",
    label: "Mean annual growth in digital record domains",
    unit: "percentage_points",
    delta: 0.02,
    min: -0.5,
    max: 1,
    read: config => mean(config.platformCapacity.recordDomains.map(domain => domain.annualGrowthRate)),
    mutate: (config, delta) => {
      for (const domain of config.platformCapacity.recordDomains) {
        domain.annualGrowthRate = clamp(domain.annualGrowthRate + delta, -0.5, 1);
      }
    }
  },
  {
    id: "peak_write_demand_growth_rate",
    label: "Annual peak-write demand growth",
    unit: "percentage_points",
    delta: 0.03,
    min: -0.2,
    max: 1,
    read: config => config.platformCapacity.annualPeakWriteDemandGrowthRate,
    mutate: (config, delta) => { config.platformCapacity.annualPeakWriteDemandGrowthRate += delta; }
  },
  {
    id: "annual_payroll_budget_growth_rate",
    label: "Annual payroll-budget growth",
    unit: "percentage_points",
    delta: 0.01,
    min: -0.5,
    max: 0.5,
    read: config => config.workforce.annualPayrollBudgetGrowthRate,
    mutate: (config, delta) => { config.workforce.annualPayrollBudgetGrowthRate += delta; }
  },
  {
    id: "annual_wage_inflation_rate",
    label: "Annual workforce wage inflation",
    unit: "percentage_points",
    delta: 0.01,
    min: -0.1,
    max: 0.8,
    read: config => config.workforce.annualWageInflationRate,
    mutate: (config, delta) => { config.workforce.annualWageInflationRate += delta; }
  },
  {
    id: "initial_payroll_budget",
    label: "Initial annual payroll-budget envelope",
    unit: "relative_percent",
    delta: config => config.workforce.annualPayrollBudgetMxn * 0.1,
    min: 1,
    max: Number.POSITIVE_INFINITY,
    read: config => config.workforce.annualPayrollBudgetMxn,
    mutate: (config, delta) => { config.workforce.annualPayrollBudgetMxn += delta; }
  },
  {
    id: "annual_staff_attrition_rate",
    label: "Mean annual workforce attrition rate",
    unit: "percentage_points",
    delta: 0.01,
    min: 0,
    max: 0.5,
    read: config => mean(config.workforce.roles.map(role => role.annualAttritionRate)),
    mutate: (config, delta) => {
      for (const role of config.workforce.roles) {
        role.annualAttritionRate = clamp(role.annualAttritionRate + delta, 0, 0.5);
      }
    }
  },
  {
    id: "monthly_staff_absence_rate",
    label: "Mean monthly workforce absence rate",
    unit: "percentage_points",
    delta: 0.01,
    min: 0,
    max: 0.5,
    read: config => mean(config.workforce.roles.map(role => role.monthlyAbsenceRate)),
    mutate: (config, delta) => {
      for (const role of config.workforce.roles) {
        role.monthlyAbsenceRate = clamp(role.monthlyAbsenceRate + delta, 0, 0.5);
      }
    }
  },
  {
    id: "annual_hiring_capacity_fte",
    label: "Mean annual recruitment capacity",
    unit: "relative_percent",
    delta: config => mean(config.workforce.roles.map(role => role.annualHiringCapacityFte)) * 0.1,
    min: 0,
    max: Number.POSITIVE_INFINITY,
    read: config => mean(config.workforce.roles.map(role => role.annualHiringCapacityFte)),
    mutate: (config, delta) => {
      const baselineMean = mean(config.workforce.roles.map(role => role.annualHiringCapacityFte));
      const multiplier = baselineMean > 0 ? (baselineMean + delta) / baselineMean : 1;
      for (const role of config.workforce.roles) role.annualHiringCapacityFte *= multiplier;
    }
  },
  {
    id: "annual_maintenance_budget_growth_rate",
    label: "Annual maintenance-budget growth",
    unit: "percentage_points",
    delta: 0.01,
    min: -0.5,
    max: 0.5,
    read: config => config.equipment.annualMaintenanceBudgetGrowthRate,
    mutate: (config, delta) => { config.equipment.annualMaintenanceBudgetGrowthRate += delta; }
  },
  {
    id: "annual_capital_replacement_budget_growth_rate",
    label: "Annual capital-replacement budget growth",
    unit: "percentage_points",
    delta: 0.01,
    min: -0.5,
    max: 0.5,
    read: config => config.equipment.annualCapitalReplacementBudgetGrowthRate,
    mutate: (config, delta) => { config.equipment.annualCapitalReplacementBudgetGrowthRate += delta; }
  },
  {
    id: "initial_maintenance_budget",
    label: "Initial annual maintenance-budget envelope",
    unit: "relative_percent",
    delta: config => config.equipment.annualMaintenanceBudgetMxn * 0.1,
    min: 1,
    max: Number.POSITIVE_INFINITY,
    read: config => config.equipment.annualMaintenanceBudgetMxn,
    mutate: (config, delta) => { config.equipment.annualMaintenanceBudgetMxn += delta; }
  },
  {
    id: "initial_capital_replacement_budget",
    label: "Initial annual capital-replacement budget",
    unit: "relative_percent",
    delta: config => config.equipment.annualCapitalReplacementBudgetMxn * 0.1,
    min: 1,
    max: Number.POSITIVE_INFINITY,
    read: config => config.equipment.annualCapitalReplacementBudgetMxn,
    mutate: (config, delta) => { config.equipment.annualCapitalReplacementBudgetMxn += delta; }
  },
  {
    id: "mean_equipment_failure_rate",
    label: "Mean annual equipment failures per asset",
    unit: "relative_percent",
    delta: config => mean(config.equipmentAssets.map(asset => asset.annualFailuresPerUnit)) * 0.1,
    min: 0,
    max: Number.POSITIVE_INFINITY,
    read: config => mean(config.equipmentAssets.map(asset => asset.annualFailuresPerUnit)),
    mutate: (config, delta) => {
      for (const asset of config.equipmentAssets) asset.annualFailuresPerUnit = Math.max(0, asset.annualFailuresPerUnit + delta);
    }
  },
  {
    id: "mean_equipment_repair_time_days",
    label: "Mean equipment repair time",
    unit: "days",
    delta: 0.5,
    min: 0,
    max: 365,
    read: config => mean(config.equipmentAssets.map(asset => asset.meanTimeToRepairDays)),
    mutate: (config, delta) => {
      for (const asset of config.equipmentAssets) asset.meanTimeToRepairDays = clamp(asset.meanTimeToRepairDays + delta, 0, 365);
    }
  },
  {
    id: "preventive_maintenance_days_per_unit_year",
    label: "Annual planned maintenance days per asset",
    unit: "days",
    delta: 1,
    min: 0,
    max: 120,
    read: config => mean(config.equipmentAssets.map(asset => asset.preventiveMaintenanceDaysPerUnitYear)),
    mutate: (config, delta) => {
      for (const asset of config.equipmentAssets) asset.preventiveMaintenanceDaysPerUnitYear = clamp(asset.preventiveMaintenanceDaysPerUnitYear + delta, 0, 120);
    }
  },
  {
    id: "annual_equipment_replacement_rate",
    label: "Annual fleet renewal rate",
    unit: "percentage_points",
    delta: 0.01,
    min: 0,
    max: 0.5,
    read: config => mean(config.equipmentAssets.map(asset => asset.annualReplacementRate)),
    mutate: (config, delta) => {
      for (const asset of config.equipmentAssets) asset.annualReplacementRate = clamp(asset.annualReplacementRate + delta, 0, 0.5);
    }
  },
  {
    id: "mean_equipment_useful_life_years",
    label: "Mean equipment useful life",
    unit: "years",
    delta: 1,
    min: 1,
    max: 60,
    read: config => mean(config.equipmentAssets.map(asset => asset.usefulLifeYears)),
    mutate: (config, delta) => {
      for (const asset of config.equipmentAssets) asset.usefulLifeYears = clamp(asset.usefulLifeYears + delta, 1, 60);
    }
  },
  {
    id: "maintenance_spare_supplier_reliability",
    label: "Mean maintenance-spare supplier reliability",
    unit: "probability_points",
    delta: 0.05,
    min: 0,
    max: 1,
    read: config => mean(config.supplies.filter(item => item.category === "maintenance_spare").map(item => item.supplierReliability)),
    mutate: (config, delta) => {
      for (const item of config.supplies.filter(entry => entry.category === "maintenance_spare")) {
        item.supplierReliability = clamp(item.supplierReliability + delta, 0, 1);
      }
    }
  },
  {
    id: "maintenance_spare_initial_stock_units",
    label: "Mean initial maintenance-spare inventory",
    unit: "units",
    delta: config => mean(config.supplies.filter(item => item.category === "maintenance_spare").map(item => item.initialOnHandUnits)) * 0.1,
    min: 0,
    max: Number.POSITIVE_INFINITY,
    read: config => mean(config.supplies.filter(item => item.category === "maintenance_spare").map(item => item.initialOnHandUnits)),
    mutate: (config, delta) => {
      for (const item of config.supplies.filter(entry => entry.category === "maintenance_spare")) {
        item.initialOnHandUnits = Math.max(0, item.initialOnHandUnits + delta);
      }
    }
  },
  {
    id: "maintenance_spare_lead_time_months",
    label: "Mean maintenance-spare replenishment lead time",
    unit: "months",
    delta: 0.5,
    min: 0,
    max: 24,
    read: config => mean(config.supplies.filter(item => item.category === "maintenance_spare").map(item => item.averageLeadTimeMonths)),
    mutate: (config, delta) => {
      for (const item of config.supplies.filter(entry => entry.category === "maintenance_spare")) {
        item.averageLeadTimeMonths = clamp(item.averageLeadTimeMonths + delta, 0, 24);
      }
    }
  },
  {
    id: "maintenance_spare_repair_demand",
    label: "Mean spare units required per corrective repair",
    unit: "units_per_repair",
    delta: 0.1,
    min: 0,
    max: 100,
    read: config => mean(config.equipmentAssets.flatMap(asset =>
      (asset.maintenanceSpareParts ?? []).map(part => part.unitsPerCorrectiveRepair)
    )),
    mutate: (config, delta) => {
      for (const asset of config.equipmentAssets) {
        for (const part of asset.maintenanceSpareParts ?? []) {
          part.unitsPerCorrectiveRepair = clamp(part.unitsPerCorrectiveRepair + delta, 0, 100);
        }
      }
    }
  }
]);

export const STRATEGIC_SENSITIVITY_METRICS = Object.freeze([
  { id: "population_p50", label: "Estimated population", unit: "persons" },
  { id: "minimum_critical_item_fill_rate_p05", label: "Minimum critical-item fill rate", unit: "ratio" },
  { id: "critical_items_with_stockout_risk", label: "Critical items with p95 stockout months above zero", unit: "items" },
  { id: "critical_stockout_months_p95", label: "Critical stockout months", unit: "months_per_year" },
  { id: "procurement_spend_mxn_p95", label: "Procurement spend", unit: "MXN_per_year" },
  { id: "procurement_budget_utilization_p95", label: "Procurement-budget utilization", unit: "ratio" },
  { id: "physical_capacity_max_utilization_p95", label: "Maximum physical-resource utilization", unit: "ratio" },
  { id: "physical_resources_at_warning_threshold", label: "Physical resources at warning threshold", unit: "resources" },
  { id: "platform_storage_utilization_p95", label: "MEDFLOW storage utilization", unit: "ratio" },
  { id: "platform_write_utilization_p95", label: "MEDFLOW write-throughput utilization", unit: "ratio" },
  { id: "platform_concurrent_utilization_p95", label: "MEDFLOW concurrency utilization", unit: "ratio" },
  { id: "risk_flag_count", label: "Risk flags", unit: "flags" },
  { id: "workforce_available_fte_p50", label: "Available workforce", unit: "FTE" },
  { id: "workforce_gap_fte_p95", label: "Workforce demand gap", unit: "FTE" },
  { id: "workforce_max_utilization_p95", label: "Maximum staffing utilization", unit: "ratio" },
  { id: "workforce_vacancy_rate_p95", label: "Funded-position vacancy rate", unit: "ratio" },
  { id: "payroll_spend_mxn_p95", label: "Annual payroll spend", unit: "MXN_per_year" },
  { id: "payroll_budget_utilization_p95", label: "Payroll-budget utilization", unit: "ratio" },
  { id: "roles_at_workforce_warning_threshold", label: "Staffing roles at warning threshold", unit: "roles" },
  { id: "equipment_availability_p05", label: "Weighted equipment availability", unit: "ratio" },
  { id: "equipment_failure_count_p95", label: "Annual equipment failure events", unit: "failures_per_year" },
  { id: "equipment_corrective_downtime_days_p95", label: "Corrective equipment downtime", unit: "asset_days_per_year" },
  { id: "equipment_maintenance_budget_utilization_p95", label: "Required maintenance-budget utilization", unit: "ratio" },
  { id: "equipment_maintenance_backlog_mxn_p95", label: "Unfunded annual preventive maintenance", unit: "MXN_per_year" },
  { id: "equipment_capital_budget_utilization_p95", label: "Capital replacement-budget utilization", unit: "ratio" },
  { id: "equipment_replacement_backlog_units_p95", label: "Asset-equivalent replacement backlog", unit: "asset_equivalents" },
  { id: "equipment_groups_below_availability_target", label: "Equipment groups below availability target", unit: "asset_groups" },
  { id: "maximum_equipment_mean_age_years_p95", label: "Maximum mean equipment age", unit: "years" },
  { id: "preventive_spare_availability_p05", label: "Preventive-maintenance spare availability", unit: "ratio" },
  { id: "corrective_spare_availability_p05", label: "Corrective-repair spare availability", unit: "ratio" },
  { id: "corrective_repairs_delayed_p95", label: "Corrective repairs delayed by missing parts", unit: "repairs_per_year" },
  { id: "maintenance_spare_items_with_stockout_risk", label: "Maintenance-spare items with stockout risk", unit: "items" }
]);

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function extractMetrics(year) {
  const criticalItems = year.supply.items.filter(item => item.criticality === "critical");
  const minimumCriticalFillRate = criticalItems.length > 0
    ? Math.min(...criticalItems.map(item => item.fillRate.p05))
    : null;
  const physicalResources = year.hospitalCapacity;

  return {
    population_p50: year.estimatedPopulation.p50,
    minimum_critical_item_fill_rate_p05: minimumCriticalFillRate,
    critical_items_with_stockout_risk: criticalItems.filter(item => item.stockoutMonths.p95 > 0).length,
    critical_stockout_months_p95: year.supply.criticalStockoutMonths.p95,
    procurement_spend_mxn_p95: year.supply.procurementSpendMxn.p95,
    procurement_budget_utilization_p95: year.supply.budgetUtilization.p95,
    physical_capacity_max_utilization_p95: physicalResources.length > 0
      ? Math.max(...physicalResources.map(item => item.utilization.p95))
      : null,
    physical_resources_at_warning_threshold: physicalResources.filter(
      item => item.utilization.p95 >= item.warningUtilization
    ).length,
    platform_storage_utilization_p95: year.platform.storageUtilization.p95,
    platform_write_utilization_p95: year.platform.writeUtilization.p95,
    platform_concurrent_utilization_p95: year.platform.concurrentUtilization.p95,
    risk_flag_count: year.riskFlags.length,
    workforce_available_fte_p50: year.workforce.availableFte.p50,
    workforce_gap_fte_p95: year.workforce.gapFte.p95,
    workforce_max_utilization_p95: year.workforce.roles.length > 0
      ? Math.max(...year.workforce.roles.map(role => role.utilization.p95))
      : null,
    workforce_vacancy_rate_p95: year.workforce.vacancyRate.p95,
    payroll_spend_mxn_p95: year.workforce.payrollSpendMxn.p95,
    payroll_budget_utilization_p95: year.workforce.payrollBudgetUtilization.p95,
    roles_at_workforce_warning_threshold: year.workforce.roles.filter(
      role => role.utilization.p95 >= role.warningUtilization
    ).length,
    equipment_availability_p05: year.equipment.availability.p05,
    equipment_failure_count_p95: year.equipment.failureCount.p95,
    equipment_corrective_downtime_days_p95: year.equipment.correctiveDowntimeDays.p95,
    equipment_maintenance_budget_utilization_p95: year.equipment.maintenanceBudgetUtilization.p95,
    equipment_maintenance_backlog_mxn_p95: year.equipment.maintenanceBacklogMxn.p95,
    equipment_capital_budget_utilization_p95: year.equipment.capitalBudgetUtilization.p95,
    equipment_replacement_backlog_units_p95: year.equipment.replacementBacklogUnits.p95,
    equipment_groups_below_availability_target: year.equipment.assets.filter(
      asset => asset.availability.p05 < asset.warningAvailability
    ).length,
    maximum_equipment_mean_age_years_p95: year.equipment.assets.length > 0
      ? Math.max(...year.equipment.assets.map(asset => asset.meanAgeYears.p95))
      : null,
    preventive_spare_availability_p05: year.equipment.preventiveSpareAvailability.p05,
    corrective_spare_availability_p05: year.equipment.correctiveSpareAvailability.p05,
    corrective_repairs_delayed_p95: year.equipment.correctiveRepairsDelayed.p95,
    maintenance_spare_items_with_stockout_risk: year.supply.items.filter(item =>
      item.equipmentSpareDemandUnits.p50 > 0 && item.stockoutMonths.p95 > 0
    ).length
  };
}

function createVariant(config, factor, direction) {
  const variant = structuredClone(config);
  const baseValue = factor.read(variant);
  const requestedDelta = typeof factor.delta === "function" ? factor.delta(variant) : factor.delta;
  const targetValue = clamp(baseValue + direction * requestedDelta, factor.min, factor.max);
  const appliedDelta = targetValue - baseValue;
  factor.mutate(variant, appliedDelta);
  return {
    config: variant,
    value: factor.read(variant),
    appliedDelta
  };
}

function getYearMetrics(result, year) {
  const row = result.scenarios[0].years.find(item => item.year === year);
  if (!row) throw new Error("Sensitivity checkpoint year is absent from the simulation output: " + year);
  return extractMetrics(row);
}

function subtract(left, right) {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  return Number((left - right).toFixed(8));
}

function round(value) {
  return Number.isFinite(value) ? Number(value.toFixed(8)) : null;
}

export function runStrategicSensitivityAnalysis(configInput, {
  seed = 20270101,
  replications = 10,
  scenarioIds = ["baseline", "combined_stress"],
  checkpointsYears = null,
  sourceCommit = "not-provided",
  generatedAt = null
} = {}) {
  const config = validateStrategicConfig(configInput);
  if (!Array.isArray(scenarioIds) || scenarioIds.length === 0 ||
      scenarioIds.some(id => typeof id !== "string" || !id.trim())) {
    throw new TypeError("scenarioIds must contain at least one scenario identifier");
  }
  if (new Set(scenarioIds).size !== scenarioIds.length) {
    throw new TypeError("scenarioIds must not contain duplicates");
  }
  if (checkpointsYears !== null && !Array.isArray(checkpointsYears)) {
    throw new TypeError("checkpointsYears must be an array of integer horizon offsets");
  }
  const requestedCheckpoints = checkpointsYears ??
    [5, 10, 15, 20].filter(offset => offset <= config.horizonYears);
  const effectiveCheckpoints = requestedCheckpoints.length > 0
    ? requestedCheckpoints
    : [config.horizonYears];
  if (!Array.isArray(effectiveCheckpoints) || effectiveCheckpoints.length === 0 ||
      effectiveCheckpoints.some(value => !Number.isInteger(value) || value < 1 || value > config.horizonYears) ||
      new Set(effectiveCheckpoints).size !== effectiveCheckpoints.length) {
    throw new RangeError("checkpointsYears must contain unique integer offsets within the configured horizon");
  }

  const checkpointOffsets = [...effectiveCheckpoints].sort((a, b) => a - b);
  const checkpointCalendarYears = checkpointOffsets.map(offset => config.baseYear + offset - 1);
  const outputScenarios = [];
  let baseConfigSha256 = null;

  for (const scenarioId of scenarioIds) {
    const runOptions = {
      seed,
      replications,
      scenarioIds: [scenarioId],
      sourceCommit,
      generatedAt
    };
    const baselineResult = runStrategicSimulation(config, runOptions);
    baseConfigSha256 ??= baselineResult.metadata.configSha256;
    const baselineByYear = new Map(checkpointCalendarYears.map(year => [
      year,
      getYearMetrics(baselineResult, year)
    ]));

    const factors = FACTORS.map(factor => {
      const low = createVariant(config, factor, -1);
      const high = createVariant(config, factor, 1);
      const lowResult = runStrategicSimulation(low.config, runOptions);
      const highResult = runStrategicSimulation(high.config, runOptions);
      const checkpoints = checkpointCalendarYears.map(year => {
        const baseMetrics = baselineByYear.get(year);
        const lowMetrics = getYearMetrics(lowResult, year);
        const highMetrics = getYearMetrics(highResult, year);
        const metrics = {};

        for (const definition of STRATEGIC_SENSITIVITY_METRICS) {
          const baseValue = baseMetrics[definition.id];
          const lowValue = lowMetrics[definition.id];
          const highValue = highMetrics[definition.id];
          metrics[definition.id] = {
            unit: definition.unit,
            low: round(lowValue),
            base: round(baseValue),
            high: round(highValue),
            lowDelta: subtract(lowValue, baseValue),
            highDelta: subtract(highValue, baseValue),
            absoluteRange: Number.isFinite(lowValue) && Number.isFinite(highValue)
              ? round(Math.abs(highValue - lowValue))
              : null
          };
        }

        return {
          yearsFromBase: year - config.baseYear + 1,
          year,
          metrics
        };
      });

      return {
        id: factor.id,
        label: factor.label,
        unit: factor.unit,
        baseValue: round(factor.read(config)),
        lowValue: round(low.value),
        highValue: round(high.value),
        lowAppliedDelta: round(low.appliedDelta),
        highAppliedDelta: round(high.appliedDelta),
        lowConfigSha256: lowResult.metadata.configSha256,
        highConfigSha256: highResult.metadata.configSha256,
        checkpoints
      };
    });

    const rankings = [];
    for (const year of checkpointCalendarYears) {
      for (const metric of STRATEGIC_SENSITIVITY_METRICS) {
        const ranked = factors.map(factor => {
          const checkpoint = factor.checkpoints.find(item => item.year === year);
          const result = checkpoint.metrics[metric.id];
          return {
            factorId: factor.id,
            label: factor.label,
            absoluteRange: result.absoluteRange,
            lowDelta: result.lowDelta,
            highDelta: result.highDelta
          };
        }).filter(item => Number.isFinite(item.absoluteRange))
          .sort((left, right) => right.absoluteRange - left.absoluteRange);

        rankings.push({
          yearsFromBase: year - config.baseYear + 1,
          year,
          metricId: metric.id,
          metricLabel: metric.label,
          unit: metric.unit,
          factors: ranked
        });
      }
    }

    outputScenarios.push({
      id: scenarioId,
      baseline: checkpointCalendarYears.map(year => ({
        yearsFromBase: year - config.baseYear + 1,
        year,
        metrics: baselineByYear.get(year)
      })),
      factors,
      rankings
    });
  }

  return {
    metadata: {
      analysisVersion: STRATEGIC_SENSITIVITY_VERSION,
      method: "one_factor_at_a_time",
      methodDescription: "Each declared input is perturbed independently around the same base configuration. All other inputs remain fixed; scenario and random seed are held constant.",
      modelVersion: STRATEGIC_SIMULATION_VERSION,
      modelName: config.metadata.modelName,
      configurationVersion: config.metadata.configurationVersion || "unversioned",
      dataClassification: config.metadata.dataClassification,
      baseYear: config.baseYear,
      horizonYears: config.horizonYears,
      checkpointsYears: checkpointOffsets,
      seed,
      replications,
      scenarioIds,
      factorCount: FACTORS.length,
      metricCount: STRATEGIC_SENSITIVITY_METRICS.length,
      configSha256: baseConfigSha256,
      sourceCommit,
      generatedAt
    },
    limitations: [
      "The perturbation widths are explicit exploratory controls, not empirical confidence intervals or estimated parameter distributions.",
      "One-factor-at-a-time analysis does not measure interactions among simultaneous parameter changes; use the combined-stress scenario and later global sensitivity methods for interaction effects.",
      "The result ranks model sensitivity under the selected configuration, seed, replication count and metrics; it is not a causal attribution or a forecast probability.",
      "Public-data-seeded configurations retain synthetic capacity, demand, supplier and budget assumptions unless the individual parameter is explicitly source-calibrated.",
      "No institutional, procurement, clinical or budget action is executed by this analysis."
    ],
    scenarios: outputScenarios
  };
}
