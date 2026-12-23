import { randomUUID } from "node:crypto";
import { sha256Canonical } from "../integration/domain-events.js";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CARE_ROLES = new Set([
  "primary_clinician",
  "consulting_clinician",
  "covering_clinician",
  "care_coordinator"
]);
const END_REASONS = new Set([
  "care_completed",
  "transferred",
  "discharged",
  "assignment_expired",
  "administrative_correction"
]);

function fail(code, message, status = 409) {
  throw Object.assign(new Error(message), { code, status });
}

function idempotencyKey(value) {
  if (
    typeof value !== "string" ||
    value.length < 16 ||
    value.length > 128 ||
    !/^[A-Za-z0-9._:-]+$/.test(value)
  ) {
    fail("INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required", 400);
  }

  return value;
}

function pageLimit(value) {
  const parsed = Number(value ?? 100);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
    fail("INVALID_LIMIT", "limit must be between 1 and 200", 400);
  }

  return parsed;
}

function assertUuid(value, code, label) {
  if (typeof value !== "string" || !UUID.test(value)) {
    fail(code, label + " must be a UUID", 400);
  }

  return value;
}

function assertExpectedVersion(value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    fail("INVALID_EXPECTED_VERSION", "expected_version must be a positive integer", 400);
  }

  return value;
}

function serviceContext(context, permission) {
  if (context.permissionCode !== permission) {
    fail("AUTHORIZATION_DENIED", "Required care-team permission is missing", 403);
  }

  if (context.purposeCode !== "treatment") {
    fail("PURPOSE_NOT_SUPPORTED", "Patient care-team management is restricted to treatment purpose", 403);
  }

  if (!context.serviceId) {
    fail("SERVICE_CONTEXT_REQUIRED", "A verified service context is required for care-team access", 409);
  }
}

async function writeAudit(client, context, action, resourceId, correlationId) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome,
       policy_version, correlation_id
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,'patient_care_team_assignment',$8,'allowed',$9,$10)`,
    [
      context.tenantId,
      context.facilityId,
      context.actorIssuer,
      context.actorSubject,
      context.purposeCode,
      context.permissionCode,
      action,
      resourceId,
      context.policyVersion,
      correlationId
    ]
  );
}

async function executeIdempotent(client, context, commandType, rawKey, payload, execute) {
  const key = idempotencyKey(rawKey);
  const requestHash = sha256Canonical(payload);

  const inserted = await client.query(
    `INSERT INTO identity.workforce_command_idempotency (
       tenant_id, facility_id, actor_issuer, actor_subject, command_type,
       idempotency_key, request_sha256
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT DO NOTHING
     RETURNING idempotency_key`,
    [
      context.tenantId,
      context.facilityId,
      context.actorIssuer,
      context.actorSubject,
      commandType,
      key,
      requestHash
    ]
  );

  if (inserted.rowCount !== 1) {
    const prior = await client.query(
      `SELECT request_sha256, response_payload
         FROM identity.workforce_command_idempotency
        WHERE tenant_id=$1 AND facility_id=$2
          AND actor_issuer=$3 AND actor_subject=$4
          AND command_type=$5 AND idempotency_key=$6`,
      [
        context.tenantId,
        context.facilityId,
        context.actorIssuer,
        context.actorSubject,
        commandType,
        key
      ]
    );

    if (prior.rowCount !== 1) {
      fail("IDEMPOTENCY_CONFLICT", "Idempotency record is unavailable");
    }

    if (prior.rows[0].request_sha256 !== requestHash) {
      fail("IDEMPOTENCY_KEY_REUSED", "Key was reused with a different payload");
    }

    if (!prior.rows[0].response_payload) {
      fail("COMMAND_IN_PROGRESS", "Command is still committing");
    }

    return {
      ...prior.rows[0].response_payload,
      replayed: true
    };
  }

  const response = {
    ...(await execute()),
    replayed: false
  };

  await client.query(
    `UPDATE identity.workforce_command_idempotency
        SET response_payload=$1::jsonb
      WHERE tenant_id=$2 AND facility_id=$3
        AND actor_issuer=$4 AND actor_subject=$5
        AND command_type=$6 AND idempotency_key=$7`,
    [
      JSON.stringify(response),
      context.tenantId,
      context.facilityId,
      context.actorIssuer,
      context.actorSubject,
      commandType,
      key
    ]
  );

  return response;
}

function validateDelegatedAssignment({
  careRoleCode,
  validFrom,
  validUntil
}) {
  if (!CARE_ROLES.has(careRoleCode)) {
    fail("INVALID_CARE_ROLE", "Unsupported delegated care role", 400);
  }

  const hasExplicitZone = value =>
    typeof value === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T.+(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(value);
  const from = Date.parse(validFrom);
  const until = validUntil == null ? null : Date.parse(validUntil);

  if (
    !hasExplicitZone(validFrom) ||
    (validUntil != null && !hasExplicitZone(validUntil)) ||
    !Number.isFinite(from) ||
    (until !== null && !Number.isFinite(until))
  ) {
    fail("INVALID_VALIDITY_RANGE", "Care-team validity timestamps must be valid", 400);
  }

  if (from < Date.now() - 60_000) {
    fail("INVALID_VALID_FROM", "Care-team assignments cannot grant retroactive access", 400);
  }

  if (until !== null && until <= from) {
    fail("INVALID_VALIDITY_RANGE", "valid_until must be later than valid_from", 400);
  }

  if (careRoleCode === "covering_clinician" && until === null) {
    fail("COVERAGE_EXPIRY_REQUIRED", "Covering clinician assignments require an explicit end time", 400);
  }
}

const SELECT_COLUMNS = [
  "id",
  "patient_id",
  "service_id",
  "workforce_assignment_id",
  "issuer",
  "subject",
  "care_role_code",
  "origin_code",
  "status",
  "valid_from",
  "valid_until",
  "created_by_issuer",
  "created_by_subject",
  "approved_by_issuer",
  "approved_by_subject",
  "approved_at",
  "ended_by_issuer",
  "ended_by_subject",
  "ended_at",
  "end_reason_code",
  "record_version",
  "created_at",
  "updated_at"
].join(", ");

export async function listPatientCareTeamAssignments(
  pool,
  context,
  {
    patientId: rawPatientId,
    limit: rawLimit = 100,
    correlationId = randomUUID()
  } = {}
) {
  serviceContext(context, "patient.care_team.read");

  const id = assertUuid(rawPatientId, "INVALID_PATIENT_ID", "patient_id");
  const limit = pageLimit(rawLimit);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT ${SELECT_COLUMNS}
         FROM patient_administration.patient_care_team_assignments
        WHERE tenant_id=$1 AND facility_id=$2
          AND patient_id=$3 AND service_id=$4
        ORDER BY created_at, id
        LIMIT $5`,
      [context.tenantId, context.facilityId, id, context.serviceId, limit]
    );

    await writeAudit(client, context, "read", id, correlationId);
    return result.rows;
  });
}

export async function createPatientCareTeamAssignment(
  pool,
  context,
  {
    patientId: rawPatientId,
    workforceAssignmentId,
    careRoleCode,
    validFrom,
    validUntil
  },
  {
    idempotencyKey: rawIdempotencyKey,
    correlationId = randomUUID()
  } = {}
) {
  serviceContext(context, "patient.care_team.assign");

  const patientId = assertUuid(rawPatientId, "INVALID_PATIENT_ID", "patient_id");
  const assignmentId = assertUuid(
    workforceAssignmentId,
    "INVALID_WORKFORCE_ASSIGNMENT_ID",
    "workforce_assignment_id"
  );

  validateDelegatedAssignment({ careRoleCode, validFrom, validUntil });

  const payload = {
    patientId,
    workforceAssignmentId: assignmentId,
    careRoleCode,
    validFrom,
    validUntil
  };

  return withAuthorizedTransaction(pool, context, client =>
    executeIdempotent(
      client,
      context,
      "patient.care_team.assign",
      rawIdempotencyKey,
      payload,
      async () => {
        const patient = await client.query(
          `SELECT id
             FROM patient_administration.patients
            WHERE tenant_id=$1 AND id=$2`,
          [context.tenantId, patientId]
        );

        if (patient.rowCount !== 1) {
          fail("PATIENT_NOT_FOUND", "Patient is not visible in this service context", 404);
        }

        const target = await client.query(
          `SELECT wa.id, wa.issuer, wa.subject, wa.valid_from, wa.valid_until
             FROM identity.workforce_assignments wa
             JOIN identity.principals p
               ON p.issuer=wa.issuer AND p.subject=wa.subject AND p.status='active'
             JOIN identity.facility_memberships fm
               ON fm.tenant_id=wa.tenant_id AND fm.facility_id=wa.facility_id
              AND fm.issuer=wa.issuer AND fm.subject=wa.subject AND fm.status='active'
             JOIN identity.role_bindings rb
               ON rb.tenant_id=wa.tenant_id AND rb.facility_id=wa.facility_id
              AND rb.issuer=wa.issuer AND rb.subject=wa.subject
              AND rb.role_code=wa.authorization_role_code AND rb.status='active'
              AND rb.valid_from<=now() AND (rb.valid_until IS NULL OR rb.valid_until>now())
             JOIN organization.hospital_services hs
               ON hs.tenant_id=wa.tenant_id AND hs.facility_id=wa.facility_id
              AND hs.id=wa.service_id AND hs.status='active'
            WHERE wa.tenant_id=$1 AND wa.facility_id=$2
              AND wa.service_id=$3 AND wa.id=$4
              AND wa.status='active' AND wa.valid_from<=now()
              AND (wa.valid_until IS NULL OR wa.valid_until>now())`,
          [context.tenantId, context.facilityId, context.serviceId, assignmentId]
        );

        if (target.rowCount !== 1) {
          fail(
            "WORKFORCE_TARGET_NOT_ELIGIBLE",
            "Target needs an active principal, facility membership, service and workforce role",
            422
          );
        }

        const worker = target.rows[0];

        if (worker.issuer === context.actorIssuer && worker.subject === context.actorSubject) {
          fail(
            "SELF_DELEGATION_FORBIDDEN",
            "Use the initial-registration relationship for the registering actor",
            403
          );
        }

        const requestedFrom = Date.parse(validFrom);
        const requestedUntil = validUntil == null ? null : Date.parse(validUntil);
        const workerFrom = new Date(worker.valid_from).getTime();
        const workerUntil = worker.valid_until == null ? null : new Date(worker.valid_until).getTime();

        if (
          requestedFrom < workerFrom ||
          (workerUntil !== null && (requestedUntil === null || requestedUntil > workerUntil))
        ) {
          fail(
            "CARE_ASSIGNMENT_EXCEEDS_WORKFORCE_VALIDITY",
            "Care-team validity must fit within the workforce assignment validity",
            422
          );
        }

        let inserted;
        try {
          inserted = await client.query(
            `INSERT INTO patient_administration.patient_care_team_assignments (
               tenant_id, facility_id, patient_id, service_id,
               workforce_assignment_id, issuer, subject, care_role_code,
               origin_code, status, valid_from, valid_until,
               created_by_issuer, created_by_subject
             )
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'delegated','pending_approval',$9,$10,$11,$12)
             RETURNING ${SELECT_COLUMNS}`,
            [
              context.tenantId,
              context.facilityId,
              patientId,
              context.serviceId,
              worker.id,
              worker.issuer,
              worker.subject,
              careRoleCode,
              validFrom,
              validUntil,
              context.actorIssuer,
              context.actorSubject
            ]
          );
        } catch (error) {
          if (error?.code === "23505") {
            fail(
              "CARE_TEAM_ROLE_CONFLICT",
              "The requested care-team role is already assigned or reserved for this patient and service",
              409
            );
          }

          throw error;
        }

        await writeAudit(client, context, "create", inserted.rows[0].id, correlationId);
        return inserted.rows[0];
      }
    )
  );
}

export async function approvePatientCareTeamAssignment(
  pool,
  context,
  {
    assignmentId: rawAssignmentId,
    expectedVersion: rawExpectedVersion
  },
  {
    idempotencyKey: rawIdempotencyKey,
    correlationId = randomUUID()
  } = {}
) {
  serviceContext(context, "patient.care_team.approve");

  const assignmentId = assertUuid(rawAssignmentId, "INVALID_ASSIGNMENT_ID", "assignment_id");
  const expectedVersion = assertExpectedVersion(rawExpectedVersion);

  return withAuthorizedTransaction(pool, context, client =>
    executeIdempotent(
      client,
      context,
      "patient.care_team.approve",
      rawIdempotencyKey,
      { assignmentId, expectedVersion },
      async () => {
        const current = await client.query(
          `SELECT ${SELECT_COLUMNS}
             FROM patient_administration.patient_care_team_assignments
            WHERE tenant_id=$1 AND facility_id=$2
              AND service_id=$3 AND id=$4
            FOR UPDATE`,
          [context.tenantId, context.facilityId, context.serviceId, assignmentId]
        );

        if (current.rowCount !== 1) {
          fail("CARE_TEAM_ASSIGNMENT_NOT_FOUND", "Care-team assignment not found", 404);
        }

        const row = current.rows[0];

        if (row.record_version !== expectedVersion) {
          fail("VERSION_CONFLICT", "Care-team assignment version changed");
        }

        if (row.status !== "pending_approval") {
          fail("INVALID_ASSIGNMENT_TRANSITION", "Only pending assignments can be approved");
        }

        if (
          row.created_by_issuer === context.actorIssuer &&
          row.created_by_subject === context.actorSubject
        ) {
          fail(
            "SEPARATION_OF_DUTIES_REQUIRED",
            "Requester cannot approve their own care-team assignment",
            403
          );
        }

        const target = await client.query(
          `SELECT 1
             FROM identity.workforce_assignments wa
             JOIN identity.principals p
               ON p.issuer=wa.issuer AND p.subject=wa.subject AND p.status='active'
             JOIN identity.facility_memberships fm
               ON fm.tenant_id=wa.tenant_id AND fm.facility_id=wa.facility_id
              AND fm.issuer=wa.issuer AND fm.subject=wa.subject AND fm.status='active'
             JOIN identity.role_bindings rb
               ON rb.tenant_id=wa.tenant_id AND rb.facility_id=wa.facility_id
              AND rb.issuer=wa.issuer AND rb.subject=wa.subject
              AND rb.role_code=wa.authorization_role_code AND rb.status='active'
              AND rb.valid_from<=now() AND (rb.valid_until IS NULL OR rb.valid_until>now())
             JOIN organization.hospital_services hs
               ON hs.tenant_id=wa.tenant_id AND hs.facility_id=wa.facility_id
              AND hs.id=wa.service_id AND hs.status='active'
            WHERE wa.tenant_id=$1 AND wa.facility_id=$2
              AND wa.service_id=$3 AND wa.id=$4
              AND wa.status='active' AND wa.valid_from<=now()
              AND (wa.valid_until IS NULL OR wa.valid_until>now())`,
          [context.tenantId, context.facilityId, context.serviceId, row.workforce_assignment_id]
        );

        if (target.rowCount !== 1) {
          fail(
            "WORKFORCE_TARGET_NOT_ELIGIBLE",
            "Target workforce assignment is no longer active",
            422
          );
        }

        if (new Date(row.valid_from).getTime() < Date.now() - 60_000) {
          fail("INVALID_VALID_FROM", "Retroactive care-team activation is prohibited", 422);
        }

        if (row.valid_until && new Date(row.valid_until).getTime() <= Date.now()) {
          fail("CARE_ASSIGNMENT_EXPIRED", "Care-team assignment expired before approval", 422);
        }

        const updated = await client.query(
          `UPDATE patient_administration.patient_care_team_assignments
              SET status='active',
                  approved_by_issuer=$5,
                  approved_by_subject=$6,
                  approved_at=now(),
                  record_version=record_version+1,
                  updated_at=now()
            WHERE tenant_id=$1 AND facility_id=$2 AND service_id=$3
              AND id=$4 AND record_version=$7
            RETURNING ${SELECT_COLUMNS}`,
          [
            context.tenantId,
            context.facilityId,
            context.serviceId,
            assignmentId,
            context.actorIssuer,
            context.actorSubject,
            expectedVersion
          ]
        );

        if (updated.rowCount !== 1) {
          fail("VERSION_CONFLICT", "Care-team assignment changed during approval");
        }

        await writeAudit(client, context, "update", assignmentId, correlationId);
        return updated.rows[0];
      }
    )
  );
}

export async function endPatientCareTeamAssignment(
  pool,
  context,
  {
    assignmentId: rawAssignmentId,
    expectedVersion: rawExpectedVersion,
    reasonCode
  },
  {
    idempotencyKey: rawIdempotencyKey,
    correlationId = randomUUID()
  } = {}
) {
  serviceContext(context, "patient.care_team.end");

  const assignmentId = assertUuid(rawAssignmentId, "INVALID_ASSIGNMENT_ID", "assignment_id");
  const expectedVersion = assertExpectedVersion(rawExpectedVersion);

  if (!END_REASONS.has(reasonCode)) {
    fail("INVALID_END_REASON", "Unsupported care-team end reason", 400);
  }

  return withAuthorizedTransaction(pool, context, client =>
    executeIdempotent(
      client,
      context,
      "patient.care_team.end",
      rawIdempotencyKey,
      { assignmentId, expectedVersion, reasonCode },
      async () => {
        const current = await client.query(
          `SELECT ${SELECT_COLUMNS}
             FROM patient_administration.patient_care_team_assignments
            WHERE tenant_id=$1 AND facility_id=$2
              AND service_id=$3 AND id=$4
            FOR UPDATE`,
          [context.tenantId, context.facilityId, context.serviceId, assignmentId]
        );

        if (current.rowCount !== 1) {
          fail("CARE_TEAM_ASSIGNMENT_NOT_FOUND", "Care-team assignment not found", 404);
        }

        const row = current.rows[0];

        if (row.record_version !== expectedVersion) {
          fail("VERSION_CONFLICT", "Care-team assignment version changed");
        }

        if (!["pending_approval", "active"].includes(row.status)) {
          fail(
            "INVALID_ASSIGNMENT_TRANSITION",
            "Only pending or active assignments can be ended"
          );
        }

        const updated = await client.query(
          `UPDATE patient_administration.patient_care_team_assignments
              SET status='ended',
                  ended_by_issuer=$5,
                  ended_by_subject=$6,
                  ended_at=now(),
                  end_reason_code=$7,
                  record_version=record_version+1,
                  updated_at=now()
            WHERE tenant_id=$1 AND facility_id=$2 AND service_id=$3
              AND id=$4 AND record_version=$8
            RETURNING ${SELECT_COLUMNS}`,
          [
            context.tenantId,
            context.facilityId,
            context.serviceId,
            assignmentId,
            context.actorIssuer,
            context.actorSubject,
            reasonCode,
            expectedVersion
          ]
        );

        if (updated.rowCount !== 1) {
          fail("VERSION_CONFLICT", "Care-team assignment changed during end operation");
        }

        await writeAudit(client, context, "update", assignmentId, correlationId);
        return updated.rows[0];
      }
    )
  );
}
