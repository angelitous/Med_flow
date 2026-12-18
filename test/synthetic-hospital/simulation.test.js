import test from "node:test";
import assert from "node:assert/strict";
import { runScenarioSimulation, compareScenarios } from "../../src/synthetic-hospital/simulation.js";

test("scenario results are reproducible with fixed seed and replication count", () => {
  const options = { scenarioId: "baseline", seed: 123456, replications: 12 };
  const first = runScenarioSimulation(options);
  const second = runScenarioSimulation(options);
  assert.deepEqual(first.metrics, second.metrics);
  assert.deepEqual(first.replicationSummary, second.replicationSummary);
  assert.equal(first.evidence.classification, "SYNTHETIC_ONLY");
  assert.equal(first.evidence.clinicalUse, false);
});

test("demand surge and staff shortage increase waiting relative to the same baseline seed", () => {
  const baseline = runScenarioSimulation({ scenarioId: "baseline", seed: 7001, replications: 30 });
  const surge = runScenarioSimulation({ scenarioId: "ed-surge", seed: 7001, replications: 30 });
  const shortage = runScenarioSimulation({ scenarioId: "staff-shortage", seed: 7001, replications: 30 });
  assert.ok(surge.metrics.averageWaitMinutesMean > baseline.metrics.averageWaitMinutesMean);
  assert.ok(shortage.metrics.averageWaitMinutesMean > baseline.metrics.averageWaitMinutesMean);
});

test("bed saturation and diagnostic delay change their corresponding operational outputs", () => {
  const baseline = runScenarioSimulation({ scenarioId: "baseline", seed: 2026, replications: 30 });
  const beds = runScenarioSimulation({ scenarioId: "bed-saturation", seed: 2026, replications: 30 });
  const diagnostics = runScenarioSimulation({ scenarioId: "diagnostics-delay", seed: 2026, replications: 30 });
  assert.ok(beds.metrics.boardingPatientsMean >= baseline.metrics.boardingPatientsMean);
  assert.ok(diagnostics.metrics.delayedDiagnosticsMean > baseline.metrics.delayedDiagnosticsMean);
});

test("simulation rejects unknown scenarios and unsafe replication counts", () => {
  assert.throws(() => runScenarioSimulation({ scenarioId: "unlisted" }), /desconocido/i);
  assert.throws(() => runScenarioSimulation({ scenarioId: "baseline", replications: 101 }), /entre 1 y 100/i);
});

test("comparison returns each declared synthetic scenario", () => {
  const result = compareScenarios({ seed: 5, replications: 2 });
  assert.equal(result.scenarios.length, 5);
  assert.equal(result.evidence.calibration, "NOT_CALIBRATED");
});
