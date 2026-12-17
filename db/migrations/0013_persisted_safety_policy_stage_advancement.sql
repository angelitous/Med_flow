-- Institution-approved Safety Hook policy versions and evidence-gated durable stage transitions.
-- Stage progression is not a patient discharge, diagnosis, medication order or clinical attestation.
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
    'workflow.task.escalate', 'workflow.stage.advance'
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
    'workflow.task.escalate', 'workflow.stage.advance'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task',
    'workflow_stage_transition', 'workflow_safety_evaluation'
  ));

CREATE TABLE workflow.safety_policy_versions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  safety_policy_code text NOT NULL CHECK (safety_policy_code ~ '^[a-z][a-z0-9-]{2,95}$'),
  version integer NOT NULL CHECK (version >= 1),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'retired')),
  policy jsonb NOT NULL CHECK (jsonb_typeof(policy) = 'object'),
  policy_sha256 text NOT NULL CHECK (policy_sha256 ~ '^[a-f0-9]{64}$'),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, safety_policy_code, version),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (approved_by_issuer, approved_by_subject) REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (created_by_issuer, created_by_subject) REFERENCES identity.principals(issuer, subject),
  CHECK (
    (status = 'approved' AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL)
    OR
    (status <> 'approved' AND approved_by_issuer IS NULL AND approved_by_subject IS NULL AND approved_at IS NULL)
  )
);

CREATE INDEX workflow_safety_policy_lookup
  ON workflow.safety_policy_versions(tenant_id, facility_id, purpose_code, safety_policy_code, version DESC)
  WHERE status = 'approved';

ALTER TABLE workflow.instances
  ADD COLUMN safety_policy_code text,
  ADD COLUMN safety_policy_version integer,
  ADD COLUMN safety_policy_sha256 text;

ALTER TABLE workflow.instances
  ADD CONSTRAINT workflow_instance_safety_policy_fk
  FOREIGN KEY (tenant_id, facility_id, purpose_code, safety_policy_code, safety_policy_version)
  REFERENCES workflow.safety_policy_versions(tenant_id, facility_id, purpose_code, safety_policy_code, version),
  ADD CONSTRAINT workflow_instance_safety_policy_snapshot_check
  CHECK (
    (safety_policy_code IS NOT NULL AND safety_policy_version IS NOT NULL
      AND safety_policy_version >= 1 AND safety_policy_sha256 ~ '^[a-f0-9]{64}$')
    OR
    (safety_policy_code IS NULL AND safety_policy_version IS NULL AND safety_policy_sha256 IS NULL)
  );

CREATE TABLE workflow.safety_evaluations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  workflow_instance_id uuid NOT NULL,
  from_stage text NOT NULL,
  target_stage text NOT NULL,
  safety_policy_code text NOT NULL,
  safety_policy_version integer NOT NULL,
  safety_policy_sha256 text NOT NULL CHECK (safety_policy_sha256 ~ '^[a-f0-9]{64}$'),
  facts_sha256 text NOT NULL CHECK (facts_sha256 ~ '^[a-f0-9]{64}$'),
  findings jsonb NOT NULL CHECK (jsonb_typeof(findings) = 'array'),
  decision text NOT NULL CHECK (decision IN ('allowed', 'human_review', 'blocked')),
  evaluated_by_issuer text NOT NULL,
  evaluated_by_subject text NOT NULL,
  correlation_id uuid NOT NULL,
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, workflow_instance_id)
    REFERENCES workflow.instances(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, safety_policy_code, safety_policy_version)
    REFERENCES workflow.safety_policy_versions(tenant_id, facility_id, purpose_code, safety_policy_code, version),
  FOREIGN KEY (evaluated_by_issuer, evaluated_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX workflow_safety_evaluations_instance_idx
  ON workflow.safety_evaluations(tenant_id, facility_id, purpose_code, workflow_instance_id, evaluated_at DESC);

CREATE TABLE workflow.stage_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  workflow_instance_id uuid NOT NULL,
  safety_evaluation_id uuid NOT NULL,
  from_stage text NOT NULL,
  to_stage text NOT NULL,
  instance_record_version integer NOT NULL CHECK (instance_record_version >= 2),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, workflow_instance_id, instance_record_version),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, workflow_instance_id)
    REFERENCES workflow.instances(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, safety_evaluation_id)
    REFERENCES workflow.safety_evaluations(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX workflow_stage_transitions_history_idx
  ON workflow.stage_transitions(tenant_id, facility_id, purpose_code, workflow_instance_id, occurred_at, id);

ALTER TABLE workflow.safety_policy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.safety_policy_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.safety_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.safety_evaluations FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.stage_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.stage_transitions FORCE ROW LEVEL SECURITY;


DROP POLICY workflow_definition_scoped_read ON workflow.pathway_definitions;
CREATE POLICY workflow_definition_scoped_read ON workflow.pathway_definitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'approved'
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.definition.read', 'workflow.instance.start', 'workflow.instance.read',
       'workflow.task.read', 'workflow.stage.advance')
  );

CREATE POLICY workflow_safety_policy_scoped_read ON workflow.safety_policy_versions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'approved'
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.start', 'workflow.instance.read', 'workflow.stage.advance')
  );

CREATE POLICY workflow_safety_evaluation_scoped_select ON workflow.safety_evaluations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.read', 'workflow.task.read', 'workflow.stage.advance')
  );

CREATE POLICY workflow_safety_evaluation_scoped_insert ON workflow.safety_evaluations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.stage.advance'
    AND evaluated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND evaluated_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY workflow_stage_transition_scoped_select ON workflow.stage_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.read', 'workflow.task.read', 'workflow.stage.advance')
  );

CREATE POLICY workflow_stage_transition_scoped_insert ON workflow.stage_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.stage.advance'
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

DROP POLICY workflow_instance_scoped_select ON workflow.instances;
CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
       'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance')
  );

DROP POLICY workflow_instance_task_version_update ON workflow.instances;
CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

DROP POLICY workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
       'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance')
  );

DROP POLICY workflow_task_scoped_insert ON workflow.tasks;
CREATE POLICY workflow_task_scoped_insert ON workflow.tasks
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('workflow.instance.start', 'workflow.stage.advance')
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

DROP POLICY workflow_task_transition_scoped_select ON workflow.task_transitions;
CREATE POLICY workflow_task_transition_scoped_select ON workflow.task_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.read', 'workflow.task.read', 'workflow.task.claim',
       'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance')
  );

DROP POLICY workflow_task_transition_scoped_insert ON workflow.task_transitions;
CREATE POLICY workflow_task_transition_scoped_insert ON workflow.task_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN
      ('workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
       'workflow.task.escalate', 'workflow.stage.advance')
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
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

  IF permission IN ('workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate') THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task commands may only update the workflow aggregate version'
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

CREATE TRIGGER workflow_instance_stage_advance_guard
  BEFORE UPDATE ON workflow.instances
  FOR EACH ROW EXECUTE FUNCTION workflow.guard_instance_stage_advance();

GRANT SELECT ON workflow.safety_policy_versions, workflow.safety_evaluations, workflow.stage_transitions TO medflow_app;
GRANT INSERT ON workflow.safety_evaluations, workflow.stage_transitions TO medflow_app;
GRANT UPDATE (current_stage, status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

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
        'workflow.task.escalate', 'workflow.stage.advance'
      ))
    )
  );
