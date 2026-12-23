import { createDomainEvent, appendOutboxEvent } from "../integration/domain-events.js";
import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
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

async function beginIdempotentCommand(client, context, commandType, idempotencyKey, requestDigest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type,
       idempotency_key, request_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING
     RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, requestDigest]
  );
  if (inserted.rowCount === 1) return { replayed: false };

  const existing = await client.query(
    `SELECT request_sha256, response_payload
       FROM identity.command_idempotency
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5
      FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestDigest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed idempotency record has no response payload");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishIdempotentCommand(client, context, commandType, idempotencyKey, response) {
  const updated = await client.query(
    `UPDATE identity.command_idempotency SET response_payload = $6::jsonb
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, JSON.stringify(response)]
  );
  if (updated.rowCount !== 1) throw new Error("Idempotency response could not be committed");
}

async function writeAccessEvent(client, context, { action, resourceType, resourceId = null, correlationId }) {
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

export async function listPatients(pool, context, { limit = 100, correlationId = randomUUID() } = {}) {
  if (context.permissionCode !== "patient.read") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Patient read permission is required");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT id, display_reference, identity_state, status, record_version, created_at
         FROM patient_administration.patients
        ORDER BY created_at DESC, id
        LIMIT $1`,
      [limit]
    );
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "patient", correlationId
    });
    return result.rows;
  });
}

export async function createPatient(pool, context, {
  idempotencyKey, correlationId = randomUUID()
}) {
  if (context.permissionCode !== "patient.create") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Patient create permission is required");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "patient.create";
  const displayReference = "PT-" + randomUUID();
  const requestDigest = digest({});
  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, requestDigest
    );
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    if (!context.serviceId) {
      throw httpError(409, "SERVICE_CONTEXT_REQUIRED", "Patient registration requires a verified service context");
    }
    const workforceAssignment = await client.query(
      `SELECT id FROM identity.workforce_assignments
        WHERE tenant_id=$1 AND facility_id=$2 AND service_id=$3
          AND issuer=$4 AND subject=$5 AND authorization_role_code=$6
          AND status='active' AND valid_from<=now()
          AND (valid_until IS NULL OR valid_until>now())
        ORDER BY valid_from DESC LIMIT 1`,
      [context.tenantId, context.facilityId, context.serviceId, context.actorIssuer, context.actorSubject, context.roleCode]
    );
    if (workforceAssignment.rowCount !== 1) {
      throw httpError(403, "WORKFORCE_ASSIGNMENT_REQUIRED", "An active workforce assignment is required to register a patient");
    }
    const initialIntakeAuthority = await client.query(
      `SELECT 1 FROM identity.role_permission_grants
        WHERE tenant_id=$1 AND role_code=$2
          AND permission_code='patient.care_team.initial_intake'
          AND purpose_code='treatment' AND status='active'`,
      [context.tenantId, context.roleCode]
    );
    if (initialIntakeAuthority.rowCount !== 1) {
      throw httpError(
        403,
        "INITIAL_INTAKE_AUTHORITY_REQUIRED",
        "Patient creation requires an explicit initial clinical responsibility grant"
      );
    }
    const patientId = randomUUID();
    try {
      // Do not use INSERT ... RETURNING before the patient access-scope row exists.
      // PostgreSQL applies SELECT RLS to RETURNING; the patient is not visible until scope is committed in this transaction.
      await client.query(
        `INSERT INTO patient_administration.patients (
           tenant_id, id, display_reference, identity_state,
           created_by_issuer, created_by_subject
         ) VALUES ($1, $2, $3, 'unresolved', $4, $5)`,
        [context.tenantId, patientId, displayReference, context.actorIssuer, context.actorSubject]
      );
    } catch (error) {
      if (error.code === "23505") throw httpError(409, "PATIENT_REFERENCE_CONFLICT", "The patient reference already exists in this institution");
      throw error;
    }

    await client.query(
      `INSERT INTO patient_administration.patient_access_scopes (
         tenant_id, patient_id, facility_id, purpose_code,
         granted_by_issuer, granted_by_subject
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [context.tenantId, patientId, context.facilityId, context.purposeCode, context.actorIssuer, context.actorSubject]
    );

    await client.query(
      `INSERT INTO patient_administration.patient_care_team_assignments (
         tenant_id, facility_id, patient_id, service_id, workforce_assignment_id,
         issuer, subject, care_role_code, origin_code, status, valid_from,
         created_by_issuer, created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'initial_intake','initial_registration','active',now(),$6,$7)`,
      [context.tenantId, context.facilityId, patientId, context.serviceId,
        workforceAssignment.rows[0].id, context.actorIssuer, context.actorSubject]
    );

    const inserted = await client.query(
      `SELECT id, display_reference, identity_state, status, record_version, created_at
         FROM patient_administration.patients
        WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, patientId]
    );
    if (inserted.rowCount !== 1) throw new Error("Patient was not visible after its access scope was created");
    const patient = inserted.rows[0];

    const response = { ...patient, tenant_id: context.tenantId };
    await writeAccessEvent(client, context, {
      action: "create", resourceType: "patient", resourceId: patient.id, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "patient",
      aggregateId: patient.id,
      aggregateVersion: patient.record_version,
      eventType: "com.medflow.patient-administration.patient-registered.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);
    const responseWithEvent = { ...response, event_id: event.id };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, responseWithEvent);
    return { ...responseWithEvent, replayed: false };
  });
}

export async function createEncounter(pool, context, {
  patientId, idempotencyKey, correlationId = randomUUID()
}) {
  if (context.permissionCode !== "encounter.create") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Encounter create permission is required");
  }
  if (typeof patientId !== "string" || !UUID_PATTERN.test(patientId)) {
    throw httpError(400, "INVALID_PATIENT_ID", "patient_id must be a UUID");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "encounter.create";
  const requestDigest = digest({ patientId });
  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, requestDigest
    );
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    const patient = await client.query(
      `SELECT id FROM patient_administration.patients
        WHERE tenant_id = $1 AND id = $2`,
      [context.tenantId, patientId]
    );
    if (patient.rowCount !== 1) {
      throw httpError(404, "PATIENT_NOT_FOUND", "Patient reference is not visible in this facility and purpose scope");
    }

    const inserted = await client.query(
      `INSERT INTO patient_administration.encounters (
         tenant_id, facility_id, patient_id, purpose_code,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, patient_id, facility_id, status, purpose_code, record_version, created_at, started_at`,
      [context.tenantId, context.facilityId, patientId, context.purposeCode, context.actorIssuer, context.actorSubject]
    );
    const encounter = { ...inserted.rows[0], tenant_id: context.tenantId };
    await writeAccessEvent(client, context, {
      action: "create", resourceType: "encounter", resourceId: encounter.id, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "encounter",
      aggregateId: encounter.id,
      aggregateVersion: encounter.record_version,
      eventType: "com.medflow.patient-administration.encounter-registered.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);
    const encounterWithEvent = { ...encounter, event_id: event.id };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, encounterWithEvent);
    return { ...encounterWithEvent, replayed: false };
  });
}


const ENCOUNTER_TRANSITIONS = Object.freeze({
  registered: new Set(["in_progress", "cancelled"]),
  in_progress: new Set(["on_hold", "completed", "cancelled"]),
  on_hold: new Set(["in_progress", "cancelled"]),
  completed: new Set(),
  cancelled: new Set()
});

export async function listEncounters(pool, context, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  if (context.permissionCode !== "encounter.read") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Encounter read permission is required");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT id, patient_id, facility_id, status, purpose_code,
              record_version, created_at, started_at, ended_at, updated_at
         FROM patient_administration.encounters
        ORDER BY created_at DESC, id
        LIMIT $1`,
      [limit]
    );
    await writeAccessEvent(client, context, {
      action: "read", resourceType: "encounter", correlationId
    });
    return result.rows;
  });
}

export async function updateEncounter(pool, context, {
  encounterId, status, expectedVersion, idempotencyKey,
  correlationId = randomUUID()
}) {
  if (context.permissionCode !== "encounter.update") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Encounter update permission is required");
  }
  if (typeof encounterId !== "string" || !UUID_PATTERN.test(encounterId)) {
    throw httpError(400, "INVALID_ENCOUNTER_ID", "encounter_id must be a UUID");
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  if (typeof status !== "string" || !Object.hasOwn(ENCOUNTER_TRANSITIONS, status)) {
    throw httpError(400, "INVALID_ENCOUNTER_STATUS", "Unsupported encounter status");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "encounter.update";
  const requestDigest = digest({ encounterId, status, expectedVersion });
  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, requestDigest
    );
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    const current = await client.query(
      `SELECT id, patient_id, facility_id, status, purpose_code,
              record_version, created_at, started_at, ended_at, updated_at
         FROM patient_administration.encounters
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
        FOR UPDATE`,
      [context.tenantId, context.facilityId, encounterId]
    );
    if (current.rowCount !== 1) {
      throw httpError(404, "ENCOUNTER_NOT_FOUND", "Encounter is not visible in this facility and purpose scope");
    }

    const encounter = current.rows[0];
    if (encounter.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Encounter changed; reload it before retrying");
    }
    if (!ENCOUNTER_TRANSITIONS[encounter.status].has(status)) {
      throw httpError(409, "INVALID_STATE_TRANSITION", "The requested encounter transition is not permitted");
    }
    if (status === "completed" || status === "cancelled") {
      const activeBed = await client.query(
        `SELECT id FROM patient_administration.bed_assignments
          WHERE tenant_id = $1 AND facility_id = $2 AND encounter_id = $3
            AND released_at IS NULL LIMIT 1`,
        [context.tenantId, context.facilityId, encounterId]
      );
      if (activeBed.rowCount > 0) {
        throw httpError(409, "ACTIVE_BED_ASSIGNMENT", "Release the active bed assignment before closing the encounter");
      }
    }

    const updated = await client.query(
      `UPDATE patient_administration.encounters
          SET status = $4,
              record_version = record_version + 1,
              ended_at = CASE WHEN $4 IN ('completed', 'cancelled') THEN now() ELSE NULL END,
              updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
          AND record_version = $5
        RETURNING id, patient_id, facility_id, status, purpose_code,
                  record_version, created_at, started_at, ended_at, updated_at`,
      [context.tenantId, context.facilityId, encounterId, status, expectedVersion]
    );
    if (updated.rowCount !== 1) {
      throw httpError(409, "VERSION_CONFLICT", "Encounter changed; reload it before retrying");
    }

    const result = { ...updated.rows[0], tenant_id: context.tenantId };
    await writeAccessEvent(client, context, {
      action: "update", resourceType: "encounter",
      resourceId: result.id, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "encounter",
      aggregateId: result.id,
      aggregateVersion: result.record_version,
      eventType: "com.medflow.patient-administration.encounter-status-changed.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);
    const response = { ...result, event_id: event.id };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}
