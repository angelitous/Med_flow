-- Enforce one append-only transition per case revision and bind the initial
-- transition to the actor who created the corresponding initial case.

CREATE UNIQUE INDEX resolution_case_transition_version_uq
  ON resolution.case_transitions(
    tenant_id, facility_id, purpose_code, case_id, case_version
  );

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
        AND case_record.created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND case_record.created_by_subject = current_setting('medflow.actor_subject', true)
    )
  );
