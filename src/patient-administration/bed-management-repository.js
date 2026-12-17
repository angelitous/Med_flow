import { createDomainEvent, appendOutboxEvent } from "../integration/domain-events.js";
import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}
function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function assertUuid(value, code, field) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw httpError(400, code, field + " must be a UUID");
  }
}
function assertCommandHeaders(idempotencyKey, correlationId) {
  if (typeof idempotencyKey !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
  assertUuid(correlationId, "INVALID_CORRELATION_ID", "correlation_id");
}
async function beginCommand(client, context, idempotencyKey, requestDigest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1, $2, $3, 'bed.assign', $4, $5)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, idempotencyKey, requestDigest]
  );
  if (inserted.rowCount === 1) return { replayed: false };
  const existing = await client.query(
    `SELECT request_sha256, response_payload FROM identity.command_idempotency
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = 'bed.assign' AND idempotency_key = $4 FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestDigest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed idempotency record has no response payload");
  return { replayed: true, response: existing.rows[0].response_payload };
}
async function finishCommand(client, context, idempotencyKey, response) {
  const result = await client.query(
    `UPDATE identity.command_idempotency SET response_payload = $5::jsonb
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = 'bed.assign' AND idempotency_key = $4`,
    [context.tenantId, context.actorIssuer, context.actorSubject, idempotencyKey, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Idempotency response could not be committed");
}
async function writeAudit(client, context, { action, resourceType, resourceId, correlationId }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'allowed', $10, $11)`,
    [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      context.policyVersion, correlationId]
  );
}

export async function listBeds(pool, context, { limit = 100, correlationId = randomUUID() } = {}) {
  if (context.permissionCode !== "bed.read") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Bed read permission is required");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertUuid(correlationId, "INVALID_CORRELATION_ID", "correlation_id");
  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT b.id AS bed_id, b.code AS bed_code, b.operational_status,
              b.record_version, u.id AS unit_id, u.code AS unit_code, u.name AS unit_name,
              r.id AS room_id, r.code AS room_code, r.name AS room_name,
              active.id AS assignment_id, active.encounter_id,
              active.assigned_at,
              CASE WHEN active.id IS NULL THEN 'unoccupied' ELSE 'occupied' END AS occupancy_status
         FROM patient_administration.beds b
         JOIN patient_administration.rooms r
           ON r.tenant_id = b.tenant_id AND r.facility_id = b.facility_id AND r.id = b.room_id
         JOIN patient_administration.hospital_units u
           ON u.tenant_id = r.tenant_id AND u.facility_id = r.facility_id AND u.id = r.unit_id
         LEFT JOIN patient_administration.bed_assignments active
           ON active.tenant_id = b.tenant_id AND active.facility_id = b.facility_id
          AND active.bed_id = b.id AND active.released_at IS NULL
        WHERE b.tenant_id = $1 AND b.facility_id = $2
        ORDER BY u.code, r.code, b.code LIMIT $3`,
      [context.tenantId, context.facilityId, limit]
    );
    await writeAudit(client, context, {
      action: "read", resourceType: "bed", resourceId: null, correlationId
    });
    return result.rows;
  });
}

/**
 * operation=assign assigns or transfers the encounter to bed_id.
 * operation=release releases its current active bed assignment.
 * Inventory provisioning is deliberately excluded from the clinical/runtime API.
 */
export async function changeBedAssignment(pool, context, {
  encounterId, operation, bedId = null, expectedVersion, idempotencyKey,
  correlationId = randomUUID()
}) {
  if (context.permissionCode !== "bed.assign") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Bed assignment permission is required");
  }
  assertUuid(encounterId, "INVALID_ENCOUNTER_ID", "encounter_id");
  if (!["assign", "release"].includes(operation)) {
    throw httpError(400, "INVALID_BED_OPERATION", "operation must be assign or release");
  }
  if (operation === "assign") assertUuid(bedId, "INVALID_BED_ID", "bed_id");
  if (operation === "release" && bedId !== null) {
    throw httpError(400, "INVALID_BED_OPERATION", "bed_id is not accepted for release");
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertCommandHeaders(idempotencyKey, correlationId);
  const requestDigest = digest({ encounterId, operation, bedId, expectedVersion });

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, idempotencyKey, requestDigest);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    const encounterResult = await client.query(
      `SELECT id, patient_id, status, record_version
         FROM patient_administration.encounters
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
        FOR UPDATE`,
      [context.tenantId, context.facilityId, encounterId]
    );
    if (encounterResult.rowCount !== 1) {
      throw httpError(404, "ENCOUNTER_NOT_FOUND", "Encounter is not visible in this facility and purpose scope");
    }
    const encounter = encounterResult.rows[0];
    if (encounter.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Encounter changed; reload it before retrying");
    }
    if (!["registered", "in_progress", "on_hold"].includes(encounter.status)) {
      throw httpError(409, "ENCOUNTER_NOT_ADMITTABLE", "A terminal encounter cannot hold a bed");
    }

    const activeResult = await client.query(
      `SELECT id, bed_id FROM patient_administration.bed_assignments
        WHERE tenant_id = $1 AND facility_id = $2 AND encounter_id = $3
          AND released_at IS NULL FOR UPDATE`,
      [context.tenantId, context.facilityId, encounterId]
    );
    const active = activeResult.rows[0] || null;
    let assigned = null;

    if (operation === "release") {
      if (!active) throw httpError(409, "NO_ACTIVE_BED_ASSIGNMENT", "Encounter has no active bed assignment");
      await client.query(
        `UPDATE patient_administration.bed_assignments
            SET released_at = now(), released_by_issuer = $4, released_by_subject = $5
          WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 AND released_at IS NULL`,
        [context.tenantId, context.facilityId, active.id, context.actorIssuer, context.actorSubject]
      );
    } else {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [context.tenantId + ":" + context.facilityId + ":" + bedId]
      );
      const target = await client.query(
        `SELECT id, operational_status FROM patient_administration.beds
          WHERE tenant_id = $1 AND facility_id = $2 AND id = $3`,
        [context.tenantId, context.facilityId, bedId]
      );
      if (target.rowCount !== 1) throw httpError(404, "BED_NOT_FOUND", "Bed is not visible in this facility");
      if (target.rows[0].operational_status !== "available") {
        throw httpError(409, "BED_NOT_AVAILABLE", "Bed is blocked, under maintenance or otherwise unavailable");
      }
      if (active?.bed_id === bedId) {
        throw httpError(409, "BED_ALREADY_ASSIGNED", "Encounter is already assigned to this bed");
      }
      if (active) {
        await client.query(
          `UPDATE patient_administration.bed_assignments
              SET released_at = now(), released_by_issuer = $4, released_by_subject = $5
            WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 AND released_at IS NULL`,
          [context.tenantId, context.facilityId, active.id, context.actorIssuer, context.actorSubject]
        );
      }
      try {
        const inserted = await client.query(
          `INSERT INTO patient_administration.bed_assignments (
             tenant_id, facility_id, encounter_id, bed_id, assigned_by_issuer, assigned_by_subject
           ) VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, encounter_id, bed_id, assigned_at`,
          [context.tenantId, context.facilityId, encounterId, bedId, context.actorIssuer, context.actorSubject]
        );
        assigned = inserted.rows[0];
      } catch (error) {
        if (error.code === "23505") {
          throw httpError(409, "BED_ALLOCATION_CONFLICT", "The bed or encounter already has an active allocation");
        }
        throw error;
      }
    }

    const versionResult = await client.query(
      `UPDATE patient_administration.encounters
          SET record_version = record_version + 1, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 AND record_version = $4
        RETURNING record_version`,
      [context.tenantId, context.facilityId, encounterId, expectedVersion]
    );
    if (versionResult.rowCount !== 1) throw httpError(409, "VERSION_CONFLICT", "Encounter changed; reload it before retrying");

    const response = {
      encounter_id: encounterId,
      operation,
      assignment: assigned,
      released_assignment_id: active && (operation === "release" || active.bed_id !== bedId) ? active.id : null,
      record_version: versionResult.rows[0].record_version
    };
    await writeAudit(client, context, {
      action: operation === "assign" ? "update" : "update",
      resourceType: "bed_assignment",
      resourceId: assigned?.id || active?.id || null,
      correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "encounter",
      aggregateId: encounterId,
      aggregateVersion: response.record_version,
      eventType: "com.medflow.patient-administration.bed-assignment-changed.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);
    const committed = { ...response, event_id: event.id };
    await finishCommand(client, context, idempotencyKey, committed);
    return { ...committed, replayed: false };
  });
}
