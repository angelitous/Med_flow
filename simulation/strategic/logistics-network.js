import {
  createRegionalInventoryState,
  simulateRegionalInventoryYear
} from "./regional-inventory.js";
import { applyRoadNetworkMatrix } from "./road-network-matrix.js";

const REGION_PROFILES = Object.freeze({
  Centro: {
    centralDistanceKm: 22,
    primaryVehicles: 3,
    primaryTripsPerVehiclePerMonth: 18,
    primaryPayloadLoadUnits: 180,
    hubDispatchCapacityLoadUnitsPerMonth: 7200
  },
  Sur: {
    centralDistanceKm: 78,
    primaryVehicles: 2,
    primaryTripsPerVehiclePerMonth: 18,
    primaryPayloadLoadUnits: 145,
    hubDispatchCapacityLoadUnitsPerMonth: 3600
  },
  Semidesierto: {
    centralDistanceKm: 96,
    primaryVehicles: 2,
    primaryTripsPerVehiclePerMonth: 16,
    primaryPayloadLoadUnits: 125,
    hubDispatchCapacityLoadUnitsPerMonth: 2600
  },
  "Sierra Gorda": {
    centralDistanceKm: 165,
    primaryVehicles: 2,
    primaryTripsPerVehiclePerMonth: 14,
    primaryPayloadLoadUnits: 105,
    hubDispatchCapacityLoadUnitsPerMonth: 1900
  }
});

const CATEGORY_LOAD_UNITS = Object.freeze({
  medical_consumable: 0.04,
  ppe_biosecurity: 0.008,
  laboratory_consumable: 0.02,
  cleaning_sanitation: 0.02,
  linen_laundry: 0.035,
  food_service: 0.06,
  medical_gas: 0.08,
  utilities: 0.04,
  maintenance_spare: 0.08,
  equipment_asset: 0.15,
  it_digital: 0.025
});

const SUPPLIER_FAMILIES = Object.freeze({
  clinical: {
    suppliers: [
      { id: "SYN-CLINICAL-A", share: 0.70 },
      { id: "SYN-CLINICAL-B", share: 0.20 },
      { id: "SYN-CLINICAL-C", share: 0.10 }
    ]
  },
  operational: {
    suppliers: [
      { id: "SYN-OPERATIONS-A", share: 0.65 },
      { id: "SYN-OPERATIONS-B", share: 0.25 },
      { id: "SYN-OPERATIONS-C", share: 0.10 }
    ]
  },
  technical: {
    suppliers: [
      { id: "SYN-TECHNICAL-A", share: 0.75 },
      { id: "SYN-TECHNICAL-B", share: 0.15 },
      { id: "SYN-TECHNICAL-C", share: 0.10 }
    ]
  }
});

export const STRATEGIC_LOGISTICS_SCENARIOS = Object.freeze([
  {
    id: "baseline",
    label: "Baseline logistics",
    supplierBackupRecoveryRate: 1,
    centralCapacityFactor: 1,
    primaryRouteCapacityFactor: 1,
    hubCapacityFactor: 1,
    lastMileCapacityFactor: 1,
    transferCapacityFactor: 1,
    hubOutageRegion: null
  },
  {
    id: "dominant_supplier_disruption",
    label: "Disruption of dominant supplier",
    supplierBackupRecoveryRate: 0.30,
    centralCapacityFactor: 1,
    primaryRouteCapacityFactor: 1,
    hubCapacityFactor: 1,
    hubOutageCapacityFactor: 1,
    lastMileCapacityFactor: 1,
    transferCapacityFactor: 1,
    hubOutageRegion: null
  },
  {
    id: "transport_capacity_squeeze",
    label: "Transport fleet capacity squeeze",
    supplierBackupRecoveryRate: 1,
    centralCapacityFactor: 0.85,
    primaryRouteCapacityFactor: 0.55,
    hubCapacityFactor: 0.80,
    lastMileCapacityFactor: 0.45,
    transferCapacityFactor: 0.40,
    hubOutageRegion: null
  },
  {
    id: "regional_hub_outage",
    label: "Regional hub outage",
    supplierBackupRecoveryRate: 1,
    centralCapacityFactor: 1,
    primaryRouteCapacityFactor: 1,
    hubCapacityFactor: 1,
    hubOutageCapacityFactor: 0.15,
    lastMileCapacityFactor: 1,
    transferCapacityFactor: 0.80,
    hubOutageRegion: "Sierra Gorda"
  },
  {
    id: "combined_logistics_stress",
    label: "Combined logistics stress",
    supplierBackupRecoveryRate: 0.30,
    centralCapacityFactor: 0.70,
    primaryRouteCapacityFactor: 0.60,
    hubCapacityFactor: 0.55,
    hubOutageCapacityFactor: 1,
    lastMileCapacityFactor: 0.50,
    transferCapacityFactor: 0.35,
    hubOutageRegion: null
  },
  {
    id: "regional_supply_allocation_imbalance",
    label: "Single-donor regional replenishment allocation imbalance",
    supplierBackupRecoveryRate: 1,
    centralCapacityFactor: 1,
    primaryRouteCapacityFactor: 1,
    hubCapacityFactor: 1,
    lastMileCapacityFactor: 1,
    transferCapacityFactor: 0.08,
    hubOutageRegion: null,
    regionalSupplyAllocationMultipliers: Object.freeze({ Centro: 1.25 }),
    defaultRegionalSupplyAllocationMultiplier: 0.70
  },
  {
    id: "regional_supply_allocation_multi_donor",
    label: "Multi-donor, multi-recipient allocation and corridor-choice stress",
    supplierBackupRecoveryRate: 1,
    centralCapacityFactor: 1,
    primaryRouteCapacityFactor: 1,
    hubCapacityFactor: 1,
    lastMileCapacityFactor: 1,
    transferCapacityFactor: 0.05,
    hubOutageRegion: null,
    regionalSupplyAllocationMultipliers: Object.freeze({
      Centro: 1.55,
      Sur: 1.35
    }),
    defaultRegionalSupplyAllocationMultiplier: 0.30
  }
]);

const SCENARIO_BY_ID = new Map(STRATEGIC_LOGISTICS_SCENARIOS.map(item => [item.id, item]));

function requireFinite(value, path, { min = 0, max = Number.POSITIVE_INFINITY } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new TypeError(path + " must be a finite number in range [" + min + ", " + max + "]");
  }
}

function requireText(value, path) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(path + " must be a non-empty string");
  }
}

function slug(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function supplierFamily(category) {
  if (["medical_consumable", "ppe_biosecurity", "laboratory_consumable"].includes(category)) {
    return "clinical";
  }
  if (["maintenance_spare", "equipment_asset", "it_digital", "medical_gas"].includes(category)) {
    return "technical";
  }
  return "operational";
}

function supplierAvailabilityFactor(category, recoveryRate) {
  const mix = SUPPLIER_FAMILIES[supplierFamily(category)].suppliers;
  const dominantShare = mix[0].share;
  return 1 - dominantShare * (1 - recoveryRate);
}

function assertConfig(config) {
  if (!config || typeof config !== "object" || !Array.isArray(config.municipalPlanningNodes) ||
      config.municipalPlanningNodes.length === 0 || !Array.isArray(config.supplies) ||
      config.supplies.length === 0) {
    throw new TypeError("config must contain municipalPlanningNodes and supplies");
  }
  const nodeCodes = new Set();
  for (const [index, node] of config.municipalPlanningNodes.entries()) {
    requireText(node.code, "municipalPlanningNodes[" + index + "].code");
    requireText(node.name, "municipalPlanningNodes[" + index + "].name");
    requireText(node.economicRegion, "municipalPlanningNodes[" + index + "].economicRegion");
    requireFinite(node.population2025Estimate, "municipalPlanningNodes[" + index + "].population2025Estimate", { min: 1 });
    requireFinite(node.surfaceKm2, "municipalPlanningNodes[" + index + "].surfaceKm2", { min: 0.01 });
    if (nodeCodes.has(node.code)) throw new TypeError("municipalPlanningNodes contains duplicate code " + node.code);
    nodeCodes.add(node.code);
  }
  const supplyCodes = new Set();
  for (const [index, item] of config.supplies.entries()) {
    requireText(item.code, "supplies[" + index + "].code");
    requireText(item.category, "supplies[" + index + "].category");
    if (!Object.hasOwn(CATEGORY_LOAD_UNITS, item.category)) {
      throw new TypeError("supplies[" + index + "].category has no logistics load-unit mapping");
    }
    if (supplyCodes.has(item.code)) throw new TypeError("supplies contains duplicate code " + item.code);
    supplyCodes.add(item.code);
  }
}

function profileForRegion(region) {
  return REGION_PROFILES[region] ?? {
    centralDistanceKm: 110,
    primaryVehicles: 1,
    primaryTripsPerVehiclePerMonth: 14,
    primaryPayloadLoadUnits: 100,
    hubDispatchCapacityLoadUnitsPerMonth: 2200
  };
}

export function buildStrategicLogisticsNetwork(config, {
  centralInboundCapacityLoadUnitsPerMonth = 18000,
  centralStorageCapacityLoadUnits = 54000,
  lastMileTripsPerVehiclePerMonth = 18,
  lastMilePayloadLoadUnits = 75,
  averagePrimarySpeedKph = 55,
  averageLastMileSpeedKph = 32
} = {}) {
  assertConfig(config);
  requireFinite(centralInboundCapacityLoadUnitsPerMonth, "centralInboundCapacityLoadUnitsPerMonth", { min: 1 });
  requireFinite(centralStorageCapacityLoadUnits, "centralStorageCapacityLoadUnits", { min: 1 });
  requireFinite(lastMileTripsPerVehiclePerMonth, "lastMileTripsPerVehiclePerMonth", { min: 1 });
  requireFinite(lastMilePayloadLoadUnits, "lastMilePayloadLoadUnits", { min: 1 });
  requireFinite(averagePrimarySpeedKph, "averagePrimarySpeedKph", { min: 1 });
  requireFinite(averageLastMileSpeedKph, "averageLastMileSpeedKph", { min: 1 });

  const centralNode = {
    id: "QRO-CENTRAL-DC",
    name: "State central distribution point (conceptual)",
    nodeType: "central_distribution",
    evidenceType: "synthetic_location_not_observed_facility"
  };
  const grouped = new Map();
  for (const municipal of config.municipalPlanningNodes) {
    if (!grouped.has(municipal.economicRegion)) grouped.set(municipal.economicRegion, []);
    grouped.get(municipal.economicRegion).push(municipal);
  }

  const hubs = [];
  const servicePoints = [];
  const primaryRoutes = [];
  const lastMileRoutes = [];
  const transferRoutes = [];
  const regions = [...grouped.keys()].sort((a, b) => a.localeCompare(b, "es"));

  for (const region of regions) {
    const municipalities = grouped.get(region);
    const host = [...municipalities].sort((a, b) =>
      b.population2025Estimate - a.population2025Estimate || a.code.localeCompare(b.code)
    )[0];
    const profile = profileForRegion(region);
    const hubId = "QRO-REGIONAL-DC-" + slug(region).toUpperCase();
    hubs.push({
      id: hubId,
      name: "Hypothetical regional distribution node — " + region,
      nodeType: "regional_distribution",
      economicRegion: region,
      hostMunicipalityCode: host.code,
      hostMunicipalityName: host.name,
      monthlyDispatchCapacityLoadUnits: profile.hubDispatchCapacityLoadUnitsPerMonth,
      evidenceType: "synthetic_location_and_capacity_not_observed_facility"
    });

    const primaryDistanceKm = profile.centralDistanceKm;
    primaryRoutes.push({
      id: "ROUTE-CENTRAL-" + slug(region).toUpperCase(),
      routeType: "central_to_regional",
      fromNodeId: centralNode.id,
      toNodeId: hubId,
      economicRegion: region,
      distanceKm: primaryDistanceKm,
      averageSpeedKph: averagePrimarySpeedKph,
      estimatedTransitHours: Number((primaryDistanceKm / averagePrimarySpeedKph + 1.25).toFixed(2)),
      vehicles: profile.primaryVehicles,
      tripsPerVehiclePerMonth: profile.primaryTripsPerVehiclePerMonth,
      payloadLoadUnitsPerTrip: profile.primaryPayloadLoadUnits,
      monthlyCapacityLoadUnits: profile.primaryVehicles *
        profile.primaryTripsPerVehiclePerMonth * profile.primaryPayloadLoadUnits,
      evidenceType: "synthetic_route_distance_and_fleet_capacity_not_observed"
    });

    for (const municipal of municipalities) {
      const servicePointId = "QRO-SERVICE-" + municipal.code;
      servicePoints.push({
        id: servicePointId,
        name: municipal.name + " — hypothetical service node",
        nodeType: "municipal_service",
        municipalityCode: municipal.code,
        municipalityName: municipal.name,
        economicRegion: region,
        population2025Estimate: municipal.population2025Estimate,
        evidenceType: "synthetic_service_node_not_observed_facility"
      });
      const vehicleCount = municipal.population2025Estimate >= 200000 ? 2 : 1;
      const distanceKm = Math.max(6, Math.round(5 + Math.sqrt(municipal.surfaceKm2) * 1.1));
      const monthlyCapacity = vehicleCount * lastMileTripsPerVehiclePerMonth * lastMilePayloadLoadUnits;
      lastMileRoutes.push({
        id: "ROUTE-LAST-MILE-" + municipal.code,
        routeType: "regional_to_municipal_service",
        fromNodeId: hubId,
        toNodeId: servicePointId,
        economicRegion: region,
        municipalityCode: municipal.code,
        municipalityName: municipal.name,
        distanceKm,
        averageSpeedKph: averageLastMileSpeedKph,
        estimatedTransitHours: Number((distanceKm / averageLastMileSpeedKph + 0.75).toFixed(2)),
        vehicles: vehicleCount,
        tripsPerVehiclePerMonth: lastMileTripsPerVehiclePerMonth,
        payloadLoadUnitsPerTrip: lastMilePayloadLoadUnits,
        monthlyCapacityLoadUnits: monthlyCapacity,
        evidenceType: "synthetic_route_distance_and_fleet_capacity_not_observed"
      });
    }
  }

  for (const fromHub of hubs) {
    for (const toHub of hubs) {
      if (fromHub.id === toHub.id) continue;
      const fromRoute = primaryRoutes.find(route => route.economicRegion === fromHub.economicRegion);
      const toRoute = primaryRoutes.find(route => route.economicRegion === toHub.economicRegion);
      const distanceKm = Math.max(25, Math.round(
        (fromRoute.distanceKm + toRoute.distanceKm) * 0.45 + 35
      ));
      const payloadLoadUnitsPerTrip = Math.min(
        fromRoute.payloadLoadUnitsPerTrip,
        toRoute.payloadLoadUnitsPerTrip
      );
      const fromRegionIndex = regions.indexOf(fromHub.economicRegion);
      const toRegionIndex = regions.indexOf(toHub.economicRegion);
      const corridorClass = (fromRegionIndex * 3 + toRegionIndex * 5) % 4;
      const averageSpeedKph = [30, 37, 46, 55][corridorClass];
      const tollBandMxn = [55, 105, 170, 245][
        (fromRegionIndex * 2 + toRegionIndex * 3) % 4
      ];
      const tollMxn = Math.round(
        tollBandMxn + distanceKm * (0.35 + (toRegionIndex % 3) * 0.12)
      );
      const vehicles = 1;
      const tripsPerVehiclePerMonth = 4;
      transferRoutes.push({
        id: "ROUTE-REGIONAL-TRANSFER-" +
          slug(fromHub.economicRegion).toUpperCase() + "-" +
          slug(toHub.economicRegion).toUpperCase(),
        routeType: "regional_stock_transfer",
        fromNodeId: fromHub.id,
        toNodeId: toHub.id,
        fromRegion: fromHub.economicRegion,
        toRegion: toHub.economicRegion,
        distanceKm,
        averageSpeedKph,
        estimatedTransitHours: Number((distanceKm / averageSpeedKph + 1).toFixed(2)),
        tollMxn,
        tollEvidenceType: "synthetic_corridor_toll_assumption_not_observed",
        vehicles,
        tripsPerVehiclePerMonth,
        payloadLoadUnitsPerTrip,
        monthlyCapacityLoadUnits: vehicles * tripsPerVehiclePerMonth * payloadLoadUnitsPerTrip,
        leadTimeMonths: 1,
        evidenceType: "synthetic_interregional_transfer_route_not_observed"
      });
    }
  }

  return {
    metadata: {
      networkVersion: "0.3.0",
      dataClassification: config.metadata?.dataClassification ?? "synthetic_only",
      evidenceType: "synthetic_logistics_network_not_observed",
      geographicScope: config.metadata?.geography ?? "configured planning nodes",
      regionalGroupingBasis: "Administrative economic regions used only as scenario strata; not validated health catchments or referral regions.",
      routeDistanceBasis: "Declared synthetic distance controls; no route geometry, road-network routing or GPS measurements are implied.",
      transferCorridorCostBasis: "Corridor-specific synthetic average speeds and non-zero toll estimates vary independently of distance; they are stress-test parameters, not measured travel times or tariff quotations.",
      loadUnitBasis: "Category-specific synthetic logistics load units; not measured tonnes, pallet positions, cubic metres or standardized transport containers.",
      centralInboundCapacityLoadUnitsPerMonth,
      centralStorageCapacityLoadUnits
    },
    centralNode,
    regionalHubs: hubs,
    municipalServicePoints: servicePoints,
    primaryRoutes,
    lastMileRoutes,
    transferRoutes,
    suppliers: Object.entries(SUPPLIER_FAMILIES).flatMap(([family, value]) =>
      value.suppliers.map((supplier, index) => ({
        ...supplier,
        family,
        role: index === 0 ? "dominant" : "backup",
        evidenceType: "synthetic_supplier_assignment_not_observed_contract"
      }))
    )
  };
}

function percentileValue(metric, percentile, fallback = 0) {
  const value = metric?.[percentile];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function buildDemandRows(config, engineYear) {
  const itemByCode = new Map(config.supplies.map(item => [item.code, item]));
  const municipalNodes = config.municipalPlanningNodes;
  const demands = [];
  for (const summary of engineYear.supply.items) {
    const item = itemByCode.get(summary.code);
    if (!item) continue;
    const municipal = municipalNodes.find(node =>
      summary.code.startsWith("QRO-" + node.code + "-")
    );
    if (!municipal) continue;
    const demandUnits = percentileValue(summary.demandUnits, "p50");
    if (demandUnits <= 0) continue;
    const loadUnitsPerItem = CATEGORY_LOAD_UNITS[item.category];
    const supplierMix = SUPPLIER_FAMILIES[supplierFamily(item.category)].suppliers;
    demands.push({
      supplyCode: item.code,
      category: item.category,
      criticality: item.criticality,
      municipalityCode: municipal.code,
      municipalityName: municipal.name,
      economicRegion: municipal.economicRegion,
      annualDemandUnits: demandUnits,
      annualDemandLoadUnits: demandUnits * loadUnitsPerItem,
      loadUnitsPerItem,
      supplierFamily: supplierFamily(item.category),
      supplierMix,
      productKey: item.code.replace(/^QRO-\d{5}-/, ""),
      shelfLifeMonths: item.shelfLifeMonths,
      initialStockRemainingShelfLifeMonths: item.initialStockRemainingShelfLifeMonths,
      remainingShelfLifeOnReceiptMonths: item.remainingShelfLifeOnReceiptMonths,
      transferEligible: !Number.isFinite(item.shelfLifeMonths) || item.transferHandlingValidated === true
    });
  }
  return demands;
}

function normalizeRegionalSupplyAllocationMultipliers(monthlyDemandByRegion, logisticsScenario) {
  const configured = logisticsScenario.regionalSupplyAllocationMultipliers ?? {};
  if (configured === null || typeof configured !== "object" || Array.isArray(configured)) {
    throw new TypeError("logisticsScenario.regionalSupplyAllocationMultipliers must be an object");
  }
  const defaultMultiplier = logisticsScenario.defaultRegionalSupplyAllocationMultiplier ?? 1;
  requireFinite(defaultMultiplier, "logisticsScenario.defaultRegionalSupplyAllocationMultiplier", { min: 0.01, max: 5 });
  const activeRegions = new Set(monthlyDemandByRegion.keys());
  const rawByRegion = new Map();
  for (const [region, multiplier] of Object.entries(configured)) {
    requireText(region, "regionalSupplyAllocationMultipliers region");
    requireFinite(multiplier, "regionalSupplyAllocationMultipliers." + region, { min: 0.01, max: 5 });
    if (!activeRegions.has(region)) {
      throw new TypeError("Regional supply allocation multiplier references an unknown region: " + region);
    }
  }
  let totalLoad = 0;
  let weightedMultiplier = 0;
  for (const [region, load] of monthlyDemandByRegion) {
    requireFinite(load, "monthlyDemandByRegion." + region);
    const multiplier = configured[region] ?? defaultMultiplier;
    rawByRegion.set(region, multiplier);
    totalLoad += load;
    weightedMultiplier += load * multiplier;
  }
  if (totalLoad <= 1e-9 || weightedMultiplier <= 1e-9) {
    throw new RangeError("Regional supply allocation normalization requires positive regional demand");
  }
  const weightedMeanMultiplier = weightedMultiplier / totalLoad;
  return new Map([...rawByRegion.entries()].map(([region, multiplier]) => [
    region,
    multiplier / weightedMeanMultiplier
  ]));
}

function allocateScenarioYear(
  network, demands, baseScenarioId, engineYear, logisticsScenario, inventoryState,
  redistributionWeights
) {
  const centralMonthlyCapacity = network.metadata.centralInboundCapacityLoadUnitsPerMonth *
    logisticsScenario.centralCapacityFactor;
  const centralMonthlyDemand = demands.reduce((sum, item) =>
    sum + item.annualDemandLoadUnits / 12, 0);
  const supplierMonthlyLoad = demands.reduce((sum, item) => {
    const availability = supplierAvailabilityFactor(
      item.category,
      logisticsScenario.supplierBackupRecoveryRate
    );
    return sum + item.annualDemandLoadUnits / 12 * availability;
  }, 0);
  const centralSupplierRatio = centralMonthlyDemand > 0
    ? Math.min(1, supplierMonthlyLoad / centralMonthlyDemand) : 1;
  const centralThroughputRatio = supplierMonthlyLoad > 0
    ? Math.min(1, centralMonthlyCapacity / supplierMonthlyLoad) : 1;
  const centralRatio = centralSupplierRatio * centralThroughputRatio;

  const regionSummaries = [];
  const routeFlows = [];
  const municipalFlows = [];
  const supplierLoads = new Map();

  for (const demand of demands) {
    for (const supplier of demand.supplierMix) {
      const supplierLoad = demand.annualDemandLoadUnits / 12 * supplier.share;
      supplierLoads.set(supplier.id, (supplierLoads.get(supplier.id) ?? 0) + supplierLoad);
    }
  }

  const monthlyDemandByRegion = new Map();
  for (const demand of demands) {
    monthlyDemandByRegion.set(demand.economicRegion,
      (monthlyDemandByRegion.get(demand.economicRegion) ?? 0) + demand.annualDemandLoadUnits / 12
    );
  }
  const regionalSupplyAllocationMultiplierByRegion =
    normalizeRegionalSupplyAllocationMultipliers(monthlyDemandByRegion, logisticsScenario);

  const hubByRegion = new Map(network.regionalHubs.map(hub => [hub.economicRegion, hub]));
  const primaryRouteByRegion = new Map(network.primaryRoutes.map(route => [route.economicRegion, route]));
  const lastMileRouteByMunicipality = new Map(network.lastMileRoutes.map(route =>
    [route.municipalityCode, route]
  ));

  const primarySupplyRatioByRegion = new Map();
  const hubDispatchCapacityByRegion = new Map();
  const routePrimaryMetrics = new Map();
  for (const [region, monthlyLoad] of monthlyDemandByRegion.entries()) {
    const route = primaryRouteByRegion.get(region);
    const hub = hubByRegion.get(region);
    const regionalSupplyAllocationMultiplier =
      regionalSupplyAllocationMultiplierByRegion.get(region) ?? 1;
    const postCentralLoad = monthlyLoad * centralRatio * regionalSupplyAllocationMultiplier;
    const routeCapacity = route.monthlyCapacityLoadUnits * logisticsScenario.primaryRouteCapacityFactor;
    const primaryFlow = Math.min(postCentralLoad, routeCapacity);
    const primaryRatio = postCentralLoad > 0 ? primaryFlow / postCentralLoad : 1;
    const isOutage = logisticsScenario.hubOutageRegion === region;
    const hubFactor = isOutage
      ? (logisticsScenario.hubOutageCapacityFactor ?? logisticsScenario.hubCapacityFactor)
      : logisticsScenario.hubCapacityFactor;
    const hubCapacity = hub.monthlyDispatchCapacityLoadUnits * hubFactor;
    primarySupplyRatioByRegion.set(
      region,
      centralRatio * regionalSupplyAllocationMultiplier * primaryRatio
    );
    hubDispatchCapacityByRegion.set(region, hubCapacity);
    routePrimaryMetrics.set(region, {
      regionalSupplyAllocationMultiplier,
      primaryRouteUtilization: Math.min(1, primaryFlow / Math.max(1e-9, routeCapacity)),
      monthlyHubQueueLoadUnits: Math.max(0, primaryFlow - hubCapacity),
      hubDispatchCapacityLoadUnits: hubCapacity
    });
    routeFlows.push({
      baseScenarioId,
      logisticsScenarioId: logisticsScenario.id,
      year: engineYear.year,
      routeId: route.id,
      routeType: route.routeType,
      fromNodeId: route.fromNodeId,
      toNodeId: route.toNodeId,
      economicRegion: region,
      municipalityCode: null,
      distanceKm: route.distanceKm,
      estimatedTransitHours: route.estimatedTransitHours,
      tollMxn: route.tollMxn ?? 0,
      routePreference: route.routePreference ?? "synthetic_assumption",
      routeDataSource: route.routeDataSource ?? null,
      routeStatus: route.routeStatus ?? "synthetic_assumption",
      monthlyDemandLoadUnits: monthlyLoad,
      monthlyTransportedLoadUnits: primaryFlow,
      monthlyCapacityLoadUnits: routeCapacity,
      regionalSupplyAllocationMultiplier,
      utilization: Math.min(1, primaryFlow / Math.max(1e-9, routeCapacity)),
      backlogLoadUnits: Math.max(0, postCentralLoad - primaryFlow),
      monthlyHubQueueLoadUnits: Math.max(0, primaryFlow - hubCapacity),
      hubDispatchCapacityLoadUnits: hubCapacity,
      evidenceType: route.evidenceType
    });
  }

  const inventoryResult = simulateRegionalInventoryYear({
    network,
    demands,
    primarySupplyRatioByRegion,
    hubDispatchCapacityByRegion,
    logisticsScenario,
    state: inventoryState,
    year: engineYear.year,
    ...(redistributionWeights === undefined ? {} : { redistributionWeights })
  });
  const regionalRatios = new Map();
  const itemServiceRatios = inventoryResult.itemServiceRatios;
  for (const row of inventoryResult.regionSummaries) {
    const routeMetrics = routePrimaryMetrics.get(row.economicRegion);
    regionalRatios.set(row.economicRegion, row.regionalServiceRatio);
    regionSummaries.push({
      ...row,
      ...routeMetrics,
      centralRatio,
      evidenceType: "synthetic_regional_inventory_and_delivery_not_observed"
    });
  }

  const municipalDemand = new Map();
  for (const demand of demands) {
    if (!municipalDemand.has(demand.municipalityCode)) {
      municipalDemand.set(demand.municipalityCode, []);
    }
    municipalDemand.get(demand.municipalityCode).push(demand);
  }

  const municipalityLastMileRatios = new Map();
  for (const [municipalityCode, rows] of municipalDemand.entries()) {
    const route = lastMileRouteByMunicipality.get(municipalityCode);
    const region = rows[0].economicRegion;
    const regionRatio = regionalRatios.get(region) ?? 0;
    const monthlyLoad = rows.reduce((sum, item) => sum + item.annualDemandLoadUnits / 12, 0);
    const hubDeliveredMonthlyLoad = rows.reduce((sum, item) => {
      const ratio = itemServiceRatios.get(region + "::" + item.productKey) ?? 0;
      return sum + item.annualDemandLoadUnits / 12 * ratio;
    }, 0);
    const routeCapacity = route.monthlyCapacityLoadUnits * logisticsScenario.lastMileCapacityFactor;
    const deliveredLoad = Math.min(hubDeliveredMonthlyLoad, routeCapacity);
    const lastMileRatio = hubDeliveredMonthlyLoad > 0 ? deliveredLoad / hubDeliveredMonthlyLoad : 1;
    municipalityLastMileRatios.set(municipalityCode, lastMileRatio);
    const annualDemandUnits = rows.reduce((sum, item) => sum + item.annualDemandUnits, 0);
    const annualHubAvailableUnits = rows.reduce((sum, item) => {
      const ratio = itemServiceRatios.get(region + "::" + item.productKey) ?? 0;
      return sum + item.annualDemandUnits * ratio;
    }, 0);
    const annualDeliveredUnits = rows.reduce((sum, item) => {
      const ratio = itemServiceRatios.get(region + "::" + item.productKey) ?? 0;
      return sum + item.annualDemandUnits * ratio * lastMileRatio;
    }, 0);
    const annualShortfallUnits = Math.max(0, annualDemandUnits - annualDeliveredUnits);
    municipalFlows.push({
      baseScenarioId,
      logisticsScenarioId: logisticsScenario.id,
      year: engineYear.year,
      municipalityCode,
      municipalityName: rows[0].municipalityName,
      economicRegion: region,
      annualDemandUnits,
      annualHubAvailableUnits,
      annualTransportedUnits: annualDeliveredUnits,
      annualLogisticsShortfallUnits: annualShortfallUnits,
      monthlyDemandLoadUnits: monthlyLoad,
      monthlyHubAvailableLoadUnits: hubDeliveredMonthlyLoad,
      monthlyTransportedLoadUnits: deliveredLoad,
      monthlyLogisticsShortfallLoadUnits: Math.max(0, monthlyLoad - deliveredLoad),
      logisticsServiceLevel: annualDemandUnits > 0 ? annualDeliveredUnits / annualDemandUnits : 1,
      regionalServiceRatio: regionRatio,
      lastMileUtilization: Math.min(1, deliveredLoad / Math.max(1e-9, routeCapacity)),
      distanceKm: route.distanceKm,
      estimatedTransitHours: route.estimatedTransitHours,
      tollMxn: route.tollMxn ?? 0,
      routePreference: route.routePreference ?? "synthetic_assumption",
      routeDataSource: route.routeDataSource ?? null,
      routeStatus: route.routeStatus ?? "synthetic_assumption",
      evidenceType: "synthetic_service_flow_estimate_not_observed_distribution"
    });
    routeFlows.push({
      baseScenarioId,
      logisticsScenarioId: logisticsScenario.id,
      year: engineYear.year,
      routeId: route.id,
      routeType: route.routeType,
      fromNodeId: route.fromNodeId,
      toNodeId: route.toNodeId,
      economicRegion: region,
      municipalityCode,
      distanceKm: route.distanceKm,
      estimatedTransitHours: route.estimatedTransitHours,
      tollMxn: route.tollMxn ?? 0,
      routePreference: route.routePreference ?? "synthetic_assumption",
      routeDataSource: route.routeDataSource ?? null,
      routeStatus: route.routeStatus ?? "synthetic_assumption",
      monthlyDemandLoadUnits: monthlyLoad,
      monthlyTransportedLoadUnits: deliveredLoad,
      monthlyCapacityLoadUnits: routeCapacity,
      utilization: Math.min(1, deliveredLoad / Math.max(1e-9, routeCapacity)),
      backlogLoadUnits: Math.max(0, monthlyLoad - deliveredLoad),
      monthlyHubQueueLoadUnits: 0,
      hubDispatchCapacityLoadUnits: null,
      evidenceType: route.evidenceType
    });
  }

  const itemFlows = demands.map(item => {
    const regionRatio = itemServiceRatios.get(item.economicRegion + "::" + item.productKey) ?? 0;
    const lastMileRatio = municipalityLastMileRatios.get(item.municipalityCode) ?? 0;
    const deliveryRatio = regionRatio * lastMileRatio;
    return {
      baseScenarioId,
      logisticsScenarioId: logisticsScenario.id,
      year: engineYear.year,
      municipalityCode: item.municipalityCode,
      municipalityName: item.municipalityName,
      economicRegion: item.economicRegion,
      supplyCode: item.supplyCode,
      category: item.category,
      criticality: item.criticality,
      annualDemandUnits: item.annualDemandUnits,
      annualSupplierAvailableUnits: item.annualDemandUnits * supplierAvailabilityFactor(
        item.category,
        logisticsScenario.supplierBackupRecoveryRate
      ),
      annualHubAvailableUnits: item.annualDemandUnits * regionRatio,
      annualTransportedUnits: item.annualDemandUnits * deliveryRatio,
      annualLogisticsShortfallUnits: item.annualDemandUnits * (1 - deliveryRatio),
      loadUnitsPerItem: item.loadUnitsPerItem
    };
  });

  const totalDemandLoadUnits = demands.reduce((sum, item) => sum + item.annualDemandLoadUnits, 0);
  const totalTransportedLoadUnits = municipalFlows.reduce((sum, row) =>
    sum + row.monthlyTransportedLoadUnits * 12, 0);
  const supplierShareTotal = [...supplierLoads.values()].reduce((sum, value) => sum + value, 0);
  const supplierShares = [...supplierLoads.entries()].map(([supplierId, load]) => ({
    supplierId,
    monthlyDemandLoadUnits: load,
    demandShare: supplierShareTotal > 0 ? load / supplierShareTotal : 0
  }));
  const supplierHhi = supplierShares.reduce((sum, supplier) =>
    sum + supplier.demandShare ** 2, 0);
  const averageTransitHours = municipalFlows.reduce((sum, row) =>
    sum + row.annualTransportedUnits * row.estimatedTransitHours, 0) /
    Math.max(1e-9, municipalFlows.reduce((sum, row) => sum + row.annualTransportedUnits, 0));
  const municipalitiesWithShortfall = municipalFlows.filter(row =>
    row.annualLogisticsShortfallUnits > 1e-6
  ).length;

  for (const supplier of supplierShares) {
    const share = supplier.demandShare;
    const affected = logisticsScenario.supplierBackupRecoveryRate < 1 &&
      supplier.supplierId.endsWith("-A");
    supplierRiskPush(supplier, {
      baseScenarioId,
      logisticsScenarioId: logisticsScenario.id,
      year: engineYear.year,
      supplierShare: share,
      disruptionScenario: logisticsScenario.supplierBackupRecoveryRate < 1,
      capacityLossShare: affected ? 1 - logisticsScenario.supplierBackupRecoveryRate : 0
    });
  }

  const totalDemandUnits = demands.reduce((sum, item) => sum + item.annualDemandUnits, 0);
  const totalTransportedUnits = itemFlows.reduce((sum, item) => sum + item.annualTransportedUnits, 0);
  const primaryUtilizations = routeFlows.filter(row => row.routeType === "central_to_regional")
    .map(row => row.utilization);
  const lastMileUtilizations = routeFlows.filter(row => row.routeType === "regional_to_municipal_service")
    .map(row => row.utilization);
  const hubUtilizations = regionSummaries.map(row => row.hubUtilization);

  return {
    summary: {
      baseScenarioId,
      logisticsScenarioId: logisticsScenario.id,
      logisticsScenarioLabel: logisticsScenario.label,
      year: engineYear.year,
      annualDemandUnits: totalDemandUnits,
      annualTransportedUnits: totalTransportedUnits,
      annualLogisticsShortfallUnits: Math.max(0, totalDemandUnits - totalTransportedUnits),
      annualDemandLoadUnits: totalDemandLoadUnits,
      annualTransportedLoadUnits: totalTransportedLoadUnits,
      annualLogisticsShortfallLoadUnits: Math.max(0, totalDemandLoadUnits - totalTransportedLoadUnits),
      logisticsServiceLevel: totalDemandUnits > 0 ? totalTransportedUnits / totalDemandUnits : 1,
      loadServiceLevel: totalDemandLoadUnits > 0 ? totalTransportedLoadUnits / totalDemandLoadUnits : 1,
      supplierConcentrationHhi: supplierHhi,
      centralWarehouseUtilization: supplierMonthlyLoad > 0
        ? Math.min(1, supplierMonthlyLoad / Math.max(1e-9, centralMonthlyCapacity)) : 0,
      primaryRouteUtilizationP95: Math.max(0, ...primaryUtilizations),
      regionalHubUtilizationP95: Math.max(0, ...hubUtilizations),
      lastMileUtilizationP95: Math.max(0, ...lastMileUtilizations),
      weightedAverageTransitHours: Number.isFinite(averageTransitHours) ? averageTransitHours : 0,
      municipalitiesWithLogisticsShortfall: municipalitiesWithShortfall,
      annualRegionalTransfersLoadUnits: inventoryResult.annualTransferLoadUnits,
      annualExpiredRegionalBufferLoadUnits: inventoryResult.annualExpiredBufferLoadUnits,
      meanRegionalInventoryLoadUnits: inventoryResult.meanEndingInventoryLoadUnits,
      redistributionObjectiveValue: inventoryResult.redistributionOptimizationRuns.reduce(
        (sum, row) => sum + row.objectiveValue, 0
      ),
      redistributionOptimizationMonths: inventoryResult.redistributionOptimizationRuns.length,
      evidenceType: "synthetic_logistics_scenario_not_observed_delivery"
    },
    routeFlows,
    municipalFlows,
    itemFlows,
    regionalInventoryFlows: inventoryResult.regionalInventoryFlows,
    transferFlows: inventoryResult.transferFlows,
    redistributionOptimizationRuns: inventoryResult.redistributionOptimizationRuns,
    supplierRisk: supplierShares.map(supplier => ({
      baseScenarioId,
      logisticsScenarioId: logisticsScenario.id,
      year: engineYear.year,
      supplierId: supplier.supplierId,
      monthlyDemandLoadUnits: supplier.monthlyDemandLoadUnits,
      demandShare: supplier.demandShare,
      concentrationHhiContribution: supplier.demandShare ** 2,
      disrupted: logisticsScenario.supplierBackupRecoveryRate < 1 && supplier.supplierId.endsWith("-A"),
      evidenceType: "synthetic_supplier_share_not_observed_procurement"
    })),
    regionSummaries
  };
}

function supplierRiskPush(supplier, values) {
  supplier.baseScenarioId = values.baseScenarioId;
  supplier.logisticsScenarioId = values.logisticsScenarioId;
  supplier.year = values.year;
  supplier.supplierShare = values.supplierShare;
  supplier.disruptionScenario = values.disruptionScenario;
  supplier.capacityLossShare = values.capacityLossShare;
}

export function runStrategicLogisticsSimulation(config, strategicSimulation, {
  logisticsScenarioIds = STRATEGIC_LOGISTICS_SCENARIOS.map(item => item.id),
  networkOptions = {},
  redistributionWeights,
  redistributionPolicyId = redistributionWeights === undefined ? "balanced_lp" : "custom"
} = {}) {
  assertConfig(config);
  if (!strategicSimulation || !Array.isArray(strategicSimulation.scenarios)) {
    throw new TypeError("strategicSimulation.scenarios must be an array");
  }
  if (!Array.isArray(logisticsScenarioIds) || logisticsScenarioIds.length === 0 ||
      new Set(logisticsScenarioIds).size !== logisticsScenarioIds.length) {
    throw new TypeError("logisticsScenarioIds must be a non-empty array with unique values");
  }
  if (typeof redistributionPolicyId !== "string" || redistributionPolicyId.trim().length === 0) {
    throw new TypeError("redistributionPolicyId must be a non-empty string");
  }
  const selectedScenarios = logisticsScenarioIds.map(id => {
    const scenario = SCENARIO_BY_ID.get(id);
    if (!scenario) throw new TypeError("Unknown logistics scenario: " + id);
    return scenario;
  });
  const baseNetwork = buildStrategicLogisticsNetwork(config, networkOptions);
  const roadMatrixResult = networkOptions.roadNetworkMatrix
    ? applyRoadNetworkMatrix(baseNetwork, networkOptions.roadNetworkMatrix, {
      routePreference: networkOptions.routePreference ?? "suggested",
      expectedRncEdition: networkOptions.expectedRncEdition ?? "2026"
    })
    : null;
  const network = roadMatrixResult?.network ?? baseNetwork;
  const annualSummary = [];
  const routeFlows = [];
  const municipalFlows = [];
  const itemFlows = [];
  const supplierRisk = [];
  const regionalFlows = [];
  const regionalInventoryFlows = [];
  const transferFlows = [];
  const redistributionOptimizationRuns = [];

  for (const baseScenario of strategicSimulation.scenarios) {
    for (const logisticsScenario of selectedScenarios) {
      const inventoryState = createRegionalInventoryState();
      for (const engineYear of baseScenario.years) {
        if (!Array.isArray(engineYear.supply?.items)) {
          throw new TypeError("Engine year is missing supply.items for " + baseScenario.id + "/" + engineYear.year);
        }
        const demands = buildDemandRows(config, engineYear);
        const result = allocateScenarioYear(
          network, demands, baseScenario.id, engineYear, logisticsScenario, inventoryState,
          redistributionWeights
        );
        annualSummary.push(result.summary);
        routeFlows.push(...result.routeFlows);
        municipalFlows.push(...result.municipalFlows);
        itemFlows.push(...result.itemFlows);
        regionalInventoryFlows.push(...result.regionalInventoryFlows.map(row => ({
          ...row,
          baseScenarioId: baseScenario.id,
          logisticsScenarioId: logisticsScenario.id
        })));
        transferFlows.push(...result.transferFlows.map(row => ({
          ...row,
          baseScenarioId: baseScenario.id,
          logisticsScenarioId: logisticsScenario.id
        })));
        redistributionOptimizationRuns.push(...result.redistributionOptimizationRuns);
        supplierRisk.push(...result.supplierRisk);
        regionalFlows.push(...result.regionSummaries.map(row => ({
          baseScenarioId: baseScenario.id,
          logisticsScenarioId: logisticsScenario.id,
          year: engineYear.year,
          ...row,
          evidenceType: "synthetic_regional_flow_not_observed_distribution"
        })));
      }
    }
  }

  return {
    metadata: {
      logisticsVersion: "0.3.0",
      modelVersion: "strategic-supply-capacity-0.6.0",
      dataClassification: config.metadata?.dataClassification ?? "synthetic_only",
      baseScenarioIds: strategicSimulation.scenarios.map(scenario => scenario.id),
      logisticsScenarioIds: selectedScenarios.map(scenario => scenario.id),
      regionalSupplyAllocationScenarioIds: selectedScenarios
        .filter(scenario => scenario.regionalSupplyAllocationMultipliers)
        .map(scenario => scenario.id),
      regionalSupplyAllocationStressProfiles: selectedScenarios
        .filter(scenario => scenario.regionalSupplyAllocationMultipliers)
        .map(scenario => ({
          scenarioId: scenario.id,
          donorRegions: Object.keys(scenario.regionalSupplyAllocationMultipliers)
        })),
      regionalSupplyAllocationMethod: "regional-demand-load-weighted-conservation-before-route-capacity",
      networkNodeCount: 1 + network.regionalHubs.length + network.municipalServicePoints.length,
      primaryRouteCount: network.primaryRoutes.length,
      lastMileRouteCount: network.lastMileRoutes.length,
      interregionalTransferRouteCount: network.transferRoutes.length,
      roadNetworkMode: roadMatrixResult ? "inegi_rnc_public_routed_matrix" : "synthetic_assumption_routes",
      roadNetworkMatrixValidation: roadMatrixResult?.validation ?? null,
      stochastic: false,
      bufferPolicy: "14-day synthetic opening buffer, 7-day target buffer, 60-day maximum hub storage; SKU-specific",
      transferPolicy: "Monthly same-SKU lateral transfers allocated by deterministic LP under donor, recipient and shared route capacity constraints",
      redistributionOptimizer: "Deterministic primal simplex; maximizes declared priority-weighted service gain minus generalized route penalties; not MXN cost optimization",
      demandBasis: "annual item-level p50 demand from the deterministic-seeded strategic simulation, divided evenly across twelve planning months",
      routeBasis: roadMatrixResult
        ? "INEGI Red Nacional de Caminos " + roadMatrixResult.validation.roadNetworkEdition +
          " SAKBÉ routing; municipal-seat proxies, not verified facilities or live traffic"
        : "synthetic distance, fleet, payload and throughput assumptions; no road-network or GPS routing",
      redistributionPolicyId,
      redistributionWeights: redistributionWeights ?? {
        priority: { critical: 100, essential: 50, routine: 10 },
        distancePerKm: 0.05,
        transitHour: 0.2,
        tollPerRouteLoadUnit: 10
      },
      redistributionObjectiveBasis: "Linear program maximizes priority-weighted load-unit service benefit less distance, time and normalized toll penalties; weights are declared utility units, not MXN or a validated public-sector economic objective.",
      supplierBasis: "synthetic category-level supplier shares and backup-recovery assumptions",
      sourceConfigSha256: strategicSimulation.metadata?.configSha256 ?? null
    },
    network,
    annualSummary,
    routeFlows,
    regionalFlows,
    municipalFlows,
    itemFlows,
    regionalInventoryFlows,
    transferFlows,
    redistributionOptimizationRuns,
    supplierRisk,
    limitations: [
      "The network is a planning abstraction: central, regional and municipal nodes do not represent verified warehouses, hospitals, clinics or distribution facilities.",
      "Querétaro economic regions are used only as administrative scenario strata; they are not clinical catchments, referral areas or measured logistics territories.",
      "All route distances, travel speeds, fleet sizes, trips, payloads, hub capacities and supplier shares are synthetic assumptions requiring site calibration.",
      "Demand is annual item-level p50 demand divided evenly across twelve months; seasonality, daily dispatch windows, stochastic travel time, traffic, weather and vehicle breakdowns are not yet modeled.",
      "Supplier concentration and backup recovery are illustrative category-level controls, not observed procurement contracts, supplier market shares or vendor capacity commitments.",
      "Regional buffer days, hub storage ceilings, inter-hub transfer fleet, route capacities and one-period transfer lead time are synthetic controls; transfer movements are not operational instructions.",
      "The regional_supply_allocation_imbalance scenario shifts replenishment shares by region while normalizing the demand-load-weighted multiplier to conserve aggregate upstream load before route-capacity constraints; it is an optimizer stress fixture, not an observed allocation policy.",
      "Lateral transfers are restricted to the same normalized SKU across regions; products with a declared shelf life are excluded unless transferHandlingValidated is explicitly true. Expiry is preserved through the modeled transfer pipeline.",
      "The monthly buffer model allocates hub dispatch capacity by criticality tier and SKU code; its safety-stock levels remain fixed scenario controls.",
      "Regional redistribution is an optimal solution only for the declared linear surrogate objective and constraints (donor SKU supply, recipient SKU deficit, shared route capacity); it is not a currency-cost optimum or a substitute for a validated fleet/warehouse operating plan.",
      "When an INEGI road matrix is supplied, distance and optimal-condition time are RNC-derived estimates between municipal-seat proxies. These points do not identify real depots or health facilities; estimated time excludes live traffic and weather.",
      "This layer estimates transport-constrained availability separately and does not modify the strategic engine inventory, purchase orders, receiving records or operational data.",
      "Load units are abstract category weights and cannot be interpreted as tonnes, cubic metres, pallets or actual vehicle payload without logistics master data."
    ]
  };
}
