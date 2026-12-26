import { HOSPITAL_MODEL } from "./catalog.js";
import { createSyntheticHospitalDataset } from "./generator.js";
import { HOSPITAL_SCENARIOS, compareScenarios, runScenarioSimulation } from "./simulation.js";
import { createSyntheticHospitalRuntime } from "./runtime.js";
import { createSyntheticHospitalNetworkService } from "./network-service.js";
import { createSyntheticResidentSample, getQueretaroPopulationFrame } from "./population.js";
import { createHealthSystemService } from "../health-system/service.js";
import { getSyntheticInterventionScenarioCatalogue, runSyntheticInterventionSuite } from "./intervention-lab.js";

const clone = value => structuredClone(value);
const success = (kind, data, status = 200) => ({
  status,
  body: { kind, version: "1.1.0", environment: "SYNTHETIC_ONLY", data }
});

function domainError(message, status = 400, code = "INVALID_REQUEST") {
  return Object.assign(new Error(message), { status, code });
}

function assertAllowedKeys(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw domainError(label + " debe ser un objeto JSON.", 400, "INVALID_BODY");
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw domainError("Campo no permitido: " + key, 400, "UNKNOWN_FIELD");
    }
  }
}

function validateSeedAndReplications(body, defaults = {}) {
  const seed = body.seed === undefined ? (defaults.seed ?? 20261218) : body.seed;
  const replications = body.replications === undefined ? (defaults.replications ?? 30) : body.replications;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
    throw domainError("Semilla fuera de rango.", 400, "INVALID_SEED");
  }
  if (!Number.isInteger(replications) || replications < 1 || replications > 100) {
    throw domainError("Réplicas fuera de rango.", 400, "INVALID_REPLICATIONS");
  }
  return { seed, replications };
}

const commandFields = [
  "commandId", "expectedVersion", "type", "actorRole",
  "taskId", "status", "note", "blocker",
  "staffId", "isAvailable",
  "patientId", "bedId", "departmentId"
];

function createRuntime(dataset, options = {}) {
  return createSyntheticHospitalRuntime({
    dataset,
    scenarioId: options.scenarioId || "initial",
    seed: options.seed ?? dataset.seed,
    parameters: options.parameters || HOSPITAL_SCENARIOS[0].parameters,
    horizonMinutes: options.horizonMinutes ?? 480
  });
}

export function createSyntheticHospitalService({ seed = 20261218 } = {}) {
  const dataset = createSyntheticHospitalDataset({ seed, patientCount: 144 });
  let runtime = createRuntime(dataset);
  const network = createSyntheticHospitalNetworkService({ seed });
  const healthSystem = createHealthSystemService();
  let runSequence = 0;
  let lastSimulation = null;
  let history = [];

  function bedInventoryByLocation() {
    const locations = new Map();
    for (const bed of runtime.getBeds()) {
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
    const snapshot = runtime.getSnapshot();
    const patientStatuses = snapshot.patientStatuses;
    return {
      hospital: clone(HOSPITAL_MODEL.hospital),
      campus: clone(HOSPITAL_MODEL.campus),
      metrics: {
        totalBeds: snapshot.bedMetrics.total,
        occupiedBeds: snapshot.bedMetrics.occupied,
        availableBeds: snapshot.bedMetrics.available,
        reservedBeds: snapshot.bedMetrics.reserved,
        cleaningBeds: snapshot.bedMetrics.cleaning,
        maintenanceBeds: snapshot.bedMetrics.maintenance,
        occupancyPct: snapshot.bedMetrics.occupancyPct,
        buildingCount: HOSPITAL_MODEL.buildings.length,
        floorCount: HOSPITAL_MODEL.buildings.reduce((sum, building) => sum + building.floors.length, 0),
        departmentCount: HOSPITAL_MODEL.departments.length,
        networkSiteCount: HOSPITAL_MODEL.network.length,
        trackedSyntheticPatients: snapshot.totals.patients,
        stateResidentPopulationApprox: getQueretaroPopulationFrame().population.totalResidentsApprox,
        populationFrameVersion: getQueretaroPopulationFrame().modelVersion,
        activeSyntheticEpisodes: snapshot.totals.patients - (patientStatuses.discharged || 0),
        patientStatuses,
        operationalCounters: snapshot.counters,
        openTasks: (snapshot.taskStatuses.open || 0) + (snapshot.taskStatuses.in_progress || 0) +
          (snapshot.taskStatuses.waiting || 0) + (snapshot.taskStatuses.blocked || 0) +
          (snapshot.taskStatuses.waiting_review || 0),
        boardingPatients: patientStatuses.boarding || 0,
        onDutyStaff: snapshot.staff.available + snapshot.staff.busy,
        busyStaff: snapshot.staff.busy,
        runtimeVersion: snapshot.stateVersion,
        simulationMinute: snapshot.clockMinute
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
        institutionalCalibration: false,
        clinicalCoreWrites: false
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

  function runScenario(body) {
    assertAllowedKeys(body, ["scenarioId", "seed", "replications"], "run");
    if (typeof body.scenarioId !== "string" || !body.scenarioId) {
      throw domainError("scenarioId es obligatorio.", 400, "SCENARIO_REQUIRED");
    }
    const input = validateSeedAndReplications(body);
    const result = runScenarioSimulation({ scenarioId: body.scenarioId, ...input });
    runtime = createRuntime(dataset, {
      scenarioId: result.scenarioId,
      seed: result.seed,
      parameters: result.parameters,
      horizonMinutes: result.horizonMinutes
    });
    const replay = runtime.replay(result.events);
    result.operationalState = runtime.getSnapshot();
    result.operationalReplay = {
      processedEvents: replay.processedEvents,
      stateVersion: replay.stateVersion,
      generatedEventCount: result.events.length
    };
    const record = recordRun("scenario", result.scenarioName, result);
    return success("synthetic-hospital-run", record, 201);
  }

  function compare(body) {
    assertAllowedKeys(body, ["seed", "replications"], "compare");
    const input = validateSeedAndReplications(body, { replications: 20 });
    const result = compareScenarios(input);
    const record = recordRun("comparison", "Comparación de escenarios", result);
    return success("synthetic-hospital-comparison", record, 201);
  }

  function reset(body) {
    assertAllowedKeys(body || {}, [], "reset");
    runtime = createRuntime(dataset);
    runSequence = 0;
    lastSimulation = null;
    history = [];
    const networkReset = network.handle("POST", "/api/synthetic-hospital/network/reset", {});
    if (!networkReset || networkReset.status !== 200) {
      throw new Error("No fue posible reiniciar la red hospitalaria sintética.");
    }
    return success("synthetic-hospital-reset", {
      reset: true,
      state: runtime.getSnapshot(),
      overview: overview()
    });
  }

  function handle(method, pathname, body) {
    if (pathname.startsWith("/api/health-system/")) {
      const healthSystemResponse = healthSystem.handle(method, pathname, body);
      if (healthSystemResponse) return healthSystemResponse;
    }
    if (pathname.startsWith("/api/synthetic-hospital/network/")) {
      const networkResponse = network.handle(method, pathname, body);
      if (networkResponse) return networkResponse;
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/population") {
      return success("synthetic-hospital-population", getQueretaroPopulationFrame());
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/population/sample") {
      assertAllowedKeys(body || {}, ["size", "seed"], "populationSample");
      const size = body?.size === undefined ? 144 : body.size;
      const sampleSeed = body?.seed === undefined ? dataset.seed : body.seed;
      let sample;
      try {
        sample = createSyntheticResidentSample({ size, seed: sampleSeed });
      } catch (error) {
        throw domainError(error.message, 400, "INVALID_POPULATION_SAMPLE");
      }
      return success("synthetic-hospital-population-sample", sample, 201);
    }

    if (method === "GET" && pathname === "/api/synthetic-hospital/overview") {
      return success("synthetic-hospital-overview", overview());
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/state") {
      return success("synthetic-hospital-state", runtime.getSnapshot());
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/campus") {
      return success("synthetic-hospital-campus", {
        hospital: clone(HOSPITAL_MODEL.hospital),
        campus: clone(HOSPITAL_MODEL.campus),
        buildings: clone(HOSPITAL_MODEL.buildings),
        departments: clone(HOSPITAL_MODEL.departments),
        network: clone(HOSPITAL_MODEL.network),
        bedMetrics: runtime.getSnapshot().bedMetrics,
        bedInventory: bedInventoryByLocation(),
        samplePatients: runtime.getPatients().slice(0, 100)
      });
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/intervention-lab/scenarios") {
      return success("synthetic-intervention-lab-catalogue", getSyntheticInterventionScenarioCatalogue());
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/intervention-lab/run") {
      assertAllowedKeys(body || {}, ["seed", "casesPerScenario", "replications"], "interventionLab");
      const seed = body?.seed === undefined ? dataset.seed : body.seed;
      const casesPerScenario = body?.casesPerScenario === undefined ? 100 : body.casesPerScenario;
      const replications = body?.replications === undefined ? 5 : body.replications;
      if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
        throw domainError("Semilla fuera de rango.", 400, "INVALID_SEED");
      }
      if (!Number.isInteger(casesPerScenario) || casesPerScenario < 1 || casesPerScenario > 500) {
        throw domainError("Los casos por escenario deben estar entre 1 y 500.", 400, "INVALID_CASE_COUNT");
      }
      if (!Number.isInteger(replications) || replications < 1 || replications > 20) {
        throw domainError("Las réplicas deben estar entre 1 y 20.", 400, "INVALID_REPLICATIONS");
      }
      const result = runSyntheticInterventionSuite({ seed, casesPerScenario, replications });
      const record = recordRun("intervention-lab", "Laboratorio de intervenciones sintéticas", result);
      return success("synthetic-intervention-lab-run", record, 201);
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
        scenarioCount: item.type === "comparison" ? item.result.scenarios.length :
        item.type === "intervention-lab" ? item.result.scenarioCount : 1,
        operationalStateVersion: item.result.operationalState?.stateVersion ?? null
      })));
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/patients") {
      return success("synthetic-hospital-patients", runtime.getPatients());
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/beds") {
      return success("synthetic-hospital-beds", runtime.getBeds());
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/staff") {
      return success("synthetic-hospital-staff", runtime.getStaff());
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/tasks") {
      return success("synthetic-hospital-tasks", runtime.getTasks());
    }
    if (method === "GET" && pathname === "/api/synthetic-hospital/events") {
      return success("synthetic-hospital-events", runtime.getEvents(500));
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/run") {
      return runScenario(body);
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/compare") {
      return compare(body);
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/commands") {
      assertAllowedKeys(body, commandFields, "command");
      if (typeof body.actorRole !== "string" || !body.actorRole) {
        throw domainError("actorRole es obligatorio para trazabilidad sintética.", 400, "ACTOR_ROLE_REQUIRED");
      }
      const result = runtime.applyCommand(body);
      return success("synthetic-hospital-command", {
        ...result,
        state: runtime.getSnapshot()
      }, result.duplicate ? 200 : 201);
    }
    if (method === "POST" && pathname === "/api/synthetic-hospital/reset") {
      return reset(body);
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
    getDataset: () => clone(dataset),
    getRuntime: () => runtime
  };
}
