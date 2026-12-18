-- Durable task deadline events with leases, fencing, bounded retry and dead-letter state.
-- Processing emits an operational outbox event only; it never mutates clinical task status or ownership.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code IN (
    'patient.read', 'patient.create', 'encounter.read', 'encounter.create',
    'encounter.update', 'bed.read', 'bed.assign',
    'patient.identity.match', 'patient.identity.adjudicate',
    'capture.import.create', 'capture.import.read', 'capture.import.review',
    'capture.media.create', 'capture.media.read', 'capture.media.review',
    'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention',
    'workflow.definition.read', 'workflow.instance.start', 'workflow.instance.read',
    'workflow.task.read', 'workflow.task.claim', 'workflow.task.update',
    'workflow.task.escalate', 'workflow.stage.advance',
    'workflow.handoff.create', 'workflow.handoff.read',
    'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task',
    'workflow_stage_transition', 'workflow_safety_evaluation',
    'workflow_task_evidence', 'workflow_handoff', 'workflow_task_sla_event'
  ));

CREATE TABLE workflow.task_sla_events (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  event_type text NOT NULL DEFAULT 'deadline_exceeded'
    CHECK (event_type = 'deadline_exceeded'),
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'leased', 'processed', 'cancelled', 'dead')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
  max_attempts integer NOT NULL DEFAULT 8 CHECK (max_attempts BETWEEN 1 AND 8),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_generation integer NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_owner_issuer text,
  lease_owner_subject text,
  lease_until timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  processed_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, task_id, event_type),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, task_id)
    REFERENCES workflow.tasks(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (lease_owner_issuer, lease_owner_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (status = 'leased' AND lease_token IS NOT NULL
      AND lease_owner_issuer IS NOT NULL AND lease_owner_subject IS NOT NULL
      AND lease_until IS NOT NULL AND processed_at IS NULL)
    OR
    (status <> 'leased' AND lease_token IS NULL
      AND lease_owner_issuer IS NULL AND lease_owner_subject IS NULL
      AND lease_until IS NULL)
  ),
  CHECK (
    (status = 'processed' AND processed_at IS NOT NULL)
    OR (status <> 'processed' AND processed_at IS NULL)
  ),
  CHECK (
    (status = 'dead' AND last_error_code IS NOT NULL AND attempt_count >= max_attempts)
    OR status <> 'dead'
  )
);

CREATE INDEX workflow_task_sla_due_idx
  ON workflow.task_sla_events(tenant_id, facility_id, purpose_code, due_at, next_attempt_at)
  WHERE status = 'pending';

CREATE INDEX workflow_task_sla_lease_expiry_idx
  ON workflow.task_sla_events(tenant_id, facility_id, purpose_code, lease_until)
  WHERE status = 'leased';

CREATE TABLE workflow.task_sla_event_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('pending', 'leased', 'processed', 'cancelled', 'dead')),
  to_status text NOT NULL CHECK (to_status IN ('pending', 'leased', 'processed', 'cancelled', 'dead')),
  attempt_count integer NOT NULL CHECK (attempt_count BETWEEN 0 AND 8),
  lease_generation integer NOT NULL CHECK (lease_generation >= 0),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN (
    'deadline_scheduled', 'lease_claimed', 'lease_reclaimed',
    'deadline_published', 'retry_scheduled', 'retry_exhausted',
    'task_terminal'
  )),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, event_id)
    REFERENCES workflow.task_sla_events(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX workflow_task_sla_transition_history_idx
  ON workflow.task_sla_event_transitions(tenant_id, facility_id, purpose_code, event_id, occurred_at, id);

ALTER TABLE workflow.task_sla_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.task_sla_events FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.task_sla_event_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.task_sla_event_transitions FORCE ROW LEVEL SECURITY;

CREATE POLICY workflow_task_sla_event_select ON workflow.task_sla_events
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.sla.process'
  );

CREATE POLICY workflow_task_sla_event_task_cancel_select ON workflow.task_sla_events
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('workflow.task.update', 'workflow.task.escalate')
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
      WHERE t.tenant_id = task_sla_events.tenant_id
        AND t.facility_id = task_sla_events.facility_id
        AND t.purpose_code = task_sla_events.purpose_code
        AND t.id = task_sla_events.task_id
        AND t.status IN ('completed', 'cancelled', 'escalated')
        AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
        AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

CREATE POLICY workflow_task_sla_event_insert ON workflow.task_sla_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('workflow.instance.start', 'workflow.stage.advance')
    AND status = 'pending'
    AND attempt_count = 0
    AND lease_generation = 0
    AND record_version = 1
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
      WHERE t.tenant_id = task_sla_events.tenant_id
        AND t.facility_id = task_sla_events.facility_id
        AND t.purpose_code = task_sla_events.purpose_code
        AND t.id = task_sla_events.task_id
        AND t.due_at = task_sla_events.due_at
        AND t.status = 'queued'
    )
  );

CREATE POLICY workflow_task_sla_event_worker_update ON workflow.task_sla_events
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.sla.process'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.sla.process'
  );

CREATE POLICY workflow_task_sla_event_task_cancel ON workflow.task_sla_events
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('workflow.task.update', 'workflow.task.escalate')
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
      WHERE t.tenant_id = task_sla_events.tenant_id
        AND t.facility_id = task_sla_events.facility_id
        AND t.purpose_code = task_sla_events.purpose_code
        AND t.id = task_sla_events.task_id
        AND t.status IN ('completed', 'cancelled', 'escalated')
        AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
        AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('workflow.task.update', 'workflow.task.escalate')
    AND status = 'cancelled'
    AND lease_token IS NULL AND lease_owner_issuer IS NULL
    AND lease_owner_subject IS NULL AND lease_until IS NULL
  );

CREATE POLICY workflow_task_sla_transition_select ON workflow.task_sla_event_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.sla.process'
  );

CREATE POLICY workflow_task_sla_transition_insert ON workflow.task_sla_event_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.instance.start', 'workflow.stage.advance',
      'workflow.sla.process', 'workflow.task.update', 'workflow.task.escalate'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_task_sla_event_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
  lease_token text := current_setting('medflow.sla_lease_token', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.task_id IS DISTINCT FROM OLD.task_id
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.due_at IS DISTINCT FROM OLD.due_at
     OR NEW.max_attempts IS DISTINCT FROM OLD.max_attempts
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow task SLA event identity and schedule are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission = 'workflow.sla.process' THEN
    IF NEW.status = 'leased' THEN
      IF OLD.status NOT IN ('pending', 'leased')
         OR (OLD.status = 'leased' AND OLD.lease_until > now())
         OR OLD.due_at > now()
         OR OLD.next_attempt_at > now()
         OR OLD.attempt_count >= OLD.max_attempts
         OR NEW.attempt_count <> OLD.attempt_count + 1
         OR NEW.lease_generation <> OLD.lease_generation + 1
         OR NEW.lease_token IS NULL
         OR NEW.lease_token IS NOT DISTINCT FROM OLD.lease_token
         OR NEW.lease_owner_issuer IS DISTINCT FROM actor_issuer
         OR NEW.lease_owner_subject IS DISTINCT FROM actor_subject
         OR NEW.lease_until <= now()
         OR NEW.lease_until > now() + interval '15 minutes'
         OR NEW.processed_at IS NOT NULL
         OR NEW.last_error_code IS DISTINCT FROM OLD.last_error_code THEN
        RAISE EXCEPTION 'SLA event lease claim requires a due event or expired lease and a new fencing generation'
          USING ERRCODE = '42501';
      END IF;
    ELSIF NEW.status IN ('processed', 'pending') THEN
      IF OLD.status <> 'leased'
         OR OLD.lease_token::text IS DISTINCT FROM lease_token
         OR OLD.lease_owner_issuer IS DISTINCT FROM actor_issuer
         OR OLD.lease_owner_subject IS DISTINCT FROM actor_subject
         OR OLD.lease_until <= now()
         OR NEW.attempt_count IS DISTINCT FROM OLD.attempt_count
         OR NEW.lease_generation IS DISTINCT FROM OLD.lease_generation
         OR NEW.lease_token IS NOT NULL
         OR NEW.lease_owner_issuer IS NOT NULL
         OR NEW.lease_owner_subject IS NOT NULL
         OR NEW.lease_until IS NOT NULL THEN
        RAISE EXCEPTION 'SLA event completion/retry requires the current unexpired fencing lease'
          USING ERRCODE = '42501';
      END IF;
      IF NEW.status = 'processed' THEN
        IF NEW.processed_at IS NULL OR NEW.last_error_code IS NOT NULL THEN
          RAISE EXCEPTION 'processed SLA event requires timestamp and no error code'
            USING ERRCODE = '23514';
        END IF;
      ELSIF NEW.status = 'pending' THEN
        IF NEW.processed_at IS NOT NULL OR NEW.last_error_code IS NULL
           OR NEW.attempt_count >= NEW.max_attempts OR NEW.next_attempt_at <= now() THEN
          RAISE EXCEPTION 'retry SLA event requires a future backoff and remaining attempts'
            USING ERRCODE = '23514';
        END IF;
      END IF;
    ELSIF NEW.status = 'dead' THEN
      IF OLD.status <> 'leased'
         OR NEW.attempt_count IS DISTINCT FROM OLD.attempt_count
         OR NEW.lease_generation IS DISTINCT FROM OLD.lease_generation
         OR NEW.last_error_code IS NULL
         OR NEW.processed_at IS NOT NULL
         OR NEW.lease_token IS NOT NULL
         OR NEW.lease_owner_issuer IS NOT NULL
         OR NEW.lease_owner_subject IS NOT NULL
         OR NEW.lease_until IS NOT NULL
         OR OLD.attempt_count < OLD.max_attempts
         OR (
           OLD.lease_until > now()
           AND (
             OLD.lease_token::text IS DISTINCT FROM lease_token
             OR OLD.lease_owner_issuer IS DISTINCT FROM actor_issuer
             OR OLD.lease_owner_subject IS DISTINCT FROM actor_subject
           )
         ) THEN
        RAISE EXCEPTION 'SLA event may enter dead-letter state only after exhausted attempts and a valid lease/reaper condition'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'invalid SLA worker event transition'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission IN ('workflow.task.update', 'workflow.task.escalate') THEN
    IF OLD.status NOT IN ('pending', 'leased')
       OR NEW.status <> 'cancelled'
       OR NEW.attempt_count IS DISTINCT FROM OLD.attempt_count
       OR NEW.lease_generation IS DISTINCT FROM OLD.lease_generation
       OR NEW.lease_token IS NOT NULL
       OR NEW.lease_owner_issuer IS NOT NULL
       OR NEW.lease_owner_subject IS NOT NULL
       OR NEW.lease_until IS NOT NULL
       OR NEW.processed_at IS NOT NULL
       OR NOT EXISTS (
         SELECT 1 FROM workflow.tasks t
          WHERE t.tenant_id = OLD.tenant_id
            AND t.facility_id = OLD.facility_id
            AND t.purpose_code = OLD.purpose_code
            AND t.id = OLD.task_id
            AND t.status IN ('completed', 'cancelled', 'escalated')
            AND t.owner_issuer = actor_issuer
            AND t.owner_subject = actor_subject
       ) THEN
      RAISE EXCEPTION 'only the accountable task owner may cancel an SLA event for a terminal task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'SLA event update requires worker or terminal task permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER workflow_task_sla_event_update_guard
  BEFORE UPDATE ON workflow.task_sla_events
  FOR EACH ROW EXECUTE FUNCTION workflow.guard_task_sla_event_update();

GRANT USAGE ON SCHEMA workflow TO medflow_app;
GRANT SELECT, INSERT ON workflow.task_sla_events, workflow.task_sla_event_transitions TO medflow_app;
GRANT UPDATE (status, attempt_count, next_attempt_at, lease_token, lease_generation,
  lease_owner_issuer, lease_owner_subject, lease_until, last_error_code, processed_at,
  record_version, updated_at) ON workflow.task_sla_events TO medflow_app;
GRANT INSERT ON workflow.task_sla_event_transitions TO medflow_app;

-- The scheduler can read only tasks with a registered SLA event.
DROP POLICY workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = tasks.tenant_id AND e.facility_id = tasks.facility_id
             AND e.purpose_code = tasks.purpose_code AND e.task_id = tasks.id
        )
      )
    )
  );

DROP POLICY workflow_instance_scoped_select ON workflow.instances;
CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.task_sla_events e
                WHERE e.tenant_id = t.tenant_id AND e.facility_id = t.facility_id
                  AND e.purpose_code = t.purpose_code AND e.task_id = t.id
             )
        )
      )
    )
  );

DROP POLICY workflow_instance_task_version_update ON workflow.instances;
CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create',
      'workflow.handoff.respond', 'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_instance_stage_advance()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.pathway_id IS DISTINCT FROM OLD.pathway_id
     OR NEW.pathway_version IS DISTINCT FROM OLD.pathway_version
     OR NEW.definition_sha256 IS DISTINCT FROM OLD.definition_sha256
     OR NEW.safety_policy_code IS DISTINCT FROM OLD.safety_policy_code
     OR NEW.safety_policy_version IS DISTINCT FROM OLD.safety_policy_version
     OR NEW.safety_policy_sha256 IS DISTINCT FROM OLD.safety_policy_sha256
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.started_by_issuer IS DISTINCT FROM OLD.started_by_issuer
     OR NEW.started_by_subject IS DISTINCT FROM OLD.started_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow instance identity and version fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission IN (
    'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ) THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task and SLA commands may only update the workflow aggregate version'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.stage.advance' THEN
    IF NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage
       OR OLD.status NOT IN ('in_progress', 'waiting_external', 'needs_human_review')
       OR NEW.status NOT IN ('in_progress', 'completed')
       OR (NEW.status = 'completed' AND NEW.completed_at IS NULL)
       OR (NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'workflow stage transition requires a verified stage-advance command'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow instance update requires a specific workflow permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
    )
  );
