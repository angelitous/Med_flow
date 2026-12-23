-- Patient-specific care-team relationships.
-- Institutional permission + service workforce assignment are necessary but not sufficient
-- for clinical access. Every clinical patient/encounter read is also tied to an active,
-- time-bounded patient-care-team assignment enforced by PostgreSQL RLS.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code = ANY (ARRAY[
    'patient.read','patient.create','encounter.read','encounter.create','encounter.update','bed.read','bed.assign',
    'patient.identity.match','patient.identity.adjudicate','patient.care_team.read','patient.care_team.assign',
    'patient.care_team.approve','patient.care_team.end','patient.care_team.initial_intake',
    'capture.import.create','capture.import.read','capture.import.review',
    'capture.media.create','capture.media.read','capture.media.review','capture.media.delete','capture.media.reconcile','capture.media.retention',
    'workflow.definition.read','workflow.instance.start','workflow.instance.read','workflow.task.read','workflow.task.claim',
    'workflow.task.update','workflow.task.escalate','workflow.stage.advance','workflow.handoff.create','workflow.handoff.read',
    'workflow.handoff.respond','workflow.handoff.cancel','workflow.sla.process',
    'organization.profile.read','organization.profile.create','organization.profile.revise','organization.profile.approve',
    'organization.profile.activate','organization.commissioning.read',
    'organization.services.read','organization.services.create','organization.services.approve','organization.services.activate',
    'workforce.self.read','workforce.assignment.read','workforce.assignment.create','workforce.assignment.approve',
    'workforce.assignment.suspend','workforce.lifecycle.read','workforce.lifecycle.review','workforce.lifecycle.reinstate',
    'piset.read','piset.aggregate.import','piset.alert.review',
    'operations.maintenance.asset.read','operations.maintenance.asset.create','operations.maintenance.request.read',
    'operations.maintenance.request.create','operations.maintenance.request.verify'
  ]::text[]));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type = ANY (ARRAY[
    'patient','encounter','authorization','bed','bed_assignment','capture_import','capture_media_object',
    'identity_match_case','workflow_definition','workflow_instance','workflow_task','workflow_stage_transition',
    'workflow_safety_evaluation','workflow_task_evidence','workflow_handoff','workflow_task_sla_event',
    'institution_profile','commissioning_preflight','piset_import_batch','piset_alert','piset_operational_capacity',
    'maintenance_asset','maintenance_request','hospital_service','workforce_assignment','workforce_lifecycle_profile',
    'workforce_access_block','workforce_identity_link','patient_care_team_assignment'
  ]::text[]));

ALTER TABLE identity.workforce_command_idempotency
  DROP CONSTRAINT IF EXISTS workforce_command_idempotency_command_type_check;
ALTER TABLE identity.workforce_command_idempotency
  ADD CONSTRAINT workforce_command_idempotency_command_type_check
  CHECK (command_type = ANY (ARRAY[
    'organization.services.create','organization.services.approve','organization.services.activate',
    'workforce.assignment.create','workforce.assignment.approve','workforce.assignment.suspend',
    'patient.care_team.assign','patient.care_team.approve','patient.care_team.end'
  ]::text[]));

ALTER TABLE identity.workforce_assignments
  ADD CONSTRAINT workforce_assignment_care_team_reference_unique
  UNIQUE (tenant_id,facility_id,id,issuer,subject,service_id);

CREATE TABLE patient_administration.patient_care_team_assignments (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  service_id uuid NOT NULL,
  workforce_assignment_id uuid NOT NULL,
  issuer text NOT NULL,
  subject text NOT NULL,
  care_role_code text NOT NULL CHECK (care_role_code IN (
    'initial_intake','primary_clinician','consulting_clinician','covering_clinician','care_coordinator'
  )),
  origin_code text NOT NULL CHECK (origin_code IN ('initial_registration','delegated')),
  status text NOT NULL CHECK (status IN ('pending_approval','active','ended')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  ended_by_issuer text,
  ended_by_subject text,
  ended_at timestamptz,
  end_reason_code text CHECK (end_reason_code IS NULL OR end_reason_code IN (
    'care_completed','transferred','discharged','assignment_expired','administrative_correction'
  )),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,patient_id)
    REFERENCES patient_administration.patients(tenant_id,id),
  FOREIGN KEY (tenant_id,facility_id,workforce_assignment_id,issuer,subject,service_id)
    REFERENCES identity.workforce_assignments(tenant_id,facility_id,id,issuer,subject,service_id),
  FOREIGN KEY (created_by_issuer,created_by_subject)
    REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (approved_by_issuer,approved_by_subject)
    REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (ended_by_issuer,ended_by_subject)
    REFERENCES identity.principals(issuer,subject),
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CHECK (
    (origin_code='initial_registration' AND status IN ('active','ended')
      AND care_role_code='initial_intake'
      AND issuer=created_by_issuer AND subject=created_by_subject
      AND approved_by_issuer IS NULL AND approved_by_subject IS NULL AND approved_at IS NULL)
    OR
    (origin_code='delegated' AND care_role_code<>'initial_intake'
      AND status='pending_approval'
      AND approved_by_issuer IS NULL AND approved_by_subject IS NULL AND approved_at IS NULL)
    OR
    (origin_code='delegated' AND care_role_code<>'initial_intake'
      AND status='ended'
      AND approved_by_issuer IS NULL AND approved_by_subject IS NULL AND approved_at IS NULL)
    OR
    (origin_code='delegated' AND care_role_code<>'initial_intake'
      AND status IN ('active','ended')
      AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL)
  ),
  CHECK (
    (status='ended' AND ended_by_issuer IS NOT NULL AND ended_by_subject IS NOT NULL
      AND ended_at IS NOT NULL AND end_reason_code IS NOT NULL)
    OR
    (status<>'ended' AND ended_by_issuer IS NULL AND ended_by_subject IS NULL
      AND ended_at IS NULL AND end_reason_code IS NULL)
  )
);

CREATE UNIQUE INDEX patient_care_team_assignment_open_unique
  ON patient_administration.patient_care_team_assignments
    (tenant_id,facility_id,patient_id,service_id,workforce_assignment_id)
  WHERE status IN ('pending_approval','active');

CREATE UNIQUE INDEX patient_care_team_one_primary_per_service_idx
  ON patient_administration.patient_care_team_assignments
    (tenant_id,facility_id,patient_id,service_id)
  WHERE care_role_code='primary_clinician' AND status IN ('pending_approval','active');

CREATE INDEX patient_care_team_assignment_actor_active_idx
  ON patient_administration.patient_care_team_assignments
    (tenant_id,facility_id,issuer,subject,service_id,valid_from,valid_until)
  WHERE status='active';

CREATE INDEX patient_care_team_assignment_patient_idx
  ON patient_administration.patient_care_team_assignments
    (tenant_id,facility_id,patient_id,service_id,status,valid_from,valid_until);

ALTER TABLE patient_administration.patient_care_team_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.patient_care_team_assignments FORCE ROW LEVEL SECURITY;

-- A verified clinical service selector may resolve only its own active service row.
-- The selector itself is not authority; transaction authorization checks active workforce assignment.
CREATE POLICY hospital_services_patient_service_read
  ON organization.hospital_services FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND status='active'
    AND (
      current_setting('medflow.permission_code',true) IN (
        'patient.read','patient.create','encounter.read','encounter.create','encounter.update',
        'bed.read','bed.assign','patient.care_team.read','patient.care_team.assign',
        'patient.care_team.approve','patient.care_team.end',
        'capture.import.create','capture.import.read','capture.import.review',
        'capture.media.create','capture.media.read','capture.media.review',
        'capture.media.delete','capture.media.reconcile','capture.media.retention'
      )
      OR current_setting('medflow.permission_code',true) LIKE 'workflow.%'
    )
  );

-- Delegated staff candidates can be resolved only inside the already-selected service.
CREATE POLICY hospital_services_care_team_directory_read
  ON organization.hospital_services FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND status='active'
    AND current_setting('medflow.permission_code',true) IN (
      'patient.care_team.assign','patient.care_team.approve','patient.care_team.read','patient.care_team.end'
    )
  );

-- Delegation managers can inspect only workforce rows within the service in their sealed context.
CREATE POLICY workforce_assignment_care_team_directory_read
  ON identity.workforce_assignments FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true) IN (
      'patient.care_team.read','patient.care_team.assign','patient.care_team.approve','patient.care_team.end'
    )
  );

CREATE POLICY facility_membership_care_team_directory_read
  ON identity.facility_memberships FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true) IN (
      'patient.care_team.assign','patient.care_team.approve'
    )
  );

CREATE POLICY role_binding_care_team_directory_read
  ON identity.role_bindings FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true) IN (
      'patient.care_team.assign','patient.care_team.approve'
    )
  );

CREATE POLICY principal_care_team_directory_read
  ON identity.principals FOR SELECT TO medflow_app
  USING (
    (issuer=current_setting('medflow.actor_issuer',true)
      AND subject=current_setting('medflow.actor_subject',true))
    OR (
      current_setting('medflow.permission_code',true) IN (
        'patient.care_team.assign','patient.care_team.approve'
      )
      AND EXISTS (
        SELECT 1 FROM identity.facility_memberships fm
        WHERE fm.tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
          AND fm.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
          AND fm.issuer=principals.issuer AND fm.subject=principals.subject
          AND fm.status='active'
      )
    )
  );

CREATE POLICY patient_care_team_assignment_select
  ON patient_administration.patient_care_team_assignments FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND (
      (issuer=current_setting('medflow.actor_issuer',true)
        AND subject=current_setting('medflow.actor_subject',true))
      OR current_setting('medflow.permission_code',true) IN (
        'patient.care_team.read','patient.care_team.assign','patient.care_team.approve','patient.care_team.end'
      )
    )
  );

CREATE POLICY patient_care_team_assignment_initial_insert
  ON patient_administration.patient_care_team_assignments FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='patient.create'
    AND EXISTS (
      SELECT 1 FROM identity.role_permission_grants initial_grant
      WHERE initial_grant.tenant_id=patient_care_team_assignments.tenant_id
        AND initial_grant.role_code=current_setting('medflow.role_code',true)
        AND initial_grant.permission_code='patient.care_team.initial_intake'
        AND initial_grant.purpose_code='treatment'
        AND initial_grant.status='active'
    )
    AND origin_code='initial_registration' AND status='active'
    AND care_role_code='initial_intake'
    AND issuer=current_setting('medflow.actor_issuer',true)
    AND subject=current_setting('medflow.actor_subject',true)
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND valid_from<=now()
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=patient_care_team_assignments.tenant_id
        AND pas.patient_id=patient_care_team_assignments.patient_id
        AND pas.facility_id=patient_care_team_assignments.facility_id
        AND pas.purpose_code=current_setting('medflow.purpose_code',true)
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1 FROM identity.workforce_assignments wa
      WHERE wa.tenant_id=patient_care_team_assignments.tenant_id
        AND wa.facility_id=patient_care_team_assignments.facility_id
        AND wa.id=patient_care_team_assignments.workforce_assignment_id
        AND wa.issuer=patient_care_team_assignments.issuer
        AND wa.subject=patient_care_team_assignments.subject
        AND wa.service_id=patient_care_team_assignments.service_id
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
    )
  );

CREATE POLICY patient_care_team_assignment_delegated_insert
  ON patient_administration.patient_care_team_assignments FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='patient.care_team.assign'
    AND origin_code='delegated' AND status='pending_approval'
    AND care_role_code<>'initial_intake'
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND (issuer<>current_setting('medflow.actor_issuer',true)
      OR subject<>current_setting('medflow.actor_subject',true))
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=patient_care_team_assignments.tenant_id
        AND pas.patient_id=patient_care_team_assignments.patient_id
        AND pas.facility_id=patient_care_team_assignments.facility_id
        AND pas.purpose_code=current_setting('medflow.purpose_code',true)
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1
      FROM identity.workforce_assignments wa
      JOIN identity.principals p ON p.issuer=wa.issuer AND p.subject=wa.subject AND p.status='active'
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
      WHERE wa.tenant_id=patient_care_team_assignments.tenant_id
        AND wa.facility_id=patient_care_team_assignments.facility_id
        AND wa.id=patient_care_team_assignments.workforce_assignment_id
        AND wa.issuer=patient_care_team_assignments.issuer
        AND wa.subject=patient_care_team_assignments.subject
        AND wa.service_id=patient_care_team_assignments.service_id
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
    )
  );

CREATE POLICY patient_care_team_assignment_approve
  ON patient_administration.patient_care_team_assignments FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='patient.care_team.approve'
    AND status='pending_approval'
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='patient.care_team.approve'
    AND status='active'
    AND approved_by_issuer=current_setting('medflow.actor_issuer',true)
    AND approved_by_subject=current_setting('medflow.actor_subject',true)
    AND NOT (approved_by_issuer=created_by_issuer AND approved_by_subject=created_by_subject)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=patient_care_team_assignments.tenant_id
        AND pas.patient_id=patient_care_team_assignments.patient_id
        AND pas.facility_id=patient_care_team_assignments.facility_id
        AND pas.purpose_code=current_setting('medflow.purpose_code',true)
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1
      FROM identity.workforce_assignments wa
      JOIN identity.principals p ON p.issuer=wa.issuer AND p.subject=wa.subject AND p.status='active'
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
      WHERE wa.tenant_id=patient_care_team_assignments.tenant_id
        AND wa.facility_id=patient_care_team_assignments.facility_id
        AND wa.id=patient_care_team_assignments.workforce_assignment_id
        AND wa.issuer=patient_care_team_assignments.issuer
        AND wa.subject=patient_care_team_assignments.subject
        AND wa.service_id=patient_care_team_assignments.service_id
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
    )
  );

CREATE POLICY patient_care_team_assignment_end
  ON patient_administration.patient_care_team_assignments FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='patient.care_team.end'
    AND status IN ('pending_approval','active')
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='patient.care_team.end'
    AND status='ended'
    AND ended_by_issuer=current_setting('medflow.actor_issuer',true)
    AND ended_by_subject=current_setting('medflow.actor_subject',true)
  );

GRANT SELECT,INSERT ON patient_administration.patient_care_team_assignments TO medflow_app;
GRANT UPDATE (
  status,approved_by_issuer,approved_by_subject,approved_at,
  ended_by_issuer,ended_by_subject,ended_at,end_reason_code,record_version,updated_at
) ON patient_administration.patient_care_team_assignments TO medflow_app;

-- Patient identity stewardship can see the minimal patient registry row for adjudication.
-- It does not grant access to encounters or clinical events.
CREATE POLICY patient_identity_adjudication_select
  ON patient_administration.patients FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true) IN ('patient.identity.match','patient.identity.adjudicate')
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=patients.tenant_id AND pas.patient_id=patients.id
        AND pas.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
        AND pas.purpose_code=current_setting('medflow.purpose_code',true)
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
  );

DROP POLICY patient_select_via_active_scope ON patient_administration.patients;
CREATE POLICY patient_select_via_active_scope
  ON patient_administration.patients FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=patients.tenant_id AND pas.patient_id=patients.id
        AND pas.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
        AND pas.purpose_code=current_setting('medflow.purpose_code',true)
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND (
      EXISTS (
        SELECT 1
        FROM patient_administration.patient_care_team_assignments cta
        JOIN identity.workforce_assignments wa
          ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
         AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
         AND wa.subject=cta.subject AND wa.service_id=cta.service_id
        WHERE cta.tenant_id=patients.tenant_id AND cta.patient_id=patients.id
          AND cta.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
          AND cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
          AND cta.issuer=current_setting('medflow.actor_issuer',true)
          AND cta.subject=current_setting('medflow.actor_subject',true)
          AND cta.status='active' AND cta.valid_from<=now()
          AND (cta.valid_until IS NULL OR cta.valid_until>now())
          AND wa.status='active' AND wa.valid_from<=now()
          AND (wa.valid_until IS NULL OR wa.valid_until>now())
          AND wa.authorization_role_code=current_setting('medflow.role_code',true)
      )
      OR (
        current_setting('medflow.permission_code',true) IN (
          'patient.care_team.read','patient.care_team.assign','patient.care_team.approve','patient.care_team.end'
        )
        AND EXISTS (
          SELECT 1
          FROM patient_administration.patient_care_team_assignments manager_cta
          WHERE manager_cta.tenant_id=patients.tenant_id
            AND manager_cta.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
            AND manager_cta.patient_id=patients.id
            AND manager_cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
            AND manager_cta.status='active'
            AND manager_cta.valid_from<=now()
            AND (manager_cta.valid_until IS NULL OR manager_cta.valid_until>now())
        )
      )
    )
  );

ALTER POLICY patient_insert_by_authorized_actor
  ON patient_administration.patients
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND current_setting('medflow.permission_code',true)='patient.create'
    AND identity_state='unresolved' AND status='active' AND record_version=1
    AND EXISTS (
      SELECT 1 FROM identity.workforce_assignments wa
      WHERE wa.tenant_id=patients.tenant_id
        AND wa.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
        AND wa.issuer=current_setting('medflow.actor_issuer',true)
        AND wa.subject=current_setting('medflow.actor_subject',true)
        AND wa.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
    )
  );

DROP POLICY encounter_select_in_context ON patient_administration.encounters;
CREATE POLICY encounter_select_in_context
  ON patient_administration.encounters FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=encounters.tenant_id AND pas.patient_id=encounters.patient_id
        AND pas.facility_id=encounters.facility_id AND pas.purpose_code=encounters.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1
      FROM patient_administration.patient_care_team_assignments cta
      JOIN identity.workforce_assignments wa
        ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
       AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
       AND wa.subject=cta.subject AND wa.service_id=cta.service_id
      WHERE cta.tenant_id=encounters.tenant_id AND cta.patient_id=encounters.patient_id
        AND cta.facility_id=encounters.facility_id
        AND cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND cta.issuer=current_setting('medflow.actor_issuer',true)
        AND cta.subject=current_setting('medflow.actor_subject',true)
        AND cta.status='active' AND cta.valid_from<=now()
        AND (cta.valid_until IS NULL OR cta.valid_until>now())
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
    )
  );

DROP POLICY encounter_insert_in_context ON patient_administration.encounters;
CREATE POLICY encounter_insert_in_context
  ON patient_administration.encounters FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND current_setting('medflow.permission_code',true)='encounter.create'
    AND status='registered' AND record_version=1
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=encounters.tenant_id AND pas.patient_id=encounters.patient_id
        AND pas.facility_id=encounters.facility_id AND pas.purpose_code=encounters.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1
      FROM patient_administration.patient_care_team_assignments cta
      JOIN identity.workforce_assignments wa
        ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
       AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
       AND wa.subject=cta.subject AND wa.service_id=cta.service_id
      WHERE cta.tenant_id=encounters.tenant_id AND cta.patient_id=encounters.patient_id
        AND cta.facility_id=encounters.facility_id
        AND cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND cta.issuer=current_setting('medflow.actor_issuer',true)
        AND cta.subject=current_setting('medflow.actor_subject',true)
        AND cta.status='active' AND cta.valid_from<=now()
        AND (cta.valid_until IS NULL OR cta.valid_until>now())
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
    )
  );

DROP POLICY encounter_update_in_context ON patient_administration.encounters;
CREATE POLICY encounter_update_in_context
  ON patient_administration.encounters FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='encounter.update'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=encounters.tenant_id AND pas.patient_id=encounters.patient_id
        AND pas.facility_id=encounters.facility_id
        AND pas.purpose_code=encounters.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_care_team_assignments cta
      JOIN identity.workforce_assignments wa
        ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
       AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
       AND wa.subject=cta.subject AND wa.service_id=cta.service_id
      WHERE cta.tenant_id=encounters.tenant_id AND cta.patient_id=encounters.patient_id
        AND cta.facility_id=encounters.facility_id
        AND cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND cta.issuer=current_setting('medflow.actor_issuer',true)
        AND cta.subject=current_setting('medflow.actor_subject',true)
        AND cta.status='active' AND cta.valid_from<=now()
        AND (cta.valid_until IS NULL OR cta.valid_until>now())
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
    )
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='encounter.update'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=encounters.tenant_id AND pas.patient_id=encounters.patient_id
        AND pas.facility_id=encounters.facility_id
        AND pas.purpose_code=encounters.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_care_team_assignments cta
      JOIN identity.workforce_assignments wa
        ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
       AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
       AND wa.subject=cta.subject AND wa.service_id=cta.service_id
      WHERE cta.tenant_id=encounters.tenant_id AND cta.patient_id=encounters.patient_id
        AND cta.facility_id=encounters.facility_id
        AND cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND cta.issuer=current_setting('medflow.actor_issuer',true)
        AND cta.subject=current_setting('medflow.actor_subject',true)
        AND cta.status='active' AND cta.valid_from<=now()
        AND (cta.valid_until IS NULL OR cta.valid_until>now())
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
    )
  );

DROP POLICY encounter_bed_assignment_version_update ON patient_administration.encounters;
CREATE POLICY encounter_bed_assignment_version_update
  ON patient_administration.encounters FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='bed.assign'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=encounters.tenant_id AND pas.patient_id=encounters.patient_id
        AND pas.facility_id=encounters.facility_id
        AND pas.purpose_code=encounters.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_care_team_assignments cta
      JOIN identity.workforce_assignments wa
        ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
       AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
       AND wa.subject=cta.subject AND wa.service_id=cta.service_id
      WHERE cta.tenant_id=encounters.tenant_id AND cta.patient_id=encounters.patient_id
        AND cta.facility_id=encounters.facility_id
        AND cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND cta.issuer=current_setting('medflow.actor_issuer',true)
        AND cta.subject=current_setting('medflow.actor_subject',true)
        AND cta.status='active' AND cta.valid_from<=now()
        AND (cta.valid_until IS NULL OR cta.valid_until>now())
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
    )
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='bed.assign'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id=encounters.tenant_id AND pas.patient_id=encounters.patient_id
        AND pas.facility_id=encounters.facility_id
        AND pas.purpose_code=encounters.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at>now())
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_care_team_assignments cta
      JOIN identity.workforce_assignments wa
        ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
       AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
       AND wa.subject=cta.subject AND wa.service_id=cta.service_id
      WHERE cta.tenant_id=encounters.tenant_id AND cta.patient_id=encounters.patient_id
        AND cta.facility_id=encounters.facility_id
        AND cta.service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
        AND cta.issuer=current_setting('medflow.actor_issuer',true)
        AND cta.subject=current_setting('medflow.actor_subject',true)
        AND cta.status='active' AND cta.valid_from<=now()
        AND (cta.valid_until IS NULL OR cta.valid_until>now())
        AND wa.status='active' AND wa.valid_from<=now()
        AND (wa.valid_until IS NULL OR wa.valid_until>now())
        AND wa.authorization_role_code=current_setting('medflow.role_code',true)
    )
  );

-- RLS on encounters also gates bed-assignment subqueries, so occupancy cannot bypass care-team scope.

-- Only explicit state transitions are valid; assignment identity and scope are immutable.
CREATE OR REPLACE FUNCTION patient_administration.guard_patient_care_team_assignment_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.service_id IS DISTINCT FROM OLD.service_id
     OR NEW.workforce_assignment_id IS DISTINCT FROM OLD.workforce_assignment_id
     OR NEW.issuer IS DISTINCT FROM OLD.issuer
     OR NEW.subject IS DISTINCT FROM OLD.subject
     OR NEW.care_role_code IS DISTINCT FROM OLD.care_role_code
     OR NEW.origin_code IS DISTINCT FROM OLD.origin_code
     OR NEW.valid_from IS DISTINCT FROM OLD.valid_from
     OR NEW.valid_until IS DISTINCT FROM OLD.valid_until
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1 THEN
    RAISE EXCEPTION 'patient care-team assignment scope is immutable and version must advance by one'
      USING ERRCODE='42501';
  END IF;

  IF OLD.status='pending_approval' AND NEW.status='active' THEN
    IF OLD.origin_code<>'delegated'
       OR OLD.approved_by_issuer IS NOT NULL
       OR OLD.approved_by_subject IS NOT NULL
       OR OLD.approved_at IS NOT NULL
       OR NEW.approved_by_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer',true)
       OR NEW.approved_by_subject IS DISTINCT FROM current_setting('medflow.actor_subject',true)
       OR (NEW.approved_by_issuer=OLD.created_by_issuer AND NEW.approved_by_subject=OLD.created_by_subject)
       OR NEW.ended_by_issuer IS NOT NULL OR NEW.ended_by_subject IS NOT NULL
       OR NEW.ended_at IS NOT NULL OR NEW.end_reason_code IS NOT NULL THEN
      RAISE EXCEPTION 'invalid patient care-team approval transition'
        USING ERRCODE='42501';
    END IF;
    NEW.approved_at := now();
  ELSIF OLD.status IN ('pending_approval','active') AND NEW.status='ended' THEN
    IF NEW.ended_by_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer',true)
       OR NEW.ended_by_subject IS DISTINCT FROM current_setting('medflow.actor_subject',true)
       OR NEW.ended_at IS NULL OR NEW.end_reason_code IS NULL
       OR NEW.approved_by_issuer IS DISTINCT FROM OLD.approved_by_issuer
       OR NEW.approved_by_subject IS DISTINCT FROM OLD.approved_by_subject
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at THEN
      RAISE EXCEPTION 'invalid patient care-team end transition'
        USING ERRCODE='42501';
    END IF;
    NEW.ended_at := now();
  ELSE
    RAISE EXCEPTION 'patient care-team assignment transition is not permitted'
      USING ERRCODE='42501';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER guard_patient_care_team_assignment_update
  BEFORE UPDATE ON patient_administration.patient_care_team_assignments
  FOR EACH ROW EXECUTE FUNCTION patient_administration.guard_patient_care_team_assignment_update();

-- Shared RLS predicate for patient-derived clinical resources.
-- SECURITY INVOKER is deliberate: the caller may see only their own care-team
-- row, active workforce assignment, principal, facility membership and role.
CREATE OR REPLACE FUNCTION patient_administration.actor_has_active_care_team_access(
  p_tenant_id uuid,
  p_facility_id uuid,
  p_patient_id uuid,
  p_service_id uuid,
  p_purpose_code text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
  SELECT
    p_tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND p_facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND p_service_id = NULLIF(current_setting('medflow.service_id', true), '')::uuid
    AND p_purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_care_team_assignments cta
        JOIN identity.workforce_assignments wa
          ON wa.tenant_id=cta.tenant_id AND wa.facility_id=cta.facility_id
         AND wa.id=cta.workforce_assignment_id AND wa.issuer=cta.issuer
         AND wa.subject=cta.subject AND wa.service_id=cta.service_id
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
        JOIN patient_administration.patient_access_scopes pas
          ON pas.tenant_id=cta.tenant_id AND pas.facility_id=cta.facility_id
         AND pas.patient_id=cta.patient_id AND pas.purpose_code=p_purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at>now())
       WHERE cta.tenant_id=p_tenant_id
         AND cta.facility_id=p_facility_id
         AND cta.patient_id=p_patient_id
         AND cta.service_id=p_service_id
         AND cta.issuer=current_setting('medflow.actor_issuer', true)
         AND cta.subject=current_setting('medflow.actor_subject', true)
         AND cta.status='active' AND cta.valid_from<=now()
         AND (cta.valid_until IS NULL OR cta.valid_until>now())
         AND wa.status='active' AND wa.valid_from<=now()
         AND (wa.valid_until IS NULL OR wa.valid_until>now())
         AND wa.authorization_role_code=current_setting('medflow.role_code', true)
    )
$function$;

REVOKE ALL ON FUNCTION patient_administration.actor_has_active_care_team_access(uuid,uuid,uuid,uuid,text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION patient_administration.actor_has_active_care_team_access(uuid,uuid,uuid,uuid,text)
  TO medflow_app;

-- Capture imports have a direct patient foreign key; their children inherit this restriction
-- through the existing RLS joins to the import row.
CREATE POLICY intake_import_patient_care_team_scope
  ON capture.intake_imports AS RESTRICTIVE
  FOR ALL TO medflow_app
  USING (
    patient_administration.actor_has_active_care_team_access(
      tenant_id,facility_id,patient_id,
      NULLIF(current_setting('medflow.service_id',true),'')::uuid,
      purpose_code
    )
  )
  WITH CHECK (
    patient_administration.actor_has_active_care_team_access(
      tenant_id,facility_id,patient_id,
      NULLIF(current_setting('medflow.service_id',true),'')::uuid,
      purpose_code
    )
  );

-- A clinical workflow is visible only while the actor remains an active member of
-- that patient's care team in the same service. Non-clinical maintenance workflows
-- retain their independently permissioned operations pathway.
CREATE POLICY workflow_instance_patient_care_team_scope
  ON workflow.instances AS RESTRICTIVE
  FOR ALL TO medflow_app
  USING (
    (
      subject_type='encounter'
      AND patient_id IS NOT NULL
      AND encounter_id IS NOT NULL
      AND patient_administration.actor_has_active_care_team_access(
        tenant_id,facility_id,patient_id,
        NULLIF(current_setting('medflow.service_id',true),'')::uuid,
        purpose_code
      )
    )
    OR (
      current_setting('medflow.permission_code',true)='workflow.sla.process'
      AND EXISTS (
        SELECT 1 FROM workflow.task_sla_events e
        WHERE e.tenant_id=workflow.instances.tenant_id
          AND e.facility_id=workflow.instances.facility_id
          AND e.purpose_code=workflow.instances.purpose_code
          AND e.workflow_instance_id=workflow.instances.id
      )
    )
    OR
    (
      subject_type='maintenance_request' AND purpose_code='operations'
      AND current_setting('medflow.permission_code',true) IN (
        'operations.maintenance.request.read','operations.maintenance.request.verify',
        'workflow.instance.start','workflow.instance.read','workflow.task.read',
        'workflow.task.claim','workflow.task.update','workflow.task.escalate',
        'workflow.stage.advance','workflow.handoff.create','workflow.handoff.read',
        'workflow.handoff.respond','workflow.handoff.cancel'
      )
    )
  )
  WITH CHECK (
    (
      subject_type='encounter'
      AND patient_id IS NOT NULL
      AND encounter_id IS NOT NULL
      AND patient_administration.actor_has_active_care_team_access(
        tenant_id,facility_id,patient_id,
        NULLIF(current_setting('medflow.service_id',true),'')::uuid,
        purpose_code
      )
    )
    OR (
      current_setting('medflow.permission_code',true)='workflow.sla.process'
      AND EXISTS (
        SELECT 1 FROM workflow.task_sla_events e
        WHERE e.tenant_id=workflow.instances.tenant_id
          AND e.facility_id=workflow.instances.facility_id
          AND e.purpose_code=workflow.instances.purpose_code
          AND e.workflow_instance_id=workflow.instances.id
      )
    )
    OR
    (
      subject_type='maintenance_request' AND purpose_code='operations'
      AND (
        (
          current_setting('medflow.permission_code',true)='workflow.instance.start'
          AND subject_id=NULLIF(current_setting('medflow.maintenance_request_id',true),'')::uuid
        )
        OR current_setting('medflow.permission_code',true) IN (
          'operations.maintenance.request.read','operations.maintenance.request.verify',
          'workflow.instance.read','workflow.task.read','workflow.task.claim',
          'workflow.task.update','workflow.task.escalate','workflow.stage.advance',
          'workflow.handoff.create','workflow.handoff.read',
          'workflow.handoff.respond','workflow.handoff.cancel'
        )
      )
    )
  );

-- Child resources are checked against their parent instance through narrow, read-only
-- authorization predicates. SECURITY DEFINER is constrained to a boolean result and
-- exact transaction-bound tenant/facility/purpose context; it does not return patient data.
CREATE OR REPLACE FUNCTION workflow.actor_can_access_instance(
  p_tenant_id uuid,p_facility_id uuid,p_purpose_code text,p_instance_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM workflow.instances i
     WHERE i.tenant_id=p_tenant_id
       AND i.facility_id=p_facility_id
       AND i.purpose_code=p_purpose_code
       AND i.id=p_instance_id
       AND p_tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
       AND p_facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
       AND p_purpose_code=current_setting('medflow.purpose_code',true)
       AND (
         (i.subject_type='encounter'
          AND patient_administration.actor_has_active_care_team_access(
            i.tenant_id,i.facility_id,i.patient_id,
            NULLIF(current_setting('medflow.service_id',true),'')::uuid,
            i.purpose_code
          ))
         OR (
           current_setting('medflow.permission_code',true)='workflow.sla.process'
           AND EXISTS (
             SELECT 1 FROM workflow.task_sla_events e
             WHERE e.tenant_id=i.tenant_id AND e.facility_id=i.facility_id
               AND e.purpose_code=i.purpose_code AND e.workflow_instance_id=i.id
           )
         )
         OR (
           i.subject_type='maintenance_request' AND i.purpose_code='operations'
           AND current_setting('medflow.permission_code',true) IN (
             'operations.maintenance.request.read','operations.maintenance.request.verify',
             'workflow.instance.start','workflow.instance.read','workflow.task.read',
             'workflow.task.claim','workflow.task.update','workflow.task.escalate',
             'workflow.stage.advance','workflow.handoff.create','workflow.handoff.read',
             'workflow.handoff.respond','workflow.handoff.cancel'
           )
         )
       )
  )
$function$;

CREATE OR REPLACE FUNCTION workflow.actor_can_access_task(
  p_tenant_id uuid,p_facility_id uuid,p_purpose_code text,p_task_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM workflow.tasks t
     WHERE t.tenant_id=p_tenant_id AND t.facility_id=p_facility_id
       AND t.purpose_code=p_purpose_code AND t.id=p_task_id
       AND workflow.actor_can_access_instance(t.tenant_id,t.facility_id,t.purpose_code,t.workflow_instance_id)
  )
$function$;

CREATE OR REPLACE FUNCTION workflow.actor_can_access_handoff(
  p_tenant_id uuid,p_facility_id uuid,p_purpose_code text,p_handoff_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM workflow.handoffs h
      JOIN workflow.tasks t
        ON t.tenant_id=h.tenant_id AND t.facility_id=h.facility_id
       AND t.purpose_code=h.purpose_code AND t.id=h.task_id
     WHERE h.tenant_id=p_tenant_id AND h.facility_id=p_facility_id
       AND h.purpose_code=p_purpose_code AND h.id=p_handoff_id
       AND workflow.actor_can_access_instance(t.tenant_id,t.facility_id,t.purpose_code,t.workflow_instance_id)
  )
$function$;

CREATE OR REPLACE FUNCTION workflow.actor_can_access_sla_event(
  p_tenant_id uuid,p_facility_id uuid,p_purpose_code text,p_event_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $function$
  SELECT EXISTS (
    SELECT 1
      FROM workflow.task_sla_events e
     WHERE e.tenant_id=p_tenant_id AND e.facility_id=p_facility_id
       AND e.purpose_code=p_purpose_code AND e.id=p_event_id
       AND workflow.actor_can_access_instance(e.tenant_id,e.facility_id,e.purpose_code,e.workflow_instance_id)
  )
$function$;

REVOKE ALL ON FUNCTION workflow.actor_can_access_instance(uuid,uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION workflow.actor_can_access_task(uuid,uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION workflow.actor_can_access_handoff(uuid,uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION workflow.actor_can_access_sla_event(uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.actor_can_access_instance(uuid,uuid,text,uuid) TO medflow_app;
GRANT EXECUTE ON FUNCTION workflow.actor_can_access_task(uuid,uuid,text,uuid) TO medflow_app;
GRANT EXECUTE ON FUNCTION workflow.actor_can_access_handoff(uuid,uuid,text,uuid) TO medflow_app;
GRANT EXECUTE ON FUNCTION workflow.actor_can_access_sla_event(uuid,uuid,text,uuid) TO medflow_app;

CREATE POLICY workflow_tasks_patient_care_team_scope
  ON workflow.tasks AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id))
  WITH CHECK (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id));

CREATE POLICY workflow_task_transitions_patient_care_team_scope
  ON workflow.task_transitions AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_task(tenant_id,facility_id,purpose_code,task_id))
  WITH CHECK (workflow.actor_can_access_task(tenant_id,facility_id,purpose_code,task_id));

CREATE POLICY workflow_handoffs_patient_care_team_scope
  ON workflow.handoffs AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_task(tenant_id,facility_id,purpose_code,task_id))
  WITH CHECK (workflow.actor_can_access_task(tenant_id,facility_id,purpose_code,task_id));

CREATE POLICY workflow_handoff_transitions_patient_care_team_scope
  ON workflow.handoff_transitions AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_handoff(tenant_id,facility_id,purpose_code,handoff_id))
  WITH CHECK (workflow.actor_can_access_handoff(tenant_id,facility_id,purpose_code,handoff_id));

CREATE POLICY workflow_safety_evaluations_patient_care_team_scope
  ON workflow.safety_evaluations AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id))
  WITH CHECK (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id));

CREATE POLICY workflow_stage_transitions_patient_care_team_scope
  ON workflow.stage_transitions AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id))
  WITH CHECK (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id));

CREATE POLICY workflow_task_evidence_patient_care_team_scope
  ON workflow.task_evidence AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_task(tenant_id,facility_id,purpose_code,task_id))
  WITH CHECK (workflow.actor_can_access_task(tenant_id,facility_id,purpose_code,task_id));

CREATE POLICY workflow_task_sla_events_patient_care_team_scope
  ON workflow.task_sla_events AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id))
  WITH CHECK (workflow.actor_can_access_instance(tenant_id,facility_id,purpose_code,workflow_instance_id));

CREATE POLICY workflow_task_sla_event_transitions_patient_care_team_scope
  ON workflow.task_sla_event_transitions AS RESTRICTIVE FOR ALL TO medflow_app
  USING (workflow.actor_can_access_sla_event(tenant_id,facility_id,purpose_code,event_id))
  WITH CHECK (workflow.actor_can_access_sla_event(tenant_id,facility_id,purpose_code,event_id));
