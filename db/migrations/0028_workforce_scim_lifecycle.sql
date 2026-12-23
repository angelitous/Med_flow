-- Workforce lifecycle observations from institution-controlled HR/SCIM sources.
-- These records never provision principals, memberships, roles or permission grants.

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
'workforce.lifecycle.read','workforce.lifecycle.review','workforce.lifecycle.reinstate',
'piset.read','piset.aggregate.import','piset.alert.review',
'operations.maintenance.asset.read','operations.maintenance.asset.create','operations.maintenance.request.read','operations.maintenance.request.create','operations.maintenance.request.verify'
));

ALTER TABLE audit.access_events DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events ADD CONSTRAINT access_events_resource_type_check CHECK (resource_type IN (
'patient','encounter','authorization','bed','bed_assignment','capture_import','capture_media_object','identity_match_case',
'workflow_definition','workflow_instance','workflow_task','workflow_stage_transition','workflow_safety_evaluation',
'workflow_task_evidence','workflow_handoff','workflow_task_sla_event','institution_profile','commissioning_preflight',
'piset_import_batch','piset_alert','piset_operational_capacity','maintenance_asset','maintenance_request',
'hospital_service','workforce_assignment','workforce_lifecycle_profile','workforce_access_block','workforce_identity_link'
));

CREATE TABLE identity.workforce_lifecycle_profiles (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  connector_id text NOT NULL CHECK (connector_id ~ '^[a-z][a-z0-9_-]{2,63}$'),
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 256),
  user_name text NOT NULL CHECK (length(trim(user_name)) BETWEEN 1 AND 256),
  display_name text CHECK (display_name IS NULL OR length(trim(display_name)) BETWEEN 1 AND 160),
  given_name text CHECK (given_name IS NULL OR length(trim(given_name)) BETWEEN 1 AND 100),
  family_name text CHECK (family_name IS NULL OR length(trim(family_name)) BETWEEN 1 AND 100),
  job_title text CHECK (job_title IS NULL OR length(trim(job_title)) BETWEEN 1 AND 160),
  department text CHECK (department IS NULL OR length(trim(department)) BETWEEN 1 AND 160),
  employment_active boolean NOT NULL DEFAULT true,
  source_version text CHECK (source_version IS NULL OR length(source_version) BETWEEN 1 AND 128),
  last_payload_sha256 text NOT NULL CHECK (last_payload_sha256 ~ '^[a-f0-9]{64}$'),
  last_request_sha256 text NOT NULL CHECK (last_request_sha256 ~ '^[a-f0-9]{64}$'),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  reviewed_version integer NOT NULL DEFAULT 0 CHECK (reviewed_version >= 0 AND reviewed_version <= record_version),
  reviewed_by_issuer text,
  reviewed_by_subject text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  UNIQUE (tenant_id,facility_id,connector_id,external_id),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (reviewed_by_issuer,reviewed_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (
    (reviewed_version=0 AND reviewed_by_issuer IS NULL AND reviewed_by_subject IS NULL AND reviewed_at IS NULL)
    OR
    (reviewed_version>0 AND reviewed_by_issuer IS NOT NULL AND reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL)
  )
);
CREATE INDEX workforce_lifecycle_profile_review_idx ON identity.workforce_lifecycle_profiles(tenant_id,facility_id,reviewed_version,record_version,employment_active,updated_at DESC);

CREATE TABLE identity.workforce_lifecycle_ingest_events (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  connector_id text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('create','patch','delete')),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  idempotency_key text CHECK (idempotency_key IS NULL OR length(idempotency_key) BETWEEN 16 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,facility_id,profile_id)
    REFERENCES identity.workforce_lifecycle_profiles(tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id)
);
CREATE UNIQUE INDEX workforce_lifecycle_event_idempotency_idx
  ON identity.workforce_lifecycle_ingest_events(tenant_id,facility_id,connector_id,idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX workforce_lifecycle_event_profile_idx
  ON identity.workforce_lifecycle_ingest_events(tenant_id,facility_id,profile_id,created_at DESC);

CREATE TABLE identity.workforce_external_identity_links (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  profile_id uuid NOT NULL,
  connector_id text NOT NULL,
  external_id text NOT NULL,
  issuer text NOT NULL,
  subject text NOT NULL,
  linked_by_issuer text NOT NULL,
  linked_by_subject text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,profile_id),
  UNIQUE (tenant_id,facility_id,connector_id,external_id),
  FOREIGN KEY (tenant_id,facility_id,profile_id)
    REFERENCES identity.workforce_lifecycle_profiles(tenant_id,facility_id,id),
  FOREIGN KEY (issuer,subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (tenant_id,facility_id,issuer,subject)
    REFERENCES identity.facility_memberships(tenant_id,facility_id,issuer,subject),
  FOREIGN KEY (linked_by_issuer,linked_by_subject)
    REFERENCES identity.principals(issuer,subject)
);

CREATE UNIQUE INDEX workforce_external_identity_one_profile_per_facility_idx
  ON identity.workforce_external_identity_links(tenant_id,facility_id,issuer,subject);

CREATE TABLE identity.workforce_access_blocks (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  issuer text NOT NULL,
  subject text NOT NULL,
  profile_id uuid NOT NULL,
  connector_id text NOT NULL,
  external_id text NOT NULL,
  reason_code text NOT NULL DEFAULT 'employment_inactive' CHECK (reason_code IN ('employment_inactive')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','cleared')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  blocked_at timestamptz NOT NULL DEFAULT now(),
  cleared_by_issuer text,
  cleared_by_subject text,
  cleared_at timestamptz,
  clearance_reason_code text CHECK (clearance_reason_code IS NULL OR clearance_reason_code IN ('rehire_verified','administrative_review')),
  PRIMARY KEY (tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,facility_id,profile_id)
    REFERENCES identity.workforce_lifecycle_profiles(tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (issuer,subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (cleared_by_issuer,cleared_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (
    (status='active' AND cleared_by_issuer IS NULL AND cleared_by_subject IS NULL AND cleared_at IS NULL AND clearance_reason_code IS NULL)
    OR
    (status='cleared' AND cleared_by_issuer IS NOT NULL AND cleared_by_subject IS NOT NULL AND cleared_at IS NOT NULL AND clearance_reason_code IS NOT NULL)
  )
);
CREATE UNIQUE INDEX workforce_access_block_one_active_idx
  ON identity.workforce_access_blocks(tenant_id,facility_id,issuer,subject) WHERE status='active';
CREATE INDEX workforce_access_block_actor_idx
  ON identity.workforce_access_blocks(tenant_id,facility_id,issuer,subject,status);

ALTER TABLE identity.workforce_lifecycle_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_lifecycle_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_lifecycle_ingest_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_lifecycle_ingest_events FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_external_identity_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_external_identity_links FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_access_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.workforce_access_blocks FORCE ROW LEVEL SECURITY;

CREATE POLICY workforce_lifecycle_profile_select ON identity.workforce_lifecycle_profiles FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (
   connector_id=NULLIF(current_setting('medflow.scim_connector_id',true),'')
   OR current_setting('medflow.permission_code',true) IN ('workforce.lifecycle.read','workforce.lifecycle.review','workforce.lifecycle.reinstate')
 )
);
CREATE POLICY workforce_lifecycle_profile_connector_insert ON identity.workforce_lifecycle_profiles FOR INSERT TO medflow_app
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND connector_id=current_setting('medflow.scim_connector_id',true)
 AND reviewed_version=0
);
CREATE POLICY workforce_lifecycle_profile_connector_update ON identity.workforce_lifecycle_profiles FOR UPDATE TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND connector_id=current_setting('medflow.scim_connector_id',true)
)
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND connector_id=current_setting('medflow.scim_connector_id',true)
);
CREATE POLICY workforce_lifecycle_profile_human_review ON identity.workforce_lifecycle_profiles FOR UPDATE TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.review'
)
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.review'
 AND reviewed_version=record_version
 AND reviewed_by_issuer=current_setting('medflow.actor_issuer',true)
 AND reviewed_by_subject=current_setting('medflow.actor_subject',true)
);

CREATE POLICY workforce_lifecycle_event_select ON identity.workforce_lifecycle_ingest_events FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (
   connector_id=current_setting('medflow.scim_connector_id',true)
   OR current_setting('medflow.permission_code',true) IN ('workforce.lifecycle.read','workforce.lifecycle.review')
 )
);
CREATE POLICY workforce_lifecycle_event_connector_insert ON identity.workforce_lifecycle_ingest_events FOR INSERT TO medflow_app
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND connector_id=current_setting('medflow.scim_connector_id',true)
);

CREATE POLICY workforce_external_link_select ON identity.workforce_external_identity_links FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (
   connector_id=current_setting('medflow.scim_connector_id',true)
   OR current_setting('medflow.permission_code',true) IN ('workforce.lifecycle.read','workforce.lifecycle.review','workforce.lifecycle.reinstate')
 )
);
CREATE POLICY workforce_external_link_human_insert ON identity.workforce_external_identity_links FOR INSERT TO medflow_app
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.review'
 AND linked_by_issuer=current_setting('medflow.actor_issuer',true)
 AND linked_by_subject=current_setting('medflow.actor_subject',true)
);

CREATE POLICY workforce_access_block_select ON identity.workforce_access_blocks FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND (
   connector_id=current_setting('medflow.scim_connector_id',true)
   OR (issuer=current_setting('medflow.actor_issuer',true) AND subject=current_setting('medflow.actor_subject',true))
   OR current_setting('medflow.permission_code',true) IN ('workforce.lifecycle.read','workforce.lifecycle.reinstate')
 )
);
CREATE POLICY workforce_access_block_connector_insert ON identity.workforce_access_blocks FOR INSERT TO medflow_app
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND connector_id=current_setting('medflow.scim_connector_id',true)
 AND reason_code='employment_inactive'
 AND status='active'
 AND EXISTS (
   SELECT 1 FROM identity.workforce_external_identity_links link
   JOIN identity.workforce_lifecycle_profiles profile
     ON profile.tenant_id=link.tenant_id AND profile.facility_id=link.facility_id AND profile.id=link.profile_id
   WHERE link.tenant_id=workforce_access_blocks.tenant_id
     AND link.facility_id=workforce_access_blocks.facility_id
     AND link.profile_id=workforce_access_blocks.profile_id
     AND link.connector_id=workforce_access_blocks.connector_id
     AND link.issuer=workforce_access_blocks.issuer
     AND link.subject=workforce_access_blocks.subject
     AND link.external_id=workforce_access_blocks.external_id
     AND profile.employment_active=false
 )
);
CREATE POLICY workforce_access_block_review_insert ON identity.workforce_access_blocks FOR INSERT TO medflow_app
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.review'
 AND reason_code='employment_inactive'
 AND status='active'
 AND EXISTS (
   SELECT 1 FROM identity.workforce_lifecycle_profiles profile
   JOIN identity.workforce_external_identity_links link
     ON link.tenant_id=profile.tenant_id AND link.facility_id=profile.facility_id AND link.profile_id=profile.id
   WHERE profile.tenant_id=workforce_access_blocks.tenant_id
     AND profile.facility_id=workforce_access_blocks.facility_id
     AND profile.id=workforce_access_blocks.profile_id
     AND profile.employment_active=false
     AND link.issuer=workforce_access_blocks.issuer
     AND link.subject=workforce_access_blocks.subject
     AND link.connector_id=workforce_access_blocks.connector_id
     AND link.external_id=workforce_access_blocks.external_id
 )
);
CREATE POLICY workforce_access_block_human_reinstate ON identity.workforce_access_blocks FOR UPDATE TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.reinstate'
 AND status='active'
)
WITH CHECK (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.reinstate'
 AND status='cleared'
 AND cleared_by_issuer=current_setting('medflow.actor_issuer',true)
 AND cleared_by_subject=current_setting('medflow.actor_subject',true)
 AND EXISTS (
   SELECT 1 FROM identity.workforce_lifecycle_profiles profile
   JOIN identity.workforce_external_identity_links link
     ON link.tenant_id=profile.tenant_id AND link.facility_id=profile.facility_id AND link.profile_id=profile.id
   WHERE profile.tenant_id=workforce_access_blocks.tenant_id
     AND profile.facility_id=workforce_access_blocks.facility_id
     AND profile.id=workforce_access_blocks.profile_id
     AND profile.employment_active=true
     AND profile.reviewed_version=profile.record_version
     AND link.issuer=workforce_access_blocks.issuer
     AND link.subject=workforce_access_blocks.subject
     AND NOT (
       link.linked_by_issuer=current_setting('medflow.actor_issuer',true)
       AND link.linked_by_subject=current_setting('medflow.actor_subject',true)
     )
     AND NOT (
       profile.reviewed_by_issuer=current_setting('medflow.actor_issuer',true)
       AND profile.reviewed_by_subject=current_setting('medflow.actor_subject',true)
     )
 )
 AND NOT EXISTS (
   SELECT 1 FROM identity.role_bindings rb
   WHERE rb.tenant_id=workforce_access_blocks.tenant_id
     AND rb.facility_id=workforce_access_blocks.facility_id
     AND rb.issuer=workforce_access_blocks.issuer
     AND rb.subject=workforce_access_blocks.subject
     AND rb.status='active' AND rb.valid_from<=now()
     AND (rb.valid_until IS NULL OR rb.valid_until>now())
 )
 AND NOT EXISTS (
   SELECT 1 FROM identity.workforce_assignments assignment
   WHERE assignment.tenant_id=workforce_access_blocks.tenant_id
     AND assignment.facility_id=workforce_access_blocks.facility_id
     AND assignment.issuer=workforce_access_blocks.issuer
     AND assignment.subject=workforce_access_blocks.subject
     AND assignment.status='active' AND assignment.valid_from<=now()
     AND (assignment.valid_until IS NULL OR assignment.valid_until>now())
 )
);

CREATE POLICY workforce_lifecycle_principal_read ON identity.principals FOR SELECT TO medflow_app
USING (
 (issuer=current_setting('medflow.actor_issuer',true) AND subject=current_setting('medflow.actor_subject',true))
 OR current_setting('medflow.permission_code',true) IN ('workforce.lifecycle.review','workforce.lifecycle.reinstate')
);
CREATE POLICY workforce_lifecycle_membership_read ON identity.facility_memberships FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true) IN ('workforce.lifecycle.review','workforce.lifecycle.reinstate')
);
CREATE POLICY workforce_lifecycle_tenant_membership_read ON identity.tenant_memberships FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true) IN ('workforce.lifecycle.review','workforce.lifecycle.reinstate')
);
CREATE POLICY workforce_lifecycle_role_binding_read ON identity.role_bindings FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.reinstate'
);
CREATE POLICY workforce_lifecycle_assignment_read ON identity.workforce_assignments FOR SELECT TO medflow_app
USING (
 tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
 AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
 AND current_setting('medflow.permission_code',true)='workforce.lifecycle.reinstate'
);

GRANT USAGE ON SCHEMA identity TO medflow_app;
GRANT SELECT,INSERT ON identity.workforce_lifecycle_profiles TO medflow_app;
GRANT SELECT,INSERT ON identity.workforce_lifecycle_ingest_events TO medflow_app;
GRANT SELECT,INSERT ON identity.workforce_external_identity_links TO medflow_app;
GRANT SELECT,INSERT ON identity.workforce_access_blocks TO medflow_app;
GRANT UPDATE (user_name,display_name,given_name,family_name,job_title,department,employment_active,source_version,last_payload_sha256,last_request_sha256,record_version,updated_at)
  ON identity.workforce_lifecycle_profiles TO medflow_app;
GRANT UPDATE (reviewed_version,reviewed_by_issuer,reviewed_by_subject,reviewed_at,updated_at)
  ON identity.workforce_lifecycle_profiles TO medflow_app;
GRANT UPDATE (status,record_version,cleared_by_issuer,cleared_by_subject,cleared_at,clearance_reason_code)
  ON identity.workforce_access_blocks TO medflow_app;
GRANT SELECT ON identity.role_bindings,identity.tenant_memberships,identity.facility_memberships,identity.principals,identity.workforce_assignments TO medflow_app;

