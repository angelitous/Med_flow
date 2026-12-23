-- Correct the permissive parent-instance SELECT policy for non-clinical
-- supply workflows. Direct EXISTS against operations.supply_requisitions is
-- evaluated under the caller role and can be filtered by that table's RLS.
-- Reuse the SECURITY DEFINER boolean predicate, which validates tenant,
-- facility, purpose, workflow permission and the exact linked requisition.

DROP POLICY IF EXISTS workflow_instance_supply_requisition_select ON workflow.instances;
CREATE POLICY workflow_instance_supply_requisition_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND workflow.actor_can_access_instance(
      tenant_id, facility_id, purpose_code, id
    )
  );
