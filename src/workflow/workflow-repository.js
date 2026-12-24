import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { createDomainEvent, appendOutboxEvent, sha256Canonical } from "../integration/domain-events.js";
import { evaluateSafetyHooks } from "../clinical-pathways/engine.js";
import { SAFETY_HOOKS, POLICY_LEVELS } from "../clinical-pathways/catalog.js";
import { resolveWorkflowEvidence, assertPersistedWorkflowEvidence } from "./evidence-resolver.js";
import { scheduleWorkflowTaskDeadline, cancelWorkflowTaskDeadlineEvents } from "./workflow-sla-worker.js";
import { assertMaintenancePathwayDefinition } from "../operations/maintenance-contract.js";
import { assertSupplyRequisitionPathwayDefinition } from "../operations/supply-requisition-contract.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const REASON_PATTERN = /^[a-z][a-z0-9_-]{2,63}$/;
const MAX_TASK_DUE_IN_SECONDS = 31_536_000;
const TASK_TRANSITIONS = Object.freeze({
  assigned: new Set(["in_progress", "waiting_external", "blocked", "needs_human_review", "completed", "cancelled"]),
  in_progress: new Set(["waiting_external", "blocked", "needs_human_review", "completed", "cancelled"]),
  waiting_external: new Set(["in_progress", "blocked"]),
  blocked: new Set(["in_progress", "cancelled"]),
  needs_human_review: new Set(["in_progress", "completed", "cancelled"])
});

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

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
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
  if (existing.rowCount !== 1) throw new Error("Workflow idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed workflow idempotency record has no response");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishCommand(client, context, commandType, idempotencyKey, response) {
  const updated = await client.query(
    `UPDATE identity.command_idempotency SET response_payload = $6::jsonb
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, JSON.stringify(response)]
  );
  if (updated.rowCount !== 1) throw new Error("Workflow idempotency response could not be committed");
}

async function writeAudit(client, context, { action, resourceType, resourceId, correlationId, outcome = "allowed" }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $12, $10, $11)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      context.policyVersion, correlationId, outcome
    ]
  );
}

function assertDefinition(definition, pathwayId, pathwayVersion) {
  if (
    !definition || typeof definition !== "object" || Array.isArray(definition) ||
    !Array.isArray(definition.stages) || definition.stages.length < 1 ||
    definition.stages.length > 40 ||
    !Array.isArray(definition.transitions) || definition.transitions.length > 80 ||
    typeof definition.safety_policy_code !== "string" ||
    !/^[a-z][a-z0-9-]{2,95}$/.test(definition.safety_policy_code) ||
    !Number.isInteger(definition.safety_policy_version) || definition.safety_policy_version < 1
  ) {
    throw httpError(409, "INVALID_APPROVED_PATHWAY", "Approved pathway requires stages, explicit transitions and a pinned safety policy");
  }
  const ids = new Set();
  for (const stage of definition.stages) {
    if (
      !stage || typeof stage.id !== "string" || !/^[a-z][a-z0-9_-]{1,63}$/.test(stage.id) ||
      typeof stage.owner !== "string" || !/^[a-z][a-z0-9_]{1,63}$/.test(stage.owner) ||
      typeof (stage.title || stage.id) !== "string" ||
      (stage.title || stage.id).length < 2 || (stage.title || stage.id).length > 180 ||
      !["A", "B", "C", "D"].includes(stage.automation_class) ||
      (stage.requires_evidence !== undefined && typeof stage.requires_evidence !== "boolean") ||
      (stage.terminal !== undefined && typeof stage.terminal !== "boolean") ||
      Object.hasOwn(stage, "due_at") ||
      (stage.due_in_seconds !== undefined && stage.due_in_seconds !== null &&
        (!Number.isSafeInteger(stage.due_in_seconds) ||
          stage.due_in_seconds < 0 || stage.due_in_seconds > MAX_TASK_DUE_IN_SECONDS))
    ) {
      throw httpError(409, "INVALID_APPROVED_PATHWAY", "Approved pathway contains an invalid stage");
    }
    if (ids.has(stage.id)) throw httpError(409, "INVALID_APPROVED_PATHWAY", "Approved pathway has duplicate stage identifiers");
    ids.add(stage.id);
  }
  const transitions = new Set();
  for (const transition of definition.transitions) {
    if (!transition || !ids.has(transition.from) || !ids.has(transition.to) || transition.from === transition.to) {
      throw httpError(409, "INVALID_APPROVED_PATHWAY", "Approved pathway contains an invalid stage transition");
    }
    const key = transition.from + "->" + transition.to;
    if (transitions.has(key)) throw httpError(409, "INVALID_APPROVED_PATHWAY", "Approved pathway contains duplicate transitions");
    transitions.add(key);
  }
  const initialStageId = definition.initial_stage || definition.stages[0].id;
  if (!ids.has(initialStageId)) {
    throw httpError(409, "INVALID_APPROVED_PATHWAY", "Approved pathway initial stage is not registered");
  }
  return {
    stage: definition.stages.find(stage => stage.id === initialStageId),
    pathwayId,
    pathwayVersion,
    safetyPolicyCode: definition.safety_policy_code,
    safetyPolicyVersion: definition.safety_policy_version
  };
}

async function resolveTaskDueAt(client, stage) {
  const seconds = stage?.due_in_seconds;
  if (seconds === undefined || seconds === null) return null;
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > MAX_TASK_DUE_IN_SECONDS) {
    throw httpError(409, "INVALID_APPROVED_PATHWAY", "Stage due_in_seconds must be an integer between 0 and one year");
  }
  const result = await client.query(
    "SELECT transaction_timestamp() + ($1::integer * interval '1 second') AS due_at",
    [seconds]
  );
  return result.rows[0].due_at;
}

function assertSafetyPolicy(policy) {
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
    throw httpError(409, "INVALID_APPROVED_SAFETY_POLICY", "Approved safety policy must be an object");
  }
  if (
    typeof policy.version !== "string" || !policy.version.trim() ||
    typeof policy.approvedBy !== "string" || !policy.approvedBy.trim() ||
    typeof policy.approvedAt !== "string" || !Number.isFinite(Date.parse(policy.approvedAt)) ||
    !policy.hooks || typeof policy.hooks !== "object" || Array.isArray(policy.hooks)
  ) {
    throw httpError(409, "INVALID_APPROVED_SAFETY_POLICY", "Approved safety policy is missing approval metadata or hook configuration");
  }
  const keys = Object.keys(policy.hooks);
  if (keys.length !== SAFETY_HOOKS.length || SAFETY_HOOKS.some(hook => !Object.hasOwn(policy.hooks, hook))) {
    throw httpError(409, "INVALID_APPROVED_SAFETY_POLICY", "Approved safety policy must define all Safety Hooks exactly once");
  }
  for (const [hook, action] of Object.entries(policy.hooks)) {
    if (!POLICY_LEVELS.includes(action)) {
      throw httpError(409, "INVALID_APPROVED_SAFETY_POLICY", "Approved safety policy contains an unsupported action for " + hook);
    }
  }
}
function publicTask(row) {
  return {
    id: row.id,
    workflow_instance_id: row.workflow_instance_id,
    pathway_id: row.pathway_id,
    pathway_version: row.pathway_version,
    encounter_id: row.encounter_id,
    patient_id: row.patient_id,
    subject_type: row.subject_type ?? (row.encounter_id ? "encounter" : null),
    subject_id: row.subject_id ?? row.encounter_id ?? null,
    stage_id: row.stage_id,
    task_type: row.task_type,
    title: row.title,
    status: row.status,
    priority: row.priority,
    owner_role_code: row.owner_role_code,
    owner_issuer: row.owner_issuer,
    owner_subject: row.owner_subject,
    requires_evidence: row.requires_evidence,
    evidence_refs: row.evidence_refs,
    due_at: row.due_at,
    record_version: row.record_version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    assigned_at: row.assigned_at,
    completed_at: row.completed_at
  };
}

function assertEvidenceRefs(value) {
  const media = /^urn:medflow:evidence:capture-media:[0-9a-f-]{36}:[a-f0-9]{64}$/i;
  const field = /^urn:medflow:evidence:capture-field:[0-9a-f-]{36}:(?:name|age|sex|encounter|service)$/i;
  const identity = /^urn:medflow:evidence:identity-decision:[0-9a-f-]{36}:[0-9a-f-]{36}$/i;
  if (!Array.isArray(value) || value.length > 20 || value.some(ref =>
    typeof ref !== "string" || ref.length > 512 ||
    !(media.test(ref) || field.test(ref) || identity.test(ref))
  )) {
    throw httpError(400, "INVALID_EVIDENCE_REFERENCES",
      "Evidence references must identify a Capture media object, accepted Capture field or reviewed identity decision");
  }
  return [...new Set(value)];
}

export async function startWorkflowForEncounter(pool, context, {
  encounterId, pathwayId, pathwayVersion, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.instance.start") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow start permission is required");
  }
  assertUuid("encounter_id", encounterId);
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (typeof pathwayId !== "string" || !/^[a-z][a-z0-9-]{2,95}$/.test(pathwayId) ||
      !Number.isInteger(pathwayVersion) || pathwayVersion < 1) {
    throw httpError(400, "INVALID_PATHWAY_REFERENCE", "A pathway identifier and positive version are required");
  }
  const commandType = "workflow.instance.start";
  const payload = { encounterId, pathwayId, pathwayVersion };
  const digest = requestDigest(payload);

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const encounter = await client.query(
      `SELECT patient_id, status FROM patient_administration.encounters
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4`,
      [context.tenantId, context.facilityId, context.purposeCode, encounterId]
    );
    if (encounter.rowCount !== 1) throw httpError(404, "ENCOUNTER_NOT_FOUND", "Encounter was not found in this facility");
    if (!["registered", "in_progress", "on_hold"].includes(encounter.rows[0].status)) {
      throw httpError(409, "ENCOUNTER_NOT_ACTIVE", "A workflow cannot be started for a terminal encounter");
    }

    const definitionRow = await client.query(
      `SELECT definition, definition_sha256 FROM workflow.pathway_definitions
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND pathway_id = $4 AND version = $5 AND status = 'approved'`,
      [context.tenantId, context.facilityId, context.purposeCode, pathwayId, pathwayVersion]
    );
    if (definitionRow.rowCount !== 1) {
      throw httpError(409, "APPROVED_PATHWAY_NOT_FOUND", "No institution-approved version of this pathway is available");
    }
    if (sha256Canonical(definitionRow.rows[0].definition) !== definitionRow.rows[0].definition_sha256) {
      throw httpError(409, "APPROVED_PATHWAY_HASH_MISMATCH", "Approved pathway definition hash does not match its stored content");
    }
    const stageInfo = assertDefinition(definitionRow.rows[0].definition, pathwayId, pathwayVersion);
    const safetyPolicyRow = await client.query(
      `SELECT policy, policy_sha256 FROM workflow.safety_policy_versions
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND safety_policy_code = $4 AND version = $5 AND status = 'approved'`,
      [context.tenantId, context.facilityId, context.purposeCode,
        stageInfo.safetyPolicyCode, stageInfo.safetyPolicyVersion]
    );
    if (safetyPolicyRow.rowCount !== 1) {
      throw httpError(409, "APPROVED_SAFETY_POLICY_NOT_FOUND", "The pathway's institution-approved Safety Hook policy is unavailable");
    }
    if (sha256Canonical(safetyPolicyRow.rows[0].policy) !== safetyPolicyRow.rows[0].policy_sha256) {
      throw httpError(409, "APPROVED_SAFETY_POLICY_HASH_MISMATCH", "Safety Hook policy hash does not match its stored content");
    }
    assertSafetyPolicy(safetyPolicyRow.rows[0].policy);
    const instanceId = randomUUID();
    const taskId = randomUUID();
    const instance = await client.query(
      `INSERT INTO workflow.instances (
         tenant_id, facility_id, purpose_code, id, pathway_id, pathway_version, definition_sha256,
         safety_policy_code, safety_policy_version, safety_policy_sha256,
         patient_id, encounter_id, subject_type, subject_id, current_stage, status, record_version, correlation_id,
         started_by_issuer, started_by_subject
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'encounter', $13, $14, 'in_progress', 1, $15, $16, $17)
       RETURNING id, pathway_id, pathway_version, definition_sha256,
         safety_policy_code, safety_policy_version, safety_policy_sha256,
         patient_id, encounter_id, subject_type, subject_id, current_stage,
         status, record_version, correlation_id, created_at, updated_at`,
      [
        context.tenantId, context.facilityId, context.purposeCode, instanceId, pathwayId, pathwayVersion,
        definitionRow.rows[0].definition_sha256,
        stageInfo.safetyPolicyCode, stageInfo.safetyPolicyVersion, safetyPolicyRow.rows[0].policy_sha256,
        encounter.rows[0].patient_id, encounterId, encounterId, stageInfo.stage.id, correlationId,
        context.actorIssuer, context.actorSubject
      ]
    );
    const stage = stageInfo.stage;
    const dueAt = await resolveTaskDueAt(client, stage);
    const task = await client.query(
      `INSERT INTO workflow.tasks (
         tenant_id, facility_id, purpose_code, id, workflow_instance_id, stage_id, task_type, title,
         status, priority, owner_role_code, requires_evidence, due_at,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'queued', $9, $10, $11, $12, $13, $14)
       RETURNING *`,
      [
        context.tenantId, context.facilityId, context.purposeCode, taskId, instanceId, stage.id, stage.id,
        stage.title || stage.id, ["low", "normal", "high", "urgent"].includes(stage.priority) ? stage.priority : "normal",
        stage.owner, stage.requires_evidence === true, dueAt,
        context.actorIssuer, context.actorSubject
      ]
    );
    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status, actor_issuer, actor_subject,
         reason_code, evidence_refs, task_record_version, correlation_id
       ) VALUES ($1, $2, $3, $4, NULL, 'queued', $5, $6, 'workflow_started', '[]'::jsonb, 1, $7)`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId, context.actorIssuer, context.actorSubject, correlationId]
    );
    const slaEventId = task.rows[0].due_at
      ? await scheduleWorkflowTaskDeadline(client, context, {
        taskId, dueAt: task.rows[0].due_at, correlationId
      })
      : null;
    await writeAudit(client, context, {
      action: "create", resourceType: "workflow_instance", resourceId: instanceId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: instanceId, aggregateVersion: 1,
      eventType: "com.medflow.workflow.instance-started.v1", correlationId
    });
    await appendOutboxEvent(client, context, event);

    const response = {
      instance: instance.rows[0],
      initial_task: publicTask({ ...task.rows[0], pathway_id: pathwayId, pathway_version: pathwayVersion,
        encounter_id: encounterId, patient_id: encounter.rows[0].patient_id }),
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function listWorkflowTasks(pool, context, { limit = 100, correlationId = randomUUID() } = {}) {
  if (!["workflow.task.read", "workflow.task.claim", "workflow.task.update", "workflow.task.escalate"].includes(context.permissionCode)) {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow task read permission is required");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT t.*, i.pathway_id, i.pathway_version, i.encounter_id, i.patient_id, i.subject_type, i.subject_id
         FROM workflow.tasks AS t
         JOIN workflow.instances AS i
           ON i.tenant_id = t.tenant_id AND i.facility_id = t.facility_id
          AND i.purpose_code = t.purpose_code AND i.id = t.workflow_instance_id
        WHERE t.tenant_id = $2 AND t.facility_id = $3 AND t.purpose_code = $7
          AND (t.owner_role_code = $4 OR (t.owner_issuer = $5 AND t.owner_subject = $6))
        ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
          t.due_at NULLS LAST, t.created_at
        LIMIT $1`,
      [limit, context.tenantId, context.facilityId, context.roleCode, context.actorIssuer, context.actorSubject, context.purposeCode]
    );
    await writeAudit(client, context, {
      action: "read", resourceType: "workflow_task", resourceId: null, correlationId
    });
    return result.rows.map(publicTask);
  });
}

export async function getWorkflowInstance(pool, context, { instanceId, correlationId = randomUUID() }) {
  if (!["workflow.instance.read", "workflow.task.read", "workflow.task.claim", "workflow.task.update", "workflow.task.escalate"].includes(context.permissionCode)) {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow read permission is required");
  }
  assertUuid("instance_id", instanceId);
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const instance = await client.query(
      `SELECT id, pathway_id, pathway_version, definition_sha256,
          safety_policy_code, safety_policy_version, safety_policy_sha256,
          patient_id, encounter_id, subject_type, subject_id, current_stage, status, record_version, correlation_id,
          created_at, updated_at, completed_at
         FROM workflow.instances WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId]
    );
    if (instance.rowCount !== 1) throw httpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance was not found");
    const tasks = await client.query(
      `SELECT t.*, i.pathway_id, i.pathway_version, i.encounter_id, i.patient_id, i.subject_type, i.subject_id
         FROM workflow.tasks t JOIN workflow.instances i
           ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
        WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.workflow_instance_id=$4
        ORDER BY t.created_at, t.id`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId]);
    const evaluations = await client.query(
      `SELECT id, from_stage, target_stage, safety_policy_code, safety_policy_version,
          facts_sha256, findings, decision, evaluated_by_issuer, evaluated_by_subject,
          correlation_id, evaluated_at
         FROM workflow.safety_evaluations
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND workflow_instance_id=$4
        ORDER BY evaluated_at, id`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId]
    );
    const transitions = await client.query(
      `SELECT id, safety_evaluation_id, from_stage, to_stage, instance_record_version,
          reason_code, actor_issuer, actor_subject, correlation_id, occurred_at
         FROM workflow.stage_transitions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND workflow_instance_id=$4
        ORDER BY occurred_at, id`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId]
    );
    const evidence = await client.query(
      `SELECT task_id, evidence_ref, evidence_type, source_resource_id, source_subresource_key,
          source_sha256, source_version, source_state, source_reviewed_by_issuer,
          source_reviewed_by_subject, source_reviewed_at, attached_at
         FROM workflow.task_evidence
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND task_id IN (SELECT id FROM workflow.tasks
            WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND workflow_instance_id=$4)
        ORDER BY attached_at, id`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId]
    );
    const evidenceByTask = new Map();
    for (const item of evidence.rows) {
      const items = evidenceByTask.get(item.task_id) || [];
      items.push({
        evidence_ref: item.evidence_ref,
        evidence_type: item.evidence_type,
        source_resource_id: item.source_resource_id,
        source_subresource_key: item.source_subresource_key,
        source_sha256: item.source_sha256,
        source_version: item.source_version,
        source_state: item.source_state,
        source_reviewed_by: { issuer: item.source_reviewed_by_issuer, subject: item.source_reviewed_by_subject },
        source_reviewed_at: item.source_reviewed_at,
        attached_at: item.attached_at
      });
      evidenceByTask.set(item.task_id, items);
    }
    await writeAudit(client, context, {
      action: "read", resourceType: "workflow_instance", resourceId: instanceId, correlationId
    });
    return {
      instance: instance.rows[0],
      tasks: tasks.rows.map(task => ({
        ...publicTask(task),
        verified_evidence: evidenceByTask.get(task.id) || []
      })),
      safety_evaluations: evaluations.rows,
      stage_transitions: transitions.rows
    };
  });
}

export async function claimWorkflowTask(pool, context, {
  taskId, expectedVersion, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.task.claim") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow task claim permission is required");
  }
  assertUuid("task_id", taskId);
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  const commandType = "workflow.task.claim";
  const digest = requestDigest({ taskId, expectedVersion });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };
    const selected = await client.query(
      `SELECT t.*, i.record_version AS instance_version, i.pathway_id, i.pathway_version,
          i.encounter_id, i.patient_id, i.subject_type, i.subject_id
         FROM workflow.tasks t JOIN workflow.instances i
           ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
        WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.id=$4 FOR UPDATE OF t, i`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId]);
    if (selected.rowCount !== 1) throw httpError(404, "WORKFLOW_TASK_NOT_FOUND", "Workflow task was not found");
    const row = selected.rows[0];
    if (row.record_version !== expectedVersion) throw httpError(409, "VERSION_CONFLICT", "Workflow task version is stale");
    if (row.owner_role_code !== context.roleCode) throw httpError(403, "TASK_ROLE_MISMATCH", "The authenticated role does not own this task type");
    if (row.status !== "queued" || row.owner_issuer !== null) throw httpError(409, "TASK_NOT_CLAIMABLE", "Only an unassigned queued task can be claimed");
    const changed = await client.query(
      `UPDATE workflow.tasks SET status='assigned', owner_issuer=$5, owner_subject=$6,
          assigned_at=now(), record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING *`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId, context.actorIssuer, context.actorSubject]
    );
    const task = changed.rows[0];
    const reasonCode = "task_claimed";
    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status, actor_issuer, actor_subject,
         reason_code, evidence_refs, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId, row.status, task.status, context.actorIssuer,
        context.actorSubject, reasonCode, JSON.stringify([]), task.record_version, correlationId]
    );
    const updatedInstance = await client.query(
      `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 RETURNING record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, row.workflow_instance_id]
    );
    await writeAudit(client, context, {
      action: "update", resourceType: "workflow_task", resourceId: taskId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: row.workflow_instance_id,
      aggregateVersion: updatedInstance.rows[0].record_version,
      eventType: "com.medflow.workflow.task-claimed.v1", correlationId
    });
    await appendOutboxEvent(client, context, event);
    const response = { task: publicTask({ ...task, pathway_id: row.pathway_id,
      pathway_version: row.pathway_version, encounter_id: row.encounter_id, patient_id: row.patient_id }),
      event_id: event.id, replayed: false };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function transitionWorkflowTask(pool, context, {
  taskId, operation, expectedVersion, reasonCode, evidenceRefs = [],
  idempotencyKey, correlationId
}) {
  if (!["workflow.task.update", "workflow.task.escalate"].includes(context.permissionCode)) {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow task update permission is required");
  }
  assertUuid("task_id", taskId);
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  if (!REASON_PATTERN.test(reasonCode || "")) {
    throw httpError(400, "INVALID_REASON_CODE", "A bounded reason_code is required");
  }
  const targetStatus = context.permissionCode === "workflow.task.escalate"
    ? (operation === "escalate" ? "escalated" : null)
    : ({
      start: "in_progress", wait: "waiting_external", block: "blocked",
      review: "needs_human_review", complete: "completed", cancel: "cancelled"
    })[operation];
  if (!targetStatus) throw httpError(400, "INVALID_TASK_OPERATION", "Unsupported workflow task operation");
  const refs = assertEvidenceRefs(evidenceRefs);
  const commandType = context.permissionCode === "workflow.task.escalate"
    ? "workflow.task.escalate" : "workflow.task.update";
  const digest = requestDigest({ taskId, operation, expectedVersion, reasonCode, evidenceRefs: refs });

  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };
    const selected = await client.query(
      `SELECT t.*, i.record_version AS instance_version, i.pathway_id, i.pathway_version,
          i.encounter_id, i.patient_id, i.subject_type, i.subject_id
         FROM workflow.tasks t JOIN workflow.instances i
           ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
        WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.id=$4 FOR UPDATE OF t, i`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId]);
    if (selected.rowCount !== 1) throw httpError(404, "WORKFLOW_TASK_NOT_FOUND", "Workflow task was not found");
    const row = selected.rows[0];
    if (row.record_version !== expectedVersion) throw httpError(409, "VERSION_CONFLICT", "Workflow task version is stale");
    if (row.owner_issuer !== context.actorIssuer || row.owner_subject !== context.actorSubject) {
      throw httpError(403, "TASK_NOT_OWNED_BY_ACTOR", "Only the accountable task owner may update or escalate it");
    }
    const activeHandoff = await client.query(
      `SELECT id FROM workflow.handoffs
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND task_id=$4 AND status='pending'`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId]
    );
    if (activeHandoff.rowCount > 0) {
      throw httpError(409, "WORKFLOW_HANDOFF_PENDING",
        "The task is awaiting an explicit recipient response; update, escalation and completion are blocked");
    }
    if (context.permissionCode === "workflow.task.update" &&
        !TASK_TRANSITIONS[row.status]?.has(targetStatus)) {
      throw httpError(409, "INVALID_TASK_TRANSITION", "Workflow task transition is not allowed");
    }
    if (targetStatus === "completed" && row.requires_evidence && refs.length === 0) {
      throw httpError(409, "TASK_EVIDENCE_REQUIRED", "This task requires at least one evidence reference");
    }
    const mergedRefs = [...new Set([...(row.evidence_refs || []), ...refs])];
    for (const evidenceRef of refs) {
      const resolved = await resolveWorkflowEvidence(client, context, {
        evidenceRef, patientId: row.patient_id, encounterId: row.encounter_id
      });
      const inserted = await client.query(
        `INSERT INTO workflow.task_evidence (
           tenant_id, facility_id, purpose_code, task_id, evidence_ref, evidence_type,
           source_resource_id, source_subresource_key, source_sha256, source_version,
           source_state, source_reviewed_by_issuer, source_reviewed_by_subject,
           source_reviewed_at, attached_by_issuer, attached_by_subject, correlation_id
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
         ON CONFLICT (tenant_id, facility_id, purpose_code, task_id, evidence_ref) DO NOTHING
         RETURNING id`,
        [
          context.tenantId, context.facilityId, context.purposeCode, taskId,
          resolved.evidence_ref, resolved.evidence_type, resolved.source_resource_id,
          resolved.source_subresource_key, resolved.source_sha256, resolved.source_version,
          resolved.source_state, resolved.source_reviewed_by_issuer, resolved.source_reviewed_by_subject,
          resolved.source_reviewed_at, context.actorIssuer, context.actorSubject, correlationId
        ]
      );
      if (inserted.rowCount === 1) {
        await writeAudit(client, context, {
          action: "create",
          resourceType: "workflow_task_evidence",
          resourceId: inserted.rows[0].id,
          correlationId
        });
      }
      if (inserted.rowCount === 0) {
        const existingEvidence = await client.query(
          `SELECT source_sha256, source_version, source_state
             FROM workflow.task_evidence
            WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
              AND task_id=$4 AND evidence_ref=$5`,
          [context.tenantId, context.facilityId, context.purposeCode, taskId, evidenceRef]
        );
        if (existingEvidence.rowCount !== 1 ||
            existingEvidence.rows[0].source_sha256 !== resolved.source_sha256 ||
            existingEvidence.rows[0].source_version !== resolved.source_version ||
            existingEvidence.rows[0].source_state !== resolved.source_state) {
          throw httpError(409, "WORKFLOW_EVIDENCE_SOURCE_CHANGED", "An evidence reference no longer matches its immutable source snapshot");
        }
      }
    }
    if (targetStatus === "completed" && row.requires_evidence && mergedRefs.length === 0) {
      throw httpError(409, "TASK_EVIDENCE_REQUIRED", "This task requires at least one verified evidence reference");
    }
    if (targetStatus === "completed" && mergedRefs.length > 0) {
      await assertPersistedWorkflowEvidence(client, context, {
        taskId, patientId: row.patient_id, encounterId: row.encounter_id, evidenceRefs: mergedRefs
      });
    }
    const changed = await client.query(
      `UPDATE workflow.tasks SET status=$5, evidence_refs=$6::jsonb,
          completed_at=CASE WHEN $5='completed' THEN now() ELSE completed_at END,
          record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 RETURNING *`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId, targetStatus, JSON.stringify(mergedRefs)]
    );
    const task = changed.rows[0];
    const cancelledSlaEvents = ["completed", "cancelled", "escalated"].includes(targetStatus)
      ? await cancelWorkflowTaskDeadlineEvents(client, context, {
        taskId, taskTerminalStatus: targetStatus, correlationId
      })
      : 0;
    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status, actor_issuer, actor_subject,
         reason_code, evidence_refs, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12)`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId, row.status, targetStatus, context.actorIssuer,
        context.actorSubject, reasonCode, JSON.stringify(refs), task.record_version, correlationId]
    );
    const updatedInstance = await client.query(
      `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 RETURNING record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, row.workflow_instance_id]
    );
    await writeAudit(client, context, {
      action: "update",
      resourceType: "workflow_task", resourceId: taskId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: row.workflow_instance_id,
      aggregateVersion: updatedInstance.rows[0].record_version,
      eventType: context.permissionCode === "workflow.task.escalate"
        ? "com.medflow.workflow.task-escalated.v1" : "com.medflow.workflow.task-transitioned.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);
    const response = {
      task: {
        ...publicTask({ ...task, pathway_id: row.pathway_id, pathway_version: row.pathway_version,
          encounter_id: row.encounter_id, patient_id: row.patient_id }),
        verified_evidence: (await client.query(
          `SELECT evidence_ref, evidence_type, source_resource_id, source_subresource_key,
              source_sha256, source_version, source_state, source_reviewed_by_issuer,
              source_reviewed_by_subject, source_reviewed_at, attached_at
             FROM workflow.task_evidence
            WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND task_id=$4
            ORDER BY attached_at, id`,
          [context.tenantId, context.facilityId, context.purposeCode, taskId]
        )).rows.map(item => ({
          evidence_ref: item.evidence_ref, evidence_type: item.evidence_type,
          source_resource_id: item.source_resource_id, source_subresource_key: item.source_subresource_key,
          source_sha256: item.source_sha256, source_version: item.source_version, source_state: item.source_state,
          source_reviewed_by: { issuer: item.source_reviewed_by_issuer, subject: item.source_reviewed_by_subject },
          source_reviewed_at: item.source_reviewed_at, attached_at: item.attached_at
        }))
      },
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}


export async function advanceWorkflowStage(pool, context, {
  instanceId, targetStage, expectedVersion, reasonCode, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.stage.advance") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow stage advance permission is required");
  }
  assertUuid("instance_id", instanceId);
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  if (!REASON_PATTERN.test(reasonCode || "")) {
    throw httpError(400, "INVALID_REASON_CODE", "A bounded reason_code is required");
  }
  if (typeof targetStage !== "string" || !/^[a-z][a-z0-9_-]{1,63}$/.test(targetStage)) {
    throw httpError(400, "INVALID_TARGET_STAGE", "target_stage must be a registered stage identifier");
  }

  const commandType = "workflow.stage.advance";
  const digest = requestDigest({ instanceId, targetStage, expectedVersion, reasonCode });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const selected = await client.query(
      `SELECT i.id, i.pathway_id, i.pathway_version, i.definition_sha256,
          i.safety_policy_code, i.safety_policy_version, i.safety_policy_sha256,
          i.patient_id, i.encounter_id, i.current_stage, i.status, i.record_version,
          d.definition, d.definition_sha256 AS current_definition_sha256,
          p.policy, p.policy_sha256 AS current_policy_sha256
         FROM workflow.instances i
         JOIN workflow.pathway_definitions d
           ON d.tenant_id=i.tenant_id AND d.facility_id=i.facility_id
          AND d.purpose_code=i.purpose_code AND d.pathway_id=i.pathway_id
          AND d.version=i.pathway_version AND d.status='approved'
         JOIN workflow.safety_policy_versions p
           ON p.tenant_id=i.tenant_id AND p.facility_id=i.facility_id
          AND p.purpose_code=i.purpose_code AND p.safety_policy_code=i.safety_policy_code
          AND p.version=i.safety_policy_version AND p.status='approved'
        WHERE i.tenant_id=$1 AND i.facility_id=$2 AND i.purpose_code=$3 AND i.id=$4
        FOR UPDATE OF i`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId]
    );
    if (selected.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_INSTANCE_NOT_FOUND", "Workflow instance or its approved policy snapshot was not found");
    }
    const row = selected.rows[0];
    if (row.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Workflow instance version is stale");
    }
    if (row.status !== "in_progress" && row.status !== "waiting_external" && row.status !== "needs_human_review") {
      throw httpError(409, "WORKFLOW_NOT_ADVANCEABLE", "Workflow instance is not in an advanceable state");
    }
    if (sha256Canonical(row.definition) !== row.current_definition_sha256 ||
        row.current_definition_sha256 !== row.definition_sha256) {
      throw httpError(409, "APPROVED_PATHWAY_HASH_MISMATCH", "Pinned pathway definition hash no longer matches");
    }
    if (sha256Canonical(row.policy) !== row.current_policy_sha256 ||
        row.current_policy_sha256 !== row.safety_policy_sha256) {
      throw httpError(409, "APPROVED_SAFETY_POLICY_HASH_MISMATCH", "Pinned Safety Hook policy hash no longer matches");
    }
    assertSafetyPolicy(row.policy);
    const stageInfo = assertDefinition(row.definition, row.pathway_id, row.pathway_version);
    if (stageInfo.safetyPolicyCode !== row.safety_policy_code ||
        stageInfo.safetyPolicyVersion !== row.safety_policy_version) {
      throw httpError(409, "WORKFLOW_POLICY_PIN_MISMATCH", "Workflow policy pin differs from its approved pathway definition");
    }
    const currentStage = row.definition.stages.find(stage => stage.id === row.current_stage);
    const nextStage = row.definition.stages.find(stage => stage.id === targetStage);
    if (!currentStage || !nextStage ||
        !row.definition.transitions.some(transition =>
          transition.from === row.current_stage && transition.to === targetStage)) {
      throw httpError(409, "TRANSITION_NOT_IN_APPROVED_PATHWAY", "Requested stage transition is not in the pinned approved pathway");
    }

    const currentTasks = await client.query(
      `SELECT id, status, requires_evidence, evidence_refs
         FROM workflow.tasks
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND workflow_instance_id=$4 AND stage_id=$5`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId, row.current_stage]
    );
    if (currentTasks.rowCount < 1 || currentTasks.rows.some(task => task.status !== "completed")) {
      throw httpError(409, "STAGE_TASKS_INCOMPLETE", "Every task in the current stage must be completed before stage advancement");
    }
    for (const task of currentTasks.rows) {
      const refs = Array.isArray(task.evidence_refs) ? task.evidence_refs : [];
      if (task.requires_evidence && refs.length < 1) {
        throw httpError(409, "STAGE_EVIDENCE_INCOMPLETE", "A task requiring evidence has no retained evidence reference");
      }
      if (refs.length > 0) {
        try {
          await assertPersistedWorkflowEvidence(client, context, {
            taskId: task.id, patientId: row.patient_id, encounterId: row.encounter_id, evidenceRefs: refs
          });
        } catch (error) {
          throw httpError(409, "STAGE_EVIDENCE_NOT_VERIFIED",
            error.code === "WORKFLOW_EVIDENCE_NOT_VERIFIED"
              ? error.message : "A stage evidence source is no longer verified");
        }
      }
    }

    const patient = await client.query(
      `SELECT p.identity_state
         FROM patient_administration.patients p
        WHERE p.tenant_id=$1 AND p.id=$2
          AND EXISTS (
            SELECT 1 FROM patient_administration.patient_access_scopes pas
             WHERE pas.tenant_id=p.tenant_id AND pas.patient_id=p.id
               AND pas.facility_id=$3 AND pas.purpose_code=$4
               AND (pas.expires_at IS NULL OR pas.expires_at > now())
          )`,
      [context.tenantId, row.patient_id, context.facilityId, context.purposeCode]
    );
    if (patient.rowCount !== 1) {
      throw httpError(404, "PATIENT_NOT_FOUND", "Patient is not available in the workflow's authorized purpose scope");
    }

    // Missing domains are explicit unknowns; this resolver does not infer that absent records mean a negative finding.
    const safetyFacts = {
      identity: {
        verified: patient.rows[0].identity_state === "verified",
        match: patient.rows[0].identity_state === "entered_in_error" ? false : undefined
      },
      allergy: { status: "unknown" },
      diagnostic: { status: "unknown" },
      deterioration: { status: "unknown" },
      medication: { status: "unknown" },
      consent: { status: "unknown" },
      handoff: { status: "unknown" },
      discharge: { status: "unknown" },
      followUp: { status: "unknown" },
      supervision: { status: "unknown" }
    };
    const findings = evaluateSafetyHooks(safetyFacts, row.policy);
    const blockingFindings = findings.filter(item => item.action === "block");
    const reviewFindings = findings.filter(item => item.action === "confirm" || item.action === "escalate");
    const decision = blockingFindings.length > 0 ? "blocked"
      : reviewFindings.length > 0 ? "human_review" : "allowed";
    const factsSha256 = sha256Canonical({
      identity_state: patient.rows[0].identity_state,
      other_domains: "not_connected_unknown"
    });
    const evaluationId = randomUUID();
    await client.query(
      `INSERT INTO workflow.safety_evaluations (
         tenant_id, facility_id, purpose_code, id, workflow_instance_id,
         from_stage, target_stage, safety_policy_code, safety_policy_version,
         safety_policy_sha256, facts_sha256, findings, decision,
         evaluated_by_issuer, evaluated_by_subject, correlation_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, evaluationId, instanceId,
        row.current_stage, targetStage, row.safety_policy_code, row.safety_policy_version,
        row.safety_policy_sha256, factsSha256, JSON.stringify(findings), decision,
        context.actorIssuer, context.actorSubject, correlationId
      ]
    );

    if (decision !== "allowed") {
      await writeAudit(client, context, {
        action: "update", resourceType: "workflow_safety_evaluation", resourceId: evaluationId,
        correlationId, outcome: "denied"
      });
      const response = {
        advanced: false,
        decision,
        reason: decision === "blocked" ? "SAFETY_POLICY_BLOCKED" : "HUMAN_REVIEW_REQUIRED",
        evaluation_id: evaluationId,
        from_stage: row.current_stage,
        target_stage: targetStage,
        findings,
        replayed: false
      };
      await finishCommand(client, context, commandType, idempotencyKey, response);
      return response;
    }

    const terminal = nextStage.terminal === true;
    const updated = await client.query(
      `UPDATE workflow.instances
          SET current_stage=$5,
              status=$6,
              completed_at=CASE WHEN $6='completed' THEN now() ELSE NULL END,
              record_version=record_version+1,
              updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING record_version, status, current_stage, completed_at`,
      [context.tenantId, context.facilityId, context.purposeCode, instanceId,
        targetStage, terminal ? "completed" : "in_progress"]
    );
    const instanceVersion = updated.rows[0].record_version;
    await client.query(
      `INSERT INTO workflow.stage_transitions (
         tenant_id, facility_id, purpose_code, workflow_instance_id, safety_evaluation_id,
         from_stage, to_stage, instance_record_version, reason_code, actor_issuer, actor_subject,
         correlation_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, instanceId, evaluationId,
        row.current_stage, targetStage, instanceVersion, reasonCode,
        context.actorIssuer, context.actorSubject, correlationId
      ]
    );

    let nextTask = null;
    if (!terminal) {
      const taskId = randomUUID();
      const dueAt = await resolveTaskDueAt(client, nextStage);
      const created = await client.query(
        `INSERT INTO workflow.tasks (
           tenant_id, facility_id, purpose_code, id, workflow_instance_id, stage_id, task_type,
           title, status, priority, owner_role_code, requires_evidence, due_at,
           created_by_issuer, created_by_subject
         ) VALUES ($1,$2,$3,$4,$5,$6,$6,$7,'queued',$8,$9,$10,$11,$12,$13)
         RETURNING *`,
        [
          context.tenantId, context.facilityId, context.purposeCode, taskId, instanceId,
          targetStage, nextStage.title || nextStage.id,
          ["low", "normal", "high", "urgent"].includes(nextStage.priority) ? nextStage.priority : "normal",
          nextStage.owner, nextStage.requires_evidence === true, dueAt,
          context.actorIssuer, context.actorSubject
        ]
      );
      nextTask = publicTask({
        ...created.rows[0], pathway_id: row.pathway_id, pathway_version: row.pathway_version,
        encounter_id: row.encounter_id, patient_id: row.patient_id
      });
      await client.query(
        `INSERT INTO workflow.task_transitions (
           tenant_id, facility_id, purpose_code, task_id, from_status, to_status,
           actor_issuer, actor_subject, reason_code, evidence_refs, task_record_version, correlation_id
         ) VALUES ($1,$2,$3,$4,NULL,'queued',$5,$6,'stage_entered','[]'::jsonb,1,$7)`,
        [context.tenantId, context.facilityId, context.purposeCode, taskId,
          context.actorIssuer, context.actorSubject, correlationId]
      );
      if (created.rows[0].due_at) {
        await scheduleWorkflowTaskDeadline(client, context, {
          taskId, dueAt: created.rows[0].due_at, correlationId
        });
      }
    }

    await writeAudit(client, context, {
      action: "update", resourceType: "workflow_stage_transition", resourceId: instanceId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: instanceId, aggregateVersion: instanceVersion,
      eventType: "com.medflow.workflow.stage-advanced.v1", correlationId
    });
    await appendOutboxEvent(client, context, event);
    const response = {
      advanced: true,
      decision: "allowed",
      evaluation_id: evaluationId,
      transition: {
        from_stage: row.current_stage, to_stage: targetStage,
        instance_record_version: instanceVersion, status: updated.rows[0].status
      },
      next_task: nextTask,
      safety_findings: findings,
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}



function assertHandoffReasonCode(reasonCode) {
  if (!REASON_PATTERN.test(reasonCode || "")) {
    throw httpError(400, "INVALID_REASON_CODE", "A bounded handoff reason_code is required");
  }
}

function publicHandoff(row) {
  return {
    id: row.id,
    task_id: row.task_id,
    source_role_code: row.source_role_code,
    source_owner_issuer: row.source_owner_issuer,
    source_owner_subject: row.source_owner_subject,
    target_role_code: row.target_role_code,
    requested_by_issuer: row.requested_by_issuer,
    requested_by_subject: row.requested_by_subject,
    reason_code: row.reason_code,
    status: row.status,
    responded_by_issuer: row.responded_by_issuer,
    responded_by_subject: row.responded_by_subject,
    responded_at: row.responded_at,
    response_reason_code: row.response_reason_code,
    record_version: row.record_version,
    waiting_task_record_version: row.waiting_task_record_version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    task_status: row.task_status ?? null,
    task_owner_role_code: row.task_owner_role_code ?? null,
    task_owner_issuer: row.task_owner_issuer ?? null,
    task_owner_subject: row.task_owner_subject ?? null,
    task_record_version: row.task_record_version_current ?? null
  };
}

export async function createWorkflowTaskHandoff(pool, context, {
  taskId, targetRoleCode, expectedVersion, reasonCode, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.handoff.create") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow handoff create permission is required");
  }
  assertUuid("task_id", taskId);
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertHandoffReasonCode(reasonCode);
  if (typeof targetRoleCode !== "string" || !/^[a-z][a-z0-9_]{1,63}$/.test(targetRoleCode)) {
    throw httpError(400, "INVALID_TARGET_ROLE", "target_role_code must be a valid institutional role code");
  }
  if (targetRoleCode === context.roleCode) {
    throw httpError(409, "HANDOFF_TARGET_ROLE_UNCHANGED", "A handoff must target a different institutional role");
  }

  const commandType = "workflow.handoff.create";
  const digest = requestDigest({ taskId, targetRoleCode, expectedVersion, reasonCode });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const selected = await client.query(
      `SELECT t.*, i.record_version AS instance_version, i.pathway_id, i.pathway_version,
          i.encounter_id, i.patient_id, i.subject_type, i.subject_id
         FROM workflow.tasks t
         JOIN workflow.instances i
           ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id
          AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
        WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.id=$4
        FOR UPDATE OF t, i`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId]
    );
    if (selected.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_TASK_NOT_FOUND", "Workflow task was not found");
    }
    const task = selected.rows[0];
    if (task.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Workflow task version is stale");
    }
    if (task.owner_issuer !== context.actorIssuer || task.owner_subject !== context.actorSubject ||
        task.owner_role_code !== context.roleCode) {
      throw httpError(403, "TASK_NOT_OWNED_BY_ACTOR", "Only the current accountable task owner may request a handoff");
    }
    const activeHandoff = await client.query(
      `SELECT 1 FROM workflow.handoffs
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND task_id=$4 AND status='pending'`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId]
    );
    if (activeHandoff.rowCount > 0) {
      throw httpError(409, "WORKFLOW_HANDOFF_ALREADY_PENDING", "This task already has a pending handoff");
    }
    if (task.status !== "in_progress") {
      throw httpError(409, "TASK_NOT_HANDOFF_READY", "Only an in-progress task may be handed off");
    }
    const targetPermission = await client.query(
      `SELECT 1 FROM identity.role_permission_grants
        WHERE tenant_id=$1 AND role_code=$2 AND permission_code='workflow.handoff.respond'
          AND purpose_code=$3 AND status='active'`,
      [context.tenantId, targetRoleCode, context.purposeCode]
    );
    if (targetPermission.rowCount !== 1) {
      throw httpError(409, "HANDOFF_TARGET_ROLE_NOT_ENABLED",
        "The target role has no active institutional workflow.handoff.respond grant for this purpose");
    }

    const handoffId = randomUUID();
    const waitingTaskVersion = task.record_version + 1;
    const inserted = await client.query(
      `INSERT INTO workflow.handoffs (
         tenant_id, facility_id, purpose_code, id, task_id, waiting_task_record_version,
         source_role_code, source_owner_issuer, source_owner_subject,
         target_role_code, requested_by_issuer, requested_by_subject, reason_code
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$8,$9,$11)
       RETURNING *`,
      [
        context.tenantId, context.facilityId, context.purposeCode, handoffId, taskId,
        waitingTaskVersion, context.roleCode, context.actorIssuer, context.actorSubject,
        targetRoleCode, reasonCode
      ]
    );
    await client.query(
      "SELECT set_config('medflow.handoff_id', $1, true)",
      [handoffId]
    );
    const changed = await client.query(
      `UPDATE workflow.tasks
          SET status='waiting_external', record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING *`,
      [context.tenantId, context.facilityId, context.purposeCode, taskId]
    );
    const changedTask = changed.rows[0];
    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status,
         actor_issuer, actor_subject, reason_code, evidence_refs, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,'in_progress','waiting_external',$5,$6,'handoff_requested','[]'::jsonb,$7,$8)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, taskId,
        context.actorIssuer, context.actorSubject, changedTask.record_version, correlationId
      ]
    );
    const instanceVersion = await client.query(
      `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, task.workflow_instance_id]
    );
    await client.query(
      `INSERT INTO workflow.handoff_transitions (
         tenant_id, facility_id, purpose_code, handoff_id, from_status, to_status,
         actor_issuer, actor_subject, actor_role_code, reason_code,
         handoff_record_version, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,NULL,'pending',$5,$6,$7,$8,1,$9,$10)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, handoffId,
        context.actorIssuer, context.actorSubject, context.roleCode, reasonCode,
        changedTask.record_version, correlationId
      ]
    );
    await writeAudit(client, context, {
      action: "create", resourceType: "workflow_handoff", resourceId: handoffId, correlationId
    });
    await writeAudit(client, context, {
      action: "update", resourceType: "workflow_task", resourceId: taskId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: task.workflow_instance_id,
      aggregateVersion: instanceVersion.rows[0].record_version,
      eventType: "com.medflow.workflow.handoff-requested.v1", correlationId
    });
    await appendOutboxEvent(client, context, event);
    const response = {
      handoff: publicHandoff({ ...inserted.rows[0], task_status: changedTask.status,
        task_owner_role_code: changedTask.owner_role_code, task_owner_issuer: changedTask.owner_issuer,
        task_owner_subject: changedTask.owner_subject, task_record_version_current: changedTask.record_version }),
      task: publicTask({
        ...changedTask, pathway_id: task.pathway_id, pathway_version: task.pathway_version,
        encounter_id: task.encounter_id, patient_id: task.patient_id
      }),
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function listWorkflowHandoffs(pool, context, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  if (context.permissionCode !== "workflow.handoff.read") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow handoff read permission is required");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT h.*, t.status AS task_status, t.owner_role_code AS task_owner_role_code,
          t.owner_issuer AS task_owner_issuer, t.owner_subject AS task_owner_subject,
          t.record_version AS task_record_version_current
         FROM workflow.handoffs h
         JOIN workflow.tasks t
           ON t.tenant_id=h.tenant_id AND t.facility_id=h.facility_id
          AND t.purpose_code=h.purpose_code AND t.id=h.task_id
        WHERE h.tenant_id=$1 AND h.facility_id=$2 AND h.purpose_code=$3
        ORDER BY CASE WHEN h.status='pending' THEN 0 ELSE 1 END, h.created_at DESC
        LIMIT $4`,
      [context.tenantId, context.facilityId, context.purposeCode, limit]
    );
    const handoffIds = result.rows.map(row => row.id);
    const history = handoffIds.length
      ? await client.query(
        `SELECT handoff_id, from_status, to_status, actor_issuer, actor_subject,
            actor_role_code, reason_code, handoff_record_version, task_record_version,
            correlation_id, occurred_at
           FROM workflow.handoff_transitions
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
            AND handoff_id = ANY($4::uuid[])
          ORDER BY occurred_at, id`,
        [context.tenantId, context.facilityId, context.purposeCode, handoffIds]
      )
      : { rows: [] };
    const byHandoff = new Map();
    for (const row of history.rows) {
      const rows = byHandoff.get(row.handoff_id) || [];
      rows.push(row);
      byHandoff.set(row.handoff_id, rows);
    }
    await writeAudit(client, context, {
      action: "read", resourceType: "workflow_handoff", resourceId: null, correlationId
    });
    return result.rows.map(row => ({
      ...publicHandoff(row),
      history: byHandoff.get(row.id) || []
    }));
  });
}

export async function respondWorkflowHandoff(pool, context, {
  handoffId, decision, expectedVersion, reasonCode, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.handoff.respond") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow handoff response permission is required");
  }
  assertUuid("handoff_id", handoffId);
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (!["accept", "decline"].includes(decision)) {
    throw httpError(400, "INVALID_HANDOFF_DECISION", "Handoff decision must be accept or decline");
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertHandoffReasonCode(reasonCode);
  const commandType = "workflow.handoff.respond";
  const digest = requestDigest({ handoffId, decision, expectedVersion, reasonCode });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const visible = await client.query(
      `SELECT task_id FROM workflow.handoffs
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId, context.facilityId, context.purposeCode, handoffId]
    );
    if (visible.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_HANDOFF_NOT_FOUND", "Workflow handoff is not visible in this role scope");
    }
    const selectedTask = await client.query(
      `SELECT t.*, i.record_version AS instance_version, i.id AS workflow_instance_id,
          i.pathway_id, i.pathway_version, i.encounter_id, i.patient_id, i.subject_type, i.subject_id
         FROM workflow.tasks t
         JOIN workflow.instances i
           ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id
          AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
        WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.id=$4
        FOR UPDATE OF t, i`,
      [context.tenantId, context.facilityId, context.purposeCode, visible.rows[0].task_id]
    );
    if (selectedTask.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_TASK_NOT_FOUND", "Workflow handoff task was not found");
    }
    const task = selectedTask.rows[0];
    const selectedHandoff = await client.query(
      `SELECT * FROM workflow.handoffs
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        FOR UPDATE`,
      [context.tenantId, context.facilityId, context.purposeCode, handoffId]
    );
    if (selectedHandoff.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_HANDOFF_NOT_FOUND", "Workflow handoff is not visible in this role scope");
    }
    const handoff = selectedHandoff.rows[0];
    if (handoff.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Workflow handoff version is stale");
    }
    if (handoff.status !== "pending" || handoff.target_role_code !== context.roleCode ||
        task.status !== "waiting_external" ||
        task.record_version !== handoff.waiting_task_record_version ||
        task.owner_issuer !== handoff.source_owner_issuer ||
        task.owner_subject !== handoff.source_owner_subject ||
        task.owner_role_code !== handoff.source_role_code) {
      throw httpError(409, "WORKFLOW_HANDOFF_NO_LONGER_PENDING",
        "The task or handoff changed; refresh the recipient inbox before responding");
    }
    if (handoff.source_owner_issuer === context.actorIssuer &&
        handoff.source_owner_subject === context.actorSubject) {
      throw httpError(403, "HANDOFF_SELF_ACCEPTANCE_FORBIDDEN",
        "The original owner cannot accept or decline their own handoff");
    }

    await client.query(
      "SELECT set_config('medflow.handoff_id', $1, true)",
      [handoffId]
    );
    const nextStatus = decision === "accept" ? "accepted" : "declined";
    const updatedHandoff = await client.query(
      `UPDATE workflow.handoffs
          SET status=$5, responded_by_issuer=$6, responded_by_subject=$7,
              responded_at=now(), response_reason_code=$8,
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND id=$4 AND record_version=$9
        RETURNING *`,
      [
        context.tenantId, context.facilityId, context.purposeCode, handoffId,
        nextStatus, context.actorIssuer, context.actorSubject, reasonCode, expectedVersion
      ]
    );
    if (updatedHandoff.rowCount !== 1) {
      throw httpError(409, "VERSION_CONFLICT", "Workflow handoff changed during response");
    }

    const updatedTask = decision === "accept"
      ? await client.query(
        `UPDATE workflow.tasks
            SET status='assigned', owner_role_code=$5, owner_issuer=$6, owner_subject=$7,
                assigned_at=now(), record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
          RETURNING *`,
        [context.tenantId, context.facilityId, context.purposeCode, handoff.task_id,
          context.roleCode, context.actorIssuer, context.actorSubject]
      )
      : await client.query(
        `UPDATE workflow.tasks
            SET status='in_progress', record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
          RETURNING *`,
        [context.tenantId, context.facilityId, context.purposeCode, handoff.task_id]
      );
    const changedTask = updatedTask.rows[0];
    const taskReason = decision === "accept" ? "handoff_accepted" : "handoff_declined";
    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status,
         actor_issuer, actor_subject, reason_code, evidence_refs, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,'waiting_external',$5,$6,$7,$8,'[]'::jsonb,$9,$10)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, handoff.task_id,
        changedTask.status, context.actorIssuer, context.actorSubject, taskReason,
        changedTask.record_version, correlationId
      ]
    );
    const instanceVersion = await client.query(
      `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, task.workflow_instance_id]
    );
    await client.query(
      `INSERT INTO workflow.handoff_transitions (
         tenant_id, facility_id, purpose_code, handoff_id, from_status, to_status,
         actor_issuer, actor_subject, actor_role_code, reason_code,
         handoff_record_version, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,'pending',$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, handoffId,
        nextStatus, context.actorIssuer, context.actorSubject, context.roleCode,
        reasonCode, updatedHandoff.rows[0].record_version, changedTask.record_version, correlationId
      ]
    );
    await writeAudit(client, context, {
      action: "update", resourceType: "workflow_handoff", resourceId: handoffId, correlationId
    });
    await writeAudit(client, context, {
      action: "update", resourceType: "workflow_task", resourceId: handoff.task_id, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: task.workflow_instance_id,
      aggregateVersion: instanceVersion.rows[0].record_version,
      eventType: decision === "accept"
        ? "com.medflow.workflow.handoff-accepted.v1"
        : "com.medflow.workflow.handoff-declined.v1",
      correlationId
    });
    await appendOutboxEvent(client, context, event);
    const response = {
      handoff: publicHandoff({
        ...updatedHandoff.rows[0], task_status: changedTask.status,
        task_owner_role_code: changedTask.owner_role_code, task_owner_issuer: changedTask.owner_issuer,
        task_owner_subject: changedTask.owner_subject, task_record_version_current: changedTask.record_version
      }),
      task: publicTask({
        ...changedTask, pathway_id: task.pathway_id, pathway_version: task.pathway_version,
        encounter_id: task.encounter_id, patient_id: task.patient_id
      }),
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}

export async function cancelWorkflowHandoff(pool, context, {
  handoffId, expectedVersion, reasonCode, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.handoff.cancel") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Workflow handoff cancel permission is required");
  }
  assertUuid("handoff_id", handoffId);
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertHandoffReasonCode(reasonCode);
  const commandType = "workflow.handoff.cancel";
  const digest = requestDigest({ handoffId, expectedVersion, reasonCode });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    const visible = await client.query(
      `SELECT task_id FROM workflow.handoffs
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId, context.facilityId, context.purposeCode, handoffId]
    );
    if (visible.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_HANDOFF_NOT_FOUND", "Workflow handoff is not visible in this source-owner scope");
    }
    const selectedTask = await client.query(
      `SELECT t.*, i.id AS workflow_instance_id,
          i.pathway_id, i.pathway_version, i.encounter_id, i.patient_id, i.subject_type, i.subject_id
         FROM workflow.tasks t
         JOIN workflow.instances i
           ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id
          AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
        WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.id=$4
        FOR UPDATE OF t, i`,
      [context.tenantId, context.facilityId, context.purposeCode, visible.rows[0].task_id]
    );
    if (selectedTask.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_TASK_NOT_FOUND", "Workflow handoff task was not found");
    }
    const task = selectedTask.rows[0];
    const selectedHandoff = await client.query(
      `SELECT * FROM workflow.handoffs
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        FOR UPDATE`,
      [context.tenantId, context.facilityId, context.purposeCode, handoffId]
    );
    if (selectedHandoff.rowCount !== 1) {
      throw httpError(404, "WORKFLOW_HANDOFF_NOT_FOUND", "Workflow handoff is not visible in this source-owner scope");
    }
    const handoff = selectedHandoff.rows[0];
    if (handoff.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Workflow handoff version is stale");
    }
    if (handoff.status !== "pending" || handoff.source_owner_issuer !== context.actorIssuer ||
        handoff.source_owner_subject !== context.actorSubject ||
        handoff.source_role_code !== context.roleCode ||
        task.status !== "waiting_external" ||
        task.record_version !== handoff.waiting_task_record_version) {
      throw httpError(409, "WORKFLOW_HANDOFF_NO_LONGER_PENDING",
        "The task or handoff changed; refresh before cancelling");
    }

    await client.query(
      "SELECT set_config('medflow.handoff_id', $1, true)",
      [handoffId]
    );
    const updatedHandoff = await client.query(
      `UPDATE workflow.handoffs
          SET status='cancelled', responded_by_issuer=$5, responded_by_subject=$6,
              responded_at=now(), response_reason_code=$7,
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND id=$4 AND record_version=$8
        RETURNING *`,
      [
        context.tenantId, context.facilityId, context.purposeCode, handoffId,
        context.actorIssuer, context.actorSubject, reasonCode, expectedVersion
      ]
    );
    if (updatedHandoff.rowCount !== 1) {
      throw httpError(409, "VERSION_CONFLICT", "Workflow handoff changed during cancellation");
    }
    const updatedTask = await client.query(
      `UPDATE workflow.tasks
          SET status='in_progress', record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING *`,
      [context.tenantId, context.facilityId, context.purposeCode, handoff.task_id]
    );
    const changedTask = updatedTask.rows[0];
    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status,
         actor_issuer, actor_subject, reason_code, evidence_refs, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,'waiting_external','in_progress',$5,$6,'handoff_cancelled','[]'::jsonb,$7,$8)`,
      [context.tenantId, context.facilityId, context.purposeCode, handoff.task_id,
        context.actorIssuer, context.actorSubject, changedTask.record_version, correlationId]
    );
    const instanceVersion = await client.query(
      `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, task.workflow_instance_id]
    );
    await client.query(
      `INSERT INTO workflow.handoff_transitions (
         tenant_id, facility_id, purpose_code, handoff_id, from_status, to_status,
         actor_issuer, actor_subject, actor_role_code, reason_code,
         handoff_record_version, task_record_version, correlation_id
       ) VALUES ($1,$2,$3,$4,'pending','cancelled',$5,$6,$7,$8,$9,$10,$11)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, handoffId,
        context.actorIssuer, context.actorSubject, context.roleCode, reasonCode,
        updatedHandoff.rows[0].record_version, changedTask.record_version, correlationId
      ]
    );
    await writeAudit(client, context, {
      action: "update", resourceType: "workflow_handoff", resourceId: handoffId, correlationId
    });
    await writeAudit(client, context, {
      action: "update", resourceType: "workflow_task", resourceId: handoff.task_id, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: task.workflow_instance_id,
      aggregateVersion: instanceVersion.rows[0].record_version,
      eventType: "com.medflow.workflow.handoff-cancelled.v1", correlationId
    });
    await appendOutboxEvent(client, context, event);
    const response = {
      handoff: publicHandoff({
        ...updatedHandoff.rows[0], task_status: changedTask.status,
        task_owner_role_code: changedTask.owner_role_code, task_owner_issuer: changedTask.owner_issuer,
        task_owner_subject: changedTask.owner_subject, task_record_version_current: changedTask.record_version
      }),
      task: publicTask({
        ...changedTask, pathway_id: task.pathway_id, pathway_version: task.pathway_version,
        encounter_id: task.encounter_id, patient_id: task.patient_id
      }),
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}


export async function startWorkflowForMaintenanceRequest(pool, context, {
  requestId, pathwayId, pathwayVersion, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.instance.start" || context.purposeCode !== "operations") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Starting a maintenance workflow requires operations workflow-start authority");
  }
  assertUuid("maintenance_request_id", requestId);
  requestId = requestId.toLowerCase();
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (typeof pathwayId !== "string" || !/^[a-z][a-z0-9-]{2,95}$/.test(pathwayId) ||
      !Number.isInteger(pathwayVersion) || pathwayVersion < 1) {
    throw httpError(400, "INVALID_PATHWAY_REFERENCE", "A pathway identifier and positive version are required");
  }

  const commandType = "workflow.instance.start";
  const digest = requestDigest({ subjectType: "maintenance_request", requestId, pathwayId, pathwayVersion });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    await client.query(
      "SELECT set_config('medflow.maintenance_request_id', $1, true)",
      [requestId]
    );

    const request = await client.query(
      `SELECT r.id, r.asset_id, r.due_at, r.workflow_instance_id,
          a.status AS asset_status
         FROM operations.maintenance_requests r
         JOIN operations.maintenance_assets a
           ON a.tenant_id=r.tenant_id AND a.facility_id=r.facility_id AND a.id=r.asset_id
        WHERE r.tenant_id=$1 AND r.facility_id=$2 AND r.purpose_code='operations'
          AND r.id=$3
        FOR UPDATE OF r`,
      [context.tenantId, context.facilityId, requestId]
    );
    if (request.rowCount !== 1) {
      throw httpError(404, "MAINTENANCE_REQUEST_NOT_FOUND", "Maintenance request was not found in this facility");
    }
    if (request.rows[0].workflow_instance_id) {
      throw httpError(409, "MAINTENANCE_WORKFLOW_ALREADY_STARTED", "Maintenance request already has a workflow instance");
    }
    if (request.rows[0].asset_status === "retired") {
      throw httpError(409, "MAINTENANCE_ASSET_RETIRED", "A maintenance workflow cannot start for a retired asset");
    }

    const definitionRow = await client.query(
      `SELECT definition, definition_sha256 FROM workflow.pathway_definitions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND pathway_id=$3 AND version=$4 AND status='approved'`,
      [context.tenantId, context.facilityId, pathwayId, pathwayVersion]
    );
    if (definitionRow.rowCount !== 1) {
      throw httpError(409, "APPROVED_PATHWAY_NOT_FOUND", "No institution-approved maintenance pathway is available");
    }
    if (sha256Canonical(definitionRow.rows[0].definition) !== definitionRow.rows[0].definition_sha256) {
      throw httpError(409, "APPROVED_PATHWAY_HASH_MISMATCH", "Maintenance pathway hash does not match its stored content");
    }

    let stage;
    try {
      stage = assertMaintenancePathwayDefinition(definitionRow.rows[0].definition);
    } catch (error) {
      throw httpError(409, error.code || "INVALID_MAINTENANCE_PATHWAY", error.message);
    }

    const dueAt = stage.due_at
      ? new Date(stage.due_at)
      : request.rows[0].due_at
        ? new Date(request.rows[0].due_at)
        : null;
    if (dueAt && !Number.isFinite(dueAt.getTime())) {
      throw httpError(409, "INVALID_MAINTENANCE_DUE_AT", "Approved maintenance pathway contains an invalid due_at");
    }

    const instanceId = randomUUID();
    const taskId = randomUUID();
    const instance = await client.query(
      `INSERT INTO workflow.instances (
         tenant_id, facility_id, purpose_code, id, pathway_id, pathway_version,
         definition_sha256, patient_id, encounter_id, subject_type, subject_id,
         current_stage, status, record_version, correlation_id,
         started_by_issuer, started_by_subject
       ) VALUES ($1,$2,'operations',$3,$4,$5,$6,NULL,NULL,
         'maintenance_request',$7,$8,'in_progress',1,$9,$10,$11)
       RETURNING id, pathway_id, pathway_version, definition_sha256,
         patient_id, encounter_id, subject_type, subject_id, current_stage,
         status, record_version, correlation_id, created_at, updated_at`,
      [
        context.tenantId, context.facilityId, instanceId, pathwayId, pathwayVersion,
        definitionRow.rows[0].definition_sha256, requestId, stage.stage_id,
        correlationId, context.actorIssuer, context.actorSubject
      ]
    );

    const taskResult = await client.query(
      `INSERT INTO workflow.tasks (
         tenant_id, facility_id, purpose_code, id, workflow_instance_id,
         stage_id, task_type, title, status, priority, owner_role_code,
         requires_evidence, due_at, created_by_issuer, created_by_subject
       ) VALUES ($1,$2,'operations',$3,$4,$5,$5,$6,'queued',$7,$8,false,$9,$10,$11)
       RETURNING *`,
      [
        context.tenantId, context.facilityId, taskId, instanceId, stage.stage_id,
        stage.title, stage.priority, stage.owner_role_code, dueAt,
        context.actorIssuer, context.actorSubject
      ]
    );

    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status,
         actor_issuer, actor_subject, reason_code, evidence_refs,
         task_record_version, correlation_id
       ) VALUES ($1,$2,'operations',$3,NULL,'queued',$4,$5,
         'workflow_started','[]'::jsonb,1,$6)`,
      [context.tenantId, context.facilityId, taskId, context.actorIssuer, context.actorSubject, correlationId]
    );

    if (dueAt) {
      await scheduleWorkflowTaskDeadline(client, context, {
        taskId, dueAt, correlationId
      });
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
      throw httpError(409, "MAINTENANCE_WORKFLOW_LINK_CONFLICT", "Maintenance request was linked to another workflow");
    }

    await writeAudit(client, context, {
      action: "create", resourceType: "workflow_instance", resourceId: instanceId, correlationId
    });
    await writeAudit(client, context, {
      action: "update", resourceType: "maintenance_request", resourceId: requestId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: instanceId, aggregateVersion: 1,
      eventType: "com.medflow.workflow.maintenance-instance-started.v1", correlationId
    });
    await appendOutboxEvent(client, context, event);

    const response = {
      instance: instance.rows[0],
      initial_task: publicTask({
        ...taskResult.rows[0],
        pathway_id: pathwayId,
        pathway_version: pathwayVersion,
        encounter_id: null,
        patient_id: null,
        subject_type: "maintenance_request",
        subject_id: requestId
      }),
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}


export async function startWorkflowForSupplyRequisition(pool, context, {
  requestId, pathwayId, pathwayVersion, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "workflow.instance.start" || context.purposeCode !== "operations") {
    throw httpError(403, "AUTHORIZATION_DENIED", "Starting a supply requisition workflow requires operations workflow-start authority");
  }
  assertUuid("supply_requisition_id", requestId);
  requestId = requestId.toLowerCase();
  assertUuid("correlation_id", correlationId);
  assertIdempotencyKey(idempotencyKey);
  if (typeof pathwayId !== "string" || !/^[a-z][a-z0-9-]{2,95}$/.test(pathwayId) ||
      !Number.isInteger(pathwayVersion) || pathwayVersion < 1) {
    throw httpError(400, "INVALID_PATHWAY_REFERENCE", "A pathway identifier and positive version are required");
  }

  const commandType = "workflow.instance.start";
  const digest = requestDigest({ subjectType: "supply_requisition", requestId, pathwayId, pathwayVersion });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, commandType, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };

    await client.query(
      "SELECT set_config('medflow.supply_requisition_id', $1, true)",
      [requestId]
    );

    const startScope = await client.query(
      `SELECT
         current_setting('medflow.permission_code',true) AS permission_code,
         current_setting('medflow.purpose_code',true) AS purpose_code,
         current_setting('medflow.supply_requisition_id',true) AS bound_subject_id,
         current_setting('medflow.actor_issuer',true) = $4 AS actor_issuer_matches,
         current_setting('medflow.actor_subject',true) = $5 AS actor_subject_matches,
         workflow.is_pending_supply_requisition_for_workflow_start($1,$2,$3) AS pending_subject_allowed,
         EXISTS (
           SELECT 1 FROM pg_policies
            WHERE schemaname='workflow'
              AND tablename='instances'
              AND policyname='workflow_instance_patient_care_team_scope'
              AND with_check LIKE '%is_pending_supply_requisition_for_workflow_start%'
         ) AS restrictive_policy_installed
      `,
      [context.tenantId,context.facilityId,requestId,context.actorIssuer,context.actorSubject]
    );
    const scope = startScope.rows[0];
    if (
      scope.permission_code !== "workflow.instance.start" ||
      scope.purpose_code !== "operations" ||
      scope.bound_subject_id !== requestId ||
      scope.actor_issuer_matches !== true ||
      scope.actor_subject_matches !== true ||
      scope.pending_subject_allowed !== true ||
      scope.restrictive_policy_installed !== true
    ) {
      throw httpError(403,"SUPPLY_REQUISITION_WORKFLOW_SCOPE_DENIED",
        "The transaction context does not satisfy the pending supply workflow authorization predicate");
    }

    const request = await client.query(
      `SELECT r.id, r.due_at, r.workflow_instance_id, r.approval_status
         FROM operations.supply_requisitions r
        WHERE r.tenant_id=$1 AND r.facility_id=$2 AND r.purpose_code='operations'
          AND r.id=$3
        FOR UPDATE OF r`,
      [context.tenantId, context.facilityId, requestId]
    );
    if (request.rowCount !== 1) {
      throw httpError(404, "SUPPLY_REQUISITION_NOT_FOUND", "Supply requisition was not found in this facility");
    }
    if (request.rows[0].workflow_instance_id) {
      throw httpError(409, "SUPPLY_REQUISITION_WORKFLOW_ALREADY_STARTED", "Supply requisition already has a workflow instance");
    }
    if (request.rows[0].approval_status !== "pending") {
      throw httpError(409, "SUPPLY_REQUISITION_ALREADY_DECIDED", "A supply requisition workflow cannot start after a decision");
    }

    const definitionRow = await client.query(
      `SELECT definition, definition_sha256 FROM workflow.pathway_definitions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND pathway_id=$3 AND version=$4 AND status='approved'`,
      [context.tenantId, context.facilityId, pathwayId, pathwayVersion]
    );
    if (definitionRow.rowCount !== 1) {
      throw httpError(409, "APPROVED_PATHWAY_NOT_FOUND", "No institution-approved supply authorization pathway is available");
    }
    if (sha256Canonical(definitionRow.rows[0].definition) !== definitionRow.rows[0].definition_sha256) {
      throw httpError(409, "APPROVED_PATHWAY_HASH_MISMATCH", "Supply pathway hash does not match its stored content");
    }

    let stage;
    try {
      stage = assertSupplyRequisitionPathwayDefinition(definitionRow.rows[0].definition);
    } catch (error) {
      throw httpError(409, error.code || "INVALID_SUPPLY_PATHWAY", error.message);
    }

    const dueAt = stage.due_at
      ? new Date(stage.due_at)
      : request.rows[0].due_at
        ? new Date(request.rows[0].due_at)
        : null;
    if (dueAt && !Number.isFinite(dueAt.getTime())) {
      throw httpError(409, "INVALID_SUPPLY_DUE_AT", "Approved supply authorization pathway contains an invalid due_at");
    }

    const instanceId = randomUUID();
    const taskId = randomUUID();
    const instance = await client.query(
      `INSERT INTO workflow.instances (
         tenant_id, facility_id, purpose_code, id, pathway_id, pathway_version,
         definition_sha256, patient_id, encounter_id, subject_type, subject_id,
         current_stage, status, record_version, correlation_id,
         started_by_issuer, started_by_subject
       ) VALUES ($1,$2,'operations',$3,$4,$5,$6,NULL,NULL,
         'supply_requisition',$7,$8,'in_progress',1,$9,$10,$11)
       RETURNING id, pathway_id, pathway_version, definition_sha256,
         patient_id, encounter_id, subject_type, subject_id, current_stage,
         status, record_version, correlation_id, created_at, updated_at`,
      [
        context.tenantId, context.facilityId, instanceId, pathwayId, pathwayVersion,
        definitionRow.rows[0].definition_sha256, requestId, stage.stage_id,
        correlationId, context.actorIssuer, context.actorSubject
      ]
    );

    const taskResult = await client.query(
      `INSERT INTO workflow.tasks (
         tenant_id, facility_id, purpose_code, id, workflow_instance_id,
         stage_id, task_type, title, status, priority, owner_role_code,
         requires_evidence, due_at, created_by_issuer, created_by_subject
       ) VALUES ($1,$2,'operations',$3,$4,$5,$5,$6,'queued',$7,$8,false,$9,$10,$11)
       RETURNING *`,
      [
        context.tenantId, context.facilityId, taskId, instanceId, stage.stage_id,
        stage.title, stage.priority, stage.owner_role_code, dueAt,
        context.actorIssuer, context.actorSubject
      ]
    );

    await client.query(
      `INSERT INTO workflow.task_transitions (
         tenant_id, facility_id, purpose_code, task_id, from_status, to_status,
         actor_issuer, actor_subject, reason_code, evidence_refs,
         task_record_version, correlation_id
       ) VALUES ($1,$2,'operations',$3,NULL,'queued',$4,$5,
         'workflow_started','[]'::jsonb,1,$6)`,
      [context.tenantId, context.facilityId, taskId, context.actorIssuer, context.actorSubject, correlationId]
    );

    if (dueAt) {
      await scheduleWorkflowTaskDeadline(client, context, {
        taskId, dueAt, correlationId
      });
    }

    const linked = await client.query(
      `UPDATE operations.supply_requisitions
          SET workflow_instance_id=$4,
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
          AND id=$3 AND workflow_instance_id IS NULL
        RETURNING id, record_version`,
      [context.tenantId, context.facilityId, requestId, instanceId]
    );
    if (linked.rowCount !== 1) {
      throw httpError(409, "SUPPLY_REQUISITION_WORKFLOW_LINK_CONFLICT", "Supply requisition was linked to another workflow");
    }

    await writeAudit(client, context, {
      action: "create", resourceType: "workflow_instance", resourceId: instanceId, correlationId
    });
    await writeAudit(client, context, {
      action: "update", resourceType: "supply_requisition", resourceId: requestId, correlationId
    });
    const event = createDomainEvent(context, {
      aggregateType: "workflow", aggregateId: instanceId, aggregateVersion: 1,
      eventType: "com.medflow.workflow.supply-requisition-instance-started.v1", correlationId
    });
    await appendOutboxEvent(client, context, event);

    const response = {
      instance: instance.rows[0],
      initial_task: publicTask({
        ...taskResult.rows[0],
        pathway_id: pathwayId,
        pathway_version: pathwayVersion,
        encounter_id: null,
        patient_id: null,
        subject_type: "supply_requisition",
        subject_id: requestId
      }),
      event_id: event.id,
      replayed: false
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return response;
  });
}
