import test from "node:test";
import assert from "node:assert/strict";
import { BedTurnoverSimulation } from "../../simulation/private-market/bed-turnover-model.js";

const dischargeTime = "2026-01-01T10:00:00.000Z";
const cleaningTime = "2026-01-01T10:03:00.000Z";
const bedTime = "2026-01-01T10:04:00.000Z";
function event(overrides = {}) {
  return {
    tenantId: "SYNTH-TENANT-01", facilityId: "SYNTH-FACILITY-01", sourceSystemId: "SYNTH-HIS-ADT",
    eventId: "SYNTH-EVT-D-000001", aggregateId: "SYNTH-CASE-000001", aggregateVersion: 1,
    type: "DISCHARGE_CONFIRMED", occurredAt: dischargeTime,
    patientRef: "SYNTH-PATIENT-000001", encounterRef: "SYNTH-ENCOUNTER-000001", bedRef: "SYNTH-BED-000001",
    ...overrides
  };
}
function bedReadback(overrides = {}) {
  return event({ eventId: "SYNTH-EVT-A-000001", aggregateVersion: 2, type: "BED_AVAILABLE_READBACK", occurredAt: bedTime, ...overrides });
}
function acknowledge(sim, overrides = {}) {
  return sim.acknowledgeCleaning({
    caseId: "SYNTH-CASE-000001",
    actor: { actorId: "SYNTH-HOUSEKEEPER-01", role: "housekeeping", purpose: "operations", authorized: true },
    evidenceRef: "SYNTH-EVIDENCE-CLEAN-000001", completedAt: cleaningTime,
    idempotencyKey: "SYNTH-CMD-CLEAN-000001", expectedVersion: 2, ...overrides
  });
}

test("case resolves only after discharge, human cleaning evidence and later authoritative read-back", () => {
  const sim = new BedTurnoverSimulation();
  assert.equal(sim.ingest(event()).caseStatus, "awaiting_cleaning");
  assert.equal(acknowledge(sim, { expectedVersion: 1 }).caseStatus, "awaiting_bed_readback");
  assert.equal(sim.getCase("SYNTH-CASE-000001").status, "awaiting_bed_readback");
  const readback = sim.ingest(bedReadback());
  assert.equal(readback.caseStatus, "resolved");
  assert.equal(sim.getCase("SYNTH-CASE-000001").status, "resolved");
});

test("duplicate partner event delivery is suppressed", () => {
  const sim = new BedTurnoverSimulation();
  sim.ingest(event());
  assert.equal(sim.ingest(event()).status, "duplicate_suppressed");
  assert.equal(sim.summary().cases, 1);
});

test("event ID reused with changed payload is quarantined", () => {
  const sim = new BedTurnoverSimulation();
  sim.ingest(event());
  const changed = sim.ingest(event({ occurredAt: "2026-01-01T10:01:00.000Z" }));
  assert.equal(changed.code, "EVENT_ID_PAYLOAD_CONFLICT");
});

test("out-of-order source revisions are deferred and replayed in aggregate order", () => {
  const sim = new BedTurnoverSimulation();
  assert.equal(sim.ingest(bedReadback()).status, "deferred_version_gap");
  assert.equal(sim.ingest(event()).status, "processed");
  assert.equal(sim.getCase("SYNTH-CASE-000001").status, "awaiting_cleaning_evidence");
  assert.equal(sim.summary().pendingEvents, 0);
  assert.equal(acknowledge(sim).caseStatus, "resolved");
});


test("different event IDs cannot claim the same aggregate revision", () => {
  const sim = new BedTurnoverSimulation();
  assert.equal(sim.ingest(bedReadback()).status, "deferred_version_gap");
  const conflict = sim.ingest(bedReadback({
    eventId: "SYNTH-EVT-A-CONFLICT",
    occurredAt: "2026-01-01T10:05:00.000Z"
  }));
  assert.equal(conflict.code, "SOURCE_REVISION_CONFLICT");
  assert.equal(sim.summary().pendingEvents, 1);
  sim.ingest(event());
  assert.equal(sim.summary().pendingEvents, 0);
  assert.equal(sim.getCase("SYNTH-CASE-000001").status, "awaiting_cleaning_evidence");
  assert.equal(acknowledge(sim).caseStatus, "resolved");
});

test("wrong source and cross-facility events are rejected", () => {
  const sim = new BedTurnoverSimulation();
  assert.equal(sim.ingest(event({ sourceSystemId: "SYNTH-UNREGISTERED" })).code, "SOURCE_AUTHORITY_DENIED");
  assert.equal(sim.ingest(event({ eventId: "SYNTH-EVT-D-OTHER", facilityId: "SYNTH-FACILITY-OTHER" })).code, "SCOPE_MISMATCH");
  assert.equal(sim.summary().cases, 0);
});

test("stale source revisions cannot regress the case", () => {
  const sim = new BedTurnoverSimulation();
  sim.ingest(event());
  sim.ingest(bedReadback());
  const stale = sim.ingest(event({ eventId: "SYNTH-EVT-D-OLD", aggregateVersion: 1 }));
  assert.equal(stale.code, "STALE_SOURCE_REVISION");
  assert.equal(sim.getCase("SYNTH-CASE-000001").status, "awaiting_cleaning_evidence");
});

test("bounded pending queue applies backpressure without false completion", () => {
  const sim = new BedTurnoverSimulation({ maxPending: 1 });
  assert.equal(sim.ingest(bedReadback()).status, "deferred_version_gap");
  const secondGap = sim.ingest(bedReadback({ eventId: "SYNTH-EVT-A-OTHER", aggregateId: "SYNTH-CASE-OTHER" }));
  assert.equal(secondGap.code, "BACKPRESSURE_PENDING_QUEUE_FULL");
  assert.equal(sim.summary().pendingEvents, 1);
});

test("housekeeping evidence requires authorized operations role and current expected version", () => {
  const sim = new BedTurnoverSimulation();
  sim.ingest(event());
  assert.equal(acknowledge(sim, { actor: { actorId: "SYNTH-FINANCE-01", role: "finance", purpose: "operations", authorized: true } }).code, "ACTOR_AUTHORIZATION_DENIED");
  assert.equal(acknowledge(sim, { expectedVersion: 99 }).code, "CASE_VERSION_CONFLICT");
});

test("cleaning evidence cannot precede the discharge event", () => {
  const sim = new BedTurnoverSimulation();
  sim.ingest(event());
  assert.equal(acknowledge(sim, { expectedVersion: 1, completedAt: "2026-01-01T09:00:00.000Z" }).code, "CLEANING_PRECEDES_DISCHARGE");
});

test("extra fields and non-synthetic references are rejected", () => {
  const sim = new BedTurnoverSimulation();
  assert.equal(sim.ingest(event({ patientName: "not-allowed" })).code, "UNSUPPORTED_EVENT_FIELDS");
  assert.equal(sim.ingest(event({ eventId: "SYNTH-EVT-D-000002", patientRef: "123456789" })).code, "INVALID_SYNTHETIC_REFERENCE");
});

test("a source bed-available read-back alone is insufficient to resolve", () => {
  const sim = new BedTurnoverSimulation();
  sim.ingest(event());
  assert.equal(sim.ingest(bedReadback()).caseStatus, "awaiting_cleaning_evidence");
  assert.equal(sim.getCase("SYNTH-CASE-000001").status, "awaiting_cleaning_evidence");
});

test("idempotency key cannot be reused with different evidence", () => {
  const sim = new BedTurnoverSimulation();
  sim.ingest(event());
  const first = acknowledge(sim, { expectedVersion: 1 });
  assert.equal(first.status, "accepted");
  const conflict = acknowledge(sim, { expectedVersion: 1, evidenceRef: "SYNTH-EVIDENCE-DIFFERENT" });
  assert.equal(conflict.code, "IDEMPOTENCY_PAYLOAD_CONFLICT");
});