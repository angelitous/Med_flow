import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { runHostPreflight } from "./host-preflight.js";
import { randomUUID } from "node:crypto";

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export async function runInstitutionalCommissioningPreflight(pool, context, {
  correlationId = randomUUID()
} = {}) {
  if (context?.permissionCode !== "organization.commissioning.read" ||
      context?.purposeCode !== "operations") {
    throw httpError(403, "AUTHORIZATION_DENIED",
      "Institution commissioning preflight requires organization.commissioning.read and operations purpose");
  }

  const report = await runHostPreflight({
    env: process.env,
    production: process.env.MEDFLOW_DEPLOYMENT_ENVIRONMENT === "production",
    verifyDatabase: true
  });

  await withAuthorizedTransaction(pool, context, async client => {
    await client.query(
      `INSERT INTO audit.access_events (
         tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
         permission_code, action, resource_type, resource_id, outcome,
         policy_version, correlation_id
       ) VALUES ($1, $2, $3, $4, 'operations',
         'organization.commissioning.read', 'read', 'commissioning_preflight',
         NULL, 'allowed', $5, $6)`,
      [
        context.tenantId,
        context.facilityId,
        context.actorIssuer,
        context.actorSubject,
        context.policyVersion,
        correlationId
      ]
    );
  });

  return Object.freeze({
    ...report,
    authorization_scope: Object.freeze({
      tenant_id: context.tenantId,
      facility_id: context.facilityId,
      purpose_code: "operations",
      permission_code: context.permissionCode
    }),
    audit: Object.freeze({
      recorded: true,
      correlation_id: correlationId
    })
  });
}
