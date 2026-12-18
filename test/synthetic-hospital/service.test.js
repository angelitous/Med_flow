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
