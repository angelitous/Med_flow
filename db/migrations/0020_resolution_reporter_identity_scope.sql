-- Prevent reporter-identity access from becoming a read bypass for case content.
-- Visibility is copied into the protected identity row so its RLS policy does not
-- need to read resolution.cases under the caller's reporter-identity permission.

ALTER TABLE resolution.case_reporter_identities
  ADD COLUMN reporter_visibility text;

UPDATE resolution.case_reporter_identities AS reporter
SET reporter_visibility = case_record.reporter_visibility
FROM resolution.cases AS case_record
WHERE case_record.tenant_id = reporter.tenant_id
  AND case_record.facility_id = reporter.facility_id
  AND case_record.purpose_code = reporter.purpose_code
  AND case_record.id = reporter.case_id;

ALTER TABLE resolution.case_reporter_identities
  ALTER COLUMN reporter_visibility SET NOT NULL;

ALTER TABLE resolution.case_reporter_identities
  ADD CONSTRAINT resolution_case_reporter_visibility_check
  CHECK (reporter_visibility IN ('identified', 'confidential'));

DROP POLICY resolution_case_select ON resolution.cases;
CREATE POLICY resolution_case_select ON resolution.cases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) = 'resolution.case.read'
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
    AND current_setting('medflow.permission_code', true) = 'resolution.case.read'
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
      current_setting('medflow.permission_code', true) = 'resolution.case.reporter_identity.read'
      OR (
        current_setting('medflow.permission_code', true) = 'resolution.case.read'
        AND reporter_visibility = 'identified'
      )
    )
  );
