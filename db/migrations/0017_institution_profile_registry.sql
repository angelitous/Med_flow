-- Versioned institution configuration with two-person approval and RLS.
-- Profile activation changes registry state only; it does not enable adapters or workflows.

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
    'organization.profile.activate'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task',
    'workflow_stage_transition', 'workflow_safety_evaluation',
    'workflow_task_evidence', 'workflow_handoff', 'workflow_task_sla_event',
    'institution_profile'
  ));

CREATE TABLE organization.institution_profiles (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  profile_key text NOT NULL CHECK (profile_key ~ '^[a-z0-9][a-z0-9-]{2,63}$'),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  active_version integer,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, profile_key),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (active_version IS NULL OR active_version BETWEEN 1 AND current_version)
);

CREATE TABLE organization.institution_profile_revisions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  profile_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  schema_version text NOT NULL CHECK (schema_version = 'medflow.institution-profile.v1'),
  profile_json jsonb NOT NULL CHECK (jsonb_typeof(profile_json) = 'object'),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'active', 'superseded')),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  activated_by_issuer text,
  activated_by_subject text,
  activated_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, profile_id, version),
  FOREIGN KEY (tenant_id, facility_id, profile_id)
    REFERENCES organization.institution_profiles(tenant_id, facility_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (approved_by_issuer, approved_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (activated_by_issuer, activated_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (status = 'draft' AND approved_by_issuer IS NULL AND approved_by_subject IS NULL
      AND approved_at IS NULL AND activated_by_issuer IS NULL
      AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status = 'approved' AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL
      AND approved_at IS NOT NULL AND activated_by_issuer IS NULL
      AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status IN ('active', 'superseded') AND approved_by_issuer IS NOT NULL
      AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL
      AND activated_by_issuer IS NOT NULL AND activated_by_subject IS NOT NULL
      AND activated_at IS NOT NULL)
  )
);

ALTER TABLE organization.institution_profiles
  ADD CONSTRAINT institution_profile_active_revision_fk
  FOREIGN KEY (tenant_id, facility_id, id, active_version)
  REFERENCES organization.institution_profile_revisions(tenant_id, facility_id, profile_id, version)
  DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX institution_profile_one_draft_per_profile
  ON organization.institution_profile_revisions(tenant_id, facility_id, profile_id)
  WHERE status = 'draft';
CREATE UNIQUE INDEX institution_profile_one_active_revision
  ON organization.institution_profile_revisions(tenant_id, facility_id, profile_id)
  WHERE status = 'active';
CREATE INDEX institution_profile_revision_history
  ON organization.institution_profile_revisions(tenant_id, facility_id, profile_id, version DESC);

CREATE TABLE organization.institution_profile_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL,
  version integer NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('draft', 'approved', 'active', 'superseded')),
  to_status text NOT NULL CHECK (to_status IN ('draft', 'approved', 'active', 'superseded')),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN (
    'profile_created', 'revision_created', 'independent_approval', 'profile_activated', 'previous_version_superseded'
  )),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, profile_id, version)
    REFERENCES organization.institution_profile_revisions(tenant_id, facility_id, profile_id, version),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);
CREATE INDEX institution_profile_transition_history
  ON organization.institution_profile_transitions(tenant_id, facility_id, profile_id, version, occurred_at, id);

CREATE TABLE organization.institution_profile_idempotency (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  operation_code text NOT NULL CHECK (operation_code IN ('create', 'revise', 'approve', 'activate')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, actor_issuer, actor_subject, operation_code, idempotency_key),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (actor_issuer, actor_subject) REFERENCES identity.principals(issuer, subject)
);

ALTER TABLE organization.institution_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization.institution_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE organization.institution_profile_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization.institution_profile_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE organization.institution_profile_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization.institution_profile_transitions FORCE ROW LEVEL SECURITY;
ALTER TABLE organization.institution_profile_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization.institution_profile_idempotency FORCE ROW LEVEL SECURITY;

CREATE POLICY institution_profile_select ON organization.institution_profiles
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'organization.profile.read', 'organization.profile.create',
      'organization.profile.revise', 'organization.profile.approve',
      'organization.profile.activate'
    )
  );

CREATE POLICY institution_profile_insert ON organization.institution_profiles
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'organization.profile.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_version = 1 AND active_version IS NULL
  );

CREATE POLICY institution_profile_update ON organization.institution_profiles
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'organization.profile.revise', 'organization.profile.approve',
      'organization.profile.activate'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
  );

CREATE POLICY institution_profile_revision_select ON organization.institution_profile_revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'organization.profile.read', 'organization.profile.create',
      'organization.profile.revise', 'organization.profile.approve',
      'organization.profile.activate'
    )
  );

CREATE POLICY institution_profile_revision_insert ON organization.institution_profile_revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'organization.profile.create', 'organization.profile.revise'
    )
    AND status = 'draft'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND record_version = 1
  );

CREATE POLICY institution_profile_revision_approve ON organization.institution_profile_revisions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'organization.profile.approve'
    AND status = 'draft'
    AND (created_by_issuer <> current_setting('medflow.actor_issuer', true)
      OR created_by_subject <> current_setting('medflow.actor_subject', true))
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'organization.profile.approve'
    AND status = 'approved'
    AND approved_by_issuer = current_setting('medflow.actor_issuer', true)
    AND approved_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY institution_profile_revision_activate ON organization.institution_profile_revisions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'organization.profile.activate'
    AND status IN ('approved', 'active')
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'organization.profile.activate'
    AND status IN ('active', 'superseded')
  );

CREATE POLICY institution_profile_transition_select ON organization.institution_profile_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'organization.profile.read', 'organization.profile.create',
      'organization.profile.revise', 'organization.profile.approve',
      'organization.profile.activate'
    )
  );

CREATE POLICY institution_profile_transition_insert ON organization.institution_profile_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'organization.profile.create', 'organization.profile.revise',
      'organization.profile.approve', 'organization.profile.activate'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY institution_profile_idempotency_select ON organization.institution_profile_idempotency
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND operation_code = CASE current_setting('medflow.permission_code', true)
      WHEN 'organization.profile.create' THEN 'create'
      WHEN 'organization.profile.revise' THEN 'revise'
      WHEN 'organization.profile.approve' THEN 'approve'
      WHEN 'organization.profile.activate' THEN 'activate'
      ELSE ''
    END
  );

CREATE POLICY institution_profile_idempotency_insert ON organization.institution_profile_idempotency
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND operation_code = CASE current_setting('medflow.permission_code', true)
      WHEN 'organization.profile.create' THEN 'create'
      WHEN 'organization.profile.revise' THEN 'revise'
      WHEN 'organization.profile.approve' THEN 'approve'
      WHEN 'organization.profile.activate' THEN 'activate'
      ELSE ''
    END
  );

CREATE POLICY institution_profile_idempotency_update ON organization.institution_profile_idempotency
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND operation_code = CASE current_setting('medflow.permission_code', true)
      WHEN 'organization.profile.create' THEN 'create'
      WHEN 'organization.profile.revise' THEN 'revise'
      WHEN 'organization.profile.approve' THEN 'approve'
      WHEN 'organization.profile.activate' THEN 'activate'
      ELSE ''
    END
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION organization.guard_institution_profile_parent_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.profile_key IS DISTINCT FROM OLD.profile_key
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'institution profile identity is immutable' USING ERRCODE = '42501';
  END IF;
  IF NEW.current_version IS DISTINCT FROM OLD.current_version THEN
    IF permission NOT IN ('organization.profile.revise')
       OR NEW.current_version <> OLD.current_version + 1
       OR NEW.active_version IS DISTINCT FROM OLD.active_version THEN
      RAISE EXCEPTION 'profile version can only advance through a revision command' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.active_version IS DISTINCT FROM OLD.active_version THEN
    IF permission <> 'organization.profile.activate'
       OR NEW.current_version IS DISTINCT FROM OLD.current_version THEN
      RAISE EXCEPTION 'active profile pointer requires activation permission' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'profile parent update contains no valid state transition' USING ERRCODE = '42501';
  END IF;
  IF NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'profile updated_at cannot move backwards' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER institution_profile_parent_update_guard
  BEFORE UPDATE ON organization.institution_profiles
  FOR EACH ROW EXECUTE FUNCTION organization.guard_institution_profile_parent_update();

CREATE OR REPLACE FUNCTION organization.guard_institution_profile_revision_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.schema_version IS DISTINCT FROM OLD.schema_version
     OR NEW.profile_json IS DISTINCT FROM OLD.profile_json
     OR NEW.content_sha256 IS DISTINCT FROM OLD.content_sha256
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'institution profile revision content is immutable' USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'approved' THEN
    IF permission <> 'organization.profile.approve'
       OR actor_issuer = OLD.created_by_issuer AND actor_subject = OLD.created_by_subject
       OR NEW.approved_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.approved_by_subject IS DISTINCT FROM actor_subject
       OR NEW.approved_at IS NULL
       OR NEW.activated_by_issuer IS NOT NULL OR NEW.activated_by_subject IS NOT NULL
       OR NEW.activated_at IS NOT NULL THEN
      RAISE EXCEPTION 'profile approval requires a different authorized reviewer' USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'approved' AND NEW.status = 'active' THEN
    IF permission <> 'organization.profile.activate'
       OR NEW.approved_by_issuer IS DISTINCT FROM OLD.approved_by_issuer
       OR NEW.approved_by_subject IS DISTINCT FROM OLD.approved_by_subject
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.activated_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.activated_by_subject IS DISTINCT FROM actor_subject
       OR NEW.activated_at IS NULL THEN
      RAISE EXCEPTION 'profile activation requires explicit activation permission' USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'active' AND NEW.status = 'superseded' THEN
    IF permission <> 'organization.profile.activate'
       OR NEW.approved_by_issuer IS DISTINCT FROM OLD.approved_by_issuer
       OR NEW.approved_by_subject IS DISTINCT FROM OLD.approved_by_subject
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.activated_by_issuer IS DISTINCT FROM OLD.activated_by_issuer
       OR NEW.activated_by_subject IS DISTINCT FROM OLD.activated_by_subject
       OR NEW.activated_at IS DISTINCT FROM OLD.activated_at THEN
      RAISE EXCEPTION 'active profile can only be superseded by a new approved activation' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid institution profile revision transition' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER institution_profile_revision_update_guard
  BEFORE UPDATE ON organization.institution_profile_revisions
  FOR EACH ROW EXECUTE FUNCTION organization.guard_institution_profile_revision_update();

GRANT USAGE ON SCHEMA organization TO medflow_app;
GRANT SELECT ON organization.institution_profiles,
  organization.institution_profile_revisions,
  organization.institution_profile_transitions TO medflow_app;
GRANT INSERT ON organization.institution_profiles,
  organization.institution_profile_revisions,
  organization.institution_profile_transitions,
  organization.institution_profile_idempotency TO medflow_app;
GRANT UPDATE (current_version, updated_at, active_version)
  ON organization.institution_profiles TO medflow_app;
GRANT UPDATE (
  status, approved_by_issuer, approved_by_subject, approved_at,
  activated_by_issuer, activated_by_subject, activated_at,
  record_version, updated_at
) ON organization.institution_profile_revisions TO medflow_app;
GRANT SELECT ON organization.institution_profile_idempotency TO medflow_app;
GRANT UPDATE (response_payload) ON organization.institution_profile_idempotency TO medflow_app;
