import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { appendOutboxEvent, createDomainEvent } from "../integration/domain-events.js";
import {
  assertSupplyCatalogItemCreate,
  assertSupplyRequisitionCreate,
  assertSupplyRequisitionDecision
} from "./supply-requisition-contract.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;

function supplyError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertUuid(name, value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw supplyError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    throw supplyError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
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
  if (existing.rowCount !== 1) throw new Error("Supply command idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed supply idempotency record has no response");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishCommand(client, context, commandType, idempotencyKey, response) {
  const updated = await client.query(
    `UPDATE identity.command_idempotency SET response_payload=$6::jsonb
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, JSON.stringify(response)]
  );
  if (updated.rowCount !== 1) throw new Error("Supply idempotency response could not be committed");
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
  if (!context || context.permissionCode !== permission || context.purposeCode !== "operations") {
    throw supplyError(403, "AUTHORIZATION_DENIED", "The required non-clinical supply permission and operations purpose are required");
  }
}

export async function createSupplyCatalogItem(pool, context, {
  command, idempotencyKey, correlationId
}) {
  assertOperationsContext(context, "operations.supply.catalog.create");
  const input = assertSupplyCatalogItemCreate(command);
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  const commandType = "operations.supply.catalog.create";
  const digest = requestDigest(input);

  return withAuthorizedTransaction(pool, context, async client => {
    const existing = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (existing.replayed) return { ...existing.response, replayed: true };
    const result = await client.query(
      `INSERT INTO operations.supply_catalog_items (
         tenant_id, facility_id, item_code, category, label, unit_code,
         created_by_issuer, created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, item_code, category, label, unit_code, status,
         record_version, created_at`,
      [
        context.tenantId, context.facilityId, input.item_code, input.category,
        input.label, input.unit_code, context.actorIssuer, context.actorSubject
      ]
    );
    const item = result.rows[0];
    await writeAudit(client, context, {
      action: "create", resourceType: "supply_catalog_item", resourceId: item.id, correlationId
    });
    const response = { item, replayed: false };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function listSupplyCatalogItems(pool, context, {
  limit = 200, correlationId = randomUUID(), category = null
} = {}) {
  assertOperationsContext(context, "operations.supply.catalog.read");
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw supplyError(400, "INVALID_LIMIT", "limit must be between 1 and 500");
  }
  if (category !== null && !/^[a-z][a-z0-9_]{1,63}$/.test(category)) {
    throw supplyError(400, "INVALID_CATEGORY", "category has an invalid format");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT id, item_code, category, label, unit_code, status,
          record_version, created_at, updated_at
         FROM operations.supply_catalog_items
        WHERE tenant_id=$1 AND facility_id=$2
          AND ($3::text IS NULL OR category=$3)
        ORDER BY category, item_code
        LIMIT $4`,
      [context.tenantId, context.facilityId, category, limit]
    );
    await writeAudit(client, context, {
      action: "read", resourceType: "supply_catalog_item", resourceId: null, correlationId
    });
    return result.rows;
  });
}

export async function createSupplyRequisition(pool, context, {
  command, idempotencyKey, correlationId
}) {
  assertOperationsContext(context, "operations.supply.requisition.create");
  const input = assertSupplyRequisitionCreate(command);
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  const commandType = "operations.supply.requisition.create";
  const digest = requestDigest(input);

  return withAuthorizedTransaction(pool, context, async client => {
    const existing = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (existing.replayed) return { ...existing.response, replayed: true };

    const catalogIds = input.lines.map(line => line.catalog_item_id);
    const catalog = await client.query(
      `SELECT id, item_code, category, label, unit_code, status
         FROM operations.supply_catalog_items
        WHERE tenant_id=$1 AND facility_id=$2 AND id=ANY($3::uuid[])
        ORDER BY id`,
      [context.tenantId, context.facilityId, catalogIds]
    );
    if (catalog.rowCount !== catalogIds.length) {
      throw supplyError(404, "SUPPLY_CATALOG_ITEM_NOT_FOUND", "One or more catalog items do not exist in this facility");
    }
    const itemById = new Map(catalog.rows.map(row => [row.id, row]));
    for (const line of input.lines) {
      const item = itemById.get(line.catalog_item_id);
      if (!item || item.status !== "active") {
        throw supplyError(409, "SUPPLY_CATALOG_ITEM_INACTIVE", "A requisition cannot reference an inactive catalog item");
      }
    }

    const created = await client.query(
      `INSERT INTO operations.supply_requisitions (
         tenant_id, facility_id, purpose_code, requesting_service_code,
         delivery_location_code, priority, reason_code, due_at, line_count,
         created_by_issuer, created_by_subject
       ) VALUES ($1,$2,'operations',$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, requesting_service_code, delivery_location_code,
         priority, reason_code, due_at, line_count, workflow_instance_id,
         approval_status, record_version, created_at`,
      [
        context.tenantId, context.facilityId, input.requesting_service_code,
        input.delivery_location_code, input.priority, input.reason_code,
        input.due_at, input.lines.length, context.actorIssuer, context.actorSubject
      ]
    );
    const requisition = created.rows[0];
    const lines = [];
    for (const line of input.lines) {
      const item = itemById.get(line.catalog_item_id);
      const inserted = await client.query(
        `INSERT INTO operations.supply_requisition_lines (
           tenant_id, facility_id, requisition_id, line_no, catalog_item_id,
           item_code_snapshot, item_label_snapshot, category_snapshot,
           unit_code_snapshot, quantity
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING line_no, catalog_item_id, item_code_snapshot, item_label_snapshot,
           category_snapshot, unit_code_snapshot, quantity`,
        [
          context.tenantId, context.facilityId, requisition.id, line.line_no,
          line.catalog_item_id, item.item_code, item.label, item.category,
          item.unit_code, line.quantity
        ]
      );
      lines.push(inserted.rows[0]);
    }
    await writeAudit(client, context, {
      action: "create", resourceType: "supply_requisition", resourceId: requisition.id, correlationId
    });
    const response = {
      requisition: { ...requisition, status: "workflow_pending", lines },
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function listSupplyRequisitions(pool, context, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  assertOperationsContext(context, "operations.supply.requisition.read");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw supplyError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT r.id, r.requesting_service_code, r.delivery_location_code,
          r.priority, r.reason_code, r.due_at, r.line_count,
          r.workflow_instance_id, r.approval_status, r.decision_reason_code,
          r.decision_evidence_type, r.decision_source_system_code,
          r.decision_source_reference, r.decision_source_sha256,
          r.decided_by_issuer, r.decided_by_subject, r.decided_at,
          r.record_version, r.created_by_issuer, r.created_by_subject,
          r.created_at, r.updated_at, i.status AS workflow_status,
          CASE
            WHEN r.approval_status = 'approved' THEN 'approved'
            WHEN r.approval_status = 'rejected' THEN 'rejected'
            WHEN r.workflow_instance_id IS NULL THEN 'workflow_pending'
            WHEN i.status = 'cancelled' THEN 'cancelled'
            WHEN i.status = 'failed_terminal' THEN 'failed'
            WHEN i.status IN ('blocked', 'failed_recoverable') THEN 'blocked'
            WHEN i.status = 'needs_human_review' THEN 'needs_human_review'
            WHEN i.status = 'waiting_external' OR t.status = 'waiting_external' THEN 'waiting_external'
            WHEN t.status = 'completed' THEN 'awaiting_authorization'
            WHEN t.status = 'escalated' THEN 'escalated'
            WHEN t.status = 'blocked' THEN 'blocked'
            WHEN t.status = 'cancelled' THEN 'cancelled'
            WHEN t.status = 'queued' THEN 'awaiting_assignment'
            WHEN t.status = 'assigned' THEN 'assigned'
            WHEN t.status = 'in_progress' THEN 'in_progress'
            ELSE 'in_progress'
          END AS status,
          COALESCE((
            SELECT jsonb_agg(jsonb_build_object(
              'line_no', l.line_no,
              'catalog_item_id', l.catalog_item_id,
              'item_code', l.item_code_snapshot,
              'label', l.item_label_snapshot,
              'category', l.category_snapshot,
              'unit_code', l.unit_code_snapshot,
              'quantity', l.quantity
            ) ORDER BY l.line_no)
              FROM operations.supply_requisition_lines l
             WHERE l.tenant_id=r.tenant_id AND l.facility_id=r.facility_id
               AND l.requisition_id=r.id
          ), '[]'::jsonb) AS lines
         FROM operations.supply_requisitions r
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
      action: "read", resourceType: "supply_requisition", resourceId: null, correlationId
    });
    return result.rows;
  });
}

export async function decideSupplyRequisition(pool, context, {
  requisitionId, command, idempotencyKey, correlationId
}) {
  assertOperationsContext(context, "operations.supply.requisition.decide");
  assertUuid("requisition_id", requisitionId);
  requisitionId = requisitionId.toLowerCase();
  const input = assertSupplyRequisitionDecision(command);
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  const commandType = "operations.supply.requisition.decide";
  const digest = requestDigest({ requisitionId, ...input });

  return withAuthorizedTransaction(pool, context, async client => {
    const existing = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (existing.replayed) return { ...existing.response, replayed: true };
    await client.query(
      "SELECT set_config('medflow.supply_requisition_id', $1, true)",
      [requisitionId]
    );

    const selected = await client.query(
      `SELECT r.*, i.subject_type, i.subject_id, i.status AS workflow_status
         FROM operations.supply_requisitions r
         JOIN workflow.instances i
           ON i.tenant_id=r.tenant_id AND i.facility_id=r.facility_id
          AND i.purpose_code=r.purpose_code AND i.id=r.workflow_instance_id
        WHERE r.tenant_id=$1 AND r.facility_id=$2 AND r.purpose_code='operations'
          AND r.id=$3
        FOR UPDATE OF r, i`,
      [context.tenantId, context.facilityId, requisitionId]
    );
    if (selected.rowCount !== 1) {
      throw supplyError(404, "SUPPLY_REQUISITION_NOT_FOUND", "Supply requisition or workflow was not found in this facility");
    }
    const requisition = selected.rows[0];
    if (requisition.record_version !== input.expected_version) {
      throw supplyError(409, "VERSION_CONFLICT", "Supply requisition version is stale");
    }
    if (requisition.approval_status !== "pending" || requisition.workflow_status !== "in_progress" ||
        requisition.subject_type !== "supply_requisition" || requisition.subject_id !== requisitionId) {
      throw supplyError(409, "SUPPLY_REQUISITION_STATE_INVALID", "Only an active, pending supply requisition can be decided");
    }
    if (requisition.created_by_issuer === context.actorIssuer &&
        requisition.created_by_subject === context.actorSubject) {
      throw supplyError(403, "REQUESTER_CANNOT_AUTHORIZE", "The requisition requester cannot authorize their own request");
    }

    const tasks = await client.query(
      `SELECT id, status, owner_issuer, owner_subject
         FROM workflow.tasks
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND workflow_instance_id=$3
        ORDER BY created_at, id`,
      [context.tenantId, context.facilityId, requisition.workflow_instance_id]
    );
    if (tasks.rowCount !== 1 || tasks.rows[0].status !== "completed") {
      throw supplyError(409, "SUPPLY_REQUISITION_TASK_NOT_COMPLETE", "The assigned supply-chain review task must be completed before authorization");
    }
    const task = tasks.rows[0];
    if (!task.owner_issuer || !task.owner_subject ||
        (task.owner_issuer === context.actorIssuer && task.owner_subject === context.actorSubject) ||
        (task.owner_issuer === requisition.created_by_issuer && task.owner_subject === requisition.created_by_subject)) {
      throw supplyError(403, "SEPARATION_OF_DUTIES_REQUIRED", "Requester, task owner and authorizer must be three distinct principals");
    }

    const updated = await client.query(
      `UPDATE operations.supply_requisitions
          SET approval_status=$5, decision_reason_code=$6, decision_evidence_type=$7,
              decision_source_system_code=$8, decision_source_reference=$9,
              decision_source_sha256=$10, decided_by_issuer=$11, decided_by_subject=$12,
              decided_at=now(), record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND id=$3 AND record_version=$4 AND approval_status='pending'
        RETURNING id, workflow_instance_id, approval_status, decision_reason_code,
          decision_evidence_type, decision_source_system_code, decision_source_reference,
          decision_source_sha256, decided_by_issuer, decided_by_subject, decided_at, record_version`,
      [
        context.tenantId, context.facilityId, requisitionId, input.expected_version,
        input.decision, input.decision_reason_code, input.evidence_type,
        input.source_system_code, input.source_reference, input.source_sha256,
        context.actorIssuer, context.actorSubject
      ]
    );
    if (updated.rowCount !== 1) {
      throw supplyError(409, "VERSION_CONFLICT", "Supply requisition changed during authorization");
    }

    const instanceUpdated = await client.query(
      `UPDATE workflow.instances
          SET status='completed', completed_at=now(),
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND id=$3 AND subject_type='supply_requisition'
          AND subject_id=$4 AND status='in_progress'
        RETURNING record_version, status, completed_at`,
      [context.tenantId, context.facilityId, requisition.workflow_instance_id, requisitionId]
    );
    if (instanceUpdated.rowCount !== 1) {
      throw supplyError(409, "WORKFLOW_VERSION_CONFLICT", "Supply requisition workflow changed during authorization");
    }

    await writeAudit(client, context, {
      action: "update", resourceType: "supply_requisition", resourceId: requisitionId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow",
      aggregateId: requisition.workflow_instance_id,
      aggregateVersion: instanceUpdated.rows[0].record_version,
      eventType: "com.medflow.supply.requisition.decided.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);

    const response = {
      requisition: updated.rows[0],
      workflow_status: instanceUpdated.rows[0].status,
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}
