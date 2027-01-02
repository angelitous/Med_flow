import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runStrategicSimulation } from "../engine.js";
import { runStrategicLogisticsSimulation } from "../logistics-network.js";
import {
  runRegionalRedistributionSensitivityAnalysis,
  runRegionalRedistributionFactorialAnalysis
} from "../redistribution-sensitivity.js";
import { buildQueretaroGovernmentConfig } from "./queretaro-config.js";

const here = dirname(fileURLToPath(import.meta.url));
const templatePath = resolve(here, "../fixtures/synthetic-hospital.json");
const allowedArgs = new Set([
  "years", "replications", "seed", "scenarios", "logistics-scenarios",
  "road-matrix", "road-route", "redistribution-policies",
  "redistribution-sensitivity", "redistribution-sensitivity-delta",
  "redistribution-factorial", "redistribution-factorial-delta", "out"
]);

function parseArgs(argv) {
  const args = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match) throw new Error("Invalid argument: " + argument);
    if (!allowedArgs.has(match[1])) throw new Error("Unknown argument: --" + match[1]);
    if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    args.set(match[1], match[2]);
  }
  return args;
}

function numberArgument(args, key, fallback) {
  if (!args.has(key)) return fallback;
  const value = Number(args.get(key));
  if (!Number.isFinite(value)) throw new Error("--" + key + " must be numeric");
  return value;
}

function listArgument(args, key) {
  if (!args.has(key)) return undefined;
  const values = args.get(key).split(",").map(value => value.trim()).filter(Boolean);
  if (values.length === 0 || new Set(values).size !== values.length) {
    throw new Error("--" + key + " must contain unique comma-separated values");
  }
  return values;
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function writeCsv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const REDISTRIBUTION_POLICY_PROFILES = Object.freeze({
  balanced_lp: Object.freeze({
    description: "Reference objective using the current MEDFLOW default priority and generalized route-penalty weights.",
    weights: Object.freeze({
      priority: Object.freeze({ critical: 100, essential: 50, routine: 10 }),
      distancePerKm: 0.05,
      transitHour: 0.2,
      tollPerRouteLoadUnit: 10
    })
  }),
  priority_first: Object.freeze({
    description: "Strongly prioritizes clinical criticality and urgency; route penalties are deliberately weak.",
    weights: Object.freeze({
      priority: Object.freeze({ critical: 250, essential: 80, routine: 10 }),
      distancePerKm: 0.005,
      transitHour: 0.025,
      tollPerRouteLoadUnit: 0.25
    })
  }),
  route_efficiency: Object.freeze({
    description: "Retains priority tiers while applying stronger distance, transit-time and normalized toll penalties.",
    weights: Object.freeze({
      priority: Object.freeze({ critical: 100, essential: 50, routine: 10 }),
      distancePerKm: 0.2,
      transitHour: 0.6,
      tollPerRouteLoadUnit: 20
    })
  }),
  no_lateral_transfers: Object.freeze({
    description: "Counterfactual reference with zero redistribution benefit; quantifies outcomes without lateral transfers.",
    weights: Object.freeze({
      priority: Object.freeze({ critical: 0, essential: 0, routine: 0 }),
      distancePerKm: 0,
      transitHour: 0,
      tollPerRouteLoadUnit: 0
    })
  })
});

const DEFAULT_REDISTRIBUTION_POLICY_IDS = Object.freeze([
  "balanced_lp", "priority_first", "route_efficiency", "no_lateral_transfers"
]);

const args = parseArgs(process.argv.slice(2));
const years = numberArgument(args, "years", 3);
const replications = numberArgument(args, "replications", 10);
const seed = numberArgument(args, "seed", 20270101);
if (!Number.isInteger(years) || years < 1 || years > 25) {
  throw new RangeError("--years must be an integer from 1 through 25");
}
if (!Number.isInteger(replications) || replications < 1 || replications > 1000) {
  throw new RangeError("--replications must be an integer from 1 through 1000");
}
if (!Number.isInteger(seed) || seed < 0 || seed > 2 ** 32 - 1) {
  throw new RangeError("--seed must be a 32-bit unsigned integer");
}
const scenarioIds = listArgument(args, "scenarios") ?? [
  "baseline", "supplier_disruption", "combined_stress"
];
const logisticsScenarioIds = listArgument(args, "logistics-scenarios");
const roadMatrixRoutePreference = args.get("road-route") ?? "suggested";
if (!["suggested", "toll_preferred", "toll_free"].includes(roadMatrixRoutePreference)) {
  throw new TypeError("--road-route must be suggested, toll_preferred or toll_free");
}
const roadMatrixPath = args.has("road-matrix")
  ? resolve(args.get("road-matrix"))
  : null;
const roadMatrixContents = roadMatrixPath === null ? null : await readFile(roadMatrixPath, "utf8");
const roadNetworkMatrix = roadMatrixContents === null ? null : JSON.parse(roadMatrixContents);
const outputDir = resolve(args.get("out") ??
  resolve(process.cwd(), "artifacts/queretaro-logistics-network"));

const template = JSON.parse(await readFile(templatePath, "utf8"));
const config = buildQueretaroGovernmentConfig(template, { horizonYears: years });
const strategic = runStrategicSimulation(config, {
  seed,
  replications,
  scenarioIds,
  sourceCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided"
});
const redistributionPolicyIds = listArgument(args, "redistribution-policies") ??
  [...DEFAULT_REDISTRIBUTION_POLICY_IDS];
if (redistributionPolicyIds.length === 0 ||
    new Set(redistributionPolicyIds).size !== redistributionPolicyIds.length) {
  throw new TypeError("--redistribution-policies must contain at least one unique profile");
}
const unknownRedistributionPolicies = redistributionPolicyIds.filter(id =>
  !Object.hasOwn(REDISTRIBUTION_POLICY_PROFILES, id)
);
if (unknownRedistributionPolicies.length > 0) {
  throw new TypeError("Unknown redistribution policy IDs: " + unknownRedistributionPolicies.join(", "));
}
const logisticsNetworkOptions = roadNetworkMatrix === null
  ? {}
  : { roadNetworkMatrix, routePreference: roadMatrixRoutePreference };
const redistributionPolicyRuns = redistributionPolicyIds.map(redistributionPolicyId => {
  const profile = REDISTRIBUTION_POLICY_PROFILES[redistributionPolicyId];
  const result = runStrategicLogisticsSimulation(config, strategic, {
    ...(logisticsScenarioIds === undefined ? {} : { logisticsScenarioIds }),
    networkOptions: logisticsNetworkOptions,
    redistributionWeights: profile.weights,
    redistributionPolicyId
  });
  return { redistributionPolicyId, profile, result };
});
const logistics = redistributionPolicyRuns[0].result;
const sensitivityArgument = args.get("redistribution-sensitivity") ?? "false";
if (!["true", "false"].includes(sensitivityArgument)) {
  throw new TypeError("--redistribution-sensitivity must be true or false");
}
const redistributionSensitivityEnabled = sensitivityArgument === "true";
const redistributionSensitivityDelta = numberArgument(args, "redistribution-sensitivity-delta", 0.25);
if (redistributionSensitivityEnabled &&
    (!Number.isFinite(redistributionSensitivityDelta) ||
     redistributionSensitivityDelta < 0.01 || redistributionSensitivityDelta > 0.9)) {
  throw new RangeError("--redistribution-sensitivity-delta must be between 0.01 and 0.9");
}
if (!redistributionSensitivityEnabled && args.has("redistribution-sensitivity-delta")) {
  throw new Error("--redistribution-sensitivity-delta requires --redistribution-sensitivity=true");
}
let redistributionSensitivity = null;
if (redistributionSensitivityEnabled) {
  const referencePolicy = REDISTRIBUTION_POLICY_PROFILES.balanced_lp;
  const referenceRun = redistributionPolicyRuns.find(run =>
    run.redistributionPolicyId === "balanced_lp"
  )?.result ?? runStrategicLogisticsSimulation(config, strategic, {
    ...(logisticsScenarioIds === undefined ? {} : { logisticsScenarioIds }),
    networkOptions: logisticsNetworkOptions,
    redistributionWeights: referencePolicy.weights,
    redistributionPolicyId: "balanced_lp"
  });
  redistributionSensitivity = runRegionalRedistributionSensitivityAnalysis(config, strategic, {
    basePolicyId: "balanced_lp",
    baseWeights: referencePolicy.weights,
    baselineResult: referenceRun,
    ...(logisticsScenarioIds === undefined ? {} : { logisticsScenarioIds }),
    networkOptions: logisticsNetworkOptions,
    relativeDelta: redistributionSensitivityDelta
  });
}
const factorialArgument = args.get("redistribution-factorial") ?? "false";
if (!["true", "false"].includes(factorialArgument)) {
  throw new TypeError("--redistribution-factorial must be true or false");
}
const redistributionFactorialEnabled = factorialArgument === "true";
const redistributionFactorialDelta = numberArgument(args, "redistribution-factorial-delta", 0.25);
if (redistributionFactorialEnabled &&
    (!Number.isFinite(redistributionFactorialDelta) ||
     redistributionFactorialDelta < 0.01 || redistributionFactorialDelta > 0.9)) {
  throw new RangeError("--redistribution-factorial-delta must be between 0.01 and 0.9");
}
if (!redistributionFactorialEnabled && args.has("redistribution-factorial-delta")) {
  throw new Error("--redistribution-factorial-delta requires --redistribution-factorial=true");
}
let redistributionFactorial = null;
if (redistributionFactorialEnabled) {
  const referencePolicy = REDISTRIBUTION_POLICY_PROFILES.balanced_lp;
  const referenceRun = redistributionPolicyRuns.find(run =>
    run.redistributionPolicyId === "balanced_lp"
  )?.result ?? runStrategicLogisticsSimulation(config, strategic, {
    ...(logisticsScenarioIds === undefined ? {} : { logisticsScenarioIds }),
    networkOptions: logisticsNetworkOptions,
    redistributionWeights: referencePolicy.weights,
    redistributionPolicyId: "balanced_lp"
  });
  redistributionFactorial = runRegionalRedistributionFactorialAnalysis(config, strategic, {
    basePolicyId: "balanced_lp",
    baseWeights: referencePolicy.weights,
    baselineResult: referenceRun,
    ...(logisticsScenarioIds === undefined ? {} : { logisticsScenarioIds }),
    networkOptions: logisticsNetworkOptions,
    relativeDelta: redistributionFactorialDelta
  });
}

const annualHeaders = [
  "base_scenario", "logistics_scenario", "year",
  "annual_demand_units_p50", "annual_transported_units_estimate",
  "annual_logistics_shortfall_units_estimate", "logistics_service_level",
  "annual_demand_load_units", "annual_transported_load_units",
  "annual_logistics_shortfall_load_units", "load_service_level",
  "supplier_concentration_hhi", "central_warehouse_utilization",
  "primary_route_utilization_max", "regional_hub_utilization_max",
  "last_mile_utilization_max", "weighted_average_transit_hours",
  "municipalities_with_logistics_shortfall", "annual_regional_transfers_load_units",
  "annual_expired_regional_buffer_load_units", "mean_regional_inventory_load_units",
  "redistribution_objective_value", "redistribution_optimization_months", "evidence_type"
];
const annualRows = logistics.annualSummary.map(row => [
  row.baseScenarioId, row.logisticsScenarioId, row.year,
  row.annualDemandUnits, row.annualTransportedUnits, row.annualLogisticsShortfallUnits,
  row.logisticsServiceLevel, row.annualDemandLoadUnits, row.annualTransportedLoadUnits,
  row.annualLogisticsShortfallLoadUnits, row.loadServiceLevel, row.supplierConcentrationHhi,
  row.centralWarehouseUtilization, row.primaryRouteUtilizationP95,
  row.regionalHubUtilizationP95, row.lastMileUtilizationP95,
  row.weightedAverageTransitHours, row.municipalitiesWithLogisticsShortfall,
  row.annualRegionalTransfersLoadUnits, row.annualExpiredRegionalBufferLoadUnits,
  row.meanRegionalInventoryLoadUnits, row.redistributionObjectiveValue,
  row.redistributionOptimizationMonths, row.evidenceType
]);
const routeHeaders = [
  "base_scenario", "logistics_scenario", "year", "route_id", "route_type",
  "from_node_id", "to_node_id", "economic_region", "municipality_code",
  "distance_km", "estimated_transit_hours", "toll_mxn",
  "route_preference", "route_data_source", "route_status",
  "monthly_demand_load_units", "monthly_transported_load_units",
  "monthly_capacity_load_units", "regional_supply_allocation_multiplier",
  "utilization", "backlog_load_units",
  "monthly_hub_queue_load_units", "hub_dispatch_capacity_load_units", "evidence_type"
];
const routeRows = logistics.routeFlows.map(row => [
  row.baseScenarioId, row.logisticsScenarioId, row.year, row.routeId, row.routeType,
  row.fromNodeId, row.toNodeId, row.economicRegion, row.municipalityCode,
  row.distanceKm, row.estimatedTransitHours, row.tollMxn ?? 0,
  row.routePreference ?? "synthetic_assumption", row.routeDataSource ?? "",
  row.routeStatus ?? "synthetic_assumption", row.monthlyDemandLoadUnits,
  row.monthlyTransportedLoadUnits, row.monthlyCapacityLoadUnits,
  row.regionalSupplyAllocationMultiplier ?? null,
  row.utilization, row.backlogLoadUnits,
  row.monthlyHubQueueLoadUnits ?? 0, row.hubDispatchCapacityLoadUnits ?? null, row.evidenceType
]);
const regionalHeaders = [
  "base_scenario", "logistics_scenario", "year", "economic_region",
  "monthly_demand_load_units", "monthly_delivered_load_units",
  "monthly_shortfall_load_units", "monthly_hub_queue_load_units",
  "hub_dispatch_capacity_load_units", "monthly_ending_inventory_load_units",
  "monthly_transfer_in_load_units", "monthly_transfer_out_load_units",
  "annual_expired_buffer_load_units", "annual_storage_overflow_load_units",
  "primary_route_utilization", "regional_supply_allocation_multiplier",
  "hub_utilization", "regional_service_ratio", "evidence_type"
];
const regionalRows = logistics.regionalFlows.map(row => [
  row.baseScenarioId, row.logisticsScenarioId, row.year, row.economicRegion,
  row.monthlyDemandLoadUnits, row.monthlyDeliveredLoadUnits, row.monthlyShortfallLoadUnits,
  row.monthlyHubQueueLoadUnits, row.hubDispatchCapacityLoadUnits,
  row.monthlyEndingInventoryLoadUnits, row.monthlyTransferInLoadUnits,
  row.monthlyTransferOutLoadUnits, row.annualExpiredBufferLoadUnits,
  row.annualStorageOverflowLoadUnits, row.primaryRouteUtilization,
  row.regionalSupplyAllocationMultiplier ?? null,
  row.hubUtilization, row.regionalServiceRatio, row.evidenceType
]);
const municipalHeaders = [
  "base_scenario", "logistics_scenario", "year", "municipality_code", "municipality",
  "economic_region", "annual_demand_units_p50", "annual_transported_units_estimate",
  "annual_logistics_shortfall_units_estimate", "logistics_service_level",
  "monthly_demand_load_units", "monthly_hub_available_load_units",
  "monthly_transported_load_units", "monthly_logistics_shortfall_load_units", "regional_service_ratio",
  "last_mile_utilization", "distance_km", "estimated_transit_hours",
  "toll_mxn", "route_preference", "route_data_source", "route_status", "evidence_type"
];
const municipalRows = logistics.municipalFlows.map(row => [
  row.baseScenarioId, row.logisticsScenarioId, row.year, row.municipalityCode,
  row.municipalityName, row.economicRegion, row.annualDemandUnits,
  row.annualTransportedUnits, row.annualLogisticsShortfallUnits,
  row.logisticsServiceLevel, row.monthlyDemandLoadUnits,
  row.monthlyHubAvailableLoadUnits, row.monthlyTransportedLoadUnits,
  row.monthlyLogisticsShortfallLoadUnits,
  row.regionalServiceRatio, row.lastMileUtilization, row.distanceKm,
  row.estimatedTransitHours, row.tollMxn ?? 0,
  row.routePreference ?? "synthetic_assumption", row.routeDataSource ?? "",
  row.routeStatus ?? "synthetic_assumption", row.evidenceType
]);
const itemHeaders = [
  "base_scenario", "logistics_scenario", "year", "municipality_code", "municipality",
  "economic_region", "supply_code", "category", "criticality",
  "annual_demand_units_p50", "annual_supplier_available_units_estimate",
  "annual_hub_available_units_estimate", "annual_transported_units_estimate", "annual_logistics_shortfall_units_estimate",
  "load_units_per_item", "evidence_type"
];
const itemRows = logistics.itemFlows.map(row => [
  row.baseScenarioId, row.logisticsScenarioId, row.year, row.municipalityCode,
  row.municipalityName, row.economicRegion, row.supplyCode, row.category,
  row.criticality, row.annualDemandUnits, row.annualSupplierAvailableUnits,
  row.annualHubAvailableUnits, row.annualTransportedUnits, row.annualLogisticsShortfallUnits,
  row.loadUnitsPerItem, "synthetic_item_flow_estimate_not_observed_distribution"
]);
const supplierHeaders = [
  "base_scenario", "logistics_scenario", "year", "supplier_id",
  "monthly_demand_load_units", "demand_share", "hhi_contribution",
  "disrupted", "evidence_type"
];
const supplierRows = logistics.supplierRisk.map(row => [
  row.baseScenarioId, row.logisticsScenarioId, row.year, row.supplierId,
  row.monthlyDemandLoadUnits, row.demandShare, row.concentrationHhiContribution,
  row.disrupted, row.evidenceType
]);

const filesToWrite = {
  "logistics-projection.json": JSON.stringify({
    metadata: logistics.metadata,
    network: logistics.network,
    annualSummary: logistics.annualSummary,
    regionalFlows: logistics.regionalFlows,
    redistributionOptimizationRuns: logistics.redistributionOptimizationRuns,
    limitations: logistics.limitations
  }, null, 2) + "\n",
  "logistics-annual-metrics.csv": writeCsv(annualHeaders, annualRows),
  "logistics-routes.csv": writeCsv(routeHeaders, routeRows),
  "logistics-regional-flows.csv": writeCsv(regionalHeaders, regionalRows),
  "logistics-municipal-flows.csv": writeCsv(municipalHeaders, municipalRows),
  "logistics-item-flows.csv": writeCsv(itemHeaders, itemRows),
  "logistics-supplier-risk.csv": writeCsv(supplierHeaders, supplierRows),
  "logistics-regional-inventory.csv": writeCsv([
    "base_scenario", "logistics_scenario", "year", "month", "absolute_month",
    "economic_region", "product_key", "category", "criticality",
    "opening_stock_units", "central_receipt_units",
    "transfer_received_units", "demand_units", "delivered_units", "shortfall_units",
    "expired_units", "storage_overflow_units", "transfer_sent_load_units",
    "ending_stock_units", "ending_stock_load_units", "target_safety_stock_units",
    "maximum_storage_units", "cover_days_on_hand", "evidence_type"
  ], logistics.regionalInventoryFlows.map(row => [
    row.baseScenarioId, row.logisticsScenarioId, row.year, row.month, row.absoluteMonth,
    row.economicRegion, row.productKey, row.category, row.criticality,
    row.openingStockUnits, row.centralReceiptUnits,
    row.transferReceivedUnits, row.demandUnits, row.deliveredUnits, row.shortfallUnits,
    row.expiredUnits, row.storageOverflowUnits, row.transferSentLoadUnits,
    row.endingStockUnits, row.endingStockLoadUnits, row.targetSafetyStockUnits,
    row.maximumStorageUnits, row.coverDaysOnHand, row.evidenceType
  ])),
  "logistics-interregional-transfers.csv": writeCsv([
    "transfer_id", "base_scenario", "logistics_scenario", "year", "month",
    "route_id", "from_region", "to_region", "product_key", "criticality",
    "units_dispatched", "load_units_dispatched",
    "route_capacity_load_units", "distance_km", "estimated_transit_hours",
    "toll_mxn", "route_preference", "route_data_source", "lead_time_months",
    "arrival_year", "arrival_month", "expiry_month_absolute",
    "optimization_objective_unit_value", "optimization_objective_contribution", "evidence_type"
  ], logistics.transferFlows.map(row => [
    row.transferId, row.baseScenarioId, row.logisticsScenarioId, row.year, row.month,
    row.routeId, row.fromRegion, row.toRegion, row.productKey, row.criticality,
    row.unitsDispatched, row.loadUnitsDispatched,
    row.routeCapacityLoadUnits, row.distanceKm, row.estimatedTransitHours,
    row.tollMxn, row.routePreference, row.routeDataSource, row.leadTimeMonths,
    row.arrivalYear, row.arrivalMonth, row.expiryMonthAbsolute,
    row.optimizationObjectiveUnitValue, row.optimizationObjectiveContribution, row.evidenceType
  ])),
  "logistics-transfer-optimization.csv": writeCsv([
    "redistribution_policy_id", "year", "month", "algorithm", "objective", "objective_value",
    "decision_variable_count", "constraint_count", "simplex_iterations",
    "optimality", "currency_optimized", "evidence_type"
  ], logistics.redistributionOptimizationRuns.map(row => [
    logistics.metadata.redistributionPolicyId, row.year, row.month, row.algorithm,
    row.objective, row.objectiveValue, row.decisionVariableCount, row.constraintCount,
    row.simplexIterations, row.optimality, row.currencyOptimized,
    "synthetic_allocation_decision_not_operational"
  ])),
  "logistics-redistribution-policy-comparison.csv": writeCsv([
    "redistribution_policy_id", "policy_description", "weights_json",
    "base_scenario", "logistics_scenario", "year",
    "logistics_service_level", "annual_logistics_shortfall_units_estimate",
    "annual_regional_transfers_load_units", "annual_expired_regional_buffer_load_units",
    "mean_regional_inventory_load_units", "weighted_average_transit_hours",
    "redistribution_objective_value", "redistribution_optimization_months",
    "objective_value_comparability", "road_network_mode", "evidence_type"
  ], redistributionPolicyRuns.flatMap(({ redistributionPolicyId, profile, result }) =>
    result.annualSummary.map(row => [
      redistributionPolicyId,
      profile.description,
      JSON.stringify(profile.weights),
      row.baseScenarioId,
      row.logisticsScenarioId,
      row.year,
      row.logisticsServiceLevel,
      row.annualLogisticsShortfallUnits,
      row.annualRegionalTransfersLoadUnits,
      row.annualExpiredRegionalBufferLoadUnits,
      row.meanRegionalInventoryLoadUnits,
      row.weightedAverageTransitHours,
      row.redistributionObjectiveValue,
      row.redistributionOptimizationMonths,
      "within_policy_only_not_MXN",
      result.metadata.roadNetworkMode,
      row.evidenceType
    ])
  )),
  "road-network-matrix.json": roadMatrixContents === null
    ? JSON.stringify({ status: "not_supplied", routePreference: null }, null, 2) + "\n"
    : roadMatrixContents
};
if (redistributionSensitivity) {
  const sensitivityHeaders = [
    "factor_id", "factor_label", "factor_path", "factor_unit",
    "factor_low_value", "factor_base_value", "factor_high_value",
    "base_scenario", "logistics_scenario", "year",
    "metric_id", "metric_unit", "metric_low", "metric_base", "metric_high",
    "metric_low_delta", "metric_high_delta", "metric_absolute_range"
  ];
  const sensitivityRows = redistributionSensitivity.rows.flatMap(row =>
    Object.entries(row.metrics).map(([metricId, metric]) => [
      row.factorId, row.factorLabel, row.factorPath, row.factorUnit,
      row.factorLowValue, row.factorBaseValue, row.factorHighValue,
      row.baseScenarioId, row.logisticsScenarioId, row.year,
      metricId, metric.unit, metric.low, metric.base, metric.high,
      metric.lowDelta, metric.highDelta, metric.absoluteRange
    ])
  );
  filesToWrite["logistics-redistribution-sensitivity.json"] =
    JSON.stringify(redistributionSensitivity, null, 2) + "\n";
  filesToWrite["logistics-redistribution-sensitivity.csv"] =
    writeCsv(sensitivityHeaders, sensitivityRows);
}

if (redistributionFactorial) {
  const factorialHeaders = [
    "design_point_id", "factor_levels_json", "weights_json",
    "base_scenario", "logistics_scenario", "year",
    "metric_id", "metric_unit", "metric_value", "central_baseline_value", "delta_from_central_baseline"
  ];
  const factorialRows = redistributionFactorial.rows.flatMap(row =>
    Object.entries(row.metricDeltas).map(([metricId, metric]) => [
      row.designPointId, JSON.stringify(row.factorLevels), JSON.stringify(row.weights),
      row.baseScenarioId, row.logisticsScenarioId, row.year,
      metricId, metric.unit, metric.value, metric.base, metric.delta
    ])
  );
  const effectHeaders = [
    "effect_type", "factor_ids_json", "factor_labels_json",
    "base_scenario", "logistics_scenario", "year",
    "metric_id", "metric_unit", "effect_estimate", "valid_design_points"
  ];
  const effectRows = redistributionFactorial.effects.map(row => [
    row.effectType, JSON.stringify(row.factorIds), JSON.stringify(row.factorLabels),
    row.baseScenarioId, row.logisticsScenarioId, row.year,
    row.metricId, row.metricUnit, row.effectEstimate, row.validDesignPoints
  ]);
  const paretoHeaders = [
    "base_scenario", "logistics_scenario", "year", "design_point_id",
    "equivalent_design_points_json", "factor_levels_json", "weights_json",
    "minimum_service_level_guardrail", "maximum_shortfall_units_guardrail",
    "expired_buffer_load_units", "mean_regional_inventory_load_units",
    "regional_transfer_load_units", "transfer_weighted_transit_hours",
    "transfer_weighted_distance_km", "transfer_dispatch_records"
  ];
  const paretoRows = redistributionFactorial.paretoFronts.flatMap(front =>
    front.designPoints.map(point => [
      front.baseScenarioId, front.logisticsScenarioId, front.year, point.designPointId,
      JSON.stringify(point.equivalentDesignPointIds), JSON.stringify(point.factorLevels),
      JSON.stringify(point.weights),
      front.baselineGuardrail.minimumLogisticsServiceLevel,
      front.baselineGuardrail.maximumAnnualShortfallUnits,
      point.objectives.annual_expired_regional_buffer_load_units,
      point.objectives.mean_regional_inventory_load_units,
      point.objectives.annual_regional_transfers_load_units,
      point.objectives.transfer_weighted_average_transit_hours,
      point.objectives.transfer_weighted_average_distance_km,
      point.objectives.transfer_dispatch_records
    ])
  );
  filesToWrite["logistics-redistribution-factorial.json"] =
    JSON.stringify(redistributionFactorial, null, 2) + "\n";
  filesToWrite["logistics-redistribution-factorial.csv"] =
    writeCsv(factorialHeaders, factorialRows);
  filesToWrite["logistics-redistribution-factorial-effects.csv"] =
    writeCsv(effectHeaders, effectRows);
  filesToWrite["logistics-redistribution-pareto-front.csv"] =
    writeCsv(paretoHeaders, paretoRows);
}

const manifest = {
  status: "research_prototype_public_data_seeded_synthetic",
  modelName: "MEDFLOW Strategic Multilevel Logistics Network Simulation",
  strategicModelVersion: strategic.metadata.modelVersion,
  logisticsVersion: logistics.metadata.logisticsVersion,
  dataClassification: config.metadata.dataClassification,
  configurationVersion: config.metadata.configurationVersion,
  seed,
  replications,
  horizonYears: years,
  strategicScenarioIds: strategic.scenarios.map(scenario => scenario.id),
  logisticsScenarioIds: logistics.metadata.logisticsScenarioIds,
  regionalSupplyAllocationScenarioIds: logistics.metadata.regionalSupplyAllocationScenarioIds,
  regionalSupplyAllocationMethod: logistics.metadata.regionalSupplyAllocationMethod,
  regionalSupplyAllocationStressProfiles: logistics.metadata.regionalSupplyAllocationStressProfiles,
  transferCorridorCostBasis: logistics.network.metadata.transferCorridorCostBasis,
  sourceCommit: strategic.metadata.sourceCommit,
  configSha256: strategic.metadata.configSha256,
  network: {
    centralDistributionNodes: 1,
    regionalDistributionNodes: logistics.network.regionalHubs.length,
    municipalServiceNodes: logistics.network.municipalServicePoints.length,
    primaryRoutes: logistics.network.primaryRoutes.length,
    lastMileRoutes: logistics.network.lastMileRoutes.length,
    interregionalTransferRoutes: logistics.network.transferRoutes.length
  },
  roadNetwork: {
    mode: logistics.metadata.roadNetworkMode,
    routePreference: roadNetworkMatrix === null ? null : roadMatrixRoutePreference,
    provider: roadNetworkMatrix?.metadata?.provider ?? null,
    roadNetworkEdition: roadNetworkMatrix?.metadata?.roadNetworkEdition ?? null,
    source: roadNetworkMatrix?.metadata?.source ?? null,
    retrievedAt: roadNetworkMatrix?.metadata?.retrievedAt ?? null,
    matrixSha256: roadNetworkMatrix?.metadata?.matrixSha256 ?? null,
    inputSha256: roadMatrixContents === null ? null : sha256(roadMatrixContents)
  },
  redistributionPolicies: redistributionPolicyRuns.map(({ redistributionPolicyId, profile }) => ({
    redistributionPolicyId,
    description: profile.description,
    weights: profile.weights
  })),
  primaryRedistributionPolicyId: logistics.metadata.redistributionPolicyId,
  objectiveValuesComparableAcrossPolicies: false,
  policyComparisonRows: redistributionPolicyRuns.reduce((sum, run) => sum + run.result.annualSummary.length, 0),
  redistributionSensitivity: redistributionSensitivity ? {
    enabled: true,
    method: redistributionSensitivity.metadata.method,
    basePolicyId: redistributionSensitivity.metadata.basePolicyId,
    relativeDelta: redistributionSensitivity.metadata.relativeDelta,
    factorCount: redistributionSensitivity.metadata.factorCount,
    metricCount: redistributionSensitivity.metadata.metricCount,
    additionalLogisticsRuns: redistributionSensitivity.metadata.additionalLogisticsRuns,
    totalLogisticsRunsIncludingBaseline: redistributionSensitivity.metadata.totalLogisticsRunsIncludingBaseline,
    resultRowCount: redistributionSensitivity.metadata.resultRowCount,
    roadNetworkMode: redistributionSensitivity.metadata.roadNetworkMode,
    weightsAreMonetaryCosts: false,
    objectiveValuesComparableAcrossPerturbations: false,
    interactionEffectsMeasured: false,
    outputFiles: [
      "logistics-redistribution-sensitivity.json",
      "logistics-redistribution-sensitivity.csv"
    ]
  } : { enabled: false },
  redistributionFactorial: redistributionFactorial ? {
    enabled: true,
    method: redistributionFactorial.metadata.method,
    basePolicyId: redistributionFactorial.metadata.basePolicyId,
    relativeDelta: redistributionFactorial.metadata.relativeDelta,
    factorCount: redistributionFactorial.metadata.factorCount,
    metricCount: redistributionFactorial.metadata.metricCount,
    designCellCount: redistributionFactorial.metadata.designCellCount,
    additionalLogisticsRuns: redistributionFactorial.metadata.additionalLogisticsRuns,
    totalLogisticsRunsIncludingBaseline: redistributionFactorial.metadata.totalLogisticsRunsIncludingBaseline,
    effectRowCount: redistributionFactorial.metadata.effectRowCount,
    mainEffectCount: redistributionFactorial.metadata.mainEffectCount,
    twoFactorInteractionCount: redistributionFactorial.metadata.twoFactorInteractionCount,
    activeTransferDesignPointCount: redistributionFactorial.metadata.activeTransferDesignPointCount,
    activeTransferCheckpointCount: redistributionFactorial.metadata.activeTransferCheckpointCount,
    distinctTransferLoadValueCount: redistributionFactorial.metadata.distinctTransferLoadValueCount,
    weightResponsiveTransferCheckpointCount: redistributionFactorial.metadata.weightResponsiveTransferCheckpointCount,
    factorResponseSummaries: redistributionFactorial.metadata.factorResponseSummaries,
    nonresponsiveFactorIds: redistributionFactorial.metadata.nonresponsiveFactorIds,
    allFactorsHaveObservableMainEffects: redistributionFactorial.metadata.allFactorsHaveObservableMainEffects,
    interactionEffectsMeasured: true,
    municipalServiceLevelInvariantAcrossDesign: redistributionFactorial.metadata.municipalServiceLevelInvariantAcrossDesign,
    municipalServiceLevelChangedCheckpointCount: redistributionFactorial.metadata.municipalServiceLevelChangedCheckpointCount,
    municipalServiceLevelChangedDesignPointCount: redistributionFactorial.metadata.municipalServiceLevelChangedDesignPointCount,
    municipalServiceLevelMaxAbsoluteDeltaFromBaseline: redistributionFactorial.metadata.municipalServiceLevelMaxAbsoluteDeltaFromBaseline,
    municipalServiceLevelChangesAttributedToTransfers: true,
    serviceLevelEffectEvidence: redistributionFactorial.metadata.serviceLevelEffectEvidence,
    serviceLevelIsEmpiricallyValidated: false,
    paretoDecisionEligible: false,
    paretoObjectiveMetricIds: redistributionFactorial.metadata.paretoObjectiveMetricIds,
    paretoFrontCount: redistributionFactorial.paretoFronts.length,
    outputFiles: [
      "logistics-redistribution-factorial.json",
      "logistics-redistribution-factorial.csv",
      "logistics-redistribution-factorial-effects.csv",
      "logistics-redistribution-pareto-front.csv"
    ]
  } : { enabled: false },
  evidenceBoundary: {
    institutionalValidation: "not_assessed",
    siteCalibration: "not_performed",
    routeDistancesGpsObserved: false,
    routeMatrixDerivedFromPublicRoadNetwork: roadNetworkMatrix !== null,
    roadNetworkEdition: roadNetworkMatrix?.metadata?.roadNetworkEdition ?? null,
    municipalSeatProxiesUsed: roadNetworkMatrix !== null,
    facilityLocationsObserved: false,
    centralWarehouseLocationObserved: false,
    supplierSharesObserved: false,
    operationalOrdersOrMovementsExecuted: false,
    existingStrategicInventoryModified: false,
    regionalBufferDaysSynthetic: true,
    interregionalTransfersExecuted: false,
    sameSkuTransferOnly: true,
    perishableTransferRequiresValidatedHandling: true
  },
  limitations: logistics.limitations,
  outputSha256: Object.fromEntries(
    Object.entries(filesToWrite).map(([name, content]) => [name, sha256(content)])
  ),
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version
};
filesToWrite["reproduction-manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";
await mkdir(outputDir, { recursive: true });
await Promise.all(Object.entries(filesToWrite).map(([name, content]) =>
  writeFile(resolve(outputDir, name), content)
));

console.log(JSON.stringify({
  outputDir,
  dataClassification: config.metadata.dataClassification,
  network: manifest.network,
  strategicScenarios: manifest.strategicScenarioIds,
  logisticsScenarios: manifest.logisticsScenarioIds,
  annualRows: annualRows.length,
  routeRows: routeRows.length,
  municipalRows: municipalRows.length,
  supplierRows: supplierRows.length,
  regionalInventoryRows: logistics.regionalInventoryFlows.length,
  interregionalTransferRows: logistics.transferFlows.length,
  redistributionOptimizationRows: logistics.redistributionOptimizationRuns.length,
  redistributionPolicyIds,
  primaryRedistributionPolicyId: logistics.metadata.redistributionPolicyId,
  policyComparisonRows: filesToWrite["logistics-redistribution-policy-comparison.csv"]
    .trim().split(/\r?\n/).length - 1,
  redistributionSensitivity: manifest.redistributionSensitivity,
  redistributionFactorial: manifest.redistributionFactorial,
  roadNetworkMode: logistics.metadata.roadNetworkMode,
  roadNetworkMatrixSha256: roadNetworkMatrix?.metadata?.matrixSha256 ?? null,
  evidenceBoundary: manifest.evidenceBoundary
}, null, 2));
