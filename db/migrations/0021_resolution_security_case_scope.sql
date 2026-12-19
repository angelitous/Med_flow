-- Split general quality case access from restricted privacy/security cases.
-- Reporter identity access is also domain-scoped and never grants case-content access.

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
    'resolution.case.security.reporter_identity.read'
  ));

ALTER TABLE resolution.case_reporter_identities
  ADD COLUMN case_domain text;

UPDATE resolution.case_reporter_identities AS reporter
SET case_domain = case_record.domain
FROM resolution.cases AS case_record
WHERE case_record.tenant_id = reporter.tenant_id
  AND case_record.facility_id = reporter.facility_id
  AND case_record.purpose_code = reporter.purpose_code
  AND case_record.id = reporter.case_id;

ALTER TABLE resolution.case_reporter_identities
  ALTER COLUMN case_domain SET NOT NULL;

ALTER TABLE resolution.case_reporter_identities
  ADD CONSTRAINT resolution_case_reporter_domain_check
  CHECK (case_domain IN ('patient_safety', 'operational', 'technical', 'data_quality', 'privacy_security'));

DROP POLICY resolution_case_select ON resolution.cases;
CREATE POLICY resolution_case_select ON resolution.cases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (
        current_setting('medflow.permission_code', true) = 'resolution.case.read'
        AND domain <> 'privacy_security'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.security.read'
        AND domain = 'privacy_security'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

DROP POLICY resolution_case_transition_select ON resolution.case_transitions;
CREATE POLICY resolution_case_transition_select ON resolution.case_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1
      FROM resolution.cases AS case_record
      WHERE case_record.tenant_id = resolution.case_transitions.tenant_id
        AND case_record.facility_id = resolution.case_transitions.facility_id
        AND case_record.purpose_code = resolution.case_transitions.purpose_code
        AND case_record.id = resolution.case_transitions.case_id
        AND (
          (
            current_setting('medflow.permission_code', true) = 'resolution.case.read'
            AND case_record.domain <> 'privacy_security'
          )
          OR (
            current_setting('medflow.permission_code', true) = 'resolution.case.security.read'
            AND case_record.domain = 'privacy_security'
          )
        )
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
        AND case_record.created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND case_record.created_by_subject = current_setting('medflow.actor_subject', true)
    )
  );

DROP POLICY resolution_case_reporter_identity_select ON resolution.case_reporter_identities;
CREATE POLICY resolution_case_reporter_identity_select ON resolution.case_reporter_identities
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (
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
