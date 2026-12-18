-- Explicit, recipient-accepted workflow task handoffs.
-- A request never transfers task custody; ownership changes only in the recipient's accepted response transaction.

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
    'workflow.handoff.respond', 'workflow.handoff.cancel'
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
    'workflow.task.escalate', 'workflow.stage.advance',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel'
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
    'workflow_task_evidence', 'workflow_handoff'
  ));

CREATE TABLE workflow.handoffs (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  waiting_task_record_version integer NOT NULL CHECK (waiting_task_record_version >= 2),
  source_role_code text NOT NULL CHECK (source_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  source_owner_issuer text NOT NULL,
  source_owner_subject text NOT NULL,
  target_role_code text NOT NULL CHECK (target_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  requested_by_issuer text NOT NULL,
  requested_by_subject text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  responded_by_issuer text,
  responded_by_subject text,
  responded_at timestamptz,
  response_reason_code text CHECK (response_reason_code IS NULL OR response_reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, task_id)
    REFERENCES workflow.tasks(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (source_owner_issuer, source_owner_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (requested_by_issuer, requested_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (responded_by_issuer, responded_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (source_role_code <> target_role_code),
  CHECK (
    (status = 'pending' AND responded_by_issuer IS NULL AND responded_by_subject IS NULL
      AND responded_at IS NULL AND response_reason_code IS NULL)
    OR
    (status IN ('accepted', 'declined', 'cancelled') AND responded_by_issuer IS NOT NULL
      AND responded_by_subject IS NOT NULL AND responded_at IS NOT NULL
      AND response_reason_code IS NOT NULL)
  )
);

CREATE UNIQUE INDEX workflow_one_pending_handoff_per_task
  ON workflow.handoffs(tenant_id, facility_id, purpose_code, task_id)
  WHERE status = 'pending';

CREATE INDEX workflow_handoff_recipient_queue
  ON workflow.handoffs(tenant_id, facility_id, purpose_code, target_role_code, created_at)
  WHERE status = 'pending';

CREATE INDEX workflow_handoff_source_queue
  ON workflow.handoffs(tenant_id, facility_id, purpose_code, source_owner_issuer, source_owner_subject, created_at);

CREATE TABLE workflow.handoff_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  handoff_id uuid NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('pending', 'accepted', 'declined', 'cancelled')),
  to_status text NOT NULL CHECK (to_status IN ('pending', 'accepted', 'declined', 'cancelled')),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  actor_role_code text NOT NULL CHECK (actor_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  handoff_record_version integer NOT NULL CHECK (handoff_record_version >= 1),
  task_record_version integer NOT NULL CHECK (task_record_version >= 1),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, handoff_id, handoff_record_version),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, handoff_id)
    REFERENCES workflow.handoffs(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (from_status IS NULL AND to_status = 'pending' AND handoff_record_version = 1)
    OR
    (from_status = 'pending' AND to_status IN ('accepted', 'declined', 'cancelled') AND handoff_record_version = 2)
  )
);

CREATE INDEX workflow_handoff_transition_history
  ON workflow.handoff_transitions(tenant_id, facility_id, purpose_code, handoff_id, occurred_at, id);

ALTER TABLE workflow.handoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.handoffs FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.handoff_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.handoff_transitions FORCE ROW LEVEL SECURITY;

CREATE POLICY workflow_handoff_scoped_select ON workflow.handoffs
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.handoff.create', 'workflow.handoff.read',
      'workflow.handoff.respond', 'workflow.handoff.cancel',
      'workflow.task.read', 'workflow.task.update', 'workflow.task.escalate'
    )
    AND (
      (source_owner_issuer = current_setting('medflow.actor_issuer', true)
        AND source_owner_subject = current_setting('medflow.actor_subject', true))
      OR
      (requested_by_issuer = current_setting('medflow.actor_issuer', true)
        AND requested_by_subject = current_setting('medflow.actor_subject', true))
      OR
      (target_role_code = current_setting('medflow.role_code', true)
        AND current_setting('medflow.permission_code', true) IN ('workflow.handoff.read', 'workflow.handoff.respond')
        AND (status = 'pending'
          OR (responded_by_issuer = current_setting('medflow.actor_issuer', true)
            AND responded_by_subject = current_setting('medflow.actor_subject', true))))
    )
  );

CREATE POLICY workflow_handoff_scoped_insert ON workflow.handoffs
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
    AND source_owner_issuer = current_setting('medflow.actor_issuer', true)
    AND source_owner_subject = current_setting('medflow.actor_subject', true)
    AND requested_by_issuer = current_setting('medflow.actor_issuer', true)
    AND requested_by_subject = current_setting('medflow.actor_subject', true)
    AND source_role_code = current_setting('medflow.role_code', true)
    AND target_role_code <> source_role_code
    AND status = 'pending'
    AND record_version = 1
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
      WHERE t.tenant_id = handoffs.tenant_id
        AND t.facility_id = handoffs.facility_id
        AND t.purpose_code = handoffs.purpose_code
        AND t.id = handoffs.task_id
        AND t.status = 'in_progress'
        AND t.owner_role_code = handoffs.source_role_code
        AND t.owner_issuer = handoffs.source_owner_issuer
        AND t.owner_subject = handoffs.source_owner_subject
    )
    AND EXISTS (
      SELECT 1 FROM identity.role_permission_grants grant_row
      WHERE grant_row.tenant_id = handoffs.tenant_id
        AND grant_row.role_code = handoffs.target_role_code
        AND grant_row.permission_code = 'workflow.handoff.respond'
        AND grant_row.purpose_code = handoffs.purpose_code
        AND grant_row.status = 'active'
    )
  );

CREATE POLICY workflow_handoff_recipient_update ON workflow.handoffs
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.handoff.respond'
    AND status = 'pending'
    AND target_role_code = current_setting('medflow.role_code', true)
    AND (source_owner_issuer <> current_setting('medflow.actor_issuer', true)
      OR source_owner_subject <> current_setting('medflow.actor_subject', true))
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.handoff.respond'
    AND status IN ('accepted', 'declined')
    AND target_role_code = current_setting('medflow.role_code', true)
    AND responded_by_issuer = current_setting('medflow.actor_issuer', true)
    AND responded_by_subject = current_setting('medflow.actor_subject', true)
    AND responded_at IS NOT NULL
    AND response_reason_code IS NOT NULL
  );

CREATE POLICY workflow_handoff_source_cancel ON workflow.handoffs
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.handoff.cancel'
    AND status = 'pending'
    AND source_owner_issuer = current_setting('medflow.actor_issuer', true)
    AND source_owner_subject = current_setting('medflow.actor_subject', true)
    AND source_role_code = current_setting('medflow.role_code', true)
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.handoff.cancel'
    AND status = 'cancelled'
    AND source_owner_issuer = current_setting('medflow.actor_issuer', true)
    AND source_owner_subject = current_setting('medflow.actor_subject', true)
    AND responded_by_issuer = current_setting('medflow.actor_issuer', true)
    AND responded_by_subject = current_setting('medflow.actor_subject', true)
    AND responded_at IS NOT NULL
    AND response_reason_code IS NOT NULL
  );

CREATE POLICY workflow_handoff_transition_scoped_select ON workflow.handoff_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.handoff.create', 'workflow.handoff.read',
      'workflow.handoff.respond', 'workflow.handoff.cancel',
      'workflow.task.read'
    )
    AND EXISTS (
      SELECT 1 FROM workflow.handoffs h
      WHERE h.tenant_id = handoff_transitions.tenant_id
        AND h.facility_id = handoff_transitions.facility_id
        AND h.purpose_code = handoff_transitions.purpose_code
        AND h.id = handoff_transitions.handoff_id
    )
  );

CREATE POLICY workflow_handoff_transition_scoped_insert ON workflow.handoff_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND actor_role_code = current_setting('medflow.role_code', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_handoff_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
  actor_role text := current_setting('medflow.role_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.task_id IS DISTINCT FROM OLD.task_id
     OR NEW.source_role_code IS DISTINCT FROM OLD.source_role_code
     OR NEW.source_owner_issuer IS DISTINCT FROM OLD.source_owner_issuer
     OR NEW.source_owner_subject IS DISTINCT FROM OLD.source_owner_subject
     OR NEW.target_role_code IS DISTINCT FROM OLD.target_role_code
     OR NEW.requested_by_issuer IS DISTINCT FROM OLD.requested_by_issuer
     OR NEW.requested_by_subject IS DISTINCT FROM OLD.requested_by_subject
     OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow handoff identity and request fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status <> 'pending' OR NEW.status NOT IN ('accepted', 'declined', 'cancelled')
     OR NEW.responded_by_issuer IS DISTINCT FROM actor_issuer
     OR NEW.responded_by_subject IS DISTINCT FROM actor_subject
     OR NEW.responded_at IS NULL OR NEW.response_reason_code IS NULL THEN
    RAISE EXCEPTION 'workflow handoff response must be a single actor-attributed terminal decision'
      USING ERRCODE = '42501';
  END IF;

  IF permission = 'workflow.handoff.respond' THEN
    IF NEW.status NOT IN ('accepted', 'declined')
       OR NEW.target_role_code IS DISTINCT FROM actor_role
       OR (OLD.source_owner_issuer = actor_issuer AND OLD.source_owner_subject = actor_subject) THEN
      RAISE EXCEPTION 'only a different actor in the targeted role may accept or decline a handoff'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.handoff.cancel' THEN
    IF NEW.status <> 'cancelled'
       OR OLD.source_owner_issuer IS DISTINCT FROM actor_issuer
       OR OLD.source_owner_subject IS DISTINCT FROM actor_subject
       OR OLD.source_role_code IS DISTINCT FROM actor_role THEN
      RAISE EXCEPTION 'only the original accountable owner may cancel a pending handoff'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow handoff response requires recipient or source-owner permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER workflow_handoff_update_guard
  BEFORE UPDATE ON workflow.handoffs
  FOR EACH ROW EXECUTE FUNCTION workflow.guard_handoff_update();

CREATE OR REPLACE FUNCTION workflow.guard_task_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
  actor_role text := current_setting('medflow.role_code', true);
  matching_handoff record;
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
    IF NEW.owner_role_code IS DISTINCT FROM OLD.owner_role_code
       OR OLD.status <> 'queued' OR OLD.owner_issuer IS NOT NULL
       OR NEW.status <> 'assigned'
       OR NEW.owner_issuer IS DISTINCT FROM actor_issuer
       OR NEW.owner_subject IS DISTINCT FROM actor_subject
       OR NEW.assigned_at IS NULL OR NEW.completed_at IS NOT NULL THEN
      RAISE EXCEPTION 'task claim requires an unassigned queued task and verified claimant'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.task.update' THEN
    IF NEW.owner_role_code IS DISTINCT FROM OLD.owner_role_code
       OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
       OR OLD.owner_issuer IS DISTINCT FROM actor_issuer
       OR OLD.owner_subject IS DISTINCT FROM actor_subject
       OR NEW.owner_issuer IS DISTINCT FROM OLD.owner_issuer
       OR NEW.owner_subject IS DISTINCT FROM OLD.owner_subject
       OR EXISTS (SELECT 1 FROM workflow.handoffs h WHERE h.task_id = OLD.id AND h.status = 'pending')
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
    IF NEW.owner_role_code IS DISTINCT FROM OLD.owner_role_code
       OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
       OR OLD.owner_issuer IS DISTINCT FROM actor_issuer
       OR OLD.owner_subject IS DISTINCT FROM actor_subject
       OR NEW.owner_issuer IS DISTINCT FROM OLD.owner_issuer
       OR NEW.owner_subject IS DISTINCT FROM OLD.owner_subject
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
       OR EXISTS (SELECT 1 FROM workflow.handoffs h WHERE h.task_id = OLD.id AND h.status = 'pending')
       OR NEW.status <> 'escalated'
       OR OLD.status NOT IN ('assigned', 'in_progress', 'waiting_external',
         'blocked', 'needs_human_review') THEN
      RAISE EXCEPTION 'task escalation requires current owner and active task'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.handoff.create' THEN
    SELECT * INTO matching_handoff
      FROM workflow.handoffs
     WHERE tenant_id = OLD.tenant_id AND facility_id = OLD.facility_id
       AND purpose_code = OLD.purpose_code AND task_id = OLD.id
       AND id = NULLIF(current_setting('medflow.handoff_id', true), '')::uuid
       AND status = 'pending'
       AND waiting_task_record_version = NEW.record_version
       AND source_owner_issuer = actor_issuer AND source_owner_subject = actor_subject
       AND source_role_code = actor_role;
    IF NOT FOUND OR OLD.status <> 'in_progress' OR NEW.status <> 'waiting_external'
       OR OLD.owner_issuer IS DISTINCT FROM actor_issuer
       OR OLD.owner_subject IS DISTINCT FROM actor_subject
       OR NEW.owner_issuer IS DISTINCT FROM OLD.owner_issuer
       OR NEW.owner_subject IS DISTINCT FROM OLD.owner_subject
       OR NEW.owner_role_code IS DISTINCT FROM OLD.owner_role_code
       OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task handoff request requires current owner and pending handoff record'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.handoff.respond' THEN
    SELECT * INTO matching_handoff
      FROM workflow.handoffs
     WHERE tenant_id = OLD.tenant_id AND facility_id = OLD.facility_id
       AND purpose_code = OLD.purpose_code AND task_id = OLD.id
       AND id = NULLIF(current_setting('medflow.handoff_id', true), '')::uuid
       AND status IN ('accepted', 'declined')
       AND waiting_task_record_version = OLD.record_version
       AND source_owner_issuer = OLD.owner_issuer
       AND source_owner_subject = OLD.owner_subject
       AND target_role_code = actor_role
       AND responded_by_issuer = actor_issuer
       AND responded_by_subject = actor_subject;
    IF NOT FOUND OR OLD.status <> 'waiting_external'
       OR (matching_handoff.status = 'accepted' AND (
         NEW.status <> 'assigned'
         OR NEW.owner_issuer IS DISTINCT FROM actor_issuer
         OR NEW.owner_subject IS DISTINCT FROM actor_subject
         OR NEW.owner_role_code IS DISTINCT FROM actor_role
         OR NEW.assigned_at IS NULL
         OR NEW.completed_at IS NOT NULL
       ))
       OR (matching_handoff.status = 'declined' AND (
         NEW.status <> 'in_progress'
         OR NEW.owner_issuer IS DISTINCT FROM OLD.owner_issuer
         OR NEW.owner_subject IS DISTINCT FROM OLD.owner_subject
         OR NEW.owner_role_code IS DISTINCT FROM OLD.owner_role_code
         OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
         OR NEW.completed_at IS DISTINCT FROM OLD.completed_at
       )) THEN
      RAISE EXCEPTION 'task ownership may change only after a valid recipient decision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.handoff.cancel' THEN
    SELECT * INTO matching_handoff
      FROM workflow.handoffs
     WHERE tenant_id = OLD.tenant_id AND facility_id = OLD.facility_id
       AND purpose_code = OLD.purpose_code AND task_id = OLD.id
       AND id = NULLIF(current_setting('medflow.handoff_id', true), '')::uuid
       AND status = 'cancelled'
       AND waiting_task_record_version = OLD.record_version
       AND source_owner_issuer = actor_issuer AND source_owner_subject = actor_subject
       AND source_role_code = actor_role
       AND responded_by_issuer = actor_issuer AND responded_by_subject = actor_subject;
    IF NOT FOUND OR OLD.status <> 'waiting_external' OR NEW.status <> 'in_progress'
       OR NEW.owner_issuer IS DISTINCT FROM OLD.owner_issuer
       OR NEW.owner_subject IS DISTINCT FROM OLD.owner_subject
       OR NEW.owner_role_code IS DISTINCT FROM OLD.owner_role_code
       OR NEW.assigned_at IS DISTINCT FROM OLD.assigned_at
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'only the original owner may cancel a pending handoff and resume the task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow task update requires a specific permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

-- The version trigger from migration 0013 also protects aggregate updates issued by handoff commands.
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
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel'
  ) THEN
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
           WHERE t.tenant_id = instances.tenant_id
             AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code
             AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id
                      AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code
                      AND h.task_id = t.id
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
           WHERE t.tenant_id = instances.tenant_id
             AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code
             AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id
                  AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code
                  AND h.task_id = t.id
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
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel'
    )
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
               WHERE h.tenant_id = tasks.tenant_id
                 AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code
                 AND h.task_id = tasks.id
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
           WHERE h.tenant_id = tasks.tenant_id
             AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code
             AND h.task_id = tasks.id
        )
      )
    )
  );

DROP POLICY workflow_task_scoped_update ON workflow.tasks;
CREATE POLICY workflow_task_scoped_update ON workflow.tasks
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

DROP POLICY workflow_task_transition_scoped_select ON workflow.task_transitions;
CREATE POLICY workflow_task_transition_scoped_select ON workflow.task_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.instance.read', 'workflow.task.read', 'workflow.task.claim',
      'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance'
    )
  );

DROP POLICY workflow_task_transition_scoped_insert ON workflow.task_transitions;
CREATE POLICY workflow_task_transition_scoped_insert ON workflow.task_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
      'workflow.task.escalate', 'workflow.stage.advance',
      'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

GRANT SELECT ON workflow.handoffs, workflow.handoff_transitions TO medflow_app;
GRANT INSERT ON workflow.handoffs, workflow.handoff_transitions TO medflow_app;
GRANT UPDATE (status, responded_by_issuer, responded_by_subject, responded_at,
  response_reason_code, record_version, updated_at) ON workflow.handoffs TO medflow_app;
GRANT UPDATE (owner_role_code, owner_issuer, owner_subject, status, assigned_at,
  completed_at, record_version, updated_at) ON workflow.tasks TO medflow_app;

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
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel'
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
