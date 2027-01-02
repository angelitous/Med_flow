import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
  REGIONAL_REDISTRIBUTION_SENSITIVITY_FACTORS,
  runRegionalRedistributionSensitivityAnalysis,
  runRegionalRedistributionFactorialAnalysis
} from "../../simulation/strategic/redistribution-sensitivity.js";
import { runStrategicLogisticsSimulation } from "../../simulation/strategic/logistics-network.js";

const nodes = [
  { code: "22014", name: "Querétaro", population2025Estimate: 250000, surfaceKm2: 682.7, economicRegion: "Centro" },
  { code: "22002", name: "Pinal de Amoles", population2025Estimate: 50000, surfaceKm2: 712.1, economicRegion: "Sierra Gorda" }
];
const config = {
  metadata: {
    dataClassification: "public_data_seeded_synthetic",
    geography: "Synthetic redistribution sensitivity contract"
  },
  municipalPlanningNodes: nodes,
  supplies: nodes.map(node => ({
    code: "QRO-" + node.code + "-SURGICAL",
    category: "medical_consumable",
    criticality: "critical"
  }))
};

function strategicResult(demandUnits = 1_200_000) {
  return {
    metadata: {
      configSha256: "a".repeat(64),
      modelVersion: "strategic-supply-capacity-0.6.0",
      sourceCommit: "test-fixture"
    },
    scenarios: [{
      id: "baseline",
      years: [{
        year: 2027,
        supply: {
          items: config.supplies.map(item => ({
            code: item.code,
            demandUnits: { p50: demandUnits },
            fulfilledUnits: { p50: demandUnits * 0.9 },
            shortageUnits: { p95: demandUnits * 0.1 }
          }))
        }
      }]
    }]
  };
}

test("runs one-factor-at-a-time redistribution sensitivity with the same strategic input and independent inventories", () => {
  const input = strategicResult();
  const originalConfig = JSON.stringify(config);
  const originalInput = JSON.stringify(input);
  const baseline = runStrategicLogisticsSimulation(config, input, {
    logisticsScenarioIds: ["baseline"],
    redistributionWeights: DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
    redistributionPolicyId: "balanced_lp"
  });
  const result = runRegionalRedistributionSensitivityAnalysis(config, input, {
    basePolicyId: "balanced_lp",
    baseWeights: DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
    baselineResult: baseline,
    logisticsScenarioIds: ["baseline"],
    relativeDelta: 0.25
  });

  assert.equal(result.metadata.method, "one_factor_at_a_time");
  assert.equal(result.metadata.factorCount, 6);
  assert.equal(result.metadata.metricCount, 9);
  assert.equal(result.metadata.additionalLogisticsRuns, 12);
  assert.equal(result.metadata.totalLogisticsRunsIncludingBaseline, 13);
  assert.equal(result.metadata.eachCaseUsesFreshRegionalInventoryState, true);
  assert.equal(result.metadata.interactionEffectsMeasured, false);
  assert.equal(result.metadata.weightsAreMonetaryCosts, false);
  assert.equal(result.metadata.municipalServiceLevelChangesAttributedToTransfers, true);
  assert.equal(result.metadata.serviceLevelEffectEvidence, "synthetic_model_counterfactual_not_observed");
  assert.equal(result.metadata.serviceLevelIsEmpiricallyValidated, false);
  assert.equal(result.factors.length, REGIONAL_REDISTRIBUTION_SENSITIVITY_FACTORS.length);
  assert.equal(result.rows.length, 6);
  assert.equal(Object.keys(result.rows[0].metrics).length, 9);
  assert.deepEqual(result.factors.map(row => row.id), [
    "priority_critical",
    "priority_essential",
    "priority_routine",
    "distance_penalty",
    "transit_time_penalty",
    "toll_penalty"
  ]);
  for (const factor of result.factors) {
    assert.ok(Math.abs(factor.lowValue - factor.baseValue * 0.75) < 1e-8);
    assert.ok(Math.abs(factor.highValue - factor.baseValue * 1.25) < 1e-8);
  }
  const serviceGuardrail = result.rows.find(row =>
    row.factorId === "priority_critical"
  ).metrics.logistics_service_level;
  assert.equal(serviceGuardrail.low, serviceGuardrail.base);
  assert.equal(serviceGuardrail.high, serviceGuardrail.base);
  assert.equal(JSON.stringify(config), originalConfig);
  assert.equal(JSON.stringify(input), originalInput);
});


test("runs a full 2^6 factorial design and estimates main and two-factor interaction effects", () => {
  const input = strategicResult();
  const baseline = runStrategicLogisticsSimulation(config, input, {
    logisticsScenarioIds: ["baseline"],
    redistributionWeights: DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
    redistributionPolicyId: "balanced_lp"
  });
  const result = runRegionalRedistributionFactorialAnalysis(config, input, {
    basePolicyId: "balanced_lp",
    baseWeights: DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
    baselineResult: baseline,
    logisticsScenarioIds: ["baseline"],
    relativeDelta: 0.25
  });

  assert.equal(result.metadata.method, "full_factorial_two_level_orthogonal");
  assert.equal(result.metadata.factorCount, 6);
  assert.equal(result.metadata.metricCount, 9);
  assert.equal(result.metadata.designCellCount, 64);
  assert.equal(result.metadata.additionalLogisticsRuns, 64);
  assert.equal(result.metadata.totalLogisticsRunsIncludingBaseline, 65);
  assert.equal(result.metadata.mainEffectCount, 6);
  assert.equal(result.metadata.twoFactorInteractionCount, 15);
  assert.equal(result.metadata.interactionEffectsMeasured, true);
  assert.equal(result.metadata.municipalServiceLevelInvariantAcrossDesign, true);
  assert.equal(result.metadata.municipalServiceLevelChangesAttributedToTransfers, true);
  assert.equal(result.metadata.serviceLevelEffectEvidence, "synthetic_model_counterfactual_not_observed");
  assert.equal(result.metadata.serviceLevelIsEmpiricallyValidated, false);
  assert.ok(Number.isInteger(result.metadata.municipalServiceLevelChangedCheckpointCount));
  assert.ok(Number.isInteger(result.metadata.municipalServiceLevelChangedDesignPointCount));
  assert.ok(Number.isFinite(result.metadata.municipalServiceLevelMaxAbsoluteDeltaFromBaseline));
  assert.equal(result.metadata.paretoDecisionEligible, false);
  assert.equal(result.designPoints.length, 64);
  assert.equal(result.rows.length, 64);
  assert.equal(result.effects.length, 189);
  assert.equal(result.paretoFronts.length, 1);
  assert.equal(result.paretoFronts[0].centralBaselineIncluded, true);
  assert.equal(result.paretoFronts[0].centralBaseline.designPointId, "CENTRAL_BASELINE");
  assert.ok(result.paretoFronts[0].centralBaseline.objectives);
  assert.equal(typeof result.paretoFronts[0].centralBaselineOnFront, "boolean");
  assert.ok(result.paretoFronts[0].nondominatedObjectiveVectors >= 1);
  assert.ok(result.paretoFronts[0].nondominatedObjectiveVectors <= 64);
  assert.equal(new Set(result.designPoints.map(point => JSON.stringify(point.factorLevels))).size, 64);
  assert.ok(result.effects.some(row =>
    row.effectType === "main" &&
    row.factorIds[0] === "priority_critical" &&
    row.metricId === "annual_regional_transfers_load_units" &&
    Number.isFinite(row.effectEstimate)
  ));
  assert.ok(result.effects.some(row =>
    row.effectType === "two_factor_interaction" &&
    row.factorIds.includes("priority_critical") &&
    row.factorIds.includes("distance_penalty") &&
    row.metricId === "mean_regional_inventory_load_units" &&
    Number.isFinite(row.effectEstimate)
  ));
  for (const row of result.rows) {
    for (const level of Object.values(row.factorLevels)) assert.ok(level === -1 || level === 1);
    assert.equal(
      row.metrics.logistics_service_level,
      result.paretoFronts[0].baselineGuardrail.minimumLogisticsServiceLevel
    );
  }
});

test("rejects unsafe sensitivity deltas and zero-valued base weights", () => {
  const input = strategicResult();
  const baseline = runStrategicLogisticsSimulation(config, input, {
    logisticsScenarioIds: ["baseline"],
    redistributionWeights: DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
    redistributionPolicyId: "balanced_lp"
  });
  assert.throws(() => runRegionalRedistributionSensitivityAnalysis(config, input, {
    baselineResult: baseline,
    relativeDelta: 0.95
  }), /relativeDelta/);
  assert.throws(() => runRegionalRedistributionSensitivityAnalysis(config, input, {
    baselineResult: baseline,
    baseWeights: {
      ...DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
      distancePerKm: 0
    }
  }), /baseWeights.distancePerKm/);
});
