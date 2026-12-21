-- Read-only, aggregate-only bridge from the authoritative bed ledger into PISET.
-- The function executes as a dedicated NOLOGIN role with RLS enabled; medflow_app
-- receives EXECUTE only and cannot SELECT the underlying operational tables for PISET.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='medflow_piset_aggregator') THEN
    RAISE EXCEPTION 'Run db/roles/003_medflow_piset_aggregator_role.sql as a database administrator before migration 0023';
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
  CHECK (resource_type IN (
    'patient','encounter','authorization','bed','bed_assignment',
    'capture_import','capture_media_object','identity_match_case',
    'workflow_definition','workflow_instance','workflow_task',
    'workflow_stage_transition','workflow_safety_evaluation',
    'workflow_task_evidence','workflow_handoff','workflow_task_sla_event',
    'institution_profile','commissioning_preflight','piset_import_batch','piset_alert',
    'piset_operational_capacity'
  ));

GRANT USAGE ON SCHEMA patient_administration TO medflow_piset_aggregator;
GRANT SELECT ON
  patient_administration.hospital_units,
  patient_administration.rooms,
  patient_administration.beds,
  patient_administration.bed_assignments,
  patient_administration.encounters
TO medflow_piset_aggregator;

CREATE POLICY piset_aggregator_unit_read
  ON patient_administration.hospital_units
  FOR SELECT TO medflow_piset_aggregator
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND status='active'
    AND current_setting('medflow.permission_code',true)='piset.read'
    AND current_setting('medflow.purpose_code',true)='operations'
  );

CREATE POLICY piset_aggregator_room_read
  ON patient_administration.rooms
  FOR SELECT TO medflow_piset_aggregator
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND status='active'
    AND current_setting('medflow.permission_code',true)='piset.read'
    AND current_setting('medflow.purpose_code',true)='operations'
  );

CREATE POLICY piset_aggregator_bed_read
  ON patient_administration.beds
  FOR SELECT TO medflow_piset_aggregator
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='piset.read'
    AND current_setting('medflow.purpose_code',true)='operations'
  );

-- The aggregate role can see only treatment encounters inside the selected
-- tenant/facility. No patient columns are returned by the function.
CREATE POLICY piset_aggregator_treatment_encounter_read
  ON patient_administration.encounters
  FOR SELECT TO medflow_piset_aggregator
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code='treatment'
    AND current_setting('medflow.permission_code',true)='piset.read'
    AND current_setting('medflow.purpose_code',true)='operations'
  );

CREATE POLICY piset_aggregator_active_bed_assignment_read
  ON patient_administration.bed_assignments
  FOR SELECT TO medflow_piset_aggregator
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='piset.read'
    AND current_setting('medflow.purpose_code',true)='operations'
    AND EXISTS (
      SELECT 1
        FROM patient_administration.encounters e
       WHERE e.tenant_id=bed_assignments.tenant_id
         AND e.facility_id=bed_assignments.facility_id
         AND e.id=bed_assignments.encounter_id
         AND e.purpose_code='treatment'
    )
  );

GRANT CREATE ON SCHEMA patient_administration TO medflow_piset_aggregator;

CREATE OR REPLACE FUNCTION patient_administration.piset_bed_capacity_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  scoped_tenant uuid := NULLIF(current_setting('medflow.tenant_id',true),'')::uuid;
  scoped_facility uuid := NULLIF(current_setting('medflow.facility_id',true),'')::uuid;
  total_beds bigint;
  functional_beds bigint;
  occupied_beds bigint;
  available_beds bigint;
  blocked_beds bigint;
  maintenance_beds bigint;
  assignments_on_unavailable bigint;
  source_watermark timestamptz;
  observed_at timestamptz := statement_timestamp();
BEGIN
  IF current_setting('medflow.permission_code',true) IS DISTINCT FROM 'piset.read'
     OR current_setting('medflow.purpose_code',true) IS DISTINCT FROM 'operations'
     OR scoped_tenant IS NULL OR scoped_facility IS NULL THEN
    RAISE EXCEPTION 'PISET bed capacity requires operations-purpose piset.read context'
      USING ERRCODE='42501';
  END IF;

  WITH inventory AS (
    SELECT
      b.id,
      b.operational_status,
      b.updated_at,
      EXISTS (
        SELECT 1
          FROM patient_administration.bed_assignments a
         WHERE a.tenant_id=b.tenant_id
           AND a.facility_id=b.facility_id
           AND a.bed_id=b.id
           AND a.released_at IS NULL
      ) AS is_occupied,
      GREATEST(
        b.updated_at,
        COALESCE((
          SELECT MAX(COALESCE(a.released_at,a.assigned_at))
            FROM patient_administration.bed_assignments a
           WHERE a.tenant_id=b.tenant_id
             AND a.facility_id=b.facility_id
             AND a.bed_id=b.id
        ),b.updated_at)
      ) AS source_at
    FROM patient_administration.beds b
    JOIN patient_administration.rooms r
      ON r.tenant_id=b.tenant_id AND r.facility_id=b.facility_id AND r.id=b.room_id
    JOIN patient_administration.hospital_units u
      ON u.tenant_id=r.tenant_id AND u.facility_id=r.facility_id AND u.id=r.unit_id
    WHERE b.tenant_id=scoped_tenant
      AND b.facility_id=scoped_facility
      AND r.status='active'
      AND u.status='active'
  )
  SELECT
    COUNT(*)::bigint,
    COUNT(*) FILTER (WHERE operational_status='available')::bigint,
    COUNT(*) FILTER (WHERE operational_status='available' AND is_occupied)::bigint,
    COUNT(*) FILTER (WHERE operational_status='available' AND NOT is_occupied)::bigint,
    COUNT(*) FILTER (WHERE operational_status='blocked')::bigint,
    COUNT(*) FILTER (WHERE operational_status='maintenance')::bigint,
    COUNT(*) FILTER (WHERE operational_status<>'available' AND is_occupied)::bigint,
    MAX(source_at)
  INTO total_beds,functional_beds,occupied_beds,available_beds,blocked_beds,maintenance_beds,
       assignments_on_unavailable,source_watermark
  FROM inventory;

  IF total_beds=0 THEN
    RETURN jsonb_build_object(
      'source_code','MEDFLOW_BED_LEDGER',
      'scope','facility',
      'status','not_provisioned',
      'totals',NULL,
      'source_watermark',NULL,
      'observed_at',observed_at
    );
  END IF;

  IF assignments_on_unavailable>0 THEN
    RETURN jsonb_build_object(
      'source_code','MEDFLOW_BED_LEDGER',
      'scope','facility',
      'status','reconciliation_required',
      'totals',NULL,
      'quality_flags',jsonb_build_array('ACTIVE_ASSIGNMENT_ON_BLOCKED_OR_MAINTENANCE_BED'),
      'source_watermark',source_watermark,
      'observed_at',observed_at
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[
      total_beds,functional_beds,occupied_beds,available_beds,
      blocked_beds,maintenance_beds
    ]::bigint[]) AS metric(value)
    WHERE metric.value BETWEEN 1 AND 4
  ) THEN
    RETURN jsonb_build_object(
      'source_code','MEDFLOW_BED_LEDGER',
      'scope','facility',
      'status','suppressed_small_cell',
      'totals',NULL,
      'suppression_threshold',5,
      'source_watermark',source_watermark,
      'observed_at',observed_at
    );
  END IF;

  RETURN jsonb_build_object(
    'source_code','MEDFLOW_BED_LEDGER',
    'scope','facility',
    'status','available',
    'totals',jsonb_build_object(
      'total_beds',total_beds,
      'functional_beds',functional_beds,
      'occupied_beds',occupied_beds,
      'available_beds',available_beds,
      'blocked_beds',blocked_beds,
      'maintenance_beds',maintenance_beds
    ),
    'source_watermark',source_watermark,
    'observed_at',observed_at
  );
END
$function$;

ALTER FUNCTION patient_administration.piset_bed_capacity_snapshot()
  OWNER TO medflow_piset_aggregator;
REVOKE CREATE ON SCHEMA patient_administration FROM medflow_piset_aggregator;
REVOKE ALL ON FUNCTION patient_administration.piset_bed_capacity_snapshot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION patient_administration.piset_bed_capacity_snapshot() TO medflow_app;

COMMENT ON FUNCTION patient_administration.piset_bed_capacity_snapshot() IS
  'Returns facility-level bed inventory counts only. Dedicated NOLOGIN owner, FORCE RLS, explicit tenant/facility scope and minimum-cell suppression; no patient or encounter identifiers are returned.';
