-- Read-only, aggregate-only PISET bridge to active workforce assignments.
-- The app role receives EXECUTE only; raw assignment rows stay behind a dedicated NOLOGIN,
-- NOSUPERUSER, NOBYPASSRLS aggregator role and explicit tenant/facility/purpose policies.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medflow_piset_aggregator') THEN
    RAISE EXCEPTION 'Run db/roles/003_medflow_piset_aggregator_role.sql before migration 0055';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles
     WHERE rolname='medflow_piset_aggregator'
       AND (rolsuper OR rolbypassrls OR rolcanlogin)
  ) THEN
    RAISE EXCEPTION 'medflow_piset_aggregator must be NOLOGIN, NOSUPERUSER and NOBYPASSRLS';
  END IF;
  IF pg_has_role('medflow_app','medflow_piset_aggregator','MEMBER') THEN
    RAISE EXCEPTION 'medflow_app must not inherit medflow_piset_aggregator';
  END IF;
END
$$;

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type = ANY (ARRAY[
'patient',
'encounter',
'authorization',
'bed',
'bed_assignment',
'capture_import',
'capture_media_object',
'identity_match_case',
'workflow_definition',
'workflow_instance',
'workflow_task',
'workflow_stage_transition',
'workflow_safety_evaluation',
'workflow_task_evidence',
'workflow_handoff',
'workflow_task_sla_event',
'institution_profile',
'commissioning_preflight',
'piset_import_batch',
'piset_alert',
'piset_operational_capacity',
'maintenance_asset',
'maintenance_request',
'supply_catalog_item',
'supply_requisition',
'hospital_service',
'workforce_assignment',
'workforce_lifecycle_profile',
'workforce_access_block',
'workforce_identity_link',
'patient_care_team_assignment',
'partner_connector',
'partner_connector_target',
'partner_poll_job',
'partner_shadow_observation',
'partner_worker_capacity_policy',
'clinical_assessment_snapshot',
'clinical_hypothesis_feedback',
'clinical_outcome_reconciliation',
'clinical_diagnostic_adjudication',
'clinical_learning_authorization',
'clinical_learning_eligibility',
'clinical_document',
'clinical_document_revision',
'clinical_document_evidence',
'clinical_document_review',
'clinical_document_signature',
'clinical_document_configuration',
'clinical_document_configuration_revision',
'clinical_document_authority_source',
'clinical_document_authority_source_revision',
    'piset_operational_workforce'
  ]::text[]));

GRANT USAGE ON SCHEMA identity,organization TO medflow_piset_aggregator;
GRANT CREATE ON SCHEMA identity TO medflow_piset_aggregator;
GRANT SELECT ON identity.workforce_assignments,organization.hospital_services
  TO medflow_piset_aggregator;

CREATE POLICY piset_aggregator_workforce_assignment_read
  ON identity.workforce_assignments
  FOR SELECT TO medflow_piset_aggregator
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND status='active'
    AND valid_from<=statement_timestamp()
    AND (valid_until IS NULL OR valid_until>statement_timestamp())
    AND current_setting('medflow.permission_code',true)='piset.read'
    AND current_setting('medflow.purpose_code',true)='operations'
    AND (
      NULLIF(current_setting('medflow.service_id',true),'') IS NULL
      OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    )
  );

CREATE POLICY piset_aggregator_hospital_service_read
  ON organization.hospital_services
  FOR SELECT TO medflow_piset_aggregator
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND status='active'
    AND current_setting('medflow.permission_code',true)='piset.read'
    AND current_setting('medflow.purpose_code',true)='operations'
    AND (
      NULLIF(current_setting('medflow.service_id',true),'') IS NULL
      OR id=NULLIF(current_setting('medflow.service_id',true),'')::uuid
    )
  );

CREATE OR REPLACE FUNCTION identity.piset_workforce_assignment_snapshot()
RETURNS TABLE (
  service_code text,
  workforce_role_code text,
  active_assignments integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  scoped_tenant uuid := NULLIF(current_setting('medflow.tenant_id',true),'')::uuid;
  scoped_facility uuid := NULLIF(current_setting('medflow.facility_id',true),'')::uuid;
  scoped_service uuid := NULLIF(current_setting('medflow.service_id',true),'')::uuid;
BEGIN
  IF current_setting('medflow.permission_code',true) IS DISTINCT FROM 'piset.read'
     OR current_setting('medflow.purpose_code',true) IS DISTINCT FROM 'operations'
     OR scoped_tenant IS NULL OR scoped_facility IS NULL THEN
    RAISE EXCEPTION 'PISET workforce projection requires operations-purpose piset.read context'
      USING ERRCODE='42501';
  END IF;

  RETURN QUERY
  SELECT hs.service_code,wa.workforce_role_code,COUNT(*)::integer
    FROM identity.workforce_assignments wa
    JOIN organization.hospital_services hs
      ON hs.tenant_id=wa.tenant_id
     AND hs.facility_id=wa.facility_id
     AND hs.id=wa.service_id
     AND hs.status='active'
   WHERE wa.tenant_id=scoped_tenant
     AND wa.facility_id=scoped_facility
     AND (scoped_service IS NULL OR wa.service_id=scoped_service)
     AND wa.status='active'
     AND wa.valid_from<=statement_timestamp()
     AND (wa.valid_until IS NULL OR wa.valid_until>statement_timestamp())
   GROUP BY hs.service_code,wa.workforce_role_code
   ORDER BY hs.service_code,wa.workforce_role_code
   LIMIT 5001;
END
$function$;

ALTER FUNCTION identity.piset_workforce_assignment_snapshot()
  OWNER TO medflow_piset_aggregator;
REVOKE CREATE ON SCHEMA identity FROM medflow_piset_aggregator;
REVOKE ALL ON FUNCTION identity.piset_workforce_assignment_snapshot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity.piset_workforce_assignment_snapshot() TO medflow_app;

COMMENT ON FUNCTION identity.piset_workforce_assignment_snapshot() IS
  'Returns only tenant/facility/service-scoped active assignment counts by service and role for operations-purpose PISET reads. Dedicated NOLOGIN owner, FORCE RLS, no personal identifiers, and a bounded 5001-group result.';
