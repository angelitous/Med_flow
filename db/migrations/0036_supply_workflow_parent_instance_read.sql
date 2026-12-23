-- Permit the workflow task API to read the parent supply-requisition instance
-- during task listing/claim/update. The parent must already be linked to the
-- exact requisition in the same tenant/facility and operations purpose.
-- This is a SELECT policy only; clinical encounter access remains care-team scoped.

DROP POLICY IF EXISTS workflow_instance_supply_requisition_select ON workflow.instances;
CREATE POLICY workflow_instance_supply_requisition_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND (
      (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
        AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.read','workflow.task.read','workflow.task.claim',
          'workflow.task.update','workflow.task.escalate',
          'workflow.handoff.create','workflow.handoff.read',
          'workflow.handoff.respond','workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM operations.supply_requisitions r
           WHERE r.tenant_id = workflow.instances.tenant_id
             AND r.facility_id = workflow.instances.facility_id
             AND r.purpose_code = 'operations'
             AND r.id = workflow.instances.subject_id
             AND r.workflow_instance_id = workflow.instances.id
        )
      )
    )
  );
