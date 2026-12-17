import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { createDomainEvent, appendOutboxEvent } from "../integration/domain-events.js";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertCommandContext(context, permissionCode) {
  if (context.permissionCode !== permissionCode) {
    throw httpError(403, "AUTHORIZATION_DENIED", `${permissionCode} permission is required`);
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(value)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}

function assertCorrelationId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw httpError(400, "INVALID_CORRELATION_ID", "A valid correlation identifier is required");
  }
}

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function beginIdempotentCommand(client, context, commandType, key, requestDigest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, requestDigest]
  );
  if (inserted.rowCount === 1) return { replayed: false };

  const existing = await client.query(
    `SELECT request_sha256, response_payload
       FROM identity.command_idempotency
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5
      FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key]
  );
  if (existing.rowCount !== 1) throw new Error("Idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestDigest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed idempotency record has no response payload");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishIdempotentCommand(client, context, commandType, key, response) {
  const result = await client.query(
    `UPDATE identity.command_idempotency SET response_payload = $6::jsonb
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Idempotency response could not be committed");
}

async function writeAccessEvent(client, context, { action, resourceType, resourceId, correlationId }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome,
       policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'allowed', $10, $11)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType,
      resourceId, context.policyVersion, correlationId
    ]
  );
}

function eventForImport(context, importId, version, eventType, correlationId) {
  return createDomainEvent(context, {
    aggregateType: "capture_import",
    aggregateId: importId,
    aggregateVersion: version,
    eventType,
    correlationId
  });
}

async function getImportRecord(client, context, importId, { forUpdate = false } = {}) {
  const result = await client.query(
    `SELECT id, patient_id, encounter_id, source_system, source_record_id,
            source_record_version, source_observed_at, synthetic_only,
            review_state, record_version, created_at, updated_at
       FROM capture.intake_imports
      WHERE tenant_id = $1 AND facility_id = $2 AND id = $3${forUpdate ? " FOR UPDATE" : ""}`,
    [context.tenantId, context.facilityId, importId]
  );
  if (result.rowCount !== 1) {
    throw httpError(404, "INTAKE_IMPORT_NOT_FOUND", "Intake import is not visible in this facility and purpose scope");
  }
  return result.rows[0];
}

async function getCandidateRows(client, context, importId) {
  const result = await client.query(
    `SELECT import_id, field_key, candidate_value, source_system, source_record_id,
            source_record_version, source_observed_at, comparison_status,
            review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at
       FROM capture.intake_candidates
      WHERE tenant_id = $1 AND facility_id = $2 AND import_id = $3
      ORDER BY field_key`,
    [context.tenantId, context.facilityId, importId]
  );
  return result.rows.map(row => ({
    field: row.field_key,
    candidate_value: row.candidate_value,
    comparison_status: row.comparison_status,
    review_status: row.review_status,
    provenance: {
      source_system: row.source_system,
      source_record_id: row.source_record_id,
      source_record_version: row.source_record_version,
      observed_at: row.source_observed_at
    },
    reviewed_by: row.reviewed_by_issuer
      ? { issuer: row.reviewed_by_issuer, subject: row.reviewed_by_subject }
      : null,
    reviewed_at: row.reviewed_at,
    evidence_ref: row.review_status === "accepted"
      ? `urn:medflow:evidence:capture-field:${row.import_id}:${row.field_key}`
      : null
  }));
}

export async function createPersistedIntakeImport(pool, context, command, {
  idempotencyKey, correlationId = randomUUID()
} = {}) {
  assertCommandContext(context, "capture.import.create");
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const commandType = "capture.import.create";
  const requestDigest = digest(command);
  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    const patient = await client.query(
      `SELECT id FROM patient_administration.patients
        WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, command.patient_id]
    );
    if (patient.rowCount !== 1) {
      throw httpError(404, "PATIENT_NOT_FOUND", "Patient reference is not visible in this facility and purpose scope");
    }

    if (command.encounter_id) {
      const encounter = await client.query(
        `SELECT id FROM patient_administration.encounters
          WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 AND patient_id = $4`,
        [context.tenantId, context.facilityId, command.encounter_id, command.patient_id]
      );
      if (encounter.rowCount !== 1) {
        throw httpError(404, "ENCOUNTER_NOT_FOUND", "Encounter is not visible for the selected patient in this facility");
      }
    }

    const firstSource = Object.values(command.fields)[0].source;
    const inserted = await client.query(
      `INSERT INTO capture.intake_imports (
         tenant_id, facility_id, patient_id, encounter_id, purpose_code,
         source_system, source_record_id, source_record_version, source_observed_at,
         synthetic_only, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true, $10, $11)
       RETURNING id, patient_id, encounter_id, review_state, record_version, created_at`,
      [
        context.tenantId, context.facilityId, command.patient_id, command.encounter_id,
        context.purposeCode, firstSource.system, firstSource.record_id, firstSource.version,
        firstSource.observed_at, context.actorIssuer, context.actorSubject
      ]
    );
    const intakeImport = inserted.rows[0];

    for (const [fieldKey, candidate] of Object.entries(command.fields)) {
      await client.query(
        `INSERT INTO capture.intake_candidates (
           tenant_id, facility_id, import_id, field_key, candidate_value,
           source_system, source_record_id, source_record_version, source_observed_at
         ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)`,
        [
          context.tenantId, context.facilityId, intakeImport.id, fieldKey,
          JSON.stringify(candidate.value), candidate.source.system,
          candidate.source.record_id, candidate.source.version, candidate.source.observed_at
        ]
      );
    }

    await writeAccessEvent(client, context, {
      action: "create", resourceType: "capture_import",
      resourceId: intakeImport.id, correlationId
    });
    const event = eventForImport(
      context, intakeImport.id, intakeImport.record_version,
      "com.medflow.capture.intake-import-created.v1", correlationId
    );
    await appendOutboxEvent(client, context, event);

    // Keep idempotency payload free of candidate values; clients retrieve them through the authorized read route.
    const response = {
      id: intakeImport.id,
      patient_id: intakeImport.patient_id,
      encounter_id: intakeImport.encounter_id,
      review_state: intakeImport.review_state,
      record_version: intakeImport.record_version,
      field_count: Object.keys(command.fields).length,
      event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function getPersistedIntakeImport(pool, context, importId, {
  correlationId = randomUUID()
} = {}) {
  assertCommandContext(context, "capture.import.read");
  if (!UUID_PATTERN.test(importId || "")) throw httpError(400, "INVALID_IMPORT_ID", "import_id must be a UUID");
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const intakeImport = await getImportRecord(client, context, importId);
    const fields = await getCandidateRows(client, context, importId);
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "capture_import",
      resourceId: importId, correlationId
    });
    return { ...intakeImport, fields };
  });
}

export async function reviewPersistedIntakeCandidate(pool, context, {
  importId, fieldKey, reviewStatus, expectedVersion, idempotencyKey,
  correlationId = randomUUID()
}) {
  assertCommandContext(context, "capture.import.review");
  if (!UUID_PATTERN.test(importId || "")) throw httpError(400, "INVALID_IMPORT_ID", "import_id must be a UUID");
  if (!["name", "age", "sex", "encounter", "service"].includes(fieldKey)) {
    throw httpError(400, "INVALID_CANDIDATE_FIELD", "Unsupported candidate field");
  }
  if (!["accepted", "rejected"].includes(reviewStatus)) {
    throw httpError(400, "INVALID_REVIEW_STATUS", "Review status must be accepted or rejected");
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "capture.import.review";
  const request = { importId, fieldKey, reviewStatus, expectedVersion };
  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, digest(request)
    );
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    const intakeImport = await getImportRecord(client, context, importId, { forUpdate: true });
    if (intakeImport.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Intake import changed; refresh it before reviewing another field");
    }
    if (intakeImport.review_state === "reviewed") {
      throw httpError(409, "INTAKE_IMPORT_ALREADY_REVIEWED", "All candidates in this import have already been reviewed");
    }

    const candidate = await client.query(
      `SELECT field_key, review_status FROM capture.intake_candidates
        WHERE tenant_id = $1 AND facility_id = $2 AND import_id = $3 AND field_key = $4
        FOR UPDATE`,
      [context.tenantId, context.facilityId, importId, fieldKey]
    );
    if (candidate.rowCount !== 1) {
      throw httpError(404, "INTAKE_CANDIDATE_NOT_FOUND", "Candidate field was not found in this import");
    }
    if (candidate.rows[0].review_status !== "candidate") {
      throw httpError(409, "INTAKE_CANDIDATE_ALREADY_REVIEWED", "Candidate field has already been reviewed");
    }

    await client.query(
      `UPDATE capture.intake_candidates
          SET review_status = $5, reviewed_by_issuer = $6,
              reviewed_by_subject = $7, reviewed_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND import_id = $3 AND field_key = $4`,
      [
        context.tenantId, context.facilityId, importId, fieldKey,
        reviewStatus, context.actorIssuer, context.actorSubject
      ]
    );

    const remaining = await client.query(
      `SELECT count(*)::int AS count
         FROM capture.intake_candidates
        WHERE tenant_id = $1 AND facility_id = $2 AND import_id = $3 AND review_status = 'candidate'`,
      [context.tenantId, context.facilityId, importId]
    );
    const reviewState = remaining.rows[0].count === 0
      ? "reviewed"
      : "partially_reviewed";
    const versionUpdate = await client.query(
      `UPDATE capture.intake_imports
          SET review_state = $4, record_version = record_version + 1, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 AND record_version = $5
        RETURNING record_version, review_state, updated_at`,
      [context.tenantId, context.facilityId, importId, reviewState, expectedVersion]
    );
    if (versionUpdate.rowCount !== 1) {
      throw httpError(409, "VERSION_CONFLICT", "Intake import changed; refresh it before reviewing another field");
    }

    await writeAccessEvent(client, context, {
      action: "update", resourceType: "capture_import",
      resourceId: importId, correlationId
    });
    const event = eventForImport(
      context, importId, versionUpdate.rows[0].record_version,
      "com.medflow.capture.intake-candidate-reviewed.v1", correlationId
    );
    await appendOutboxEvent(client, context, event);

    const response = {
      import_id: importId,
      field: fieldKey,
      review_status: reviewStatus,
      review_state: versionUpdate.rows[0].review_state,
      record_version: versionUpdate.rows[0].record_version,
      updated_at: versionUpdate.rows[0].updated_at,
      event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}
