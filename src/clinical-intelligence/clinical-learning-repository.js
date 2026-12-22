import { randomUUID } from "node:crypto";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { appendOutboxEvent, createDomainEvent, sha256Canonical } from "../integration/domain-events.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$/;
const IDEMPOTENCY = /^[A-Za-z0-9._~-]{8,128}$/;
const FEEDBACK_DECISIONS = new Set([
  "accepted_as_relevant", "rejected_as_not_relevant", "modified_by_physician",
  "added_by_physician", "deferred_for_information", "prioritized_for_evaluation",
  "clinically_confirmed", "clinically_ruled_out", "unresolved_at_closure"
]);
const MODEL_USE_TYPES = new Set(["model_development", "model_validation", "model_recalibration"]);
const LEARNING_USE_TYPES = new Set([
  "quality_evaluation", "safety_analysis",
  "model_development", "model_validation", "model_recalibration"
]);

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertPermission(context, permission, purposes) {
  if (context?.permissionCode !== permission) {
    throw httpError(403, "AUTHORIZATION_DENIED", "Permission " + permission + " is required");
  }
  if (purposes && !purposes.includes(context.purposeCode)) {
    throw httpError(403, "PURPOSE_NOT_ALLOWED", "The current purpose is not allowed for this command");
  }
}

function assertUuid(value, name) {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertRef(value, name, optional = false) {
  if (optional && value == null) return;
  if (typeof value !== "string" || !REF.test(value)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must be a valid opaque reference");
  }
}

function assertString(value, name, min = 1, max = 256) {
  if (typeof value !== "string" || value.trim().length < min || value.length > max) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must contain between " + min + " and " + max + " characters");
  }
}

function assertHash(value, name, optional = false) {
  if (optional && value == null) return;
  if (typeof value !== "string" || !SHA256.test(value)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must be a lowercase SHA-256 digest");
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY.test(value)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}

function assertCorrelationId(value) {
  assertUuid(value, "correlation_id");
}

function assertReferenceArray(value, name, max = 100, min = 0) {
  if (!Array.isArray(value) || value.length < min || value.length > max ||
      value.some(item => typeof item !== "string" || !REF.test(item)) ||
      new Set(value).size !== value.length) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must contain " + min + "-" + max + " unique opaque references");
  }
}

function assertClinicianHypothesis(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw httpError(400, "INVALID_CLINICIAN_HYPOTHESIS", "A clinician hypothesis object is required");
  }
  assertString(value.conceptCode, "clinician_hypothesis.concept_code", 1, 128);
  assertString(value.codeSystem, "clinician_hypothesis.code_system", 8, 255);
  if (!/^https?:\/\//.test(value.codeSystem)) throw httpError(400, "INVALID_CLINICIAN_HYPOTHESIS", "code_system must be an HTTP(S) URI");
  assertString(value.display, "clinician_hypothesis.display", 2, 240);
  if (!["possible", "probable", "provisional", "clinically_established", "confirmed", "unknown"].includes(value.certainty)) {
    throw httpError(400, "INVALID_CLINICIAN_HYPOTHESIS", "Unsupported certainty value");
  }
  assertReferenceArray(value.evidenceRefs, "clinician_hypothesis.evidence_refs", 50, 1);
}

function assertDiagnosis(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must be a structured diagnosis object");
  }
  assertString(value.conceptCode, name + ".concept_code", 1, 128);
  assertString(value.codeSystem, name + ".code_system", 8, 255);
  if (!/^https?:\/\//.test(value.codeSystem)) throw httpError(400, "INVALID_" + name.toUpperCase(), name + ".code_system must be an HTTP(S) URI");
  assertString(value.display, name + ".display", 2, 240);
  if (!["confirmed", "probable", "provisional", "uncertain"].includes(value.certainty)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + ".certainty is unsupported");
  }
  assertReferenceArray(value.evidenceRefs, name + ".evidence_refs", 50, 1);
}

async function beginIdempotentCommand(client, context, commandType, key, requestDigest) {
  const inserted = await client.query(
    "INSERT INTO identity.command_idempotency (tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256) " +
    "VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING idempotency_key",
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, requestDigest]
  );
  if (inserted.rowCount === 1) return { replayed: false };

  const existing = await client.query(
    "SELECT request_sha256, response_payload FROM identity.command_idempotency " +
    "WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3 AND command_type = $4 AND idempotency_key = $5 FOR UPDATE",
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key]
  );
  if (existing.rowCount !== 1) throw new Error("Idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestDigest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed idempotency record has no response payload");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishIdempotentCommand(client, context, commandType, key, response) {
  const result = await client.query(
    "UPDATE identity.command_idempotency SET response_payload = $6::jsonb " +
    "WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3 AND command_type = $4 AND idempotency_key = $5",
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Idempotency response could not be committed");
}

async function writeAccessEvent(client, context, { action = "create", resourceType, resourceId, correlationId }) {
  await client.query(
    "INSERT INTO audit.access_events (" +
    "tenant_id, facility_id, actor_issuer, actor_subject, purpose_code, permission_code, " +
    "action, resource_type, resource_id, outcome, policy_version, correlation_id" +
    ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'allowed', $10, $11)",
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      context.policyVersion, correlationId
    ]
  );
}

async function appendClinicalEvent(client, context, values) {
  const event = createDomainEvent(context, values);
  await appendOutboxEvent(client, context, event);
  return event;
}

async function lockAggregate(client, tenantId, facilityId, aggregateType, aggregateId) {
  const lockKey = [tenantId, facilityId, aggregateType, aggregateId].join(":");
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey]);
}

async function assertActiveLearningAuthorization(client, context, {
  authorizationId, patientId, encounterId, outcomeId, useType
}) {
  const chain = await client.query(
    "SELECT authorization_chain_id FROM clinical_intelligence.learning_data_use_authorizations " +
    "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4",
    [context.tenantId, context.facilityId, context.purposeCode, authorizationId]
  );
  if (chain.rowCount !== 1) {
    throw httpError(403, "DATA_USE_AUTHORIZATION_INACTIVE", "Data-use authorization is not visible in the current scope");
  }

  // Serialize against append-only revocation/re-authorization commands, then recheck the latest chain version.
  await lockAggregate(
    client, context.tenantId, context.facilityId,
    "clinical_data_use_authorization", chain.rows[0].authorization_chain_id
  );
  const result = await client.query(
    "SELECT a.id, a.record_version, a.authorization_chain_id, a.status " +
    "FROM clinical_intelligence.learning_data_use_authorizations a " +
    "WHERE a.tenant_id = $1 AND a.facility_id = $2 AND a.purpose_code = $3 " +
    "AND a.id = $4 AND a.patient_id = $5 AND a.encounter_id = $6 " +
    "AND a.source_outcome_id = $7 AND a.use_type = $8 AND a.status = 'approved' " +
    "AND NOT EXISTS (SELECT 1 FROM clinical_intelligence.learning_data_use_authorizations newer " +
    "WHERE newer.tenant_id = a.tenant_id AND newer.facility_id = a.facility_id " +
    "AND newer.purpose_code = a.purpose_code AND newer.authorization_chain_id = a.authorization_chain_id " +
    "AND newer.record_version > a.record_version)",
    [context.tenantId, context.facilityId, context.purposeCode, authorizationId, patientId, encounterId, outcomeId, useType]
  );
  if (result.rowCount !== 1) {
    throw httpError(403, "DATA_USE_AUTHORIZATION_INACTIVE", "A current approved data-use authorization for this patient, encounter, outcome and purpose is required");
  }
  return result.rows[0];
}

async function assertAuthorizedOutcomeVersion(client, context, {
  patientId, encounterId, outcomeId, expectedOutcomeVersion
}) {
  const result = await client.query(
    "SELECT record_version FROM clinical_intelligence.outcome_reconciliations " +
    "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' " +
    "AND patient_id = $3 AND encounter_id = $4 AND id = $5",
    [context.tenantId, context.facilityId, patientId, encounterId, outcomeId]
  );
  if (result.rowCount !== 1) {
    throw httpError(404, "CLINICAL_OUTCOME_NOT_FOUND", "The authorized clinical outcome is not visible in this scope");
  }
  if (result.rows[0].record_version !== expectedOutcomeVersion) {
    throw httpError(409, "EXPECTED_OUTCOME_VERSION_CONFLICT", "Clinical outcome version changed; reload the authorized outcome before continuing");
  }
  return result.rows[0];
}

export async function createClinicalAssessmentSnapshot(pool, context, input) {
  assertPermission(context, "clinical.intelligence.assessment.create", ["treatment"]);
  const p = input ?? {};
  const patientId = p.patientId;
  const encounterId = p.encounterId;
  const modelId = p.modelId;
  const modelVersion = p.modelVersion;
  const modelArtifactSha256 = p.modelArtifactSha256;
  const contextSnapshotRef = p.contextSnapshotRef;
  const contextSnapshotSha256 = p.contextSnapshotSha256;
  const contextAsOf = p.contextAsOf;
  const knowledgePackageVersion = p.knowledgePackageVersion;
  const calibrationProfileVersion = p.calibrationProfileVersion ?? null;
  const uncertaintyStatus = p.uncertaintyStatus;
  const intendedUseCode = p.intendedUseCode;
  const hypotheses = p.hypotheses;
  const idempotencyKey = p.idempotencyKey;
  const correlationId = p.correlationId ?? randomUUID();

  assertUuid(patientId, "patient_id");
  assertUuid(encounterId, "encounter_id");
  assertString(modelId, "model_id", 1, 128);
  assertString(modelVersion, "model_version", 1, 128);
  assertHash(modelArtifactSha256, "model_artifact_sha256");
  assertRef(contextSnapshotRef, "context_snapshot_ref");
  assertHash(contextSnapshotSha256, "context_snapshot_sha256");
  if (typeof contextAsOf !== "string" || Number.isNaN(Date.parse(contextAsOf))) {
    throw httpError(400, "INVALID_CONTEXT_AS_OF", "context_as_of must be an ISO 8601 timestamp");
  }
  assertString(knowledgePackageVersion, "knowledge_package_version", 1, 128);
  if (calibrationProfileVersion !== null) assertString(calibrationProfileVersion, "calibration_profile_version", 1, 128);
  if (!["within_domain", "out_of_distribution", "insufficient_data", "not_calibrated"].includes(uncertaintyStatus)) {
    throw httpError(400, "INVALID_UNCERTAINTY_STATUS", "Unsupported uncertainty status");
  }
  if (!["clinical_decision_support", "workflow_navigation", "silent_evaluation"].includes(intendedUseCode)) {
    throw httpError(400, "INVALID_INTENDED_USE", "Unsupported clinical intelligence intended use");
  }
  if (!Array.isArray(hypotheses) || hypotheses.length < 1 || hypotheses.length > 50) {
    throw httpError(400, "INVALID_HYPOTHESES", "Between 1 and 50 model hypotheses are required");
  }
  for (const h of hypotheses) {
    assertString(h.conceptCode, "hypothesis.concept_code", 1, 128);
    assertString(h.codeSystem, "hypothesis.code_system", 8, 255);
    if (!/^https?:\/\//.test(h.codeSystem)) throw httpError(400, "INVALID_HYPOTHESIS", "code_system must be an HTTP(S) URI");
    assertString(h.display, "hypothesis.display", 2, 240);
    assertReferenceArray(h.evidenceRefs ?? [], "hypothesis.evidence_refs", 50, 0);
    const probabilityStatus = h.probabilityStatus ?? (h.probability == null ? "not_calibrated" : "calibrated");
    if (!["calibrated", "not_calibrated", "not_applicable", "suppressed"].includes(probabilityStatus)) {
      throw httpError(400, "INVALID_PROBABILITY_STATUS", "Unsupported probability status");
    }
    if (probabilityStatus === "calibrated" &&
        (typeof h.probability !== "number" || !Number.isFinite(h.probability) || h.probability < 0 || h.probability > 1)) {
      throw httpError(400, "INVALID_PROBABILITY", "A calibrated probability must be between 0 and 1");
    }
    if (probabilityStatus !== "calibrated" && h.probability != null) {
      throw httpError(400, "INVALID_PROBABILITY", "A non-calibrated hypothesis cannot store a numeric probability");
    }
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "clinical.intelligence.assessment.create";
  const request = {
    patientId, encounterId, modelId, modelVersion, modelArtifactSha256,
    contextSnapshotRef, contextSnapshotSha256, contextAsOf,
    knowledgePackageVersion, calibrationProfileVersion,
    uncertaintyStatus, intendedUseCode, hypotheses
  };
  const requestDigest = sha256Canonical(request);

  return withAuthorizedTransaction(pool, context, async client => {
    const idem = await beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest);
    if (idem.replayed) return { ...idem.response, replayed: true };

    const encounter = await client.query(
      "SELECT id, patient_id FROM patient_administration.encounters " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND id = $3",
      [context.tenantId, context.facilityId, encounterId]
    );
    if (encounter.rowCount !== 1 || encounter.rows[0].patient_id !== patientId) {
      throw httpError(404, "ENCOUNTER_NOT_FOUND", "Encounter is not visible in the current patient, facility and purpose scope");
    }

    const assessmentId = randomUUID();
    await client.query(
      "INSERT INTO clinical_intelligence.assessment_snapshots (" +
      "tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, " +
      "model_id, model_version, model_artifact_sha256, context_snapshot_ref, context_snapshot_sha256, context_as_of, " +
      "knowledge_package_version, calibration_profile_version, uncertainty_status, intended_use_code, " +
      "hypothesis_set_version, created_by_issuer, created_by_subject" +
      ") VALUES ($1, $2, 'treatment', $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12, $13, $14, $15, 1, $16, $17)",
      [
        context.tenantId, context.facilityId, assessmentId, patientId, encounterId,
        modelId, modelVersion, modelArtifactSha256, contextSnapshotRef, contextSnapshotSha256,
        new Date(contextAsOf).toISOString(), knowledgePackageVersion, calibrationProfileVersion,
        uncertaintyStatus, intendedUseCode, context.actorIssuer, context.actorSubject
      ]
    );

    const createdHypotheses = [];
    for (let index = 0; index < hypotheses.length; index += 1) {
      const h = hypotheses[index];
      const hypothesisId = randomUUID();
      const probabilityStatus = h.probabilityStatus ?? (h.probability == null ? "not_calibrated" : "calibrated");
      const inserted = await client.query(
        "INSERT INTO clinical_intelligence.assessment_hypotheses (" +
        "tenant_id, facility_id, purpose_code, assessment_id, hypothesis_id, rank, concept_code, code_system, display, " +
        "probability, probability_status, evidence_refs, created_by_issuer, created_by_subject" +
        ") VALUES ($1, $2, 'treatment', $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13) " +
        "RETURNING hypothesis_id, rank, concept_code, display, probability, probability_status",
        [
          context.tenantId, context.facilityId, assessmentId, hypothesisId, index + 1,
          h.conceptCode, h.codeSystem, h.display,
          probabilityStatus === "calibrated" ? h.probability : null,
          probabilityStatus, JSON.stringify(h.evidenceRefs ?? []),
          context.actorIssuer, context.actorSubject
        ]
      );
      createdHypotheses.push(inserted.rows[0]);
    }

    await writeAccessEvent(client, context, {
      resourceType: "clinical_assessment_snapshot", resourceId: assessmentId, correlationId
    });
    const event = await appendClinicalEvent(client, context, {
      aggregateType: "clinical_assessment",
      aggregateId: assessmentId,
      aggregateVersion: 1,
      eventType: "com.medflow.clinical-intelligence.assessment-generated.v1",
      correlationId
    });
    const response = {
      id: assessmentId, tenant_id: context.tenantId, facility_id: context.facilityId,
      patient_id: patientId, encounter_id: encounterId, purpose_code: "treatment",
      hypothesis_set_version: 1, hypotheses: createdHypotheses, event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function recordClinicalHypothesisFeedback(pool, context, input) {
  assertPermission(context, "clinical.intelligence.hypothesis.feedback", ["treatment"]);
  const p = input ?? {};
  const assessmentId = p.assessmentId;
  const hypothesisId = p.hypothesisId ?? null;
  const decision = p.decision;
  const reasonCode = p.reasonCode;
  const rationale = p.rationale ?? null;
  const evidenceRefs = p.evidenceRefs ?? [];
  const clinicianHypothesis = p.clinicianHypothesis ?? null;
  const expectedVersion = p.expectedHypothesisSetVersion;
  const idempotencyKey = p.idempotencyKey;
  const correlationId = p.correlationId ?? randomUUID();

  assertUuid(assessmentId, "assessment_id");
  if (hypothesisId !== null) assertUuid(hypothesisId, "hypothesis_id");
  if (!FEEDBACK_DECISIONS.has(decision)) throw httpError(400, "INVALID_DECISION", "Unsupported hypothesis disposition");
  assertString(reasonCode, "reason_code", 3, 64);
  if (!/^[a-z][a-z0-9_-]{2,63}$/.test(reasonCode)) throw httpError(400, "INVALID_REASON_CODE", "reason_code is invalid");
  if (rationale !== null && (typeof rationale !== "string" || rationale.length > 3000)) {
    throw httpError(400, "INVALID_RATIONALE", "rationale must not exceed 3000 characters");
  }
  assertReferenceArray(evidenceRefs, "evidence_refs", 50, 1);
  if (["added_by_physician", "modified_by_physician"].includes(decision)) assertClinicianHypothesis(clinicianHypothesis);
  else if (clinicianHypothesis !== null) throw httpError(400, "UNEXPECTED_CLINICIAN_HYPOTHESIS", "Only add/modify feedback may provide a clinician hypothesis");
  if (decision === "added_by_physician" && hypothesisId !== null) throw httpError(400, "INVALID_HYPOTHESIS_REFERENCE", "A physician-added hypothesis cannot reference a model hypothesis");
  if (decision !== "added_by_physician" && hypothesisId === null) throw httpError(400, "INVALID_HYPOTHESIS_REFERENCE", "This disposition requires a model hypothesis reference");
  if (["clinically_confirmed", "clinically_ruled_out"].includes(decision) &&
      (typeof rationale !== "string" || rationale.trim().length < 8)) {
    throw httpError(400, "CLINICAL_RATIONALE_REQUIRED", "Clinical confirmation/ruling-out requires a substantive rationale");
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_hypothesis_set_version must be positive");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "clinical.intelligence.hypothesis.feedback";
  const requestDigest = sha256Canonical({
    assessmentId, hypothesisId, decision, reasonCode, rationale, evidenceRefs,
    clinicianHypothesis, expectedVersion
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const idem = await beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest);
    if (idem.replayed) return { ...idem.response, replayed: true };

    await lockAggregate(client, context.tenantId, context.facilityId, "clinical_assessment", assessmentId);
    const assessment = await client.query(
      "SELECT id, patient_id, encounter_id, hypothesis_set_version " +
      "FROM clinical_intelligence.assessment_snapshots " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND id = $3",
      [context.tenantId, context.facilityId, assessmentId]
    );
    if (assessment.rowCount !== 1) throw httpError(404, "ASSESSMENT_NOT_FOUND", "Assessment is not visible in this scope");

    const current = await client.query(
      "SELECT COALESCE(MAX(resulting_hypothesis_set_version), $4)::integer AS current_version " +
      "FROM clinical_intelligence.hypothesis_feedback_events " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND assessment_id = $3",
      [context.tenantId, context.facilityId, assessmentId, assessment.rows[0].hypothesis_set_version]
    );
    if (current.rows[0].current_version !== expectedVersion) {
      throw httpError(409, "EXPECTED_VERSION_CONFLICT", "The hypothesis set changed; reload the current assessment before submitting feedback");
    }

    if (hypothesisId !== null) {
      const hypothesis = await client.query(
        "SELECT 1 FROM clinical_intelligence.assessment_hypotheses " +
        "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND assessment_id = $3 AND hypothesis_id = $4",
        [context.tenantId, context.facilityId, assessmentId, hypothesisId]
      );
      if (hypothesis.rowCount !== 1) throw httpError(404, "HYPOTHESIS_NOT_FOUND", "Hypothesis is not part of this assessment");
    }

    const feedbackId = randomUUID();
    const resultingVersion = expectedVersion + 1;
    await client.query(
      "INSERT INTO clinical_intelligence.hypothesis_feedback_events (" +
      "tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, assessment_id, hypothesis_id, " +
      "decision, reason_code, rationale, evidence_refs, clinician_hypothesis, " +
      "expected_hypothesis_set_version, resulting_hypothesis_set_version, idempotency_key, request_sha256, actor_issuer, actor_subject" +
      ") VALUES ($1, $2, 'treatment', $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, $15, $16, $17, $18)",
      [
        context.tenantId, context.facilityId, feedbackId,
        assessment.rows[0].patient_id, assessment.rows[0].encounter_id, assessmentId, hypothesisId,
        decision, reasonCode, rationale, JSON.stringify(evidenceRefs),
        clinicianHypothesis ? JSON.stringify(clinicianHypothesis) : null,
        expectedVersion, resultingVersion, idempotencyKey, requestDigest,
        context.actorIssuer, context.actorSubject
      ]
    );

    await writeAccessEvent(client, context, {
      resourceType: "clinical_hypothesis_feedback", resourceId: feedbackId, correlationId
    });
    const event = await appendClinicalEvent(client, context, {
      aggregateType: "clinical_assessment", aggregateId: assessmentId,
      aggregateVersion: resultingVersion,
      eventType: "com.medflow.clinical-intelligence.hypothesis-feedback-recorded.v1",
      correlationId
    });
    const response = {
      id: feedbackId, assessment_id: assessmentId, hypothesis_id: hypothesisId,
      decision, expected_hypothesis_set_version: expectedVersion,
      resulting_hypothesis_set_version: resultingVersion, event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function reconcileClinicalOutcome(pool, context, input) {
  assertPermission(context, "clinical.outcome.reconcile", ["treatment"]);
  const p = input ?? {};
  const encounterId = p.encounterId;
  const expectedEncounterVersion = p.expectedEncounterVersion;
  const expectedOutcomeVersion = p.expectedOutcomeVersion;
  const signedDocumentRef = p.signedDischargeDocumentRef;
  const signedDocumentVersion = p.signedDischargeDocumentVersion;
  const signedDocumentSha256 = p.signedDischargeDocumentSha256 ?? null;
  const diagnosticResolution = p.diagnosticResolution;
  const primaryDiagnosis = p.primaryDiagnosis ?? null;
  const secondaryDiagnoses = p.secondaryDiagnoses ?? [];
  const disposition = p.disposition;
  const pendingResultRefs = p.pendingResultRefs ?? [];
  const unresolvedItems = p.unresolvedItems ?? [];
  const followUpRequired = p.followUpRequired;
  const followUpPlanRef = p.followUpPlanRef ?? null;
  const treatmentResponseRef = p.treatmentResponseRef ?? null;
  const idempotencyKey = p.idempotencyKey;
  const correlationId = p.correlationId ?? randomUUID();

  assertUuid(encounterId, "encounter_id");
  if (!Number.isInteger(expectedEncounterVersion) || expectedEncounterVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_ENCOUNTER_VERSION", "expected_encounter_version must be positive");
  }
  if (!Number.isInteger(expectedOutcomeVersion) || expectedOutcomeVersion < 0) {
    throw httpError(400, "INVALID_EXPECTED_OUTCOME_VERSION", "expected_outcome_version must be a non-negative integer; use 0 for the first reconciliation");
  }
  assertRef(signedDocumentRef, "signed_discharge_document_ref");
  if (!Number.isInteger(signedDocumentVersion) || signedDocumentVersion < 1) {
    throw httpError(400, "INVALID_DOCUMENT_VERSION", "signed_discharge_document_version must be positive");
  }
  assertHash(signedDocumentSha256, "signed_discharge_document_sha256", true);
  if (!["diagnosis_established", "partially_resolved", "undetermined"].includes(diagnosticResolution)) {
    throw httpError(400, "INVALID_DIAGNOSTIC_RESOLUTION", "Unsupported diagnostic resolution");
  }
  if (diagnosticResolution === "diagnosis_established" && primaryDiagnosis == null) {
    throw httpError(400, "PRIMARY_DIAGNOSIS_REQUIRED", "An established diagnosis requires a primary diagnosis");
  }
  if (diagnosticResolution === "undetermined" && primaryDiagnosis != null) {
    throw httpError(400, "UNDETERMINED_DIAGNOSIS_CONFLICT", "An undetermined outcome cannot contain a primary diagnosis");
  }
  if (primaryDiagnosis !== null) assertDiagnosis(primaryDiagnosis, "primary_diagnosis");
  if (!Array.isArray(secondaryDiagnoses) || secondaryDiagnoses.length > 30) {
    throw httpError(400, "INVALID_SECONDARY_DIAGNOSES", "secondary_diagnoses must contain at most 30 diagnoses");
  }
  for (let i = 0; i < secondaryDiagnoses.length; i += 1) {
    assertDiagnosis(secondaryDiagnoses[i], "secondary_diagnosis_" + i);
  }
  if (!["home", "transfer_to_another_facility", "referral", "left_against_medical_advice", "death", "other_documented"].includes(disposition)) {
    throw httpError(400, "INVALID_DISPOSITION", "Unsupported patient disposition");
  }
  assertReferenceArray(pendingResultRefs, "pending_result_refs", 100, 0);
  if (!Array.isArray(unresolvedItems) || unresolvedItems.length > 50) {
    throw httpError(400, "INVALID_UNRESOLVED_ITEMS", "unresolved_items must contain at most 50 items");
  }
  for (const item of unresolvedItems) {
    assertString(item.itemCode, "unresolved_item.item_code", 2, 64);
    if (!/^[a-z][a-z0-9_-]{1,63}$/.test(item.itemCode)) throw httpError(400, "INVALID_UNRESOLVED_ITEM_CODE", "Unresolved item code is invalid");
    assertRef(item.taskRef, "unresolved_item.task_ref");
    if (!["routine", "time_sensitive", "critical"].includes(item.safetyRelevance)) {
      throw httpError(400, "INVALID_SAFETY_RELEVANCE", "Unsupported unresolved-item safety relevance");
    }
    if (item.dueAt != null && (typeof item.dueAt !== "string" || Number.isNaN(Date.parse(item.dueAt)))) {
      throw httpError(400, "INVALID_UNRESOLVED_ITEM_DUE_AT", "due_at must be an ISO 8601 timestamp");
    }
  }
  if (typeof followUpRequired !== "boolean") throw httpError(400, "INVALID_FOLLOW_UP_REQUIRED", "follow_up_required must be boolean");
  if (pendingResultRefs.length > 0 && (!followUpRequired || followUpPlanRef == null)) {
    throw httpError(400, "PENDING_RESULTS_REQUIRE_FOLLOW_UP", "Pending results require a follow-up plan");
  }
  if (followUpRequired) assertRef(followUpPlanRef, "follow_up_plan_ref");
  else if (followUpPlanRef !== null) throw httpError(400, "UNEXPECTED_FOLLOW_UP_PLAN", "follow_up_plan_ref must be omitted when follow-up is not required");
  assertRef(treatmentResponseRef, "treatment_response_ref", true);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "clinical.outcome.reconcile";
  const requestDigest = sha256Canonical({
    encounterId, expectedEncounterVersion, expectedOutcomeVersion,
    signedDocumentRef, signedDocumentVersion, signedDocumentSha256,
    diagnosticResolution, primaryDiagnosis, secondaryDiagnoses, disposition,
    pendingResultRefs, unresolvedItems, followUpRequired, followUpPlanRef, treatmentResponseRef
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const idem = await beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest);
    if (idem.replayed) return { ...idem.response, replayed: true };

    await lockAggregate(client, context.tenantId, context.facilityId, "clinical_encounter_outcome", encounterId);
    const encounter = await client.query(
      "SELECT id, patient_id, record_version FROM patient_administration.encounters " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND id = $3",
      [context.tenantId, context.facilityId, encounterId]
    );
    if (encounter.rowCount !== 1) throw httpError(404, "ENCOUNTER_NOT_FOUND", "Encounter is not visible in this treatment scope");
    if (encounter.rows[0].record_version !== expectedEncounterVersion) {
      throw httpError(409, "EXPECTED_VERSION_CONFLICT", "Encounter version changed; reload before reconciling the outcome");
    }

    const previous = await client.query(
      "SELECT id, record_version FROM clinical_intelligence.outcome_reconciliations " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND encounter_id = $3 " +
      "ORDER BY record_version DESC LIMIT 1",
      [context.tenantId, context.facilityId, encounterId]
    );
    const currentOutcomeVersion = previous.rowCount === 1 ? previous.rows[0].record_version : 0;
    if (currentOutcomeVersion !== expectedOutcomeVersion) {
      throw httpError(409, "EXPECTED_OUTCOME_VERSION_CONFLICT", "Clinical outcome changed; reload the latest reconciliation before appending an amendment");
    }
    const recordVersion = expectedOutcomeVersion + 1;
    const supersedesOutcomeId = previous.rowCount === 1 ? previous.rows[0].id : null;
    const outcomeId = randomUUID();

    await client.query(
      "INSERT INTO clinical_intelligence.outcome_reconciliations (" +
      "tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, record_version, supersedes_outcome_id, " +
      "signed_discharge_document_ref, signed_discharge_document_version, signed_discharge_document_sha256, " +
      "diagnostic_resolution, primary_diagnosis, secondary_diagnoses, disposition, pending_result_refs, " +
      "unresolved_items, follow_up_required, follow_up_plan_ref, treatment_response_ref, created_by_issuer, created_by_subject" +
      ") VALUES (" +
      "$1, $2, 'treatment', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14, " +
      "$15::jsonb, $16::jsonb, $17, $18, $19, $20, $21)",
      [
        context.tenantId, context.facilityId, outcomeId,
        encounter.rows[0].patient_id, encounterId, recordVersion, supersedesOutcomeId,
        signedDocumentRef, signedDocumentVersion, signedDocumentSha256, diagnosticResolution,
        primaryDiagnosis ? JSON.stringify(primaryDiagnosis) : null,
        JSON.stringify(secondaryDiagnoses), disposition, JSON.stringify(pendingResultRefs),
        JSON.stringify(unresolvedItems), followUpRequired, followUpPlanRef, treatmentResponseRef,
        context.actorIssuer, context.actorSubject
      ]
    );

    await writeAccessEvent(client, context, {
      resourceType: "clinical_outcome_reconciliation", resourceId: outcomeId, correlationId
    });
    const event = await appendClinicalEvent(client, context, {
      aggregateType: "clinical_outcome", aggregateId: encounterId, aggregateVersion: recordVersion,
      eventType: recordVersion === 1
        ? "com.medflow.clinical-intelligence.outcome-reconciled.v1"
        : "com.medflow.clinical-intelligence.outcome-amended.v1",
      correlationId
    });
    const response = {
      id: outcomeId, encounter_id: encounterId, patient_id: encounter.rows[0].patient_id,
      expected_outcome_version: expectedOutcomeVersion,
      record_version: recordVersion, supersedes_outcome_id: supersedesOutcomeId,
      diagnostic_resolution: diagnosticResolution, event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function createLearningDataUseAuthorization(pool, context, input) {
  assertPermission(context, "clinical.learning.authorization.manage", ["quality", "research"]);
  const p = input ?? {};
  const patientId = p.patientId;
  const encounterId = p.encounterId;
  const sourceOutcomeId = p.sourceOutcomeId;
  const useType = p.useType;
  const status = p.status ?? "approved";
  const authorizationChainId = p.authorizationChainId ?? null;
  const recordVersion = p.recordVersion ?? 1;
  const supersedesAuthorizationId = p.supersedesAuthorizationId ?? null;
  const basisCode = p.basisCode;
  const legalBasisRef = p.legalBasisRef;
  const privacyAssessmentRef = p.privacyAssessmentRef;
  const authorityRecordRef = p.authorityRecordRef;
  const decisionReasonCode = p.decisionReasonCode;
  const idempotencyKey = p.idempotencyKey;
  const correlationId = p.correlationId ?? randomUUID();

  assertUuid(patientId, "patient_id");
  assertUuid(encounterId, "encounter_id");
  assertUuid(sourceOutcomeId, "source_outcome_id");
  if (useType !== "diagnostic_adjudication" && !LEARNING_USE_TYPES.has(useType)) {
    throw httpError(400, "INVALID_USE_TYPE", "Unsupported data-use purpose");
  }
  if (!["approved", "revoked"].includes(status)) throw httpError(400, "INVALID_AUTHORIZATION_STATUS", "Unsupported authorization status");
  if (!Number.isInteger(recordVersion) || recordVersion < 1) throw httpError(400, "INVALID_AUTHORIZATION_VERSION", "record_version must be positive");
  if (recordVersion === 1 && (supersedesAuthorizationId !== null || status !== "approved")) {
    throw httpError(400, "INVALID_AUTHORIZATION_CHAIN", "The first authorization version must be approved and cannot supersede another record");
  }
  if (recordVersion > 1) assertUuid(supersedesAuthorizationId, "supersedes_authorization_id");
  if (authorizationChainId !== null) assertUuid(authorizationChainId, "authorization_chain_id");
  if (!["institutional_quality_authority", "research_ethics_approval", "documented_consent", "other_approved_legal_basis"].includes(basisCode)) {
    throw httpError(400, "INVALID_AUTHORIZATION_BASIS", "Unsupported data-use basis code");
  }
  assertRef(legalBasisRef, "legal_basis_ref");
  assertRef(privacyAssessmentRef, "privacy_assessment_ref");
  assertRef(authorityRecordRef, "authority_record_ref");
  assertString(decisionReasonCode, "decision_reason_code", 3, 64);
  if (!/^[a-z][a-z0-9_-]{2,63}$/.test(decisionReasonCode) ||
      (status === "revoked" && !decisionReasonCode.startsWith("revoked_")) ||
      (status === "approved" && decisionReasonCode.startsWith("revoked_"))) {
    throw httpError(400, "INVALID_DECISION_REASON", "Decision reason does not match authorization status");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "clinical.learning.authorization.manage";
  const requestDigest = sha256Canonical({
    patientId, encounterId, sourceOutcomeId, useType, status, authorizationChainId,
    recordVersion, supersedesAuthorizationId, basisCode, legalBasisRef,
    privacyAssessmentRef, authorityRecordRef, decisionReasonCode
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const idem = await beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest);
    if (idem.replayed) return { ...idem.response, replayed: true };

    const chainId = authorizationChainId ?? randomUUID();
    await lockAggregate(client, context.tenantId, context.facilityId, "clinical_data_use_authorization", chainId);
    if (recordVersion > 1) {
      const previous = await client.query(
        "SELECT id, record_version, status, patient_id, encounter_id, source_outcome_id, use_type " +
        "FROM clinical_intelligence.learning_data_use_authorizations " +
        "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND authorization_chain_id = $4 " +
        "ORDER BY record_version DESC LIMIT 1",
        [context.tenantId, context.facilityId, context.purposeCode, chainId]
      );
      if (previous.rowCount !== 1 ||
          previous.rows[0].id !== supersedesAuthorizationId ||
          previous.rows[0].record_version + 1 !== recordVersion ||
          previous.rows[0].patient_id !== patientId ||
          previous.rows[0].encounter_id !== encounterId ||
          previous.rows[0].source_outcome_id !== sourceOutcomeId ||
          previous.rows[0].use_type !== useType ||
          previous.rows[0].status === status) {
        throw httpError(409, "AUTHORIZATION_VERSION_CONFLICT", "Authorization chain changed; reload before appending a new version");
      }
    }

    const authorizationId = randomUUID();
    await client.query(
      "INSERT INTO clinical_intelligence.learning_data_use_authorizations (" +
      "tenant_id, facility_id, purpose_code, id, authorization_chain_id, record_version, supersedes_authorization_id, " +
      "patient_id, encounter_id, source_outcome_id, use_type, status, basis_code, legal_basis_ref, " +
      "privacy_assessment_ref, authority_record_ref, decision_reason_code, created_by_issuer, created_by_subject" +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)",
      [
        context.tenantId, context.facilityId, context.purposeCode, authorizationId, chainId,
        recordVersion, supersedesAuthorizationId, patientId, encounterId, sourceOutcomeId,
        useType, status, basisCode, legalBasisRef, privacyAssessmentRef, authorityRecordRef,
        decisionReasonCode, context.actorIssuer, context.actorSubject
      ]
    );

    await writeAccessEvent(client, context, {
      resourceType: "clinical_learning_authorization", resourceId: authorizationId, correlationId
    });
    const event = await appendClinicalEvent(client, context, {
      aggregateType: "clinical_learning_governance", aggregateId: chainId,
      aggregateVersion: recordVersion,
      eventType: "com.medflow.clinical-intelligence.data-use-authorization-recorded.v1",
      correlationId
    });
    const response = {
      id: authorizationId, authorization_chain_id: chainId, record_version: recordVersion,
      status, purpose_code: context.purposeCode, patient_id: patientId,
      encounter_id: encounterId, source_outcome_id: sourceOutcomeId,
      use_type: useType, event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function createClinicalDiagnosticAdjudication(pool, context, input) {
  assertPermission(context, "clinical.outcome.adjudicate", ["quality", "research"]);
  const p = input ?? {};
  const patientId = p.patientId;
  const encounterId = p.encounterId;
  const sourceOutcomeId = p.sourceOutcomeId;
  const authorizationId = p.dataUseAuthorizationId;
  const diagnosisRef = p.diagnosisRef;
  const verdict = p.verdict;
  const referenceStandard = p.referenceStandard;
  const evidenceRefs = p.evidenceRefs;
  const rationale = p.rationale;
  const expectedOutcomeVersion = p.expectedOutcomeVersion;
  const idempotencyKey = p.idempotencyKey;
  const correlationId = p.correlationId ?? randomUUID();

  assertUuid(patientId, "patient_id");
  assertUuid(encounterId, "encounter_id");
  assertUuid(sourceOutcomeId, "source_outcome_id");
  assertUuid(authorizationId, "data_use_authorization_id");
  assertRef(diagnosisRef, "diagnosis_ref");
  if (!["confirmed_against_reference", "supported_without_definitive_reference", "provisional", "indeterminate", "refuted", "not_verifiable"].includes(verdict)) {
    throw httpError(400, "INVALID_ADJUDICATION_VERDICT", "Unsupported diagnostic adjudication verdict");
  }
  if (!["histopathology", "microbiology", "validated_imaging_criteria", "operative_finding",
        "independent_expert_panel", "longitudinal_follow_up", "predefined_clinical_criteria",
        "administrative_coding_only", "none"].includes(referenceStandard)) {
    throw httpError(400, "INVALID_REFERENCE_STANDARD", "Unsupported diagnostic reference standard");
  }
  assertReferenceArray(evidenceRefs, "evidence_refs", 100, 0);
  assertString(rationale, "rationale", 8, 4000);
  if (["confirmed_against_reference", "refuted"].includes(verdict) &&
      (evidenceRefs.length < 1 || ["administrative_coding_only", "none"].includes(referenceStandard))) {
    throw httpError(400, "REFERENCE_EVIDENCE_REQUIRED", "Confirmed/refuted adjudication requires an acceptable reference standard and evidence");
  }
  if (verdict === "confirmed_against_reference" &&
      !["histopathology", "microbiology", "validated_imaging_criteria", "operative_finding", "independent_expert_panel"].includes(referenceStandard)) {
    throw httpError(400, "DEFINITIVE_REFERENCE_REQUIRED", "Selected reference standard cannot support a reference-confirmed verdict");
  }
  if (referenceStandard === "none" && !["indeterminate", "not_verifiable"].includes(verdict)) {
    throw httpError(400, "INDETERMINATE_REFERENCE_REQUIRED", "No reference standard requires an indeterminate or unverifiable verdict");
  }
  if (!Number.isInteger(expectedOutcomeVersion) || expectedOutcomeVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_OUTCOME_VERSION", "expected_outcome_version must be positive");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "clinical.outcome.adjudicate";
  const requestDigest = sha256Canonical({
    patientId, encounterId, sourceOutcomeId, authorizationId, diagnosisRef,
    verdict, referenceStandard, evidenceRefs, rationale, expectedOutcomeVersion
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const idem = await beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest);
    if (idem.replayed) return { ...idem.response, replayed: true };

    await assertActiveLearningAuthorization(client, context, {
      authorizationId, patientId, encounterId, outcomeId: sourceOutcomeId,
      useType: "diagnostic_adjudication"
    });
    await assertAuthorizedOutcomeVersion(client, context, {
      patientId, encounterId, outcomeId: sourceOutcomeId, expectedOutcomeVersion
    });
    const adjudicationId = randomUUID();
    await client.query(
      "INSERT INTO clinical_intelligence.diagnostic_adjudications (" +
      "tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, source_outcome_id, " +
      "data_use_authorization_id, diagnosis_ref, verdict, reference_standard, evidence_refs, rationale, " +
      "expected_outcome_version, reviewer_issuer, reviewer_subject" +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15, $16)",
      [
        context.tenantId, context.facilityId, context.purposeCode, adjudicationId,
        patientId, encounterId, sourceOutcomeId, authorizationId, diagnosisRef,
        verdict, referenceStandard, JSON.stringify(evidenceRefs), rationale,
        expectedOutcomeVersion, context.actorIssuer, context.actorSubject
      ]
    );

    await writeAccessEvent(client, context, {
      resourceType: "clinical_diagnostic_adjudication", resourceId: adjudicationId, correlationId
    });
    const event = await appendClinicalEvent(client, context, {
      aggregateType: "clinical_learning_governance", aggregateId: adjudicationId,
      aggregateVersion: 1,
      eventType: "com.medflow.clinical-intelligence.diagnostic-adjudication-submitted.v1",
      correlationId
    });
    const response = {
      id: adjudicationId, source_outcome_id: sourceOutcomeId,
      diagnosis_ref: diagnosisRef, verdict, reference_standard: referenceStandard,
      event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function createLearningEligibilityDecision(pool, context, input) {
  assertPermission(context, "clinical.learning.eligibility.evaluate", ["quality", "research"]);
  const p = input ?? {};
  const patientId = p.patientId;
  const encounterId = p.encounterId;
  const sourceOutcomeId = p.sourceOutcomeId;
  const authorizationId = p.dataUseAuthorizationId;
  const expectedOutcomeVersion = p.expectedOutcomeVersion;
  const useType = p.useType;
  const status = p.status;
  const reasonCodes = p.reasonCodes;
  const eligibilityPolicyRef = p.eligibilityPolicyRef;
  const eligibilityPolicyVersion = p.eligibilityPolicyVersion;
  const sourceManifestRef = p.sourceManifestRef;
  const adjudicationRefs = p.diagnosticAdjudicationRefs ?? [];
  const partitionPolicyRef = p.patientLevelPartitionPolicyRef ?? null;
  const labelQuality = p.diagnosticLabelQuality;
  const datasetRecordRef = p.datasetRecordRef ?? null;
  const idempotencyKey = p.idempotencyKey;
  const correlationId = p.correlationId ?? randomUUID();

  assertUuid(patientId, "patient_id");
  assertUuid(encounterId, "encounter_id");
  assertUuid(sourceOutcomeId, "source_outcome_id");
  assertUuid(authorizationId, "data_use_authorization_id");
  if (!Number.isInteger(expectedOutcomeVersion) || expectedOutcomeVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_OUTCOME_VERSION", "expected_outcome_version must be positive");
  }
  if (!LEARNING_USE_TYPES.has(useType)) throw httpError(400, "INVALID_USE_TYPE", "Unsupported learning use type");
  if (!["eligible", "deferred", "ineligible"].includes(status)) throw httpError(400, "INVALID_ELIGIBILITY_STATUS", "Unsupported eligibility status");
  if (!Array.isArray(reasonCodes) || reasonCodes.length < 1 || reasonCodes.length > 30 ||
      reasonCodes.some(code => typeof code !== "string" || !/^[a-z][a-z0-9_-]{2,63}$/.test(code)) ||
      new Set(reasonCodes).size !== reasonCodes.length) {
    throw httpError(400, "INVALID_REASON_CODES", "reason_codes must contain 1-30 unique reason codes");
  }
  assertRef(eligibilityPolicyRef, "eligibility_policy_ref");
  if (!Number.isInteger(eligibilityPolicyVersion) || eligibilityPolicyVersion < 1) {
    throw httpError(400, "INVALID_ELIGIBILITY_POLICY_VERSION", "eligibility_policy_version must be positive");
  }
  assertRef(sourceManifestRef, "source_manifest_ref");
  assertReferenceArray(adjudicationRefs, "diagnostic_adjudication_refs", 50, MODEL_USE_TYPES.has(useType) ? 1 : 0);
  if (!["confirmed_against_reference", "adjudicated_supported", "provisional", "indeterminate", "not_applicable"].includes(labelQuality)) {
    throw httpError(400, "INVALID_DIAGNOSTIC_LABEL_QUALITY", "Unsupported diagnostic label quality");
  }
  if (MODEL_USE_TYPES.has(useType)) {
    assertRef(partitionPolicyRef, "patient_level_partition_policy_ref");
    if (!["confirmed_against_reference", "adjudicated_supported"].includes(labelQuality)) {
      throw httpError(400, "LABEL_QUALITY_INSUFFICIENT", "Predictive model use requires confirmed or adjudicated-supported diagnostic labels");
    }
  }
  if (status === "eligible") assertRef(datasetRecordRef, "dataset_record_ref");
  else if (datasetRecordRef !== null) throw httpError(400, "UNEXPECTED_DATASET_RECORD", "Deferred/ineligible decisions cannot include a dataset record");
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "clinical.learning.eligibility.evaluate";
  const requestDigest = sha256Canonical({
    patientId, encounterId, sourceOutcomeId, authorizationId, expectedOutcomeVersion,
    useType, status, reasonCodes, eligibilityPolicyRef, eligibilityPolicyVersion, sourceManifestRef, adjudicationRefs,
    partitionPolicyRef, labelQuality, datasetRecordRef
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const idem = await beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest);
    if (idem.replayed) return { ...idem.response, replayed: true };

    await assertActiveLearningAuthorization(client, context, {
      authorizationId, patientId, encounterId, outcomeId: sourceOutcomeId, useType
    });
    await assertAuthorizedOutcomeVersion(client, context, {
      patientId, encounterId, outcomeId: sourceOutcomeId, expectedOutcomeVersion
    });

    if (adjudicationRefs.length > 0) {
      const adjudications = await client.query(
        "SELECT id FROM clinical_intelligence.diagnostic_adjudications " +
        "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 " +
        "AND patient_id = $4 AND encounter_id = $5 AND source_outcome_id = $6 AND id = ANY($7::uuid[])",
        [context.tenantId, context.facilityId, context.purposeCode, patientId, encounterId, sourceOutcomeId, adjudicationRefs]
      );
      if (adjudications.rowCount !== adjudicationRefs.length) {
        throw httpError(422, "ADJUDICATION_REFERENCE_MISMATCH", "All adjudications must belong to this patient, encounter and source outcome");
      }
    }

    const decisionId = randomUUID();
    await client.query(
      "INSERT INTO clinical_intelligence.learning_eligibility_decisions (" +
      "tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, source_outcome_id, data_use_authorization_id, " +
      "expected_outcome_version, use_type, status, reason_codes, eligibility_policy_ref, eligibility_policy_version, source_manifest_ref, " +
      "diagnostic_adjudication_refs, patient_level_partition_policy_ref, diagnostic_label_quality, dataset_record_ref, " +
      "evaluated_by_issuer, evaluated_by_subject" +
      ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13, $14, $15, $16::jsonb, $17, $18, $19, $20, $21)",
      [
        context.tenantId, context.facilityId, context.purposeCode, decisionId,
        patientId, encounterId, sourceOutcomeId, authorizationId,
        expectedOutcomeVersion, useType, status, JSON.stringify(reasonCodes), eligibilityPolicyRef,
        eligibilityPolicyVersion, sourceManifestRef, JSON.stringify(adjudicationRefs),
        partitionPolicyRef, labelQuality, datasetRecordRef,
        context.actorIssuer, context.actorSubject
      ]
    );

    await writeAccessEvent(client, context, {
      resourceType: "clinical_learning_eligibility", resourceId: decisionId, correlationId
    });
    const event = await appendClinicalEvent(client, context, {
      aggregateType: "clinical_learning_governance", aggregateId: decisionId,
      aggregateVersion: 1,
      eventType: "com.medflow.clinical-intelligence.learning-eligibility-evaluated.v1",
      correlationId
    });
    const response = {
      id: decisionId, source_outcome_id: sourceOutcomeId, use_type: useType,
      status, reason_codes: reasonCodes, diagnostic_label_quality: labelQuality,
      dataset_record_ref: datasetRecordRef, human_governance_review_required: true,
      event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}


export async function getClinicalAssessmentSnapshot(pool, context, assessmentId, {
  correlationId = randomUUID()
} = {}) {
  assertPermission(context, "clinical.intelligence.assessment.read", ["treatment"]);
  assertUuid(assessmentId, "assessment_id");
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const assessment = await client.query(
      "SELECT id, tenant_id, facility_id, purpose_code, patient_id, encounter_id, " +
      "model_id, model_version, model_artifact_sha256, context_snapshot_ref, context_snapshot_sha256, " +
      "context_as_of, knowledge_package_version, calibration_profile_version, uncertainty_status, " +
      "intended_use_code, " +
      "(SELECT COALESCE(MAX(f.resulting_hypothesis_set_version), a.hypothesis_set_version) " +
      " FROM clinical_intelligence.hypothesis_feedback_events f " +
      " WHERE f.tenant_id = a.tenant_id AND f.facility_id = a.facility_id " +
      " AND f.purpose_code = a.purpose_code AND f.assessment_id = a.id) AS hypothesis_set_version, " +
      "created_at " +
      "FROM clinical_intelligence.assessment_snapshots a " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND id = $3",
      [context.tenantId, context.facilityId, assessmentId]
    );
    if (assessment.rowCount !== 1) {
      throw httpError(404, "ASSESSMENT_NOT_FOUND", "Clinical assessment is not visible in the current scope");
    }
    const hypotheses = await client.query(
      "SELECT hypothesis_id, rank, concept_code, code_system, display, probability, " +
      "probability_status, evidence_refs, created_at " +
      "FROM clinical_intelligence.assessment_hypotheses " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND assessment_id = $3 " +
      "ORDER BY rank",
      [context.tenantId, context.facilityId, assessmentId]
    );
    const feedback = await client.query(
      "SELECT id, hypothesis_id, decision, reason_code, rationale, evidence_refs, clinician_hypothesis, " +
      "expected_hypothesis_set_version, resulting_hypothesis_set_version, recorded_at " +
      "FROM clinical_intelligence.hypothesis_feedback_events " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND assessment_id = $3 " +
      "ORDER BY resulting_hypothesis_set_version",
      [context.tenantId, context.facilityId, assessmentId]
    );
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "clinical_assessment_snapshot",
      resourceId: assessmentId, correlationId
    });
    return {
      ...assessment.rows[0],
      hypotheses: hypotheses.rows,
      physician_feedback: feedback.rows
    };
  });
}

export async function getClinicalOutcome(pool, context, outcomeId, {
  correlationId = randomUUID()
} = {}) {
  assertPermission(context, "clinical.outcome.read", ["treatment"]);
  assertUuid(outcomeId, "outcome_id");
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      "SELECT id, tenant_id, facility_id, purpose_code, patient_id, encounter_id, record_version, " +
      "supersedes_outcome_id, signed_discharge_document_ref, signed_discharge_document_version, " +
      "signed_discharge_document_sha256, diagnostic_resolution, primary_diagnosis, secondary_diagnoses, " +
      "disposition, pending_result_refs, unresolved_items, follow_up_required, follow_up_plan_ref, " +
      "treatment_response_ref, created_at " +
      "FROM clinical_intelligence.outcome_reconciliations " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND id = $3",
      [context.tenantId, context.facilityId, outcomeId]
    );
    if (result.rowCount !== 1) {
      throw httpError(404, "CLINICAL_OUTCOME_NOT_FOUND", "Clinical outcome is not visible in the current scope");
    }
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "clinical_outcome_reconciliation",
      resourceId: outcomeId, correlationId
    });
    return result.rows[0];
  });
}

export async function listLearningEligibilityDecisions(pool, context, outcomeId, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  assertPermission(context, "clinical.learning.eligibility.read", ["quality", "research"]);
  assertUuid(outcomeId, "outcome_id");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      "SELECT id, patient_id, encounter_id, source_outcome_id, data_use_authorization_id, " +
      "expected_outcome_version, use_type, status, reason_codes, eligibility_policy_ref, " +
      "eligibility_policy_version, source_manifest_ref, diagnostic_adjudication_refs, " +
      "patient_level_partition_policy_ref, diagnostic_label_quality, dataset_record_ref, " +
      "human_governance_review_required, evaluated_at " +
      "FROM clinical_intelligence.learning_eligibility_decisions " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND source_outcome_id = $4 " +
      "ORDER BY evaluated_at DESC, id LIMIT $5",
      [context.tenantId, context.facilityId, context.purposeCode, outcomeId, limit]
    );
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "clinical_learning_eligibility",
      resourceId: outcomeId, correlationId
    });
    return result.rows;
  });
}


export async function listClinicalAssessmentsForEncounter(pool, context, encounterId, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  assertPermission(context, "clinical.intelligence.assessment.read", ["treatment"]);
  assertUuid(encounterId, "encounter_id");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      "SELECT a.id, a.patient_id, a.encounter_id, a.model_id, a.model_version, " +
      "a.model_artifact_sha256, a.context_as_of, a.knowledge_package_version, " +
      "a.calibration_profile_version, a.uncertainty_status, a.intended_use_code, " +
      "(SELECT COALESCE(MAX(f.resulting_hypothesis_set_version), a.hypothesis_set_version) " +
      " FROM clinical_intelligence.hypothesis_feedback_events f " +
      " WHERE f.tenant_id = a.tenant_id AND f.facility_id = a.facility_id " +
      " AND f.purpose_code = a.purpose_code AND f.assessment_id = a.id) AS hypothesis_set_version, " +
      "(SELECT count(*)::integer FROM clinical_intelligence.assessment_hypotheses h " +
      " WHERE h.tenant_id = a.tenant_id AND h.facility_id = a.facility_id " +
      " AND h.purpose_code = a.purpose_code AND h.assessment_id = a.id) AS hypothesis_count, " +
      "a.created_at " +
      "FROM clinical_intelligence.assessment_snapshots a " +
      "WHERE a.tenant_id = $1 AND a.facility_id = $2 AND a.purpose_code = 'treatment' " +
      "AND a.encounter_id = $3 ORDER BY a.context_as_of DESC, a.created_at DESC, a.id LIMIT $4",
      [context.tenantId, context.facilityId, encounterId, limit]
    );
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "clinical_assessment_snapshot",
      resourceId: encounterId, correlationId
    });
    return result.rows;
  });
}

export async function getLatestClinicalOutcomeForEncounter(pool, context, encounterId, {
  correlationId = randomUUID()
} = {}) {
  assertPermission(context, "clinical.outcome.read", ["treatment"]);
  assertUuid(encounterId, "encounter_id");
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      "SELECT id, tenant_id, facility_id, purpose_code, patient_id, encounter_id, record_version, " +
      "supersedes_outcome_id, signed_discharge_document_ref, signed_discharge_document_version, " +
      "signed_discharge_document_sha256, diagnostic_resolution, primary_diagnosis, secondary_diagnoses, " +
      "disposition, pending_result_refs, unresolved_items, follow_up_required, follow_up_plan_ref, " +
      "treatment_response_ref, created_at " +
      "FROM clinical_intelligence.outcome_reconciliations " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = 'treatment' AND encounter_id = $3 " +
      "ORDER BY record_version DESC, created_at DESC, id LIMIT 1",
      [context.tenantId, context.facilityId, encounterId]
    );
    if (result.rowCount === 0) return null;
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "clinical_outcome_reconciliation",
      resourceId: result.rows[0].id, correlationId
    });
    return result.rows[0];
  });
}
