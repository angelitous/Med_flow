-- Reconcile non-clinical supply-requisition workflows with the restrictive
-- care-team workflow scope without weakening patient/encounter authorization.
-- A supply workflow is allowed only for the same tenant/facility, the exact
-- requisition row, purpose=operations and a workflow permission granted to the actor.

CREATE OR REPLACE FUNCTION workflow.is_supply_requisition_workflow_subject(
  p_tenant_id uuid,
  p_facility_id uuid,
  p_purpose_code text,
  p_workflow_instance_id uuid,
  p_supply_requisition_id uuid DEFAULT NULL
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
    AND p_purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      (current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
        AND p_supply_requisition_id IS NULL)
      OR
      (current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
        AND p_supply_requisition_id =
          NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid)
      OR
      (current_setting('medflow.permission_code', true) IN (
        'workflow.instance.read','workflow.task.read','workflow.task.claim',
        'workflow.task.update','workflow.task.escalate',
        'workflow.handoff.create','workflow.handoff.read',
        'workflow.handoff.respond','workflow.handoff.cancel'
      ) AND p_supply_requisition_id IS NULL)
    )
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = p_tenant_id
         AND i.facility_id = p_facility_id
         AND i.purpose_code = p_purpose_code
         AND i.id = p_workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND (p_supply_requisition_id IS NULL OR i.subject_id = p_supply_requisition_id)
         AND EXISTS (
           SELECT 1 FROM operations.supply_requisitions r
            WHERE r.tenant_id = i.tenant_id
              AND r.facility_id = i.facility_id
              AND r.purpose_code = 'operations'
              AND r.id = i.subject_id
              AND r.workflow_instance_id = i.id
         )
    )
$function$;

REVOKE ALL ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid,uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid,uuid,text,uuid,uuid) TO medflow_app;

-- Replace the restrictive instance predicate, preserving encounter, SLA and
-- maintenance scopes while admitting only a bound non-clinical requisition.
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
      subject_type='supply_requisition' AND purpose_code='operations'
      AND (
        (
          current_setting('medflow.permission_code',true)='workflow.instance.start'
          AND subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
          AND patient_id IS NULL AND encounter_id IS NULL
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
        OR (
          current_setting('medflow.permission_code',true) IN (
            'operations.supply.requisition.read','operations.supply.requisition.decide',
            'workflow.instance.read','workflow.task.read','workflow.task.claim',
            'workflow.task.update','workflow.task.escalate',
            'workflow.handoff.create','workflow.handoff.read',
            'workflow.handoff.respond','workflow.handoff.cancel'
          )
          AND EXISTS (
            SELECT 1 FROM operations.supply_requisitions r
             WHERE r.tenant_id=workflow.instances.tenant_id
               AND r.facility_id=workflow.instances.facility_id
               AND r.purpose_code='operations'
               AND r.id=workflow.instances.subject_id
               AND r.workflow_instance_id=workflow.instances.id
          )
          AND (
            current_setting('medflow.permission_code',true)<>'operations.supply.requisition.decide'
            OR subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
          )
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
      subject_type='supply_requisition' AND purpose_code='operations'
      AND (
        (
          current_setting('medflow.permission_code',true)='workflow.instance.start'
          AND subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
          AND patient_id IS NULL AND encounter_id IS NULL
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
        OR (
          current_setting('medflow.permission_code',true) IN (
            'operations.supply.requisition.read','operations.supply.requisition.decide',
            'workflow.instance.read','workflow.task.read','workflow.task.claim',
            'workflow.task.update','workflow.task.escalate',
            'workflow.handoff.create','workflow.handoff.read',
            'workflow.handoff.respond','workflow.handoff.cancel'
          )
          AND EXISTS (
            SELECT 1 FROM operations.supply_requisitions r
             WHERE r.tenant_id=workflow.instances.tenant_id
               AND r.facility_id=workflow.instances.facility_id
               AND r.purpose_code='operations'
               AND r.id=workflow.instances.subject_id
               AND r.workflow_instance_id=workflow.instances.id
          )
          AND (
            current_setting('medflow.permission_code',true)<>'operations.supply.requisition.decide'
            OR subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
          )
        )
      )
    )
  );

-- Update the child-access predicate so tasks, transitions and handoffs inherit
-- the exact parent-instance boundary. The requisition row must already be linked.
CREATE OR REPLACE FUNCTION workflow.actor_can_access_instance(
  p_tenant_id uuid,p_facility_id uuid,p_purpose_code text,p_instance_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET row_security = off
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM workflow.instances i
     WHERE i.tenant_id=p_tenant_id
       AND i.facility_id=p_facility_id
       AND i.purpose_code=p_purpose_code
       AND i.id=p_instance_id
       AND p_tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
       AND p_facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
       AND p_purpose_code=current_setting('medflow.purpose_code',true)
       AND (
         (
           i.subject_type='encounter'
           AND patient_administration.actor_has_active_care_team_access(
             i.tenant_id,i.facility_id,i.patient_id,
             NULLIF(current_setting('medflow.service_id',true),'')::uuid,
             i.purpose_code
           )
         )
         OR (
           current_setting('medflow.permission_code',true)='workflow.sla.process'
           AND EXISTS (
             SELECT 1 FROM workflow.task_sla_events e
             WHERE e.tenant_id=i.tenant_id AND e.facility_id=i.facility_id
               AND e.purpose_code=i.purpose_code AND e.workflow_instance_id=i.id
           )
         )
         OR (
           i.subject_type='maintenance_request' AND i.purpose_code='operations'
           AND current_setting('medflow.permission_code',true) IN (
             'operations.maintenance.request.read','operations.maintenance.request.verify',
             'workflow.instance.start','workflow.instance.read','workflow.task.read',
             'workflow.task.claim','workflow.task.update','workflow.task.escalate',
             'workflow.stage.advance','workflow.handoff.create','workflow.handoff.read',
             'workflow.handoff.respond','workflow.handoff.cancel'
           )
         )
         OR (
           i.subject_type='supply_requisition' AND i.purpose_code='operations'
           AND EXISTS (
             SELECT 1 FROM operations.supply_requisitions r
              WHERE r.tenant_id=i.tenant_id
                AND r.facility_id=i.facility_id
                AND r.purpose_code='operations'
                AND r.id=i.subject_id
                AND (
                  (
                    current_setting('medflow.permission_code',true)='workflow.instance.start'
                    AND i.subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
                    AND r.workflow_instance_id IS NULL
                    AND r.approval_status='pending'
                  )
                  OR (
                    current_setting('medflow.permission_code',true) IN (
                      'operations.supply.requisition.read','operations.supply.requisition.decide',
                      'workflow.instance.read','workflow.task.read','workflow.task.claim',
                      'workflow.task.update','workflow.task.escalate',
                      'workflow.handoff.create','workflow.handoff.read',
                      'workflow.handoff.respond','workflow.handoff.cancel'
                    )
                    AND r.workflow_instance_id=i.id
                    AND (
                      current_setting('medflow.permission_code',true)<>'operations.supply.requisition.decide'
                      OR i.subject_id=NULLIF(current_setting('medflow.supply_requisition_id',true),'')::uuid
                    )
                  )
                )
           )
         )
       )
  )
$function$;

-- The original module policy allowed only read/decision permissions. Keep those
-- checks and add only the workflow permissions needed by the actual workflow API.
DROP POLICY IF EXISTS workflow_task_supply_requisition_select ON workflow.tasks;
CREATE POLICY workflow_task_supply_requisition_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      (current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
        AND workflow.is_supply_requisition_workflow_subject(
          workflow.tasks.tenant_id, workflow.tasks.facility_id, workflow.tasks.purpose_code,
          workflow.tasks.workflow_instance_id, NULL))
      OR
      (current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
        AND workflow.is_supply_requisition_workflow_subject(
          workflow.tasks.tenant_id, workflow.tasks.facility_id, workflow.tasks.purpose_code,
          workflow.tasks.workflow_instance_id,
          NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid))
      OR
      (current_setting('medflow.permission_code', true) IN (
        'workflow.instance.read','workflow.task.read','workflow.task.claim',
        'workflow.task.update','workflow.task.escalate',
        'workflow.handoff.create','workflow.handoff.read',
        'workflow.handoff.respond','workflow.handoff.cancel'
      ) AND workflow.is_supply_requisition_workflow_subject(
        workflow.tasks.tenant_id, workflow.tasks.facility_id, workflow.tasks.purpose_code,
        workflow.tasks.workflow_instance_id, NULL))
    )
  );

-- The workflow-start transaction must be able to select its just-inserted
-- instance while it links the requisition, but only for the request id in the
-- transaction-local GUC. All other reads remain governed by the existing rules.
DROP POLICY IF EXISTS workflow_instance_supply_requisition_select ON workflow.instances;
CREATE POLICY workflow_instance_supply_requisition_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      (current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
        AND subject_type = 'supply_requisition')
      OR
      (current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
        AND subject_type = 'supply_requisition'
        AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid)
      OR
      (current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND subject_type = 'supply_requisition'
        AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid)
    )
  );
