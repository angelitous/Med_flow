-- A workforce suspension is a terminal event for patient-specific care relationships.
-- Access is already denied by the active-workforce RLS predicate; this migration also
-- closes the relationship so a later HR correction cannot silently restore historical access.

ALTER TABLE patient_administration.patient_care_team_assignments
  DROP CONSTRAINT IF EXISTS patient_care_team_assignments_end_reason_code_check;

ALTER TABLE patient_administration.patient_care_team_assignments
  ADD CONSTRAINT patient_care_team_assignments_end_reason_code_check
  CHECK (
    end_reason_code IS NULL OR end_reason_code IN (
      'care_completed',
      'transferred',
      'discharged',
      'assignment_expired',
      'administrative_correction',
      'workforce_suspended'
    )
  );

-- The trigger runs as the suspending transaction's medflow_app role. It is deliberately
-- narrow: only rows tied to the workforce assignment just suspended by this actor are
-- visible/updateable through these policies.
CREATE POLICY patient_care_team_assignment_suspension_select
  ON patient_administration.patient_care_team_assignments
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND (
      NULLIF(current_setting('medflow.service_id',true),'') IS NULL
      OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    )
    AND current_setting('medflow.permission_code',true)='workforce.assignment.suspend'
    AND EXISTS (
      SELECT 1
      FROM identity.workforce_assignments wa
      WHERE wa.tenant_id=patient_care_team_assignments.tenant_id
        AND wa.facility_id=patient_care_team_assignments.facility_id
        AND wa.id=patient_care_team_assignments.workforce_assignment_id
        AND wa.status='suspended'
        AND wa.suspended_by_issuer=current_setting('medflow.actor_issuer',true)
        AND wa.suspended_by_subject=current_setting('medflow.actor_subject',true)
    )
  );

CREATE POLICY patient_care_team_assignment_end_on_workforce_suspension
  ON patient_administration.patient_care_team_assignments
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND (
      NULLIF(current_setting('medflow.service_id',true),'') IS NULL
      OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    )
    AND current_setting('medflow.permission_code',true)='workforce.assignment.suspend'
    AND status IN ('pending_approval','active')
    AND EXISTS (
      SELECT 1
      FROM identity.workforce_assignments wa
      WHERE wa.tenant_id=patient_care_team_assignments.tenant_id
        AND wa.facility_id=patient_care_team_assignments.facility_id
        AND wa.id=patient_care_team_assignments.workforce_assignment_id
        AND wa.status='suspended'
        AND wa.suspended_by_issuer=current_setting('medflow.actor_issuer',true)
        AND wa.suspended_by_subject=current_setting('medflow.actor_subject',true)
    )
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND (
      NULLIF(current_setting('medflow.service_id',true),'') IS NULL
      OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    )
    AND current_setting('medflow.permission_code',true)='workforce.assignment.suspend'
    AND status='ended'
    AND ended_by_issuer=current_setting('medflow.actor_issuer',true)
    AND ended_by_subject=current_setting('medflow.actor_subject',true)
    AND end_reason_code='workforce_suspended'
    AND EXISTS (
      SELECT 1
      FROM identity.workforce_assignments wa
      WHERE wa.tenant_id=patient_care_team_assignments.tenant_id
        AND wa.facility_id=patient_care_team_assignments.facility_id
        AND wa.id=patient_care_team_assignments.workforce_assignment_id
        AND wa.status='suspended'
        AND wa.suspended_by_issuer=current_setting('medflow.actor_issuer',true)
        AND wa.suspended_by_subject=current_setting('medflow.actor_subject',true)
    )
  );

CREATE OR REPLACE FUNCTION patient_administration.end_care_team_on_workforce_suspension()
RETURNS trigger
LANGUAGE plpgsql
AS $medflow$
BEGIN
  IF OLD.status='active' AND NEW.status='suspended' THEN
    WITH ended_assignments AS (
      UPDATE patient_administration.patient_care_team_assignments
         SET status='ended',
             ended_by_issuer=NEW.suspended_by_issuer,
             ended_by_subject=NEW.suspended_by_subject,
             ended_at=now(),
             end_reason_code='workforce_suspended',
             record_version=record_version+1,
             updated_at=now()
       WHERE tenant_id=NEW.tenant_id
         AND facility_id=NEW.facility_id
         AND workforce_assignment_id=NEW.id
         AND status IN ('pending_approval','active')
       RETURNING id
    )
    INSERT INTO audit.access_events (
      tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
      permission_code, action, resource_type, resource_id, outcome,
      policy_version, correlation_id
    )
    SELECT
      NEW.tenant_id,
      NEW.facility_id,
      NEW.suspended_by_issuer,
      NEW.suspended_by_subject,
      current_setting('medflow.purpose_code',true),
      current_setting('medflow.permission_code',true),
      'update',
      'patient_care_team_assignment',
      ended_assignments.id,
      'allowed',
      'patient-care-team-workforce-suspension/1',
      gen_random_uuid()
    FROM ended_assignments;
  END IF;

  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER end_care_team_on_workforce_suspension
  AFTER UPDATE OF status ON identity.workforce_assignments
  FOR EACH ROW
  WHEN (OLD.status='active' AND NEW.status='suspended')
  EXECUTE FUNCTION patient_administration.end_care_team_on_workforce_suspension();

COMMENT ON FUNCTION patient_administration.end_care_team_on_workforce_suspension()
  IS 'Terminally ends pending/active patient-care-team links when their underlying workforce assignment is suspended; records actor attribution and audit evidence.';
