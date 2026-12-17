import test from "node:test";
import assert from "node:assert/strict";
import { SyntheticIdentityProvider } from "../../simulation/core/identity.js";
import { InMemoryTransactionalModel } from "../../simulation/core/transaction-model.js";
import { EvidenceSimulation, normalizeEvidenceState } from "../../simulation/core/evidence-model.js";
import { ADMISSION_STAGES, advanceAdmissionWorkflow, evaluateAdmissionStage, PATHWAY_CROSSWALK } from "../../simulation/core/workflow-model.js";
import { runReplications, simulateQueue } from "../../simulation/core/capacity.js";
import { checkOutboxModel } from "../../simulation/core/formal/bounded-model-check.js";
import { evaluateOperationalMode } from "../../simulation/core/infrastructure.js";
import { runCoreScenarios } from "../../simulation/core/scenarios.js";

function authorizationFixture() {
  const idp = new SyntheticIdentityProvider({ identities: [
    { id: "clinician-1", status: "active", tenantIds: ["t1", "t2"], facilitiesByTenant: { t1: ["f1"], t2: ["f2"] }, permissions: ["patient:read", "patient:write"], purposes: ["treatment"] },
    { id: "event-worker-1", status: "active", actorType: "service", tenantIds: ["t1"], facilitiesByTenant: { t1: ["f1"] }, permissions: ["event:consume"], purposes: ["operations"] }
  ] });
  const session = idp.issueSession("clinician-1", { now: 10, ttlMs: 60_000 });
  const principal = idp.authenticate(session.token, { now: 11 }).principal;
  const serviceSession = idp.issueSession("event-worker-1", { now: 10, ttlMs: 60_000 });
  const servicePrincipal = idp.authenticate(serviceSession.token, { now: 11 }).principal;
  const authorizeCommand = context => idp.authorize(context.principal, {
    tenantId: context.tenantId,
    facilityId: context.facilityId,
    permission: context.permission,
    purpose: context.purpose,
    now: context.now
  });
  return { idp, principal, servicePrincipal, authorizeCommand, authorizeEvent: authorizeCommand };
}

const createStore = (options = {}) => {
  const auth = authorizationFixture();
  return { ...auth, store: new InMemoryTransactionalModel({ ...options, authorizeCommand: auth.authorizeCommand, authorizeEvent: auth.authorizeEvent }) };
};

const command = (principal, overrides = {}) => ({
  commandId: "cmd-1", commandType: "encounter.create", idempotencyKey: "idem-0001", tenantId: "t1", facilityId: "f1", authorizationNow: 12,
  aggregateType: "encounter", aggregateId: "e1", expectedVersion: 0,
  eventType: "com.medflow.encounter.created.v1", payload: { status: "registered" }, actor: "clinician-1", principal,
  ...overrides
});

test("synthetic IdP rejects forged, expired, revoked, suspended and cross-tenant context", () => {
  const auth = authorizationFixture();
  assert.equal(auth.idp.authorize(auth.principal, { tenantId: "t1", facilityId: "f1", permission: "patient:read", purpose: "treatment", now: 12 }).allowed, true);
  assert.equal(auth.idp.authenticate("forged", { now: 11 }).authenticated, false);
  assert.equal(auth.idp.authenticate(auth.principal.sessionId, { now: 9 }).reason, "invalid_or_future_clock");
  assert.equal(auth.idp.authorize(structuredClone(auth.principal), { tenantId: "t1", facilityId: "f1", permission: "patient:read", purpose: "treatment", now: 12 }).allowed, false);
  assert.equal(auth.idp.authorize(auth.principal, { tenantId: "t2", facilityId: "f1", permission: "patient:read", purpose: "treatment", now: 12 }).allowed, false);
  auth.idp.revoke(auth.principal.sessionId, { now: 13 });
  assert.equal(auth.idp.authorize(auth.principal, { tenantId: "t1", facilityId: "f1", permission: "patient:read", purpose: "treatment", now: 14 }).allowed, false);
  const second = auth.idp.issueSession("clinician-1", { now: 20, ttlMs: 5 });
  assert.equal(auth.idp.authenticate(second.token, { now: 25 }).authenticated, false);
  const third = auth.idp.issueSession("clinician-1", { now: 30, ttlMs: 100 });
  const principal = auth.idp.authenticate(third.token, { now: 31 }).principal;
  auth.idp.suspendIdentity("clinician-1");
  assert.equal(auth.idp.authorize(principal, { tenantId: "t1", facilityId: "f1", permission: "patient:read", purpose: "treatment", now: 32 }).allowed, false);
});

test("command transaction atomically commits record and outbox or neither", () => {
  const { principal, store } = createStore();
  const rollback = store.executeCommand(command(principal, { failureAt: "before_commit" }));
  assert.equal(rollback.status, "rolled_back");
  assert.equal(store.records.size, 0);
  assert.equal(store.outbox.size, 0);
  const commit = store.executeCommand(command(principal));
  assert.equal(commit.status, "committed");
  assert.equal(store.records.size, 1);
  assert.equal(store.outbox.size, 1);
  assert.throws(() => store.executeCommand(command(principal, { commandId: "cmd-1", idempotencyKey: "new-key-0001", expectedVersion: 1 })), error => error.code === "duplicate_command_id");
});

test("lost acknowledgement can be retried without duplicate aggregate or event", () => {
  const { principal, store } = createStore();
  const lost = store.executeCommand(command(principal, { failureAt: "after_commit_before_ack" }));
  const retried = store.executeCommand(command(principal));
  assert.equal(lost.status, "committed_ack_lost");
  assert.equal(retried.replayed, true);
  assert.equal(store.records.size, 1);
  assert.equal(store.outbox.size, 1);
});

test("idempotency key payload mismatch and stale version are rejected", () => {
  const { principal, store } = createStore();
  store.executeCommand(command(principal));
  assert.throws(() => store.executeCommand(command(principal, { payload: { status: "different" } })), error => error.code === "idempotency_payload_conflict");
  assert.throws(() => store.executeCommand(command(principal, { commandId: "cmd-2", idempotencyKey: "idem-0002" })), error => error.code === "stale_version");
});

test("idempotency keys are scoped by tenant, trusted actor and command type", () => {
  const { principal, store } = createStore();
  store.executeCommand(command(principal));
  const secondTenant = store.executeCommand(command(principal, {
    commandId: "cmd-tenant-b", tenantId: "t2", facilityId: "f2", aggregateId: "e2", expectedVersion: 0
  }));
  const otherCommandType = store.executeCommand(command(principal, {
    commandId: "cmd-other-type", commandType: "encounter.amend", aggregateId: "e3", expectedVersion: 0
  }));
  assert.equal(secondTenant.status, "committed");
  assert.equal(otherCommandType.status, "committed");
  assert.equal(store.records.size, 3);
});

test("authorization is server-injected and rechecked at the mutation boundary", () => {
  const auth = createStore();
  assert.throws(() => auth.store.executeCommand(command(structuredClone(auth.principal))), error => error.code === "authorization_denied");
  assert.throws(() => auth.store.executeCommand(command(auth.principal, { authorizationNow: "2026-12-16T00:00:00Z" })), /authorizationNow must be a finite numeric clock value/);
  assert.equal(auth.store.records.size, 0);
  assert.equal(auth.store.outbox.size, 0);
  auth.idp.revoke(auth.principal.sessionId, { now: 12 });
  assert.throws(() => auth.store.executeCommand(command(auth.principal)), error => error.code === "authorization_denied");
  assert.equal(auth.store.records.size, 0);
});

test("outbox relay is at-least-once and inbox makes the effect idempotent", () => {
  const { principal, servicePrincipal, store } = createStore();
  const result = store.executeCommand(command(principal));
  store.dispatch(result.eventId, { crashAfterPublish: true });
  store.dispatch(result.eventId);
  const first = store.takeNextDelivery();
  const duplicate = store.takeNextDelivery();
  assert.throws(() => store.consume({ ...first, specversion: "0.2" }, { principal: servicePrincipal, now: 12 }), error => error.code === "invalid_event_envelope");
  assert.throws(() => store.consume(first, { principal, now: 12 }), error => error.code === "event_authorization_denied");
  assert.equal(store.consume(first, { principal: servicePrincipal, now: 12 }).status, "processed");
  assert.equal(store.consume(duplicate, { principal: servicePrincipal, now: 12 }).status, "duplicate_suppressed");
  assert.equal(store.businessEffects.get(`${store.source}\u0000${result.eventId}`), 1);
});

test("consumer refuses version gaps and dead-letters after bounded retries", () => {
  const { principal, servicePrincipal, store } = createStore({ maxRetries: 1 });
  const first = store.executeCommand(command(principal, { commandId: "cmd-1", idempotencyKey: "key-0001" }));
  store.executeCommand(command(principal, { commandId: "cmd-2", idempotencyKey: "key-0002", expectedVersion: 1 }));
  const event2 = store.outbox.get("cmd-2:event:2").event;
  assert.equal(store.consume(event2, { principal: servicePrincipal, now: 12 }).status, "deferred_version_gap");
  const event1 = store.outbox.get(first.eventId).event;
  assert.equal(store.consume(event1, { fail: true, principal: servicePrincipal, now: 12 }).status, "retryable_failure");
  assert.equal(store.consume(event1, { fail: true, principal: servicePrincipal, now: 12 }).status, "dead_lettered");
  assert.equal(store.deadLetters.length, 1);
});

test("evidence hash, trusted attestation verifier and amendments preserve lineage", () => {
  const model = new EvidenceSimulation({ verifyAttestation: ({ reviewerId, attestationId }) => reviewerId === "reviewer-1" && ["attestation-1", "amendment-attestation-1"].includes(attestationId) });
  model.capture({ id: "asset", bytes: "synthetic", sourceSystem: "sim", sourceRecordId: "s1", capturedAt: "2026-01-01T00:00:00Z", capturedBy: "u1" });
  model.extract({ assetId: "asset", candidateId: "c1", extractionVersion: "extract/1", candidateValue: { value: 1 } });
  assert.throws(() => model.approve({ candidateId: "c1", reviewerId: "attacker", attestationId: "attestation-1", approvedAt: "2026-01-01T00:01:00Z" }), /authorized_human_attestation_required/);
  model.approve({ candidateId: "c1", reviewerId: "reviewer-1", attestationId: "attestation-1", approvedAt: "2026-01-01T00:01:00Z" });
  assert.throws(() => model.approve({ candidateId: "c1", reviewerId: "reviewer-1", attestationId: "attestation-1", approvedAt: "2026-01-01T00:01:00Z" }), /candidate_already_reviewed/);
  model.amend({ candidateId: "c1", newCandidateId: "c2", amendmentReason: "correction", amendedBy: "reviewer-1", amendedAt: "2026-01-01T00:02:00Z", amendmentAttestationId: "amendment-attestation-1", correctedValue: { value: 2 } });
  assert.equal(model.candidates.get("c1").status, "approved_record");
  assert.equal(model.candidates.get("c2").supersedes, "c1");
  assert.equal(model.verifyAsset("asset").valid, true);
  model.assets.get("asset").bytes[0] ^= 1;
  assert.equal(model.verifyAsset("asset").valid, false);
});

test("evidence cannot be approved without an injected verifier", () => {
  const model = new EvidenceSimulation();
  model.capture({ id: "asset", bytes: "synthetic", sourceSystem: "sim", sourceRecordId: "s1", capturedAt: "2026-01-01T00:00:00Z", capturedBy: "u1" });
  model.extract({ assetId: "asset", candidateId: "c1", extractionVersion: "extract/1", candidateValue: { value: 1 } });
  assert.throws(() => model.approve({ candidateId: "c1", reviewerId: "reviewer-1", attestationId: "anything", approvedAt: "2026-01-01T00:01:00Z" }), /authorized_human_attestation_required/);
});

test("epistemic evidence states are not collapsed", () => {
  const states = ["present", "absent", "unknown", "not_assessed", "not_documented", "conflicting", "not_applicable"];
  assert.deepEqual(states.map(normalizeEvidenceState), states);
  assert.throws(() => normalizeEvidenceState("negative"), /invalid_evidence_state/);
});

test("admission workflow blocks ambiguity, stale sources, skipped steps and missing acknowledgements", () => {
  assert.equal(ADMISSION_STAGES.length, 6);
  assert.equal(PATHWAY_CROSSWALK.identity_resolution.relatedClinicalStages[0], "admission");
  assert.equal(evaluateAdmissionStage("identity_resolution", { ambiguous: true }).status, "needs_human_review");
  assert.equal(evaluateAdmissionStage("bed_request", { authoritativeBedState: true, bedStateFresh: false }).status, "waiting_external");
  assert.equal(evaluateAdmissionStage("care_handoff", { sendingOwnerAck: true, receivingOwnerAck: false, unresolvedItems: [] }).status, "escalated");
  assert.equal(advanceAdmissionWorkflow({ currentStage: "identity_resolution", targetStage: "bed_confirmation", currentVersion: 1, expectedVersion: 1, facts: {} }).reason, "transition_not_in_registry");
  assert.equal(advanceAdmissionWorkflow({ currentStage: "identity_resolution", targetStage: "encounter_registration", currentVersion: 2, expectedVersion: 1, facts: {} }).reason, "stale_workflow_version");
});

test("degraded-mode policy protects local authority and stops unsafe acknowledgements", () => {
  assert.equal(evaluateOperationalMode({ publicInternet: false }, "durable_write").state, "local_transaction_available");
  assert.equal(evaluateOperationalMode({ postgres: false }, "durable_write").permitted, false);
  assert.equal(evaluateOperationalMode({ objectStore: false }, "evidence_capture").permitted, false);
  assert.equal(evaluateOperationalMode({ localWorker: false }, "event_dispatch").mayClaimCompletion, false);
  assert.equal(evaluateOperationalMode({ partner: false }, "event_dispatch").state, "waiting_external_partner_unavailable");
  assert.equal(evaluateOperationalMode({ queueDepth: 10, maxQueueDepth: 10 }, "event_dispatch").permitted, false);
  assert.equal(evaluateOperationalMode({ institutionalIdp: false }, "durable_write").permitted, false);
  assert.equal(evaluateOperationalMode({ hospitalLan: false }, "local_read").permitted, false);
});

test("bounded model checker explores all reachable states without invariant failure", () => {
  const result = checkOutboxModel({ maxVersion: 2 });
  assert.equal(result.passed, true);
  assert.ok(result.statesExplored > 1);
});

test("capacity simulation is reproducible and runs independent replications", () => {
  const config = { arrivalRatePerMinute: 0.2, serviceRatePerWorkerPerMinute: 0.15, workers: 2, horizonMinutes: 120, maxQueueDepth: 30 };
  assert.deepEqual(simulateQueue({ ...config, seed: 42 }), simulateQueue({ ...config, seed: 42 }));
  const experiment = runReplications(config, { replications: 30, seed: 100 });
  assert.equal(experiment.replications, 30);
  assert.equal(experiment.runs.length, 30);
  assert.ok(experiment.metrics.waitP95Minutes.ci95Upper >= experiment.metrics.waitP95Minutes.ci95Lower);
});

test("end-to-end laboratory scenario suite passes", () => {
  const result = runCoreScenarios({ seed: 20261216, replications: 30 });
  assert.equal(result.summary.failed, 0, JSON.stringify(result.failures));
  assert.ok(result.summary.cases >= 30);
  assert.equal(result.capacity.length, 3);
  assert.equal(result.sensitivity.length, 9);
  assert.equal(result.summary.failed, 0);
});
