#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import { assertMaintenancePathwayDefinition } from "../src/operations/maintenance-contract.js";
import { sha256Canonical } from "../src/integration/domain-events.js";

await loadFileSecrets(process.env);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PATHWAY = /^[a-z][a-z0-9-]{2,95}$/;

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
const assetRole = required("--asset-role");
const requestRole = required("--request-role");
const startRole = required("--start-role");
const verifierRole = required("--verifier-role");
const ROLE = /^[a-z][a-z0-9_]{1,63}$/;
for (const [name, role] of Object.entries({ assetRole, requestRole, startRole, verifierRole })) {
  if (!ROLE.test(role)) throw new Error("--" + name.replace(/[A-Z]/g, value => "-" + value.toLowerCase()) + " has an invalid role code");
}
if (createdByIssuer === approvedByIssuer && createdBySubject === approvedBySubject) {
  throw new Error("Pathway author and approver must be different principals");
}

const definitionPath = resolve(process.cwd(), required("--definition"));
const definition = JSON.parse(await readFile(definitionPath, "utf8"));
assertMaintenancePathwayDefinition(definition);
const definitionSha256 = sha256Canonical(definition);

const connectionString = process.env.MEDFLOW_MIGRATION_DATABASE_URL;
if (!connectionString) {
  throw new Error("MEDFLOW_MIGRATION_DATABASE_URL is required; pathway provisioning must not use the application role");
}

const pool = new Pool({
  connectionString,
  max: 1,
  connectionTimeoutMillis: 5000,
  statement_timeout: 15000,
  application_name: "medflow-maintenance-pathway-provisioner"
});

try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const databaseRole = await client.query(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user"
    );
    if (databaseRole.rowCount !== 1 || (!databaseRole.rows[0].rolsuper && !databaseRole.rows[0].rolbypassrls)) {
      throw new Error("The pathway provisioner requires a migration role with BYPASSRLS or superuser authority");
    }
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext($1))",
      ["medflow.maintenance.pathway:" + tenantId + ":" + facilityId + ":" + pathwayId + ":" + version]
    );

    const facility = await client.query(
      "SELECT status FROM organization.facilities WHERE tenant_id=$1 AND id=$2 FOR SHARE",
      [tenantId, facilityId]
    );
    if (facility.rowCount !== 1 || facility.rows[0].status !== "active") {
      throw new Error("The tenant/facility pair must exist and be active");
    }

    const principals = await client.query(
      "SELECT issuer, subject, status FROM identity.principals " +
      "WHERE (issuer=$1 AND subject=$2) OR (issuer=$3 AND subject=$4)",
      [createdByIssuer, createdBySubject, approvedByIssuer, approvedBySubject]
    );
    const principalKey = row => row.issuer + "\u0000" + row.subject;
    const principalMap = new Map(principals.rows.map(row => [principalKey(row), row]));
    const author = principalMap.get(createdByIssuer + "\u0000" + createdBySubject);
    const approver = principalMap.get(approvedByIssuer + "\u0000" + approvedBySubject);
    if (!author || author.status !== "active" || !approver || approver.status !== "active") {
      throw new Error("Author and approver must be active MEDFLOW principals");
    }

    const requiredGrants = [
      [assetRole, "operations.maintenance.asset.create"],
      [assetRole, "operations.maintenance.asset.read"],
      [requestRole, "operations.maintenance.request.create"],
      [requestRole, "operations.maintenance.request.read"],
      [startRole, "workflow.instance.start"],
      [definition.stages[0].owner, "workflow.task.read"],
      [definition.stages[0].owner, "workflow.task.claim"],
      [definition.stages[0].owner, "workflow.task.update"],
      [definition.stages[0].owner, "workflow.task.escalate"],
      [verifierRole, "operations.maintenance.request.read"],
      [verifierRole, "operations.maintenance.request.verify"]
    ];
    if (verifierRole === definition.stages[0].owner) {
      throw new Error("The verification role must differ from the maintenance execution role");
    }
    const grants = await client.query(
      "SELECT role_code, permission_code FROM identity.role_permission_grants " +
      "WHERE tenant_id=$1 AND purpose_code='operations' AND status='active'",
      [tenantId]
    );
    const granted = new Set(grants.rows.map(row => row.role_code + "\\u0000" + row.permission_code));
    const missingGrants = requiredGrants.filter(([role, permission]) => !granted.has(role + "\\u0000" + permission));
    if (missingGrants.length) {
      throw new Error("Missing approved role grants: " + missingGrants.map(([role, permission]) => role + "=" + permission).join(", "));
    }

    const existing = await client.query(
      "SELECT definition_sha256, status, approved_by_issuer, approved_by_subject " +
      "FROM workflow.pathway_definitions " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations' " +
      "AND pathway_id=$3 AND version=$4 FOR UPDATE",
      [tenantId, facilityId, pathwayId, version]
    );
    if (existing.rowCount === 1) {
      const row = existing.rows[0];
      if (row.definition_sha256 === definitionSha256 && row.status === "approved" &&
          row.approved_by_issuer === approvedByIssuer && row.approved_by_subject === approvedBySubject) {
        await client.query("COMMIT");
        process.stdout.write(JSON.stringify({
          status:"already_provisioned",
          pathway_id:pathwayId,
          version,
          definition_sha256:definitionSha256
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
        [
          tenantId, facilityId, pathwayId, version, JSON.stringify(definition),
          definitionSha256, approvedByIssuer, approvedBySubject, createdByIssuer, createdBySubject
        ]
      );
      await client.query("COMMIT");
      process.stdout.write(JSON.stringify({
        status:"approved_pathway_provisioned",
        pathway_id:pathwayId,
        version,
        definition_sha256:definitionSha256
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
