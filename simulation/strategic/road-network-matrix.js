import { createHash } from "node:crypto";

const INEGI_API = "https://gaia.inegi.org.mx/sakbe_v3.1";
const ROUTE_ENDPOINTS = Object.freeze({
  suggested: "optima",
  toll_preferred: "cuota",
  toll_free: "libre"
});
const ROUTE_PREFERENCES = Object.freeze(Object.keys(ROUTE_ENDPOINTS));
const EXPECTED_SOURCE_PATTERN = /INEGI.*SAKB[EÉ].*Red Nacional de Caminos/i;

function requireText(value, name) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(name + " must be a non-empty string");
  }
}

function requireFinite(value, name, min = 0) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min) {
    throw new TypeError(name + " must be a finite number >= " + min);
  }
}

function normalizeText(value) {
  return String(value ?? "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function computeMatrixDigest(artifact) {
  const metadata = { ...artifact.metadata };
  delete metadata.matrixSha256;
  return createHash("sha256")
    .update(JSON.stringify({
      metadata,
      nodes: artifact.nodes,
      routes: artifact.routes
    }))
    .digest("hex");
}

function extractPayloadData(payload) {
  if (payload?.response?.success === false || payload?.success === false) {
    throw new Error("INEGI SAKBE rejected request: " +
      (payload?.response?.message ?? payload?.message ?? "unknown service error"));
  }
  return payload?.data ?? payload;
}

function sourceFromPayload(payload) {
  const data = extractPayloadData(payload);
  const source = data?.meta?.fuente ?? payload?.meta?.fuente ??
    data?.fuente ?? payload?.fuente;
  requireText(source, "INEGI SAKBE response source");
  if (!EXPECTED_SOURCE_PATTERN.test(source)) {
    throw new Error("INEGI SAKBE response did not identify the INEGI Red Nacional de Caminos source");
  }
  return source;
}

function geoJsonPoint(point) {
  if (!point?.geojson) return null;
  const geometry = typeof point.geojson === "string" ? JSON.parse(point.geojson) : point.geojson;
  if (geometry?.type !== "Point" || !Array.isArray(geometry.coordinates) ||
      geometry.coordinates.length !== 2 ||
      geometry.coordinates.some(value => typeof value !== "number" || !Number.isFinite(value))) {
    throw new TypeError("INEGI destination returned invalid point geometry");
  }
  const [longitude, latitude] = geometry.coordinates;
  if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
    throw new RangeError("INEGI destination coordinates are outside longitude/latitude bounds");
  }
  return { type: "Point", coordinates: [longitude, latitude] };
}

function parseRouteData(payload) {
  const data = extractPayloadData(payload);
  const route = Array.isArray(data) ? data.find(item => item && item.long_km !== undefined) : data;
  if (!route || typeof route !== "object") {
    throw new TypeError("INEGI SAKBE route response did not contain route metrics");
  }
  const distanceKm = Number(route.long_km);
  const durationMinutes = Number(route.tiempo_min);
  const tollMxn = Number(route.costo_caseta ?? 0);
  requireFinite(distanceKm, "route.long_km", 0);
  requireFinite(durationMinutes, "route.tiempo_min", 0);
  requireFinite(tollMxn, "route.costo_caseta", 0);
  if (distanceKm <= 0 || durationMinutes <= 0) {
    throw new RangeError("INEGI SAKBE route must have positive distance and duration");
  }
  return {
    distanceKm,
    durationMinutes,
    tollMxn,
    tollRequired: String(route.peaje ?? "f").toLowerCase() === "t",
    warning: route.advertencia ?? null,
    geometry: route.geojson
      ? (typeof route.geojson === "string" ? JSON.parse(route.geojson) : route.geojson)
      : null
  };
}

function selectDestination(results, municipalityName) {
  const expected = normalizeText(municipalityName);
  const candidates = results.filter(result => {
    const nameParts = normalizeText(result.nombre ?? result.name).split(" ");
    const state = normalizeText(result.ent_abr ?? result.state ?? "");
    return nameParts.slice(0, expected.split(" ").length).join(" ") === expected &&
      (nameParts.includes("queretaro") || state === "qro" || state.includes("queretaro"));
  });
  if (candidates.length !== 1) {
    throw new Error(
      "INEGI destination resolution for " + municipalityName +
      " returned " + candidates.length +
      " exact municipality-seat candidates; provide an explicit destination ID mapping instead of guessing"
    );
  }
  const candidate = candidates[0];
  const id = Number(candidate.id_dest);
  if (!Number.isInteger(id) || id <= 0) {
    throw new TypeError("INEGI destination has invalid id_dest for " + municipalityName);
  }
  return {
    id,
    name: candidate.nombre,
    geometry: geoJsonPoint(candidate)
  };
}

function expectedRncEdition(source, expectedEdition) {
  const match = /Red Nacional de Caminos(?:\s+Edici[oó]n)?\s+(20\d{2})/i.exec(source);
  if (!match) {
    throw new Error("INEGI SAKBE metadata did not expose the RNC edition: " + source);
  }
  if (match[1] !== expectedEdition) {
    throw new Error(
      "INEGI SAKBE returned RNC edition " + match[1] +
      "; expected " + expectedEdition + ". Refusing to label a stale road matrix as current."
    );
  }
  return match[1];
}

async function postJson(fetchImpl, endpoint, params, {
  timeoutMs = 20000,
  retries = 2,
  minimumDelayMs = 120,
  pause = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      await pause(minimumDelayMs);
      const response = await fetchImpl(INEGI_API + "/" + endpoint, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(params),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        const error = new Error("INEGI SAKBE HTTP " + response.status + " at " + endpoint);
        if (response.status < 500 && response.status !== 429) throw error;
        lastError = error;
        continue;
      }
      return await response.json();
    } catch (error) {
      lastError = error;
      if (attempt === retries) break;
    }
  }
  throw new Error("INEGI SAKBE request failed at " + endpoint + ": " +
    (lastError?.message ?? "unknown error"));
}

export function buildRoadNetworkNodePlan(network) {
  if (!network || !network.centralNode || !Array.isArray(network.regionalHubs) ||
      !Array.isArray(network.municipalServicePoints)) {
    throw new TypeError("network must contain central, regional and municipal nodes");
  }
  const nodes = [{
    id: network.centralNode.id,
    kind: "central_geographic_reference",
    name: "Santiago de Querétaro municipal-seat reference (not a warehouse)",
    searchName: "Santiago de Querétaro, Querétaro",
    municipalityCode: "22014",
    evidenceType: "public_municipal_seat_reference_not_verified_distribution_facility"
  }];
  for (const hub of network.regionalHubs) {
    nodes.push({
      id: hub.id,
      kind: "regional_hub_geographic_proxy",
      name: hub.hostMunicipalityName + " municipal-seat proxy",
      searchName: (hub.hostMunicipalityName === "Querétaro"
        ? "Santiago de Querétaro"
        : hub.hostMunicipalityName) + ", Querétaro",
      municipalityCode: hub.hostMunicipalityCode,
      economicRegion: hub.economicRegion,
      evidenceType: "public_municipal_seat_reference_not_verified_warehouse"
    });
  }
  for (const point of network.municipalServicePoints) {
    nodes.push({
      id: point.id,
      kind: "municipal_seat_service_proxy",
      name: point.municipalityName + " municipal-seat proxy",
      searchName: (point.municipalityName === "Querétaro"
        ? "Santiago de Querétaro"
        : point.municipalityName) + ", Querétaro",
      municipalityCode: point.municipalityCode,
      economicRegion: point.economicRegion,
      evidenceType: "public_municipal_seat_reference_not_verified_health_facility"
    });
  }

  const edges = [
    ...network.primaryRoutes.map(route => ({
      routeId: route.id,
      routeType: route.routeType,
      fromNodeId: route.fromNodeId,
      toNodeId: route.toNodeId,
      fromRegion: null,
      toRegion: route.economicRegion
    })),
    ...network.lastMileRoutes.map(route => ({
      routeId: route.id,
      routeType: route.routeType,
      fromNodeId: route.fromNodeId,
      toNodeId: route.toNodeId,
      fromRegion: route.economicRegion,
      toRegion: route.economicRegion,
      municipalityCode: route.municipalityCode
    })),
    ...network.transferRoutes.map(route => ({
      routeId: route.id,
      routeType: route.routeType,
      fromNodeId: route.fromNodeId,
      toNodeId: route.toNodeId,
      fromRegion: route.fromRegion,
      toRegion: route.toRegion
    }))
  ];
  const ids = new Set(nodes.map(node => node.id));
  for (const edge of edges) {
    if (!ids.has(edge.fromNodeId) || !ids.has(edge.toNodeId)) {
      throw new TypeError("Road edge references an unknown node: " + edge.routeId);
    }
  }
  return { nodes, edges };
}

export async function generateInegiRoadNetworkMatrix({
  network,
  token,
  expectedRncEdition = "2026",
  vehicleType = 5,
  routePreferences = ROUTE_PREFERENCES,
  retrievedAt = new Date().toISOString(),
  fetchImpl = globalThis.fetch,
  timeoutMs = 20000,
  retries = 2,
  minimumDelayMs = 120,
  pause
}) {
  requireText(token, "INEGI_SAKBE_TOKEN");
  if (token.length !== 36) throw new TypeError("INEGI SAKBE token must contain 36 characters");
  requireFinite(vehicleType, "vehicleType", 0);
  if (!Number.isInteger(vehicleType) || vehicleType > 12) {
    throw new RangeError("vehicleType must be an INEGI SAKBE vehicle code from 0 through 12");
  }
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl must be a function");
  if (!Array.isArray(routePreferences) || routePreferences.length === 0 ||
      routePreferences.some(value => !ROUTE_PREFERENCES.includes(value)) ||
      new Set(routePreferences).size !== routePreferences.length) {
    throw new TypeError("routePreferences must be unique supported route types");
  }
  const generatedAt = new Date(retrievedAt);
  if (Number.isNaN(generatedAt.getTime())) throw new TypeError("retrievedAt must be an ISO date");

  const plan = buildRoadNetworkNodePlan(network);
  const uniqueSearches = [...new Set(plan.nodes.map(node => node.searchName))].sort();
  const destinationsBySearch = new Map();
  let source = null;
  for (const searchName of uniqueSearches) {
    const response = await postJson(fetchImpl, "buscadestino", {
      buscar: searchName,
      type: "json",
      proj: "GRS80",
      num: "25",
      key: token
    }, { timeoutMs, retries, minimumDelayMs, ...(pause ? { pause } : {}) });
    const currentSource = sourceFromPayload(response);
    expectedRncEditionFromPayload(currentSource, expectedRncEdition);
    if (source && source !== currentSource) {
      throw new Error("INEGI SAKBE source metadata changed during matrix generation");
    }
    source = currentSource;
    const results = extractPayloadData(response);
    if (!Array.isArray(results)) {
      throw new TypeError("INEGI destination search must return a data array");
    }
    const municipalityName = searchName.split(",")[0].trim();
    destinationsBySearch.set(searchName, selectDestination(results, municipalityName));
  }

  const resolvedNodes = plan.nodes.map(node => {
    const destination = destinationsBySearch.get(node.searchName);
    return {
      ...node,
      inegiDestinationId: destination.id,
      inegiDestinationName: destination.name,
      coordinatesLonLat: destination.geometry?.coordinates ?? null
    };
  });
  const nodeById = new Map(resolvedNodes.map(node => [node.id, node]));
  const routes = [];
  for (const edge of plan.edges) {
    const origin = nodeById.get(edge.fromNodeId);
    const destination = nodeById.get(edge.toNodeId);
    for (const routePreference of routePreferences) {
      if (origin.inegiDestinationId === destination.inegiDestinationId) {
        routes.push({
          ...edge,
          routePreference,
          distanceKm: 0,
          durationMinutes: 0,
          tollMxn: 0,
          tollRequired: false,
          warning: null,
          geometry: null,
          routeStatus: "same_public_municipal_seat_anchor",
          source
        });
        continue;
      }
      const response = await postJson(fetchImpl, ROUTE_ENDPOINTS[routePreference], {
        dest_i: String(origin.inegiDestinationId),
        dest_f: String(destination.inegiDestinationId),
        v: String(vehicleType),
        type: "json",
        proj: "GRS80",
        key: token
      }, { timeoutMs, retries, minimumDelayMs, ...(pause ? { pause } : {}) });
      const currentSource = sourceFromPayload(response);
      expectedRncEditionFromPayload(currentSource, expectedRncEdition);
      if (currentSource !== source) {
        throw new Error("INEGI SAKBE source metadata changed during route matrix generation");
      }
      const route = parseRouteData(response);
      routes.push({
        ...edge,
        routePreference,
        ...route,
        routeStatus: "routed_by_inegi_rnc",
        source
      });
    }
  }

  const artifact = {
    schemaVersion: "1.0.0",
    metadata: {
      provider: "INEGI SAKBÉ API v3.1",
      roadNetwork: "Red Nacional de Caminos",
      roadNetworkEdition: expectedRncEdition,
      source,
      retrievedAt: generatedAt.toISOString(),
      vehicleType,
      vehicleTypeLabel: vehicleType === 5 ? "Camión dos ejes" : "INEGI SAKBÉ vehicle code " + vehicleType,
      routePreferences,
      coordinateReferenceSystem: "GRS80 geographic longitude/latitude",
      routeTimeMethod: "INEGI optimal continuous driving conditions; not live traffic, congestion or weather",
      centralOriginMethod: "Santiago de Querétaro municipal-seat reference; not an observed warehouse location",
      regionalNodeMethod: "Largest-population municipality seat proxy per administrative economic region; not an observed warehouse",
      municipalNodeMethod: "Municipal-seat proxy; not a hospital, clinic or verified service delivery address",
      attribution: "Fuente: INEGI, SAKBÉ Sistema de Ruteo de México v3.1, Red Nacional de Caminos, edición " + expectedRncEdition + ".",
      dataClassification: "public_road_network_routed_estimates_with_synthetic_distribution_nodes"
    },
    nodes: resolvedNodes,
    routes,
    limitations: [
      "Routing nodes are municipal-seat public geographic references used as planning proxies; none is asserted to be a hospital, warehouse, depot or operational distribution facility.",
      "INEGI route times are estimated under optimal continuous conditions and exclude traffic, weather, fuel stops and other live operational delay.",
      "The vehicle class is a routing profile only; this matrix does not establish the dimensions, payload, axle loads, temperature control or legal suitability of any fleet.",
      "Municipal administrative regions remain scenario groupings, not validated health catchments or referral networks."
    ]
  };
  artifact.metadata.matrixSha256 = computeMatrixDigest(artifact);
  return artifact;
}

function expectedRncEditionFromPayload(source, expectedEdition) {
  const match = /Red Nacional de Caminos(?:\s+Edici[oó]n)?\s+(20\d{2})/i.exec(source);
  if (!match) throw new Error("Source metadata does not expose a Red Nacional de Caminos edition");
  if (match[1] !== expectedEdition) {
    throw new Error(
      "INEGI API served RNC " + match[1] + "; expected " + expectedEdition +
      ". Update the source edition or wait for the API data refresh; no silent fallback is allowed."
    );
  }
}

export function validateRoadNetworkMatrix(artifact, {
  expectedRncEdition = "2026",
  routePreference = "suggested",
  requiredRouteIds = [],
  maxSnapshotAgeDays = 365,
  now = new Date()
} = {}) {
  if (!artifact || artifact.schemaVersion !== "1.0.0" ||
      !artifact.metadata || !Array.isArray(artifact.nodes) || !Array.isArray(artifact.routes)) {
    throw new TypeError("road network matrix must be a schemaVersion 1.0.0 artifact");
  }
  const metadata = artifact.metadata;
  requireText(metadata.provider, "matrix.metadata.provider");
  requireText(metadata.source, "matrix.metadata.source");
  requireText(metadata.retrievedAt, "matrix.metadata.retrievedAt");
  if (!metadata.provider.includes("INEGI SAKBÉ") ||
      !EXPECTED_SOURCE_PATTERN.test(metadata.source)) {
    throw new TypeError("road matrix must have INEGI SAKBÉ provenance");
  }
  expectedRncEditionFromPayload(metadata.source, expectedRncEdition);
  if (metadata.roadNetworkEdition !== expectedRncEdition) {
    throw new Error("road matrix edition does not match the required RNC edition");
  }
  if (!ROUTE_PREFERENCES.includes(routePreference)) {
    throw new TypeError("routePreference must be suggested, toll_preferred or toll_free");
  }
  requireFinite(maxSnapshotAgeDays, "maxSnapshotAgeDays", 1);
  const retrieved = new Date(metadata.retrievedAt);
  const nowDate = new Date(now);
  if (Number.isNaN(retrieved.getTime()) || Number.isNaN(nowDate.getTime())) {
    throw new TypeError("matrix retrievedAt and now must be valid dates");
  }
  const ageDays = (nowDate.getTime() - retrieved.getTime()) / 86400000;
  if (ageDays < -1 || ageDays > maxSnapshotAgeDays) {
    throw new Error("road matrix snapshot is future-dated or stale");
  }
  if (typeof metadata.matrixSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(metadata.matrixSha256)) {
    throw new TypeError("road matrix must include a SHA-256 digest");
  }
  const computedMatrixSha256 = computeMatrixDigest(artifact);
  if (computedMatrixSha256 !== metadata.matrixSha256) {
    throw new Error("road matrix content hash does not match its provenance manifest");
  }

  const nodeIds = new Set();
  for (const [index, node] of artifact.nodes.entries()) {
    requireText(node.id, "matrix.nodes[" + index + "].id");
    requireText(node.searchName, "matrix.nodes[" + index + "].searchName");
    requireText(node.evidenceType, "matrix.nodes[" + index + "].evidenceType");
    if (node.coordinatesLonLat !== null && node.coordinatesLonLat !== undefined) {
      if (!Array.isArray(node.coordinatesLonLat) || node.coordinatesLonLat.length !== 2 ||
          node.coordinatesLonLat.some(value => typeof value !== "number" || !Number.isFinite(value)) ||
          node.coordinatesLonLat[0] < -180 || node.coordinatesLonLat[0] > 180 ||
          node.coordinatesLonLat[1] < -90 || node.coordinatesLonLat[1] > 90) {
        throw new TypeError("road matrix node has invalid longitude/latitude coordinates");
      }
    }
    if (nodeIds.has(node.id)) throw new TypeError("road matrix contains duplicate node IDs");
    nodeIds.add(node.id);
  }
  const routeKeys = new Set();
  for (const [index, route] of artifact.routes.entries()) {
    requireText(route.routeId, "matrix.routes[" + index + "].routeId");
    requireText(route.fromNodeId, "matrix.routes[" + index + "].fromNodeId");
    requireText(route.toNodeId, "matrix.routes[" + index + "].toNodeId");
    requireText(route.routePreference, "matrix.routes[" + index + "].routePreference");
    requireText(route.source, "matrix.routes[" + index + "].source");
    if (route.source !== metadata.source) {
      throw new Error("road matrix route provenance differs from its source manifest");
    }
    if (!ROUTE_PREFERENCES.includes(route.routePreference)) {
      throw new TypeError("road matrix contains an unsupported route preference");
    }
    if (!nodeIds.has(route.fromNodeId) || !nodeIds.has(route.toNodeId)) {
      throw new TypeError("road matrix route references a missing node");
    }
    requireFinite(route.distanceKm, "matrix.routes[" + index + "].distanceKm", 0);
    requireFinite(route.durationMinutes, "matrix.routes[" + index + "].durationMinutes", 0);
    requireFinite(route.tollMxn, "matrix.routes[" + index + "].tollMxn", 0);
    const key = route.routeId + "::" + route.routePreference;
    if (routeKeys.has(key)) throw new TypeError("road matrix contains duplicate route/preference rows");
    routeKeys.add(key);
  }
  const available = new Set(artifact.routes
    .filter(route => route.routePreference === routePreference)
    .map(route => route.routeId));
  for (const routeId of requiredRouteIds) {
    if (!available.has(routeId)) {
      throw new Error("road matrix is missing " + routePreference + " route " + routeId);
    }
  }
  return {
    valid: true,
    ageDays,
    roadNetworkEdition: expectedRncEdition,
    routePreference,
    routeCount: artifact.routes.filter(route => route.routePreference === routePreference).length
  };
}

export function applyRoadNetworkMatrix(network, artifact, {
  routePreference = "suggested",
  expectedRncEdition = "2026",
  now = new Date()
} = {}) {
  const routeCollections = ["primaryRoutes", "lastMileRoutes", "transferRoutes"];
  const requiredRouteIds = routeCollections.flatMap(key => network[key].map(route => route.id));
  const validation = validateRoadNetworkMatrix(artifact, {
    expectedRncEdition,
    routePreference,
    requiredRouteIds,
    now
  });
  const lookup = new Map(artifact.routes
    .filter(route => route.routePreference === routePreference)
    .map(route => [route.routeId, route]));
  const clone = structuredClone(network);
  for (const collectionName of routeCollections) {
    clone[collectionName] = clone[collectionName].map(route => {
      const source = lookup.get(route.id);
      if (!source) throw new Error("Missing road route " + route.id);
      return {
        ...route,
        distanceKm: source.distanceKm,
        estimatedTransitHours: source.durationMinutes / 60,
        tollMxn: source.tollMxn,
        routePreference,
        routeDataSource: source.source,
        routeRetrievedAt: artifact.metadata.retrievedAt,
        roadNetworkEdition: artifact.metadata.roadNetworkEdition,
        routeStatus: source.routeStatus ?? "routed_by_inegi_rnc",
        evidenceType: source.routeStatus === "same_public_municipal_seat_anchor"
          ? "public_municipal_seat_co_location_not_a_road_leg"
          : "public_inegi_rnc_route_estimate_not_observed_travel_time"
      };
    });
  }
  clone.metadata = {
    ...clone.metadata,
    networkVersion: "0.3.0",
    routeDistanceBasis: "INEGI Red Nacional de Caminos " + artifact.metadata.roadNetworkEdition +
      " / SAKBÉ v3.1; municipal-seat planning proxies; " + routePreference + " route preference.",
    routeTimeBasis: artifact.metadata.routeTimeMethod,
    roadNetworkProvider: artifact.metadata.provider,
    roadNetworkEdition: artifact.metadata.roadNetworkEdition,
    roadNetworkRetrievedAt: artifact.metadata.retrievedAt,
    roadNetworkMatrixSha256: artifact.metadata.matrixSha256,
    routePreference,
    centralAnchorEvidence: "municipal-seat geospatial reference, not a verified central distribution facility",
    facilityLocationsObserved: false
  };
  return { network: clone, validation };
}

export const INEGI_SAKBE_ROUTE_PREFERENCES = ROUTE_PREFERENCES;
