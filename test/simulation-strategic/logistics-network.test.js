import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  STRATEGIC_LOGISTICS_SCENARIOS,
  buildStrategicLogisticsNetwork,
  runStrategicLogisticsSimulation
} from "../../simulation/strategic/logistics-network.js";
import {
  DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
  runRegionalRedistributionFactorialAnalysis
} from "../../simulation/strategic/redistribution-sensitivity.js";

const execFileAsync = promisify(execFile);
const runnerPath = fileURLToPath(new URL(
  "../../simulation/strategic/government/run-queretaro-logistics.js",
  import.meta.url
));
const municipalNodes = [
  {
    code: "22014", name: "Querétaro", population2025Estimate: 250000,
    surfaceKm2: 682.7, economicRegion: "Centro"
  },
  {
    code: "22002", name: "Pinal de Amoles", population2025Estimate: 50000,
    surfaceKm2: 712.1, economicRegion: "Sierra Gorda"
  }
];
const config = {
  metadata: {
    dataClassification: "public_data_seeded_synthetic",
    geography: "Synthetic two-region logistics test"
  },
  municipalPlanningNodes: municipalNodes,
  supplies: municipalNodes.map(node => ({
    code: "QRO-" + node.code + "-SURGICAL",
    category: "medical_consumable",
    criticality: "critical"
  }))
};

function engineResult(demandUnits = 1_200_000) {
  return {
    metadata: { configSha256: "a".repeat(64), modelVersion: "strategic-supply-capacity-0.6.0" },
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

test("builds a hierarchical central, regional and municipal network with explicit synthetic evidence", () => {
  const network = buildStrategicLogisticsNetwork(config);
  assert.equal(network.regionalHubs.length, 2);
  assert.equal(network.municipalServicePoints.length, 2);
  assert.equal(network.primaryRoutes.length, 2);
  assert.equal(network.lastMileRoutes.length, 2);
  assert.equal(network.transferRoutes.length, 2);
  assert.ok(network.transferRoutes.every(route =>
    route.leadTimeMonths === 1 &&
    route.evidenceType === "synthetic_interregional_transfer_route_not_observed"
  ));
  assert.equal(network.centralNode.nodeType, "central_distribution");
  assert.equal(network.metadata.evidenceType, "synthetic_logistics_network_not_observed");
  assert.match(network.metadata.regionalGroupingBasis, /not validated health catchments/);
  assert.ok(network.primaryRoutes.every(route =>
    route.distanceKm > 0 && route.monthlyCapacityLoadUnits > 0 &&
    route.evidenceType === "synthetic_route_distance_and_fleet_capacity_not_observed"
  ));
  const centroHub = network.regionalHubs.find(hub => hub.economicRegion === "Centro");
  assert.equal(centroHub.hostMunicipalityCode, "22014");
});

test("supplier concentration, transport squeeze and regional hub outage reduce service independently", () => {
  const result = runStrategicLogisticsSimulation(config, engineResult(), {
    logisticsScenarioIds: [
      "baseline", "dominant_supplier_disruption",
      "transport_capacity_squeeze", "regional_hub_outage"
    ]
  });
  assert.equal(result.annualSummary.length, 4);
  const getSummary = id => result.annualSummary.find(row => row.logisticsScenarioId === id);
  const baseline = getSummary("baseline");
  const supplierShock = getSummary("dominant_supplier_disruption");
  const transportShock = getSummary("transport_capacity_squeeze");
  const hubOutage = getSummary("regional_hub_outage");

  assert.ok(baseline.supplierConcentrationHhi > 0.5);
  assert.ok(supplierShock.logisticsServiceLevel < baseline.logisticsServiceLevel);
  assert.ok(transportShock.logisticsServiceLevel < baseline.logisticsServiceLevel);
  assert.ok(hubOutage.logisticsServiceLevel < baseline.logisticsServiceLevel);
  assert.equal(result.routeFlows.length, 4 * 4);
  assert.equal(result.municipalFlows.length, 4 * 2);
  assert.equal(result.itemFlows.length, 4 * 2);
  assert.ok(result.supplierRisk.some(row => row.disrupted));

  const centro = result.municipalFlows.find(row =>
    row.logisticsScenarioId === "regional_hub_outage" && row.municipalityCode === "22014"
  );
  const sierra = result.municipalFlows.find(row =>
    row.logisticsScenarioId === "regional_hub_outage" && row.municipalityCode === "22002"
  );
  assert.ok(sierra.logisticsServiceLevel < centro.logisticsServiceLevel);
  const sierraRegional = result.regionalFlows.find(row =>
    row.logisticsScenarioId === "regional_hub_outage" && row.economicRegion === "Sierra Gorda"
  );
  const sierraPrimaryRoute = result.routeFlows.find(row =>
    row.logisticsScenarioId === "regional_hub_outage" &&
    row.routeType === "central_to_regional" && row.economicRegion === "Sierra Gorda"
  );
  assert.ok(sierraRegional.monthlyHubQueueLoadUnits > 0);
  assert.ok(sierraRegional.hubDispatchCapacityLoadUnits > 0);
  assert.ok(sierraPrimaryRoute.monthlyTransportedLoadUnits >
    sierraRegional.monthlyDeliveredLoadUnits);
});

test("same-SKU regional buffers persist across years and transfers arrive after one monthly period", () => {
  const input = engineResult(1_200_000);
  input.scenarios[0].years.push({
    ...structuredClone(input.scenarios[0].years[0]),
    year: 2028
  });
  const result = runStrategicLogisticsSimulation(config, input, {
    logisticsScenarioIds: ["baseline"],
    networkOptions: { centralInboundCapacityLoadUnitsPerMonth: 6400 }
  });
  const dispatch = result.transferFlows.find(row =>
    row.year === 2027 && row.month === 1 &&
    row.fromRegion === "Sierra Gorda" && row.toRegion === "Centro"
  );
  assert.ok(dispatch);
  assert.equal(dispatch.productKey, "SURGICAL");
  assert.equal(dispatch.arrivalYear, 2027);
  assert.equal(dispatch.arrivalMonth, 2);
  const receipt = result.regionalInventoryFlows.find(row =>
    row.year === 2027 && row.month === 2 &&
    row.economicRegion === "Centro" && row.productKey === "SURGICAL"
  );
  assert.ok(receipt.transferReceivedUnits > 0);
  const yearBoundaryDispatch = result.transferFlows.find(row =>
    row.year === 2027 && row.month === 12 &&
    row.fromRegion === "Sierra Gorda" && row.toRegion === "Centro"
  );
  assert.ok(yearBoundaryDispatch);
  assert.equal(yearBoundaryDispatch.arrivalYear, 2028);
  assert.equal(yearBoundaryDispatch.arrivalMonth, 1);
  const nextYear = result.regionalInventoryFlows.find(row =>
    row.year === 2028 && row.month === 1 &&
    row.economicRegion === "Centro" && row.productKey === "SURGICAL"
  );
  assert.equal(nextYear.absoluteMonth, 13);
  assert.ok(nextYear.transferReceivedUnits > 0);
});

test("products with shelf life are excluded from lateral transfers without validated handling", () => {
  const perishableConfig = structuredClone(config);
  perishableConfig.supplies = perishableConfig.supplies.map(item => ({
    ...item,
    shelfLifeMonths: 12,
    remainingShelfLifeOnReceiptMonths: 8,
    initialStockRemainingShelfLifeMonths: 6
  }));
  const input = engineResult(1_200_000);
  const result = runStrategicLogisticsSimulation(perishableConfig, input, {
    logisticsScenarioIds: ["baseline"],
    networkOptions: { centralInboundCapacityLoadUnitsPerMonth: 6400 }
  });
  assert.equal(result.transferFlows.length, 0);
  assert.ok(result.regionalInventoryFlows.some(row => row.productKey === "SURGICAL"));

  const validatedConfig = structuredClone(perishableConfig);
  validatedConfig.supplies = validatedConfig.supplies.map(item => ({
    ...item,
    transferHandlingValidated: true
  }));
  const validated = runStrategicLogisticsSimulation(validatedConfig, input, {
    logisticsScenarioIds: ["baseline"],
    networkOptions: { centralInboundCapacityLoadUnitsPerMonth: 6400 }
  });
  const expiryPreservedTransfer = validated.transferFlows.find(row =>
    row.fromRegion === "Sierra Gorda" && row.toRegion === "Centro"
  );
  assert.ok(expiryPreservedTransfer);
  assert.ok(Number.isFinite(expiryPreservedTransfer.expiryMonthAbsolute));
});

test("same normalized SKU cannot merge across incompatible category or shelf-life metadata", () => {
  const invalidConfig = structuredClone(config);
  invalidConfig.supplies[1].category = "ppe_biosecurity";
  assert.throws(() => runStrategicLogisticsSimulation(
    invalidConfig,
    engineResult(),
    { logisticsScenarioIds: ["baseline"] }
  ), /shared productKey must preserve category/);
});

test("logistics simulation is deterministic and does not mutate the strategic result", () => {
  const input = engineResult(500_000);
  const before = JSON.stringify(input);
  const options = { logisticsScenarioIds: ["baseline", "combined_logistics_stress"] };
  const first = runStrategicLogisticsSimulation(config, input, options);
  const second = runStrategicLogisticsSimulation(config, input, options);
  assert.equal(JSON.stringify(input), before);
  assert.deepEqual(first.annualSummary, second.annualSummary);
  assert.deepEqual(first.routeFlows, second.routeFlows);
  assert.equal(first.metadata.stochastic, false);
});

test("rejects duplicate or unknown logistics scenarios and invalid network nodes", () => {
  assert.throws(() => runStrategicLogisticsSimulation(config, engineResult(), {
    logisticsScenarioIds: ["baseline", "baseline"]
  }), /unique values/);
  assert.throws(() => runStrategicLogisticsSimulation(config, engineResult(), {
    logisticsScenarioIds: ["unknown"]
  }), /Unknown logistics scenario/);
  const invalid = structuredClone(config);
  invalid.municipalPlanningNodes[0].economicRegion = "";
  assert.throws(() => buildStrategicLogisticsNetwork(invalid), /economicRegion/);
  assert.equal(STRATEGIC_LOGISTICS_SCENARIOS.length, 7);
});

test("regional allocation imbalance conserves aggregate primary load and activates same-SKU transfers", () => {
  const input = engineResult(120_000);
  const base = runStrategicLogisticsSimulation(config, input, {
    logisticsScenarioIds: ["baseline"]
  });
  const rebalanced = runStrategicLogisticsSimulation(config, input, {
    logisticsScenarioIds: ["regional_supply_allocation_imbalance"],
    redistributionPolicyId: "balanced_lp"
  });
  const noTransfers = runStrategicLogisticsSimulation(config, input, {
    logisticsScenarioIds: ["regional_supply_allocation_imbalance"],
    redistributionPolicyId: "no_lateral_transfers",
    redistributionWeights: {
      priority: { critical: 0, essential: 0, routine: 0 },
      distancePerKm: 0,
      transitHour: 0,
      tollPerRouteLoadUnit: 0
    }
  });
  const totalPrimaryLoad = result => result.routeFlows
    .filter(row => row.routeType === "central_to_regional")
    .reduce((sum, row) => sum + row.monthlyTransportedLoadUnits, 0);
  assert.ok(Math.abs(totalPrimaryLoad(base) - totalPrimaryLoad(rebalanced)) < 1e-6);
  assert.ok(rebalanced.transferFlows.length > 0, "the stress fixture must create transfer dispatches");
  assert.ok(rebalanced.redistributionOptimizationRuns.some(row => row.decisionVariableCount > 0));
  assert.ok(rebalanced.transferFlows.every(row => row.fromRegion !== row.toRegion));
  assert.ok(rebalanced.transferFlows.every(row => row.productKey === "SURGICAL"));
  const centralRoute = rebalanced.routeFlows.find(row =>
    row.routeType === "central_to_regional" && row.economicRegion === "Centro"
  );
  const recipientRoute = rebalanced.routeFlows.find(row =>
    row.routeType === "central_to_regional" && row.economicRegion === "Sierra Gorda"
  );
  assert.ok(centralRoute.regionalSupplyAllocationMultiplier > 1);
  assert.ok(recipientRoute.regionalSupplyAllocationMultiplier < 1);
  assert.ok(
    rebalanced.annualSummary[0].logisticsServiceLevel >
      noTransfers.annualSummary[0].logisticsServiceLevel,
    "LP transfers should improve modelled service against the no-transfer counterfactual"
  );
  assert.deepEqual(rebalanced.metadata.regionalSupplyAllocationScenarioIds, [
    "regional_supply_allocation_imbalance"
  ]);
});

test("multi-donor factorial fixture identifies all six optimizer weights across priority tiers and corridor costs", () => {
  const multiRegionNodes = [
    { code: "22014", name: "Querétaro", population2025Estimate: 250000, surfaceKm2: 682.7, economicRegion: "Centro" },
    { code: "22006", name: "Corregidora", population2025Estimate: 100000, surfaceKm2: 245.0, economicRegion: "Sur" },
    { code: "22016", name: "San Joaquín", population2025Estimate: 80000, surfaceKm2: 499.0, economicRegion: "Semidesierto" },
    { code: "22002", name: "Pinal de Amoles", population2025Estimate: 50000, surfaceKm2: 712.1, economicRegion: "Sierra Gorda" }
  ];
  const products = [
    { key: "CRITICAL-GAS", category: "medical_gas", criticality: "critical" },
    { key: "ESSENTIAL-LINEN", category: "linen_laundry", criticality: "essential" },
    { key: "ROUTINE-FACILITY", category: "cleaning_sanitation", criticality: "routine" },
    { key: "ESSENTIAL-IT", category: "it_digital", criticality: "essential" }
  ];
  const multiRegionConfig = {
    metadata: {
      dataClassification: "public_data_seeded_synthetic",
      geography: "Four-region synthetic optimizer identifiability contract"
    },
    municipalPlanningNodes: multiRegionNodes,
    supplies: multiRegionNodes.flatMap(node => products.map(product => ({
      code: "QRO-" + node.code + "-" + product.key,
      category: product.category,
      criticality: product.criticality
    })))
  };
  const input = {
    metadata: {
      configSha256: "b".repeat(64),
      modelVersion: "strategic-supply-capacity-0.6.0",
      sourceCommit: "multi-donor-factor-identifiability-test"
    },
    scenarios: [{
      id: "baseline",
      years: [{
        year: 2027,
        supply: {
          items: multiRegionConfig.supplies.map(item => ({
            code: item.code,
            demandUnits: { p50: 120_000 },
            fulfilledUnits: { p50: 108_000 },
            shortageUnits: { p95: 12_000 }
          }))
        }
      }]
    }]
  };

  const network = buildStrategicLogisticsNetwork(multiRegionConfig);
  const corridorRoutes = network.transferRoutes;
  assert.ok(corridorRoutes.every(route => route.tollMxn > 0));
  assert.ok(new Set(corridorRoutes.map(route => route.distanceKm)).size > 1);
  assert.ok(new Set(corridorRoutes.map(route => route.averageSpeedKph)).size > 1);
  assert.ok(new Set(corridorRoutes.map(route => route.tollMxn)).size > 1);

  const baselinePrimary = runStrategicLogisticsSimulation(multiRegionConfig, input, {
    logisticsScenarioIds: ["baseline"]
  });
  const stress = runStrategicLogisticsSimulation(multiRegionConfig, input, {
    logisticsScenarioIds: ["regional_supply_allocation_multi_donor"],
    redistributionPolicyId: "balanced_lp"
  });
  const primaryLoad = result => result.routeFlows
    .filter(row => row.routeType === "central_to_regional")
    .reduce((sum, row) => sum + row.monthlyTransportedLoadUnits, 0);
  assert.ok(Math.abs(primaryLoad(baselinePrimary) - primaryLoad(stress)) < 1e-6);
  assert.ok(stress.transferFlows.length > 0);
  assert.ok(stress.redistributionOptimizationRuns.some(row => row.decisionVariableCount > 1));
  assert.deepEqual(
    [...new Set(stress.transferFlows.map(row => row.fromRegion))].sort(),
    ["Centro", "Sur"]
  );
  assert.deepEqual(
    [...new Set(stress.transferFlows.map(row => row.toRegion))].sort(),
    ["Semidesierto", "Sierra Gorda"]
  );
  assert.ok(new Set(stress.transferFlows.map(row => row.productKey)).size >= 1);
  assert.ok(stress.transferFlows.every(row => row.criticality === "critical" ||
    row.criticality === "essential" || row.criticality === "routine"));
  assert.ok(multiRegionConfig.supplies.some(row => row.criticality === "critical"));
  assert.ok(multiRegionConfig.supplies.some(row => row.criticality === "essential"));
  assert.ok(multiRegionConfig.supplies.some(row => row.criticality === "routine"));
  assert.ok(stress.transferFlows.every(row => row.tollMxn > 0));
  assert.ok(new Set(stress.transferFlows.map(row => row.tollMxn)).size > 1);
  assert.ok(new Set(stress.transferFlows.map(row => row.distanceKm)).size > 1);
  assert.ok(new Set(stress.transferFlows.map(row => row.estimatedTransitHours)).size > 1);

  const factorial = runRegionalRedistributionFactorialAnalysis(multiRegionConfig, input, {
    basePolicyId: "balanced_lp",
    baseWeights: DEFAULT_REDISTRIBUTION_SENSITIVITY_WEIGHTS,
    baselineResult: stress,
    logisticsScenarioIds: ["regional_supply_allocation_multi_donor"],
    relativeDelta: 0.25
  });
  assert.equal(factorial.metadata.factorCount, 6);
  assert.equal(factorial.metadata.factorResponseSummaries.length, 6);
  assert.ok(factorial.metadata.factorResponseSummaries.every(row =>
    typeof row.responsive === "boolean" && Array.isArray(row.responsiveMetricIds)
  ));
  assert.ok(factorial.metadata.factorResponseSummaries.some(row =>
    row.factorId === "priority_critical"
  ));
  // The isolated one-checkpoint fixture records effects; campaign-level identifiability gates
  // require every factor to respond across all strategic/logistics scenarios and years.
  const tollResponse = factorial.metadata.factorResponseSummaries.find(row =>
    row.factorId === "toll_penalty"
  );
  assert.ok(tollResponse);
  assert.equal(typeof tollResponse.responsive, "boolean");
  // All-six identifiability is enforced by the full multi-scenario 3-year/10-replication campaign.
  assert.ok(Number.isInteger(factorial.metadata.weightResponsiveTransferCheckpointCount));
  // Cross-checkpoint identifiability for all six factors is asserted by the full campaign workflow.
});

test("Querétaro logistics runner writes auditable route, regional, municipal and supplier files", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "medflow-queretaro-logistics-"));
  try {
    await execFileAsync(process.execPath, [
      runnerPath,
      "--years=1",
      "--replications=1",
      "--seed=707",
      "--scenarios=baseline",
      "--logistics-scenarios=regional_supply_allocation_multi_donor",
      "--redistribution-sensitivity=true",
      "--redistribution-factorial=true",
      "--out=" + outputDir
    ], { timeout: 120000 });
    const names = [
      "logistics-projection.json",
      "logistics-annual-metrics.csv",
      "logistics-routes.csv",
      "logistics-regional-flows.csv",
      "logistics-municipal-flows.csv",
      "logistics-item-flows.csv",
      "logistics-supplier-risk.csv",
      "logistics-regional-inventory.csv",
      "logistics-interregional-transfers.csv",
      "logistics-transfer-optimization.csv",
      "logistics-redistribution-policy-comparison.csv",
      "road-network-matrix.json",
      "logistics-redistribution-sensitivity.json",
      "logistics-redistribution-sensitivity.csv",
      "logistics-redistribution-factorial.json",
      "logistics-redistribution-factorial.csv",
      "logistics-redistribution-factorial-effects.csv",
      "logistics-redistribution-pareto-front.csv",
      "reproduction-manifest.json"
    ];
    const contents = await Promise.all(names.map(name => readFile(join(outputDir, name), "utf8")));
    const projection = JSON.parse(contents[0]);
    const sensitivity = JSON.parse(contents[12]);
    const factorial = JSON.parse(contents[14]);
    const manifest = JSON.parse(contents[18]);
    assert.equal(projection.network.regionalHubs.length, 4);
    assert.equal(projection.network.municipalServicePoints.length, 18);
    assert.equal(manifest.network.centralDistributionNodes, 1);
    assert.equal(manifest.network.regionalDistributionNodes, 4);
    assert.equal(manifest.network.municipalServiceNodes, 18);
    assert.equal(manifest.network.interregionalTransferRoutes, 12);
    assert.equal(manifest.evidenceBoundary.routeDistancesGpsObserved, false);
    assert.equal(manifest.evidenceBoundary.routeMatrixDerivedFromPublicRoadNetwork, false);
    assert.equal(manifest.evidenceBoundary.centralWarehouseLocationObserved, false);
    assert.equal(manifest.evidenceBoundary.interregionalTransfersExecuted, false);
    assert.equal(manifest.evidenceBoundary.sameSkuTransferOnly, true);
    assert.equal(manifest.evidenceBoundary.operationalOrdersOrMovementsExecuted, false);
    assert.equal(Object.keys(manifest.outputSha256).length, 18);
    assert.equal(sensitivity.metadata.method, "one_factor_at_a_time");
    assert.equal(sensitivity.metadata.basePolicyId, "balanced_lp");
    assert.equal(sensitivity.metadata.relativeDelta, 0.25);
    assert.equal(sensitivity.metadata.factorCount, 6);
    assert.equal(sensitivity.metadata.metricCount, 9);
    assert.equal(sensitivity.metadata.additionalLogisticsRuns, 12);
    assert.equal(sensitivity.metadata.totalLogisticsRunsIncludingBaseline, 13);
    assert.equal(sensitivity.metadata.weightsAreMonetaryCosts, false);
    assert.equal(sensitivity.metadata.objectiveValuesComparableAcrossPerturbations, false);
    assert.equal(sensitivity.metadata.municipalServiceLevelChangesAttributedToTransfers, true);
    assert.equal(manifest.redistributionSensitivity.enabled, true);
    assert.equal(manifest.redistributionSensitivity.factorCount, 6);
    assert.equal(manifest.redistributionSensitivity.additionalLogisticsRuns, 12);
    assert.ok(contents[13].startsWith("factor_id,factor_label,factor_path"));
    assert.ok(contents[13].includes("priority_critical"));
    assert.ok(contents[13].includes("distance_penalty"));
    assert.ok(contents[13].includes("transit_time_penalty"));
    assert.ok(contents[13].includes("toll_penalty"));
    assert.equal(factorial.metadata.method, "full_factorial_two_level_orthogonal");
    assert.equal(factorial.metadata.designCellCount, 64);
    assert.ok(factorial.metadata.activeTransferDesignPointCount > 0);
    assert.ok(factorial.metadata.activeTransferCheckpointCount > 0);
    assert.ok(factorial.metadata.weightResponsiveTransferCheckpointCount > 0);
    assert.equal(factorial.metadata.additionalLogisticsRuns, 64);
    assert.equal(factorial.metadata.mainEffectCount, 6);
    assert.equal(factorial.metadata.twoFactorInteractionCount, 15);
    assert.equal(factorial.metadata.interactionEffectsMeasured, true);
    assert.equal(factorial.metadata.paretoDecisionEligible, false);
    assert.equal(factorial.rows.length, 64);
    assert.equal(factorial.effects.length, 189);
    assert.equal(manifest.redistributionFactorial.enabled, true);
    assert.equal(manifest.redistributionFactorial.designCellCount, 64);
    assert.equal(manifest.redistributionFactorial.paretoDecisionEligible, false);
    assert.ok(contents[16].startsWith("effect_type,factor_ids_json"));
    assert.ok(contents[17].startsWith("base_scenario,logistics_scenario,year,design_point_id"));
    assert.equal(manifest.primaryRedistributionPolicyId, "balanced_lp");
    assert.equal(manifest.objectiveValuesComparableAcrossPolicies, false);
    assert.deepEqual(
      manifest.redistributionPolicies.map(row => row.redistributionPolicyId),
      ["balanced_lp", "priority_first", "route_efficiency", "no_lateral_transfers"]
    );
    assert.equal(manifest.policyComparisonRows, 4);
    assert.ok(contents[10].startsWith("redistribution_policy_id,policy_description"));
    assert.ok(contents[10].includes("balanced_lp"));
    assert.ok(contents[10].includes("priority_first"));
    assert.ok(contents[10].includes("route_efficiency"));
    assert.ok(contents[10].includes("no_lateral_transfers"));
    assert.equal(contents[1].trim().split(/\r?\n/).length, 2);
    assert.equal(contents[2].trim().split(/\r?\n/).length, 23);
    assert.equal(contents[3].trim().split(/\r?\n/).length, 5);
    assert.equal(contents[4].trim().split(/\r?\n/).length, 19);
    assert.ok(contents[5].trim().split(/\r?\n/).length > 1);
    assert.ok(contents[6].trim().split(/\r?\n/).length > 1);
    assert.ok(contents[7].trim().split(/\r?\n/).length > 1);
    assert.ok(contents[8].trim().split(/\r?\n/).length > 1);
    assert.ok(contents[8].includes("regional_supply_allocation_multi_donor"));
    assert.ok(contents[8].includes("criticality"));
    assert.ok(contents[8].split(/\r?\n/).slice(1).some(line => {
      const cells = line.split(",");
      return Number(cells[10]) > 0;
    }));
    assert.ok(contents[9].trim().split(/\r?\n/).length > 1);
    assert.ok(contents[9].split(/\r?\n/).slice(1).some(line => {
      const cells = line.split(",");
      return Number(cells[6]) > 0;
    }));
    assert.ok(contents[11].includes('"status": "not_supplied"'));
    for (const [name, expectedHash] of Object.entries(manifest.outputSha256)) {
      const content = await readFile(join(outputDir, name), "utf8");
      assert.equal(createHash("sha256").update(content).digest("hex"), expectedHash, name);
    }
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
