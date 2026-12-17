-- MEDFLOW Capture: persisted, synthetic-only intake candidates with facility/purpose RLS.
-- This migration does not create or update clinical demographics or approved records.

CREATE SCHEMA IF NOT EXISTS capture;

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code IN (
    'patient.read', 'patient.create', 'encounter.read', 'encounter.create',
    'encounter.update', 'bed.read', 'bed.assign',
    'capture.import.create', 'capture.import.read', 'capture.import.review'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN (
    'patient.create', 'encounter.create', 'encounter.update', 'bed.assign',
    'capture.import.create', 'capture.import.review'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_candidate'
  ));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN ('patient', 'encounter', 'capture_import'));

CREATE TABLE capture.intake_imports (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid,
  purpose_code text NOT NULL CHECK (purpose_code IN (
    'treatment', 'payment', 'operations', 'quality', 'research'
  )),
  source_system text NOT NULL CHECK (source_system ~ '^DEMO-[A-Z0-9-]{1,32}$'),
  source_record_id text NOT NULL CHECK (source_record_id ~ '^SRC-DEMO-[A-Z0-9-]{1,48}$'),
  source_record_version text NOT NULL CHECK (source_record_version ~ '^v?[0-9]{1,3}([.][0-9]{1,3}){0,2}$'),
  source_observed_at timestamptz NOT NULL,
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only = true),
  review_state text NOT NULL DEFAULT 'pending_human_review'
    CHECK (review_state IN ('pending_human_review', 'partially_reviewed', 'reviewed')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patient_administration.patients(tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (tenant_id, facility_id, encounter_id)
    REFERENCES patient_administration.encounters(tenant_id, facility_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE capture.intake_candidates (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  import_id uuid NOT NULL,
  field_key text NOT NULL CHECK (field_key IN ('name', 'age', 'sex', 'encounter', 'service')),
  candidate_value jsonb NOT NULL CHECK (
    jsonb_typeof(candidate_value) IN ('string', 'number')
  ),
  source_system text NOT NULL CHECK (source_system ~ '^DEMO-[A-Z0-9-]{1,32}$'),
  source_record_id text NOT NULL CHECK (source_record_id ~ '^SRC-DEMO-[A-Z0-9-]{1,48}$'),
  source_record_version text NOT NULL CHECK (source_record_version ~ '^v?[0-9]{1,3}([.][0-9]{1,3}){0,2}$'),
  source_observed_at timestamptz NOT NULL,
  comparison_status text NOT NULL DEFAULT 'not_compared'
    CHECK (comparison_status IN ('not_compared', 'match', 'discrepancy')),
  review_status text NOT NULL DEFAULT 'candidate'
    CHECK (review_status IN ('candidate', 'accepted', 'rejected')),
  reviewed_by_issuer text,
  reviewed_by_subject text,
  reviewed_at timestamptz,
  PRIMARY KEY (tenant_id, facility_id, import_id, field_key),
  FOREIGN KEY (tenant_id, facility_id, import_id)
    REFERENCES capture.intake_imports(tenant_id, facility_id, id),
  FOREIGN KEY (reviewed_by_issuer, reviewed_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (review_status = 'candidate' AND reviewed_by_issuer IS NULL AND reviewed_by_subject IS NULL AND reviewed_at IS NULL)
    OR
    (review_status IN ('accepted', 'rejected') AND reviewed_by_issuer IS NOT NULL
      AND reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  CHECK (
    CASE field_key
      WHEN 'name' THEN jsonb_typeof(candidate_value) = 'string'
        AND candidate_value #>> '{}' ~ '^Paciente DEMO-[A-Z0-9-]{1,24}

CREATE INDEX intake_imports_patient_history_idx
  ON capture.intake_imports(tenant_id, facility_id, patient_id, created_at DESC);
CREATE INDEX intake_candidates_review_idx
  ON capture.intake_candidates(tenant_id, facility_id, import_id, review_status);

ALTER TABLE capture.intake_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates FORCE ROW LEVEL SECURITY;

CREATE POLICY intake_import_select_context ON capture.intake_imports
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_insert_context ON capture.intake_imports
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND synthetic_only = true
    AND review_state = 'pending_human_review'
    AND record_version = 1
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_update_review ON capture.intake_imports
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
  );

CREATE POLICY intake_candidate_select_context ON capture.intake_candidates
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
    )
  );

CREATE POLICY intake_candidate_insert_context ON capture.intake_candidates
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND review_status = 'candidate'
    AND comparison_status = 'not_compared'
    AND reviewed_by_issuer IS NULL
    AND reviewed_by_subject IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
        AND i.created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND i.created_by_subject = current_setting('medflow.actor_subject', true)
        AND i.review_state = 'pending_human_review'
    )
  );

CREATE POLICY intake_candidate_update_review ON capture.intake_candidates
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status = 'candidate'
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status IN ('accepted', 'rejected')
    AND reviewed_by_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewed_by_subject = current_setting('medflow.actor_subject', true)
    AND reviewed_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA capture TO medflow_app;
GRANT SELECT, INSERT ON capture.intake_imports, capture.intake_candidates TO medflow_app;
GRANT UPDATE (review_state, record_version, updated_at) ON capture.intake_imports TO medflow_app;
GRANT UPDATE (review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at)
  ON capture.intake_candidates TO medflow_app;

CREATE OR REPLACE FUNCTION capture.guard_intake_import_review_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  IF current_setting('medflow.permission_code', true) <> 'capture.import.review'
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.source_system IS DISTINCT FROM OLD.source_system
     OR NEW.source_record_id IS DISTINCT FROM OLD.source_record_id
     OR NEW.source_record_version IS DISTINCT FROM OLD.source_record_version
     OR NEW.source_observed_at IS DISTINCT FROM OLD.source_observed_at
     OR NEW.synthetic_only IS DISTINCT FROM OLD.synthetic_only
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at
     OR NOT (
       (OLD.review_state = 'pending_human_review' AND NEW.review_state IN ('partially_reviewed', 'reviewed'))
       OR (OLD.review_state = 'partially_reviewed' AND NEW.review_state IN ('partially_reviewed', 'reviewed'))
     ) THEN
    RAISE EXCEPTION 'intake review may only advance review state and record version'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER guard_intake_import_review_update
  BEFORE UPDATE ON capture.intake_imports
  FOR EACH ROW EXECUTE FUNCTION capture.guard_intake_import_review_update();

-- Extend the transactional outbox with a separately versioned capture-import aggregate.
DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) = 'patient.create')
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN ('encounter.create', 'encounter.update', 'bed.assign'))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN ('capture.import.create', 'capture.import.review'))
    )
  );

      WHEN 'age' THEN jsonb_typeof(candidate_value) = 'number'
        AND (candidate_value #>> '{}')::numeric BETWEEN 0 AND 130
        AND trunc((candidate_value #>> '{}')::numeric) = (candidate_value #>> '{}')::numeric
      WHEN 'sex' THEN jsonb_typeof(candidate_value) = 'string'
        AND candidate_value #>> '{}' IN ('F', 'M', 'U')
      WHEN 'encounter' THEN jsonb_typeof(candidate_value) = 'string'
        AND candidate_value #>> '{}' ~ '^ENC-DEMO-[A-Z0-9-]{1,40}

CREATE INDEX intake_imports_patient_history_idx
  ON capture.intake_imports(tenant_id, facility_id, patient_id, created_at DESC);
CREATE INDEX intake_candidates_review_idx
  ON capture.intake_candidates(tenant_id, facility_id, import_id, review_status);

ALTER TABLE capture.intake_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates FORCE ROW LEVEL SECURITY;

CREATE POLICY intake_import_select_context ON capture.intake_imports
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_insert_context ON capture.intake_imports
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND synthetic_only = true
    AND review_state = 'pending_human_review'
    AND record_version = 1
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_update_review ON capture.intake_imports
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
  );

CREATE POLICY intake_candidate_select_context ON capture.intake_candidates
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
    )
  );

CREATE POLICY intake_candidate_insert_context ON capture.intake_candidates
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND review_status = 'candidate'
    AND comparison_status = 'not_compared'
    AND reviewed_by_issuer IS NULL
    AND reviewed_by_subject IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
        AND i.created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND i.created_by_subject = current_setting('medflow.actor_subject', true)
        AND i.review_state = 'pending_human_review'
    )
  );

CREATE POLICY intake_candidate_update_review ON capture.intake_candidates
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status = 'candidate'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status IN ('accepted', 'rejected')
    AND reviewed_by_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewed_by_subject = current_setting('medflow.actor_subject', true)
    AND reviewed_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA capture TO medflow_app;
GRANT SELECT, INSERT ON capture.intake_imports, capture.intake_candidates TO medflow_app;
GRANT UPDATE (review_state, record_version, updated_at) ON capture.intake_imports TO medflow_app;
GRANT UPDATE (review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at)
  ON capture.intake_candidates TO medflow_app;

-- Extend the transactional outbox with a separately versioned capture-import aggregate.
DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) = 'patient.create')
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN ('encounter.create', 'encounter.update', 'bed.assign'))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN ('capture.import.create', 'capture.import.review'))
    )
  );

      WHEN 'service' THEN jsonb_typeof(candidate_value) = 'string'
        AND candidate_value #>> '{}' ~ '^Servicio DEMO-[A-Z0-9-]{1,32}

CREATE INDEX intake_imports_patient_history_idx
  ON capture.intake_imports(tenant_id, facility_id, patient_id, created_at DESC);
CREATE INDEX intake_candidates_review_idx
  ON capture.intake_candidates(tenant_id, facility_id, import_id, review_status);

ALTER TABLE capture.intake_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates FORCE ROW LEVEL SECURITY;

CREATE POLICY intake_import_select_context ON capture.intake_imports
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_insert_context ON capture.intake_imports
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND synthetic_only = true
    AND review_state = 'pending_human_review'
    AND record_version = 1
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_update_review ON capture.intake_imports
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
  );

CREATE POLICY intake_candidate_select_context ON capture.intake_candidates
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
    )
  );

CREATE POLICY intake_candidate_insert_context ON capture.intake_candidates
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND review_status = 'candidate'
    AND comparison_status = 'not_compared'
    AND reviewed_by_issuer IS NULL
    AND reviewed_by_subject IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
        AND i.created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND i.created_by_subject = current_setting('medflow.actor_subject', true)
        AND i.review_state = 'pending_human_review'
    )
  );

CREATE POLICY intake_candidate_update_review ON capture.intake_candidates
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status = 'candidate'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status IN ('accepted', 'rejected')
    AND reviewed_by_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewed_by_subject = current_setting('medflow.actor_subject', true)
    AND reviewed_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA capture TO medflow_app;
GRANT SELECT, INSERT ON capture.intake_imports, capture.intake_candidates TO medflow_app;
GRANT UPDATE (review_state, record_version, updated_at) ON capture.intake_imports TO medflow_app;
GRANT UPDATE (review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at)
  ON capture.intake_candidates TO medflow_app;

-- Extend the transactional outbox with a separately versioned capture-import aggregate.
DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) = 'patient.create')
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN ('encounter.create', 'encounter.update', 'bed.assign'))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN ('capture.import.create', 'capture.import.review'))
    )
  );

      ELSE false
    END
  )
);

CREATE INDEX intake_imports_patient_history_idx
  ON capture.intake_imports(tenant_id, facility_id, patient_id, created_at DESC);
CREATE INDEX intake_candidates_review_idx
  ON capture.intake_candidates(tenant_id, facility_id, import_id, review_status);

ALTER TABLE capture.intake_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_imports FORCE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.intake_candidates FORCE ROW LEVEL SECURITY;

CREATE POLICY intake_import_select_context ON capture.intake_imports
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_insert_context ON capture.intake_imports
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND synthetic_only = true
    AND review_state = 'pending_human_review'
    AND record_version = 1
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY intake_import_update_review ON capture.intake_imports
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
  );

CREATE POLICY intake_candidate_select_context ON capture.intake_candidates
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
    )
  );

CREATE POLICY intake_candidate_insert_context ON capture.intake_candidates
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.create'
    AND review_status = 'candidate'
    AND comparison_status = 'not_compared'
    AND reviewed_by_issuer IS NULL
    AND reviewed_by_subject IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = intake_candidates.tenant_id
        AND i.facility_id = intake_candidates.facility_id
        AND i.id = intake_candidates.import_id
        AND i.created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND i.created_by_subject = current_setting('medflow.actor_subject', true)
        AND i.review_state = 'pending_human_review'
    )
  );

CREATE POLICY intake_candidate_update_review ON capture.intake_candidates
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status = 'candidate'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'capture.import.review'
    AND review_status IN ('accepted', 'rejected')
    AND reviewed_by_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewed_by_subject = current_setting('medflow.actor_subject', true)
    AND reviewed_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA capture TO medflow_app;
GRANT SELECT, INSERT ON capture.intake_imports, capture.intake_candidates TO medflow_app;
GRANT UPDATE (review_state, record_version, updated_at) ON capture.intake_imports TO medflow_app;
GRANT UPDATE (review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at)
  ON capture.intake_candidates TO medflow_app;

-- Extend the transactional outbox with a separately versioned capture-import aggregate.
DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) = 'patient.create')
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN ('encounter.create', 'encounter.update', 'bed.assign'))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN ('capture.import.create', 'capture.import.review'))
    )
  );
