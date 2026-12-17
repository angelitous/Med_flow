import { createDomainEvent, appendOutboxEvent } from "../integration/domain-events.js";
import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import {
  assertIdentifierReasonCode,
  fingerprintIdentifier,
  identityHttpError,
  validateIdentifierInput
} from "./identifier-tokenization.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const COMMAND_MATCH = "patient.identity.match";
const COMMAND_ADJUDICATE = "patient.identity.adjudicate";

function assertUuid(value, field) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw identityHttpError(400, "INVALID_IDENTIFIER", field + " must be a UUID");
  }
}
function assertCommandHeaders(idempotencyKey, correlationId) {
  if (typeof idempotencyKey !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    throw identityHttpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
  assertUuid(correlationId, "correlation_id");
}
function requestDigest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function beginCommand(client, context, commandType, idempotencyKey, digest) {
  const inserted = await client.query(
    "INSERT INTO identity.command_idempotency (tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256) " +
    "VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING idempotency_key",
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, digest]
  );
  if (inserted.rowCount === 1) return { replayed: false };
  const existing = await client.query(
    "SELECT request_sha256, response_payload FROM identity.command_idempotency " +
    "WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3 " +
    "AND command_type = $4 AND idempotency_key = $5 FOR UPDATE",
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Identity command idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed identity command has no response payload");
  return { replayed: true, response: existing.rows[0].response_payload };
}
async function finishCommand(client, context, commandType, idempotencyKey, response) {
  const result = await client.query(
    "UPDATE identity.command_idempotency SET response_payload = $6::jsonb " +
    "WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3 " +
    "AND command_type = $4 AND idempotency_key = $5",
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Identity idempotency response could not be committed");
}
async function writeAudit(client, context, { action, patientId, correlationId }) {
  await client.query(
    "INSERT INTO audit.access_events (tenant_id, facility_id, actor_issuer, actor_subject, purpose_code, " +
    "permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id) " +
    "VALUES ($1, $2, $3, $4, $5, $6, $7, 'patient', $8, 'allowed', $9, $10)",
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, patientId,
      context.policyVersion, correlationId
    ]
  );
}
async function advancePatientVersion(client, context, patientId, currentVersion) {
  const updated = await client.query(
    "UPDATE patient_administration.patients SET record_version = record_version + 1 " +
    "WHERE tenant_id = $1 AND id = $2 AND record_version = $3 RETURNING record_version",
    [context.tenantId, patientId, currentVersion]
  );
  if (updated.rowCount !== 1) {
    throw identityHttpError(409, "PATIENT_VERSION_CONFLICT", "Patient changed; reload the identity workspace before retrying");
  }
  return updated.rows[0].record_version;
}
function createPatientIdentityEvent(context, patientId, version, eventType, correlationId) {
  return createDomainEvent(context, {
    aggregateType: "patient", aggregateId: patientId,
    aggregateVersion: version, eventType, correlationId
  });
}

export async function createIdentityMatchCase(pool, context, {
  patientId, identifierSystem, identifierType, identifierValue, sourceRecordRef,
  expectedVersion, idempotencyKey, correlationId = randomUUID(), keyring
}) {
  if (context.permissionCode !== COMMAND_MATCH) {
    throw identityHttpError(403, "AUTHORIZATION_DENIED", "Patient identity match permission is required");
  }
  assertUuid(patientId, "patient_id");
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw identityHttpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertCommandHeaders(idempotencyKey, correlationId);
  const input = validateIdentifierInput({ identifierSystem, identifierType, identifierValue, sourceRecordRef });
  const fingerprint = fingerprintIdentifier({
    tenantId: context.tenantId,
    identifierSystem: input.identifierSystem,
    identifierType: input.identifierType,
    normalizedValue: input.normalizedValue
  }, keyring);
  const digest = requestDigest({
    patientId, identifierSystem: input.identifierSystem,
    identifierType: input.identifierType,
    identifierHmac: fingerprint.active.identifierHmac,
    keyVersion: fingerprint.active.keyVersion,
    sourceRecordRef: input.sourceRecordRef, expectedVersion
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, COMMAND_MATCH, idempotencyKey, digest);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    const patientResult = await client.query(
      "SELECT id, display_reference, identity_state, status, record_version " +
      "FROM patient_administration.patients WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
      [context.tenantId, patientId]
    );
    if (patientResult.rowCount !== 1 || patientResult.rows[0].status !== "active") {
      throw identityHttpError(404, "PATIENT_NOT_FOUND", "Patient is not visible in this facility and purpose scope");
    }
    const patient = patientResult.rows[0];
    if (patient.record_version !== expectedVersion) {
      throw identityHttpError(409, "PATIENT_VERSION_CONFLICT", "Patient changed; reload the identity workspace before retrying");
    }

    const versions = fingerprint.fingerprints.map(item => item.keyVersion);
    const hashes = fingerprint.fingerprints.map(item => item.identifierHmac);
    const existing = await client.query(
      "SELECT DISTINCT patient_id FROM patient_administration.external_identifiers " +
      "WHERE tenant_id = $1 AND identifier_system = $2 AND identifier_type = $3 " +
      "AND (key_version, identifier_hmac) IN (" +
      "SELECT pairs.key_version, pairs.identifier_hmac " +
      "FROM unnest($4::text[], $5::text[]) AS pairs(key_version, identifier_hmac)) " +
      "ORDER BY patient_id",
      [context.tenantId, input.identifierSystem, input.identifierType, versions, hashes]
    );
    const matchedPatientIds = existing.rows.map(row => row.patient_id);
    const samePatient = matchedPatientIds.length === 1 && matchedPatientIds[0] === patientId;
    if (samePatient) {
      const response = {
        outcome: "already_linked", case_id: null, patient_id: patientId,
        patient_reference: patient.display_reference, match_state: "same_patient",
        status: "already_linked", patient_record_version: patient.record_version
      };
      await writeAudit(client, context, { action: "read", patientId, correlationId });
      await finishCommand(client, context, COMMAND_MATCH, idempotencyKey, response);
      return { ...response, replayed: false };
    }

    let matchState = "unmatched";
    let matchedPatientId = null;
    let caseStatus = "pending";
    if (matchedPatientIds.length === 1) {
      matchState = "other_patient";
      matchedPatientId = matchedPatientIds[0];
      caseStatus = "conflict";
    } else if (matchedPatientIds.length > 1) {
      matchState = "multiple_patients";
      caseStatus = "conflict";
    }

    let inserted;
    try {
      inserted = await client.query(
        "INSERT INTO patient_administration.identity_match_cases (" +
        "tenant_id, facility_id, purpose_code, patient_id, matched_patient_id, " +
        "identifier_system, identifier_type, identifier_hmac, key_version, source_record_ref, " +
        "match_state, status, record_version, created_by_issuer, created_by_subject) " +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1, $13, $14) " +
        "RETURNING id, match_state, status, record_version, created_at",
        [
          context.tenantId, context.facilityId, context.purposeCode, patientId,
          matchedPatientId, input.identifierSystem, input.identifierType,
          fingerprint.active.identifierHmac, fingerprint.active.keyVersion,
          input.sourceRecordRef, matchState, caseStatus, context.actorIssuer, context.actorSubject
        ]
      );
    } catch (error) {
      if (error.code === "23505") {
        throw identityHttpError(409, "IDENTITY_CASE_ALREADY_OPEN", "An open identity case already exists for this patient and identifier");
      }
      throw error;
    }
    const identityCase = inserted.rows[0];
    const patientVersion = await advancePatientVersion(client, context, patientId, expectedVersion);
    await writeAudit(client, context, { action: "create", patientId, correlationId });
    const event = createPatientIdentityEvent(
      context, patientId, patientVersion,
      "com.medflow.patient-administration.identity-match-candidate-created.v1",
      correlationId
    );
    await appendOutboxEvent(client, context, event);

    const response = {
      outcome: caseStatus === "conflict" ? "human_review_required" : "candidate_created",
      case_id: identityCase.id, patient_id: patientId,
      patient_reference: patient.display_reference, matched_patient_id: matchedPatientId,
      match_state: identityCase.match_state, status: identityCase.status,
      record_version: identityCase.record_version,
      patient_record_version: patientVersion,
      source_record_ref: input.sourceRecordRef, event_id: event.id
    };
    await finishCommand(client, context, COMMAND_MATCH, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function listIdentityMatchCases(pool, context, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  if (context.permissionCode !== COMMAND_ADJUDICATE) {
    throw identityHttpError(403, "AUTHORIZATION_DENIED", "Patient identity adjudication permission is required");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw identityHttpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertUuid(correlationId, "correlation_id");
  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      "SELECT c.id AS case_id, c.patient_id, p.display_reference AS patient_reference, " +
      "c.matched_patient_id, matched.display_reference AS matched_patient_reference, " +
      "c.identifier_system, c.identifier_type, c.source_record_ref, c.match_state, " +
      "c.status, c.record_version, c.created_at " +
      "FROM patient_administration.identity_match_cases c " +
      "JOIN patient_administration.patients p ON p.tenant_id = c.tenant_id AND p.id = c.patient_id " +
      "LEFT JOIN patient_administration.patients matched ON matched.tenant_id = c.tenant_id AND matched.id = c.matched_patient_id " +
      "WHERE c.tenant_id = $1 AND c.facility_id = $2 AND c.purpose_code = $3 " +
      "ORDER BY CASE WHEN c.status = 'conflict' THEN 0 WHEN c.status = 'pending' THEN 1 ELSE 2 END, c.created_at, c.id " +
      "LIMIT $4",
      [context.tenantId, context.facilityId, context.purposeCode, limit]
    );
    await client.query(
      "INSERT INTO audit.access_events (tenant_id, facility_id, actor_issuer, actor_subject, purpose_code, " +
      "permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id) " +
      "VALUES ($1, $2, $3, $4, $5, $6, 'read', 'authorization', NULL, 'allowed', $7, $8)",
      [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
        context.purposeCode, context.permissionCode, context.policyVersion, correlationId]
    );
    return result.rows;
  });
}

export async function getIdentityMatchCase(pool, context, {
  caseId, correlationId = randomUUID()
} = {}) {
  if (context.permissionCode !== COMMAND_ADJUDICATE) {
    throw identityHttpError(403, "AUTHORIZATION_DENIED", "Patient identity adjudication permission is required");
  }
  assertUuid(caseId, "case_id");
  assertUuid(correlationId, "correlation_id");

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      "SELECT c.id AS case_id, p.display_reference AS patient_reference, " +
      "matched.display_reference AS matched_patient_reference, " +
      "c.identifier_system, c.identifier_type, c.source_record_ref, c.match_state, " +
      "c.status, c.record_version, c.created_at, c.reviewed_at, c.reason_code, " +
      "proposer.display_name AS proposer_label " +
      "FROM patient_administration.identity_match_cases c " +
      "JOIN patient_administration.patients p ON p.tenant_id = c.tenant_id AND p.id = c.patient_id " +
      "LEFT JOIN patient_administration.patients matched ON matched.tenant_id = c.tenant_id AND matched.id = c.matched_patient_id " +
      "LEFT JOIN identity.principals proposer ON proposer.issuer = c.created_by_issuer AND proposer.subject = c.created_by_subject " +
      "WHERE c.tenant_id = $1 AND c.facility_id = $2 AND c.purpose_code = $3 AND c.id = $4",
      [context.tenantId, context.facilityId, context.purposeCode, caseId]
    );
    if (result.rowCount !== 1) {
      throw identityHttpError(404, "IDENTITY_CASE_NOT_FOUND", "Identity match case is not visible in this facility and purpose scope");
    }
    const history = await client.query(
      "SELECT d.id, d.case_version, d.decision, d.reason_code, d.decided_at, " +
      "COALESCE(NULLIF(reviewer.display_name, ''), d.decided_by_subject) AS reviewer_label " +
      "FROM patient_administration.identity_match_decisions d " +
      "LEFT JOIN identity.principals reviewer ON reviewer.issuer = d.decided_by_issuer AND reviewer.subject = d.decided_by_subject " +
      "WHERE d.tenant_id = $1 AND d.case_id = $2 ORDER BY d.case_version ASC",
      [context.tenantId, caseId]
    );
    await client.query(
      "INSERT INTO audit.access_events (tenant_id, facility_id, actor_issuer, actor_subject, purpose_code, " +
      "permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id) " +
      "VALUES ($1, $2, $3, $4, $5, $6, 'read', 'identity_match_case', $7, 'allowed', $8, $9)",
      [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
        context.purposeCode, context.permissionCode, caseId, context.policyVersion, correlationId]
    );
    return {
      case: result.rows[0],
      decisions: history.rows.map(item => ({
        ...item,
        evidence_ref: item.decision === "accept_identifier"
          ? `urn:medflow:evidence:identity-decision:${caseId}:${item.id}`
          : null
      }))
    };
  });
}

export async function adjudicateIdentityMatchCase(pool, context, {
  caseId, decision, expectedVersion, reasonCode, idempotencyKey,
  correlationId = randomUUID()
}) {
  if (context.permissionCode !== COMMAND_ADJUDICATE) {
    throw identityHttpError(403, "AUTHORIZATION_DENIED", "Patient identity adjudication permission is required");
  }
  assertUuid(caseId, "case_id");
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw identityHttpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  if (!["accept_identifier", "reject_candidate", "escalate_conflict"].includes(decision)) {
    throw identityHttpError(400, "INVALID_IDENTITY_DECISION", "Unsupported identity adjudication decision");
  }
  assertIdentifierReasonCode(reasonCode);
  assertCommandHeaders(idempotencyKey, correlationId);
  const digest = requestDigest({ caseId, decision, expectedVersion, reasonCode });

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, COMMAND_ADJUDICATE, idempotencyKey, digest);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    // Read under SELECT RLS first so the proposer can receive an explicit self-review denial.
    // FOR UPDATE also requires UPDATE USING, whose policy deliberately hides a proposer's own case.
    const visible = await client.query(
      "SELECT id, patient_id, created_by_issuer, created_by_subject " +
      "FROM patient_administration.identity_match_cases " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4",
      [context.tenantId, context.facilityId, context.purposeCode, caseId]
    );
    if (visible.rowCount !== 1) {
      throw identityHttpError(404, "IDENTITY_CASE_NOT_FOUND", "Identity match case is not visible in this facility and purpose scope");
    }
    if (visible.rows[0].created_by_issuer === context.actorIssuer &&
        visible.rows[0].created_by_subject === context.actorSubject) {
      throw identityHttpError(409, "SELF_ADJUDICATION_FORBIDDEN", "The proposer cannot adjudicate their own identity match case");
    }

    // Only a distinct reviewer reaches the locking read; the version is rechecked after acquiring the lock.
    const current = await client.query(
      "SELECT id, patient_id, identifier_system, identifier_type, identifier_hmac, key_version, " +
      "source_record_ref, match_state, status, record_version, created_by_issuer, created_by_subject " +
      "FROM patient_administration.identity_match_cases " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4 FOR UPDATE",
      [context.tenantId, context.facilityId, context.purposeCode, caseId]
    );
    if (current.rowCount !== 1) {
      throw identityHttpError(404, "IDENTITY_CASE_NOT_FOUND", "Identity match case is not visible in this facility and purpose scope");
    }
    const identityCase = current.rows[0];
    if (identityCase.record_version !== expectedVersion) {
      throw identityHttpError(409, "IDENTITY_CASE_VERSION_CONFLICT", "Identity case changed; reload it before adjudication");
    }
    if (!["pending", "conflict"].includes(identityCase.status)) {
      throw identityHttpError(409, "IDENTITY_CASE_ALREADY_DECIDED", "Identity match case is already terminal");
    }
    if (decision === "accept_identifier" && (identityCase.status !== "pending" || identityCase.match_state !== "unmatched")) {
      throw identityHttpError(409, "IDENTIFIER_CONFLICT_REQUIRES_ESCALATION", "A matched or conflicting identifier cannot be linked to another patient");
    }
    if (decision === "escalate_conflict" && identityCase.status !== "conflict") {
      throw identityHttpError(409, "IDENTITY_CASE_NOT_CONFLICTED", "Only a conflicting case can be escalated");
    }

    const patientResult = await client.query(
      "SELECT id, record_version FROM patient_administration.patients " +
      "WHERE tenant_id = $1 AND id = $2 FOR UPDATE",
      [context.tenantId, identityCase.patient_id]
    );
    if (patientResult.rowCount !== 1) {
      throw identityHttpError(404, "PATIENT_NOT_FOUND", "Patient is not visible in this facility and purpose scope");
    }
    const patientVersionBefore = patientResult.rows[0].record_version;

    if (decision === "accept_identifier") {
      try {
        await client.query(
          "INSERT INTO patient_administration.external_identifiers (" +
          "tenant_id, patient_id, identifier_system, identifier_type, identifier_hmac, key_version, " +
          "source_record_ref, verified_by_issuer, verified_by_subject) " +
          "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
          [
            context.tenantId, identityCase.patient_id,
            identityCase.identifier_system, identityCase.identifier_type,
            identityCase.identifier_hmac, identityCase.key_version,
            identityCase.source_record_ref, context.actorIssuer, context.actorSubject
          ]
        );
      } catch (error) {
        if (error.code === "23505") {
          throw identityHttpError(409, "IDENTIFIER_ALREADY_LINKED", "This external identifier is already linked in the institution; escalate the identity case");
        }
        throw error;
      }
    }

    const nextStatus = decision === "accept_identifier" ? "accepted"
      : decision === "reject_candidate" ? "rejected" : "escalated";
    const nextCaseVersion = expectedVersion + 1;
    await client.query(
      "INSERT INTO patient_administration.identity_match_decisions (" +
      "tenant_id, case_id, case_version, decision, reason_code, decided_by_issuer, decided_by_subject) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7)",
      [
        context.tenantId, caseId, nextCaseVersion, decision, reasonCode,
        context.actorIssuer, context.actorSubject
      ]
    );

    const updated = await client.query(
      "UPDATE patient_administration.identity_match_cases " +
      "SET status = $5, record_version = record_version + 1, reviewed_by_issuer = $6, " +
      "reviewed_by_subject = $7, reviewed_at = now(), reason_code = $8 " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 " +
      "AND id = $4 AND record_version = $9 " +
      "RETURNING id, patient_id, match_state, status, record_version, reviewed_at, reason_code",
      [
        context.tenantId, context.facilityId, context.purposeCode, caseId,
        nextStatus, context.actorIssuer, context.actorSubject, reasonCode, expectedVersion
      ]
    );
    if (updated.rowCount !== 1) {
      throw identityHttpError(409, "IDENTITY_CASE_VERSION_CONFLICT", "Identity case changed during adjudication");
    }

    const patientVersion = await advancePatientVersion(
      client, context, identityCase.patient_id, patientVersionBefore
    );
    await writeAudit(client, context, { action: "update", patientId: identityCase.patient_id, correlationId });
    const event = createPatientIdentityEvent(
      context, identityCase.patient_id, patientVersion,
      "com.medflow.patient-administration.identity-match-case-adjudicated.v1",
      correlationId
    );
    await appendOutboxEvent(client, context, event);

    const response = {
      case_id: updated.rows[0].id, patient_id: updated.rows[0].patient_id,
      match_state: updated.rows[0].match_state, status: updated.rows[0].status,
      record_version: updated.rows[0].record_version,
      patient_record_version: patientVersion, decision,
      reason_code: reasonCode, event_id: event.id
    };
    await finishCommand(client, context, COMMAND_ADJUDICATE, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}
