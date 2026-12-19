-- R2.1: institution-configured assignment response windows and supervisor escalation.
-- Expiry, escalation record and outbox event commit in one DB transaction.
-- No external network side-effect is performed by the worker, so SKIP LOCKED
-- plus atomic transitions/outbox is sufficient; failed transactions roll back
-- and are safely retried on the next scheduler invocation.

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
    'workflow.handoff.respond', 'workflow.handoff.cancel', 'workflow.sla.process',
    'organization.profile.read', 'organization.profile.create',
    'organization.profile.revise', 'organization.profile.approve',
    'organization.profile.activate', 'organization.commissioning.read',
    'resolution.case.create', 'resolution.case.read',
    'resolution.case.reporter_identity.read', 'resolution.case.security.read',
    'resolution.case.security.reporter_identity.read',
    'resolution.case.acknowledge', 'resolution.case.triage', 'resolution.case.assign',
    'resolution.case.assignment.respond', 'resolution.case.assignment.cancel',
    'resolution.case.assignment.read', 'resolution.case.assignment.expiry.process',
    'resolution.case.assignment.escalation.read',
    'resolution.case.assignment.escalation.acknowledge',
    'resolution.case.security.acknowledge', 'resolution.case.security.triage',
    'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
    'resolution.case.security.assignment.cancel', 'resolution.case.security.assignment.read',
    'resolution.case.security.assignment.expiry.process',
    'resolution.case.security.assignment.escalation.read',
    'resolution.case.security.assignment.escalation.acknowledge'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN (
    'patient.create', 'encounter.create', 'encounter.update', 'bed.assign',
    'patient.identity.match', 'patient.identity.adjudicate',
    'capture.import.create', 'capture.import.review',
    'capture.media.create', 'capture.media.review', 'capture.media.delete', 'capture.media.retention',
    'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
    'workflow.task.escalate', 'workflow.stage.advance',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'resolution.case.create', 'resolution.case.acknowledge', 'resolution.case.triage',
    'resolution.case.assign', 'resolution.case.assignment.respond',
    'resolution.case.assignment.cancel', 'resolution.case.assignment.escalation.acknowledge'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_action_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_action_check
  CHECK (action IN (
    'read', 'create', 'update', 'deny',
    'acknowledge', 'triage', 'offer_assignment', 'read_assignment_queue',
    'accept_assignment', 'decline_assignment', 'cancel_assignment',
    'expire_assignment', 'create_assignment_escalation',
    'read_assignment_escalation_queue', 'acknowledge_assignment_escalation'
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
    'workflow_task_evidence', 'workflow_handoff', 'workflow_task_sla_event',
    'institution_profile', 'commissioning_preflight',
    'resolution_case', 'resolution_case_transition', 'resolution_case_assignment',
    'resolution_case_assignment_escalation'
  ));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'resolution_case', 'resolution_case_assignment',
    'resolution_case_assignment_escalation'
  ));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'resolution_case', 'resolution_case_assignment',
    'resolution_case_assignment_escalation'
  ));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'resolution_case', 'resolution_case_assignment',
    'resolution_case_assignment_escalation'
  ));

CREATE TABLE resolution.assignment_sla_policies (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_domain text NOT NULL CHECK (case_domain IN (
    'patient_safety', 'operational', 'technical', 'data_quality', 'privacy_security'
  )),
  target_role_code text NOT NULL CHECK (target_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  acceptance_window_seconds integer NOT NULL CHECK (acceptance_window_seconds BETWEEN 1 AND 604800),
  escalation_role_code text NOT NULL CHECK (escalation_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  policy_version integer NOT NULL DEFAULT 1 CHECK (policy_version >= 1),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, id),
  CHECK (
    (case_domain IN ('operational', 'technical') AND purpose_code = 'operations')
    OR (case_domain IN ('patient_safety', 'data_quality', 'privacy_security') AND purpose_code = 'quality')
  )
);

CREATE UNIQUE INDEX resolution_assignment_sla_policy_active_uq
  ON resolution.assignment_sla_policies(
    tenant_id, facility_id, purpose_code, case_domain, target_role_code
  ) WHERE active = true;

ALTER TABLE resolution.assignment_sla_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.assignment_sla_policies FORCE ROW LEVEL SECURITY;
GRANT SELECT ON resolution.assignment_sla_policies TO medflow_app;

CREATE POLICY resolution_assignment_sla_policy_select ON resolution.assignment_sla_policies
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND active = true
    AND (
      (case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assign')
      OR
      (case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assign')
    )
  );

ALTER TABLE resolution.case_assignments
  ADD COLUMN sla_policy_id uuid,
  ADD COLUMN sla_policy_version integer,
  ADD COLUMN escalation_role_code text,
  ADD CONSTRAINT resolution_case_assignment_sla_fields_check
    CHECK (
      (expires_at IS NULL AND sla_policy_id IS NULL AND sla_policy_version IS NULL AND escalation_role_code IS NULL)
      OR
      (expires_at IS NOT NULL AND sla_policy_id IS NOT NULL AND sla_policy_version IS NOT NULL
       AND sla_policy_version >= 1 AND escalation_role_code IS NOT NULL
       AND escalation_role_code ~ '^[a-z][a-z0-9_]{1,63}
    ),
  ADD CONSTRAINT resolution_case_assignment_sla_policy_fk
    FOREIGN KEY (tenant_id, facility_id, purpose_code, sla_policy_id)
    REFERENCES resolution.assignment_sla_policies(tenant_id, facility_id, purpose_code, id);

CREATE INDEX resolution_case_assignment_expiry_due_idx
  ON resolution.case_assignments(tenant_id, facility_id, purpose_code, expires_at, id)
  WHERE status = 'pending' AND expires_at IS NOT NULL;

CREATE TABLE resolution.case_assignment_escalations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL,
  case_id uuid NOT NULL,
  case_domain text NOT NULL CHECK (case_domain IN (
    'patient_safety', 'operational', 'technical', 'data_quality', 'privacy_security'
  )),
  target_role_code text NOT NULL CHECK (target_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  reason_code text NOT NULL CHECK (reason_code = 'assignment_expired'),
  acknowledged_by_actor_hash text CHECK (
    acknowledged_by_actor_hash IS NULL OR acknowledged_by_actor_hash ~ '^[a-f0-9]{64}$'
  ),
  acknowledged_by_role_code text CHECK (
    acknowledged_by_role_code IS NULL OR acknowledged_by_role_code ~ '^[a-z][a-z0-9_]{1,63}$'
  ),
  acknowledgement_reason_code text CHECK (
    acknowledgement_reason_code IS NULL OR acknowledgement_reason_code ~ '^[a-z][a-z0-9_.-]{1,63}$'
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, assignment_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, assignment_id)
    REFERENCES resolution.case_assignments(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, case_id)
    REFERENCES resolution.cases(tenant_id, facility_id, purpose_code, id),
  CHECK (
    (case_domain IN ('operational', 'technical') AND purpose_code = 'operations')
    OR (case_domain IN ('patient_safety', 'data_quality', 'privacy_security') AND purpose_code = 'quality')
  ),
  CHECK (
    (status = 'open' AND acknowledged_by_actor_hash IS NULL
      AND acknowledged_by_role_code IS NULL AND acknowledgement_reason_code IS NULL
      AND acknowledged_at IS NULL)
    OR
    (status = 'acknowledged' AND acknowledged_by_actor_hash IS NOT NULL
      AND acknowledged_by_role_code IS NOT NULL AND acknowledgement_reason_code IS NOT NULL
      AND acknowledged_at IS NOT NULL)
  )
);

CREATE INDEX resolution_case_assignment_escalation_queue_idx
  ON resolution.case_assignment_escalations(
    tenant_id, facility_id, purpose_code, target_role_code, status, created_at
  );

CREATE TABLE resolution.case_assignment_escalation_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  escalation_id uuid NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('open', 'acknowledged')),
  to_status text NOT NULL CHECK (to_status IN ('open', 'acknowledged')),
  reason_code text NOT NULL CHECK (reason_code IN ('assignment_expired', 'escalation_acknowledged')),
  actor_hash text NOT NULL CHECK (actor_hash ~ '^[a-f0-9]{64}$'),
  actor_role_code text NOT NULL CHECK (actor_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  escalation_version integer NOT NULL CHECK (escalation_version >= 1),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, escalation_id)
    REFERENCES resolution.case_assignment_escalations(tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, escalation_id, escalation_version),
  CHECK (
    (escalation_version = 1 AND from_status IS NULL AND to_status = 'open' AND reason_code = 'assignment_expired')
    OR
    (escalation_version > 1 AND from_status = 'open' AND to_status = 'acknowledged'
      AND reason_code = 'escalation_acknowledged')
  )
);

REVOKE SELECT, INSERT, UPDATE ON resolution.case_assignment_escalations,
  resolution.case_assignment_escalation_transitions FROM PUBLIC;
GRANT SELECT, INSERT ON resolution.case_assignment_escalations TO medflow_app;
GRANT UPDATE (
  status, record_version, updated_at, acknowledged_by_actor_hash,
  acknowledged_by_role_code, acknowledgement_reason_code, acknowledged_at
) ON resolution.case_assignment_escalations TO medflow_app;
GRANT SELECT, INSERT ON resolution.case_assignment_escalation_transitions TO medflow_app;

ALTER TABLE resolution.case_assignment_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_escalations FORCE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_escalation_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_escalation_transitions FORCE ROW LEVEL SECURITY;

DROP POLICY resolution_case_assignment_select ON resolution.case_assignments;
CREATE POLICY resolution_case_assignment_select ON resolution.case_assignments
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (case_domain <> 'privacy_security' AND (
        current_setting('medflow.permission_code', true) IN (
          'resolution.case.assign', 'resolution.case.assignment.expiry.process'
        )
        OR (
          current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true)
        )
        OR (
          current_setting('medflow.permission_code', true) IN (
            'resolution.case.assignment.read', 'resolution.case.assignment.respond'
          )
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true))
        )
      ))
      OR
      (case_domain = 'privacy_security' AND (
        current_setting('medflow.permission_code', true) IN (
          'resolution.case.security.assign', 'resolution.case.security.assignment.expiry.process'
        )
        OR (
          current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true)
        )
        OR (
          current_setting('medflow.permission_code', true) IN (
            'resolution.case.security.assignment.read',
            'resolution.case.security.assignment.respond'
          )
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true))
        )
      ))
    )
  );

DROP POLICY resolution_case_assignment_update ON resolution.case_assignments;
CREATE POLICY resolution_case_assignment_update ON resolution.case_assignments
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'pending'
    AND (
      (case_domain <> 'privacy_security' AND (
        (current_setting('medflow.permission_code', true) = 'resolution.case.assignment.respond'
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true)))
        OR (current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true))
        OR current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process'
      ))
      OR
      (case_domain = 'privacy_security' AND (
        (current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.respond'
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true)))
        OR (current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true))
        OR current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process'
      ))
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND responded_by_actor_hash = current_setting('medflow.actor_hash', true)
    AND responded_by_role_code = current_setting('medflow.role_code', true)
    AND responded_at IS NOT NULL AND response_reason_code IS NOT NULL
    AND (
      (status IN ('accepted', 'declined') AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.respond')
      OR (status = 'cancelled' AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel')
      OR (status = 'expired' AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process')
      OR (status IN ('accepted', 'declined') AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.respond')
      OR (status = 'cancelled' AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel')
      OR (status = 'expired' AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process')
    )
  );

CREATE OR REPLACE FUNCTION resolution.guard_assignment_response_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $func$
DECLARE
  permission_code text := current_setting('medflow.permission_code', true);
  actor_hash text := current_setting('medflow.actor_hash', true);
  actor_role text := current_setting('medflow.role_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.case_id IS DISTINCT FROM OLD.case_id
     OR NEW.case_domain IS DISTINCT FROM OLD.case_domain
     OR NEW.previous_assignment_id IS DISTINCT FROM OLD.previous_assignment_id
     OR NEW.case_record_version_at_offer IS DISTINCT FROM OLD.case_record_version_at_offer
     OR NEW.target_role_code IS DISTINCT FROM OLD.target_role_code
     OR NEW.target_actor_hash IS DISTINCT FROM OLD.target_actor_hash
     OR NEW.requester_actor_hash IS DISTINCT FROM OLD.requester_actor_hash
     OR NEW.requester_role_code IS DISTINCT FROM OLD.requester_role_code
     OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR NEW.sla_policy_id IS DISTINCT FROM OLD.sla_policy_id
     OR NEW.sla_policy_version IS DISTINCT FROM OLD.sla_policy_version
     OR NEW.escalation_role_code IS DISTINCT FROM OLD.escalation_role_code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'assignment identity and SLA snapshot are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission_code IN (
    'resolution.case.assignment.respond',
    'resolution.case.security.assignment.respond'
  ) THEN
    IF OLD.status <> 'pending' OR NEW.status NOT IN ('accepted', 'declined') THEN
      RAISE EXCEPTION 'only pending assignment offers may be accepted or declined'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission_code IN (
    'resolution.case.assignment.cancel',
    'resolution.case.security.assignment.cancel'
  ) THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'cancelled' THEN
      RAISE EXCEPTION 'only pending assignment offers may be cancelled'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission_code IN (
    'resolution.case.assignment.expiry.process',
    'resolution.case.security.assignment.expiry.process'
  ) THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'expired'
       OR OLD.expires_at IS NULL OR OLD.expires_at > now()
       OR NEW.responded_by_actor_hash IS DISTINCT FROM actor_hash
       OR NEW.responded_by_role_code IS DISTINCT FROM actor_role
       OR NEW.response_reason_code <> 'assignment_expired' THEN
      RAISE EXCEPTION 'assignment expiry requires a due pending offer and authenticated expiry worker'
        USING ERRCODE = '42501';
    END IF;
    IF (OLD.case_domain = 'privacy_security'
        AND permission_code <> 'resolution.case.security.assignment.expiry.process')
       OR (OLD.case_domain <> 'privacy_security'
        AND permission_code <> 'resolution.case.assignment.expiry.process') THEN
      RAISE EXCEPTION 'assignment expiry worker permission does not match case domain'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'permission cannot mutate resolution assignment rows'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$func$;

DROP POLICY resolution_case_assignment_transition_select ON resolution.case_assignment_transitions;
CREATE POLICY resolution_case_assignment_transition_select ON resolution.case_assignment_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments assignment
       WHERE assignment.tenant_id = resolution.case_assignment_transitions.tenant_id
         AND assignment.facility_id = resolution.case_assignment_transitions.facility_id
         AND assignment.purpose_code = resolution.case_assignment_transitions.purpose_code
         AND assignment.id = resolution.case_assignment_transitions.assignment_id
    )
    AND current_setting('medflow.permission_code', true) IN (
      'resolution.case.assign', 'resolution.case.assignment.read',
      'resolution.case.assignment.respond', 'resolution.case.assignment.cancel',
      'resolution.case.assignment.expiry.process',
      'resolution.case.security.assign', 'resolution.case.security.assignment.read',
      'resolution.case.security.assignment.respond', 'resolution.case.security.assignment.cancel',
      'resolution.case.security.assignment.expiry.process'
    )
  );

DROP POLICY resolution_case_assignment_transition_insert ON resolution.case_assignment_transitions;
CREATE POLICY resolution_case_assignment_transition_insert ON resolution.case_assignment_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND actor_hash = current_setting('medflow.actor_hash', true)
    AND actor_role_code = current_setting('medflow.role_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments assignment
       WHERE assignment.tenant_id = resolution.case_assignment_transitions.tenant_id
         AND assignment.facility_id = resolution.case_assignment_transitions.facility_id
         AND assignment.purpose_code = resolution.case_assignment_transitions.purpose_code
         AND assignment.id = resolution.case_assignment_transitions.assignment_id
         AND assignment.status = resolution.case_assignment_transitions.to_status
         AND assignment.record_version = resolution.case_assignment_transitions.assignment_version
         AND (
           (assignment.case_domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
             'resolution.case.assign', 'resolution.case.assignment.respond',
             'resolution.case.assignment.cancel', 'resolution.case.assignment.expiry.process'
           ))
           OR
           (assignment.case_domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
             'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
             'resolution.case.security.assignment.cancel', 'resolution.case.security.assignment.expiry.process'
           ))
         )
    )
  );

CREATE POLICY resolution_case_assignment_escalation_select ON resolution.case_assignment_escalations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (
        target_role_code = current_setting('medflow.role_code', true)
        AND (
          (case_domain <> 'privacy_security'
            AND current_setting('medflow.permission_code', true) IN (
              'resolution.case.assignment.escalation.read',
              'resolution.case.assignment.escalation.acknowledge'
            ))
          OR
          (case_domain = 'privacy_security'
            AND current_setting('medflow.permission_code', true) IN (
              'resolution.case.security.assignment.escalation.read',
              'resolution.case.security.assignment.escalation.acknowledge'
            ))
        )
      )
      OR
      (
        status = 'open' AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process'
      )
      OR
      (
        status = 'open' AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process'
      )
    )
  );

CREATE POLICY resolution_case_assignment_escalation_insert ON resolution.case_assignment_escalations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'open' AND record_version = 1
    AND reason_code = 'assignment_expired'
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments assignment
       WHERE assignment.tenant_id = resolution.case_assignment_escalations.tenant_id
         AND assignment.facility_id = resolution.case_assignment_escalations.facility_id
         AND assignment.purpose_code = resolution.case_assignment_escalations.purpose_code
         AND assignment.id = resolution.case_assignment_escalations.assignment_id
         AND assignment.case_id = resolution.case_assignment_escalations.case_id
         AND assignment.case_domain = resolution.case_assignment_escalations.case_domain
         AND assignment.status = 'expired'
         AND assignment.escalation_role_code = resolution.case_assignment_escalations.target_role_code
         AND (
           (assignment.case_domain <> 'privacy_security'
             AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process')
           OR
           (assignment.case_domain = 'privacy_security'
             AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process')
         )
    )
  );

CREATE POLICY resolution_case_assignment_escalation_update ON resolution.case_assignment_escalations
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'open'
    AND target_role_code = current_setting('medflow.role_code', true)
    AND (
      (case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.escalation.acknowledge')
      OR
      (case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.escalation.acknowledge')
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'acknowledged'
    AND target_role_code = current_setting('medflow.role_code', true)
    AND acknowledged_by_actor_hash = current_setting('medflow.actor_hash', true)
    AND acknowledged_by_role_code = current_setting('medflow.role_code', true)
    AND acknowledged_at IS NOT NULL
  );

CREATE POLICY resolution_case_assignment_escalation_transition_select ON resolution.case_assignment_escalation_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignment_escalations escalation
       WHERE escalation.tenant_id = resolution.case_assignment_escalation_transitions.tenant_id
         AND escalation.facility_id = resolution.case_assignment_escalation_transitions.facility_id
         AND escalation.purpose_code = resolution.case_assignment_escalation_transitions.purpose_code
         AND escalation.id = resolution.case_assignment_escalation_transitions.escalation_id
         AND escalation.target_role_code = current_setting('medflow.role_code', true)
    )
    AND current_setting('medflow.permission_code', true) IN (
      'resolution.case.assignment.escalation.read',
      'resolution.case.assignment.escalation.acknowledge',
      'resolution.case.security.assignment.escalation.read',
      'resolution.case.security.assignment.escalation.acknowledge'
    )
  );

CREATE POLICY resolution_case_assignment_escalation_transition_insert ON resolution.case_assignment_escalation_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND actor_hash = current_setting('medflow.actor_hash', true)
    AND actor_role_code = current_setting('medflow.role_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignment_escalations escalation
       WHERE escalation.tenant_id = resolution.case_assignment_escalation_transitions.tenant_id
         AND escalation.facility_id = resolution.case_assignment_escalation_transitions.facility_id
         AND escalation.purpose_code = resolution.case_assignment_escalation_transitions.purpose_code
         AND escalation.id = resolution.case_assignment_escalation_transitions.escalation_id
         AND escalation.status = resolution.case_assignment_escalation_transitions.to_status
         AND escalation.record_version = resolution.case_assignment_escalation_transitions.escalation_version
         AND (
           (escalation.case_domain <> 'privacy_security'
             AND current_setting('medflow.permission_code', true) IN (
               'resolution.case.assignment.expiry.process',
               'resolution.case.assignment.escalation.acknowledge'
             ))
           OR
           (escalation.case_domain = 'privacy_security'
             AND current_setting('medflow.permission_code', true) IN (
               'resolution.case.security.assignment.expiry.process',
               'resolution.case.security.assignment.escalation.acknowledge'
             ))
         )
    )
  );

CREATE OR REPLACE FUNCTION resolution.guard_assignment_escalation_update()
RETURNS trigger
LANGUAGE plpgsql
AS $func$
DECLARE
  permission_code text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id
     OR NEW.case_id IS DISTINCT FROM OLD.case_id
     OR NEW.case_domain IS DISTINCT FROM OLD.case_domain
     OR NEW.target_role_code IS DISTINCT FROM OLD.target_role_code
     OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at
     OR OLD.status <> 'open'
     OR NEW.status <> 'acknowledged'
     OR NEW.acknowledged_by_actor_hash IS DISTINCT FROM current_setting('medflow.actor_hash', true)
     OR NEW.acknowledged_by_role_code IS DISTINCT FROM current_setting('medflow.role_code', true)
     OR NEW.acknowledged_at IS NULL
     OR NEW.acknowledgement_reason_code IS NULL
     OR permission_code NOT IN (
       'resolution.case.assignment.escalation.acknowledge',
       'resolution.case.security.assignment.escalation.acknowledge'
     )
     OR (OLD.case_domain = 'privacy_security'
       AND permission_code <> 'resolution.case.security.assignment.escalation.acknowledge')
     OR (OLD.case_domain <> 'privacy_security'
       AND permission_code <> 'resolution.case.assignment.escalation.acknowledge') THEN
    RAISE EXCEPTION 'only the authorized escalation target role may acknowledge an open escalation'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$func$;

CREATE TRIGGER resolution_case_assignment_escalation_update_guard
  BEFORE UPDATE ON resolution.case_assignment_escalations
  FOR EACH ROW EXECUTE FUNCTION resolution.guard_assignment_escalation_update();

-- Extend the restricted target-eligibility broker. The caller must be the
-- assigner and target role permission is checked only within the request scope.
SET LOCAL ROLE medflow_resolution_target_checker;
CREATE OR REPLACE FUNCTION identity_private.resolution_assignment_target_is_eligible(
  p_tenant_id uuid,
  p_facility_id uuid,
  p_purpose_code text,
  p_target_role_code text,
  p_permission_code text,
  p_target_issuer text DEFAULT NULL,
  p_target_subject text DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $func$
  SELECT
    p_permission_code IN (
      'resolution.case.assignment.respond',
      'resolution.case.security.assignment.respond',
      'resolution.case.assignment.escalation.read',
      'resolution.case.security.assignment.escalation.read'
    )
    AND p_tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND p_facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND p_purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (p_permission_code IN (
        'resolution.case.assignment.respond', 'resolution.case.assignment.escalation.read'
      ) AND current_setting('medflow.permission_code', true) = 'resolution.case.assign')
      OR
      (p_permission_code IN (
        'resolution.case.security.assignment.respond',
        'resolution.case.security.assignment.escalation.read'
      ) AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assign')
    )
    AND p_purpose_code IN ('operations', 'quality')
    AND ((p_target_issuer IS NULL AND p_target_subject IS NULL)
      OR (p_target_issuer IS NOT NULL AND p_target_subject IS NOT NULL))
    AND EXISTS (
      SELECT 1
        FROM organization.tenants tenant_record
        JOIN organization.facilities facility_record
          ON facility_record.tenant_id = tenant_record.id
         AND facility_record.id = p_facility_id
         AND facility_record.status = 'active'
        JOIN identity.tenant_memberships tenant_membership
          ON tenant_membership.tenant_id = tenant_record.id
         AND tenant_membership.status = 'active'
        JOIN identity.facility_memberships facility_membership
          ON facility_membership.tenant_id = tenant_membership.tenant_id
         AND facility_membership.facility_id = facility_record.id
         AND facility_membership.issuer = tenant_membership.issuer
         AND facility_membership.subject = tenant_membership.subject
         AND facility_membership.status = 'active'
        JOIN identity.principals principal
          ON principal.issuer = facility_membership.issuer
         AND principal.subject = facility_membership.subject
         AND principal.status = 'active'
        JOIN identity.role_bindings role_binding
          ON role_binding.tenant_id = facility_membership.tenant_id
         AND role_binding.facility_id = facility_membership.facility_id
         AND role_binding.issuer = facility_membership.issuer
         AND role_binding.subject = facility_membership.subject
         AND role_binding.role_code = p_target_role_code
         AND role_binding.status = 'active'
         AND role_binding.valid_from <= now()
         AND (role_binding.valid_until IS NULL OR role_binding.valid_until > now())
        JOIN identity.role_permission_grants permission_grant
          ON permission_grant.tenant_id = role_binding.tenant_id
         AND permission_grant.role_code = role_binding.role_code
         AND permission_grant.permission_code = p_permission_code
         AND permission_grant.purpose_code = p_purpose_code
         AND permission_grant.status = 'active'
       WHERE tenant_record.id = p_tenant_id
         AND tenant_record.status = 'active'
         AND tenant_membership.issuer = facility_membership.issuer
         AND tenant_membership.subject = facility_membership.subject
         AND (p_target_issuer IS NULL OR (
           principal.issuer = p_target_issuer
           AND principal.subject = p_target_subject
         ))
    );
$func$;
REVOKE ALL ON FUNCTION identity_private.resolution_assignment_target_is_eligible(
  uuid, uuid, text, text, text, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity_private.resolution_assignment_target_is_eligible(
  uuid, uuid, text, text, text, text, text
) TO medflow_app;
RESET ROLE;

CREATE POLICY resolution_case_outbox_append ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (
        aggregate_type = 'resolution_case'
        AND (
          (
            aggregate_version = 1 AND event_type = 'com.medflow.resolution.case-reported.v1'
            AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
            AND EXISTS (
              SELECT 1 FROM resolution.case_reporter_identities reporter
               WHERE reporter.tenant_id = outbox_events.tenant_id
                 AND reporter.facility_id = outbox_events.facility_id
                 AND reporter.purpose_code = current_setting('medflow.purpose_code', true)
                 AND reporter.case_id = outbox_events.aggregate_id
                 AND reporter.reporter_issuer = current_setting('medflow.actor_issuer', true)
                 AND reporter.reporter_subject = current_setting('medflow.actor_subject', true)
            )
          )
          OR
          (
            aggregate_version > 1
            AND event_type IN (
              'com.medflow.resolution.case-acknowledged.v1',
              'com.medflow.resolution.case-triaged.v1',
              'com.medflow.resolution.case-assigned.v1'
            )
            AND EXISTS (
              SELECT 1 FROM resolution.cases case_record
               WHERE case_record.tenant_id = outbox_events.tenant_id
                 AND case_record.facility_id = outbox_events.facility_id
                 AND case_record.purpose_code = current_setting('medflow.purpose_code', true)
                 AND case_record.id = outbox_events.aggregate_id
                 AND case_record.record_version = outbox_events.aggregate_version
                 AND (
                   (case_record.domain <> 'privacy_security'
                     AND current_setting('medflow.permission_code', true) IN (
                       'resolution.case.acknowledge', 'resolution.case.triage',
                       'resolution.case.assignment.respond'
                     ))
                   OR
                   (case_record.domain = 'privacy_security'
                     AND current_setting('medflow.permission_code', true) IN (
                       'resolution.case.security.acknowledge', 'resolution.case.security.triage',
                       'resolution.case.security.assignment.respond'
                     ))
                 )
            )
          )
        )
      )
      OR
      (
        aggregate_type = 'resolution_case_assignment'
        AND event_type IN (
          'com.medflow.resolution.case-assignment-offered.v1',
          'com.medflow.resolution.case-assignment-accepted.v1',
          'com.medflow.resolution.case-assignment-declined.v1',
          'com.medflow.resolution.case-assignment-cancelled.v1',
          'com.medflow.resolution.case-assignment-expired.v1'
        )
        AND EXISTS (
          SELECT 1 FROM resolution.case_assignments assignment
           WHERE assignment.tenant_id = outbox_events.tenant_id
             AND assignment.facility_id = outbox_events.facility_id
             AND assignment.purpose_code = current_setting('medflow.purpose_code', true)
             AND assignment.id = outbox_events.aggregate_id
             AND assignment.record_version = outbox_events.aggregate_version
             AND (
               (assignment.case_domain <> 'privacy_security'
                 AND current_setting('medflow.permission_code', true) IN (
                   'resolution.case.assign', 'resolution.case.assignment.respond',
                   'resolution.case.assignment.cancel', 'resolution.case.assignment.expiry.process'
                 ))
               OR
               (assignment.case_domain = 'privacy_security'
                 AND current_setting('medflow.permission_code', true) IN (
                   'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
                   'resolution.case.security.assignment.cancel',
                   'resolution.case.security.assignment.expiry.process'
                 ))
             )
        )
      )
      OR
      (
        aggregate_type = 'resolution_case_assignment_escalation'
        AND event_type IN (
          'com.medflow.resolution.case-assignment-escalated.v1',
          'com.medflow.resolution.case-assignment-escalation-acknowledged.v1'
        )
        AND EXISTS (
          SELECT 1 FROM resolution.case_assignment_escalations escalation
           WHERE escalation.tenant_id = outbox_events.tenant_id
             AND escalation.facility_id = outbox_events.facility_id
             AND escalation.purpose_code = current_setting('medflow.purpose_code', true)
             AND escalation.id = outbox_events.aggregate_id
             AND escalation.record_version = outbox_events.aggregate_version
             AND (
               (escalation.case_domain <> 'privacy_security'
                 AND (
                   (escalation.status = 'open' AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process')
                   OR
                   (escalation.status = 'acknowledged' AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.escalation.acknowledge')
                 ))
               OR
               (escalation.case_domain = 'privacy_security'
                 AND (
                   (escalation.status = 'open' AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process')
                   OR
                   (escalation.status = 'acknowledged' AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.escalation.acknowledge')
                 ))
             )
        )
      )
    )
  );
)
    ),
  ADD CONSTRAINT resolution_case_assignment_sla_policy_fk
    FOREIGN KEY (tenant_id, facility_id, purpose_code, sla_policy_id)
    REFERENCES resolution.assignment_sla_policies(tenant_id, facility_id, purpose_code, id);

CREATE INDEX resolution_case_assignment_expiry_due_idx
  ON resolution.case_assignments(tenant_id, facility_id, purpose_code, expires_at, id)
  WHERE status = 'pending' AND expires_at IS NOT NULL;

CREATE TABLE resolution.case_assignment_escalations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL,
  case_id uuid NOT NULL,
  case_domain text NOT NULL CHECK (case_domain IN (
    'patient_safety', 'operational', 'technical', 'data_quality', 'privacy_security'
  )),
  target_role_code text NOT NULL CHECK (target_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  reason_code text NOT NULL CHECK (reason_code = 'assignment_expired'),
  acknowledged_by_actor_hash text CHECK (
    acknowledged_by_actor_hash IS NULL OR acknowledged_by_actor_hash ~ '^[a-f0-9]{64}$'
  ),
  acknowledged_by_role_code text CHECK (
    acknowledged_by_role_code IS NULL OR acknowledged_by_role_code ~ '^[a-z][a-z0-9_]{1,63}$'
  ),
  acknowledgement_reason_code text CHECK (
    acknowledgement_reason_code IS NULL OR acknowledgement_reason_code ~ '^[a-z][a-z0-9_.-]{1,63}$'
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, assignment_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, assignment_id)
    REFERENCES resolution.case_assignments(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, case_id)
    REFERENCES resolution.cases(tenant_id, facility_id, purpose_code, id),
  CHECK (
    (case_domain IN ('operational', 'technical') AND purpose_code = 'operations')
    OR (case_domain IN ('patient_safety', 'data_quality', 'privacy_security') AND purpose_code = 'quality')
  ),
  CHECK (
    (status = 'open' AND acknowledged_by_actor_hash IS NULL
      AND acknowledged_by_role_code IS NULL AND acknowledgement_reason_code IS NULL
      AND acknowledged_at IS NULL)
    OR
    (status = 'acknowledged' AND acknowledged_by_actor_hash IS NOT NULL
      AND acknowledged_by_role_code IS NOT NULL AND acknowledgement_reason_code IS NOT NULL
      AND acknowledged_at IS NOT NULL)
  )
);

CREATE INDEX resolution_case_assignment_escalation_queue_idx
  ON resolution.case_assignment_escalations(
    tenant_id, facility_id, purpose_code, target_role_code, status, created_at
  );

CREATE TABLE resolution.case_assignment_escalation_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  escalation_id uuid NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('open', 'acknowledged')),
  to_status text NOT NULL CHECK (to_status IN ('open', 'acknowledged')),
  reason_code text NOT NULL CHECK (reason_code IN ('assignment_expired', 'escalation_acknowledged')),
  actor_hash text NOT NULL CHECK (actor_hash ~ '^[a-f0-9]{64}$'),
  actor_role_code text NOT NULL CHECK (actor_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  escalation_version integer NOT NULL CHECK (escalation_version >= 1),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, escalation_id)
    REFERENCES resolution.case_assignment_escalations(tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, escalation_id, escalation_version),
  CHECK (
    (escalation_version = 1 AND from_status IS NULL AND to_status = 'open' AND reason_code = 'assignment_expired')
    OR
    (escalation_version > 1 AND from_status = 'open' AND to_status = 'acknowledged'
      AND reason_code = 'escalation_acknowledged')
  )
);

REVOKE SELECT, INSERT, UPDATE ON resolution.case_assignment_escalations,
  resolution.case_assignment_escalation_transitions FROM PUBLIC;
GRANT SELECT, INSERT ON resolution.case_assignment_escalations TO medflow_app;
GRANT UPDATE (
  status, record_version, updated_at, acknowledged_by_actor_hash,
  acknowledged_by_role_code, acknowledgement_reason_code, acknowledged_at
) ON resolution.case_assignment_escalations TO medflow_app;
GRANT SELECT, INSERT ON resolution.case_assignment_escalation_transitions TO medflow_app;

ALTER TABLE resolution.case_assignment_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_escalations FORCE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_escalation_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_escalation_transitions FORCE ROW LEVEL SECURITY;

DROP POLICY resolution_case_assignment_select ON resolution.case_assignments;
CREATE POLICY resolution_case_assignment_select ON resolution.case_assignments
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (case_domain <> 'privacy_security' AND (
        current_setting('medflow.permission_code', true) IN (
          'resolution.case.assign', 'resolution.case.assignment.expiry.process'
        )
        OR (
          current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true)
        )
        OR (
          current_setting('medflow.permission_code', true) IN (
            'resolution.case.assignment.read', 'resolution.case.assignment.respond'
          )
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true))
        )
      ))
      OR
      (case_domain = 'privacy_security' AND (
        current_setting('medflow.permission_code', true) IN (
          'resolution.case.security.assign', 'resolution.case.security.assignment.expiry.process'
        )
        OR (
          current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true)
        )
        OR (
          current_setting('medflow.permission_code', true) IN (
            'resolution.case.security.assignment.read',
            'resolution.case.security.assignment.respond'
          )
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true))
        )
      ))
    )
  );

DROP POLICY resolution_case_assignment_update ON resolution.case_assignments;
CREATE POLICY resolution_case_assignment_update ON resolution.case_assignments
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'pending'
    AND (
      (case_domain <> 'privacy_security' AND (
        (current_setting('medflow.permission_code', true) = 'resolution.case.assignment.respond'
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true)))
        OR (current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true))
        OR current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process'
      ))
      OR
      (case_domain = 'privacy_security' AND (
        (current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.respond'
          AND target_role_code = current_setting('medflow.role_code', true)
          AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true)))
        OR (current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel'
          AND requester_actor_hash = current_setting('medflow.actor_hash', true))
        OR current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process'
      ))
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND responded_by_actor_hash = current_setting('medflow.actor_hash', true)
    AND responded_by_role_code = current_setting('medflow.role_code', true)
    AND responded_at IS NOT NULL AND response_reason_code IS NOT NULL
    AND (
      (status IN ('accepted', 'declined') AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.respond')
      OR (status = 'cancelled' AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel')
      OR (status = 'expired' AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process')
      OR (status IN ('accepted', 'declined') AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.respond')
      OR (status = 'cancelled' AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel')
      OR (status = 'expired' AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process')
    )
  );

CREATE OR REPLACE FUNCTION resolution.guard_assignment_response_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $func$
DECLARE
  permission_code text := current_setting('medflow.permission_code', true);
  actor_hash text := current_setting('medflow.actor_hash', true);
  actor_role text := current_setting('medflow.role_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.case_id IS DISTINCT FROM OLD.case_id
     OR NEW.case_domain IS DISTINCT FROM OLD.case_domain
     OR NEW.previous_assignment_id IS DISTINCT FROM OLD.previous_assignment_id
     OR NEW.case_record_version_at_offer IS DISTINCT FROM OLD.case_record_version_at_offer
     OR NEW.target_role_code IS DISTINCT FROM OLD.target_role_code
     OR NEW.target_actor_hash IS DISTINCT FROM OLD.target_actor_hash
     OR NEW.requester_actor_hash IS DISTINCT FROM OLD.requester_actor_hash
     OR NEW.requester_role_code IS DISTINCT FROM OLD.requester_role_code
     OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR NEW.sla_policy_id IS DISTINCT FROM OLD.sla_policy_id
     OR NEW.sla_policy_version IS DISTINCT FROM OLD.sla_policy_version
     OR NEW.escalation_role_code IS DISTINCT FROM OLD.escalation_role_code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'assignment identity and SLA snapshot are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission_code IN (
    'resolution.case.assignment.respond',
    'resolution.case.security.assignment.respond'
  ) THEN
    IF OLD.status <> 'pending' OR NEW.status NOT IN ('accepted', 'declined') THEN
      RAISE EXCEPTION 'only pending assignment offers may be accepted or declined'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission_code IN (
    'resolution.case.assignment.cancel',
    'resolution.case.security.assignment.cancel'
  ) THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'cancelled' THEN
      RAISE EXCEPTION 'only pending assignment offers may be cancelled'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission_code IN (
    'resolution.case.assignment.expiry.process',
    'resolution.case.security.assignment.expiry.process'
  ) THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'expired'
       OR OLD.expires_at IS NULL OR OLD.expires_at > now()
       OR NEW.responded_by_actor_hash IS DISTINCT FROM actor_hash
       OR NEW.responded_by_role_code IS DISTINCT FROM actor_role
       OR NEW.response_reason_code <> 'assignment_expired' THEN
      RAISE EXCEPTION 'assignment expiry requires a due pending offer and authenticated expiry worker'
        USING ERRCODE = '42501';
    END IF;
    IF (OLD.case_domain = 'privacy_security'
        AND permission_code <> 'resolution.case.security.assignment.expiry.process')
       OR (OLD.case_domain <> 'privacy_security'
        AND permission_code <> 'resolution.case.assignment.expiry.process') THEN
      RAISE EXCEPTION 'assignment expiry worker permission does not match case domain'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'permission cannot mutate resolution assignment rows'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$func$;

DROP POLICY resolution_case_assignment_transition_select ON resolution.case_assignment_transitions;
CREATE POLICY resolution_case_assignment_transition_select ON resolution.case_assignment_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments assignment
       WHERE assignment.tenant_id = resolution.case_assignment_transitions.tenant_id
         AND assignment.facility_id = resolution.case_assignment_transitions.facility_id
         AND assignment.purpose_code = resolution.case_assignment_transitions.purpose_code
         AND assignment.id = resolution.case_assignment_transitions.assignment_id
    )
    AND current_setting('medflow.permission_code', true) IN (
      'resolution.case.assign', 'resolution.case.assignment.read',
      'resolution.case.assignment.respond', 'resolution.case.assignment.cancel',
      'resolution.case.assignment.expiry.process',
      'resolution.case.security.assign', 'resolution.case.security.assignment.read',
      'resolution.case.security.assignment.respond', 'resolution.case.security.assignment.cancel',
      'resolution.case.security.assignment.expiry.process'
    )
  );

DROP POLICY resolution_case_assignment_transition_insert ON resolution.case_assignment_transitions;
CREATE POLICY resolution_case_assignment_transition_insert ON resolution.case_assignment_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND actor_hash = current_setting('medflow.actor_hash', true)
    AND actor_role_code = current_setting('medflow.role_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments assignment
       WHERE assignment.tenant_id = resolution.case_assignment_transitions.tenant_id
         AND assignment.facility_id = resolution.case_assignment_transitions.facility_id
         AND assignment.purpose_code = resolution.case_assignment_transitions.purpose_code
         AND assignment.id = resolution.case_assignment_transitions.assignment_id
         AND assignment.status = resolution.case_assignment_transitions.to_status
         AND assignment.record_version = resolution.case_assignment_transitions.assignment_version
         AND (
           (assignment.case_domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
             'resolution.case.assign', 'resolution.case.assignment.respond',
             'resolution.case.assignment.cancel', 'resolution.case.assignment.expiry.process'
           ))
           OR
           (assignment.case_domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
             'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
             'resolution.case.security.assignment.cancel', 'resolution.case.security.assignment.expiry.process'
           ))
         )
    )
  );

CREATE POLICY resolution_case_assignment_escalation_select ON resolution.case_assignment_escalations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND target_role_code = current_setting('medflow.role_code', true)
    AND (
      (case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) IN (
          'resolution.case.assignment.escalation.read',
          'resolution.case.assignment.escalation.acknowledge'
        ))
      OR
      (case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) IN (
          'resolution.case.security.assignment.escalation.read',
          'resolution.case.security.assignment.escalation.acknowledge'
        ))
    )
  );

CREATE POLICY resolution_case_assignment_escalation_insert ON resolution.case_assignment_escalations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'open' AND record_version = 1
    AND reason_code = 'assignment_expired'
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments assignment
       WHERE assignment.tenant_id = resolution.case_assignment_escalations.tenant_id
         AND assignment.facility_id = resolution.case_assignment_escalations.facility_id
         AND assignment.purpose_code = resolution.case_assignment_escalations.purpose_code
         AND assignment.id = resolution.case_assignment_escalations.assignment_id
         AND assignment.case_id = resolution.case_assignment_escalations.case_id
         AND assignment.case_domain = resolution.case_assignment_escalations.case_domain
         AND assignment.status = 'expired'
         AND assignment.escalation_role_code = resolution.case_assignment_escalations.target_role_code
         AND (
           (assignment.case_domain <> 'privacy_security'
             AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process')
           OR
           (assignment.case_domain = 'privacy_security'
             AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process')
         )
    )
  );

CREATE POLICY resolution_case_assignment_escalation_update ON resolution.case_assignment_escalations
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'open'
    AND target_role_code = current_setting('medflow.role_code', true)
    AND (
      (case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.escalation.acknowledge')
      OR
      (case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.escalation.acknowledge')
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'acknowledged'
    AND target_role_code = current_setting('medflow.role_code', true)
    AND acknowledged_by_actor_hash = current_setting('medflow.actor_hash', true)
    AND acknowledged_by_role_code = current_setting('medflow.role_code', true)
    AND acknowledged_at IS NOT NULL
  );

CREATE POLICY resolution_case_assignment_escalation_transition_select ON resolution.case_assignment_escalation_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignment_escalations escalation
       WHERE escalation.tenant_id = resolution.case_assignment_escalation_transitions.tenant_id
         AND escalation.facility_id = resolution.case_assignment_escalation_transitions.facility_id
         AND escalation.purpose_code = resolution.case_assignment_escalation_transitions.purpose_code
         AND escalation.id = resolution.case_assignment_escalation_transitions.escalation_id
         AND escalation.target_role_code = current_setting('medflow.role_code', true)
    )
    AND current_setting('medflow.permission_code', true) IN (
      'resolution.case.assignment.escalation.read',
      'resolution.case.assignment.escalation.acknowledge',
      'resolution.case.security.assignment.escalation.read',
      'resolution.case.security.assignment.escalation.acknowledge'
    )
  );

CREATE POLICY resolution_case_assignment_escalation_transition_insert ON resolution.case_assignment_escalation_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND actor_hash = current_setting('medflow.actor_hash', true)
    AND actor_role_code = current_setting('medflow.role_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignment_escalations escalation
       WHERE escalation.tenant_id = resolution.case_assignment_escalation_transitions.tenant_id
         AND escalation.facility_id = resolution.case_assignment_escalation_transitions.facility_id
         AND escalation.purpose_code = resolution.case_assignment_escalation_transitions.purpose_code
         AND escalation.id = resolution.case_assignment_escalation_transitions.escalation_id
         AND escalation.status = resolution.case_assignment_escalation_transitions.to_status
         AND escalation.record_version = resolution.case_assignment_escalation_transitions.escalation_version
         AND (
           (escalation.case_domain <> 'privacy_security'
             AND current_setting('medflow.permission_code', true) IN (
               'resolution.case.assignment.expiry.process',
               'resolution.case.assignment.escalation.acknowledge'
             ))
           OR
           (escalation.case_domain = 'privacy_security'
             AND current_setting('medflow.permission_code', true) IN (
               'resolution.case.security.assignment.expiry.process',
               'resolution.case.security.assignment.escalation.acknowledge'
             ))
         )
    )
  );

CREATE OR REPLACE FUNCTION resolution.guard_assignment_escalation_update()
RETURNS trigger
LANGUAGE plpgsql
AS $func$
DECLARE
  permission_code text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id
     OR NEW.case_id IS DISTINCT FROM OLD.case_id
     OR NEW.case_domain IS DISTINCT FROM OLD.case_domain
     OR NEW.target_role_code IS DISTINCT FROM OLD.target_role_code
     OR NEW.reason_code IS DISTINCT FROM OLD.reason_code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at
     OR OLD.status <> 'open'
     OR NEW.status <> 'acknowledged'
     OR NEW.acknowledged_by_actor_hash IS DISTINCT FROM current_setting('medflow.actor_hash', true)
     OR NEW.acknowledged_by_role_code IS DISTINCT FROM current_setting('medflow.role_code', true)
     OR NEW.acknowledged_at IS NULL
     OR NEW.acknowledgement_reason_code IS NULL
     OR permission_code NOT IN (
       'resolution.case.assignment.escalation.acknowledge',
       'resolution.case.security.assignment.escalation.acknowledge'
     )
     OR (OLD.case_domain = 'privacy_security'
       AND permission_code <> 'resolution.case.security.assignment.escalation.acknowledge')
     OR (OLD.case_domain <> 'privacy_security'
       AND permission_code <> 'resolution.case.assignment.escalation.acknowledge') THEN
    RAISE EXCEPTION 'only the authorized escalation target role may acknowledge an open escalation'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$func$;

CREATE TRIGGER resolution_case_assignment_escalation_update_guard
  BEFORE UPDATE ON resolution.case_assignment_escalations
  FOR EACH ROW EXECUTE FUNCTION resolution.guard_assignment_escalation_update();

-- Extend the restricted target-eligibility broker. The caller must be the
-- assigner and target role permission is checked only within the request scope.
SET LOCAL ROLE medflow_resolution_target_checker;
CREATE OR REPLACE FUNCTION identity_private.resolution_assignment_target_is_eligible(
  p_tenant_id uuid,
  p_facility_id uuid,
  p_purpose_code text,
  p_target_role_code text,
  p_permission_code text,
  p_target_issuer text DEFAULT NULL,
  p_target_subject text DEFAULT NULL
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $func$
  SELECT
    p_permission_code IN (
      'resolution.case.assignment.respond',
      'resolution.case.security.assignment.respond',
      'resolution.case.assignment.escalation.read',
      'resolution.case.security.assignment.escalation.read'
    )
    AND p_tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND p_facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND p_purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (p_permission_code IN (
        'resolution.case.assignment.respond', 'resolution.case.assignment.escalation.read'
      ) AND current_setting('medflow.permission_code', true) = 'resolution.case.assign')
      OR
      (p_permission_code IN (
        'resolution.case.security.assignment.respond',
        'resolution.case.security.assignment.escalation.read'
      ) AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assign')
    )
    AND p_purpose_code IN ('operations', 'quality')
    AND ((p_target_issuer IS NULL AND p_target_subject IS NULL)
      OR (p_target_issuer IS NOT NULL AND p_target_subject IS NOT NULL))
    AND EXISTS (
      SELECT 1
        FROM organization.tenants tenant_record
        JOIN organization.facilities facility_record
          ON facility_record.tenant_id = tenant_record.id
         AND facility_record.id = p_facility_id
         AND facility_record.status = 'active'
        JOIN identity.tenant_memberships tenant_membership
          ON tenant_membership.tenant_id = tenant_record.id
         AND tenant_membership.status = 'active'
        JOIN identity.facility_memberships facility_membership
          ON facility_membership.tenant_id = tenant_membership.tenant_id
         AND facility_membership.facility_id = facility_record.id
         AND facility_membership.issuer = tenant_membership.issuer
         AND facility_membership.subject = tenant_membership.subject
         AND facility_membership.status = 'active'
        JOIN identity.principals principal
          ON principal.issuer = facility_membership.issuer
         AND principal.subject = facility_membership.subject
         AND principal.status = 'active'
        JOIN identity.role_bindings role_binding
          ON role_binding.tenant_id = facility_membership.tenant_id
         AND role_binding.facility_id = facility_membership.facility_id
         AND role_binding.issuer = facility_membership.issuer
         AND role_binding.subject = facility_membership.subject
         AND role_binding.role_code = p_target_role_code
         AND role_binding.status = 'active'
         AND role_binding.valid_from <= now()
         AND (role_binding.valid_until IS NULL OR role_binding.valid_until > now())
        JOIN identity.role_permission_grants permission_grant
          ON permission_grant.tenant_id = role_binding.tenant_id
         AND permission_grant.role_code = role_binding.role_code
         AND permission_grant.permission_code = p_permission_code
         AND permission_grant.purpose_code = p_purpose_code
         AND permission_grant.status = 'active'
       WHERE tenant_record.id = p_tenant_id
         AND tenant_record.status = 'active'
         AND tenant_membership.issuer = facility_membership.issuer
         AND tenant_membership.subject = facility_membership.subject
         AND (p_target_issuer IS NULL OR (
           principal.issuer = p_target_issuer
           AND principal.subject = p_target_subject
         ))
    );
$func$;
REVOKE ALL ON FUNCTION identity_private.resolution_assignment_target_is_eligible(
  uuid, uuid, text, text, text, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity_private.resolution_assignment_target_is_eligible(
  uuid, uuid, text, text, text, text, text
) TO medflow_app;
RESET ROLE;

CREATE POLICY resolution_case_outbox_append ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (
        aggregate_type = 'resolution_case'
        AND (
          (
            aggregate_version = 1 AND event_type = 'com.medflow.resolution.case-reported.v1'
            AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
            AND EXISTS (
              SELECT 1 FROM resolution.case_reporter_identities reporter
               WHERE reporter.tenant_id = outbox_events.tenant_id
                 AND reporter.facility_id = outbox_events.facility_id
                 AND reporter.purpose_code = current_setting('medflow.purpose_code', true)
                 AND reporter.case_id = outbox_events.aggregate_id
                 AND reporter.reporter_issuer = current_setting('medflow.actor_issuer', true)
                 AND reporter.reporter_subject = current_setting('medflow.actor_subject', true)
            )
          )
          OR
          (
            aggregate_version > 1
            AND event_type IN (
              'com.medflow.resolution.case-acknowledged.v1',
              'com.medflow.resolution.case-triaged.v1',
              'com.medflow.resolution.case-assigned.v1'
            )
            AND EXISTS (
              SELECT 1 FROM resolution.cases case_record
               WHERE case_record.tenant_id = outbox_events.tenant_id
                 AND case_record.facility_id = outbox_events.facility_id
                 AND case_record.purpose_code = current_setting('medflow.purpose_code', true)
                 AND case_record.id = outbox_events.aggregate_id
                 AND case_record.record_version = outbox_events.aggregate_version
                 AND (
                   (case_record.domain <> 'privacy_security'
                     AND current_setting('medflow.permission_code', true) IN (
                       'resolution.case.acknowledge', 'resolution.case.triage',
                       'resolution.case.assignment.respond'
                     ))
                   OR
                   (case_record.domain = 'privacy_security'
                     AND current_setting('medflow.permission_code', true) IN (
                       'resolution.case.security.acknowledge', 'resolution.case.security.triage',
                       'resolution.case.security.assignment.respond'
                     ))
                 )
            )
          )
        )
      )
      OR
      (
        aggregate_type = 'resolution_case_assignment'
        AND event_type IN (
          'com.medflow.resolution.case-assignment-offered.v1',
          'com.medflow.resolution.case-assignment-accepted.v1',
          'com.medflow.resolution.case-assignment-declined.v1',
          'com.medflow.resolution.case-assignment-cancelled.v1',
          'com.medflow.resolution.case-assignment-expired.v1'
        )
        AND EXISTS (
          SELECT 1 FROM resolution.case_assignments assignment
           WHERE assignment.tenant_id = outbox_events.tenant_id
             AND assignment.facility_id = outbox_events.facility_id
             AND assignment.purpose_code = current_setting('medflow.purpose_code', true)
             AND assignment.id = outbox_events.aggregate_id
             AND assignment.record_version = outbox_events.aggregate_version
             AND (
               (assignment.case_domain <> 'privacy_security'
                 AND current_setting('medflow.permission_code', true) IN (
                   'resolution.case.assign', 'resolution.case.assignment.respond',
                   'resolution.case.assignment.cancel', 'resolution.case.assignment.expiry.process'
                 ))
               OR
               (assignment.case_domain = 'privacy_security'
                 AND current_setting('medflow.permission_code', true) IN (
                   'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
                   'resolution.case.security.assignment.cancel',
                   'resolution.case.security.assignment.expiry.process'
                 ))
             )
        )
      )
      OR
      (
        aggregate_type = 'resolution_case_assignment_escalation'
        AND event_type IN (
          'com.medflow.resolution.case-assignment-escalated.v1',
          'com.medflow.resolution.case-assignment-escalation-acknowledged.v1'
        )
        AND EXISTS (
          SELECT 1 FROM resolution.case_assignment_escalations escalation
           WHERE escalation.tenant_id = outbox_events.tenant_id
             AND escalation.facility_id = outbox_events.facility_id
             AND escalation.purpose_code = current_setting('medflow.purpose_code', true)
             AND escalation.id = outbox_events.aggregate_id
             AND escalation.record_version = outbox_events.aggregate_version
             AND (
               (escalation.case_domain <> 'privacy_security'
                 AND (
                   (escalation.status = 'open' AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.expiry.process')
                   OR
                   (escalation.status = 'acknowledged' AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.escalation.acknowledge')
                 ))
               OR
               (escalation.case_domain = 'privacy_security'
                 AND (
                   (escalation.status = 'open' AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.expiry.process')
                   OR
                   (escalation.status = 'acknowledged' AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.escalation.acknowledge')
                 ))
             )
        )
      )
    )
  );
