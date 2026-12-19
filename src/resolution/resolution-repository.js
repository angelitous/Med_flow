import { randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { createDomainEvent, appendOutboxEvent, sha256Canonical } from "../integration/domain-events.js";
import { validateResolutionReport } from "./case-contract.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const DOMAINS = new Set([
  "patient_safety", "operational", "technical", "data_quality", "privacy_security"
]);

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertCorrelationId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw httpError(400, "INVALID_CORRELATION_ID", "A UUID correlation id is required");
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}

function purposeForDomain(domain) {
  return domain === "operational" || domain === "technical" ? "operations" : "quality";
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
  if (existing.rowCount !== 1) throw new Error("Resolution idempotency state could not be reconciled");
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
  if (updated.rowCount !== 1) throw new Error("Resolution idempotency response could not be committed");
}

async function writeAudit(client, context, {
  action, resourceType, resourceId = null, correlationId, outcome = "allowed"
}) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      outcome, context.policyVersion, correlationId
    ]
  );
}

function publicCase(row) {
  return {
    id: row.id,
    domain: row.domain,
    event_type: row.event_type,
    category_code: row.category_code,
    summary: row.summary,
    reported_severity: row.reported_severity,
    status: row.status,
    observed_at: row.observed_at,
    evidence_refs: row.evidence_refs,
    reporter_visibility: row.reporter_visibility,
    source_channel: row.source_channel,
    record_version: row.record_version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    triage_severity: row.triage_severity ?? null,
    triage_category_code: row.triage_category_code ?? null,
    triage_reason_code: row.triage_reason_code ?? null,
    triaged_at: row.triaged_at ?? null,
    triaged_by_role_code: row.triaged_by_role_code ?? null,
    current_assignment_id: row.current_assignment_id ?? null,
    current_owner_role_code: row.current_owner_role_code ?? null,
    assigned_at: row.assigned_at ?? null
  };
}

export async function createResolutionCase(pool, context, {
  report, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "resolution.case.create") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Resolution case create permission is required");
  }
  const normalized = validateResolutionReport(report);
  if (normalized.source_channel !== "staff_ui") {
    throw httpError(403, "SOURCE_CHANNEL_NOT_AUTHORIZED", "Staff intake cannot assert trusted monitor or integration provenance");
  }
  if (context.purposeCode !== purposeForDomain(normalized.domain)) {
    throw httpError(403, "PURPOSE_DOMAIN_MISMATCH", "The institutional purpose is not approved for this case domain");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);

  const commandType = "resolution.case.create";
  const digest = sha256Canonical({
    tenantId: context.tenantId,
    facilityId: context.facilityId,
    purposeCode: context.purposeCode,
    report: normalized
  });

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const caseId = randomUUID();
    const inserted = await client.query(
      `INSERT INTO resolution.cases (
         tenant_id, facility_id, purpose_code, id, domain, event_type,
         category_code, summary, reported_severity, status, observed_at,
         evidence_refs, reporter_visibility, source_channel, record_version,
         created_by_issuer, created_by_subject
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, 'reported', $10,
         $11::jsonb, $12, $13, 1, $14, $15
       )
       RETURNING id, domain, event_type, category_code, summary, reported_severity,
         status, observed_at, evidence_refs, reporter_visibility, source_channel,
         record_version, created_at, updated_at,
         triage_severity, triage_category_code, triage_reason_code, triaged_at,
         triaged_by_role_code, current_assignment_id, current_owner_role_code, assigned_at`,
      [
        context.tenantId, context.facilityId, context.purposeCode, caseId,
        normalized.domain, normalized.event_type, normalized.category_code,
        normalized.summary, normalized.reported_severity, normalized.observed_at,
        JSON.stringify(normalized.evidence_refs), normalized.reporter_visibility,
        normalized.source_channel, context.actorIssuer, context.actorSubject
      ]
    );
    if (inserted.rowCount !== 1) throw new Error("Resolution case was not persisted");

    await client.query(
      `INSERT INTO resolution.case_transitions (
         tenant_id, facility_id, purpose_code, case_id, from_status, to_status,
         reason_code, actor_issuer, actor_subject, case_version, correlation_id
       ) VALUES ($1, $2, $3, $4, NULL, 'reported', 'report_submitted', $5, $6, 1, $7)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, caseId,
        context.actorIssuer, context.actorSubject, correlationId
      ]
    );

    await client.query(
      `INSERT INTO resolution.case_reporter_identities (
         tenant_id, facility_id, purpose_code, case_id,
         reporter_issuer, reporter_subject, reporter_visibility, case_domain
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        context.tenantId, context.facilityId, context.purposeCode,
        caseId, context.actorIssuer, context.actorSubject,
        normalized.reporter_visibility, normalized.domain
      ]
    );

    const event = createDomainEvent(context, {
      aggregateType: "resolution_case",
      aggregateId: caseId,
      aggregateVersion: 1,
      eventType: "com.medflow.resolution.case-reported.v1",
      correlationId,
      classification: normalized.domain === "privacy_security"
        ? "restricted"
        : ["patient_safety", "data_quality"].includes(normalized.domain)
          ? "sensitive"
          : "operational"
    });
    await appendOutboxEvent(client, context, event);
    await writeAudit(client, context, {
      action: "create",
      resourceType: "resolution_case",
      resourceId: caseId,
      correlationId
    });

    const response = { ...publicCase(inserted.rows[0]), event_id: event.id, replayed: false };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function listResolutionCases(pool, context, {
  domain = null, status = null, limit = 50, correlationId
} = {}) {
  const securityRead = context.permissionCode === "resolution.case.security.read";
  if (!securityRead && context.permissionCode !== "resolution.case.read") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Resolution case read permission is required");
  }
  if (securityRead && domain !== "privacy_security") {
    throw httpError(403, "SECURITY_DOMAIN_FILTER_REQUIRED", "Security readers must request the privacy_security domain explicitly");
  }
  if (!securityRead && domain === "privacy_security") {
    throw httpError(403, "SECURITY_CASE_ACCESS_REQUIRED", "Privacy/security cases require the dedicated security permission");
  }
  if (domain !== null && !DOMAINS.has(domain)) {
    throw httpError(400, "INVALID_DOMAIN", "Unsupported resolution case domain");
  }
  if (status !== null && !new Set([
    "reported", "acknowledged", "triage_required", "triaged", "assigned",
    "in_progress", "awaiting_verification", "resolved", "closed",
    "blocked", "reopened", "cancelled", "superseded"
  ]).has(status)) {
    throw httpError(400, "INVALID_CASE_STATUS", "Unsupported resolution case status");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw httpError(400, "INVALID_LIMIT", "Limit must be an integer between 1 and 100");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT id, domain, event_type, category_code, summary, reported_severity,
         status, observed_at, evidence_refs, reporter_visibility, source_channel,
         record_version, created_at, updated_at,
         triage_severity, triage_category_code, triage_reason_code, triaged_at,
         triaged_by_role_code, current_assignment_id, current_owner_role_code, assigned_at
       FROM resolution.cases
       WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
         AND ($4::text IS NULL OR domain = $4)
         AND ($5::text IS NULL OR status = $5)
       ORDER BY created_at DESC, id DESC
       LIMIT $6`,
      [context.tenantId, context.facilityId, context.purposeCode, domain, status, limit]
    );
    await writeAudit(client, context, {
      action: "read",
      resourceType: "resolution_case",
      correlationId
    });
    return result.rows.map(publicCase);
  });
}
