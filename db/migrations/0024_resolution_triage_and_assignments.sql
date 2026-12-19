-- R2: institution-scoped triage and recipient-accepted case assignment.
-- This migration adds no clinical authority and deliberately stores no patient identifiers
-- in assignment events. Expiry/escalation processing is a separate worker gate.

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
    'workflow.sla.process',
    'organization.profile.read', 'organization.profile.create',
    'organization.profile.revise', 'organization.profile.approve',
    'organization.profile.activate', 'organization.commissioning.read',
    'resolution.case.create', 'resolution.case.read',
    'resolution.case.reporter_identity.read',
    'resolution.case.security.read',
    'resolution.case.security.reporter_identity.read',
    'resolution.case.acknowledge', 'resolution.case.triage',
    'resolution.case.assign', 'resolution.case.assignment.respond',
    'resolution.case.assignment.cancel', 'resolution.case.assignment.read',
    'resolution.case.security.acknowledge', 'resolution.case.security.triage',
    'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
    'resolution.case.security.assignment.cancel', 'resolution.case.security.assignment.read'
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
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'resolution.case.create', 'resolution.case.acknowledge',
    'resolution.case.triage', 'resolution.case.assign',
    'resolution.case.assignment.respond', 'resolution.case.assignment.cancel'
  ));

-- Audit actions are a controlled vocabulary. Extend it explicitly for
-- human resolution commands without weakening resource/outcome constraints.
ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_action_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_action_check
  CHECK (action IN (
    'read', 'create', 'update', 'deny',
    'acknowledge', 'triage', 'offer_assignment',
    'read_assignment_queue', 'accept_assignment',
    'decline_assignment', 'cancel_assignment'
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
    'resolution_case', 'resolution_case_transition', 'resolution_case_assignment'
  ));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'resolution_case', 'resolution_case_assignment'
  ));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'resolution_case', 'resolution_case_assignment'
  ));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'resolution_case', 'resolution_case_assignment'
  ));

ALTER TABLE resolution.cases
  ADD COLUMN triage_severity text,
  ADD COLUMN triage_category_code text,
  ADD COLUMN triage_reason_code text,
  ADD COLUMN triaged_at timestamptz,
  ADD COLUMN triaged_by_role_code text,
  ADD COLUMN current_assignment_id uuid,
  ADD COLUMN current_owner_role_code text,
  ADD COLUMN assigned_at timestamptz,
  ADD CONSTRAINT resolution_case_triage_severity_check
    CHECK (triage_severity IS NULL OR triage_severity IN ('low', 'moderate', 'high', 'critical', 'unknown')),
  ADD CONSTRAINT resolution_case_triage_category_check
    CHECK (triage_category_code IS NULL OR triage_category_code ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  ADD CONSTRAINT resolution_case_triage_reason_check
    CHECK (triage_reason_code IS NULL OR triage_reason_code ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  ADD CONSTRAINT resolution_case_triage_role_check
    CHECK (triaged_by_role_code IS NULL OR triaged_by_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  ADD CONSTRAINT resolution_case_owner_role_check
    CHECK (current_owner_role_code IS NULL OR current_owner_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  ADD CONSTRAINT resolution_case_triage_complete_check
    CHECK (
      (triage_severity IS NULL AND triage_category_code IS NULL AND triage_reason_code IS NULL
        AND triaged_at IS NULL AND triaged_by_role_code IS NULL)
      OR
      (triage_severity IS NOT NULL AND triage_category_code IS NOT NULL AND triage_reason_code IS NOT NULL
        AND triaged_at IS NOT NULL AND triaged_by_role_code IS NOT NULL)
    ),
  ADD CONSTRAINT resolution_case_assignment_complete_check
    CHECK (
      (current_assignment_id IS NULL AND current_owner_role_code IS NULL AND assigned_at IS NULL)
      OR
      (current_assignment_id IS NOT NULL AND current_owner_role_code IS NOT NULL AND assigned_at IS NOT NULL)
    );

CREATE TABLE resolution.case_assignments (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  case_domain text NOT NULL CHECK (case_domain IN (
    'patient_safety', 'operational', 'technical', 'data_quality', 'privacy_security'
  )),
  previous_assignment_id uuid,
  case_record_version_at_offer integer NOT NULL CHECK (case_record_version_at_offer >= 1),
  target_role_code text NOT NULL CHECK (target_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  target_actor_hash text CHECK (target_actor_hash IS NULL OR target_actor_hash ~ '^[a-f0-9]{64}$'),
  requester_actor_hash text NOT NULL CHECK (requester_actor_hash ~ '^[a-f0-9]{64}$'),
  requester_role_code text NOT NULL CHECK (requester_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  responded_by_actor_hash text CHECK (responded_by_actor_hash IS NULL OR responded_by_actor_hash ~ '^[a-f0-9]{64}$'),
  responded_by_role_code text CHECK (responded_by_role_code IS NULL OR responded_by_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  response_reason_code text CHECK (response_reason_code IS NULL OR response_reason_code ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, case_id)
    REFERENCES resolution.cases(tenant_id, facility_id, purpose_code, id),
  CHECK (
    (case_domain IN ('operational', 'technical') AND purpose_code = 'operations')
    OR (case_domain IN ('patient_safety', 'data_quality', 'privacy_security') AND purpose_code = 'quality')
  ),
  CHECK (
    (status = 'pending' AND responded_by_actor_hash IS NULL AND responded_by_role_code IS NULL
      AND response_reason_code IS NULL AND responded_at IS NULL)
    OR
    (status <> 'pending' AND responded_by_actor_hash IS NOT NULL AND responded_by_role_code IS NOT NULL
      AND response_reason_code IS NOT NULL AND responded_at IS NOT NULL)
  ),
  CHECK (expires_at IS NULL OR expires_at > created_at)
);

ALTER TABLE resolution.cases
  ADD CONSTRAINT resolution_case_current_assignment_fk
  FOREIGN KEY (tenant_id, facility_id, purpose_code, current_assignment_id)
  REFERENCES resolution.case_assignments(tenant_id, facility_id, purpose_code, id);

ALTER TABLE resolution.case_assignments
  ADD CONSTRAINT resolution_case_assignment_previous_fk
  FOREIGN KEY (tenant_id, facility_id, purpose_code, previous_assignment_id)
  REFERENCES resolution.case_assignments(tenant_id, facility_id, purpose_code, id);

CREATE UNIQUE INDEX resolution_case_one_pending_assignment_uq
  ON resolution.case_assignments(tenant_id, facility_id, purpose_code, case_id)
  WHERE status = 'pending';
CREATE INDEX resolution_case_assignment_recipient_queue_idx
  ON resolution.case_assignments(
    tenant_id, facility_id, purpose_code, target_role_code, status, created_at DESC
  );

CREATE TABLE resolution.case_assignment_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  to_status text NOT NULL CHECK (to_status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  actor_hash text NOT NULL CHECK (actor_hash ~ '^[a-f0-9]{64}$'),
  actor_role_code text NOT NULL CHECK (actor_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  assignment_version integer NOT NULL CHECK (assignment_version >= 1),
  case_version integer NOT NULL CHECK (case_version >= 1),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, assignment_id)
    REFERENCES resolution.case_assignments(tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, assignment_id, assignment_version),
  CHECK (
    (assignment_version = 1 AND from_status IS NULL AND to_status = 'pending' AND reason_code = 'assignment_offered')
    OR
    (assignment_version > 1 AND from_status = 'pending' AND to_status <> 'pending')
  )
);

-- Assignment history and ownership metadata become visible only through the
-- case assignment permissions; raw reporter/actor identifiers remain absent.
REVOKE SELECT ON TABLE resolution.cases FROM medflow_app;
GRANT SELECT (
  tenant_id, facility_id, purpose_code, id, domain, event_type, category_code,
  summary, reported_severity, status, observed_at, evidence_refs,
  reporter_visibility, source_channel, record_version, created_at, updated_at,
  triage_severity, triage_category_code, triage_reason_code, triaged_at,
  triaged_by_role_code, current_assignment_id, current_owner_role_code, assigned_at
) ON resolution.cases TO medflow_app;
GRANT UPDATE (
  status, record_version, updated_at, triage_severity, triage_category_code,
  triage_reason_code, triaged_at, triaged_by_role_code,
  current_assignment_id, current_owner_role_code, assigned_at
) ON resolution.cases TO medflow_app;

GRANT SELECT, INSERT ON resolution.case_assignments TO medflow_app;
REVOKE UPDATE ON resolution.case_assignments FROM medflow_app;
GRANT UPDATE (
  status, record_version, updated_at, responded_at,
  responded_by_actor_hash, responded_by_role_code, response_reason_code
) ON resolution.case_assignments TO medflow_app;
GRANT SELECT, INSERT ON resolution.case_assignment_transitions TO medflow_app;

ALTER TABLE resolution.case_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_assignment_transitions FORCE ROW LEVEL SECURITY;

DROP POLICY resolution_case_select ON resolution.cases;
CREATE POLICY resolution_case_select ON resolution.cases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
        'resolution.case.read', 'resolution.case.acknowledge', 'resolution.case.triage',
        'resolution.case.assign', 'resolution.case.assignment.respond'
      ))
      OR
      (domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
        'resolution.case.security.read', 'resolution.case.security.acknowledge',
        'resolution.case.security.triage', 'resolution.case.security.assign',
        'resolution.case.security.assignment.respond'
      ))
      OR
      (
        current_setting('medflow.permission_code', true) = 'resolution.case.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY resolution_case_update ON resolution.cases
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
        'resolution.case.acknowledge', 'resolution.case.triage',
        'resolution.case.assign', 'resolution.case.assignment.respond'
      ))
      OR
      (domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
        'resolution.case.security.acknowledge', 'resolution.case.security.triage',
        'resolution.case.security.assign', 'resolution.case.security.assignment.respond'
      ))
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
        'resolution.case.acknowledge', 'resolution.case.triage', 'resolution.case.assignment.respond'
      ))
      OR
      (domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
        'resolution.case.security.acknowledge', 'resolution.case.security.triage',
        'resolution.case.security.assignment.respond'
      ))
    )
  );

DROP POLICY resolution_case_transition_insert ON resolution.case_transitions;
CREATE POLICY resolution_case_transition_insert ON resolution.case_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM resolution.cases AS case_record
      WHERE case_record.tenant_id = resolution.case_transitions.tenant_id
        AND case_record.facility_id = resolution.case_transitions.facility_id
        AND case_record.purpose_code = resolution.case_transitions.purpose_code
        AND case_record.id = resolution.case_transitions.case_id
        AND case_record.status = resolution.case_transitions.to_status
        AND case_record.record_version = resolution.case_transitions.case_version
        AND (
          (
            current_setting('medflow.permission_code', true) = 'resolution.case.create'
            AND from_status IS NULL
            AND to_status = 'reported'
            AND reason_code = 'report_submitted'
            AND case_version = 1
          )
          OR
          (
            case_record.domain <> 'privacy_security'
            AND (
              (current_setting('medflow.permission_code', true) = 'resolution.case.acknowledge'
                AND from_status = 'reported' AND to_status = 'acknowledged' AND reason_code = 'case_acknowledged')
              OR
              (current_setting('medflow.permission_code', true) = 'resolution.case.triage'
                AND from_status IN ('acknowledged', 'triage_required')
                AND to_status = 'triaged' AND reason_code = 'case_triaged')
              OR
              (current_setting('medflow.permission_code', true) = 'resolution.case.assignment.respond'
                AND from_status IN ('triaged', 'assigned') AND to_status = 'assigned'
                AND reason_code = 'assignment_accepted')
            )
          )
          OR
          (
            case_record.domain = 'privacy_security'
            AND (
              (current_setting('medflow.permission_code', true) = 'resolution.case.security.acknowledge'
                AND from_status = 'reported' AND to_status = 'acknowledged' AND reason_code = 'case_acknowledged')
              OR
              (current_setting('medflow.permission_code', true) = 'resolution.case.security.triage'
                AND from_status IN ('acknowledged', 'triage_required')
                AND to_status = 'triaged' AND reason_code = 'case_triaged')
              OR
              (current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.respond'
                AND from_status IN ('triaged', 'assigned') AND to_status = 'assigned'
                AND reason_code = 'assignment_accepted')
            )
          )
        )
    )
  );

CREATE POLICY resolution_case_assignment_select ON resolution.case_assignments
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (
        case_domain <> 'privacy_security'
        AND (
          current_setting('medflow.permission_code', true) = 'resolution.case.assign'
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
        )
      )
      OR
      (
        case_domain = 'privacy_security'
        AND (
          current_setting('medflow.permission_code', true) = 'resolution.case.security.assign'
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
        )
      )

    )
  );

CREATE POLICY resolution_case_assignment_insert ON resolution.case_assignments
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'pending' AND record_version = 1
    AND requester_actor_hash = current_setting('medflow.actor_hash', true)
    AND requester_role_code = current_setting('medflow.role_code', true)
    AND (
      (case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assign')
      OR
      (case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assign')
    )
    AND EXISTS (
      SELECT 1 FROM resolution.cases AS case_record
      WHERE case_record.tenant_id = resolution.case_assignments.tenant_id
        AND case_record.facility_id = resolution.case_assignments.facility_id
        AND case_record.purpose_code = resolution.case_assignments.purpose_code
        AND case_record.id = resolution.case_assignments.case_id
        AND case_record.domain = resolution.case_assignments.case_domain
        AND case_record.record_version = resolution.case_assignments.case_record_version_at_offer
        AND case_record.status IN ('triaged', 'assigned')
    )
  );

CREATE POLICY resolution_case_assignment_update ON resolution.case_assignments
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND status = 'pending'
    AND (
      (
        case_domain <> 'privacy_security'
        AND (
          (current_setting('medflow.permission_code', true) = 'resolution.case.assignment.respond'
            AND target_role_code = current_setting('medflow.role_code', true)
            AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true)))
          OR
          (current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel'
            AND requester_actor_hash = current_setting('medflow.actor_hash', true))
        )
      )
      OR
      (
        case_domain = 'privacy_security'
        AND (
          (current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.respond'
            AND target_role_code = current_setting('medflow.role_code', true)
            AND (target_actor_hash IS NULL OR target_actor_hash = current_setting('medflow.actor_hash', true)))
          OR
          (current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel'
            AND requester_actor_hash = current_setting('medflow.actor_hash', true))
        )
      )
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
      (
        status IN ('accepted', 'declined')
        AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.respond'
      )
      OR
      (
        status = 'cancelled'
        AND case_domain <> 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assignment.cancel'
      )
      OR
      (
        status IN ('accepted', 'declined')
        AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.respond'
      )
      OR
      (
        status = 'cancelled'
        AND case_domain = 'privacy_security'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assignment.cancel'
      )
    )
  );


-- The normal application RLS intentionally exposes only the current principal's
-- identity rows. A narrow SECURITY DEFINER broker validates a prospective
-- recipient without relaxing those policies or returning identity attributes.
DO $preflight$
DECLARE
  checker_role record;
BEGIN
  SELECT rolsuper, rolbypassrls, rolcanlogin, rolcreatedb, rolcreaterole
    INTO checker_role
    FROM pg_roles
   WHERE rolname = 'medflow_resolution_target_checker';

  IF NOT FOUND OR checker_role.rolsuper OR NOT checker_role.rolbypassrls
     OR checker_role.rolcanlogin OR checker_role.rolcreatedb OR checker_role.rolcreaterole
     OR NOT (
       (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
       OR pg_has_role(current_user, 'medflow_resolution_target_checker', 'MEMBER')
     )
     OR NOT EXISTS (
       SELECT 1 FROM pg_namespace
        WHERE nspname = 'identity_private'
          AND nspowner = (SELECT oid FROM pg_roles WHERE rolname = 'medflow_resolution_target_checker')
     ) THEN
    RAISE EXCEPTION 'Run db/roles/003_resolution_target_checker.sql and grant its role to the migration owner before migration 0024';
  END IF;
END;
$preflight$;

GRANT USAGE ON SCHEMA identity, organization TO medflow_resolution_target_checker;
GRANT USAGE ON SCHEMA identity_private TO medflow_app;

GRANT SELECT (id, status) ON organization.tenants TO medflow_resolution_target_checker;
GRANT SELECT (tenant_id, id, status) ON organization.facilities TO medflow_resolution_target_checker;
GRANT SELECT (issuer, subject, status) ON identity.principals TO medflow_resolution_target_checker;
GRANT SELECT (tenant_id, issuer, subject, status) ON identity.tenant_memberships TO medflow_resolution_target_checker;
GRANT SELECT (tenant_id, facility_id, issuer, subject, status) ON identity.facility_memberships TO medflow_resolution_target_checker;
GRANT SELECT (tenant_id, facility_id, issuer, subject, role_code, status, valid_from, valid_until)
  ON identity.role_bindings TO medflow_resolution_target_checker;
GRANT SELECT (tenant_id, role_code, permission_code, purpose_code, status)
  ON identity.role_permission_grants TO medflow_resolution_target_checker;

SET LOCAL ROLE medflow_resolution_target_checker;

CREATE FUNCTION identity_private.resolution_assignment_target_is_eligible(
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
      'resolution.case.security.assignment.respond'
    )
    AND p_tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND p_facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND p_purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (p_permission_code = 'resolution.case.assignment.respond'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.assign')
      OR
      (p_permission_code = 'resolution.case.security.assignment.respond'
        AND current_setting('medflow.permission_code', true) = 'resolution.case.security.assign')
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

-- Column-sensitive command guards complement row-level security. The same
-- runtime database role serves several commands, so RLS alone cannot distinguish
-- which mutable fields each authorized command may change.
CREATE OR REPLACE FUNCTION resolution.guard_case_command_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $func$
DECLARE
  permission_code text := current_setting('medflow.permission_code', true);
BEGIN
  IF permission_code IN (
    'resolution.case.acknowledge', 'resolution.case.security.acknowledge'
  ) THEN
    IF OLD.status <> 'reported'
      OR NEW.status <> 'acknowledged'
      OR NEW.record_version <> OLD.record_version + 1
      OR (to_jsonb(NEW) - ARRAY['status', 'record_version', 'updated_at']::text[])
         IS DISTINCT FROM
         (to_jsonb(OLD) - ARRAY['status', 'record_version', 'updated_at']::text[]) THEN
      RAISE EXCEPTION 'acknowledge command attempted an unauthorized case mutation'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission_code IN (
    'resolution.case.triage', 'resolution.case.security.triage'
  ) THEN
    IF OLD.status NOT IN ('acknowledged', 'triage_required')
      OR NEW.status <> 'triaged'
      OR NEW.record_version <> OLD.record_version + 1
      OR (to_jsonb(NEW) - ARRAY[
        'status', 'record_version', 'updated_at', 'triage_severity',
        'triage_category_code', 'triage_reason_code', 'triaged_at',
        'triaged_by_role_code'
      ]::text[]) IS DISTINCT FROM
      (to_jsonb(OLD) - ARRAY[
        'status', 'record_version', 'updated_at', 'triage_severity',
        'triage_category_code', 'triage_reason_code', 'triaged_at',
        'triaged_by_role_code'
      ]::text[]) THEN
      RAISE EXCEPTION 'triage command attempted an unauthorized case mutation'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission_code IN (
    'resolution.case.assignment.respond',
    'resolution.case.security.assignment.respond'
  ) THEN
    IF OLD.status NOT IN ('triaged', 'assigned')
      OR NEW.status <> 'assigned'
      OR NEW.record_version <> OLD.record_version + 1
      OR (to_jsonb(NEW) - ARRAY[
        'status', 'record_version', 'updated_at', 'current_assignment_id',
        'current_owner_role_code', 'assigned_at'
      ]::text[]) IS DISTINCT FROM
      (to_jsonb(OLD) - ARRAY[
        'status', 'record_version', 'updated_at', 'current_assignment_id',
        'current_owner_role_code', 'assigned_at'
      ]::text[]) THEN
      RAISE EXCEPTION 'assignment response attempted an unauthorized case mutation'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'permission cannot mutate resolution case rows'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$func$;

CREATE TRIGGER resolution_case_command_column_guard
  BEFORE UPDATE ON resolution.cases
  FOR EACH ROW
  EXECUTE FUNCTION resolution.guard_case_command_columns();

CREATE OR REPLACE FUNCTION resolution.guard_assignment_response_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $func$
DECLARE
  permission_code text := current_setting('medflow.permission_code', true);
BEGIN
  IF permission_code IN (
    'resolution.case.assignment.respond',
    'resolution.case.security.assignment.respond'
  ) THEN
    IF OLD.status <> 'pending'
      OR NEW.status NOT IN ('accepted', 'declined')
      OR NEW.record_version <> OLD.record_version + 1
      OR (to_jsonb(NEW) - ARRAY[
        'status', 'record_version', 'updated_at', 'responded_at',
        'responded_by_actor_hash', 'responded_by_role_code', 'response_reason_code'
      ]::text[]) IS DISTINCT FROM
      (to_jsonb(OLD) - ARRAY[
        'status', 'record_version', 'updated_at', 'responded_at',
        'responded_by_actor_hash', 'responded_by_role_code', 'response_reason_code'
      ]::text[]) THEN
      RAISE EXCEPTION 'assignment response attempted an unauthorized assignment mutation'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission_code IN (
    'resolution.case.assignment.cancel',
    'resolution.case.security.assignment.cancel'
  ) THEN
    IF OLD.status <> 'pending'
      OR NEW.status <> 'cancelled'
      OR NEW.record_version <> OLD.record_version + 1
      OR (to_jsonb(NEW) - ARRAY[
        'status', 'record_version', 'updated_at', 'responded_at',
        'responded_by_actor_hash', 'responded_by_role_code', 'response_reason_code'
      ]::text[]) IS DISTINCT FROM
      (to_jsonb(OLD) - ARRAY[
        'status', 'record_version', 'updated_at', 'responded_at',
        'responded_by_actor_hash', 'responded_by_role_code', 'response_reason_code'
      ]::text[]) THEN
      RAISE EXCEPTION 'assignment cancellation attempted an unauthorized assignment mutation'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'permission cannot mutate resolution assignment rows'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$func$;

CREATE TRIGGER resolution_assignment_command_column_guard
  BEFORE UPDATE ON resolution.case_assignments
  FOR EACH ROW
  EXECUTE FUNCTION resolution.guard_assignment_response_columns();

CREATE POLICY resolution_case_assignment_transition_select ON resolution.case_assignment_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments AS assignment
      WHERE assignment.tenant_id = resolution.case_assignment_transitions.tenant_id
        AND assignment.facility_id = resolution.case_assignment_transitions.facility_id
        AND assignment.purpose_code = resolution.case_assignment_transitions.purpose_code
        AND assignment.id = resolution.case_assignment_transitions.assignment_id
    )
    AND current_setting('medflow.permission_code', true) IN (
      'resolution.case.assign', 'resolution.case.assignment.read',
      'resolution.case.assignment.respond', 'resolution.case.assignment.cancel',
      'resolution.case.security.assign', 'resolution.case.security.assignment.read',
      'resolution.case.security.assignment.respond', 'resolution.case.security.assignment.cancel'
    )
  );

CREATE POLICY resolution_case_assignment_transition_insert ON resolution.case_assignment_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND actor_hash = current_setting('medflow.actor_hash', true)
    AND actor_role_code = current_setting('medflow.role_code', true)
    AND EXISTS (
      SELECT 1 FROM resolution.case_assignments AS assignment
      WHERE assignment.tenant_id = resolution.case_assignment_transitions.tenant_id
        AND assignment.facility_id = resolution.case_assignment_transitions.facility_id
        AND assignment.purpose_code = resolution.case_assignment_transitions.purpose_code
        AND assignment.id = resolution.case_assignment_transitions.assignment_id
        AND assignment.status = resolution.case_assignment_transitions.to_status
        AND assignment.record_version = resolution.case_assignment_transitions.assignment_version
        AND assignment.case_record_version_at_offer <= resolution.case_assignment_transitions.case_version
        AND (
          (assignment.case_domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
            'resolution.case.assign', 'resolution.case.assignment.respond', 'resolution.case.assignment.cancel'
          ))
          OR
          (assignment.case_domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
            'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
            'resolution.case.security.assignment.cancel'
          ))
        )
    )
  );

-- Opaque event policy: case envelope changes remain tied to the corresponding
-- command permission; assignment events use a separate aggregate identity.
DROP POLICY resolution_case_outbox_append ON integration.outbox_events;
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
            aggregate_version = 1
            AND event_type = 'com.medflow.resolution.case-reported.v1'
            AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
            AND EXISTS (
              SELECT 1 FROM resolution.case_reporter_identities AS reporter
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
              SELECT 1 FROM resolution.cases AS case_record
              WHERE case_record.tenant_id = outbox_events.tenant_id
                AND case_record.facility_id = outbox_events.facility_id
                AND case_record.purpose_code = current_setting('medflow.purpose_code', true)
                AND case_record.id = outbox_events.aggregate_id
                AND case_record.record_version = outbox_events.aggregate_version
                AND (
                  (case_record.domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
                    'resolution.case.acknowledge', 'resolution.case.triage',
                    'resolution.case.assignment.respond'
                  ))
                  OR
                  (case_record.domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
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
          'com.medflow.resolution.case-assignment-cancelled.v1'
        )
        AND EXISTS (
          SELECT 1 FROM resolution.case_assignments AS assignment
          WHERE assignment.tenant_id = outbox_events.tenant_id
            AND assignment.facility_id = outbox_events.facility_id
            AND assignment.purpose_code = current_setting('medflow.purpose_code', true)
            AND assignment.id = outbox_events.aggregate_id
            AND assignment.record_version = outbox_events.aggregate_version
            AND (
              (assignment.case_domain <> 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
                'resolution.case.assign', 'resolution.case.assignment.respond', 'resolution.case.assignment.cancel'
              ))
              OR
              (assignment.case_domain = 'privacy_security' AND current_setting('medflow.permission_code', true) IN (
                'resolution.case.security.assign', 'resolution.case.security.assignment.respond',
                'resolution.case.security.assignment.cancel'
              ))
            )
        )
      )
    )
  );
