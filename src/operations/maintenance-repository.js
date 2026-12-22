import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { appendOutboxEvent, createDomainEvent } from "../integration/domain-events.js";
import {
  assertMaintenanceAssetCreate,
  assertMaintenanceRequestCreate,
  assertMaintenanceVerification
} from "./maintenance-contract.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;

function maintenanceError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertUuid(name, value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw maintenanceError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    throw maintenanceError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}

function assertCorrelationId(value) {
  assertUuid("correlation_id", value);
}

function requestDigest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function beginCommand(client, context, commandType, idempotencyKey, digest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, digest]
  );
  if (inserted.rowCount === 1) return { replayed: false };

  const existing = await client.query(
    `SELECT request_sha256, response_payload FROM identity.command_idempotency
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5 FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Maintenance idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed maintenance idempotency record has no response");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishCommand(client, context, commandType, idempotencyKey, response) {
  const updated = await client.query(
    `UPDATE identity.command_idempotency SET response_payload=$6::jsonb
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, JSON.stringify(response)]
  );
  if (updated.rowCount !== 1) throw new Error("Maintenance idempotency response could not be committed");
}

async function writeAudit(client, context, { action, resourceType, resourceId, correlationId, outcome = "allowed" }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      outcome, context.policyVersion, correlationId
    ]
  );
}

function assertOperationsContext(context, permission) {
  if (!context || context.permissionCode !== permission) {
    throw maintenanceError(403, "AUTHORIZATION_DENIED", "The required maintenance permission is missing");
  }
  if (context.purposeCode !== "operations") {
    throw maintenanceError(403, "PURPOSE_NOT_ALLOWED", "Maintenance workflows require operations purpose");
  }
}

export async function createMaintenanceAsset(pool, context, {
  command, idempotencyKey, correlationId
}) {
  assertOperationsContext(context, "operations.maintenance.asset.create");
  const input = assertMaintenanceAssetCreate(command);
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  const commandType = "operations.maintenance.asset.create";
  const digest = requestDigest(input);

  return withAuthorizedTransaction(pool, context, async client => {
    const existing = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (existing.replayed) return { ...existing.response, replayed: true };

    const result = await client.query(
      `INSERT INTO operations.maintenance_assets (
         tenant_id, facility_id, asset_code, asset_type, label, location_code,
         criticality, created_by_issuer, created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id, asset_code, asset_type, label, location_code,
         criticality, status, record_version, created_at`,
      [
        context.tenantId, context.facilityId, input.asset_code, input.asset_type,
        input.label, input.location_code, input.criticality,
        context.actorIssuer, context.actorSubject
      ]
    );
    const asset = result.rows[0];
    await writeAudit(client, context, {
      action: "create", resourceType: "maintenance_asset", resourceId: asset.id, correlationId
    });
    const response = { asset, replayed: false };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

/**
 * Resource-operations owner port for linking its request to an approved
 * workflow instance. It participates in the workflow-start transaction.
 */
export async function linkMaintenanceRequestToWorkflowInTransaction(client, context, {
  requestId,
  instanceId
}) {
  if (!client || typeof client.query !== "function") {
    throw new TypeError("An active PostgreSQL transaction client is required");
  }
  if (!context || context.purposeCode !== "operations" ||
      context.permissionCode !== "workflow.instance.start") {
    throw maintenanceError(403, "AUTHORIZATION_DENIED", "Maintenance workflow linking requires workflow.instance.start authority");
  }
  const linked = await client.query(
    `UPDATE operations.maintenance_requests
        SET workflow_instance_id=$4,
            record_version=record_version+1, updated_at=now()
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
        AND id=$3 AND workflow_instance_id IS NULL
      RETURNING id, record_version`,
    [context.tenantId, context.facilityId, requestId, instanceId]
  );
  if (linked.rowCount !== 1) {
    throw maintenanceError(409, "MAINTENANCE_WORKFLOW_LINK_CONFLICT", "Maintenance request was linked to another workflow");
  }
  return linked.rows[0];
}

export async function listMaintenanceAssets(pool, context, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  assertOperationsContext(context, "operations.maintenance.asset.read");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw maintenanceError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT id, asset_code, asset_type, label, location_code,
          criticality, status, record_version, created_at, updated_at
         FROM operations.maintenance_assets
        WHERE tenant_id=$1 AND facility_id=$2
        ORDER BY asset_code
        LIMIT $3`,
      [context.tenantId, context.facilityId, limit]
    );
    await writeAudit(client, context, {
      action: "read", resourceType: "maintenance_asset", resourceId: null, correlationId
    });
    return result.rows;
  });
}

export async function createMaintenanceRequest(pool, context, {
  command, idempotencyKey, correlationId
}) {
  assertOperationsContext(context, "operations.maintenance.request.create");
  const input = assertMaintenanceRequestCreate(command);
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  const commandType = "operations.maintenance.request.create";
  const digest = requestDigest(input);

  return withAuthorizedTransaction(pool, context, async client => {
    const existing = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (existing.replayed) return { ...existing.response, replayed: true };

    await client.query(
      "SELECT set_config('medflow.maintenance_asset_id', $1, true)",
      [input.asset_id]
    );

    const asset = await client.query(
      `SELECT id, asset_code, status, criticality
         FROM operations.maintenance_assets
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
        `,
      [context.tenantId, context.facilityId, input.asset_id]
    );
    if (asset.rowCount !== 1) {
      throw maintenanceError(404, "MAINTENANCE_ASSET_NOT_FOUND", "Asset was not found in this facility");
    }
    if (asset.rows[0].status === "retired") {
      throw maintenanceError(409, "MAINTENANCE_ASSET_RETIRED", "A maintenance request cannot be opened for a retired asset");
    }

    const created = await client.query(
      `INSERT INTO operations.maintenance_requests (
         tenant_id, facility_id, purpose_code, asset_id, request_type,
         issue_code, priority, source_code, due_at,
         created_by_issuer, created_by_subject
       ) VALUES ($1,$2,'operations',$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, asset_id, request_type, issue_code, priority, source_code,
         due_at, workflow_instance_id, record_version, created_at`,
      [
        context.tenantId, context.facilityId, input.asset_id, input.request_type,
        input.issue_code, input.priority, input.source_code, input.due_at,
        context.actorIssuer, context.actorSubject
      ]
    );
    const request = {
      ...created.rows[0],
      asset_code: asset.rows[0].asset_code,
      status: "workflow_pending"
    };
    await writeAudit(client, context, {
      action: "create", resourceType: "maintenance_request", resourceId: request.id, correlationId
    });
    const response = { request, replayed: false };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function listMaintenanceRequests(pool, context, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  assertOperationsContext(context, "operations.maintenance.request.read");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw maintenanceError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT r.id, r.asset_id, a.asset_code, a.label AS asset_label,
          a.location_code, r.request_type, r.issue_code, r.priority, r.source_code,
          r.due_at, r.workflow_instance_id, r.record_version, r.created_at,
          r.verified_at, r.verification_evidence_type, r.verification_source_code,
          r.verification_source_ref, r.verification_sha256,
          i.status AS workflow_status,
          CASE
            WHEN r.verified_at IS NOT NULL THEN 'completed'
            WHEN r.workflow_instance_id IS NULL THEN 'workflow_pending'
            WHEN i.status = 'cancelled' THEN 'cancelled'
            WHEN i.status = 'failed_terminal' THEN 'failed'
            WHEN i.status IN ('blocked', 'failed_recoverable') THEN 'blocked'
            WHEN i.status = 'needs_human_review' THEN 'needs_human_review'
            WHEN i.status = 'waiting_external' OR t.status = 'waiting_external' THEN 'waiting_external'
            WHEN t.status = 'completed' THEN 'awaiting_verification'
            WHEN t.status = 'escalated' THEN 'escalated'
            WHEN t.status = 'blocked' THEN 'blocked'
            WHEN t.status = 'cancelled' THEN 'cancelled'
            WHEN t.status = 'queued' THEN 'awaiting_assignment'
            WHEN t.status = 'assigned' THEN 'assigned'
            WHEN t.status = 'in_progress' THEN 'in_progress'
            ELSE 'in_progress'
          END AS status
         FROM operations.maintenance_requests r
         JOIN operations.maintenance_assets a
           ON a.tenant_id=r.tenant_id AND a.facility_id=r.facility_id AND a.id=r.asset_id
         LEFT JOIN workflow.instances i
           ON i.tenant_id=r.tenant_id AND i.facility_id=r.facility_id
          AND i.purpose_code=r.purpose_code AND i.id=r.workflow_instance_id
         LEFT JOIN LATERAL (
           SELECT status FROM workflow.tasks
            WHERE tenant_id=r.tenant_id AND facility_id=r.facility_id
              AND purpose_code=r.purpose_code AND workflow_instance_id=r.workflow_instance_id
            ORDER BY created_at, id LIMIT 1
         ) t ON true
        WHERE r.tenant_id=$1 AND r.facility_id=$2 AND r.purpose_code='operations'
        ORDER BY r.created_at DESC, r.id
        LIMIT $3`,
      [context.tenantId, context.facilityId, limit]
    );
    await writeAudit(client, context, {
      action: "read", resourceType: "maintenance_request", resourceId: null, correlationId
    });
    return result.rows;
  });
}

export async function verifyMaintenanceRequest(pool, context, {
  requestId, expectedVersion, evidence, idempotencyKey, correlationId
}, { completeMaintenanceWorkflow } = {}) {
  assertOperationsContext(context, "operations.maintenance.request.verify");
  if (typeof completeMaintenanceWorkflow !== "function") {
    throw maintenanceError(503, "WORKFLOW_COMPLETION_PORT_UNAVAILABLE", "Workflow completion port is not configured");
  }
  assertUuid("request_id", requestId);
  requestId = requestId.toLowerCase();
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  const input = assertMaintenanceVerification({ ...evidence, expected_version: expectedVersion });
  const commandType = "operations.maintenance.request.verify";
  const digest = requestDigest({ requestId, ...input });

  return withAuthorizedTransaction(pool, context, async client => {
    const existing = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (existing.replayed) return { ...existing.response, replayed: true };

    await client.query(
      "SELECT set_config('medflow.maintenance_request_id', $1, true)",
      [requestId]
    );

    const selected = await client.query(
      `SELECT r.*, i.subject_type, i.subject_id, i.status AS workflow_status,
          i.record_version AS workflow_record_version
         FROM operations.maintenance_requests r
         JOIN workflow.instances i
           ON i.tenant_id=r.tenant_id AND i.facility_id=r.facility_id
          AND i.purpose_code=r.purpose_code AND i.id=r.workflow_instance_id
        WHERE r.tenant_id=$1 AND r.facility_id=$2 AND r.purpose_code='operations'
          AND r.id=$3
        FOR UPDATE OF r, i`,
      [context.tenantId, context.facilityId, requestId]
    );
    if (selected.rowCount !== 1) {
      throw maintenanceError(404, "MAINTENANCE_REQUEST_NOT_FOUND", "Maintenance request or workflow was not found");
    }
    const request = selected.rows[0];
    if (request.record_version !== input.expected_version) {
      throw maintenanceError(409, "VERSION_CONFLICT", "Maintenance request version is stale");
    }
    if (request.verified_at || request.workflow_status === "completed") {
      throw maintenanceError(409, "MAINTENANCE_REQUEST_ALREADY_VERIFIED", "Maintenance request is already closed");
    }
    if (request.subject_type !== "maintenance_request" || request.subject_id !== requestId ||
        request.workflow_status !== "in_progress") {
      throw maintenanceError(409, "MAINTENANCE_WORKFLOW_STATE_INVALID", "Maintenance workflow subject or status is invalid");
    }

    const taskResult = await client.query(
      `SELECT id, status, owner_issuer, owner_subject
         FROM workflow.tasks
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND workflow_instance_id=$3
        ORDER BY created_at, id`,
      [context.tenantId, context.facilityId, request.workflow_instance_id]
    );
    if (taskResult.rowCount !== 1 || taskResult.rows[0].status !== "completed") {
      throw maintenanceError(409, "MAINTENANCE_TASK_NOT_COMPLETE", "The assigned maintenance task must be completed before verification");
    }
    const task = taskResult.rows[0];
    if (!task.owner_issuer || !task.owner_subject ||
        (task.owner_issuer === context.actorIssuer && task.owner_subject === context.actorSubject)) {
      throw maintenanceError(403, "SEPARATION_OF_DUTIES_REQUIRED", "A different authorized person must verify the maintenance work");
    }

    const updated = await client.query(
      `UPDATE operations.maintenance_requests
          SET verification_evidence_type=$5, verification_source_code=$6,
              verification_source_ref=$7, verification_sha256=$8,
              verified_by_issuer=$9, verified_by_subject=$10, verified_at=now(),
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND id=$3 AND record_version=$4 AND verified_at IS NULL
        RETURNING id, workflow_instance_id, record_version, verified_at,
          verification_evidence_type, verification_source_code,
          verification_source_ref, verification_sha256`,
      [
        context.tenantId, context.facilityId, requestId, input.expected_version,
        input.evidence_type, input.source_system_code, input.source_reference,
        input.source_sha256, context.actorIssuer, context.actorSubject
      ]
    );
    if (updated.rowCount !== 1) {
      throw maintenanceError(409, "VERSION_CONFLICT", "Maintenance request changed during verification");
    }

    const instanceUpdated = await completeMaintenanceWorkflow(client, context, {
      workflowInstanceId: request.workflow_instance_id,
      requestId
    });

    await writeAudit(client, context, {
      action: "update", resourceType: "maintenance_request", resourceId: requestId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow",
      aggregateId: request.workflow_instance_id,
      aggregateVersion: instanceUpdated.rows[0].record_version,
      eventType: "com.medflow.maintenance.request.verified.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);

    const response = {
      request: updated.rows[0],
      workflow_status: instanceUpdated.rows[0].status,
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}
