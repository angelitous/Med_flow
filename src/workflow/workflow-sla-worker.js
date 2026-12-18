import { randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { createDomainEvent, appendOutboxEvent } from "../integration/domain-events.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ERROR_CODE_PATTERN = /^[a-z][a-z0-9_-]{2,63}$/;
const WORKER_PERMISSION = "workflow.sla.process";

function slaError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertWorker(context) {
  if (!context || context.permissionCode !== WORKER_PERMISSION) {
    throw slaError(403, "AUTHORIZATION_DENIED", "The workflow SLA worker permission is required");
  }
}

function assertUuid(name, value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw slaError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertCorrelationId(value) {
  assertUuid("correlation_id", value);
}

async function writeSlaAudit(client, context, { action, resourceId, correlationId, outcome = "allowed" }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'workflow_task_sla_event',$8,$9,$10,$11)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceId, outcome,
      context.policyVersion, correlationId
    ]
  );
}

async function appendSlaTransition(client, context, {
  eventId, fromStatus, toStatus, attemptCount, leaseGeneration, reasonCode, correlationId
}) {
  await client.query(
    `INSERT INTO workflow.task_sla_event_transitions (
       tenant_id, facility_id, purpose_code, event_id, from_status, to_status,
       attempt_count, lease_generation, actor_issuer, actor_subject,
       reason_code, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      context.tenantId, context.facilityId, context.purposeCode, eventId,
      fromStatus, toStatus, attemptCount, leaseGeneration, context.actorIssuer,
      context.actorSubject, reasonCode, correlationId
    ]
  );
}

export async function scheduleWorkflowTaskDeadline(client, context, {
  taskId, dueAt, correlationId
}) {
  if (!dueAt) return null;
  assertUuid("task_id", taskId);
  assertCorrelationId(correlationId);
  if (!["workflow.instance.start", "workflow.stage.advance"].includes(context.permissionCode)) {
    throw slaError(403, "AUTHORIZATION_DENIED", "Only workflow creation/advancement can schedule task deadlines");
  }
  const due = dueAt instanceof Date ? dueAt : new Date(dueAt);
  if (!Number.isFinite(due.getTime())) throw slaError(400, "INVALID_DUE_AT", "Task due_at must be a valid timestamp");
  const eventId = randomUUID();
  const inserted = await client.query(
    `INSERT INTO workflow.task_sla_events (
       tenant_id, facility_id, purpose_code, id, task_id, event_type, due_at,
       status, attempt_count, max_attempts, next_attempt_at,
       created_by_issuer, created_by_subject
     )
     SELECT $1,$2,$3,$4,t.id,'deadline_exceeded',$5,'pending',0,8,now(),$6,$7
       FROM workflow.tasks t
      WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3
        AND t.id=$8 AND t.due_at=$5 AND t.status='queued'
     RETURNING id`,
    [
      context.tenantId, context.facilityId, context.purposeCode, eventId,
      due, context.actorIssuer, context.actorSubject, taskId
    ]
  );
  if (inserted.rowCount !== 1) {
    throw slaError(409, "TASK_DEADLINE_NOT_SCHEDULED", "Task deadline did not match the persisted queued task");
  }
  await appendSlaTransition(client, context, {
    eventId, fromStatus: null, toStatus: "pending", attemptCount: 0,
    leaseGeneration: 0, reasonCode: "deadline_scheduled", correlationId
  });
  await writeSlaAudit(client, context, {
    action: "create", resourceId: eventId, correlationId
  });
  return eventId;
}

export async function cancelWorkflowTaskDeadlineEvents(client, context, {
  taskId, taskTerminalStatus, correlationId
}) {
  if (!["completed", "cancelled", "escalated"].includes(taskTerminalStatus)) return 0;
  assertUuid("task_id", taskId);
  assertCorrelationId(correlationId);
  if (!["workflow.task.update", "workflow.task.escalate"].includes(context.permissionCode)) {
    throw slaError(403, "AUTHORIZATION_DENIED", "Only the accountable task owner can cancel its deadline event");
  }
  const rows = await client.query(
    `SELECT id, status, attempt_count, lease_generation
       FROM workflow.task_sla_events
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
        AND task_id=$4 AND status IN ('pending','leased')
      FOR UPDATE`,
    [context.tenantId, context.facilityId, context.purposeCode, taskId]
  );
  for (const row of rows.rows) {
    const changed = await client.query(
      `UPDATE workflow.task_sla_events
          SET status='cancelled', lease_token=NULL, lease_owner_issuer=NULL,
              lease_owner_subject=NULL, lease_until=NULL,
              last_error_code='task_terminal',
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
          AND status=$5
        RETURNING id`,
      [context.tenantId, context.facilityId, context.purposeCode, row.id, row.status]
    );
    if (changed.rowCount !== 1) continue;
    await appendSlaTransition(client, context, {
      eventId: row.id, fromStatus: row.status, toStatus: "cancelled",
      attemptCount: row.attempt_count, leaseGeneration: row.lease_generation,
      reasonCode: "task_terminal", correlationId
    });
    await writeSlaAudit(client, context, {
      action: "update", resourceId: row.id, correlationId
    });
  }
  return rows.rowCount;
}

export async function claimDueWorkflowTaskDeadlineEvents(pool, context, {
  limit = 25, leaseSeconds = 180, correlationId = randomUUID()
} = {}) {
  assertWorker(context);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw slaError(400, "INVALID_LIMIT", "limit must be between 1 and 100");
  }
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 900) {
    throw slaError(400, "INVALID_LEASE_SECONDS", "leaseSeconds must be between 30 and 900");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    // Move expired final-attempt leases to the dead-letter state before claiming more work.
    const exhausted = await client.query(
      `SELECT id, task_id, attempt_count, max_attempts, lease_generation,
          lease_token, lease_until
         FROM workflow.task_sla_events
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND status='leased' AND lease_until <= now()
          AND attempt_count >= max_attempts
        ORDER BY due_at, id
        LIMIT $4
        FOR UPDATE SKIP LOCKED`,
      [context.tenantId, context.facilityId, context.purposeCode, limit]
    );
    for (const row of exhausted.rows) {
      const changed = await client.query(
        `UPDATE workflow.task_sla_events
            SET status='dead', lease_token=NULL, lease_owner_issuer=NULL,
                lease_owner_subject=NULL, lease_until=NULL,
                last_error_code=COALESCE(last_error_code,'lease_expired_max_attempts'),
                record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
            AND status='leased' AND lease_until <= now()
          RETURNING id`,
        [context.tenantId, context.facilityId, context.purposeCode, row.id]
      );
      if (changed.rowCount !== 1) continue;
      await appendSlaTransition(client, context, {
        eventId: row.id, fromStatus: "leased", toStatus: "dead",
        attemptCount: row.attempt_count, leaseGeneration: row.lease_generation,
        reasonCode: "retry_exhausted", correlationId
      });
      const task = await client.query(
        `SELECT i.id AS workflow_instance_id
           FROM workflow.tasks t
           JOIN workflow.instances i
             ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id
            AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
          WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.id=$4`,
        [context.tenantId, context.facilityId, context.purposeCode, row.task_id]
      );
      if (task.rowCount === 1) {
        const instance = await client.query(
          `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
            WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
            RETURNING record_version`,
          [context.tenantId, context.facilityId, context.purposeCode, task.rows[0].workflow_instance_id]
        );
        const deadEvent = createDomainEvent(context, {
          aggregateType: "workflow", aggregateId: task.rows[0].workflow_instance_id,
          aggregateVersion: instance.rows[0].record_version,
          eventType: "com.medflow.workflow.task-dead-lettered.v1",
          correlationId, actorType: "service"
        });
        await appendOutboxEvent(client, context, deadEvent);
      }
      await writeSlaAudit(client, context, {
        action: "update", resourceId: row.id, correlationId
      });
    }

    const candidates = await client.query(
      `SELECT e.id, e.task_id, e.event_type, e.due_at, e.status,
          e.attempt_count, e.max_attempts, e.lease_generation, e.record_version,
          e.last_error_code, t.status AS task_status
         FROM workflow.task_sla_events e
         JOIN workflow.tasks t
           ON t.tenant_id=e.tenant_id AND t.facility_id=e.facility_id
          AND t.purpose_code=e.purpose_code AND t.id=e.task_id
        WHERE e.tenant_id=$1 AND e.facility_id=$2 AND e.purpose_code=$3
          AND e.due_at <= now() AND e.next_attempt_at <= now()
          AND e.attempt_count < e.max_attempts
          AND (
            e.status='pending'
            OR (e.status='leased' AND e.lease_until <= now())
          )
          AND t.status NOT IN ('completed','cancelled','escalated')
        ORDER BY e.due_at, e.id
        LIMIT $4
        FOR UPDATE OF e SKIP LOCKED`,
      [context.tenantId, context.facilityId, context.purposeCode, limit]
    );
    const claimed = [];
    for (const row of candidates.rows) {
      const leaseToken = randomUUID();
      const leaseGeneration = row.lease_generation + 1;
      const result = await client.query(
        `UPDATE workflow.task_sla_events
            SET status='leased', attempt_count=attempt_count+1,
                lease_generation=lease_generation+1, lease_token=$5,
                lease_owner_issuer=$6, lease_owner_subject=$7,
                lease_until=now()+($8::int * interval '1 second'),
                record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
            AND record_version=$9
          RETURNING id, task_id, event_type, due_at, attempt_count,
            max_attempts, lease_generation, lease_token, lease_until`,
        [
          context.tenantId, context.facilityId, context.purposeCode, row.id,
          leaseToken, context.actorIssuer, context.actorSubject, leaseSeconds, row.record_version
        ]
      );
      if (result.rowCount !== 1) continue;
      const current = result.rows[0];
      await appendSlaTransition(client, context, {
        eventId: current.id,
        fromStatus: row.status,
        toStatus: "leased",
        attemptCount: current.attempt_count,
        leaseGeneration: current.lease_generation,
        reasonCode: row.status === "pending" ? "lease_claimed" : "lease_reclaimed",
        correlationId
      });
      await writeSlaAudit(client, context, {
        action: "update", resourceId: current.id, correlationId
      });
      claimed.push({
        id: current.id,
        task_id: current.task_id,
        event_type: current.event_type,
        due_at: current.due_at,
        attempt_count: current.attempt_count,
        max_attempts: current.max_attempts,
        lease_generation: current.lease_generation,
        lease_token: current.lease_token,
        lease_until: current.lease_until,
        correlation_id: correlationId
      });
    }
    return {
      claimed,
      exhausted_to_dead: exhausted.rowCount,
      scanned: candidates.rowCount
    };
  });
}

async function lockSlaTaskAndInstance(client, context, eventId) {
  const visible = await client.query(
    `SELECT task_id FROM workflow.task_sla_events
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
    [context.tenantId, context.facilityId, context.purposeCode, eventId]
  );
  if (visible.rowCount !== 1) {
    throw slaError(404, "WORKFLOW_SLA_EVENT_NOT_FOUND", "Workflow task SLA event was not found");
  }
  const task = await client.query(
    `SELECT t.id AS task_id, t.status AS task_status, t.record_version AS task_record_version,
        t.due_at, i.id AS workflow_instance_id, i.record_version AS instance_record_version
       FROM workflow.tasks t
       JOIN workflow.instances i
         ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id
        AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id
      WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.purpose_code=$3 AND t.id=$4
      FOR UPDATE OF i`,
    [context.tenantId, context.facilityId, context.purposeCode, visible.rows[0].task_id]
  );
  if (task.rowCount !== 1) {
    throw slaError(404, "WORKFLOW_TASK_NOT_FOUND", "Workflow task is not visible in this SLA scope");
  }
  const event = await client.query(
    `SELECT * FROM workflow.task_sla_events
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
      FOR UPDATE`,
    [context.tenantId, context.facilityId, context.purposeCode, eventId]
  );
  if (event.rowCount !== 1) {
    throw slaError(404, "WORKFLOW_SLA_EVENT_NOT_FOUND", "Workflow task SLA event was not found");
  }
  return { task: task.rows[0], event: event.rows[0] };
}

function assertCurrentLease(event, context, leaseToken) {
  if (
    event.status !== "leased" ||
    event.lease_token !== leaseToken ||
    event.lease_owner_issuer !== context.actorIssuer ||
    event.lease_owner_subject !== context.actorSubject ||
    !event.lease_until || new Date(event.lease_until).getTime() <= Date.now()
  ) {
    throw slaError(409, "WORKFLOW_SLA_LEASE_LOST", "The SLA event lease expired, was reclaimed or belongs to another worker");
  }
}

export async function completeWorkflowTaskDeadlineEvent(pool, context, {
  eventId, leaseToken, correlationId = randomUUID()
}) {
  assertWorker(context);
  assertUuid("event_id", eventId);
  assertUuid("lease_token", leaseToken);
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    const { task, event } = await lockSlaTaskAndInstance(client, context, eventId);
    assertCurrentLease(event, context, leaseToken);
    if (["completed", "cancelled", "escalated"].includes(task.task_status)) {
      throw slaError(409, "WORKFLOW_SLA_TASK_TERMINAL", "A terminal task should have cancelled its deadline event");
    }
    if (!task.due_at || new Date(task.due_at).getTime() !== new Date(event.due_at).getTime()) {
      throw slaError(409, "WORKFLOW_SLA_SCHEDULE_MISMATCH", "Task deadline no longer matches the registered SLA event");
    }

    await client.query(
      "SELECT set_config('medflow.sla_lease_token', $1, true)",
      [leaseToken]
    );
    const changed = await client.query(
      `UPDATE workflow.task_sla_events
          SET status='processed', lease_token=NULL, lease_owner_issuer=NULL,
              lease_owner_subject=NULL, lease_until=NULL, processed_at=now(),
              last_error_code=NULL, record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING processed_at, record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, eventId]
    );
    await appendSlaTransition(client, context, {
      eventId, fromStatus: "leased", toStatus: "processed",
      attemptCount: event.attempt_count, leaseGeneration: event.lease_generation,
      reasonCode: "deadline_published", correlationId
    });
    const instanceVersion = await client.query(
      `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, task.workflow_instance_id]
    );
    await writeSlaAudit(client, context, {
      action: "update", resourceId: eventId, correlationId
    });
    const outboxEvent = createDomainEvent(context, {
      aggregateType: "workflow",
      aggregateId: task.workflow_instance_id,
      aggregateVersion: instanceVersion.rows[0].record_version,
      eventType: "com.medflow.workflow.task-deadline-exceeded.v1",
      correlationId,
      actorType: "service"
    });
    await appendOutboxEvent(client, context, outboxEvent);
    return {
      id: eventId,
      task_id: task.task_id,
      status: "processed",
      processed_at: changed.rows[0].processed_at,
      event_id: outboxEvent.id,
      aggregate_version: instanceVersion.rows[0].record_version
    };
  });
}

export async function retryWorkflowTaskDeadlineEvent(pool, context, {
  eventId, leaseToken, errorCode, correlationId = randomUUID()
}) {
  assertWorker(context);
  assertUuid("event_id", eventId);
  assertUuid("lease_token", leaseToken);
  assertCorrelationId(correlationId);
  if (typeof errorCode !== "string" || !ERROR_CODE_PATTERN.test(errorCode)) {
    throw slaError(400, "INVALID_SLA_ERROR_CODE", "errorCode must be a sanitized lowercase code");
  }

  return withAuthorizedTransaction(pool, context, async client => {
    const { task, event } = await lockSlaTaskAndInstance(client, context, eventId);
    assertCurrentLease(event, context, leaseToken);
    if (["completed", "cancelled", "escalated"].includes(task.task_status)) {
      throw slaError(409, "WORKFLOW_SLA_TASK_TERMINAL", "A terminal task should have cancelled its deadline event");
    }
    await client.query(
      "SELECT set_config('medflow.sla_lease_token', $1, true)",
      [leaseToken]
    );
    const exhausted = event.attempt_count >= event.max_attempts;
    const nextStatus = exhausted ? "dead" : "pending";
    const backoffSeconds = Math.min(900, 30 * (2 ** Math.max(0, event.attempt_count - 1)));
    const nextAttemptAt = new Date(Date.now() + backoffSeconds * 1000);
    const changed = await client.query(
      `UPDATE workflow.task_sla_events
          SET status=$5, next_attempt_at=CASE WHEN $5='pending' THEN $6 ELSE next_attempt_at END,
              last_error_code=$7, lease_token=NULL, lease_owner_issuer=NULL,
              lease_owner_subject=NULL, lease_until=NULL, processed_at=NULL,
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING status, attempt_count, lease_generation, next_attempt_at, record_version`,
      [
        context.tenantId, context.facilityId, context.purposeCode, eventId,
        nextStatus, nextAttemptAt, errorCode
      ]
    );
    await appendSlaTransition(client, context, {
      eventId, fromStatus: "leased", toStatus: nextStatus,
      attemptCount: event.attempt_count, leaseGeneration: event.lease_generation,
      reasonCode: exhausted ? "retry_exhausted" : "retry_scheduled", correlationId
    });
    await writeSlaAudit(client, context, {
      action: "update", resourceId: eventId, correlationId, outcome: exhausted ? "denied" : "allowed"
    });

    let eventIdOutbox = null;
    let aggregateVersion = null;
    if (exhausted) {
      const instance = await client.query(
        `UPDATE workflow.instances SET record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
          RETURNING record_version`,
        [context.tenantId, context.facilityId, context.purposeCode, task.workflow_instance_id]
      );
      aggregateVersion = instance.rows[0].record_version;
      const outboxEvent = createDomainEvent(context, {
        aggregateType: "workflow",
        aggregateId: task.workflow_instance_id,
        aggregateVersion,
        eventType: "com.medflow.workflow.task-dead-lettered.v1",
        correlationId,
        actorType: "service"
      });
      await appendOutboxEvent(client, context, outboxEvent);
      eventIdOutbox = outboxEvent.id;
    }
    return {
      id: eventId,
      status: changed.rows[0].status,
      attempt_count: changed.rows[0].attempt_count,
      lease_generation: changed.rows[0].lease_generation,
      next_attempt_at: changed.rows[0].next_attempt_at,
      last_error_code: errorCode,
      event_id: eventIdOutbox,
      aggregate_version: aggregateVersion
    };
  });
}


export async function runWorkflowTaskDeadlineBatch(pool, context, {
  limit = 25, leaseSeconds = 180, correlationId = randomUUID()
} = {}) {
  assertWorker(context);
  assertCorrelationId(correlationId);
  const batch = await claimDueWorkflowTaskDeadlineEvents(pool, context, {
    limit, leaseSeconds, correlationId
  });
  const results = [];
  let completed = 0;
  let retried = 0;
  let dead = batch.exhausted_to_dead;
  let lostLeases = 0;

  for (const lease of batch.claimed) {
    try {
      const result = await completeWorkflowTaskDeadlineEvent(pool, context, {
        eventId: lease.id, leaseToken: lease.lease_token, correlationId
      });
      completed += 1;
      results.push({ event_id: lease.id, status: "processed", outbox_event_id: result.event_id });
    } catch (error) {
      if (error?.code === "WORKFLOW_SLA_LEASE_LOST") {
        lostLeases += 1;
        results.push({ event_id: lease.id, status: "lease_lost" });
        continue;
      }
      try {
        const errorCode = typeof error?.code === "string" && ERROR_CODE_PATTERN.test(error.code)
          ? error.code : "deadline_publish_failed";
        const retriedResult = await retryWorkflowTaskDeadlineEvent(pool, context, {
          eventId: lease.id,
          leaseToken: lease.lease_token,
          errorCode,
          correlationId
        });
        if (retriedResult.status === "dead") dead += 1;
        else retried += 1;
        results.push({
          event_id: lease.id,
          status: retriedResult.status,
          attempt_count: retriedResult.attempt_count,
          next_attempt_at: retriedResult.next_attempt_at
        });
      } catch (retryError) {
        if (retryError?.code === "WORKFLOW_SLA_LEASE_LOST") {
          lostLeases += 1;
          results.push({ event_id: lease.id, status: "lease_lost" });
        } else {
          results.push({
            event_id: lease.id,
            status: "worker_error",
            error_code: typeof retryError?.code === "string" && ERROR_CODE_PATTERN.test(retryError.code)
              ? retryError.code : "sla_worker_error"
          });
        }
      }
    }
  }
  return {
    claimed: batch.claimed.length,
    completed,
    retried,
    dead,
    lost_leases: lostLeases,
    exhausted_to_dead: batch.exhausted_to_dead,
    results
  };
}
