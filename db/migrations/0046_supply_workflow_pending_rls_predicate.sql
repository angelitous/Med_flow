-- Safely validate an unlinked supply requisition when inserting its workflow instance.
-- The function owner bypasses the requisition table's runtime RLS, while the
-- predicate re-establishes tenant, facility, purpose, permission, exact request ID,
-- pending decision and unlinked state from transaction-local server context.

CREATE OR REPLACE FUNCTION workflow.is_pending_supply_requisition_for_workflow_start(
  p_tenant_id uuid,
  p_facility_id uuid,
  p_requisition_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $function$
  SELECT
    p_tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND p_facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND p_requisition_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
        FROM operations.supply_requisitions r
       WHERE r.tenant_id = p_tenant_id
         AND r.facility_id = p_facility_id
         AND r.purpose_code = 'operations'
         AND r.id = p_requisition_id
         AND r.workflow_instance_id IS NULL
         AND r.approval_status = 'pending'
    )
$function$;

REVOKE ALL ON FUNCTION workflow.is_pending_supply_requisition_for_workflow_start(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_pending_supply_requisition_for_workflow_start(uuid,uuid,uuid) TO medflow_app;

-- Replace the restrictive workflow-instance check using SECURITY DEFINER for the
-- pending requisition lookup. A direct subquery is subject to the requisition's
-- own RLS and hides the row from medflow_app during the initial workflow insert.
DROP POLICY IF EXISTS workflow_instance_patient_care_team_scope ON workflow.instances;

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
    OR (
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
    OR (
      subject_type='supply_requisition'
      AND purpose_code='operations'
      AND patient_id IS NULL
      AND encounter_id IS NULL
      AND (
        (
          current_setting('medflow.permission_code',true)='workflow.instance.start'
          AND subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
          AND workflow.is_pending_supply_requisition_for_workflow_start(
            tenant_id,facility_id,subject_id
          )
        )
        OR workflow.actor_can_access_instance(
          tenant_id,facility_id,purpose_code,id
        )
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
    OR (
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
    OR (
      subject_type='supply_requisition'
      AND purpose_code='operations'
      AND patient_id IS NULL
      AND encounter_id IS NULL
      AND (
        (
          current_setting('medflow.permission_code',true)='workflow.instance.start'
          AND subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
          AND workflow.is_pending_supply_requisition_for_workflow_start(
            tenant_id,
            facility_id,
            subject_id
          )
        )
        OR workflow.actor_can_access_instance(
          tenant_id,facility_id,purpose_code,id
        )
      )
    )
  );

