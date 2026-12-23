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

-- If suspension removes the last active care-team member, a separately authorized
-- service manager can still see the minimal registry row to create a replacement assignment.
-- This policy does not grant encounter, note, import or workflow visibility.
CREATE POLICY patient_care_team_manager_reassignment_select
  ON patient_administration.patients
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true) IN (
      'patient.care_team.assign','patient.care_team.approve'
    )
    AND EXISTS (
      SELECT 1
      FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=patients.tenant_id
        AND pas.patient_id=patients.id
        AND pas.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
        AND pas.purpose_code=current_setting('medflow.purpose_code',true)
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1
      FROM patient_administration.patient_care_team_assignments prior_cta
      WHERE prior_cta.tenant_id=patients.tenant_id
        AND prior_cta.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
        AND prior_cta.patient_id=patients.id
        AND prior_cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND prior_cta.status='ended'
    )
    AND EXISTS (
      SELECT 1
      FROM identity.workforce_assignments wa
      JOIN identity.principals p
        ON p.issuer=wa.issuer AND p.subject=wa.subject AND p.status='active'
      JOIN identity.facility_memberships fm
        ON fm.tenant_id=wa.tenant_id AND fm.facility_id=wa.facility_id
       AND fm.issuer=wa.issuer AND fm.subject=wa.subject AND fm.status='active'
      JOIN identity.role_bindings rb
        ON rb.tenant_id=wa.tenant_id AND rb.facility_id=wa.facility_id
       AND rb.issuer=wa.issuer AND rb.subject=wa.subject
       AND rb.role_code=wa.authorization_role_code AND rb.status='active'
       AND rb.valid_from<=now() AND (rb.valid_until IS NULL OR rb.valid_until>now())
      JOIN organization.hospital_services hs
        ON hs.tenant_id=wa.tenant_id AND hs.facility_id=wa.facility_id
       AND hs.id=wa.service_id AND hs.status='active'
      WHERE wa.tenant_id=patients.tenant_id
        AND wa.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
        AND wa.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND wa.issuer=current_setting('medflow.actor_issuer',true)
        AND wa.subject=current_setting('medflow.actor_subject',true)
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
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
