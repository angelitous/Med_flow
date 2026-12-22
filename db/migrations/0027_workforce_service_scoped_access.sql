-- Workforce identity and service-scoped authorization foundation.
-- Workforce assignments constrain existing institution-approved role bindings; they never grant roles.

ALTER TABLE identity.role_permission_grants DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants ADD CONSTRAINT role_permission_grants_permission_code_check CHECK (permission_code IN (
'patient.read','patient.create','encounter.read','encounter.create','encounter.update','bed.read','bed.assign',
'patient.identity.match','patient.identity.adjudicate','capture.import.create','capture.import.read','capture.import.review',
'capture.media.create','capture.media.read','capture.media.review','capture.media.delete','capture.media.reconcile','capture.media.retention',
'workflow.definition.read','workflow.instance.start','workflow.instance.read','workflow.task.read','workflow.task.claim','workflow.task.update',
'workflow.task.escalate','workflow.stage.advance','workflow.handoff.create','workflow.handoff.read','workflow.handoff.respond','workflow.handoff.cancel','workflow.sla.process',
'organization.profile.read','organization.profile.create','organization.profile.revise','organization.profile.approve','organization.profile.activate','organization.commissioning.read',
'organization.services.read','organization.services.create','organization.services.approve','organization.services.activate',
'workforce.self.read','workforce.assignment.read','workforce.assignment.create','workforce.assignment.approve','workforce.assignment.suspend',
'piset.read','piset.aggregate.import','piset.alert.review',
'operations.maintenance.asset.read','operations.maintenance.asset.create','operations.maintenance.request.read','operations.maintenance.request.create','operations.maintenance.request.verify'
));

ALTER TABLE audit.access_events DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events ADD CONSTRAINT access_events_resource_type_check CHECK (resource_type IN (
'patient','encounter','authorization','bed','bed_assignment','capture_import','capture_media_object','identity_match_case',
'workflow_definition','workflow_instance','workflow_task','workflow_stage_transition','workflow_safety_evaluation',
'workflow_task_evidence','workflow_handoff','workflow_task_sla_event','institution_profile','commissioning_preflight',
'piset_import_batch','piset_alert','piset_operational_capacity','maintenance_asset','maintenance_request',
'hospital_service','workforce_assignment'
));

CREATE TABLE organization.hospital_services (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  service_code text NOT NULL CHECK (service_code ~ '^[A-Z][A-Z0-9_]{1,63}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 160),
  service_type text NOT NULL CHECK (service_type IN ('clinical','diagnostic','therapeutic','administrative','operational','governance','research','digital')),
  parent_service_id uuid,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','active','suspended','retired')),
  definition_version integer NOT NULL DEFAULT 1 CHECK (definition_version >= 1),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  activated_by_issuer text,
  activated_by_subject text,
  activated_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  UNIQUE (tenant_id,facility_id,service_code),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (tenant_id,facility_id,parent_service_id) REFERENCES organization.hospital_services(tenant_id,facility_id,id),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (approved_by_issuer,approved_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (activated_by_issuer,activated_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (
    (status='draft' AND approved_by_issuer IS NULL AND approved_by_subject IS NULL AND approved_at IS NULL AND activated_by_issuer IS NULL AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status='approved' AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL AND activated_by_issuer IS NULL AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status IN ('active','suspended','retired') AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL AND activated_by_issuer IS NOT NULL AND activated_by_subject IS NOT NULL AND activated_at IS NOT NULL)
  )
);
CREATE INDEX hospital_services_facility_status_idx ON organization.hospital_services(tenant_id,facility_id,status,service_code);

CREATE TABLE identity.workforce_assignments (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  issuer text NOT NULL,
  subject text NOT NULL,
  service_id uuid NOT NULL,
  display_name text CHECK (display_name IS NULL OR length(trim(display_name)) BETWEEN 2 AND 160),
  workforce_role_code text NOT NULL CHECK (workforce_role_code IN ('medical_intern','resident','attending_physician','nurse','nursing_supervisor','porter','laboratory_professional','imaging_professional','pharmacist','patient_access','social_worker','operations_coordinator')),
  authorization_role_code text NOT NULL CHECK (authorization_role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  job_title text CHECK (job_title IS NULL OR length(trim(job_title)) BETWEEN 2 AND 160),
  credential_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(credential_refs)='array' AND jsonb_array_length(credential_refs)<=20),
  supervisor_issuer text,
  supervisor_subject text,
  source_code text NOT NULL DEFAULT 'manual' CHECK (source_code IN ('manual','hr_sync','scim')),
  status text NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval','active','suspended','ended')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  suspended_by_issuer text,
  suspended_by_subject text,
  suspended_at timestamptz,
  suspension_reason_code text CHECK (suspension_reason_code IS NULL OR suspension_reason_code IN ('reassignment','employment_change','credential_expired','security_review','administrative_hold','other')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version>=1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  UNIQUE (tenant_id,facility_id,issuer,subject,service_id,authorization_role_code,valid_from),
  FOREIGN KEY (tenant_id,facility_id,service_id) REFERENCES organization.hospital_services(tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,facility_id,issuer,subject) REFERENCES identity.facility_memberships(tenant_id,facility_id,issuer,subject),
  FOREIGN KEY (tenant_id,facility_id,issuer,subject,authorization_role_code) REFERENCES identity.role_bindings(tenant_id,facility_id,issuer,subject,role_code),
  FOREIGN KEY (supervisor_issuer,supervisor_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (approved_by_issuer,approved_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (suspended_by_issuer,suspended_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (valid_until IS NULL OR valid_until>valid_from),
  CHECK (workforce_role_code NOT IN ('medical_intern','resident') OR (supervisor_issuer IS NOT NULL AND supervisor_subject IS NOT NULL AND jsonb_array_length(credential_refs)>0)),
  CHECK ((status='pending_approval' AND approved_by_issuer IS NULL AND approved_by_subject IS NULL AND approved_at IS NULL)
    OR (status IN ('active','suspended','ended') AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL)),
  CHECK ((status='suspended' AND suspended_by_issuer IS NOT NULL AND suspended_by_subject IS NOT NULL AND suspended_at IS NOT NULL AND suspension_reason_code IS NOT NULL)
    OR (status<>'suspended' AND suspended_by_issuer IS NULL AND suspended_by_subject IS NULL AND suspended_at IS NULL AND suspension_reason_code IS NULL))
);
CREATE INDEX workforce_assignment_actor_active_idx ON identity.workforce_assignments(tenant_id,facility_id,issuer,subject,status,valid_from,valid_until);
CREATE INDEX workforce_assignment_service_active_idx ON identity.workforce_assignments(tenant_id,facility_id,service_id,status,valid_from,valid_until);

CREATE TABLE identity.workforce_command_idempotency (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  command_type text NOT NULL CHECK (command_type IN ('organization.services.create','organization.services.approve','organization.services.activate','workforce.assignment.create','workforce.assignment.approve','workforce.assignment.suspend')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 16 AND 128),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,actor_issuer,actor_subject,command_type,idempotency_key),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (actor_issuer,actor_subject) REFERENCES identity.principals(issuer,subject)
);

ALTER TABLE organization.hospital_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization.hospital_services FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_command_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_command_idempotency FORCE ROW LEVEL SECURITY;

CREATE POLICY hospital_services_context_select ON organization.hospital_services FOR SELECT TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL OR id=NULLIF(current_setting('medflow.service_id',true),'')::uuid));
CREATE POLICY hospital_services_draft_insert ON organization.hospital_services FOR INSERT TO medflow_app
 WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='organization.services.create' AND status='draft'
 AND created_by_issuer=current_setting('medflow.actor_issuer',true) AND created_by_subject=current_setting('medflow.actor_subject',true));
CREATE POLICY hospital_services_independent_approval ON organization.hospital_services FOR UPDATE TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL OR id=NULLIF(current_setting('medflow.service_id',true),'')::uuid)
 AND current_setting('medflow.permission_code',true)='organization.services.approve' AND status='draft'
 AND (created_by_issuer<>current_setting('medflow.actor_issuer',true) OR created_by_subject<>current_setting('medflow.actor_subject',true)))
 WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='organization.services.approve' AND status='approved'
 AND approved_by_issuer=current_setting('medflow.actor_issuer',true) AND approved_by_subject=current_setting('medflow.actor_subject',true));
CREATE POLICY hospital_services_activation ON organization.hospital_services FOR UPDATE TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL OR id=NULLIF(current_setting('medflow.service_id',true),'')::uuid)
 AND current_setting('medflow.permission_code',true)='organization.services.activate' AND status='approved'
 AND (created_by_issuer<>current_setting('medflow.actor_issuer',true) OR created_by_subject<>current_setting('medflow.actor_subject',true)))
 WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='organization.services.activate' AND status='active'
 AND activated_by_issuer=current_setting('medflow.actor_issuer',true) AND activated_by_subject=current_setting('medflow.actor_subject',true));

CREATE POLICY workforce_assignment_scoped_select ON identity.workforce_assignments FOR SELECT TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND ((issuer=current_setting('medflow.actor_issuer',true) AND subject=current_setting('medflow.actor_subject',true))
 OR current_setting('medflow.permission_code',true) IN ('workforce.assignment.read','workforce.assignment.create','workforce.assignment.approve','workforce.assignment.suspend'))
 AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid));
CREATE POLICY workforce_assignment_pending_insert ON identity.workforce_assignments FOR INSERT TO medflow_app
 WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid)
 AND current_setting('medflow.permission_code',true)='workforce.assignment.create' AND status='pending_approval'
 AND created_by_issuer=current_setting('medflow.actor_issuer',true) AND created_by_subject=current_setting('medflow.actor_subject',true)
 AND approved_by_issuer IS NULL AND approved_by_subject IS NULL);
CREATE POLICY workforce_assignment_independent_approval ON identity.workforce_assignments FOR UPDATE TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid)
 AND current_setting('medflow.permission_code',true)='workforce.assignment.approve' AND status='pending_approval'
 AND (created_by_issuer<>current_setting('medflow.actor_issuer',true) OR created_by_subject<>current_setting('medflow.actor_subject',true)))
 WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.assignment.approve' AND status='active'
 AND approved_by_issuer=current_setting('medflow.actor_issuer',true) AND approved_by_subject=current_setting('medflow.actor_subject',true));
CREATE POLICY workforce_assignment_suspend ON identity.workforce_assignments FOR UPDATE TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid)
 AND current_setting('medflow.permission_code',true)='workforce.assignment.suspend' AND status='active')
 WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.assignment.suspend' AND status='suspended'
 AND suspended_by_issuer=current_setting('medflow.actor_issuer',true) AND suspended_by_subject=current_setting('medflow.actor_subject',true));
CREATE POLICY workforce_command_idempotency_actor_scope ON identity.workforce_command_idempotency FOR ALL TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND actor_issuer=current_setting('medflow.actor_issuer',true) AND actor_subject=current_setting('medflow.actor_subject',true)
 AND command_type=current_setting('medflow.permission_code',true))
 WITH CHECK (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND actor_issuer=current_setting('medflow.actor_issuer',true) AND actor_subject=current_setting('medflow.actor_subject',true)
 AND command_type=current_setting('medflow.permission_code',true));

-- Directory readers can validate a target's existing facility membership and role binding.
CREATE POLICY workforce_directory_membership_read ON identity.facility_memberships FOR SELECT TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true) IN ('workforce.assignment.create','workforce.assignment.approve','workforce.assignment.read','workforce.assignment.suspend'));
CREATE POLICY workforce_directory_role_binding_read ON identity.role_bindings FOR SELECT TO medflow_app
 USING (tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true) IN ('workforce.assignment.create','workforce.assignment.approve','workforce.assignment.read','workforce.assignment.suspend'));
CREATE POLICY workforce_directory_principal_read ON identity.principals FOR SELECT TO medflow_app
 USING ((issuer=current_setting('medflow.actor_issuer',true) AND subject=current_setting('medflow.actor_subject',true))
 OR (current_setting('medflow.permission_code',true) IN ('workforce.assignment.create','workforce.assignment.approve','workforce.assignment.read','workforce.assignment.suspend')
 AND EXISTS (SELECT 1 FROM identity.facility_memberships fm
   WHERE fm.tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
   AND fm.facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
   AND fm.issuer=principals.issuer AND fm.subject=principals.subject AND fm.status='active')));

GRANT USAGE ON SCHEMA organization,identity TO medflow_app;
GRANT SELECT,INSERT ON organization.hospital_services TO medflow_app;
GRANT UPDATE (status,approved_by_issuer,approved_by_subject,approved_at,activated_by_issuer,activated_by_subject,activated_at,record_version,updated_at) ON organization.hospital_services TO medflow_app;
GRANT SELECT,INSERT ON identity.workforce_assignments TO medflow_app;
GRANT UPDATE (status,approved_by_issuer,approved_by_subject,approved_at,suspended_by_issuer,suspended_by_subject,suspended_at,suspension_reason_code,record_version,updated_at) ON identity.workforce_assignments TO medflow_app;
GRANT SELECT,INSERT,UPDATE ON identity.workforce_command_idempotency TO medflow_app;
