import { HOSPITAL_MODEL } from "./catalog.js";
import { createSyntheticHospitalDataset } from "./generator.js";
import { HOSPITAL_SCENARIOS, compareScenarios, runScenarioSimulation } from "./simulation.js";

const clone = value => structuredClone(value);
const success = (kind, data) => ({
  status: 200,
  body: { kind, version: "1.0.0", environment: "SYNTHETIC_ONLY", data }
});

function assertAllowedKeys(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw Object.assign(new Error(label + " debe ser un objeto JSON"), { status: 400, code: "INVALID_BODY" });
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw Object.assign(new Error("Campo no permitido: " + key), { status: 400, code: "UNKNOWN_FIELD" });
    }
  }
}

function validateSeedAndReplications(body, defaults = {}) {
  const seed = body.seed === undefined ? (defaults.seed ?? 20261218) : body.seed;
  const replications = body.replications === undefined ? (defaults.replications ?? 30) : body.replications;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
    throw Object.assign(new Error("Semilla fuera de rango"), { status: 400, code: "INVALID_SEED" });
  }
  if (!Number.isInteger(replications) || replications < 1 || replications > 100) {
    throw Object.assign(new Error("Réplicas fuera de rango"), { status: 400, code: "INVALID_REPLICATIONS" });
  }
  return { seed, replications };
}

export function createSyntheticHospitalService({ seed = 20261218 } = {}) {
  const dataset = createSyntheticHospitalDataset({ seed });
  let runSequence = 0;
  let lastSimulation = null;
  let history = [];

  function bedMetrics() {
    const counts = dataset.bedCounts;
    const total = dataset.beds.length;
    const occupied = counts.occupied || 0;
    return {
      totalBeds: total,
      occupiedBeds: occupied,
      availableBeds: counts.available || 0,
      reservedBeds: counts.reserved || 0,
      cleaningBeds: counts.cleaning || 0,
      maintenanceBeds: counts.maintenance || 0,
      occupancyPct: total ? Math.round((occupied / total) * 1000) / 10 : 0
    };
  }

  function bedInventoryByLocation() {
    const locations = new Map();
    for (const bed of dataset.beds) {
      if (!locations.has(bed.floorId)) {
        locations.set(bed.floorId, {
          floorId: bed.floorId,
          buildingId: bed.buildingId,
          total: 0,
          occupied: 0,
          available: 0,
          reserved: 0,
          cleaning: 0,
          maintenance: 0
        });
      }
      const location = locations.get(bed.floorId);
      location.total += 1;
      location[bed.status] = (location[bed.status] || 0) + 1;
    }
    return [...locations.values()];
  }

  function overview() {
    const statuses = dataset.patients.reduce((counts, patient) => {
      counts[patient.status] = (counts[patient.status] || 0) + 1;
      return counts;
    }, {});
    return {
      hospital: clone(HOSPITAL_MODEL.hospital),
      campus: clone(HOSPITAL_MODEL.campus),
      metrics: {
        ...bedMetrics(),
        buildingCount: HOSPITAL_MODEL.buildings.length,
        floorCount: HOSPITAL_MODEL.buildings.reduce((sum, building) => sum + building.floors.length, 0),
        departmentCount: HOSPITAL_MODEL.departments.length,
        networkSiteCount: HOSPITAL_MODEL.network.length,
        trackedSyntheticPatients: dataset.patients.length,
        activeSyntheticEpisodes: dataset.patients.filter(patient => patient.status !== "discharged").length,
        patientStatuses: statuses
      },
      latestRun: lastSimulation ? {
        runId: lastSimulation.runId,
        type: lastSimulation.type,
        createdAt: lastSimulation.createdAt,
        label: lastSimulation.label
      } : null,
      historyCount: history.length,
      boundaries: {
        data: "Synthetic records only",
        persistence: "In-memory demonstration state",
        clinicalDecisionSupport: false,
        externalIntegrations: false,
        institutionalCalibration: false
      }
    };
  }

  function recordRun(type, label, result) {
    runSequence += 1;
    const record = {
      runId: "SH-SIM-" + String(runSequence).padStart(4, "0"),
      type,
      label,
      createdAt: new Date().toISOString(),
      result
    };
    lastSimulation = record;
    history = [record, ...history].slice(0, 20);
    return record;
  }

  function handle(method, pathname, body) {
    if (method === "GET" && pathname === "/api/synthetic-hospital/overview") {
      return success("synthetic-hospital-overview", overview());
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/campus") {
      return success("synthetic-hospital-campus", {
        hospital: clone(HOSPITAL_MODEL.hospital),
        campus: clone(HOSPITAL_MODEL.campus),
        buildings: clone(HOSPITAL_MODEL.buildings),
        departments: clone(HOSPITAL_MODEL.departments),
        network: clone(HOSPITAL_MODEL.network),
        bedMetrics: bedMetrics(),
        bedInventory: bedInventoryByLocation(),
        samplePatients: clone(dataset.patients)
      });
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/scenarios") {
      return success("synthetic-hospital-scenarios", clone(HOSPITAL_SCENARIOS));
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/runs") {
      return success("synthetic-hospital-runs", history.map(item => ({
        runId: item.runId,
        type: item.type,
        label: item.label,
        createdAt: item.createdAt,
        scenarioCount: item.type === "comparison" ? item.result.scenarios.length : 1
      })));
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/run") {
      assertAllowedKeys(body, ["scenarioId", "seed", "replications"], "run");
      if (typeof body.scenarioId !== "string" || !body.scenarioId) {
        throw Object.assign(new Error("scenarioId es obligatorio"), { status: 400, code: "SCENARIO_REQUIRED" });
      }
      const input = validateSeedAndReplications(body);
      const result = runScenarioSimulation({ scenarioId: body.scenarioId, ...input });
      const record = recordRun("scenario", result.scenarioName, result);
      return { status: 201, body: { kind: "synthetic-hospital-run", version: "1.0.0", environment: "SYNTHETIC_ONLY", data: record } };
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/compare") {
      assertAllowedKeys(body, ["seed", "replications"], "compare");
      const input = validateSeedAndReplications(body, { replications: 20 });
      const result = compareScenarios(input);
      const record = recordRun("comparison", "Comparación de escenarios", result);
      return { status: 201, body: { kind: "synthetic-hospital-comparison", version: "1.0.0", environment: "SYNTHETIC_ONLY", data: record } };
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/reset") {
      assertAllowedKeys(body || {}, [], "reset");
      lastSimulation = null;
      history = [];
      runSequence = 0;
      return success("synthetic-hospital-reset", { reset: true, overview: overview() });
    }
    if (!pathname.startsWith("/api/synthetic-hospital/")) return null;
    return {
      status: 404,
      body: { error: { code: "NOT_FOUND", message: "Ruta del hospital sintético no encontrada." } }
    };
  }

  return {
    handle,
    getOverview: overview,
    getDataset: () => clone(dataset)
  };
}
