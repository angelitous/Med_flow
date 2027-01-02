import { runStrategicLogisticsSimulation } from "./logistics-network.js";

export const REGIONAL_REDISTRIBUTION_SENSITIVITY_VERSION = "0.1.0";
export const DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS = Object.freeze({
  priority: Object.freeze({ critical: 100, essential: 50, routine: 10 }),
  distancePerKm: 0.05,
  transitHour: 0.2,
  tollPerRouteLoadUnit: 10
});
export const REGIONAL_REDISTRIBUTION_SENSITIVITY_FACTORS = Object.freeze([
  { id: "priority_critical", label: "Critical-item priority weight", path: ["priority","critical"], unit: "optimizer_utility_points" },
  { id: "priority_essential", label: "Essential-item priority weight", path: ["priority","essential"], unit: "optimizer_utility_points" },
  { id: "priority_routine", label: "Routine-item priority weight", path: ["priority","routine"], unit: "optimizer_utility_points" },
  { id: "distance_penalty", label: "Distance penalty", path: ["distancePerKm"], unit: "optimizer_utility_points_per_km" },
  { id: "transit_time_penalty", label: "Transit-time penalty", path: ["transitHour"], unit: "optimizer_utility_points_per_hour" },
  { id: "toll_penalty", label: "Normalized toll penalty", path: ["tollPerRouteLoadUnit"], unit: "optimizer_utility_points_per_normalized_toll_unit" }
]);
export const REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS = Object.freeze([
  { id: "logistics_service_level", label: "Municipal logistics service level", unit: "ratio" },
  { id: "annual_logistics_shortfall_units", label: "Annual logistics shortfall", unit: "item_units" },
  { id: "annual_regional_transfers_load_units", label: "Annual regional transfer load", unit: "abstract_load_units" },
  { id: "annual_expired_regional_buffer_load_units", label: "Expired regional buffer load", unit: "abstract_load_units" },
  { id: "mean_regional_inventory_load_units", label: "Mean regional inventory", unit: "abstract_load_units" },
  { id: "transfer_weighted_average_transit_hours", label: "Transfer-weighted estimated transit time", unit: "hours" },
  { id: "transfer_weighted_average_distance_km", label: "Transfer-weighted road distance", unit: "km" },
  { id: "transfer_dispatch_records", label: "Synthetic transfer dispatch records", unit: "records" },
  { id: "transfer_distinct_skus", label: "Distinct transferred SKUs", unit: "normalized_skus" }
]);

const EPSILON = 1e-9;
function requireFinite(value, name, { min = 0, max = Number.POSITIVE_INFINITY } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new TypeError(name + " must be finite and within [" + min + ", " + max + "]");
  }
}
function normalizeWeights(weights) {
  if (weights === null || typeof weights !== "object") throw new TypeError("baseWeights must be an object");
  const result = {
    priority: { ...DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS.priority, ...(weights.priority ?? {}) },
    distancePerKm: weights.distancePerKm ?? DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS.distancePerKm,
    transitHour: weights.transitHour ?? DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS.transitHour,
    tollPerRouteLoadUnit: weights.tollPerRouteLoadUnit ?? DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS.tollPerRouteLoadUnit
  };
  for (const factor of REGIONAL_REDISTRIBUTION_SENSITIVITY_FACTORS) {
    const value = factor.path.length === 2 ? result[factor.path[0]][factor.path[1]] : result[factor.path[0]];
    requireFinite(value, "baseWeights." + factor.path.join("."), { min: Number.MIN_VALUE });
  }
  return result;
}
function readPath(object, path) {
  return path.reduce((value, key) => value[key], object);
}
function writePath(object, path, value) {
  const parent = path.slice(0, -1).reduce((current, key) => current[key], object);
  parent[path.at(-1)] = value;
}
function keyFor(row) {
  return [row.baseScenarioId, row.logisticsScenarioId, row.year].join("::");
}
function round(value) {
  return Number.isFinite(value) ? Number(value.toFixed(8)) : null;
}
function subtract(value, baseline) {
  return Number.isFinite(value) && Number.isFinite(baseline) ? round(value - baseline) : null;
}
function summarizeTransfers(transferFlows) {
  const groups = new Map();
  for (const transfer of transferFlows ?? []) {
    if (typeof transfer.baseScenarioId !== "string" ||
        typeof transfer.logisticsScenarioId !== "string" || !Number.isInteger(transfer.year)) {
      throw new TypeError("Transfer-flow scenario provenance is required for redistribution sensitivity analysis");
    }
    const key = keyFor(transfer);
    let row = groups.get(key);
    if (!row) {
      row = { loadUnits: 0, weightedHours: 0, weightedDistance: 0, records: 0, productKeys: new Set() };
      groups.set(key, row);
    }
    requireFinite(transfer.loadUnitsDispatched, "transfer.loadUnitsDispatched");
    row.loadUnits += transfer.loadUnitsDispatched;
    row.weightedHours += transfer.loadUnitsDispatched * transfer.estimatedTransitHours;
    row.weightedDistance += transfer.loadUnitsDispatched * transfer.distanceKm;
    row.records += 1;
    row.productKeys.add(transfer.productKey);
  }
  return groups;
}
function summarizeAnnualRows(result) {
  const transferGroups = summarizeTransfers(result.transferFlows);
  const rows = new Map();
  for (const annual of result.annualSummary) {
    const key = keyFor(annual);
    const transfer = transferGroups.get(key) ?? {
      loadUnits: 0, weightedHours: 0, weightedDistance: 0, records: 0, productKeys: new Set()
    };
    rows.set(key, {
      baseScenarioId: annual.baseScenarioId,
      logisticsScenarioId: annual.logisticsScenarioId,
      year: annual.year,
      metrics: {
        logistics_service_level: annual.logisticsServiceLevel,
        annual_logistics_shortfall_units: annual.annualLogisticsShortfallUnits,
        annual_regional_transfers_load_units: annual.annualRegionalTransfersLoadUnits,
        annual_expired_regional_buffer_load_units: annual.annualExpiredRegionalBufferLoadUnits,
        mean_regional_inventory_load_units: annual.meanRegionalInventoryLoadUnits,
        transfer_weighted_average_transit_hours: transfer.loadUnits > EPSILON
          ? transfer.weightedHours / transfer.loadUnits : null,
        transfer_weighted_average_distance_km: transfer.loadUnits > EPSILON
          ? transfer.weightedDistance / transfer.loadUnits : null,
        transfer_dispatch_records: transfer.records,
        transfer_distinct_skus: transfer.productKeys.size
      }
    });
  }
  return rows;
}
function runLogistics(config, strategicSimulation, {
  logisticsScenarioIds, networkOptions, weights, policyId
}) {
  return runStrategicLogisticsSimulation(config, strategicSimulation, {
    ...(logisticsScenarioIds === undefined ? {} : { logisticsScenarioIds }),
    networkOptions,
    redistributionWeights: weights,
    redistributionPolicyId: policyId
  });
}

/** One-factor-at-a-time LP-weight sensitivity with a shared strategic input and fresh inventory per case. */
export function runRegionalRedistributionSensitivityAnalysis(config, strategicSimulation, {
  basePolicyId = "balanced_lp",
  baseWeights = DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
  baselineResult = null,
  logisticsScenarioIds = undefined,
  networkOptions = {},
  relativeDelta = 0.25
} = {}) {
  if (typeof basePolicyId !== "string" || basePolicyId.trim().length === 0) {
    throw new TypeError("basePolicyId must be a non-empty string");
  }
  requireFinite(relativeDelta, "relativeDelta", { min: 0.01, max: 0.9 });
  if (!strategicSimulation || !Array.isArray(strategicSimulation.scenarios)) {
    throw new TypeError("strategicSimulation.scenarios must be an array");
  }
  if (logisticsScenarioIds !== undefined &&
      (!Array.isArray(logisticsScenarioIds) || logisticsScenarioIds.length === 0 ||
       new Set(logisticsScenarioIds).size !== logisticsScenarioIds.length)) {
    throw new TypeError("logisticsScenarioIds must be a non-empty unique array");
  }
  const weights = normalizeWeights(baseWeights);
  const baseline = baselineResult ?? runLogistics(config, strategicSimulation, {
    logisticsScenarioIds, networkOptions, weights, policyId: basePolicyId
  });
  if (!baseline || !Array.isArray(baseline.annualSummary) || !Array.isArray(baseline.transferFlows)) {
    throw new TypeError("baselineResult must be a logistics simulation result");
  }
  const baselineRows = summarizeAnnualRows(baseline);
  const outputRows = [];
  const factorResults = [];

  for (const factor of REGIONAL_REDISTRIBUTION_SENSITIVITY_FACTORS) {
    const lowWeights = structuredClone(weights);
    const highWeights = structuredClone(weights);
    const baseValue = readPath(weights, factor.path);
    const lowValue = round(baseValue * (1 - relativeDelta));
    const highValue = round(baseValue * (1 + relativeDelta));
    writePath(lowWeights, factor.path, lowValue);
    writePath(highWeights, factor.path, highValue);

    const lowResult = runLogistics(config, strategicSimulation, {
      logisticsScenarioIds, networkOptions, weights: lowWeights,
      policyId: basePolicyId + "_sensitivity_" + factor.id + "_low"
    });
    const highResult = runLogistics(config, strategicSimulation, {
      logisticsScenarioIds, networkOptions, weights: highWeights,
      policyId: basePolicyId + "_sensitivity_" + factor.id + "_high"
    });
    const lowRows = summarizeAnnualRows(lowResult);
    const highRows = summarizeAnnualRows(highResult);
    const checkpoints = [];

    for (const [key, baseRow] of baselineRows) {
      const lowRow = lowRows.get(key);
      const highRow = highRows.get(key);
      if (!lowRow || !highRow) throw new Error("Sensitivity run changed scenario/year coverage for " + key);
      const metrics = {};
      for (const definition of REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS) {
        const baseMetric = baseRow.metrics[definition.id];
        const lowMetric = lowRow.metrics[definition.id];
        const highMetric = highRow.metrics[definition.id];
        metrics[definition.id] = {
          unit: definition.unit,
          low: round(lowMetric),
          base: round(baseMetric),
          high: round(highMetric),
          lowDelta: subtract(lowMetric, baseMetric),
          highDelta: subtract(highMetric, baseMetric),
          absoluteRange: Number.isFinite(lowMetric) && Number.isFinite(highMetric)
            ? round(Math.abs(highMetric - lowMetric)) : null
        };
      }
      const row = {
        factorId: factor.id,
        factorLabel: factor.label,
        factorPath: factor.path.join("."),
        factorUnit: factor.unit,
        factorLowValue: lowValue,
        factorBaseValue: round(baseValue),
        factorHighValue: highValue,
        baseScenarioId: baseRow.baseScenarioId,
        logisticsScenarioId: baseRow.logisticsScenarioId,
        year: baseRow.year,
        metrics
      };
      checkpoints.push(row);
      outputRows.push(row);
    }

    factorResults.push({
      id: factor.id,
      label: factor.label,
      path: factor.path.join("."),
      unit: factor.unit,
      lowValue,
      baseValue: round(baseValue),
      highValue,
      lowWeights,
      baseWeights: weights,
      highWeights,
      scenarioYearCount: checkpoints.length
    });
  }

  return {
    metadata: {
      schemaVersion: "medflow.regional-redistribution-sensitivity.v1",
      analysisVersion: REGIONAL_REDISTRIBUTION_SENSITIVITY_VERSION,
      method: "one_factor_at_a_time",
      basePolicyId,
      relativeDelta,
      factorCount: factorResults.length,
      metricCount: REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS.length,
      additionalLogisticsRuns: factorResults.length * 2,
      totalLogisticsRunsIncludingBaseline: factorResults.length * 2 + 1,
      scenarioYearCount: baselineRows.size,
      resultRowCount: outputRows.length,
      roadNetworkMode: baseline.metadata.roadNetworkMode,
      roadNetworkValidation: baseline.metadata.roadNetworkMatrixValidation ?? null,
      weightsAreMonetaryCosts: false,
      objectiveValuesComparableAcrossPerturbations: false,
      allCasesShareStrategicSimulation: true,
      allCasesShareLogisticsScenarios: true,
      eachCaseUsesFreshRegionalInventoryState: true,
      interactionEffectsMeasured: false,
      municipalServiceLevelChangesAttributedToTransfers: false,
      inventoryAndTransferLayerWritesOperationalStock: false,
      institutionalValidation: "not_assessed"
    },
    baseWeights: weights,
    factors: factorResults,
    metrics: REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS,
    rows: outputRows
  };
}
