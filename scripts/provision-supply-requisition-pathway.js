#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import { assertSupplyRequisitionPathwayDefinition } from "../src/operations/supply-requisition-contract.js";
import { sha256Canonical } from "../src/integration/domain-events.js";

await loadFileSecrets(process.env);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PATHWAY = /^[a-z][a-z0-9-]{2,95}$/;
const ROLE = /^[a-z][a-z0-9_]{1,63}$/;

function argument(name) {
  const inline = process.argv.find(value => value.startsWith(name + "="));
  if (inline) return inline.slice(name.length + 1);
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || null : null;
}
function required(name) {
  const value = argument(name);
  if (!value) throw new Error(name + " is required");
  return value;
}
function uuid(name, value) {
  if (!UUID.test(value || "")) throw new Error(name + " must be a UUID");
  return value.toLowerCase();
}

const tenantId = uuid("--tenant-id", required("--tenant-id"));
const facilityId = uuid("--facility-id", required("--facility-id"));
const pathwayId = required("--pathway-id");
if (!PATHWAY.test(pathwayId)) throw new Error("--pathway-id has an invalid format");
const version = Number(required("--version"));
if (!Number.isInteger(version) || version < 1) throw new Error("--version must be a positive integer");

const createdByIssuer = required("--created-by-issuer");
const createdBySubject = required("--created-by-subject");
const approvedByIssuer = required("--approved-by-issuer");
const approvedBySubject = required("--approved-by-subject");
if (createdByIssuer === approvedByIssuer && createdBySubject === approvedBySubject) {
  throw new Error("Pathway author and approver must be different principals");
}
const roles = {
  catalog: required("--catalog-role"),
  requester: required("--requester-role"),
  start: required("--start-role"),
  reviewer: required("--reviewer-role"),
  authorizer: required("--authorizer-role")
};
for (const [name, role] of Object.entries(roles)) {
  if (!ROLE.test(role)) throw new Error("--" + name + "-role has an invalid role code");
}
if (roles.reviewer === roles.authorizer) {
  throw new Error("Supply reviewer and independent authorizer roles must differ");
}

const definition = JSON.parse(await readFile(resolve(process.cwd(), required("--definition")), "utf8"));
const stage = assertSupplyRequisitionPathwayDefinition(definition);
if (stage.owner_role_code !== roles.reviewer) {
  throw new Error("The pathway task owner must match --reviewer-role");
}
const definitionSha256 = sha256Canonical(definition);
const connectionString = process.env.MEDFLOW_MIGRATION_DATABASE_URL;
if (!connectionString) {
  throw new Error("MEDFLOW_MIGRATION_DATABASE_URL is required; never provision pathways with the application role");
}

const pool = new Pool({
  connectionString, max: 1, connectionTimeoutMillis: 5000,
  statement_timeout: 15000, application_name: "medflow-supply-pathway-provisioner"
});
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const dbRole = await client.query(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user"
    );
    if (dbRole.rowCount !== 1 || (!dbRole.rows[0].rolsuper && !dbRole.rows[0].rolbypassrls)) {
      throw new Error("The pathway provisioner requires a dedicated migration role with BYPASSRLS or superuser authority");
    }
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      ["medflow.supply.pathway:" + tenantId + ":" + facilityId + ":" + pathwayId + ":" + version]
    );
    const facility = await client.query(
      "SELECT status FROM organization.facilities WHERE tenant_id=$1 AND id=$2 FOR SHARE",
      [tenantId, facilityId]
    );
    if (facility.rowCount !== 1 || facility.rows[0].status !== "active") {
      throw new Error("The tenant/facility pair must exist and be active");
    }
    const principals = await client.query(
      "SELECT issuer, subject, status FROM identity.principals WHERE " +
      "(issuer=$1 AND subject=$2) OR (issuer=$3 AND subject=$4)",
      [createdByIssuer, createdBySubject, approvedByIssuer, approvedBySubject]
    );
    const map = new Map(principals.rows.map(row => [row.issuer + "\u0000" + row.subject, row]));
    const author = map.get(createdByIssuer + "\u0000" + createdBySubject);
    const approver = map.get(approvedByIssuer + "\u0000" + approvedBySubject);
    if (!author || author.status !== "active" || !approver || approver.status !== "active") {
      throw new Error("Pathway author and approver must be active MEDFLOW principals");
    }
    const required = [
      [roles.catalog, "operations.supply.catalog.create"],
      [roles.catalog, "operations.supply.catalog.read"],
      [roles.requester, "operations.supply.requisition.create"],
      [roles.requester, "operations.supply.requisition.read"],
      [roles.start, "workflow.instance.start"],
      [roles.reviewer, "workflow.task.read"],
      [roles.reviewer, "workflow.task.claim"],
      [roles.reviewer, "workflow.task.update"],
      [roles.reviewer, "workflow.task.escalate"],
      [roles.authorizer, "operations.supply.requisition.read"],
      [roles.authorizer, "operations.supply.requisition.decide"]
    ];
    const grants = await client.query(
      "SELECT role_code, permission_code FROM identity.role_permission_grants " +
      "WHERE tenant_id=$1 AND purpose_code='operations' AND status='active'",
      [tenantId]
    );
    const granted = new Set(grants.rows.map(row => row.role_code + "|" + row.permission_code));
    const missing = required.filter(([role, permission]) => !granted.has(role + "|" + permission));
    if (missing.length) {
      throw new Error("Missing active institution-approved grants: " +
        missing.map(([role, permission]) => role + "=" + permission).join(", "));
    }
    const existing = await client.query(
      "SELECT definition_sha256, status, approved_by_issuer, approved_by_subject " +
      "FROM workflow.pathway_definitions WHERE tenant_id=$1 AND facility_id=$2 " +
      "AND purpose_code='operations' AND pathway_id=$3 AND version=$4 FOR UPDATE",
      [tenantId, facilityId, pathwayId, version]
    );
    if (existing.rowCount === 1) {
      const row = existing.rows[0];
      if (row.definition_sha256 === definitionSha256 && row.status === "approved" &&
          row.approved_by_issuer === approvedByIssuer && row.approved_by_subject === approvedBySubject) {
        await client.query("COMMIT");
        process.stdout.write(JSON.stringify({
          status: "already_provisioned", pathway_id: pathwayId, version,
          definition_sha256: definitionSha256
        }, null, 2) + "\n");
      } else {
        throw new Error("Pathway version already exists with different content or approval; publish a new version");
      }
    } else {
      await client.query(
        "INSERT INTO workflow.pathway_definitions (" +
        "tenant_id, facility_id, purpose_code, pathway_id, version, status, definition, " +
        "definition_sha256, approved_by_issuer, approved_by_subject, approved_at, " +
        "created_by_issuer, created_by_subject" +
        ") VALUES ($1,$2,'operations',$3,$4,'approved',$5::jsonb,$6,$7,$8,now(),$9,$10)",
        [tenantId, facilityId, pathwayId, version, JSON.stringify(definition),
         definitionSha256, approvedByIssuer, approvedBySubject, createdByIssuer, createdBySubject]
      );
      await client.query("COMMIT");
      process.stdout.write(JSON.stringify({
        status: "approved_pathway_provisioned", pathway_id: pathwayId, version,
        definition_sha256: definitionSha256
      }, null, 2) + "\n");
    }
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
