-- Durable, institution-governed workflow definitions and encounter task runtime.
-- Definitions are provisioned/approved by the institution; the application may only read approved versions.
-- Clinical pathway evaluation remains a separate deterministic kernel and is not bypassed by task status changes.

CREATE SCHEMA IF NOT EXISTS workflow;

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
    'workflow.task.escalate'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN (
    'patient.create', 'encounter.create', 'encounter.update', 'bed.assign',
    'patient.identity.match', 'patient.identity.adjudicate',
    'capture.import.create', 'capture.import.review',
    'capture.media.create', 'capture.media.review', 'capture.media.delete',
    'capture.media.retention',
    'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
    'workflow.task.escalate'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task'
  ));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN ('patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow'));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type IN ('patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow'));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type IN ('patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow'));

CREATE TABLE workflow.pathway_definitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  pathway_id text NOT NULL CHECK (pathway_id ~ '^[a-z][a-z0-9-]{2,95}$'),
  version integer NOT NULL CHECK (version >= 1),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'retired')),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  definition_sha256 text NOT NULL CHECK (definition_sha256 ~ '^[a-f0-9]{64}$'),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, pathway_id, version),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (approved_by_issuer, approved_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (status = 'approved' AND approved_by_issuer IS NOT NULL
      AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL)
    OR
    (status <> 'approved' AND approved_by_issuer IS NULL
      AND approved_by_subject IS NULL AND approved_at IS NULL)
  )
);

CREATE INDEX pathway_definition_active_lookup
  ON workflow.pathway_definitions(tenant_id, facility_id, purpose_code, pathway_id, version DESC)
  WHERE status = 'approved';

ALTER TABLE patient_administration.encounters
  ADD CONSTRAINT encounters_tenant_facility_id_purpose_unique
  UNIQUE (tenant_id, facility_id, id, purpose_code);

CREATE TABLE workflow.instances (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  pathway_id text NOT NULL,
  pathway_version integer NOT NULL,
  definition_sha256 text NOT NULL CHECK (definition_sha256 ~ '^[a-f0-9]{64}$'),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  current_stage text NOT NULL CHECK (current_stage ~ '^[a-z][a-z0-9_-]{1,63}$'),
  status text NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'waiting_external', 'blocked', 'needs_human_review',
      'completed', 'cancelled', 'failed_recoverable', 'failed_terminal')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  correlation_id uuid NOT NULL,
  started_by_issuer text NOT NULL,
  started_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, pathway_id, pathway_version)
    REFERENCES workflow.pathway_definitions(tenant_id, facility_id, purpose_code, pathway_id, version),
  FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patient_administration.patients(tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (tenant_id, facility_id, encounter_id, purpose_code)
    REFERENCES patient_administration.encounters(tenant_id, facility_id, id, purpose_code),
  FOREIGN KEY (started_by_issuer, started_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, id)
);

CREATE INDEX workflow_instances_encounter_idx
  ON workflow.instances(tenant_id, facility_id, purpose_code, encounter_id, created_at DESC);

CREATE TABLE workflow.tasks (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  workflow_instance_id uuid NOT NULL,
  stage_id text NOT NULL CHECK (stage_id ~ '^[a-z][a-z0-9_-]{1,63}$'),
  task_type text NOT NULL CHECK (task_type ~ '^[a-z][a-z0-9_-]{1,63}$'),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 180),
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'assigned', 'in_progress', 'waiting_external', 'blocked',
      'needs_human_review', 'completed', 'escalated', 'cancelled')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  owner_role_code text NOT NULL CHECK (owner_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  owner_issuer text,
  owner_subject text,
  requires_evidence boolean NOT NULL DEFAULT false,
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs) = 'array'),
  due_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  assigned_at timestamptz,
  completed_at timestamptz,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, workflow_instance_id)
    REFERENCES workflow.instances(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (owner_issuer, owner_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK ((owner_issuer IS NULL AND owner_subject IS NULL) OR
         (owner_issuer IS NOT NULL AND owner_subject IS NOT NULL)),
  CHECK ((status = 'assigned' OR status = 'in_progress' OR status = 'completed'
          OR status = 'waiting_external' OR status = 'blocked'
          OR status = 'needs_human_review' OR status = 'escalated'
          OR status = 'cancelled' OR status = 'queued')),
  CHECK ((status = 'completed' AND completed_at IS NOT NULL) OR status <> 'completed')
);

CREATE INDEX workflow_tasks_inbox_idx
  ON workflow.tasks(tenant_id, facility_id, purpose_code, owner_role_code, status, due_at, created_at);

CREATE INDEX workflow_tasks_instance_idx
  ON workflow.tasks(tenant_id, facility_id, purpose_code, workflow_instance_id, stage_id, created_at);

CREATE TABLE workflow.task_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs) = 'array'),
  task_record_version integer NOT NULL CHECK (task_record_version >= 1),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, task_id)
    REFERENCES workflow.tasks(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX workflow_task_transitions_history_idx
  ON workflow.task_transitions(tenant_id, facility_id, purpose_code, task_id, occurred_at, id);

ALTER TABLE workflow.pathway_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.pathway_definitions FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.instances ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.instances FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.task_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.task_transitions FORCE ROW LEVEL SECURITY;

CREATE POLICY workflow_definition_scoped_read ON workflow.pathway_definitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'approved'
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.definition.read', 'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read')
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
       'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate')
  );

CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.start', 'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
       'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate')
  );

CREATE POLICY workflow_task_scoped_insert ON workflow.tasks
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY workflow_task_scoped_update ON workflow.tasks
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY workflow_task_transition_scoped_select ON workflow.task_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.read', 'workflow.task.read', 'workflow.task.claim',
       'workflow.task.update', 'workflow.task.escalate')
  );

CREATE POLICY workflow_task_transition_scoped_insert ON workflow.task_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate')
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_task_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.workflow_instance_id IS DISTINCT FROM OLD.workflow_instance_id
     OR NEW.stage_id IS DISTINCT FROM OLD.stage_id
     OR NEW.task_type IS DISTINCT FROM OLD.task_type
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.priority IS DISTINCT FROM OLD.priority
     OR NEW.owner_role_code IS DISTINCT FROM OLD.owner_role_code
     OR NEW.requires_evidence IS DISTINCT FROM OLD.requires_evidence
     OR NEW.due_at IS DISTINCT FROM OLD.due_at
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at
     OR NOT (NEW.evidence_refs @> OLD.evidence_refs) THEN
    RAISE EXCEPTION 'workflow task identity and definition fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission = 'workflow.task.claim' THEN
    IF OLD.status <> 'queued' OR OLD.owner_issuer IS NOT NULL
       OR NEW.status <> 'assigned'
       OR NEW.owner_issuer IS DISTINCT FROM actor_issuer
       OR NEW.owner_subject IS DISTINCT FROM actor_subject
       OR NEW.assigned_at IS NULL OR NEW.completed_at IS NOT NULL THEN
      RAISE EXCEPTION 'task claim requires an unassigned queued task and verified claimant'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.task.update' THEN
    IF NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
       OR OLD.owner_issuer IS DISTINCT FROM actor_issuer
       OR OLD.owner_subject IS DISTINCT FROM actor_subject
       OR NEW.owner_issuer IS DISTINCT FROM OLD.owner_issuer
       OR NEW.owner_subject IS DISTINCT FROM OLD.owner_subject
       OR NEW.status NOT IN ('in_progress', 'waiting_external', 'blocked',
         'needs_human_review', 'completed', 'cancelled')
       OR NOT (
         (OLD.status = 'assigned' AND NEW.status IN ('in_progress', 'waiting_external',
           'blocked', 'needs_human_review', 'completed', 'cancelled'))
         OR (OLD.status = 'in_progress' AND NEW.status IN ('waiting_external',
           'blocked', 'needs_human_review', 'completed', 'cancelled'))
         OR (OLD.status = 'waiting_external' AND NEW.status IN ('in_progress', 'blocked'))
         OR (OLD.status = 'blocked' AND NEW.status IN ('in_progress', 'cancelled'))
         OR (OLD.status = 'needs_human_review' AND NEW.status IN ('in_progress', 'completed', 'cancelled'))
       ) THEN
      RAISE EXCEPTION 'invalid workflow task transition or task is not owned by actor'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.status = 'completed' AND NEW.completed_at IS NULL THEN
      RAISE EXCEPTION 'completed task requires completion timestamp'
        USING ERRCODE = '23514';
    END IF;
    IF NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'non-terminal task transition cannot rewrite completion time'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.task.escalate' THEN
    IF NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
       OR OLD.owner_issuer IS DISTINCT FROM actor_issuer
       OR OLD.owner_subject IS DISTINCT FROM actor_subject
       OR NEW.owner_issuer IS DISTINCT FROM OLD.owner_issuer
       OR NEW.owner_subject IS DISTINCT FROM OLD.owner_subject
       OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
       OR NEW.status <> 'escalated'
       OR OLD.status NOT IN ('assigned', 'in_progress', 'waiting_external',
         'blocked', 'needs_human_review') THEN
      RAISE EXCEPTION 'task escalation requires current owner and active task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow task update requires a specific permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER workflow_task_update_guard
  BEFORE UPDATE ON workflow.tasks
  FOR EACH ROW EXECUTE FUNCTION workflow.guard_task_update();

GRANT USAGE ON SCHEMA workflow TO medflow_app;
GRANT SELECT ON workflow.pathway_definitions, workflow.instances, workflow.tasks,
  workflow.task_transitions TO medflow_app;
GRANT INSERT ON workflow.instances, workflow.tasks, workflow.task_transitions TO medflow_app;
GRANT UPDATE (record_version, updated_at) ON workflow.instances TO medflow_app;
GRANT UPDATE (status, owner_issuer, owner_subject, assigned_at, completed_at,
  evidence_refs, record_version, updated_at) ON workflow.tasks TO medflow_app;

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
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
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate'
      ))
    )
  );
