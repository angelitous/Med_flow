import { createHash } from "node:crypto";
import { AuthenticationError, AuthorizationError } from "../identity/errors.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PURPOSE_CODES = new Set(["treatment", "payment", "operations", "quality", "research"]);
const PERMISSION_CODES = new Set([
  "patient.read", "patient.create", "encounter.read", "encounter.create", "encounter.update", "bed.read", "bed.assign",
  "patient.identity.match", "patient.identity.adjudicate", "capture.import.create", "capture.import.read", "capture.import.review",
  "capture.media.create", "capture.media.read", "capture.media.review", "capture.media.delete", "capture.media.reconcile", "capture.media.retention",
  "workflow.definition.read", "workflow.instance.start", "workflow.instance.read",
  "workflow.task.read", "workflow.task.claim", "workflow.task.update", "workflow.task.escalate", "workflow.stage.advance",
  "workflow.handoff.create", "workflow.handoff.read", "workflow.handoff.respond", "workflow.handoff.cancel",
  "workflow.sla.process",
  "organization.profile.read", "organization.profile.create",
  "organization.profile.revise", "organization.profile.approve",
  "organization.profile.activate", "organization.commissioning.read",
  "resolution.case.create", "resolution.case.read", "resolution.case.reporter_identity.read",
  "resolution.case.security.read", "resolution.case.security.reporter_identity.read",
  "resolution.case.acknowledge", "resolution.case.triage", "resolution.case.assign",
  "resolution.case.assignment.respond", "resolution.case.assignment.cancel", "resolution.case.assignment.read",
  "resolution.case.security.acknowledge", "resolution.case.security.triage", "resolution.case.security.assign",
  "resolution.case.security.assignment.respond", "resolution.case.security.assignment.cancel",
  "resolution.case.security.assignment.read",
  "resolution.case.assignment.expiry.process", "resolution.case.assignment.escalation.read",
  "resolution.case.assignment.escalation.acknowledge",
  "resolution.case.security.assignment.expiry.process",
  "resolution.case.security.assignment.escalation.read",
  "resolution.case.security.assignment.escalation.acknowledge"
]);
const authorizedContexts = new WeakSet();

export async function inTransaction(pool, callback) {
  if (!pool || typeof pool.connect !== "function" || typeof callback !== "function") {
    throw new TypeError("A PostgreSQL pool and transaction callback are required");
  }
  const client = await pool.connect();
  let destroyClient = false;
  try {
    await client.query("BEGIN");
    // Make the least-privilege runtime role explicit for both SQL grants and RLS policy matching.
    await client.query("SET LOCAL ROLE medflow_app");
    const value = await callback(client);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { destroyClient = true; }
    throw error;
  } finally {
    client.release(destroyClient);
  }
}

export function sealAuthorizationContext(input) {
  if (
    !input ||
    typeof input.actorIssuer !== "string" ||
    typeof input.actorSubject !== "string" ||
    !UUID_PATTERN.test(input.tenantId || "") ||
    !UUID_PATTERN.test(input.facilityId || "") ||
    !PURPOSE_CODES.has(input.purposeCode) ||
    !PERMISSION_CODES.has(input.permissionCode) ||
    typeof input.roleCode !== "string" ||
    typeof input.policyVersion !== "string" ||
    typeof input.tokenJti !== "string" ||
    !Number.isFinite(input.tokenExpiresAt) ||
    input.tokenExpiresAt <= Date.now() / 1000
  ) {
    throw new TypeError("Cannot seal an incomplete, expired or invalid authorization context");
  }
  const context = Object.freeze({ ...input });
  authorizedContexts.add(context);
  return context;
}

export function assertAuthorizationContext(context) {
  if (!context || !authorizedContexts.has(context)) {
    throw new TypeError("A server-resolved MEDFLOW authorization context is required");
  }
}

async function setTransactionContext(client, context) {
  await client.query(
    "SELECT set_config('medflow.actor_issuer', $1, true), " +
    "set_config('medflow.actor_subject', $2, true), " +
    "set_config('medflow.tenant_id', $3, true), " +
    "set_config('medflow.facility_id', $4, true), " +
    "set_config('medflow.purpose_code', $5, true), " +
    "set_config('medflow.permission_code', $6, true), " +
    "set_config('medflow.role_code', $7, true), " +
    "set_config('medflow.actor_hash', $8, true)",
    [
      context.actorIssuer, context.actorSubject, context.tenantId,
      context.facilityId, context.purposeCode, context.permissionCode, context.roleCode,
      createHash("sha256").update(JSON.stringify({ issuer: context.actorIssuer, subject: context.actorSubject })).digest("hex")
    ]
  );
}

async function assertPrincipalAndTokenActive(client, context) {
  if (context.tokenExpiresAt <= Date.now() / 1000) throw new AuthenticationError();
  const principal = await client.query(
    "SELECT status FROM identity.principals WHERE issuer = $1 AND subject = $2",
    [context.actorIssuer, context.actorSubject]
  );
  if (principal.rowCount !== 1 || principal.rows[0].status !== "active") {
    throw new AuthenticationError();
  }
  const revoked = await client.query(
    "SELECT 1 FROM identity.revoked_access_tokens " +
    "WHERE issuer = $1 AND token_jti = $2 AND expires_at > now()",
    [context.actorIssuer, context.tokenJti]
  );
  if (revoked.rowCount > 0) throw new AuthenticationError();
}

async function assertInstitutionalPermission(client, context) {
  const result = await client.query(
    "SELECT 1 " +
    "FROM identity.tenant_memberships tm " +
    "JOIN organization.tenants t ON t.id = tm.tenant_id AND t.status = 'active' " +
    "JOIN organization.facilities f ON f.tenant_id = tm.tenant_id " +
    "AND f.id = $2 AND f.status = 'active' " +
    "JOIN identity.facility_memberships fm ON fm.tenant_id = tm.tenant_id " +
    "AND fm.issuer = tm.issuer AND fm.subject = tm.subject " +
    "JOIN identity.role_bindings rb ON rb.tenant_id = fm.tenant_id " +
    "AND rb.facility_id = fm.facility_id AND rb.issuer = fm.issuer AND rb.subject = fm.subject " +
    "JOIN identity.role_permission_grants pg ON pg.tenant_id = rb.tenant_id " +
    "AND pg.role_code = rb.role_code " +
    "WHERE tm.tenant_id = $1 AND fm.facility_id = $2 " +
    "AND tm.issuer = $3 AND tm.subject = $4 " +
    "AND tm.status = 'active' AND fm.status = 'active' AND rb.status = 'active' " +
    "AND rb.role_code = $7 AND rb.valid_from <= now() " +
    "AND (rb.valid_until IS NULL OR rb.valid_until > now()) " +
    "AND pg.permission_code = $5 AND pg.purpose_code = $6 " +
    "AND pg.policy_version = $8 AND pg.status = 'active' LIMIT 1",
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.permissionCode, context.purposeCode, context.roleCode, context.policyVersion
    ]
  );
  if (result.rowCount !== 1) throw new AuthorizationError();
}

export async function withAuthorizedTransaction(pool, context, callback) {
  assertAuthorizationContext(context);
  return inTransaction(pool, async client => {
    await setTransactionContext(client, context);
    await assertPrincipalAndTokenActive(client, context);
    await assertInstitutionalPermission(client, context);
    return callback(client);
  });
}
