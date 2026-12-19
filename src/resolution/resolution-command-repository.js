import { randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { createDomainEvent, appendOutboxEvent, sha256Canonical } from "../integration/domain-events.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const REASON_PATTERN = /^[a-z][a-z0-9_.-]{1,63}$/;
const ROLE_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;
const CATEGORY_PATTERN = /^[a-z][a-z0-9_.-]{1,63}$/;
const SEVERITIES = new Set(["low", "moderate", "high", "critical", "unknown"]);

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertUuid(name, value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertVersion(value) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}

function assertCorrelationId(value) {
  assertUuid("correlation_id", value);
}

function assertReasonCode(value) {
  if (typeof value !== "string" || !REASON_PATTERN.test(value)) {
    throw httpError(400, "INVALID_REASON_CODE", "A normalized reason_code is required");
  }
}

function domainPermission(context, action, domain) {
  const security = domain === "privacy_security";
  const expected = security
    ? "resolution.case.security." + action
    : "resolution.case." + action;
  if (context.permissionCode !== expected) {
    throw httpError(403, "RESOLUTION_DOMAIN_PERMISSION_MISMATCH", "The authorization permission does not match the case domain");
  }
}

function actorHash(context) {
  return sha256Canonical({ issuer: context.actorIssuer, subject: context.actorSubject });
}

async function beginCommand(client, context, commandType, idempotencyKey, digest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, digest]
  );
  if (inserted.rowCount === 1) return { replayed: false };

  const existing = await client.query(
    `SELECT request_sha256, response_payload FROM identity.command_idempotency
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5 FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Resolution command idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed resolution command has no response");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishCommand(client, context, commandType, idempotencyKey, response) {
  const updated = await client.query(
    `UPDATE identity.command_idempotency SET response_payload = $6::jsonb
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5`,
    [
      context.tenantId, context.actorIssuer, context.actorSubject,
      commandType, idempotencyKey, JSON.stringify(response)
    ]
  );
  if (updated.rowCount !== 1) throw new Error("Resolution command response could not be committed");
}

async function writeAudit(client, context, {
  action, resourceType, resourceId, correlationId
}) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'allowed', $10, $11)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      context.policyVersion, correlationId
    ]
  );
}

async function lockCase(client, context, caseId) {
  const result = await client.query(
    `SELECT id, domain, status, record_version, current_assignment_id
       FROM resolution.cases
      WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4
      FOR UPDATE`,
    [context.tenantId, context.facilityId, context.purposeCode, caseId]
  );
  if (result.rowCount !== 1) throw httpError(404, "RESOLUTION_CASE_NOT_FOUND", "Resolution case was not found in this institutional scope");
  domainPermission(context, commandForPermission(context.permissionCode), result.rows[0].domain);
  return result.rows[0];
}

function commandForPermission(permissionCode) {
  const known = [
    "acknowledge", "triage", "assign", "assignment.respond", "assignment.cancel", "assignment.read"
  ];
  for (const action of known) {
    if (
      permissionCode === "resolution.case." + action ||
      permissionCode === "resolution.case.security." + action
    ) return action;
  }
  throw httpError(403, "RESOLUTION_PERMISSION_REQUIRED", "A resolution command permission is required");
}

async function insertCaseTransition(client, context, {
  caseId, fromStatus, toStatus, reasonCode, caseVersion, correlationId
}) {
  await client.query(
    `INSERT INTO resolution.case_transitions (
       tenant_id, facility_id, purpose_code, case_id, from_status, to_status,
       reason_code, actor_issuer, actor_subject, case_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      context.tenantId, context.facilityId, context.purposeCode, caseId,
      fromStatus, toStatus, reasonCode, context.actorIssuer, context.actorSubject,
      caseVersion, correlationId
    ]
  );
}

async function appendCaseEvent(client, context, {
  caseId, version, eventType, domain, correlationId
}) {
  const event = createDomainEvent(context, {
    aggregateType: "resolution_case",
    aggregateId: caseId,
    aggregateVersion: version,
    eventType,
    correlationId,
    classification: domain === "privacy_security"
      ? "restricted"
      : ["patient_safety", "data_quality"].includes(domain)
        ? "sensitive"
        : "operational"
  });
  await appendOutboxEvent(client, context, event);
  return event;
}

async function appendAssignmentEvent(client, context, {
  assignmentId, version, eventType, domain, correlationId
}) {
  const event = createDomainEvent(context, {
    aggregateType: "resolution_case_assignment",
    aggregateId: assignmentId,
    aggregateVersion: version,
    eventType,
    correlationId,
    classification: domain === "privacy_security"
      ? "restricted"
      : ["patient_safety", "data_quality"].includes(domain)
        ? "sensitive"
        : "operational"
  });
  await appendOutboxEvent(client, context, event);
  return event;
}

async function insertAssignmentTransition(client, context, {
  assignmentId, fromStatus, toStatus, reasonCode, assignmentVersion, caseVersion, correlationId
}) {
  await client.query(
    `INSERT INTO resolution.case_assignment_transitions (
       tenant_id, facility_id, purpose_code, assignment_id, from_status, to_status,
       reason_code, actor_hash, actor_role_code, assignment_version, case_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      context.tenantId, context.facilityId, context.purposeCode, assignmentId,
      fromStatus, toStatus, reasonCode, actorHash(context), context.roleCode,
      assignmentVersion, caseVersion, correlationId
    ]
  );
}

function publicAssignment(row) {
  return {
    id: row.id,
    case_id: row.case_id,
    domain: row.case_domain,
    target_role_code: row.target_role_code,
    status: row.status,
    record_version: row.record_version,
    case_record_version_at_offer: row.case_record_version_at_offer,
    created_at: row.created_at,
    updated_at: row.updated_at,
    responded_at: row.responded_at
  };
}

export async function acknowledgeResolutionCase(pool, context, {
  caseId, expectedVersion, idempotencyKey, correlationId
}) {
  assertUuid("case_id", caseId);
  assertVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const commandType = "resolution.case.acknowledge";
  const digest = sha256Canonical({ caseId, expectedVersion, permissionCode: context.permissionCode });

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const row = await lockCase(client, context, caseId);
    if (row.record_version !== expectedVersion) {
      throw httpError(409, "RESOLUTION_CASE_VERSION_CONFLICT", "The case changed; reload before acknowledging");
    }
    if (row.status !== "reported") {
      throw httpError(409, "RESOLUTION_CASE_STATE_CONFLICT", "Only a reported case can be acknowledged");
    }

    const updated = await client.query(
      `UPDATE resolution.cases
          SET status = 'acknowledged', record_version = record_version + 1, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND id = $4 AND record_version = $5 AND status = 'reported'
        RETURNING id, domain, status, record_version, updated_at`,
      [context.tenantId, context.facilityId, context.purposeCode, caseId, expectedVersion]
    );
    if (updated.rowCount !== 1) throw httpError(409, "RESOLUTION_CASE_VERSION_CONFLICT", "The case changed during acknowledgement");

    const current = updated.rows[0];
    await insertCaseTransition(client, context, {
      caseId, fromStatus: "reported", toStatus: "acknowledged",
      reasonCode: "case_acknowledged", caseVersion: current.record_version, correlationId
    });
    await appendCaseEvent(client, context, {
      caseId, version: current.record_version,
      eventType: "com.medflow.resolution.case-acknowledged.v1",
      domain: current.domain, correlationId
    });
    await writeAudit(client, context, {
      action: "acknowledge", resourceType: "resolution_case",
      resourceId: caseId, correlationId
    });

    const response = {
      id: caseId, status: current.status, record_version: current.record_version,
      updated_at: current.updated_at, replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function triageResolutionCase(pool, context, {
  caseId, expectedVersion, triageSeverity, triageCategoryCode, triageReasonCode,
  idempotencyKey, correlationId
}) {
  assertUuid("case_id", caseId);
  assertVersion(expectedVersion);
  if (!SEVERITIES.has(triageSeverity)) throw httpError(400, "INVALID_TRIAGE_SEVERITY", "A valid human-assigned triage severity is required");
  if (typeof triageCategoryCode !== "string" || !CATEGORY_PATTERN.test(triageCategoryCode)) {
    throw httpError(400, "INVALID_TRIAGE_CATEGORY", "A normalized institution taxonomy category is required");
  }
  assertReasonCode(triageReasonCode);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const commandType = "resolution.case.triage";
  const digest = sha256Canonical({
    caseId, expectedVersion, triageSeverity, triageCategoryCode, triageReasonCode,
    permissionCode: context.permissionCode
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const row = await lockCase(client, context, caseId);
    if (row.record_version !== expectedVersion) {
      throw httpError(409, "RESOLUTION_CASE_VERSION_CONFLICT", "The case changed; reload before triage");
    }
    if (!["acknowledged", "triage_required"].includes(row.status)) {
      throw httpError(409, "RESOLUTION_CASE_STATE_CONFLICT", "A case must be acknowledged or explicitly returned to triage before triage can be recorded");
    }

    const updated = await client.query(
      `UPDATE resolution.cases
          SET status = 'triaged',
              triage_severity = $6,
              triage_category_code = $7,
              triage_reason_code = $8,
              triaged_at = now(),
              triaged_by_role_code = $9,
              record_version = record_version + 1,
              updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND id = $4 AND record_version = $5
        RETURNING id, domain, status, record_version, triage_severity,
          triage_category_code, triage_reason_code, triaged_at, triaged_by_role_code, updated_at`,
      [
        context.tenantId, context.facilityId, context.purposeCode, caseId,
        expectedVersion, triageSeverity, triageCategoryCode, triageReasonCode, context.roleCode
      ]
    );
    if (updated.rowCount !== 1) throw httpError(409, "RESOLUTION_CASE_VERSION_CONFLICT", "The case changed during triage");

    const current = updated.rows[0];
    await insertCaseTransition(client, context, {
      caseId, fromStatus: row.status, toStatus: "triaged",
      reasonCode: "case_triaged", caseVersion: current.record_version, correlationId
    });
    await appendCaseEvent(client, context, {
      caseId, version: current.record_version,
      eventType: "com.medflow.resolution.case-triaged.v1",
      domain: current.domain, correlationId
    });
    await writeAudit(client, context, {
      action: "triage", resourceType: "resolution_case", resourceId: caseId, correlationId
    });

    const response = {
      id: caseId, status: current.status, record_version: current.record_version,
      triage_severity: current.triage_severity,
      triage_category_code: current.triage_category_code,
      triage_reason_code: current.triage_reason_code,
      triaged_at: current.triaged_at,
      triaged_by_role_code: current.triaged_by_role_code,
      updated_at: current.updated_at, replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

async function assertEligibleTarget(client, context, {
  targetRoleCode, targetIssuer, targetSubject, domain
}) {
  const permissionCode = domain === "privacy_security"
    ? "resolution.case.security.assignment.respond"
    : "resolution.case.assignment.respond";
  const values = [context.tenantId, context.facilityId, context.purposeCode, targetRoleCode, permissionCode];
  let targetClause = "";
  if (targetIssuer !== null) {
    values.push(targetIssuer, targetSubject);
    targetClause = "AND rb.issuer = $6 AND rb.subject = $7 ";
  }
  const eligible = await client.query(
    `SELECT 1
       FROM identity.role_bindings rb
       JOIN organization.tenants tenant_record
         ON tenant_record.id = rb.tenant_id AND tenant_record.status = 'active'
       JOIN organization.facilities facility_record
         ON facility_record.tenant_id = rb.tenant_id
        AND facility_record.id = rb.facility_id AND facility_record.status = 'active'
       JOIN identity.tenant_memberships tm
         ON tm.tenant_id = rb.tenant_id AND tm.issuer = rb.issuer AND tm.subject = rb.subject
       JOIN identity.facility_memberships fm
         ON fm.tenant_id = rb.tenant_id AND fm.facility_id = rb.facility_id
        AND fm.issuer = rb.issuer AND fm.subject = rb.subject
       JOIN identity.role_permission_grants pg
         ON pg.tenant_id = rb.tenant_id AND pg.role_code = rb.role_code
       JOIN identity.principals p
         ON p.issuer = rb.issuer AND p.subject = rb.subject AND p.status = 'active'
      WHERE rb.tenant_id = $1 AND rb.facility_id = $2 AND rb.role_code = $4
        AND rb.status = 'active' AND rb.valid_from <= now()
        AND (rb.valid_until IS NULL OR rb.valid_until > now())
        AND tm.status = 'active' AND fm.status = 'active'
        AND pg.permission_code = $5 AND pg.purpose_code = $3 AND pg.status = 'active'
        ${targetClause}
      LIMIT 1`,
    values
  );
  if (eligible.rowCount !== 1) {
    throw httpError(422, "ASSIGNMENT_TARGET_NOT_AUTHORIZED", "The target role or recipient has no active assignment-response permission in this facility");
  }
}

export async function createResolutionAssignment(pool, context, {
  caseId, expectedVersion, targetRoleCode, targetIssuer = null, targetSubject = null,
  reasonCode, idempotencyKey, correlationId
}) {
  assertUuid("case_id", caseId);
  assertVersion(expectedVersion);
  if (typeof targetRoleCode !== "string" || !ROLE_PATTERN.test(targetRoleCode)) {
    throw httpError(400, "INVALID_TARGET_ROLE", "A normalized target_role_code is required");
  }
  if ((targetIssuer === null) !== (targetSubject === null)) {
    throw httpError(400, "INCOMPLETE_TARGET_PRINCIPAL", "target_issuer and target_subject must be supplied together");
  }
  if (targetIssuer !== null && (
    typeof targetIssuer !== "string" || !targetIssuer.trim() || targetIssuer.length > 512 ||
    typeof targetSubject !== "string" || !targetSubject.trim() || targetSubject.length > 512
  )) {
    throw httpError(400, "INVALID_TARGET_PRINCIPAL", "The target principal is invalid");
  }
  assertReasonCode(reasonCode);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "resolution.case.assign";
  const digest = sha256Canonical({
    caseId, expectedVersion, targetRoleCode, targetIssuer, targetSubject,
    reasonCode, permissionCode: context.permissionCode
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const row = await lockCase(client, context, caseId);
    if (row.record_version !== expectedVersion) {
      throw httpError(409, "RESOLUTION_CASE_VERSION_CONFLICT", "The case changed; reload before offering assignment");
    }
    if (!["triaged", "assigned"].includes(row.status)) {
      throw httpError(409, "RESOLUTION_CASE_NOT_TRIAGED", "Only a triaged case may be offered for investigation ownership");
    }
    await assertEligibleTarget(client, context, {
      targetRoleCode, targetIssuer, targetSubject, domain: row.domain
    });

    const assignmentId = randomUUID();
    const targetActorHash = targetIssuer === null
      ? null
      : sha256Canonical({ issuer: targetIssuer, subject: targetSubject });
    let inserted;
    try {
      inserted = await client.query(
        `INSERT INTO resolution.case_assignments (
           tenant_id, facility_id, purpose_code, id, case_id, case_domain,
           previous_assignment_id, case_record_version_at_offer,
           target_role_code, target_actor_hash, requester_actor_hash,
           requester_role_code, status, record_version, reason_code
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', 1, $13)
         RETURNING id, case_id, case_domain, target_role_code, status, record_version,
           case_record_version_at_offer, created_at, updated_at, responded_at`,
        [
          context.tenantId, context.facilityId, context.purposeCode,
          assignmentId, caseId, row.domain, row.current_assignment_id,
          expectedVersion, targetRoleCode, targetActorHash, actorHash(context),
          context.roleCode, reasonCode
        ]
      );
    } catch (error) {
      if (error.code === "23505" && error.constraint === "resolution_case_one_pending_assignment_uq") {
        throw httpError(409, "PENDING_ASSIGNMENT_EXISTS", "The case already has a pending assignment offer");
      }
      throw error;
    }

    await insertAssignmentTransition(client, context, {
      assignmentId, fromStatus: null, toStatus: "pending",
      reasonCode: "assignment_offered", assignmentVersion: 1,
      caseVersion: expectedVersion, correlationId
    });
    const event = await appendAssignmentEvent(client, context, {
      assignmentId, version: 1,
      eventType: "com.medflow.resolution.case-assignment-offered.v1",
      domain: row.domain, correlationId
    });
    await writeAudit(client, context, {
      action: "offer_assignment", resourceType: "resolution_case_assignment",
      resourceId: assignmentId, correlationId
    });

    const response = {
      ...publicAssignment(inserted.rows[0]), event_id: event.id, replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function listResolutionAssignments(pool, context, {
  limit = 50, correlationId
} = {}) {
  const action = commandForPermission(context.permissionCode);
  if (action !== "assignment.read") {
    throw httpError(403, "RESOLUTION_ASSIGNMENT_READ_REQUIRED", "Assignment queue read permission is required");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw httpError(400, "INVALID_LIMIT", "Limit must be an integer between 1 and 100");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT id, case_id, case_domain, target_role_code, status, record_version,
              case_record_version_at_offer, created_at, updated_at, responded_at
         FROM resolution.case_assignments
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND target_role_code = $4 AND status = 'pending'
          AND (target_actor_hash IS NULL OR target_actor_hash = $5)
        ORDER BY created_at ASC, id ASC
        LIMIT $6`,
      [
        context.tenantId, context.facilityId, context.purposeCode,
        context.roleCode, actorHash(context), limit
      ]
    );
    await writeAudit(client, context, {
      action: "read_assignment_queue", resourceType: "resolution_case_assignment",
      resourceId: null, correlationId
    });
    return result.rows.map(publicAssignment);
  });
}

export async function respondResolutionAssignment(pool, context, {
  assignmentId, decision, expectedVersion, reasonCode, idempotencyKey, correlationId
}) {
  assertUuid("assignment_id", assignmentId);
  if (!["accepted", "declined"].includes(decision)) {
    throw httpError(400, "INVALID_ASSIGNMENT_DECISION", "decision must be accepted or declined");
  }
  assertVersion(expectedVersion);
  assertReasonCode(reasonCode);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const commandType = "resolution.case.assignment.respond";
  const digest = sha256Canonical({
    assignmentId, decision, expectedVersion, reasonCode, permissionCode: context.permissionCode
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const currentActorHash = actorHash(context);
    const locked = await client.query(
      `SELECT assignment.id, assignment.case_id, assignment.case_domain,
              assignment.target_role_code, assignment.target_actor_hash,
              assignment.requester_actor_hash, assignment.status AS assignment_status,
              assignment.record_version AS assignment_version,
              assignment.case_record_version_at_offer,
              case_record.status AS case_status,
              case_record.record_version AS case_record_version
         FROM resolution.case_assignments AS assignment
         JOIN resolution.cases AS case_record
           ON case_record.tenant_id = assignment.tenant_id
          AND case_record.facility_id = assignment.facility_id
          AND case_record.purpose_code = assignment.purpose_code
          AND case_record.id = assignment.case_id
        WHERE assignment.tenant_id = $1 AND assignment.facility_id = $2
          AND assignment.purpose_code = $3 AND assignment.id = $4
        FOR UPDATE OF case_record, assignment`,
      [context.tenantId, context.facilityId, context.purposeCode, assignmentId]
    );
    if (locked.rowCount !== 1) throw httpError(404, "RESOLUTION_ASSIGNMENT_NOT_FOUND", "Assignment offer was not found in this institutional scope");
    const row = locked.rows[0];
    domainPermission(context, "assignment.respond", row.case_domain);

    if (row.target_role_code !== context.roleCode ||
        (row.target_actor_hash !== null && row.target_actor_hash !== currentActorHash)) {
      throw httpError(403, "ASSIGNMENT_RECIPIENT_MISMATCH", "Only the explicitly targeted, currently authorized recipient may respond");
    }
    if (row.requester_actor_hash === currentActorHash) {
      throw httpError(403, "ASSIGNMENT_SELF_ACCEPTANCE_DENIED", "The requester cannot accept or decline their own assignment offer");
    }
    if (row.assignment_status !== "pending") {
      throw httpError(409, "ASSIGNMENT_NOT_PENDING", "Only a pending assignment offer can be answered");
    }
    if (row.assignment_version !== expectedVersion) {
      throw httpError(409, "ASSIGNMENT_VERSION_CONFLICT", "The assignment changed; reload before responding");
    }
    if (row.case_record_version !== row.case_record_version_at_offer ||
        !["triaged", "assigned"].includes(row.case_status)) {
      throw httpError(409, "ASSIGNMENT_CASE_STALE", "The case changed after the offer; create a new offer after reviewing the current case");
    }

    const updated = await client.query(
      `UPDATE resolution.case_assignments
          SET status = $5, record_version = record_version + 1, updated_at = now(),
              responded_at = now(), responded_by_actor_hash = $6,
              responded_by_role_code = $7, response_reason_code = $8
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND id = $4 AND status = 'pending' AND record_version = $9
        RETURNING id, case_id, case_domain, target_role_code, status, record_version,
          case_record_version_at_offer, created_at, updated_at, responded_at`,
      [
        context.tenantId, context.facilityId, context.purposeCode, assignmentId,
        decision, currentActorHash, context.roleCode, reasonCode, expectedVersion
      ]
    );
    if (updated.rowCount !== 1) throw httpError(409, "ASSIGNMENT_VERSION_CONFLICT", "The assignment changed during response");

    const assignment = updated.rows[0];
    await insertAssignmentTransition(client, context, {
      assignmentId, fromStatus: "pending", toStatus: decision,
      reasonCode: decision === "accepted" ? "assignment_accepted" : "assignment_declined",
      assignmentVersion: assignment.record_version,
      caseVersion: row.case_record_version, correlationId
    });

    if (decision === "accepted") {
      const caseUpdate = await client.query(
        `UPDATE resolution.cases
            SET status = 'assigned',
                current_assignment_id = $6,
                current_owner_role_code = $7,
                assigned_at = now(),
                record_version = record_version + 1,
                updated_at = now()
          WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
            AND id = $4 AND record_version = $5
            AND status IN ('triaged', 'assigned')
          RETURNING record_version, status, domain, updated_at`,
        [
          context.tenantId, context.facilityId, context.purposeCode,
          row.case_id, row.case_record_version, assignmentId, row.target_role_code
        ]
      );
      if (caseUpdate.rowCount !== 1) throw httpError(409, "ASSIGNMENT_CASE_STALE", "The case changed while accepting the assignment");
      const updatedCase = caseUpdate.rows[0];
      await insertCaseTransition(client, context, {
        caseId: row.case_id, fromStatus: row.case_status, toStatus: "assigned",
        reasonCode: "assignment_accepted", caseVersion: updatedCase.record_version, correlationId
      });
      await appendCaseEvent(client, context, {
        caseId: row.case_id, version: updatedCase.record_version,
        eventType: "com.medflow.resolution.case-assigned.v1",
        domain: updatedCase.domain, correlationId
      });
    }

    const event = await appendAssignmentEvent(client, context, {
      assignmentId, version: assignment.record_version,
      eventType: decision === "accepted"
        ? "com.medflow.resolution.case-assignment-accepted.v1"
        : "com.medflow.resolution.case-assignment-declined.v1",
      domain: assignment.case_domain, correlationId
    });
    await writeAudit(client, context, {
      action: decision === "accepted" ? "accept_assignment" : "decline_assignment",
      resourceType: "resolution_case_assignment", resourceId: assignmentId, correlationId
    });

    const response = {
      ...publicAssignment(assignment), event_id: event.id, replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function cancelResolutionAssignment(pool, context, {
  assignmentId, expectedVersion, reasonCode, idempotencyKey, correlationId
}) {
  assertUuid("assignment_id", assignmentId);
  assertVersion(expectedVersion);
  assertReasonCode(reasonCode);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const commandType = "resolution.case.assignment.cancel";
  const digest = sha256Canonical({
    assignmentId, expectedVersion, reasonCode, permissionCode: context.permissionCode
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const currentActorHash = actorHash(context);
    const current = await client.query(
      `SELECT id, case_domain, status, record_version, case_record_version_at_offer,
              requester_actor_hash
         FROM resolution.case_assignments
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND id = $4 FOR UPDATE`,
      [context.tenantId, context.facilityId, context.purposeCode, assignmentId]
    );
    if (current.rowCount !== 1) throw httpError(404, "RESOLUTION_ASSIGNMENT_NOT_FOUND", "Assignment offer was not found in this institutional scope");
    const row = current.rows[0];
    domainPermission(context, "assignment.cancel", row.case_domain);
    if (row.requester_actor_hash !== currentActorHash) {
      throw httpError(403, "ASSIGNMENT_CANCEL_REQUESTER_ONLY", "Only the requester may cancel a pending assignment offer");
    }
    if (row.status !== "pending") throw httpError(409, "ASSIGNMENT_NOT_PENDING", "Only a pending assignment offer can be cancelled");
    if (row.record_version !== expectedVersion) throw httpError(409, "ASSIGNMENT_VERSION_CONFLICT", "The assignment changed; reload before cancelling");

    const updated = await client.query(
      `UPDATE resolution.case_assignments
          SET status = 'cancelled', record_version = record_version + 1, updated_at = now(),
              responded_at = now(), responded_by_actor_hash = $5,
              responded_by_role_code = $6, response_reason_code = $7
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND id = $4 AND status = 'pending' AND record_version = $8
        RETURNING id, case_id, case_domain, target_role_code, status, record_version,
          case_record_version_at_offer, created_at, updated_at, responded_at`,
      [
        context.tenantId, context.facilityId, context.purposeCode, assignmentId,
        currentActorHash, context.roleCode, reasonCode, expectedVersion
      ]
    );
    if (updated.rowCount !== 1) throw httpError(409, "ASSIGNMENT_VERSION_CONFLICT", "The assignment changed during cancellation");

    const assignment = updated.rows[0];
    await insertAssignmentTransition(client, context, {
      assignmentId, fromStatus: "pending", toStatus: "cancelled",
      reasonCode: "assignment_cancelled",
      assignmentVersion: assignment.record_version,
      caseVersion: assignment.case_record_version_at_offer, correlationId
    });
    const event = await appendAssignmentEvent(client, context, {
      assignmentId, version: assignment.record_version,
      eventType: "com.medflow.resolution.case-assignment-cancelled.v1",
      domain: assignment.case_domain, correlationId
    });
    await writeAudit(client, context, {
      action: "cancel_assignment", resourceType: "resolution_case_assignment",
      resourceId: assignmentId, correlationId
    });

    const response = {
      ...publicAssignment(assignment), event_id: event.id, replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}
