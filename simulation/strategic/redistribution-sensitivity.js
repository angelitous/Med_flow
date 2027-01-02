import { runStrategicLogisticsSimulation } from "./logistics-network.js";

export const REGIONAL_REDISTRIBUTION_SENSITIVITY_VERSION = "0.2.0";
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
      municipalServiceLevelChangesAttributedToTransfers: true,
      serviceLevelEffectEvidence: "synthetic_model_counterfactual_not_observed",
      serviceLevelIsEmpiricallyValidated: false,
      inventoryAndTransferLayerWritesOperationalStock: false,
      institutionalValidation: "not_assessed"
    },
    baseWeights: weights,
    factors: factorResults,
    metrics: REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS,
    rows: outputRows
  };
}


const FACTORIAL_DESIGN_MAX_FACTORS = 8;
const PARETO_OBJECTIVES = Object.freeze([
  "annual_expired_regional_buffer_load_units",
  "mean_regional_inventory_load_units",
  "annual_regional_transfers_load_units",
  "transfer_weighted_average_transit_hours",
  "transfer_weighted_average_distance_km",
  "transfer_dispatch_records"
]);

function factorialObjectiveVector(metrics) {
  const transferLoad = metrics.annual_regional_transfers_load_units;
  const noTransfers = Number.isFinite(transferLoad) && transferLoad <= EPSILON;
  const values = {
    annual_expired_regional_buffer_load_units: metrics.annual_expired_regional_buffer_load_units,
    mean_regional_inventory_load_units: metrics.mean_regional_inventory_load_units,
    annual_regional_transfers_load_units: transferLoad,
    transfer_weighted_average_transit_hours: metrics.transfer_weighted_average_transit_hours ?? (noTransfers ? 0 : null),
    transfer_weighted_average_distance_km: metrics.transfer_weighted_average_distance_km ?? (noTransfers ? 0 : null),
    transfer_dispatch_records: metrics.transfer_dispatch_records
  };
  return PARETO_OBJECTIVES.every(id => Number.isFinite(values[id])) ? values : null;
}

function dominatesObjectiveVector(left, right) {
  let strictlyBetter = false;
  for (const id of PARETO_OBJECTIVES) {
    if (left[id] > right[id] + EPSILON) return false;
    if (left[id] < right[id] - EPSILON) strictlyBetter = true;
  }
  return strictlyBetter;
}

/**
 * Full 2-level factorial design (2^6 cells) for the six redistribution weights.
 * Main and two-factor interaction effects use orthogonal coded contrasts.
 */
export function runRegionalRedistributionFactorialAnalysis(config, strategicSimulation, {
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
  const factors = REGIONAL_REDISTRIBUTION_SENSITIVITY_FACTORS;
  if (factors.length > FACTORIAL_DESIGN_MAX_FACTORS) {
    throw new RangeError("Factorial analysis supports at most " + FACTORIAL_DESIGN_MAX_FACTORS + " factors");
  }
  const designCellCount = 2 ** factors.length;
  const baseline = baselineResult ?? runLogistics(config, strategicSimulation, {
    logisticsScenarioIds, networkOptions, weights, policyId: basePolicyId
  });
  if (!baseline || !Array.isArray(baseline.annualSummary) || !Array.isArray(baseline.transferFlows)) {
    throw new TypeError("baselineResult must be a logistics simulation result");
  }

  const baselineRows = summarizeAnnualRows(baseline);
  const designRows = [];
  const designPoints = [];

  for (let mask = 0; mask < designCellCount; mask += 1) {
    const factorLevels = {};
    const caseWeights = structuredClone(weights);
    for (let index = 0; index < factors.length; index += 1) {
      const level = (mask & (1 << index)) === 0 ? -1 : 1;
      const factor = factors[index];
      factorLevels[factor.id] = level;
      const baseValue = readPath(weights, factor.path);
      writePath(caseWeights, factor.path, round(baseValue * (1 + level * relativeDelta)));
    }

    const designPointId = "F" + String(mask + 1).padStart(2, "0");
    const result = runLogistics(config, strategicSimulation, {
      logisticsScenarioIds,
      networkOptions,
      weights: caseWeights,
      policyId: basePolicyId + "_factorial_" + designPointId.toLowerCase()
    });
    const rows = summarizeAnnualRows(result);
    if (rows.size !== baselineRows.size) {
      throw new Error("Factorial run changed scenario/year coverage at " + designPointId);
    }
    for (const [key, baseRow] of baselineRows) {
      const row = rows.get(key);
      if (!row) throw new Error("Factorial run changed scenario/year coverage for " + key);
      const metricValues = {};
      const metricDeltas = {};
      for (const definition of REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS) {
        const value = row.metrics[definition.id];
        const baseValue = baseRow.metrics[definition.id];
        metricValues[definition.id] = round(value);
        metricDeltas[definition.id] = {
          unit: definition.unit,
          base: round(baseValue),
          value: round(value),
          delta: subtract(value, baseValue)
        };
      }
      designRows.push({
        designPointId,
        factorLevels,
        weights: caseWeights,
        baseScenarioId: row.baseScenarioId,
        logisticsScenarioId: row.logisticsScenarioId,
        year: row.year,
        metrics: metricValues,
        metricDeltas
      });
    }
    designPoints.push({ designPointId, factorLevels, weights: caseWeights });
  }

  const groups = new Map();
  for (const row of designRows) {
    const key = keyFor(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const effectRows = [];
  for (const [checkpointKey, rows] of groups) {
    if (rows.length !== designCellCount) {
      throw new Error("Incomplete factorial design at " + checkpointKey);
    }
    const first = rows[0];
    for (const definition of REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS) {
      const complete = rows.every(row => Number.isFinite(row.metrics[definition.id]));
      const estimate = factorIds => {
        if (!complete) return null;
        const contrastMean = rows.reduce((sum, row) => {
          const sign = factorIds.reduce((product, factorId) =>
            product * row.factorLevels[factorId], 1);
          return sum + row.metrics[definition.id] * sign;
        }, 0) / designCellCount;
        return round(2 * contrastMean);
      };
      for (const factor of factors) {
        effectRows.push({
          effectType: "main",
          factorIds: [factor.id],
          factorLabels: [factor.label],
          baseScenarioId: first.baseScenarioId,
          logisticsScenarioId: first.logisticsScenarioId,
          year: first.year,
          metricId: definition.id,
          metricUnit: definition.unit,
          effectEstimate: estimate([factor.id]),
          validDesignPoints: complete ? designCellCount : 0
        });
      }
      for (let left = 0; left < factors.length; left += 1) {
        for (let right = left + 1; right < factors.length; right += 1) {
          const pair = [factors[left], factors[right]];
          effectRows.push({
            effectType: "two_factor_interaction",
            factorIds: pair.map(factor => factor.id),
            factorLabels: pair.map(factor => factor.label),
            baseScenarioId: first.baseScenarioId,
            logisticsScenarioId: first.logisticsScenarioId,
            year: first.year,
            metricId: definition.id,
            metricUnit: definition.unit,
            effectEstimate: estimate(pair.map(factor => factor.id)),
            validDesignPoints: complete ? designCellCount : 0
          });
        }
      }
    }
  }

  const paretoFronts = [];
  for (const [checkpointKey, rows] of groups) {
    const baselineRow = baselineRows.get(checkpointKey);
    const feasible = [];
    let unscorableCandidateCount = 0;
    for (const row of rows) {
      const serviceLevel = row.metrics.logistics_service_level;
      const shortfall = row.metrics.annual_logistics_shortfall_units;
      const baselineService = baselineRow.metrics.logistics_service_level;
      const baselineShortfall = baselineRow.metrics.annual_logistics_shortfall_units;
      const meetsServiceGuardrail = Number.isFinite(serviceLevel) &&
        Number.isFinite(baselineService) && serviceLevel >= baselineService - EPSILON;
      const meetsShortfallGuardrail = Number.isFinite(shortfall) &&
        Number.isFinite(baselineShortfall) && shortfall <= baselineShortfall + EPSILON;
      if (!meetsServiceGuardrail || !meetsShortfallGuardrail) continue;
      const objectives = factorialObjectiveVector(row.metrics);
      if (!objectives) {
        unscorableCandidateCount += 1;
        continue;
      }
      feasible.push({ row, objectives });
    }

    const uniqueVectors = new Map();
    const baselineObjectives = factorialObjectiveVector(baselineRow.metrics);
    if (!baselineObjectives) {
      throw new Error("Balanced reference cannot be scored for Pareto screening at " + checkpointKey);
    }
    const baselineVectorKey = PARETO_OBJECTIVES.map(id => baselineObjectives[id]).join("|");
    uniqueVectors.set(baselineVectorKey, {
      designPointId: "CENTRAL_BASELINE",
      equivalentDesignPointIds: ["CENTRAL_BASELINE"],
      factorLevels: Object.fromEntries(factors.map(factor => [factor.id, 0])),
      weights,
      objectives: baselineObjectives
    });
    for (const candidate of feasible) {
      const vectorKey = PARETO_OBJECTIVES.map(id => candidate.objectives[id]).join("|");
      const existing = uniqueVectors.get(vectorKey);
      if (existing) {
        existing.equivalentDesignPointIds.push(candidate.row.designPointId);
      } else {
        uniqueVectors.set(vectorKey, {
          designPointId: candidate.row.designPointId,
          equivalentDesignPointIds: [candidate.row.designPointId],
          factorLevels: candidate.row.factorLevels,
          weights: candidate.row.weights,
          objectives: candidate.objectives
        });
      }
    }
    const candidates = [...uniqueVectors.values()];
    const front = candidates.filter(candidate =>
      !candidates.some(other =>
        other !== candidate && dominatesObjectiveVector(other.objectives, candidate.objectives)
      )
    );
    paretoFronts.push({
      baseScenarioId: baselineRow.baseScenarioId,
      logisticsScenarioId: baselineRow.logisticsScenarioId,
      year: baselineRow.year,
      baselineGuardrail: {
        minimumLogisticsServiceLevel: round(baselineRow.metrics.logistics_service_level),
        maximumAnnualShortfallUnits: round(baselineRow.metrics.annual_logistics_shortfall_units)
      },
      candidateCount: rows.length + 1,
      factorialCandidateCount: rows.length,
      feasibleCandidateCount: feasible.length + 1,
      centralBaselineIncluded: true,
      centralBaselineOnFront: front.some(point =>
        point.designPointId === "CENTRAL_BASELINE" ||
        point.equivalentDesignPointIds.includes("CENTRAL_BASELINE")
      ),
      centralBaseline: {
        designPointId: "CENTRAL_BASELINE",
        factorLevels: Object.fromEntries(factors.map(factor => [factor.id, 0])),
        weights,
        objectives: baselineObjectives
      },
      unscorableCandidateCount,
      distinctObjectiveVectors: candidates.length,
      nondominatedObjectiveVectors: front.length,
      objectiveDirections: Object.fromEntries(PARETO_OBJECTIVES.map(id => [id, "minimize"])),
      designPoints: front
    });
  }

  const serviceLevelInvariant = designRows.every(row => {
    const baselineRow = baselineRows.get(keyFor(row));
    const value = row.metrics.logistics_service_level;
    const baseValue = round(baselineRow?.metrics.logistics_service_level);
    return Number.isFinite(value) && Number.isFinite(baseValue) &&
      Math.abs(value - baseValue) <= EPSILON;
  });
  let serviceLevelChangedCheckpointCount = 0;
  let serviceLevelChangedDesignPointCount = 0;
  let serviceLevelMaxAbsoluteDeltaFromBaseline = 0;
  for (const [checkpointKey, rows] of groups) {
    const baselineRow = baselineRows.get(checkpointKey);
    let checkpointChanged = false;
    for (const row of rows) {
      const value = row.metrics.logistics_service_level;
      const baseValue = round(baselineRow?.metrics.logistics_service_level);
      if (!Number.isFinite(value) || !Number.isFinite(baseValue)) continue;
      const delta = Math.abs(value - baseValue);
      serviceLevelMaxAbsoluteDeltaFromBaseline = Math.max(
        serviceLevelMaxAbsoluteDeltaFromBaseline, delta
      );
      if (delta > EPSILON) {
        checkpointChanged = true;
        serviceLevelChangedDesignPointCount += 1;
      }
    }
    if (checkpointChanged) serviceLevelChangedCheckpointCount += 1;
  }

  const factorResponseSummaries = factors.map(factor => {
    const responses = effectRows.filter(row =>
      row.effectType === "main" &&
      row.factorIds[0] === factor.id &&
      Number.isFinite(row.effectEstimate) &&
      Math.abs(row.effectEstimate) > EPSILON
    );
    const responsiveMetricIds = [...new Set(responses.map(row => row.metricId))].sort();
    const responsiveCheckpointCount = new Set(responses.map(row =>
      keyFor(row)
    )).size;
    return {
      factorId: factor.id,
      responsive: responsiveMetricIds.length > 0,
      responsiveMetricIds,
      responsiveCheckpointCount,
      maximumAbsoluteMainEffect: round(Math.max(
        0,
        ...responses.map(row => Math.abs(row.effectEstimate))
      ))
    };
  });
  const nonresponsiveFactorIds = factorResponseSummaries
    .filter(row => !row.responsive)
    .map(row => row.factorId);

  const activeTransferDesignPointIds = new Set(
    designRows.filter(row =>
      Number.isFinite(row.metrics.annual_regional_transfers_load_units) &&
      row.metrics.annual_regional_transfers_load_units > EPSILON
    ).map(row => row.designPointId)
  );
  const activeTransferCheckpointKeys = new Set(
    designRows.filter(row =>
      Number.isFinite(row.metrics.annual_regional_transfers_load_units) &&
      row.metrics.annual_regional_transfers_load_units > EPSILON
    ).map(keyFor)
  );
  const distinctTransferLoadValueCount = new Set(
    designRows.map(row => row.metrics.annual_regional_transfers_load_units)
      .filter(Number.isFinite).map(value => round(value))
  ).size;
  const transferResponseMetricIds = [
    "annual_regional_transfers_load_units",
    "transfer_dispatch_records",
    "transfer_distinct_skus",
    "transfer_weighted_average_distance_km",
    "transfer_weighted_average_transit_hours"
  ];
  const weightResponsiveTransferCheckpointCount = [...groups.values()].filter(rows =>
    transferResponseMetricIds.some(metricId =>
      new Set(rows.map(row => row.metrics[metricId]).filter(Number.isFinite)
        .map(value => round(value))).size > 1
    )
  ).length;

  return {
    metadata: {
      schemaVersion: "medflow.regional-redistribution-factorial.v1",
      analysisVersion: REGIONAL_REDISTRIBUTION_SENSITIVITY_VERSION,
      method: "full_factorial_two_level_orthogonal",
      basePolicyId,
      relativeDelta,
      factorCount: factors.length,
      metricCount: REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS.length,
      designCellCount,
      additionalLogisticsRuns: designCellCount,
      totalLogisticsRunsIncludingBaseline: designCellCount + 1,
      scenarioYearCount: baselineRows.size,
      resultRowCount: designRows.length,
      effectRowCount: effectRows.length,
      mainEffectCount: factors.length,
      twoFactorInteractionCount: factors.length * (factors.length - 1) / 2,
      activeTransferDesignPointCount: activeTransferDesignPointIds.size,
      activeTransferCheckpointCount: activeTransferCheckpointKeys.size,
      distinctTransferLoadValueCount,
      weightResponsiveTransferCheckpointCount,
      factorResponseSummaries,
      nonresponsiveFactorIds,
      allFactorsHaveObservableMainEffects: nonresponsiveFactorIds.length === 0,
      roadNetworkMode: baseline.metadata.roadNetworkMode,
      roadNetworkValidation: baseline.metadata.roadNetworkMatrixValidation ?? null,
      weightsAreMonetaryCosts: false,
      objectiveValuesComparableAcrossPerturbations: false,
      allCasesShareStrategicSimulation: true,
      allCasesShareLogisticsScenarios: true,
      eachCaseUsesFreshRegionalInventoryState: true,
      interactionEffectsMeasured: true,
      interactionEstimator: "coded_2_level_contrast_difference_of_means",
      municipalServiceLevelInvariantAcrossDesign: serviceLevelInvariant,
      municipalServiceLevelChangedCheckpointCount: serviceLevelChangedCheckpointCount,
      municipalServiceLevelChangedDesignPointCount: serviceLevelChangedDesignPointCount,
      municipalServiceLevelMaxAbsoluteDeltaFromBaseline: round(serviceLevelMaxAbsoluteDeltaFromBaseline),
      municipalServiceLevelChangesAttributedToTransfers: true,
      serviceLevelEffectEvidence: "synthetic_model_counterfactual_not_observed",
      serviceLevelIsEmpiricallyValidated: false,
      paretoMethod: "nondominated_screening_with_service_and_shortfall_guardrails",
      paretoIncludesCentralBaseline: true,
      paretoObjectiveMetricIds: [...PARETO_OBJECTIVES],
      paretoObjectivesAreMonetaryCosts: false,
      paretoDecisionEligible: false,
      inventoryMinimizationRequiresIndependentSafetyStockGuardrail: true,
      inventoryAndTransferLayerWritesOperationalStock: false,
      institutionalValidation: "not_assessed"
    },
    baseWeights: weights,
    factors,
    metrics: REGIONAL_REDISTRIBUTION_SENSITIVITY_METRICS,
    designPoints,
    rows: designRows,
    effects: effectRows,
    paretoFronts
  };
}
