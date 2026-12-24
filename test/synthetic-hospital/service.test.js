import test from "node:test";
import assert from "node:assert/strict";
import { createSyntheticHospitalService } from "../../src/synthetic-hospital/service.js";

test("service exposes campus, overview and scenario catalog as synthetic resources", () => {
  const service = createSyntheticHospitalService({ seed: 10 });
  const overview = service.handle("GET", "/api/synthetic-hospital/overview");
  const campus = service.handle("GET", "/api/synthetic-hospital/campus");
  const scenarios = service.handle("GET", "/api/synthetic-hospital/scenarios");
  assert.equal(overview.status, 200);
  assert.equal(overview.body.environment, "SYNTHETIC_ONLY");
  assert.equal(overview.body.data.metrics.totalBeds, 1240);
  assert.equal(campus.body.data.buildings.length, 7);
  assert.equal(campus.body.data.bedInventory.reduce((sum, item) => sum + item.total, 0), 1240);
  assert.equal(scenarios.body.data.length, 5);
});

test("primary demo exposes a read-only three-hospital network summary without conflating the command-center registry", () => {
  const service = createSyntheticHospitalService({ seed: 20261223 });
  const response = service.handle("GET", "/api/synthetic-hospital/network/overview");
  assert.equal(response.status, 200);
  assert.equal(response.body.environment, "SYNTHETIC_ONLY");
  assert.equal(response.body.data.network.hospitalCount, 3);
  assert.equal(response.body.data.hospitals.length, 3);
  assert.equal(response.body.data.capacity.censableBeds, 501);
  assert.equal(new Set(response.body.data.hospitals.map(item => item.id)).size, 3);
  assert.ok(response.body.data.boundaries.some(item => item.includes("No clinical Core write-back")));
  assert.ok(response.body.data.hospitals.every(item => item.classification === "SYNTHETIC_ONLY"));

  const commandCenterPatients = service.handle("GET", "/api/patients").body.data;
  const networkPatients = service.handle("GET", "/api/synthetic-hospital/network/hospitals/" +
    response.body.data.hospitals[0].id + "/patients").body.data;
  assert.ok(commandCenterPatients.length > 0);
  assert.ok(networkPatients.length > 0);
  assert.equal(commandCenterPatients.some(patient =>
    networkPatients.some(networkPatient => patient.id === networkPatient.id)
  ), false);
});

test("simulation runs are retained as volatile demonstration history", () => {
  const service = createSyntheticHospitalService();
  const result = service.handle("POST", "/api/synthetic-hospital/run", {
    scenarioId: "baseline", seed: 99, replications: 2
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.data.runId, "SH-SIM-0001");
  assert.equal(service.handle("GET", "/api/synthetic-hospital/runs").body.data.length, 1);
  const state = service.handle("GET", "/api/synthetic-hospital/state");
  assert.ok(state.body.data.counters.arrivals > 0);
  assert.ok(state.body.data.stateVersion > 0);
  assert.equal(service.handle("GET", "/api/synthetic-hospital/events").body.data.length > 0, true);
  assert.ok(service.handle("GET", "/api/synthetic-hospital/tasks").body.data.length > 0);
  assert.equal(service.handle("GET", "/api/synthetic-hospital/staff").body.data.length > 0, true);
  service.handle("POST", "/api/synthetic-hospital/reset", {});
  assert.equal(service.handle("GET", "/api/synthetic-hospital/runs").body.data.length, 0);
  assert.equal(service.handle("GET", "/api/synthetic-hospital/state").body.data.counters.arrivals, 0);
});

test("service rejects arbitrary request properties and unknown paths", () => {
  const service = createSyntheticHospitalService();
  assert.throws(() => service.handle("POST", "/api/synthetic-hospital/run", {
    scenarioId: "baseline", executeClinicalDecision: true
  }), /Campo no permitido/i);
  assert.equal(service.handle("GET", "/api/synthetic-hospital/unknown").status, 404);
});

test("service exposes the state population frame and tripled 144-record demo census", () => {
  const service = createSyntheticHospitalService({ seed: 144 });
  const overview = service.handle("GET", "/api/synthetic-hospital/overview").body.data;
  assert.equal(overview.metrics.trackedSyntheticPatients, 144);
  assert.equal(overview.metrics.stateResidentPopulationApprox, 2606847);
  assert.equal(overview.metrics.populationFrameVersion, "1.0.0");

  const population = service.handle("GET", "/api/synthetic-hospital/population").body.data;
  assert.equal(population.population.privateDwellingsResidents, 2599947);
  const sample = service.handle("POST", "/api/synthetic-hospital/population/sample", {
    size: 144,
    seed: 144
  });
  assert.equal(sample.status, 201);
  assert.equal(sample.body.data.records.length, 144);
});

test("coordinated demo reset also clears network simulation and transfer history", () => {
  const service = createSyntheticHospitalService({ seed: 23 });
  const run = service.handle("POST", "/api/synthetic-hospital/network/run", {
    scenarioId: "baseline",
    seed: 23,
    replications: 1,
    horizonHours: 2
  });
  assert.equal(run.status, 201);
  assert.equal(service.handle("GET", "/api/synthetic-hospital/network/runs").body.data.length, 1);
  const hospitals = service.handle("GET", "/api/synthetic-hospital/network/hospitals").body.data;
  const origin = hospitals.find(item => item.id === "qro-seseq-hospital-general");
  const destination = hospitals.find(item => item.id === "qro-imss-hgr-1");
  const patient = service.handle("GET", "/api/synthetic-hospital/network/hospitals/" + origin.id + "/patients")
    .body.data.find(item => item.careSetting === "inpatient" && item.status === "admitted" && item.bedId);
  const transfer = service.handle("POST", "/api/synthetic-hospital/network/transfers", {
    commandId: "coordinated-reset-transfer",
    patientId: patient.id,
    originHospitalId: origin.id,
    destinationHospitalId: destination.id,
    minute: 42
  });
  assert.equal(transfer.status, 201);
  assert.equal(service.handle("GET", "/api/synthetic-hospital/network/transfers").body.data.length, 1);
  service.handle("POST", "/api/synthetic-hospital/reset", {});
  assert.equal(service.handle("GET", "/api/synthetic-hospital/network/runs").body.data.length, 0);
  assert.equal(service.handle("GET", "/api/synthetic-hospital/network/transfers").body.data.length, 0);
});

test("primary demo service mounts the statewide health-system registry", () => {
  const service = createSyntheticHospitalService({ seed: 22 });
  const overview = service.handle("GET", "/api/health-system/overview");
  const facilities = service.handle("GET", "/api/health-system/facilities");
  assert.equal(overview.status, 200);
  assert.equal(overview.body.classification, "PUBLIC_SOURCE_REGISTRY");
  assert.equal(overview.body.data.municipalityCount, 18);
  assert.ok(facilities.body.data.some(item => item.clues === "QTSSA001752"));
});

test("service exposes the synthetic intervention laboratory catalogue and report", () => {
  const service = createSyntheticHospitalService({ seed: 20261223 });
  const catalogue = service.handle("GET", "/api/synthetic-hospital/intervention-lab/scenarios");
  assert.equal(catalogue.status, 200);
  assert.equal(catalogue.body.environment, "SYNTHETIC_ONLY");
  assert.equal(catalogue.body.data.modelTrainingEligible, false);
  assert.equal(catalogue.body.data.clinicalUseEligible, false);

  const run = service.handle("POST", "/api/synthetic-hospital/intervention-lab/run", {
    seed: 20261223,
    casesPerScenario: 2,
    replications: 1
  });
  assert.equal(run.status, 201);
  assert.equal(run.body.data.result.qualityGate.passed, true);
  assert.ok(run.body.data.result.generatedCases > 0);
  assert.equal(run.body.data.result.governance.modelTrainingEligible, false);
  assert.equal(run.body.data.result.governance.clinicalUseEligible, false);
  const runs = service.handle("GET", "/api/synthetic-hospital/runs");
  assert.equal(runs.body.data[0].scenarioCount, run.body.data.result.scenarioCount);
});

test("service bounds intervention lab requests and rejects unknown properties", () => {
  const service = createSyntheticHospitalService();
  assert.throws(() => service.handle("POST", "/api/synthetic-hospital/intervention-lab/run", {
    casesPerScenario: 501
  }), /entre 1 y 500/i);
  assert.throws(() => service.handle("POST", "/api/synthetic-hospital/intervention-lab/run", {
    useRealPatients: true
  }), /Campo no permitido/i);
});
