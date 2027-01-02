import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  INEGI_SAKBE_ROUTE_PREFERENCES,
  applyRoadNetworkMatrix,
  buildRoadNetworkNodePlan,
  generateInegiRoadNetworkMatrix,
  validateRoadNetworkMatrix
} from "../../simulation/strategic/road-network-matrix.js";
import {
  buildStrategicLogisticsNetwork,
  runStrategicLogisticsSimulation
} from "../../simulation/strategic/logistics-network.js";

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
  metadata: { dataClassification: "public_data_seeded_synthetic", geography: "synthetic test" },
  municipalPlanningNodes: municipalNodes,
  supplies: [{ code: "QRO-22014-SUR", category: "medical_consumable" }]
};
const source = "INEGI, SAKBÉ Sistema de Ruteo de México v3.1, Red Nacional de Caminos Edición 2026";
const now = "2027-01-01T12:00:00.000Z";

function matrixFor(network) {
  const plan = buildRoadNetworkNodePlan(network);
  const artifact = {
    schemaVersion: "1.0.0",
    metadata: {
      provider: "INEGI SAKBÉ API v3.1",
      roadNetwork: "Red Nacional de Caminos",
      roadNetworkEdition: "2026",
      source,
      retrievedAt: now,
      routeTimeMethod: "optimal continuous travel conditions"
    },
    nodes: plan.nodes.map(node => ({
      ...node,
      inegiDestinationId: node.id === network.centralNode.id ? 1 : 2
    })),
    routes: plan.edges.flatMap(edge => INEGI_SAKBE_ROUTE_PREFERENCES.map(routePreference => ({
      ...edge,
      routePreference,
      distanceKm: edge.fromNodeId === edge.toNodeId ? 0 : 25,
      durationMinutes: edge.fromNodeId === edge.toNodeId ? 0 : 30,
      tollMxn: routePreference === "toll_preferred" ? 120 : 0,
      routeStatus: edge.fromNodeId === edge.toNodeId
        ? "same_public_municipal_seat_anchor"
        : "routed_by_inegi_rnc",
      source
    })))
  };
  const metadataForDigest = { ...artifact.metadata };
  delete metadataForDigest.matrixSha256;
  artifact.metadata.matrixSha256 = createHash("sha256")
    .update(JSON.stringify({
      metadata: metadataForDigest,
      nodes: artifact.nodes,
      routes: artifact.routes
    }))
    .digest("hex");
  return artifact;
}

test("builds a road-matrix plan from public municipal-seat proxies, not hospital locations", () => {
  const network = buildStrategicLogisticsNetwork(config);
  const plan = buildRoadNetworkNodePlan(network);
  assert.equal(plan.nodes.find(node => node.id === network.centralNode.id).searchName,
    "Santiago de Querétaro, Querétaro");
  assert.ok(plan.nodes.every(node => !/hospital|warehouse/i.test(node.searchName)));
  assert.equal(plan.edges.length,
    network.primaryRoutes.length + network.lastMileRoutes.length + network.transferRoutes.length);
});

test("INEGI matrix applies directional route metrics and verifies the 2026 source", () => {
  const network = buildStrategicLogisticsNetwork(config);
  const artifact = matrixFor(network);
  const validation = validateRoadNetworkMatrix(artifact, {
    expectedRncEdition: "2026",
    routePreference: "suggested",
    requiredRouteIds: [
      ...network.primaryRoutes,
      ...network.lastMileRoutes,
      ...network.transferRoutes
    ].map(route => route.id),
    now: new Date(now)
  });
  assert.equal(validation.valid, true);
  assert.equal(validation.roadNetworkEdition, "2026");
  const tamperedRoute = structuredClone(artifact);
  tamperedRoute.routes[0].distanceKm += 1;
  assert.throws(() => validateRoadNetworkMatrix(tamperedRoute, {
    now: new Date(now)
  }), /content hash/);
  const tamperedMetadata = structuredClone(artifact);
  tamperedMetadata.metadata.retrievedAt = "2026-12-31T12:00:00.000Z";
  assert.throws(() => validateRoadNetworkMatrix(tamperedMetadata, {
    now: new Date(now)
  }), /content hash/);
  const applied = applyRoadNetworkMatrix(network, artifact, {
    routePreference: "suggested",
    expectedRncEdition: "2026",
    now: new Date(now)
  });
  assert.equal(applied.network.primaryRoutes[0].distanceKm, 25);
  assert.equal(applied.network.primaryRoutes[0].estimatedTransitHours, 0.5);
  assert.equal(applied.network.metadata.facilityLocationsObserved, false);
  assert.equal(applied.network.primaryRoutes[0].evidenceType,
    "public_inegi_rnc_route_estimate_not_observed_travel_time");
  const modified = structuredClone(artifact);
  modified.routes[0].distanceKm += 1;
  assert.throws(() => validateRoadNetworkMatrix(modified, { now: new Date(now) }), /content hash/);
});

test("fails closed for stale, mismatched-edition or incomplete matrices", () => {
  const network = buildStrategicLogisticsNetwork(config);
  const artifact = matrixFor(network);
  assert.throws(() => validateRoadNetworkMatrix({
    ...artifact,
    metadata: { ...artifact.metadata, roadNetworkEdition: "2025", source: source.replace("2026", "2025") }
  }, { now: new Date(now) }), /does not match the required RNC edition|expected 2026/);
  assert.throws(() => validateRoadNetworkMatrix({
    ...artifact,
    metadata: { ...artifact.metadata, retrievedAt: "2025-01-01T00:00:00.000Z" }
  }, { now: new Date(now) }), /stale/);
  const incomplete = {
    ...artifact,
    routes: artifact.routes.filter(row => row.routeId !== network.transferRoutes[0].id)
  };
  incomplete.metadata = { ...artifact.metadata };
  const incompleteMetadataForDigest = { ...incomplete.metadata };
  delete incompleteMetadataForDigest.matrixSha256;
  incomplete.metadata.matrixSha256 = createHash("sha256")
    .update(JSON.stringify({
      metadata: incompleteMetadataForDigest,
      nodes: incomplete.nodes,
      routes: incomplete.routes
    }))
    .digest("hex");
  assert.throws(() => validateRoadNetworkMatrix(incomplete, {
    requiredRouteIds: [...network.primaryRoutes, ...network.lastMileRoutes, ...network.transferRoutes]
      .map(route => route.id),
    now: new Date(now)
  }), /missing suggested route/);
});

test("INEGI SAKBÉ adapter resolves destinations and gathers each requested route preference", async () => {
  const network = buildStrategicLogisticsNetwork(config);
  const requests = [];
  const fetchImpl = async (url, init) => {
    const parameters = new URLSearchParams(init.body);
    const endpoint = url.split("/").at(-1);
    requests.push({ endpoint, parameters });
    const responseData = endpoint === "buscadestino"
      ? [{
        id_dest: parameters.get("buscar").startsWith("Santiago") ? 1 : 2,
        nombre: parameters.get("buscar").startsWith("Santiago")
          ? "Santiago de Querétaro, Querétaro, Querétaro"
          : "Pinal de Amoles, Pinal de Amoles, Querétaro",
        ent_abr: "Qro.",
        geojson: JSON.stringify({
          type: "Point",
          coordinates: parameters.get("buscar").startsWith("Santiago") ? [-100.39, 20.59] : [-99.62, 21.14]
        })
      }]
      : {
        long_km: 25,
        tiempo_min: 30,
        costo_caseta: endpoint === "cuota" ? 120 : 0,
        peaje: endpoint === "cuota" ? "t" : "f",
        advertencia: null,
        geojson: JSON.stringify({ type: "LineString", coordinates: [[-100.39, 20.59], [-99.62, 21.14]] })
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        data: responseData,
        meta: { fuente: source },
        response: { success: true, message: "OK" }
      })
    };
  };
  const artifact = await generateInegiRoadNetworkMatrix({
    network,
    token: "a".repeat(36),
    expectedRncEdition: "2026",
    vehicleType: 5,
    routePreferences: ["suggested", "toll_preferred", "toll_free"],
    retrievedAt: now,
    fetchImpl,
    pause: async () => {}
  });
  assert.equal(artifact.metadata.roadNetworkEdition, "2026");
  assert.ok(artifact.routes.some(row => row.routePreference === "toll_preferred" && row.tollMxn === 120));
  assert.ok(requests.some(row => row.endpoint === "optima"));
  assert.ok(requests.some(row => row.endpoint === "cuota"));
  assert.ok(requests.some(row => row.endpoint === "libre"));
  assert.equal(requests.some(row => row.parameters.get("key") === null), false);
  assert.equal(artifact.metadata.facilityLocationsObserved, undefined);
});

test("logistics engine consumes an RNC matrix only after edition, age, hash and route coverage validation", () => {
  const network = buildStrategicLogisticsNetwork(config);
  const artifact = matrixFor(network);
  const strategic = {
    metadata: { configSha256: "b".repeat(64) },
    scenarios: [{
      id: "baseline",
      years: [{
        year: 2027,
        supply: {
          items: [{
            code: "QRO-22014-SUR",
            demandUnits: { p50: 1200 }
          }]
        }
      }]
    }]
  };
  const result = runStrategicLogisticsSimulation(config, strategic, {
    logisticsScenarioIds: ["baseline"],
    networkOptions: {
      roadNetworkMatrix: artifact,
      routePreference: "suggested"
    }
  });
  assert.equal(result.metadata.roadNetworkMode, "inegi_rnc_public_routed_matrix");
  assert.equal(result.network.metadata.roadNetworkEdition, "2026");
  assert.equal(result.network.metadata.facilityLocationsObserved, false);
  assert.equal(result.network.primaryRoutes[0].distanceKm, 25);
  assert.ok(result.routeFlows.some(row =>
    row.routeDataSource === source &&
    row.routeStatus === "routed_by_inegi_rnc"
  ));
});

