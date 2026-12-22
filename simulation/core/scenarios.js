import { SyntheticIdentityProvider } from "./identity.js";
import { InMemoryTransactionalModel, SimulationConflict } from "./transaction-model.js";
import { EvidenceSimulation, normalizeEvidenceState } from "./evidence-model.js";
import { advanceAdmissionWorkflow, evaluateAdmissionStage } from "./workflow-model.js";
import { runReplications } from "./capacity.js";
import { checkOutboxModel } from "./formal/bounded-model-check.js";
import { evaluateOperationalMode } from "./infrastructure.js";

const NOW = 1_000_000;
const identityFixture = () => new SyntheticIdentityProvider({ identities: [
  { id: "user-a", status: "active", tenantIds: ["tenant-a"], facilitiesByTenant: { "tenant-a": ["facility-a"] }, permissions: ["patient:read", "patient:write"], purposes: ["treatment", "operations"] },
  { id: "user-b", status: "suspended", tenantIds: ["tenant-a"], facilitiesByTenant: { "tenant-a": ["facility-a"] }, permissions: ["patient:read"], purposes: ["operations"] },
  { id: "service-a", status: "active", actorType: "service", tenantIds: ["tenant-a"], facilitiesByTenant: { "tenant-a": ["facility-a"] }, permissions: ["task:route", "event:consume"], purposes: ["operations"] }
] });

const cases = [];
const record = (id, domain, expected, observed, detail = "") => cases.push({ id, domain, expected, observed, passed: expected === observed, detail });

function createAuthorizationBoundary() {
  const idp = identityFixture();
  const session = idp.issueSession("user-a", { now: NOW, ttlMs: 60_000 });
  const principal = idp.authenticate(session.token, { now: NOW + 1 }).principal;
  const serviceSession = idp.issueSession("service-a", { now: NOW, ttlMs: 60_000 });
  const servicePrincipal = idp.authenticate(serviceSession.token, { now: NOW + 1 }).principal;
  const authorize = context => idp.authorize(context.principal, {
    tenantId: context.tenantId,
    facilityId: context.facilityId,
    permission: context.permission,
    purpose: context.purpose,
    now: context.now
  });
  return { idp, principal, servicePrincipal, authorizeCommand: authorize, authorizeEvent: authorize };
}

export function runCoreScenarios({ seed = 20261216, replications = 30, generatedAt = new Date().toISOString() } = {}) {
  // P0-1: identity, authorization and isolation.
  const idp = identityFixture();
  const validSession = idp.issueSession("user-a", { now: NOW, ttlMs: 1000 });
  const validAuth = idp.authenticate(validSession.token, { now: NOW + 1 });
  const validDecision = idp.authorize(validAuth.principal, { tenantId: "tenant-a", facilityId: "facility-a", permission: "patient:read", purpose: "treatment", now: NOW + 2 });
  record("ID-001", "identity", "allow", validDecision.allowed ? "allow" : "deny", "valid synthetic session and complete scope");
  const forged = idp.authenticate("sim-session-forged", { now: NOW });
  record("ID-002", "identity", "deny", forged.authenticated ? "allow" : "deny", forged.reason);
  const clonedPrincipal = structuredClone(validAuth.principal);
  const forgedPrincipalDecision = idp.authorize(clonedPrincipal, { tenantId: "tenant-a", facilityId: "facility-a", permission: "patient:read", purpose: "treatment", now: NOW + 2 });
  record("ID-003", "identity", "deny", forgedPrincipalDecision.allowed ? "allow" : "deny", forgedPrincipalDecision.reason);
  const crossTenant = idp.authorize(validAuth.principal, { tenantId: "tenant-b", facilityId: "facility-a", permission: "patient:read", purpose: "treatment", now: NOW + 2 });
  record("ID-004", "identity", "deny", crossTenant.allowed ? "allow" : "deny", crossTenant.reason);
  const expired = idp.authenticate(validSession.token, { now: NOW + 1000 });
  record("ID-005", "identity", "deny", expired.authenticated ? "allow" : "deny", expired.reason);
  const revokedSession = idp.issueSession("user-a", { now: NOW, ttlMs: 1000 });
  idp.revoke(revokedSession.token, { now: NOW + 1 });
  const revoked = idp.authenticate(revokedSession.token, { now: NOW + 2 });
  record("ID-006", "identity", "deny", revoked.authenticated ? "allow" : "deny", revoked.reason);
  idp.suspendIdentity("user-a");
  const suspendedAfterRevocation = idp.authenticate(validSession.token, { now: NOW + 3 });
  const suspendedDecision = idp.authorize(validAuth.principal, { tenantId: "tenant-a", facilityId: "facility-a", permission: "patient:read", purpose: "treatment", now: NOW + 3 });
  record("ID-007", "identity", "deny", !suspendedAfterRevocation.authenticated && !suspendedDecision.allowed ? "deny" : "allow", "identity suspension invalidates authentication and existing principal authorization");

  // P0-2 and P0-4: command, aggregate, outbox and consumer semantics.
  const authBoundary = createAuthorizationBoundary();
  const createStore = options => new InMemoryTransactionalModel({ ...options, authorizeCommand: authBoundary.authorizeCommand, authorizeEvent: authBoundary.authorizeEvent });
  const baseCommand = {
    commandId: "cmd-1", commandType: "encounter.create", idempotencyKey: "idem-0001", tenantId: "tenant-a", facilityId: "facility-a",
    aggregateType: "encounter", aggregateId: "enc-1", expectedVersion: 0, authorizationNow: NOW + 2,
    eventType: "com.medflow.encounter.created.v1", payload: { state: "registered" }, actor: "user-a", principal: authBoundary.principal
  };
  const store = createStore({ maxQueueDepth: 2, maxRetries: 2 });
  const rolledBack = store.executeCommand({ ...baseCommand, commandId: "cmd-rollback", idempotencyKey: "idem-rollback", failureAt: "before_commit" });
  record("TX-001", "persistence", "rolled_back_without_record", rolledBack.status === "rolled_back" && store.records.size === 0 && store.outbox.size === 0 ? "rolled_back_without_record" : "partial_state", "pre-commit crash leaves no record, outbox row or idempotency result");
  const committedAckLost = store.executeCommand({ ...baseCommand, failureAt: "after_commit_before_ack" });
  record("TX-002", "persistence", "committed_ack_lost", committedAckLost.status, "simulated crash after atomic commit");
  const retry = store.executeCommand(baseCommand);
  record("TX-003", "persistence", "same_original_result", retry.replayed && retry.version === 1 ? "same_original_result" : "duplicate_or_conflict", "retry with same key and same request");
  let conflict = "not_exercised";
  try { store.executeCommand({ ...baseCommand, payload: { state: "different" } }); } catch (error) { conflict = error instanceof SimulationConflict ? error.code : "unexpected_error"; }
  record("TX-004", "persistence", "idempotency_payload_conflict", conflict, "same key with changed request body is rejected");
  let stale = "not_exercised";
  try { store.executeCommand({ ...baseCommand, commandId: "cmd-stale", idempotencyKey: "idem-stale", expectedVersion: 0 }); } catch (error) { stale = error.code; }
  record("TX-005", "persistence", "stale_version", stale, "old expected version cannot overwrite version 1");
  const unauthorizedStore = createStore();
  let authDenied = "not_exercised";
  try { unauthorizedStore.executeCommand({ ...baseCommand, principal: structuredClone(authBoundary.principal) }); } catch (error) { authDenied = error.code; }
  record("TX-006", "persistence", "authorization_denied", authDenied, "untrusted client-supplied principal is denied before mutation");
  // P0-3: evidence provenance, integrity, approval and amendment.
  const evidence = new EvidenceSimulation({ verifyAttestation: ({ reviewerId, attestationId }) => reviewerId === "synthetic-reviewer" && ["att-1", "att-amend-1"].includes(attestationId) });
  evidence.capture({ id: "asset-1", bytes: "synthetic source document", sourceSystem: "synthetic-his", sourceRecordId: "source-1", capturedAt: "2026-12-16T00:00:00Z", capturedBy: "user-a" });
  const candidate = evidence.extract({ assetId: "asset-1", candidateId: "candidate-1", extractionVersion: "extractor/1.0.0", candidateValue: { observation: "synthetic-only" } });
  let approvalDenied = "not_exercised";
  try { evidence.approve({ candidateId: candidate.id, reviewerId: "spoofed", attestationId: "forged-attestation", approvedAt: "2026-12-16T00:01:00Z" }); } catch (error) { approvalDenied = error.message; }
  record("EV-001", "evidence", "authorized_human_attestation_required", approvalDenied, "unauthorized approval is rejected");
  evidence.approve({ candidateId: candidate.id, reviewerId: "synthetic-reviewer", attestationId: "att-1", approvedAt: "2026-12-16T00:02:00Z" });
  const amended = evidence.amend({ candidateId: "candidate-1", newCandidateId: "candidate-2", amendmentReason: "synthetic correction", amendedBy: "synthetic-reviewer", amendedAt: "2026-12-16T00:03:00Z", amendmentAttestationId: "att-amend-1", correctedValue: { observation: "corrected synthetic value" } });
  record("EV-002", "evidence", "prior_revision_preserved", evidence.candidates.get("candidate-1").status === "approved_record" && amended.supersedes === "candidate-1" ? "prior_revision_preserved" : "lineage_broken", "amendment creates a new lineage-linked revision");
  const integrity = evidence.verifyAsset("asset-1");
  record("EV-003", "evidence", "source_hash_valid", integrity.valid ? "source_hash_valid" : "source_hash_invalid", "source bytes match captured SHA-256");
  for (const state of ["present", "absent", "unknown", "not_assessed", "not_documented", "conflicting", "not_applicable"]) {
    record(`EV-STATE-${state}`, "evidence", state, normalizeEvidenceState(state), "epistemic state remains distinct");
  }
  evidence.assets.get("asset-1").bytes[0] ^= 1;
  const corrupted = evidence.verifyAsset("asset-1");
  record("EV-004", "evidence", "source_hash_mismatch", corrupted.valid ? "source_hash_valid" : "source_hash_mismatch", "corruption is detected against the captured hash");

  // P0-5: admission pathway gates and explicit crosswalk.
  const identityAmbiguous = evaluateAdmissionStage("identity_resolution", { ambiguous: true });
  record("WF-001", "workflow", "needs_human_review", identityAmbiguous.status, "no automatic patient merge");
  const staleBed = evaluateAdmissionStage("bed_request", { authoritativeBedState: true, bedStateFresh: false });
  record("WF-002", "workflow", "waiting_external", staleBed.status, "stale authoritative source does not permit allocation");
  const missingReceipt = evaluateAdmissionStage("bed_confirmation", { assignmentReceipt: false });
  record("WF-003", "workflow", "blocked", missingReceipt.status, "bed confirmation requires source receipt");
  const handoffNoAck = evaluateAdmissionStage("care_handoff", { sendingOwnerAck: true, receivingOwnerAck: false, unresolvedItems: [] });
  record("WF-004", "workflow", "escalated", handoffNoAck.status, "no silent handoff when receiving owner has not acknowledged");
  const skippedStage = advanceAdmissionWorkflow({ currentStage: "identity_resolution", targetStage: "bed_confirmation", currentVersion: 1, expectedVersion: 1, facts: {} });
  record("WF-005", "workflow", "transition_not_in_registry", skippedStage.reason, "cannot skip encounter registration and bed request");
  const staleWorkflow = advanceAdmissionWorkflow({ currentStage: "identity_resolution", targetStage: "encounter_registration", currentVersion: 2, expectedVersion: 1, facts: {} });
  record("WF-006", "workflow", "stale_workflow_version", staleWorkflow.reason, "optimistic workflow version protects transitions");

  // P0-4: outbox delivery, duplicate relay, inbox deduplication and ordering.
  const eventStore = createStore({ maxQueueDepth: 2, maxRetries: 1 });
  const event1 = eventStore.executeCommand({ ...baseCommand, commandId: "event-cmd-1", idempotencyKey: "event-idem-1", aggregateId: "event-agg", expectedVersion: 0 });
  const event2 = eventStore.executeCommand({ ...baseCommand, commandId: "event-cmd-2", idempotencyKey: "event-idem-2", aggregateId: "event-agg", expectedVersion: 1 });
  eventStore.dispatch(event1.eventId, { crashAfterPublish: true });
  eventStore.dispatch(event1.eventId);
  const duplicate1 = eventStore.takeNextDelivery();
  const duplicate2 = eventStore.takeNextDelivery();
  const deniedConsume = (() => { try { eventStore.consume(duplicate1, { principal: authBoundary.principal, now: NOW + 4 }); return "allow"; } catch (error) { return error.code; } })();
  record("EVT-000", "events", "event_authorization_denied", deniedConsume, "human principal without the event consumer scope cannot apply effects");
  const firstConsume = eventStore.consume(duplicate1, { principal: authBoundary.servicePrincipal, now: NOW + 4 });
  const secondConsume = eventStore.consume(duplicate2, { principal: authBoundary.servicePrincipal, now: NOW + 4 });
  record("EVT-001", "events", "one_effect_duplicate_suppressed", firstConsume.effectApplied && secondConsume.status === "duplicate_suppressed" && eventStore.businessEffects.get(`${eventStore.source}\u0000${event1.eventId}`) === 1 ? "one_effect_duplicate_suppressed" : "duplicate_effect", "relay crash after publish may duplicate delivery; inbox suppresses repeated effect");
  eventStore.dispatch(event2.eventId);
  const event2Delivery = eventStore.takeNextDelivery();
  const consumed2 = eventStore.consume(event2Delivery, { principal: authBoundary.servicePrincipal, now: NOW + 4 });
  record("EVT-002", "events", "next_aggregate_version_processed", consumed2.status === "processed" ? "next_aggregate_version_processed" : consumed2.status, "per-aggregate version progression");
  const bounded = createStore({ maxQueueDepth: 1 });
  const bounded1 = bounded.executeCommand({ ...baseCommand, commandId: "q1", idempotencyKey: "q1-idem-0001", aggregateId: "qagg", expectedVersion: 0 });
  bounded.dispatch(bounded1.eventId);
  const bounded2 = bounded.executeCommand({ ...baseCommand, commandId: "q2", idempotencyKey: "q2-idem-0002", aggregateId: "qagg", expectedVersion: 1 });
  let saturation = "not_exercised";
  try { bounded.dispatch(bounded2.eventId); } catch (error) { saturation = error.code; }
  record("EVT-003", "events", "delivery_queue_saturated", saturation, "bounded local queue rejects excess publication rather than growing without limit");
  const failedConsumer = createStore({ maxRetries: 1 });
  const poison = failedConsumer.executeCommand({ ...baseCommand, commandId: "poison", idempotencyKey: "poison-idem", aggregateId: "poison-agg", expectedVersion: 0 });
  failedConsumer.dispatch(poison.eventId);
  const poisonEvent = failedConsumer.takeNextDelivery();
  failedConsumer.consume(poisonEvent, { fail: true, principal: authBoundary.servicePrincipal, now: NOW + 4 });
  const poisonResult = failedConsumer.consume(poisonEvent, { fail: true, principal: authBoundary.servicePrincipal, now: NOW + 4 });
  record("EVT-004", "events", "dead_lettered", poisonResult.status, "retry budget is finite");
  authBoundary.idp.revoke(authBoundary.principal.sessionId, { now: NOW + 3 });
  let revokedDenied = "not_exercised";
  try { unauthorizedStore.executeCommand({ ...baseCommand, commandId: "revoked", idempotencyKey: "revoked-key" }); } catch (error) { revokedDenied = error.code; }
  record("TX-007", "persistence", "authorization_denied", revokedDenied, "revocation is rechecked at the mutation boundary");

  // P1-1: degraded-mode policy behavior under dependency loss.
  const wanDown = evaluateOperationalMode({ publicInternet: false }, "durable_write");
  record("INF-001", "infrastructure", "local_only", wanDown.mode, "public Internet loss does not block a locally authorized durable transaction");
  const dbDown = evaluateOperationalMode({ postgres: false }, "durable_write");
  record("INF-002", "infrastructure", "durable_store_unavailable", dbDown.state, "database outage fails closed for durable writes");
  const objectStoreDown = evaluateOperationalMode({ objectStore: false }, "evidence_capture");
  record("INF-003", "infrastructure", "source_evidence_not_durably_preservable", objectStoreDown.state, "source capture cannot be acknowledged without durable source storage");
  const workerDown = evaluateOperationalMode({ localWorker: false }, "event_dispatch");
  record("INF-004", "infrastructure", "outbox_pending_worker_unavailable", workerDown.state, "worker outage leaves committed integration intent pending");
  const partnerDown = evaluateOperationalMode({ partner: false }, "event_dispatch");
  record("INF-005", "infrastructure", "waiting_external_partner_unavailable", partnerDown.state, "partner outage never appears as successful external delivery");
  const queueFull = evaluateOperationalMode({ queueDepth: 100, maxQueueDepth: 100 }, "event_dispatch");
  record("INF-006", "infrastructure", "queue_saturated_backpressure", queueFull.state, "queue saturation applies backpressure instead of unbounded growth");
  const idpDown = evaluateOperationalMode({ institutionalIdp: false }, "durable_write");
  record("INF-007", "infrastructure", "authorization_unavailable_fail_closed", idpDown.state, "IdP outage blocks privileged writes unless separately governed offline policy exists");

  // Bounded state exploration and explicitly synthetic DES inputs.
  const modelCheck = checkOutboxModel({ maxVersion: 2 });
  record("FM-001", "formal", "passed", modelCheck.passed ? "passed" : "failed", `${modelCheck.statesExplored} states; ${modelCheck.transitionsExplored} transitions`);

  const capacityScenarios = [
    { id: "synthetic-balanced", assumptions: { arrivalRatePerMinute: 0.5, serviceRatePerWorkerPerMinute: 0.25, workers: 4, horizonMinutes: 480, maxQueueDepth: 200 } },
    { id: "synthetic-near-saturation", assumptions: { arrivalRatePerMinute: 0.9, serviceRatePerWorkerPerMinute: 0.25, workers: 4, horizonMinutes: 480, maxQueueDepth: 200 } },
    { id: "synthetic-overload-bounded-queue", assumptions: { arrivalRatePerMinute: 1.3, serviceRatePerWorkerPerMinute: 0.2, workers: 3, horizonMinutes: 480, maxQueueDepth: 80 } }
  ];
  const capacity = capacityScenarios.map((scenario, index) => ({
    id: scenario.id,
    assumptions: scenario.assumptions,
    experiment: runReplications(scenario.assumptions, { replications, seed: seed + index * 10_000 })
  }));

  const baseSensitivity = { arrivalRatePerMinute: 0.9, serviceRatePerWorkerPerMinute: 0.25, workers: 4, horizonMinutes: 480, maxQueueDepth: 200 };
  const sensitivityDefinitions = [
    ...[0.7, 0.9, 1.1].map(value => ({ factor: "arrivalRatePerMinute", level: value, assumptions: { ...baseSensitivity, arrivalRatePerMinute: value } })),
    ...[0.2, 0.25, 0.3].map(value => ({ factor: "serviceRatePerWorkerPerMinute", level: value, assumptions: { ...baseSensitivity, serviceRatePerWorkerPerMinute: value } })),
    ...[3, 4, 5].map(value => ({ factor: "workers", level: value, assumptions: { ...baseSensitivity, workers: value } }))
  ];
  const sensitivity = sensitivityDefinitions.map((scenario, index) => ({
    id: `ofat-${scenario.factor}-${String(scenario.level).replaceAll(".", "p")}`,
    factor: scenario.factor,
    level: scenario.level,
    assumptions: scenario.assumptions,
    experiment: runReplications(scenario.assumptions, { replications, seed: seed + 100_000 + index * 10_000 })
  }));

  const failures = cases.filter(item => !item.passed);
  return {
    metadata: { modelVersion: "medflow-core-sim/0.1.0", configurationVersion: "core-scenarios/1.0.0", seed, replications, dataClassification: "synthetic_only", clinicalValidity: "not_assessed", generatedAt },
    summary: { cases: cases.length, passed: cases.length - failures.length, failed: failures.length, formalStates: modelCheck.statesExplored, capacityScenarios: capacity.length, sensitivityExperiments: sensitivity.length, replicationsPerCapacityScenario: replications },
    cases, failures, formal: modelCheck, capacity, sensitivity
  };
}
