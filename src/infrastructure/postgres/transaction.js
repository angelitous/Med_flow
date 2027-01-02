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
  "integration.partner.sandbox.read",
  "integration.partner.sandbox.manage",
  "integration.partner.sandbox.capacity.manage",
  "integration.partner.sandbox.process",
  "organization.profile.read", "organization.profile.create",
  "organization.profile.revise", "organization.profile.approve",
  "organization.profile.activate", "organization.commissioning.read",
  "piset.read", "piset.aggregate.import", "piset.alert.review",
  "operations.maintenance.asset.read", "operations.maintenance.asset.create",
  "operations.maintenance.request.read", "operations.maintenance.request.create",
  "operations.maintenance.request.verify",
  "organization.services.read", "organization.services.create", "organization.services.approve", "organization.services.activate",
  "workforce.self.read", "workforce.assignment.read", "workforce.assignment.create", "workforce.assignment.approve", "workforce.assignment.suspend",
  "workforce.lifecycle.read", "workforce.lifecycle.review", "workforce.lifecycle.reinstate",
  "patient.care_team.read", "patient.care_team.assign", "patient.care_team.approve", "patient.care_team.end", "patient.care_team.initial_intake",
  "operations.supply.catalog.read", "operations.supply.catalog.create",
  "operations.supply.requisition.read", "operations.supply.requisition.create", "operations.supply.requisition.decide",
  "clinical.intelligence.assessment.read", "clinical.intelligence.assessment.create",
  "clinical.intelligence.hypothesis.feedback.read", "clinical.intelligence.hypothesis.feedback",
  "clinical.outcome.read", "clinical.outcome.reconcile", "clinical.outcome.adjudication.read",
  "clinical.outcome.adjudicate", "clinical.learning.authorization.read",
  "clinical.learning.authorization.manage", "clinical.learning.eligibility.read",
  "clinical.learning.eligibility.evaluate",
  "clinical.document.create", "clinical.document.read", "clinical.document.revise",
  "clinical.document.submit", "clinical.document.review", "clinical.document.sign", "clinical.document.amend",
  "clinical.configuration.read", "clinical.configuration.create", "clinical.configuration.revise",
  "clinical.configuration.approve", "clinical.configuration.activate",
  "clinical.configuration.source.read", "clinical.configuration.source.create",
  "clinical.configuration.source.revise", "clinical.configuration.source.verify",
  "clinical.configuration.source.activate", "clinical.configuration.source.suspend",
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
    (input.serviceId != null && !UUID_PATTERN.test(input.serviceId || "")) ||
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
    "set_config('medflow.service_id', $8, true)",
    [context.actorIssuer, context.actorSubject, context.tenantId, context.facilityId, context.purposeCode, context.permissionCode, context.roleCode, context.serviceId || ""]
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

  const lifecycleBlock = await client.query(
    "SELECT 1 FROM identity.workforce_access_blocks WHERE tenant_id=$1 AND facility_id=$2 " +
    "AND issuer=$3 AND subject=$4 AND status='active' LIMIT 1",
    [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject]
  );
  if (lifecycleBlock.rowCount > 0) throw new AuthenticationError();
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
    "AND pg.policy_version = $8 AND pg.status = 'active' " +
    "AND ($9::uuid IS NULL OR EXISTS (SELECT 1 FROM identity.workforce_assignments wa " +
    "JOIN organization.hospital_services hs ON hs.tenant_id=wa.tenant_id AND hs.facility_id=wa.facility_id AND hs.id=wa.service_id AND hs.status='active' " +
    "WHERE wa.tenant_id=rb.tenant_id AND wa.facility_id=rb.facility_id AND wa.issuer=rb.issuer AND wa.subject=rb.subject " +
    "AND wa.service_id=$9 AND wa.authorization_role_code=rb.role_code AND wa.status='active' AND wa.valid_from<=now() " +
    "AND (wa.valid_until IS NULL OR wa.valid_until>now()))) LIMIT 1",
    [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject, context.permissionCode, context.purposeCode, context.roleCode, context.policyVersion, context.serviceId || null]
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
