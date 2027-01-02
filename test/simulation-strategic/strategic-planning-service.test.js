import test from "node:test";
import assert from "node:assert/strict";
import { createStrategicPlanningService } from "../../src/strategic-planning/service.js";

test("manifest exposes a bounded synthetic planning catalogue and provenance boundary", async () => {
  const service = await createStrategicPlanningService({ sourceCommit: "test-commit" });
  const result = service.handle("GET", "/api/strategic-planning/manifest");
  assert.equal(result.status, 200);
  assert.equal(result.body.environment, "DEMO");
  assert.equal(result.body.kind, "strategic-planning-manifest");
  assert.equal(result.body.data.dataClassification, "public_data_seeded_synthetic");
  assert.equal(result.body.data.modelVersion, "0.6.0");
  assert.ok(result.body.data.planningNodeCount > 0);
  assert.ok(result.body.data.capacityProfileCount > 0);
  assert.equal(result.body.data.scenarioCatalogue.length, 7);
  assert.equal(result.body.data.maxHorizonYears, 10);
  assert.equal(result.body.data.maxWorkloadUnits, 250);
  assert.equal(result.body.data.geographicModel.level, "MUNICIPAL_PLANNING_NODE");
  assert.equal(result.body.data.geographicModel.populationReferenceBasis, "residents_in_occupied_private_dwellings");
  assert.equal(result.body.data.geographicModel.municipalities.length, 18);
  assert.ok(result.body.data.geographicModel.capacityMethod.includes("no representan inventarios"));
  assert.ok(result.body.data.boundaries.some(item => item.includes("does not read or write patient records")));
});

test("bounded baseline run returns aggregate metrics, uncertainty and reproducibility metadata only", async () => {
  const service = await createStrategicPlanningService({ sourceCommit: "candidate-test-sha" });
  const result = service.handle("POST", "/api/strategic-planning/run", {
    seed: 20270102,
    horizonYears: 1,
    replications: 1,
    scenarioIds: ["baseline"]
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.kind, "strategic-planning-run");
  const data = result.body.data;
  assert.equal(data.metadata.seed, 20270102);
  assert.equal(data.metadata.horizonYears, 1);
  assert.equal(data.metadata.replications, 1);
  assert.equal(data.metadata.sourceCommit, "candidate-test-sha");
  assert.match(data.metadata.configSha256, /^[a-f0-9]{64}$/);
  assert.equal(data.interpretation.calibration, "NOT_CALIBRATED");
  assert.equal(data.interpretation.forecastClaim, false);
  assert.equal(data.scenarios.length, 1);
  assert.equal(data.scenarios[0].id, "baseline");
  assert.equal(data.scenarios[0].years.length, 1);
  assert.ok("supply" in data.scenarios[0].years[0]);
  assert.ok("capacity" in data.scenarios[0].years[0]);
  assert.ok("equipment" in data.scenarios[0].years[0]);
  assert.ok("workforce" in data.scenarios[0].years[0]);
  assert.ok("platform" in data.scenarios[0].years[0]);
  const serialized = JSON.stringify(data);
  assert.doesNotMatch(serialized, /patientId|encounterId|staffName|email|phone/i);
  assert.ok(data.limitations.length >= 5);
});

test("same seed, configuration and scenario produce identical annual indicators", async () => {
  const service = await createStrategicPlanningService({ sourceCommit: "same-sha" });
  const body = {
    seed: 42,
    horizonYears: 2,
    replications: 2,
    scenarioIds: ["baseline", "combined_stress"]
  };
  const first = service.handle("POST", "/api/strategic-planning/run", body).body.data;
  const second = service.handle("POST", "/api/strategic-planning/run", body).body.data;
  assert.equal(first.metadata.configSha256, second.metadata.configSha256);
  assert.deepEqual(
    first.scenarios.map(scenario => scenario.years.map(year => ({
      year: year.year,
      shortage: year.supply.shortageUnitsP95,
      capacity: year.capacity.worstUtilizationP95,
      workforce: year.workforce.gapFteP95,
      equipment: year.equipment.availabilityP05
    }))),
    second.scenarios.map(scenario => scenario.years.map(year => ({
      year: year.year,
      shortage: year.supply.shortageUnitsP95,
      capacity: year.capacity.worstUtilizationP95,
      workforce: year.workforce.gapFteP95,
      equipment: year.equipment.availabilityP05
    })))
  );
});

test("strategic planning API rejects unknown properties, scenarios and excessive workload", async () => {
  const service = await createStrategicPlanningService();
  assert.throws(
    () => service.handle("POST", "/api/strategic-planning/run", { seed: 1, configPath: "/etc/passwd" }),
    error => error.code === "UNKNOWN_FIELD"
  );
  assert.throws(
    () => service.handle("POST", "/api/strategic-planning/run", {
      horizonYears: 1, replications: 1, scenarioIds: ["unregistered"]
    }),
    error => error.code === "UNKNOWN_SCENARIO"
  );
  assert.throws(
    () => service.handle("POST", "/api/strategic-planning/run", {
      horizonYears: 10, replications: 20, scenarioIds: ["baseline", "combined_stress"]
    }),
    error => error.code === "RUN_BUDGET_EXCEEDED"
  );
  assert.throws(
    () => service.handle("POST", "/api/strategic-planning/run", {
      horizonYears: 11, replications: 1, scenarioIds: ["baseline"]
    }),
    error => error.code === "INVALID_HORIZON"
  );
  assert.throws(
    () => service.handle("POST", "/api/strategic-planning/run", {
      horizonYears: 1, replications: 1, scenarioIds: ["baseline", "baseline"]
    }),
    error => error.code === "DUPLICATE_SCENARIO"
  );
  assert.equal(service.handle("GET", "/api/strategic-planning/not-a-route").status, 404);
});
