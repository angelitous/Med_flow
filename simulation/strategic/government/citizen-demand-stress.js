import { runStrategicSimulation, validateStrategicConfig } from "../engine.js";
import { buildCitizenDemandCalibrationPack } from "./citizen-demand-reference.js";

export const CITIZEN_DEMAND_STRESS_VERSION = "0.1.0";

const INTENSITY_LABELS = Object.freeze({
  low: "Low synthetic stress",
  medium: "Medium synthetic stress",
  high: "High synthetic stress"
});

/**
 * These bands are transparent exploratory assumptions for stress testing.
 * They are not estimated from citizen consultation counts, epidemiology,
 * utilization, or comparator-state hospital operating data.
 */
export const CITIZEN_DEMAND_STRESS_PROFILES = Object.freeze([
  Object.freeze({
    id: "delayed_access_and_limited_hours",
    sourceScenarioId: "cross_state_delayed_access_and_limited_hours",
    label: "Delayed access and limited service hours",
    operation: "service_capacity_factor",
    modeledProxy: "Effective service capacity is reduced to approximate the operational effect of shorter service availability.",
    notModeled: ["opening-hour schedules", "arrival queues", "waiting-time distributions", "missed appointments"],
    calibrationInputs: ["time-stamped arrivals", "service start/end times", "service calendar", "staffed hours"],
    levels: Object.freeze({
      low: Object.freeze({ capacityFactor: 0.97 }),
      medium: Object.freeze({ capacityFactor: 0.93 }),
      high: Object.freeze({ capacityFactor: 0.85 })
    })
  }),
  Object.freeze({
    id: "medicine_and_supply_availability",
    sourceScenarioId: "cross_state_medicine_and_supply_availability",
    label: "Medicine and supply availability",
    operation: "supplier_reliability_and_lead_time",
    modeledProxy: "Supplier reliability is reduced and replenishment lead time is extended; this tests stockout exposure without inventing medicine demand.",
    notModeled: ["SKU-specific therapeutic substitution", "clinical consequences of missed treatment", "supplier contracts and tender award rules"],
    calibrationInputs: ["SKU-level issue history", "receipt events", "purchase orders", "supplier service history"],
    levels: Object.freeze({
      low: Object.freeze({ reliabilityMultiplier: 0.98, leadTimeMultiplier: 1.05 }),
      medium: Object.freeze({ reliabilityMultiplier: 0.94, leadTimeMultiplier: 1.15 }),
      high: Object.freeze({ reliabilityMultiplier: 0.88, leadTimeMultiplier: 1.30 })
    })
  }),
  Object.freeze({
    id: "workforce_and_psychological_care_capacity",
    sourceScenarioId: "cross_state_workforce_and_psychological_care",
    label: "Workforce and psychological-care capacity",
    operation: "filled_fte_and_absence_pressure",
    modeledProxy: "Filled FTE is reduced and monthly absence is increased across the aggregate workforce. Allied-health is pooled; psychologists are not separately represented.",
    notModeled: ["psychologist-specific roster", "professional credentials", "shift-level skill mix", "appointment duration", "overtime and leave calendars"],
    calibrationInputs: ["authorized staffing aggregates", "filled and vacant FTE", "service-specific rosters", "absence and training records"],
    levels: Object.freeze({
      low: Object.freeze({ filledFteMultiplier: 0.98, monthlyAbsenceAddition: 0.005 }),
      medium: Object.freeze({ filledFteMultiplier: 0.94, monthlyAbsenceAddition: 0.015 }),
      high: Object.freeze({ filledFteMultiplier: 0.88, monthlyAbsenceAddition: 0.030 })
    })
  }),
  Object.freeze({
    id: "hospital_infrastructure_and_territorial_coverage",
    sourceScenarioId: "cross_state_hospital_infrastructure_and_territorial_coverage",
    label: "Hospital infrastructure and territorial coverage",
    operation: "physical_capacity_and_asset_equivalent_factor",
    modeledProxy: "Physical service capacity and equipment asset-equivalents are reduced together to represent hypothetical infrastructure deficits.",
    notModeled: ["facility siting", "building condition surveys", "actual CLUES functional status", "facility-specific equipment inventories"],
    calibrationInputs: ["reconciled CLUES facilities", "functional capacity", "service portfolio", "equipment register and condition"],
    levels: Object.freeze({
      low: Object.freeze({ capacityFactor: 0.98, assetEquivalentFactor: 0.98 }),
      medium: Object.freeze({ capacityFactor: 0.94, assetEquivalentFactor: 0.94 }),
      high: Object.freeze({ capacityFactor: 0.88, assetEquivalentFactor: 0.88 })
    })
  }),
  Object.freeze({
    id: "chronic_disability_mental_health_and_emergency_pressure",
    sourceScenarioId: "cross_state_chronic_disability_mental_health_and_emergency_services",
    label: "Chronic disease, disability, mental health and emergency pressure",
    operation: "general_service_demand_growth",
    modeledProxy: "An incremental general annual service-demand growth rate is applied across existing resource groups. This is not a condition-specific incidence model.",
    notModeled: ["diagnosis-specific epidemiology", "case-mix and severity", "disability-adjusted utilization", "emergency acuity", "mental-health specialty pathways"],
    calibrationInputs: ["age- and sex-specific population", "diagnosis and service series", "referral completions", "specialty rosters"],
    levels: Object.freeze({
      low: Object.freeze({ annualDemandGrowthAddition: 0.005 }),
      medium: Object.freeze({ annualDemandGrowthAddition: 0.010 }),
      high: Object.freeze({ annualDemandGrowthAddition: 0.020 })
    })
  }),
  Object.freeze({
    id: "primary_care_equity_and_prehospital_referral",
    sourceScenarioId: "cross_state_primary_care_indigenous_equity_and_prehospital_referral",
    label: "Primary-care equity and prehospital/referral access",
    operation: "low_density_municipal_capacity_equivalent",
    modeledProxy: "An effective-capacity-equivalent reduction is applied to the six lowest-density Querétaro municipal planning nodes. Density is a geographic stress proxy only, not an Indigenous-population or referral-flow classifier.",
    notModeled: ["Indigenous population identification or allocation", "travel-time matrices", "prehospital dispatch", "referral and counter-referral flows", "catchment assignment"],
    calibrationInputs: ["authorized population denominators", "prehospital dispatches", "referral origin and completion", "validated travel-time matrix"],
    levels: Object.freeze({
      low: Object.freeze({ capacityFactor: 0.98, lowDensityNodeCount: 6 }),
      medium: Object.freeze({ capacityFactor: 0.94, lowDensityNodeCount: 6 }),
      high: Object.freeze({ capacityFactor: 0.88, lowDensityNodeCount: 6 })
    })
  })
]);

function requireKnownProfile(profileId) {
  const profile = CITIZEN_DEMAND_STRESS_PROFILES.find(item => item.id === profileId);
  if (!profile) throw new TypeError("Unknown citizen-demand stress profile: " + profileId);
  return profile;
}

export function buildCitizenDemandStressCases({
  profileIds = null,
  includeBaseline = true
} = {}) {
  const evidence = buildCitizenDemandCalibrationPack();
  const evidenceIds = new Set(evidence.crossStateCitizenDemandScenarioCatalog.map(item => item.id));
  const selectedProfiles = profileIds === null
    ? CITIZEN_DEMAND_STRESS_PROFILES
    : profileIds.map(requireKnownProfile);

  const duplicateIds = new Set();
  for (const profile of selectedProfiles) {
    if (duplicateIds.has(profile.id)) throw new TypeError("Duplicate citizen-demand stress profile: " + profile.id);
    duplicateIds.add(profile.id);
    if (!evidenceIds.has(profile.sourceScenarioId)) {
      throw new TypeError("Stress profile is missing a matching public-evidence scenario: " + profile.sourceScenarioId);
    }
  }

  const cases = includeBaseline ? [{
    id: "citizen_demand_reference_baseline",
    profileId: "baseline",
    sourceScenarioId: null,
    label: "Reference baseline",
    intensity: "reference",
    intensityLabel: "No additional citizen-signal stress",
    operation: "none",
    effects: {},
    modeledProxy: "Unmodified public-data-seeded synthetic Querétaro configuration.",
    notModeled: [],
    calibrationInputs: []
  }] : [];

  for (const profile of selectedProfiles) {
    for (const intensity of ["low", "medium", "high"]) {
      cases.push({
        id: profile.id + "_" + intensity,
        profileId: profile.id,
        sourceScenarioId: profile.sourceScenarioId,
        label: profile.label,
        intensity,
        intensityLabel: INTENSITY_LABELS[intensity],
        operation: profile.operation,
        effects: { ...profile.levels[intensity] },
        modeledProxy: profile.modeledProxy,
        notModeled: [...profile.notModeled],
        calibrationInputs: [...profile.calibrationInputs],
        evidenceClass: "qualitative_citizen_signal_with_unvalidated_synthetic_stress_band"
      });
    }
  }

  return cases;
}

export function applyCitizenDemandStressCase(configInput, stressCase) {
  if (!configInput || typeof configInput !== "object") {
    throw new TypeError("configInput must be an object");
  }
  if (!stressCase || typeof stressCase !== "object") {
    throw new TypeError("stressCase must be an object");
  }
  const config = structuredClone(configInput);
  const effect = stressCase.effects ?? {};

  switch (stressCase.operation) {
    case "none":
      break;
    case "service_capacity_factor":
      for (const resource of config.hospitalCapacity) {
        resource.baselineCapacityUnits *= effect.capacityFactor;
      }
      break;
    case "supplier_reliability_and_lead_time":
      for (const supply of config.supplies) {
        supply.supplierReliability = Math.max(0.05, supply.supplierReliability * effect.reliabilityMultiplier);
        supply.averageLeadTimeMonths = Math.min(24, supply.averageLeadTimeMonths * effect.leadTimeMultiplier);
        supply.leadTimeStdDevMonths = Math.min(12, supply.leadTimeStdDevMonths * effect.leadTimeMultiplier);
      }
      break;
    case "filled_fte_and_absence_pressure":
      for (const role of config.workforce.roles) {
        role.baselineFilledFte = Math.min(
          role.baselineFundedFte,
          role.baselineFilledFte * effect.filledFteMultiplier
        );
        role.monthlyAbsenceRate = Math.min(0.49, role.monthlyAbsenceRate + effect.monthlyAbsenceAddition);
      }
      break;
    case "physical_capacity_and_asset_equivalent_factor":
      for (const resource of config.hospitalCapacity) {
        resource.baselineCapacityUnits *= effect.capacityFactor;
      }
      for (const asset of config.equipmentAssets) {
        asset.baselineInstalledUnits *= effect.assetEquivalentFactor;
      }
      break;
    case "general_service_demand_growth":
      config.epidemiology.annualServiceDemandGrowthRate += effect.annualDemandGrowthAddition;
      break;
    case "low_density_municipal_capacity_equivalent": {
      const nodes = [...config.municipalPlanningNodes].sort((a, b) =>
        a.populationDensity2025PerKm2 - b.populationDensity2025PerKm2 ||
        a.code.localeCompare(b.code)
      );
      const selectedCodes = new Set(nodes.slice(0, effect.lowDensityNodeCount).map(item => item.code));
      for (const resource of config.hospitalCapacity) {
        if (selectedCodes.has(resource.municipalCode)) {
          resource.baselineCapacityUnits *= effect.capacityFactor;
        }
      }
      stressCase = {
        ...stressCase,
        affectedMunicipalityCodes: [...selectedCodes].sort()
      };
      break;
    }
    default:
      throw new TypeError("Unsupported citizen-demand stress operation: " + stressCase.operation);
  }

  const profileVersion = config.metadata.configurationVersion ?? "unversioned";
  config.metadata.configurationVersion = (profileVersion + "-citizen-" + stressCase.id).slice(0, 120);
  config.metadata.citizenDemandStress = {
    caseId: stressCase.id,
    profileId: stressCase.profileId,
    sourceScenarioId: stressCase.sourceScenarioId,
    intensity: stressCase.intensity,
    evidenceClass: stressCase.evidenceClass ?? "synthetic_reference_baseline",
    calibrationStatus: "not_calibrated",
    effects: { ...effect },
    affectedMunicipalityCodes: stressCase.affectedMunicipalityCodes ?? []
  };

  validateStrategicConfig(config);
  return config;
}

function maximum(values) {
  const finite = values.filter(Number.isFinite);
  return finite.length ? Math.max(...finite) : null;
}

function sum(values) {
  return values.filter(Number.isFinite).reduce((total, value) => total + value, 0);
}

function summarizeAnnualRows(result, stressCase) {
  const scenario = result.scenarios[0];
  return scenario.years.map(year => {
    const capacity = year.hospitalCapacity ?? [];
    const capacityUtilizationP95 = maximum(capacity.map(item => item.utilization.p95));
    const capacityGapUnitsP95 = sum(capacity.map(item => item.gapUnits.p95));
    return {
      caseId: stressCase.id,
      profileId: stressCase.profileId,
      sourceScenarioId: stressCase.sourceScenarioId,
      intensity: stressCase.intensity,
      year: year.year,
      populationP50: year.estimatedPopulation.p50,
      supplyDemandUnitsP50: year.supply.demandUnits.p50,
      supplyShortageUnitsP95: year.supply.shortageUnits.p95,
      supplyFillRateP05: year.supply.fillRate.p05,
      criticalStockoutMonthsP95: year.supply.criticalStockoutMonths.p95,
      procurementSpendMxnP95: year.supply.procurementSpendMxn.p95,
      maximumCapacityUtilizationP95: capacityUtilizationP95,
      totalCapacityGapUnitsP95: capacityGapUnitsP95,
      equipmentAvailabilityP05: year.equipment.availability.p05,
      equipmentCorrectiveDowntimeDaysP95: year.equipment.correctiveDowntimeDays.p95,
      availableWorkforceFteP50: year.workforce.availableFte.p50,
      workforceGapFteP95: year.workforce.gapFte.p95,
      workforceUtilizationP95: year.workforce.utilization.p95,
      platformStorageUtilizationP95: year.platform.storageUtilization.p95,
      platformWriteUtilizationP95: year.platform.writeUtilization.p95,
      platformConcurrentUtilizationP95: year.platform.concurrentUtilization.p95,
      riskFlags: year.riskFlags
    };
  });
}

function summarizeMunicipalCapacityRows(result, stressCase, config) {
  const sourceByCode = new Map(config.hospitalCapacity.map(item => [item.code, item]));
  return result.scenarios[0].years.flatMap(year =>
    (year.hospitalCapacity ?? []).map(resource => {
      const source = sourceByCode.get(resource.code);
      if (!source) throw new TypeError("Missing municipal capacity source metadata for " + resource.code);
      const risk = year.riskFlags.find(flag =>
        flag.domain === "hospital_capacity" && flag.code === resource.code
      );
      return {
        caseId: stressCase.id,
        profileId: stressCase.profileId,
        intensity: stressCase.intensity,
        year: year.year,
        municipalityCode: source.municipalCode,
        municipalityName: source.municipalName,
        economicRegion: source.economicRegion,
        populationDensity2025PerKm2: source.populationDensity2025PerKm2,
        resourceCode: resource.code,
        capacityUnit: source.capacityUnit,
        demandP50: resource.demandUnits.p50,
        capacityP50: resource.capacityUnits.p50,
        equipmentAvailabilityFactorP50: resource.equipmentAvailabilityFactor.p50,
        utilizationP50: resource.utilization.p50,
        utilizationP95: resource.utilization.p95,
        gapUnitsP50: resource.gapUnits.p50,
        gapUnitsP95: resource.gapUnits.p95,
        riskStatus: risk?.status ?? "within_threshold"
      };
    })
  );
}

function metricDelta(value, reference) {
  if (!Number.isFinite(value) || !Number.isFinite(reference)) return null;
  return Number((value - reference).toFixed(6));
}

function metricDeltaPct(value, reference) {
  if (!Number.isFinite(value) || !Number.isFinite(reference) || reference === 0) return null;
  return Number((((value / reference) - 1) * 100).toFixed(4));
}

export function runCitizenDemandStressStudy(configInput, {
  seed = 20270102,
  replications = 20,
  profileIds = null,
  includeBaseline = true,
  sourceCommit = "not-provided"
} = {}) {
  validateStrategicConfig(configInput);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError("seed must be an unsigned 32-bit integer");
  }
  if (!Number.isInteger(replications) || replications < 1 || replications > 500) {
    throw new RangeError("replications must be an integer between 1 and 500");
  }

  const cases = buildCitizenDemandStressCases({ profileIds, includeBaseline });
  const municipalCapacityRows = [];
  const caseSummaries = [];
  for (const stressCase of cases) {
    const stressedConfig = applyCitizenDemandStressCase(configInput, stressCase);
    const result = runStrategicSimulation(stressedConfig, {
      seed,
      replications,
      scenarioIds: ["baseline"],
      sourceCommit
    });
    const annualRows = summarizeAnnualRows(result, stressCase);
    municipalCapacityRows.push(...summarizeMunicipalCapacityRows(result, stressCase, stressedConfig));
    caseSummaries.push({
      caseId: stressCase.id,
      profileId: stressCase.profileId,
      sourceScenarioId: stressCase.sourceScenarioId,
      label: stressCase.label,
      intensity: stressCase.intensity,
      intensityLabel: stressCase.intensityLabel,
      operation: stressCase.operation,
      effects: stressCase.effects,
      modeledProxy: stressCase.modeledProxy,
      notModeled: stressCase.notModeled,
      calibrationInputs: stressCase.calibrationInputs,
      affectedMunicipalityCodes: stressedConfig.metadata.citizenDemandStress.affectedMunicipalityCodes,
      firstBreach: result.scenarios[0].firstBreach,
      annualMetrics: annualRows
    });
  }

  const referenceCase = caseSummaries.find(item => item.profileId === "baseline");
  const referenceByYear = new Map((referenceCase?.annualMetrics ?? []).map(row => [row.year, row]));
  for (const item of caseSummaries) {
    item.annualMetrics = item.annualMetrics.map(row => {
      const reference = referenceByYear.get(row.year);
      return {
        ...row,
        deltaSupplyShortageUnitsP95: reference ? metricDelta(row.supplyShortageUnitsP95, reference.supplyShortageUnitsP95) : null,
        deltaSupplyShortagePctVsReference: reference ? metricDeltaPct(row.supplyShortageUnitsP95, reference.supplyShortageUnitsP95) : null,
        deltaSupplyFillRatePpVsReference: reference ? metricDelta(row.supplyFillRateP05, reference.supplyFillRateP05) * 100 : null,
        deltaMaximumCapacityUtilizationPpVsReference: reference ? metricDelta(row.maximumCapacityUtilizationP95, reference.maximumCapacityUtilizationP95) * 100 : null,
        deltaCapacityGapUnitsP95: reference ? metricDelta(row.totalCapacityGapUnitsP95, reference.totalCapacityGapUnitsP95) : null,
        deltaEquipmentAvailabilityPpVsReference: reference ? metricDelta(row.equipmentAvailabilityP05, reference.equipmentAvailabilityP05) * 100 : null,
        deltaWorkforceGapFteP95: reference ? metricDelta(row.workforceGapFteP95, reference.workforceGapFteP95) : null
      };
    });
  }

  const annualMetrics = caseSummaries.flatMap(item => item.annualMetrics);
  return {
    metadata: {
      studyId: "medflow-queretaro-citizen-demand-stress",
      studyVersion: CITIZEN_DEMAND_STRESS_VERSION,
      classification: "public_data_seeded_synthetic_sensitivity_study",
      targetGeography: "Querétaro; 18 municipal synthetic planning nodes",
      seed,
      replications,
      baseYear: configInput.baseYear,
      horizonYears: configInput.horizonYears,
      sourceCommit,
      randomNumberComparisonMethod: "same_seed_and_replication_seed_schedule_per_case",
      drawLevelAlignmentGuaranteed: false,
      comparisonInterpretation: "conditional_synthetic_sensitivity_comparison_not_paired_causal_estimate",
      calibrationStatus: "not_calibrated",
      noCitizenPrioritySharesUsedAsDemandMultipliers: true,
      annualDeltasReferenceCase: "citizen_demand_reference_baseline"
    },
    limitations: [
      "Low/medium/high bands are explicit exploratory assumptions, not parameter estimates from citizen consultation, state plans, utilization or hospital observations.",
      "The 62/14/24 citizen-priority distribution is not used to scale service demand, diagnoses, bed-days or SKU consumption.",
      "State comparator staffing, capacity, supply, budget and service-volume values are not transferred to Querétaro.",
      "Service-hour pressure is a capacity-equivalent proxy; opening schedules, arrival queues and waiting-time distributions remain unmodeled.",
      "The workforce model is aggregate; psychologists and other allied-health disciplines are not separately rostered.",
      "General epidemiological demand pressure applies across modeled service resources and is not a diagnosis-specific or age-specific disease model.",
      "The lower-density municipal proxy does not identify Indigenous populations, validated catchments or actual patient travel/referral routes.",
      "The synthetic reference baseline can itself show supply, workforce or capacity pressure because its fixture parameters are exploratory; compare stress cases only against this synthetic reference, never as observed state deficits.",
      "The CI run uses a finite number of Monte Carlo replications; percentiles are scenario summaries, not forecast probabilities or statistically calibrated confidence intervals.",
      "No result is an official forecast, an estimate of current hospital operations or evidence of institutional validation."
    ],
    annualMetrics,
    municipalCapacityRows,
    cases: caseSummaries
  };
}

export function buildCitizenDemandStressCsvRows(study) {
  return study.annualMetrics.map(row => ({
    case_id: row.caseId,
    profile_id: row.profileId,
    source_scenario_id: row.sourceScenarioId ?? "",
    intensity: row.intensity,
    year: row.year,
    population_p50: row.populationP50,
    supply_demand_units_p50: row.supplyDemandUnitsP50,
    supply_shortage_units_p95: row.supplyShortageUnitsP95,
    supply_fill_rate_p05: row.supplyFillRateP05,
    critical_stockout_months_p95: row.criticalStockoutMonthsP95,
    procurement_spend_mxn_p95: row.procurementSpendMxnP95,
    max_capacity_utilization_p95: row.maximumCapacityUtilizationP95,
    total_capacity_gap_units_p95: row.totalCapacityGapUnitsP95,
    equipment_availability_p05: row.equipmentAvailabilityP05,
    equipment_corrective_downtime_days_p95: row.equipmentCorrectiveDowntimeDaysP95,
    available_workforce_fte_p50: row.availableWorkforceFteP50,
    workforce_gap_fte_p95: row.workforceGapFteP95,
    workforce_utilization_p95: row.workforceUtilizationP95,
    platform_storage_utilization_p95: row.platformStorageUtilizationP95,
    platform_write_utilization_p95: row.platformWriteUtilizationP95,
    platform_concurrent_utilization_p95: row.platformConcurrentUtilizationP95,
    delta_supply_shortage_units_p95: row.deltaSupplyShortageUnitsP95,
    delta_supply_shortage_pct_vs_reference: row.deltaSupplyShortagePctVsReference,
    delta_supply_fill_rate_pp_vs_reference: row.deltaSupplyFillRatePpVsReference,
    delta_max_capacity_utilization_pp_vs_reference: row.deltaMaximumCapacityUtilizationPpVsReference,
    delta_capacity_gap_units_p95: row.deltaCapacityGapUnitsP95,
    delta_equipment_availability_pp_vs_reference: row.deltaEquipmentAvailabilityPpVsReference,
    delta_workforce_gap_fte_p95: row.deltaWorkforceGapFteP95,
    risk_flags: JSON.stringify(row.riskFlags)
  }));
}

export function buildCitizenDemandMunicipalCapacityCsvRows(study) {
  return study.municipalCapacityRows.map(row => ({
    case_id: row.caseId,
    profile_id: row.profileId,
    intensity: row.intensity,
    year: row.year,
    municipality_code: row.municipalityCode,
    municipality: row.municipalityName,
    economic_region: row.economicRegion,
    population_density_2025_per_km2: row.populationDensity2025PerKm2,
    resource_code: row.resourceCode,
    capacity_unit: row.capacityUnit,
    demand_p50: row.demandP50,
    capacity_p50: row.capacityP50,
    equipment_availability_factor_p50: row.equipmentAvailabilityFactorP50,
    utilization_p50: row.utilizationP50,
    utilization_p95: row.utilizationP95,
    gap_units_p50: row.gapUnitsP50,
    gap_units_p95: row.gapUnitsP95,
    risk_status: row.riskStatus
  }));
}
