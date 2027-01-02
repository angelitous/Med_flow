-- Prevent general case readers from querying the reporter identity retained
-- for row ownership and initial-transition enforcement.
-- The identity remains in the protected reporter table and in the audit subsystem.

REVOKE SELECT ON TABLE resolution.cases FROM medflow_app;
GRANT SELECT (
  tenant_id, facility_id, purpose_code, id, domain, event_type, category_code,
  summary, reported_severity, status, observed_at, evidence_refs,
  reporter_visibility, source_channel, record_version, created_at, updated_at
) ON resolution.cases TO medflow_app;

-- Transition actor identity is also protected. Readers may see the state
-- change, reason, version and time, but not the issuer/subject identifiers.
REVOKE SELECT ON TABLE resolution.case_transitions FROM medflow_app;
GRANT SELECT (
  tenant_id, facility_id, purpose_code, id, case_id, from_status, to_status,
  reason_code, case_version, correlation_id, occurred_at
) ON resolution.case_transitions TO medflow_app;

-- A creator may confirm only their own protected reporter mapping during the
-- create transaction. This does not grant case-content or transition access.
DROP POLICY resolution_case_reporter_identity_select ON resolution.case_reporter_identities;
CREATE POLICY resolution_case_reporter_identity_select ON resolution.case_reporter_identities
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (
        current_setting('medflow.permission_code', true) = 'resolution.case.create'
        AND reporter_issuer = current_setting('medflow.actor_issuer', true)
        AND reporter_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.reporter_identity.read'
        AND case_domain <> 'privacy_security'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.security.reporter_identity.read'
        AND case_domain = 'privacy_security'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.read'
        AND case_domain <> 'privacy_security'
        AND reporter_visibility = 'identified'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.security.read'
        AND case_domain = 'privacy_security'
        AND reporter_visibility = 'identified'
      )
    )
  );

-- Outbox authorization is now tied to the protected reporter mapping instead
-- of explicitly selecting created_by_issuer/subject from the case table.
DROP POLICY resolution_case_outbox_append ON integration.outbox_events;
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
    )
    AND EXISTS (
      SELECT 1
      FROM resolution.case_reporter_identities AS reporter
      WHERE reporter.tenant_id = outbox_events.tenant_id
        AND reporter.facility_id = outbox_events.facility_id
        AND reporter.purpose_code = current_setting('medflow.purpose_code', true)
        AND reporter.case_id = outbox_events.aggregate_id
        AND reporter.reporter_issuer = current_setting('medflow.actor_issuer', true)
        AND reporter.reporter_subject = current_setting('medflow.actor_subject', true)
    )
  );


-- Keep create-time ownership checks without explicitly selecting protected
-- created_by columns. The resolution_case_select RLS policy exposes only the
-- current creator's row to the create permission.
DROP POLICY resolution_case_transition_insert ON resolution.case_transitions;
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
    AND reason_code = 'report_submitted'
    AND EXISTS (
      SELECT 1
      FROM resolution.cases AS case_record
      WHERE case_record.tenant_id = resolution.case_transitions.tenant_id
        AND case_record.facility_id = resolution.case_transitions.facility_id
        AND case_record.purpose_code = resolution.case_transitions.purpose_code
        AND case_record.id = resolution.case_transitions.case_id
        AND case_record.status = 'reported'
        AND case_record.record_version = 1
    )
  );

DROP POLICY resolution_case_reporter_identity_insert ON resolution.case_reporter_identities;
CREATE POLICY resolution_case_reporter_identity_insert ON resolution.case_reporter_identities
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'resolution.case.create'
    AND reporter_issuer = current_setting('medflow.actor_issuer', true)
    AND reporter_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1
      FROM resolution.cases AS case_record
      WHERE case_record.tenant_id = case_reporter_identities.tenant_id
        AND case_record.facility_id = case_reporter_identities.facility_id
        AND case_record.purpose_code = case_reporter_identities.purpose_code
        AND case_record.id = case_reporter_identities.case_id
        AND case_record.reporter_visibility = case_reporter_identities.reporter_visibility
        AND case_record.domain = case_reporter_identities.case_domain
    )
  );
