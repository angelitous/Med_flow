-- R1 durable internal-resolution case intake and read boundary.
-- No patient identifiers or clinical narrative are stored in the event envelope.
-- Case summaries remain sensitive operational data and must be access-controlled.
-- Patient-safety reports are quality-purpose; operational/technical reports are operations-purpose.

CREATE SCHEMA IF NOT EXISTS resolution;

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
    'resolution.case.reporter_identity.read'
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
    'resolution.case.create'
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
    'resolution_case', 'resolution_case_transition'
  ));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'resolution_case'
  ));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'resolution_case'
  ));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'resolution_case'
  ));

CREATE TABLE resolution.cases (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('operations', 'quality')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  domain text NOT NULL CHECK (domain IN (
    'patient_safety', 'operational', 'technical', 'data_quality', 'privacy_security'
  )),
  event_type text NOT NULL,
  category_code text NOT NULL CHECK (category_code ~ '^[a-z][a-z0-9_.-]{1,63}$'),
  summary text NOT NULL CHECK (length(trim(summary)) BETWEEN 8 AND 280),
  reported_severity text NOT NULL CHECK (reported_severity IN ('low', 'moderate', 'high', 'critical', 'unknown')),
  status text NOT NULL DEFAULT 'reported' CHECK (status IN (
    'reported', 'acknowledged', 'triage_required', 'triaged', 'assigned',
    'in_progress', 'awaiting_verification', 'resolved', 'closed',
    'blocked', 'reopened', 'cancelled', 'superseded'
  )),
  observed_at timestamptz NOT NULL,
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs) = 'array'),
  reporter_visibility text NOT NULL CHECK (reporter_visibility IN ('identified', 'confidential')),
  source_channel text NOT NULL CHECK (source_channel IN (
    'staff_ui', 'authorized_monitor', 'institutional_integration', 'workflow_handoff'
  )),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (domain = 'patient_safety' AND purpose_code = 'quality')
    OR (domain IN ('operational', 'technical') AND purpose_code = 'operations')
    OR (domain IN ('data_quality', 'privacy_security') AND purpose_code = 'quality')
  ),
  CHECK (
    (domain = 'patient_safety' AND event_type IN ('adverse_event', 'near_miss', 'unsafe_condition'))
    OR (domain = 'operational' AND event_type IN ('operational_issue', 'handoff_failure', 'service_delay'))
    OR (domain = 'technical' AND event_type IN ('technical_incident', 'integration_failure', 'service_outage'))
    OR (domain = 'data_quality' AND event_type IN ('data_quality_exception', 'duplicate_record', 'incomplete_record', 'stale_record'))
    OR (domain = 'privacy_security' AND event_type IN ('security_incident', 'suspected_unauthorized_access', 'data_disclosure'))
  )
);

CREATE INDEX resolution_cases_queue_idx
  ON resolution.cases(tenant_id, facility_id, purpose_code, status, created_at DESC);

CREATE INDEX resolution_cases_domain_idx
  ON resolution.cases(tenant_id, facility_id, purpose_code, domain, created_at DESC);

CREATE TABLE resolution.case_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN (
    'reported', 'acknowledged', 'triage_required', 'triaged', 'assigned',
    'in_progress', 'awaiting_verification', 'resolved', 'closed',
    'blocked', 'reopened', 'cancelled', 'superseded'
  )),
  to_status text NOT NULL CHECK (to_status IN (
    'reported', 'acknowledged', 'triage_required', 'triaged', 'assigned',
    'in_progress', 'awaiting_verification', 'resolved', 'closed',
    'blocked', 'reopened', 'cancelled', 'superseded'
  )),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_.-]{1,63}

CREATE INDEX resolution_case_transitions_history_idx
  ON resolution.case_transitions(tenant_id, facility_id, purpose_code, case_id, occurred_at, id);

-- Reporter identity is a separate, more restricted resource; general case readers cannot SELECT it.
CREATE TABLE resolution.case_reporter_identities (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  case_id uuid NOT NULL,
  reporter_issuer text NOT NULL,
  reporter_subject text NOT NULL,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, case_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, case_id)
    REFERENCES resolution.cases(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (reporter_issuer, reporter_subject)
    REFERENCES identity.principals(issuer, subject)
);

ALTER TABLE resolution.cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.cases FORCE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_transitions FORCE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_reporter_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_reporter_identities FORCE ROW LEVEL SECURITY;

CREATE POLICY resolution_case_select ON resolution.cases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'resolution.case.read', 'resolution.case.reporter_identity.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY resolution_case_insert ON resolution.cases
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND record_version = 1
    AND status = 'reported'
  );

CREATE POLICY resolution_case_transition_select ON resolution.case_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'resolution.case.read', 'resolution.case.reporter_identity.read'
    )
  );

CREATE POLICY resolution_case_transition_insert ON resolution.case_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND to_status = 'reported'
    AND from_status IS NULL
    AND case_version = 1
  );

CREATE POLICY resolution_case_reporter_identity_insert ON resolution.case_reporter_identities
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND reporter_issuer = current_setting('medflow.actor_issuer', true)
    AND reporter_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY resolution_case_reporter_identity_select ON resolution.case_reporter_identities
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) = 'resolution.case.reporter_identity.read'
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.read'
        AND EXISTS (
          SELECT 1 FROM resolution.cases AS case_record
          WHERE case_record.tenant_id = case_reporter_identities.tenant_id
            AND case_record.facility_id = case_reporter_identities.facility_id
            AND case_record.purpose_code = case_reporter_identities.purpose_code
            AND case_record.id = case_reporter_identities.case_id
            AND case_record.reporter_visibility = 'identified'
        )
      )
    )
  );

CREATE POLICY resolution_case_outbox_append ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    aggregate_type = 'resolution_case'
    AND aggregate_version = 1
    AND event_type = 'com.medflow.resolution.case-reported.v1'
    AND tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND EXISTS (
      SELECT 1
      FROM resolution.cases AS case_record
      WHERE case_record.tenant_id = outbox_events.tenant_id
        AND case_record.facility_id = outbox_events.facility_id
        AND case_record.purpose_code = current_setting('medflow.purpose_code', true)
        AND case_record.id = outbox_events.aggregate_id
        AND case_record.created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND case_record.created_by_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT USAGE ON SCHEMA resolution TO medflow_app;
GRANT SELECT, INSERT ON resolution.cases TO medflow_app;
GRANT SELECT, INSERT ON resolution.case_transitions TO medflow_app;
GRANT INSERT ON resolution.case_reporter_identities TO medflow_app;
GRANT SELECT ON resolution.case_reporter_identities TO medflow_app;
),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  case_version integer NOT NULL DEFAULT 1 CHECK (case_version >= 1),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, case_id)
    REFERENCES resolution.cases(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX resolution_case_transitions_history_idx
  ON resolution.case_transitions(tenant_id, facility_id, purpose_code, case_id, occurred_at, id);

-- Reporter identity is a separate, more restricted resource; general case readers cannot SELECT it.
CREATE TABLE resolution.case_reporter_identities (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  case_id uuid NOT NULL,
  reporter_issuer text NOT NULL,
  reporter_subject text NOT NULL,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, case_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, case_id)
    REFERENCES resolution.cases(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (reporter_issuer, reporter_subject)
    REFERENCES identity.principals(issuer, subject)
);

ALTER TABLE resolution.cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.cases FORCE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_transitions FORCE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_reporter_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE resolution.case_reporter_identities FORCE ROW LEVEL SECURITY;

CREATE POLICY resolution_case_select ON resolution.cases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'resolution.case.read', 'resolution.case.reporter_identity.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY resolution_case_insert ON resolution.cases
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND record_version = 1
    AND status = 'reported'
  );

CREATE POLICY resolution_case_transition_select ON resolution.case_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'resolution.case.read', 'resolution.case.reporter_identity.read'
    )
  );

CREATE POLICY resolution_case_transition_insert ON resolution.case_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND to_status = 'reported'
    AND from_status IS NULL
    AND case_version = 1
  );

CREATE POLICY resolution_case_reporter_identity_insert ON resolution.case_reporter_identities
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND reporter_issuer = current_setting('medflow.actor_issuer', true)
    AND reporter_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY resolution_case_reporter_identity_select ON resolution.case_reporter_identities
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) = 'resolution.case.reporter_identity.read'
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.read'
        AND EXISTS (
          SELECT 1 FROM resolution.cases AS case_record
          WHERE case_record.tenant_id = case_reporter_identities.tenant_id
            AND case_record.facility_id = case_reporter_identities.facility_id
            AND case_record.purpose_code = case_reporter_identities.purpose_code
            AND case_record.id = case_reporter_identities.case_id
            AND case_record.reporter_visibility = 'identified'
        )
      )
    )
  );

CREATE POLICY resolution_case_outbox_append ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    aggregate_type = 'resolution_case'
    AND tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
  );

GRANT USAGE ON SCHEMA resolution TO medflow_app;
GRANT SELECT, INSERT ON resolution.cases TO medflow_app;
GRANT SELECT, INSERT ON resolution.case_transitions TO medflow_app;
GRANT INSERT ON resolution.case_reporter_identities TO medflow_app;
GRANT SELECT ON resolution.case_reporter_identities TO medflow_app;
