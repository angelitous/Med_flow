-- MEDFLOW CL-02: an assessment reader may read its associated physician feedback timeline.
-- This remains treatment-only and is still constrained by patient access scope.
DROP POLICY IF EXISTS clinical_feedback_select ON clinical_intelligence.hypothesis_feedback_events;

CREATE POLICY clinical_feedback_select ON clinical_intelligence.hypothesis_feedback_events
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.intelligence.assessment.read',
      'clinical.intelligence.hypothesis.feedback.read',
      'clinical.intelligence.hypothesis.feedback',
      'clinical.outcome.read',
      'clinical.outcome.reconcile'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = hypothesis_feedback_events.tenant_id
         AND s.patient_id = hypothesis_feedback_events.patient_id
         AND s.facility_id = hypothesis_feedback_events.facility_id
         AND s.purpose_code = hypothesis_feedback_events.purpose_code
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );
