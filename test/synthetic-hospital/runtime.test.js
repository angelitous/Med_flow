import test from "node:test";
import assert from "node:assert/strict";
import { HOSPITAL_MODEL } from "../../src/synthetic-hospital/catalog.js";
import { createSyntheticHospitalDataset } from "../../src/synthetic-hospital/generator.js";
import { createSyntheticHospitalRuntime } from "../../src/synthetic-hospital/runtime.js";
import { HOSPITAL_SCENARIOS, runScenarioSimulation } from "../../src/synthetic-hospital/simulation.js";

function findAvailableBed(dataset, departmentId) {
  const floorMap = new Map();
  for (const building of HOSPITAL_MODEL.buildings) {
    for (const floor of building.floors) floorMap.set(floor.id, floor);
  }
  return dataset.beds.find(bed =>
    bed.status === "available" && floorMap.get(bed.floorId)?.departments.includes(departmentId)
  );
}

const event = (eventId, minute, patientId, type, extra = {}) => ({
  eventId, minute, patientId, type, ...extra
});

test("event replay coordinates patient, clinician, diagnostic task, bed and discharge state", () => {
  const dataset = createSyntheticHospitalDataset({ seed: 91 });
  const runtime = createSyntheticHospitalRuntime({
    dataset,
    scenarioId: "runtime-pipeline",
    seed: 91,
    parameters: { ...HOSPITAL_SCENARIOS[0].parameters, availableBeds: 20 }
  });
  const bed = findAvailableBed(dataset, "IM");
  assert.ok(bed, "the selected seed should provide an available IM bed");

  const replay = runtime.replay([
    event("p-1:arrival", 0, "SIM-PIPE-001", "arrival"),
    event("p-1:assessment-start", 2, "SIM-PIPE-001", "assessment_started"),
    event("p-1:assessment-end", 28, "SIM-PIPE-001", "assessment_completed"),
    event("p-1:diagnostic-request", 28, "SIM-PIPE-001", "diagnostic_requested"),
    event("p-1:diagnostic-end", 55, "SIM-PIPE-001", "diagnostic_completed"),
    event("p-1:admission", 56, "SIM-PIPE-001", "admission_requested", {
      targetDepartmentId: "IM",
      plannedLosMinutes: 70
    })
  ]);

  const patient = runtime.getPatients().find(item => item.id === "SIM-PIPE-001");
  const assignedBed = runtime.getBeds().find(item => item.patientId === "SIM-PIPE-001");
  const snapshot = runtime.getSnapshot();

  assert.equal(replay.processedEvents, 8);
  assert.equal(patient.status, "discharged");
  assert.equal(patient.bedId, null);
  assert.equal(assignedBed, undefined);
  assert.equal(runtime.getBeds().find(item => item.id === bed.id).status, "available");
  assert.equal(snapshot.counters.arrivals, 1);
  assert.equal(snapshot.counters.consultationsCompleted, 1);
  assert.equal(snapshot.counters.diagnosticOrders, 1);
  assert.equal(snapshot.counters.diagnosticsCompleted, 1);
  assert.equal(snapshot.counters.admissionsAccepted, 1);
  assert.equal(snapshot.counters.discharges, 1);
  assert.equal(snapshot.counters.bedsCleaned, 1);
  assert.ok(runtime.getEvents(100).some(item => item.type === "bed.available"));
});

test("event replay is idempotent and rejects inconsistent event ordering", () => {
  const dataset = createSyntheticHospitalDataset({ seed: 17 });
  const runtime = createSyntheticHospitalRuntime({ dataset });
  const arrival = event("idempotent-arrival-001", 1, "SIM-IDEMP-001", "arrival");
  runtime.replay([arrival]);
  const before = runtime.getSnapshot();
  const duplicate = runtime.replay([arrival]);
  const after = runtime.getSnapshot();

  assert.equal(duplicate.processedEvents, 0);
  assert.equal(after.counters.arrivals, before.counters.arrivals);
  assert.equal(after.stateVersion, before.stateVersion);
  assert.throws(() => runtime.replay([
    event("missing-patient-assessment", 2, "SIM-UNKNOWN", "assessment_started")
  ]), /sin llegada previa|sin paciente|no tiene paciente/i);
});

test("optimistic versioning, command idempotency and bed assignment protect shared synthetic state", () => {
  const dataset = createSyntheticHospitalDataset({ seed: 91 });
  const runtime = createSyntheticHospitalRuntime({
    dataset,
    parameters: { ...HOSPITAL_SCENARIOS[0].parameters, availableBeds: 0 }
  });
  const bed = findAvailableBed(dataset, "IM");
  assert.ok(bed);

  runtime.replay([
    event("p-2:arrival", 0, "SIM-PIPE-002", "arrival"),
    event("p-2:assessment-start", 1, "SIM-PIPE-002", "assessment_started"),
    event("p-2:assessment-end", 25, "SIM-PIPE-002", "assessment_completed"),
    event("p-2:admission", 26, "SIM-PIPE-002", "admission_requested", {
      targetDepartmentId: "IM"
    })
  ]);

  const before = runtime.getSnapshot();
  assert.equal(runtime.getPatients().find(item => item.id === "SIM-PIPE-002").status, "boarding");
  const command = {
    commandId: "COMMAND-BED-0001",
    expectedVersion: before.stateVersion,
    type: "bed.assign",
    actorRole: "bed_management",
    patientId: "SIM-PIPE-002",
    bedId: bed.id,
    departmentId: "IM"
  };
  const applied = runtime.applyCommand(command);
  const duplicate = runtime.applyCommand(command);

  assert.equal(applied.stateVersion, runtime.getSnapshot().stateVersion);
  assert.equal(duplicate.duplicate, true);
  assert.equal(runtime.getPatients().find(item => item.id === "SIM-PIPE-002").status, "admitted");
  assert.equal(runtime.getBeds().find(item => item.id === bed.id).patientId, "SIM-PIPE-002");
  assert.equal(runtime.getSnapshot().counters.boardingPatients, 0);
  assert.throws(() => runtime.applyCommand({
    ...command,
    commandId: "COMMAND-BED-0002",
    expectedVersion: before.stateVersion
  }), /El estado cambió/i);
});

test("task state machine rejects terminal and illegal transitions", () => {
  const dataset = createSyntheticHospitalDataset({ seed: 44 });
  const runtime = createSyntheticHospitalRuntime({ dataset });
  const initialTask = runtime.getTasks().find(item => item.status === "open");
  assert.ok(initialTask);
  const version = runtime.getSnapshot().stateVersion;
  const result = runtime.applyCommand({
    commandId: "COMMAND-TASK-0001",
    expectedVersion: version,
    type: "task.update",
    actorRole: "medical",
    taskId: initialTask.id,
    status: "in_progress",
    note: "Inicio de revisión sintética."
  });
  assert.equal(result.result.status, "in_progress");
  assert.throws(() => runtime.applyCommand({
    commandId: "COMMAND-TASK-0002",
    expectedVersion: runtime.getSnapshot().stateVersion,
    type: "task.update",
    actorRole: "medical",
    taskId: initialTask.id,
    status: "unknown_state"
  }), /Transición de tarea no permitida/i);
});

test("scenario replay creates a deterministic operational projection", () => {
  const seed = 7001;
  const dataset = createSyntheticHospitalDataset({ seed });
  const scenario = HOSPITAL_SCENARIOS.find(item => item.id === "ed-surge");
  const simulation = runScenarioSimulation({ scenarioId: "ed-surge", seed, replications: 1 });
  const first = createSyntheticHospitalRuntime({ dataset, scenarioId: "ed-surge", seed, parameters: scenario.parameters });
  const second = createSyntheticHospitalRuntime({ dataset, scenarioId: "ed-surge", seed, parameters: scenario.parameters });
  first.replay(simulation.events);
  second.replay(simulation.events);

  assert.ok(simulation.events.length > simulation.metrics.arrivalsMean);
  assert.deepEqual(first.getSnapshot().counters, second.getSnapshot().counters);
  assert.deepEqual(first.getSnapshot().patientStatuses, second.getSnapshot().patientStatuses);
  assert.equal(first.getSnapshot().evidence.classification, "SYNTHETIC_ONLY");
});
