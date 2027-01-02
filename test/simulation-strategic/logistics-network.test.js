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
  assert.equal(STRATEGIC_LOGISTICS_SCENARIOS.length, 5);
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
      "--logistics-scenarios=baseline",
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
      "reproduction-manifest.json"
    ];
    const contents = await Promise.all(names.map(name => readFile(join(outputDir, name), "utf8")));
    const projection = JSON.parse(contents[0]);
    const manifest = JSON.parse(contents[7]);
    assert.equal(projection.network.regionalHubs.length, 4);
    assert.equal(projection.network.municipalServicePoints.length, 18);
    assert.equal(manifest.network.centralDistributionNodes, 1);
    assert.equal(manifest.network.regionalDistributionNodes, 4);
    assert.equal(manifest.network.municipalServiceNodes, 18);
    assert.equal(manifest.evidenceBoundary.routeDistancesObserved, false);
    assert.equal(manifest.evidenceBoundary.operationalOrdersOrMovementsExecuted, false);
    assert.equal(Object.keys(manifest.outputSha256).length, 7);
    assert.equal(contents[1].trim().split(/\r?\n/).length, 2);
    assert.equal(contents[2].trim().split(/\r?\n/).length, 23);
    assert.equal(contents[3].trim().split(/\r?\n/).length, 5);
    assert.equal(contents[4].trim().split(/\r?\n/).length, 19);
    assert.ok(contents[5].trim().split(/\r?\n/).length > 1);
    assert.ok(contents[6].trim().split(/\r?\n/).length > 1);
    for (const [name, expectedHash] of Object.entries(manifest.outputSha256)) {
      const content = await readFile(join(outputDir, name), "utf8");
      assert.equal(createHash("sha256").update(content).digest("hex"), expectedHash, name);
    }
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
