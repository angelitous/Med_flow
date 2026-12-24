-- Persistent institutional approval registry for PISET clinical case-rate projection.
-- Approval records are provisioned by the trusted institutional commissioning plane.
-- The runtime application role receives SELECT-only, purpose-scoped access only.

CREATE TABLE intelligence.piset_governance_source_versions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  source_code text NOT NULL CHECK (source_code IN (
    'INEGI_EIC','INEGI_CSSSM','INEGI_ENIGH','INEGI_DEFUNCIONES',
    'DGIS_SINBA','SINAVE_SUIVE','RHOVE','CLUES','CONAPO','INSTITUTION_AGGREGATE'
  )),
  dataset_code text NOT NULL CHECK (dataset_code IN ('population','disease_cases')),
  source_version text NOT NULL CHECK (source_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  status_code text NOT NULL DEFAULT 'approved' CHECK (status_code IN ('approved','suspended','revoked')),
  quality_status text NOT NULL CHECK (quality_status IN ('validated','under_review','rejected')),
  license_code text NOT NULL CHECK (license_code IN ('PUBLIC_OFFICIAL','CC_BY_4_0','INSTITUTIONAL_AUTHORIZED')),
  methodology_ref text NOT NULL CHECK (methodology_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,255}$'),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  approval_ref text NOT NULL CHECK (approval_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  approved_by text NOT NULL CHECK (approved_by ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$'),
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,source_code,dataset_code,source_version),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  CHECK (valid_until > valid_from),
  CHECK (approved_at <= valid_from)
);
CREATE INDEX piset_governance_source_status_idx
  ON intelligence.piset_governance_source_versions
  (tenant_id,facility_id,source_code,dataset_code,status_code,valid_until);

CREATE TABLE intelligence.piset_governance_case_definitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  case_definition_ref text NOT NULL CHECK (case_definition_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  case_definition_version text NOT NULL CHECK (case_definition_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  condition_code text NOT NULL CHECK (condition_code ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'),
  reference_standard text NOT NULL CHECK (reference_standard IN (
    'histopathology','microbiology','validated_imaging_criteria',
    'operative_finding','independent_expert_panel'
  )),
  status_code text NOT NULL DEFAULT 'approved' CHECK (status_code IN ('approved','suspended','revoked')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  approval_ref text NOT NULL CHECK (approval_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  approved_by text NOT NULL CHECK (approved_by ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$'),
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,case_definition_ref,case_definition_version),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  CHECK (valid_until > valid_from),
  CHECK (approved_at <= valid_from)
);
CREATE INDEX piset_governance_case_definition_lookup_idx
  ON intelligence.piset_governance_case_definitions
  (tenant_id,facility_id,condition_code,status_code,valid_until);

CREATE TABLE intelligence.piset_governance_secondary_use_authorizations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  authorization_ref text NOT NULL CHECK (authorization_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality','research')),
  numerator_source_code text NOT NULL,
  numerator_dataset_code text NOT NULL DEFAULT 'disease_cases' CHECK (numerator_dataset_code='disease_cases'),
  numerator_source_version text NOT NULL,
  denominator_source_code text NOT NULL,
  denominator_dataset_code text NOT NULL DEFAULT 'population' CHECK (denominator_dataset_code='population'),
  denominator_source_version text NOT NULL,
  condition_code text NOT NULL,
  geography_level text NOT NULL CHECK (geography_level IN ('state','municipality','locality','facility')),
  geography_scope_code text,
  status_code text NOT NULL DEFAULT 'approved' CHECK (status_code IN ('approved','suspended','revoked')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  approval_ref text NOT NULL CHECK (approval_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  approved_by text NOT NULL CHECK (approved_by ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$'),
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,authorization_ref),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (tenant_id,facility_id,numerator_source_code,numerator_dataset_code,numerator_source_version)
    REFERENCES intelligence.piset_governance_source_versions
      (tenant_id,facility_id,source_code,dataset_code,source_version),
  FOREIGN KEY (tenant_id,facility_id,denominator_source_code,denominator_dataset_code,denominator_source_version)
    REFERENCES intelligence.piset_governance_source_versions
      (tenant_id,facility_id,source_code,dataset_code,source_version),
  CHECK (valid_until > valid_from),
  CHECK (approved_at <= valid_from)
);
CREATE INDEX piset_governance_authorization_lookup_idx
  ON intelligence.piset_governance_secondary_use_authorizations
  (tenant_id,facility_id,purpose_code,condition_code,status_code,valid_until);

CREATE TABLE intelligence.piset_governance_privacy_assessments (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  privacy_assessment_ref text NOT NULL CHECK (privacy_assessment_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality','research')),
  numerator_source_code text NOT NULL,
  numerator_dataset_code text NOT NULL DEFAULT 'disease_cases' CHECK (numerator_dataset_code='disease_cases'),
  numerator_source_version text NOT NULL,
  denominator_source_code text NOT NULL,
  denominator_dataset_code text NOT NULL DEFAULT 'population' CHECK (denominator_dataset_code='population'),
  denominator_source_version text NOT NULL,
  condition_code text NOT NULL,
  geography_level text NOT NULL CHECK (geography_level IN ('state','municipality','locality','facility')),
  geography_scope_code text,
  aggregate_only boolean NOT NULL DEFAULT true CHECK (aggregate_only IS TRUE),
  patient_level_processing_permitted boolean NOT NULL DEFAULT false CHECK (patient_level_processing_permitted IS FALSE),
  minimum_cell_count integer NOT NULL CHECK (minimum_cell_count BETWEEN 5 AND 1000),
  status_code text NOT NULL DEFAULT 'approved' CHECK (status_code IN ('approved','suspended','revoked')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  approval_ref text NOT NULL CHECK (approval_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  approved_by text NOT NULL CHECK (approved_by ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$'),
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,privacy_assessment_ref),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (tenant_id,facility_id,numerator_source_code,numerator_dataset_code,numerator_source_version)
    REFERENCES intelligence.piset_governance_source_versions
      (tenant_id,facility_id,source_code,dataset_code,source_version),
  FOREIGN KEY (tenant_id,facility_id,denominator_source_code,denominator_dataset_code,denominator_source_version)
    REFERENCES intelligence.piset_governance_source_versions
      (tenant_id,facility_id,source_code,dataset_code,source_version),
  CHECK (valid_until > valid_from),
  CHECK (approved_at <= valid_from)
);
CREATE INDEX piset_governance_privacy_lookup_idx
  ON intelligence.piset_governance_privacy_assessments
  (tenant_id,facility_id,purpose_code,condition_code,status_code,valid_until);

CREATE TABLE intelligence.piset_governance_evidence_policies (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  policy_version text NOT NULL CHECK (policy_version ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality','research')),
  minimum_cell_count integer NOT NULL CHECK (minimum_cell_count BETWEEN 5 AND 1000),
  max_source_age_days integer NOT NULL CHECK (max_source_age_days BETWEEN 1 AND 730),
  status_code text NOT NULL DEFAULT 'approved' CHECK (status_code IN ('approved','suspended','revoked')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  approval_ref text NOT NULL CHECK (approval_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  approved_by text NOT NULL CHECK (approved_by ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,119}$'),
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,policy_version,purpose_code),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  CHECK (valid_until > valid_from),
  CHECK (approved_at <= valid_from)
);
CREATE INDEX piset_governance_evidence_policy_lookup_idx
  ON intelligence.piset_governance_evidence_policies
  (tenant_id,facility_id,purpose_code,status_code,valid_until);

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'piset_governance_source_versions',
    'piset_governance_case_definitions',
    'piset_governance_secondary_use_authorizations',
    'piset_governance_privacy_assessments',
    'piset_governance_evidence_policies'
  ] LOOP
    EXECUTE format('ALTER TABLE intelligence.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE intelligence.%I FORCE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;

CREATE POLICY piset_governance_source_select ON intelligence.piset_governance_source_versions
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND current_setting('medflow.purpose_code',true) IN ('quality','research')
    AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import')
  );
CREATE POLICY piset_governance_case_definition_select ON intelligence.piset_governance_case_definitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND current_setting('medflow.purpose_code',true) IN ('quality','research')
    AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import')
  );
CREATE POLICY piset_governance_authorization_select ON intelligence.piset_governance_secondary_use_authorizations
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import')
  );
CREATE POLICY piset_governance_privacy_select ON intelligence.piset_governance_privacy_assessments
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import')
  );
CREATE POLICY piset_governance_policy_select ON intelligence.piset_governance_evidence_policies
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN ('piset.read','piset.aggregate.import')
  );

GRANT USAGE ON SCHEMA intelligence TO medflow_app;
GRANT SELECT ON intelligence.piset_governance_source_versions TO medflow_app;
GRANT SELECT ON intelligence.piset_governance_case_definitions TO medflow_app;
GRANT SELECT ON intelligence.piset_governance_secondary_use_authorizations TO medflow_app;
GRANT SELECT ON intelligence.piset_governance_privacy_assessments TO medflow_app;
GRANT SELECT ON intelligence.piset_governance_evidence_policies TO medflow_app;
-- Runtime receives no INSERT/UPDATE/DELETE privileges on approval registries.
-- Resolver reads are serialized with all registry writes through transaction-scoped advisory locks.
REVOKE INSERT, UPDATE, DELETE ON intelligence.piset_governance_source_versions FROM medflow_app;
REVOKE INSERT, UPDATE, DELETE ON intelligence.piset_governance_case_definitions FROM medflow_app;
REVOKE INSERT, UPDATE, DELETE ON intelligence.piset_governance_secondary_use_authorizations FROM medflow_app;
REVOKE INSERT, UPDATE, DELETE ON intelligence.piset_governance_privacy_assessments FROM medflow_app;
REVOKE INSERT, UPDATE, DELETE ON intelligence.piset_governance_evidence_policies FROM medflow_app;

CREATE FUNCTION intelligence.lock_piset_governance_registry_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(
      OLD.tenant_id::text || ':' || OLD.facility_id::text || ':piset-governance-registry', 0
    ));
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND
     (OLD.tenant_id <> NEW.tenant_id OR OLD.facility_id <> NEW.facility_id) THEN
    RAISE EXCEPTION 'governance registry tenant and facility scope are immutable'
      USING ERRCODE = '23514';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.tenant_id::text || ':' || NEW.facility_id::text || ':piset-governance-registry', 0
  ));
  RETURN NEW;
END;
$$;

CREATE TRIGGER piset_governance_source_write_lock
  BEFORE INSERT OR UPDATE OR DELETE ON intelligence.piset_governance_source_versions
  FOR EACH ROW EXECUTE FUNCTION intelligence.lock_piset_governance_registry_change();
CREATE TRIGGER piset_governance_case_definition_write_lock
  BEFORE INSERT OR UPDATE OR DELETE ON intelligence.piset_governance_case_definitions
  FOR EACH ROW EXECUTE FUNCTION intelligence.lock_piset_governance_registry_change();
CREATE TRIGGER piset_governance_authorization_write_lock
  BEFORE INSERT OR UPDATE OR DELETE ON intelligence.piset_governance_secondary_use_authorizations
  FOR EACH ROW EXECUTE FUNCTION intelligence.lock_piset_governance_registry_change();
CREATE TRIGGER piset_governance_privacy_write_lock
  BEFORE INSERT OR UPDATE OR DELETE ON intelligence.piset_governance_privacy_assessments
  FOR EACH ROW EXECUTE FUNCTION intelligence.lock_piset_governance_registry_change();
CREATE TRIGGER piset_governance_policy_write_lock
  BEFORE INSERT OR UPDATE OR DELETE ON intelligence.piset_governance_evidence_policies
  FOR EACH ROW EXECUTE FUNCTION intelligence.lock_piset_governance_registry_change();

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type = ANY (ARRAY[
    'patient','encounter','authorization','bed','bed_assignment','capture_import','capture_media_object',
    'identity_match_case','workflow_definition','workflow_instance','workflow_task','workflow_stage_transition',
    'workflow_safety_evaluation','workflow_task_evidence','workflow_handoff','workflow_task_sla_event',
    'institution_profile','commissioning_preflight','piset_import_batch','piset_alert','piset_operational_capacity',
    'maintenance_asset','maintenance_request','supply_catalog_item','supply_requisition',
    'hospital_service','workforce_assignment','workforce_lifecycle_profile','workforce_access_block','workforce_identity_link',
    'patient_care_team_assignment',
    'partner_connector','partner_connector_target','partner_poll_job','partner_shadow_observation','partner_worker_capacity_policy',
    'piset_governance_registry'
  ]::text[]));

COMMENT ON TABLE intelligence.piset_governance_source_versions IS
  'Institutionally approved source/dataset versions; runtime role is read-only and source quality/validity are checked before clinical case-rate projection.';
COMMENT ON TABLE intelligence.piset_governance_case_definitions IS
  'Versioned, institution-approved condition definitions and reference standards used by aggregate case-rate projection.';
COMMENT ON TABLE intelligence.piset_governance_secondary_use_authorizations IS
  'Purpose-specific authorization for a numerator/denominator source pair, condition and geographic scope.';
COMMENT ON TABLE intelligence.piset_governance_privacy_assessments IS
  'Approved aggregate-only privacy assessments; the database disallows patient-level processing and enforces a minimum cell threshold of five.';
COMMENT ON TABLE intelligence.piset_governance_evidence_policies IS
  'Versioned institutional evidence policy with approved minimum cell size and source freshness limits.';
