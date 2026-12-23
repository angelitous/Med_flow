import test from "node:test";
import assert from "node:assert/strict";
import { runScenarioSimulation, compareScenarios, simulateFiniteBedQueue } from "../../src/synthetic-hospital/simulation.js";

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

test("finite-bed queue admits patients from timed requests and releases, not an algebraic subtraction", () => {
  const result = simulateFiniteBedQueue({
    availableBeds: 1,
    horizonMinutes: 100,
    requests: [
      { id: "PAT-1", minute: 0, losMinutes: 20 },
      { id: "PAT-2", minute: 5, losMinutes: 20 },
      { id: "PAT-3", minute: 8, losMinutes: 10 }
    ]
  });
  assert.equal(result.requests, 3);
  assert.equal(result.accepted, 3);
  assert.equal(result.boardingPatients, 0);
  assert.equal(result.bedReleases, 2);
  assert.equal(result.peakBoardingPatients, 2);
  assert.equal(result.meanAdmissionWaitMinutes, 15.67);
  assert.equal(result.waitingPatientIds.length, 0);
});

test("finite-bed queue leaves unresolved boarding patients when no release occurs before horizon", () => {
  const result = simulateFiniteBedQueue({
    availableBeds: 1,
    horizonMinutes: 30,
    requests: [
      { id: "PAT-1", minute: 0, losMinutes: 90 },
      { id: "PAT-2", minute: 1, losMinutes: 90 },
      { id: "PAT-3", minute: 2, losMinutes: 90 }
    ]
  });
  assert.equal(result.accepted, 1);
  assert.equal(result.boardingPatients, 2);
  assert.deepEqual(result.waitingPatientIds, ["PAT-2", "PAT-3"]);
  assert.equal(result.bedReleases, 0);
});

test("simulation reports accepted admissions and time-dependent boarding queue metrics", () => {
  const result = runScenarioSimulation({ scenarioId: "bed-saturation", seed: 2026, replications: 10 });
  assert.ok(result.metrics.admissionsAcceptedMean <= result.metrics.admissionsMean);
  assert.ok(result.metrics.peakBoardingPatientsMean >= result.metrics.boardingPatientsMean);
  assert.ok(result.metrics.admissionWaitMinutesMean >= 0);
  assert.ok(result.replicationSummary.every(row => row.admissionsAccepted <= row.arrivals));
});
