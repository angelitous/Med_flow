import {
  getMunicipalPopulationEIC2025,
  QUERETARO_STATE_REFERENCE
} from "./queretaro-reference.js";

const SYNTHETIC_ROUTINE_REDISTRIBUTION_SUPPLY = Object.freeze({
  code: "ROUTINE-FACILITY-CONSUMABLES",
  label: "Routine facility operating consumables (synthetic calibration SKU)",
  category: "cleaning_sanitation",
  criticality: "routine",
  baseMonthlyDemandUnits: 2200,
  initialOnHandUnits: 3200,
  reorderPointUnits: 2400,
  orderQuantityUnits: 2800,
  maxStorageUnits: 12000,
  averageLeadTimeMonths: 1.1,
  leadTimeStdDevMonths: 0.35,
  supplierReliability: 0.96,
  demandVolatility: 0.12,
  demandElasticity: 0.9,
  unitCostMxn: 18,
  maxDeliveryRetries: 1
});

export const QUERETARO_SYNTHETIC_CAPACITY_PROFILES = Object.freeze({
  large_population_node: {
    label: "Large-population hypothetical service node",
    upperPopulationExclusive: Number.POSITIVE_INFINITY,
    bedDaysPer1000ResidentsMonth: 54,
    operatingRoomMinutesPer1000ResidentsMonth: 250,
    laboratoryTestsPer1000ResidentsMonth: 100,
    sterilizationCyclesPer1000ResidentsMonth: 6,
    baselineUtilization: 0.82,
    warningUtilization: 0.88
  },
  regional_population_node: {
    label: "Regional hypothetical service node",
    upperPopulationExclusive: 200000,
    bedDaysPer1000ResidentsMonth: 42,
    operatingRoomMinutesPer1000ResidentsMonth: 200,
    laboratoryTestsPer1000ResidentsMonth: 80,
    sterilizationCyclesPer1000ResidentsMonth: 5,
    baselineUtilization: 0.75,
    warningUtilization: 0.88
  },
  small_population_node: {
    label: "Small-population hypothetical service node",
    upperPopulationExclusive: 60000,
    bedDaysPer1000ResidentsMonth: 30,
    operatingRoomMinutesPer1000ResidentsMonth: 150,
    laboratoryTestsPer1000ResidentsMonth: 60,
    sterilizationCyclesPer1000ResidentsMonth: 4,
    baselineUtilization: 0.68,
    warningUtilization: 0.9
  }
});

function profileForPopulation(population) {
  if (population >= 200000) return ["large_population_node", QUERETARO_SYNTHETIC_CAPACITY_PROFILES.large_population_node];
  if (population >= 60000) return ["regional_population_node", QUERETARO_SYNTHETIC_CAPACITY_PROFILES.regional_population_node];
  return ["small_population_node", QUERETARO_SYNTHETIC_CAPACITY_PROFILES.small_population_node];
}

function scaleSupplyItem(item, municipal, scale) {
  const packageSizeUnits = item.packageSizeUnits === undefined
    ? undefined
    : Math.max(1, Math.round(item.packageSizeUnits * scale));
  const minimumOrderQuantityUnits = item.minimumOrderQuantityUnits === undefined
    ? undefined
    : Math.max(
      packageSizeUnits ?? 1,
      Math.ceil(item.minimumOrderQuantityUnits * scale / (packageSizeUnits ?? 1)) *
        (packageSizeUnits ?? 1)
    );
  const orderQuantityUnits = packageSizeUnits === undefined
    ? item.orderQuantityUnits * scale
    : Math.max(
      minimumOrderQuantityUnits ?? packageSizeUnits,
      Math.floor(item.orderQuantityUnits * scale / packageSizeUnits) * packageSizeUnits
    );
  const maxReceivingUnitsPerMonth = item.maxReceivingUnitsPerMonth === undefined
    ? undefined
    : Math.max(
      packageSizeUnits ?? 1,
      Math.floor(item.maxReceivingUnitsPerMonth * scale / (packageSizeUnits ?? 1)) *
        (packageSizeUnits ?? 1)
    );
  return {
    ...structuredClone(item),
    code: "QRO-" + municipal.code + "-" + item.code,
    label: municipal.name + " — " + item.label,
    baseMonthlyDemandUnits: item.baseMonthlyDemandUnits * scale,
    initialOnHandUnits: item.initialOnHandUnits * scale,
    reorderPointUnits: item.reorderPointUnits * scale,
    orderQuantityUnits,
    maxStorageUnits: item.maxStorageUnits * scale,
    ...(packageSizeUnits === undefined ? {} : { packageSizeUnits }),
    ...(minimumOrderQuantityUnits === undefined ? {} : { minimumOrderQuantityUnits }),
    ...(maxReceivingUnitsPerMonth === undefined ? {} : { maxReceivingUnitsPerMonth })
  };
}

function createMunicipalCapacity(municipal) {
  const [profileId, profile] = profileForPopulation(municipal.population2025Estimate);
  const populationScale = municipal.population2025Estimate / 1000;
  const definitions = [
    ["BED-DAYS-MONTH", "bed-days/month", profile.bedDaysPer1000ResidentsMonth],
    ["OPERATING-ROOM-MINUTES-MONTH", "operating-room minutes/month", profile.operatingRoomMinutesPer1000ResidentsMonth],
    ["LABORATORY-TESTS-MONTH", "laboratory tests/month", profile.laboratoryTestsPer1000ResidentsMonth],
    ["STERILIZATION-CYCLES-MONTH", "sterilization cycles/month", profile.sterilizationCyclesPer1000ResidentsMonth]
  ];
  return definitions.map(([code, unit, capacityPer1000]) => {
    const baselineCapacityUnits = Math.max(1, populationScale * capacityPer1000);
    return {
      code: municipal.code + "-" + code,
      label: municipal.name + " hypothetical municipal planning node — " + unit,
      baselineCapacityUnits,
      baselineDemandUnits: baselineCapacityUnits * profile.baselineUtilization,
      annualCapacityGrowthRate: 0.005,
      demandElasticity: 1,
      warningUtilization: profile.warningUtilization,
      municipalCode: municipal.code,
      municipalName: municipal.name,
      surfaceKm2: municipal.surfaceKm2,
      populationDensity2025PerKm2: municipal.populationDensity2025PerKm2,
      economicRegion: municipal.economicRegion,
      surfaceAreaSourceId: municipal.surfaceAreaSourceId,
      economicRegionSourceId: municipal.economicRegionSourceId,
      syntheticProfileId: profileId,
      syntheticProfileLabel: profile.label,
      capacityUnit: unit,
      evidenceType: "synthetic_assumption_not_observed_capacity"
    };
  });
}

function createMunicipalEquipment(municipal, equipmentTemplates, referencePopulation) {
  const scale = municipal.population2025Estimate / referencePopulation;
  const capacityCodeByAsset = {
    "INPATIENT-BED-DAYS": "BED-DAYS-MONTH",
    "OPERATING-ROOM-MINUTES": "OPERATING-ROOM-MINUTES-MONTH",
    "LABORATORY-TESTS": "LABORATORY-TESTS-MONTH",
    "STERILIZATION-CYCLES": "STERILIZATION-CYCLES-MONTH"
  };
  return equipmentTemplates.map(asset => {
    const capacityCode = capacityCodeByAsset[asset.capacityCode];
    if (!capacityCode) throw new TypeError("No Querétaro capacity mapping for equipment resource: " + asset.capacityCode);
    return {
      ...structuredClone(asset),
      code: "QRO-" + municipal.code + "-" + asset.code,
      label: municipal.name + " — " + asset.label,
      capacityCode: municipal.code + "-" + capacityCode,
      baselineInstalledUnits: asset.baselineInstalledUnits * scale,
      maintenanceSpareParts: (asset.maintenanceSpareParts ?? []).map(part => ({
        ...structuredClone(part),
        supplyCode: "QRO-" + municipal.code + "-" + part.supplyCode
      })),
      technicianRoleCode: "QRO-" + municipal.code + "-" +
        (asset.technicianRoleCode ?? "biomedical-maintenance-technicians"),
      evidenceType: "synthetic_asset_equivalent_not_observed_inventory",
      municipalityCode: municipal.code,
      municipalityName: municipal.name,
      economicRegion: municipal.economicRegion
    };
  });
}

function scaleMunicipalWorkforce(workforce, municipal, scale) {
  return workforce.roles.map(role => ({
    ...structuredClone(role),
    code: "QRO-" + municipal.code + "-" + role.code,
    label: municipal.name + " — " + role.label,
    baselineFundedFte: role.baselineFundedFte * scale,
    baselineFilledFte: role.baselineFilledFte * scale,
    baselineDemandFte: role.baselineDemandFte * scale,
    annualHiringCapacityFte: role.annualHiringCapacityFte * scale,
    municipalityCode: municipal.code,
    municipalityName: municipal.name,
    evidenceType: "synthetic_assumption_not_observed_staffing"
  }));
}

function scalePlatformCapacity(platform, populationFactor) {
  const result = structuredClone(platform);
  for (const key of [
    "initialStorageUsedGb",
    "baseStorageCapacityGb",
    "annualStorageExpansionGb",
    "basePeakWritesPerSecond",
    "baseWriteCapacityPerSecond",
    "basePeakConcurrentUsers",
    "baseConcurrentUserCapacity"
  ]) {
    result[key] *= populationFactor;
  }
  result.recordDomains = result.recordDomains.map(domain => ({
    ...domain,
    baselineAnnualRecords: domain.baselineAnnualRecords * populationFactor
  }));
  return result;
}

export function buildQueretaroGovernmentConfig(template, {
  baseYear = 2025,
  horizonYears = 21,
  annualPopulationGrowthRate = QUERETARO_STATE_REFERENCE.eic2020To2025AnnualPrivateDwellingsGrowthRate,
  annualAgingDemandGrowthRate = 0.004,
  annualEpidemiologicalDemandGrowthRate = 0.004,
  annualPolicyDemandAdjustmentRate = 0.001
} = {}) {
  if (!template || typeof template !== "object") throw new TypeError("template must be an object");
  const municipalities = getMunicipalPopulationEIC2025();
  const statePopulation = QUERETARO_STATE_REFERENCE.eic2025PopulationPrivateDwellings;
  const populationFactor = statePopulation / template.demography.population;
  const supplyTemplates = [
    ...template.supplies,
    SYNTHETIC_ROUTINE_REDISTRIBUTION_SUPPLY
  ];

  const config = structuredClone(template);
  config.metadata = {
    ...config.metadata,
    modelName: "MEDFLOW Government Health Systems Simulation Lab",
    configurationVersion: "queretaro-government-network-v0.6",
    dataClassification: "public_data_seeded_synthetic",
    geography: "Querétaro, 18 municipal planning nodes",
    populationReference: {
      statePopulation2025Total: QUERETARO_STATE_REFERENCE.latestStatePopulationReference,
      statePopulation2025PrivateDwellings: statePopulation,
      statePopulation2025CollectiveDwellings: QUERETARO_STATE_REFERENCE.eic2025PopulationCollectiveDwellings,
      statePopulation2025TotalSourceId: "INEGI_MEXICO_EN_CIFRAS_QRO",
      municipalPopulation2025SourceId: "INEGI_EIC_2025_QRO",
      municipalityPopulation2020SourceId: "INEGI_CPV_2020_QRO",
      municipalPopulationBasis: QUERETARO_STATE_REFERENCE.eic2025MunicipalPopulationBasis,
      eic2020To2025AnnualPrivateDwellingsGrowthRate: QUERETARO_STATE_REFERENCE.eic2020To2025AnnualPrivateDwellingsGrowthRate,
      populationGrowthRateSourceId: "INEGI_EIC_2025_QRO"
    },
    territorialReference: {
      municipalSurfaceAreaSourceId: "INEGI_MUNICIPAL_SURFACE_2025_QRO",
      economicRegionSourceId: "QRO_ECONOMIC_REGIONS_LEGISLATIVE_2026",
      economicRegionDefinition: "Four administrative fiscal-planning regions; not health catchments or hospital referral zones.",
      densityMethod: "EIC 2025 municipal population estimate for residents in occupied private dwellings divided by municipal continental surface area (km2)."
    },
    syntheticAssumptions: {
      capacityProfiles: "All municipal service capacities are hypothetical planning parameters; they do not describe existing hospitals, beds, staff or equipment.",
      supplyScaling: "The synthetic single-hospital supply template is scaled by each municipality's EIC 2025 estimate of residents in occupied private dwellings relative to its 260,000-person reference population.",
      budgetScaling: "The synthetic reference procurement and payroll budgets are scaled by the sum of the 18 EIC 2025 municipal estimates for residents in occupied private dwellings; these scaled amounts are not a published government or hospital budget.",
      workforceScaling: "Synthetic filled/FTE demand, funded positions and hiring capacity are distributed by municipal private-dwelling population; salary, absence, attrition and hiring-rate assumptions are not observed Querétaro workforce data.",
      equipmentLifecycle: "Asset-equivalent counts, age, failure rates, repair time, preventive maintenance, replacement cycles and maintenance/capital budgets are synthetic planning assumptions, distributed by municipal population; they are not equipment-register observations, service contracts, maintenance work orders or audited budgets.",
      maintenanceSpareParts: "Four synthetic critical spare-part families share the same municipal procurement inventory as other supplies; their demand, lead times and stock availability are illustrative, not a hospital engineering bill of materials or observed consumption.",
      maintenanceWorkOrders: "Preventive windows, productive technician hours, repair labour and role assignments are synthetic planning assumptions; scheduled rows are fractional work-order equivalents, not actual CMMS instructions.",
      redistributionCalibrationFixture: "One non-expiring routine-priority facility-consumables SKU is injected into this synthetic planning configuration solely to test priority-tier competition in the lateral-transfer optimizer; it is not an observed procurement item or demand series.",
      annualAgingDemandGrowthRate,
      annualEpidemiologicalDemandGrowthRate,
      annualPolicyDemandAdjustmentRate
    }
  };
  config.baseYear = baseYear;
  config.horizonYears = horizonYears;
  config.demography = {
    ...config.demography,
    population: statePopulation,
    annualPopulationGrowthRate,
    annualAgingDemandGrowthRate
  };
  config.epidemiology.annualServiceDemandGrowthRate = annualEpidemiologicalDemandGrowthRate;
  config.policy.annualServiceDemandAdjustmentRate = annualPolicyDemandAdjustmentRate;
  config.economy = {
    ...config.economy,
    annualProcurementBudgetMxn: template.economy.annualProcurementBudgetMxn * populationFactor,
    ...(template.economy.annualMaintenanceSpareProcurementBudgetMxn === undefined
      ? {}
      : {
        annualMaintenanceSpareProcurementBudgetMxn:
          template.economy.annualMaintenanceSpareProcurementBudgetMxn * populationFactor
      })
  };
  config.workforce = {
    ...structuredClone(template.workforce),
    annualPayrollBudgetMxn: template.workforce.annualPayrollBudgetMxn * populationFactor,
    roles: municipalities.flatMap(municipal => {
      const scale = municipal.population2025Estimate / template.demography.population;
      return scaleMunicipalWorkforce(template.workforce, municipal, scale);
    })
  };
  config.equipment = {
    ...structuredClone(template.equipment),
    annualMaintenanceBudgetMxn: template.equipment.annualMaintenanceBudgetMxn * populationFactor,
    annualCapitalReplacementBudgetMxn: template.equipment.annualCapitalReplacementBudgetMxn * populationFactor
  };
  config.equipmentAssets = municipalities.flatMap(municipal =>
    createMunicipalEquipment(municipal, template.equipmentAssets, template.demography.population)
  );
  config.supplies = municipalities.flatMap(municipal => {
    const scale = municipal.population2025Estimate / template.demography.population;
    return supplyTemplates.map(item => scaleSupplyItem(item, municipal, scale));
  });
  config.hospitalCapacity = municipalities.flatMap(createMunicipalCapacity);
  config.equipmentAssets = config.equipmentAssets.map(asset => {
    if (!config.hospitalCapacity.some(resource => resource.code === asset.capacityCode)) {
      throw new TypeError("Querétaro equipment asset references missing capacity: " + asset.capacityCode);
    }
    return asset;
  });
  config.platformCapacity = scalePlatformCapacity(template.platformCapacity, populationFactor);
  config.municipalPlanningNodes = municipalities.map(municipal => {
    const [syntheticProfileId, profile] = profileForPopulation(municipal.population2025Estimate);
    return {
      code: municipal.code,
      name: municipal.name,
      population2020: municipal.population2020,
      population2025Estimate: municipal.population2025Estimate,
      population2025EstimateType: municipal.population2025EstimateType,
      population2025EstimateSourceId: municipal.population2025EstimateSourceId,
      population2025EstimateBasis: "residents_in_occupied_private_dwellings",
      populationGrowth2010To2020Rate: municipal.populationGrowth2010To2020Rate,
      surfaceKm2: municipal.surfaceKm2,
      populationDensity2025PerKm2: municipal.populationDensity2025PerKm2,
      economicRegion: municipal.economicRegion,
      surfaceAreaSourceId: municipal.surfaceAreaSourceId,
      economicRegionSourceId: municipal.economicRegionSourceId,
      syntheticProfileId,
      syntheticProfileLabel: profile.label,
      populationTierThresholds: "small < 60,000; regional 60,000–199,999; large >= 200,000 (scenario grouping, not official classification)"
    };
  });
  return config;
}
