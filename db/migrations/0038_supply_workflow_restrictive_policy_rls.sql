-- Replace the restrictive care-team workflow policy after supply-requisition
-- workflows were added. The linked-requisition branch must use the hardened
-- SECURITY DEFINER predicate: a direct subquery to operations.supply_requisitions
-- is filtered by that table's RLS when called by medflow_app.
--
-- Clinical encounters remain bound to an active patient/service care-team
-- assignment. The only non-clinical exception is an exact supply requisition in
-- the same tenant/facility, purpose=operations and exact workflow permission.
-- Initial workflow INSERT remains separately bound to a pending, unlinked
-- requisition ID in the transaction-local GUC.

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
      AND workflow.actor_can_access_instance(
        tenant_id,facility_id,purpose_code,id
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
          AND EXISTS (
            SELECT 1 FROM operations.supply_requisitions r
             WHERE r.tenant_id=workflow.instances.tenant_id
               AND r.facility_id=workflow.instances.facility_id
               AND r.purpose_code='operations'
               AND r.id=workflow.instances.subject_id
               AND r.workflow_instance_id IS NULL
               AND r.approval_status='pending'
          )
        )
        OR workflow.actor_can_access_instance(
          tenant_id,facility_id,purpose_code,id
        )
      )
    )
  );
