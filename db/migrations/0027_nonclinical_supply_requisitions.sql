-- Non-clinical supply requisitions reuse the durable workflow/task runtime.
-- This migration does not create inventory balances, purchase orders or payment execution.

ALTER TABLE workflow.instances
  DROP CONSTRAINT workflow_instance_subject_type_check,
  DROP CONSTRAINT workflow_instance_subject_shape_check;
ALTER TABLE workflow.instances
  ADD CONSTRAINT workflow_instance_subject_type_check
    CHECK (subject_type IN ('encounter', 'maintenance_request', 'supply_requisition')),
  ADD CONSTRAINT workflow_instance_subject_shape_check
    CHECK (
      (subject_type = 'encounter'
       AND patient_id IS NOT NULL
       AND encounter_id IS NOT NULL
       AND subject_id = encounter_id
       AND safety_policy_code IS NOT NULL
       AND safety_policy_version IS NOT NULL
       AND safety_policy_sha256 IS NOT NULL)
      OR
      (subject_type IN ('maintenance_request', 'supply_requisition')
       AND patient_id IS NULL
       AND encounter_id IS NULL
       AND safety_policy_code IS NULL
       AND safety_policy_version IS NULL
       AND safety_policy_sha256 IS NULL)
    );

CREATE UNIQUE INDEX workflow_supply_requisition_single_active_instance
  ON workflow.instances(tenant_id, facility_id, purpose_code, subject_id)
  WHERE subject_type = 'supply_requisition'
    AND status NOT IN ('cancelled', 'failed_terminal');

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
    'organization.profile.activate', 'organization.commissioning.read',
    'piset.read', 'piset.aggregate.import', 'piset.alert.review',
    'operations.maintenance.asset.read', 'operations.maintenance.asset.create',
    'operations.maintenance.request.read', 'operations.maintenance.request.create',
    'operations.maintenance.request.verify',
    'operations.supply.catalog.read', 'operations.supply.catalog.create',
    'operations.supply.requisition.read', 'operations.supply.requisition.create',
    'operations.supply.requisition.decide'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN (
    'patient.create', 'encounter.create', 'encounter.update', 'bed.assign',
    'patient.identity.match', 'patient.identity.adjudicate',
    'capture.import.create', 'capture.import.review',
    'capture.media.create', 'capture.media.review', 'capture.media.delete',
    'capture.media.retention',
    'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
    'workflow.task.escalate', 'workflow.stage.advance',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'operations.maintenance.asset.create', 'operations.maintenance.request.create',
    'operations.maintenance.request.verify',
    'operations.supply.catalog.create', 'operations.supply.requisition.create',
    'operations.supply.requisition.decide'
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
    'institution_profile', 'commissioning_preflight', 'piset_import_batch', 'piset_alert',
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request',
    'supply_catalog_item', 'supply_requisition'
  ));

CREATE TABLE operations.supply_catalog_items (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  item_code text NOT NULL CHECK (item_code ~ '^[A-Za-z][A-Za-z0-9._-]{1,63}$'),
  category text NOT NULL CHECK (category IN (
    'office_supply', 'cleaning_supply', 'linen_supply', 'food_service_supply',
    'facility_maintenance', 'it_supply', 'general_nonclinical'
  )),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 2 AND 120),
  unit_code text NOT NULL CHECK (unit_code IN (
    'each', 'box', 'pack', 'pair', 'roll', 'liter', 'kilogram',
    'meter', 'set', 'carton', 'bottle'
  )),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, item_code),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE operations.supply_requisitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'operations' CHECK (purpose_code = 'operations'),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  requesting_service_code text NOT NULL CHECK (requesting_service_code ~ '^[A-Za-z][A-Za-z0-9._-]{1,63}$'),
  delivery_location_code text NOT NULL CHECK (delivery_location_code ~ '^[A-Za-z][A-Za-z0-9._-]{1,63}$'),
  priority text NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  reason_code text NOT NULL CHECK (reason_code IN (
    'routine_replenishment', 'unplanned_consumption', 'service_opening',
    'damaged_or_expired_stock', 'other'
  )),
  due_at timestamptz,
  line_count integer NOT NULL CHECK (line_count BETWEEN 1 AND 20),
  workflow_instance_id uuid,
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  decision_reason_code text,
  decision_evidence_type text,
  decision_source_system_code text,
  decision_source_reference text,
  decision_source_sha256 text,
  decided_by_issuer text,
  decided_by_subject text,
  decided_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, workflow_instance_id)
    REFERENCES workflow.instances(tenant_id, facility_id, purpose_code, id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (decided_by_issuer, decided_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (approval_status = 'pending'
      AND decision_reason_code IS NULL
      AND decision_evidence_type IS NULL
      AND decision_source_system_code IS NULL
      AND decision_source_reference IS NULL
      AND decision_source_sha256 IS NULL
      AND decided_by_issuer IS NULL
      AND decided_by_subject IS NULL
      AND decided_at IS NULL)
    OR
    (approval_status IN ('approved', 'rejected')
      AND decision_reason_code IS NOT NULL
      AND ((approval_status = 'approved' AND decision_reason_code IN (
        'approved_need_confirmed', 'approved_budget_reviewed', 'approved_stock_checked'
      )) OR (approval_status = 'rejected' AND decision_reason_code IN (
        'rejected_duplicate', 'rejected_budget_unavailable', 'rejected_not_justified',
        'rejected_outside_scope', 'rejected_catalog_item_unavailable'
      )))
      AND decision_evidence_type IS NOT NULL
      AND decision_evidence_type IN ('need_assessment', 'budget_review', 'stock_check', 'authorization_record')
      AND decision_source_system_code IS NOT NULL
      AND decision_source_system_code IN ('institution_dms', 'finance_system', 'inventory_system', 'procurement_portal')
      AND decision_source_reference IS NOT NULL
      AND decision_source_reference ~ '^urn:medflow:source:supply:[A-Za-z0-9._:-]{3,160}$'
      AND decision_source_sha256 IS NOT NULL
      AND decision_source_sha256 ~ '^[a-f0-9]{64}      AND decided_by_subject IS NOT NULL
      AND decided_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX supply_requisition_workflow_instance_unique
  ON operations.supply_requisitions(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;
CREATE INDEX supply_requisition_pending_idx
  ON operations.supply_requisitions(tenant_id, facility_id, created_at DESC)
  WHERE approval_status = 'pending';
CREATE INDEX supply_catalog_category_idx
  ON operations.supply_catalog_items(tenant_id, facility_id, category, item_code)
  WHERE status = 'active';

CREATE TABLE operations.supply_requisition_lines (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  requisition_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no BETWEEN 1 AND 20),
  catalog_item_id uuid NOT NULL,
  item_code_snapshot text NOT NULL,
  item_label_snapshot text NOT NULL,
  category_snapshot text NOT NULL CHECK (category_snapshot IN (
    'office_supply', 'cleaning_supply', 'linen_supply', 'food_service_supply',
    'facility_maintenance', 'it_supply', 'general_nonclinical'
  )),
  unit_code_snapshot text NOT NULL CHECK (unit_code_snapshot IN (
    'each', 'box', 'pack', 'pair', 'roll', 'liter', 'kilogram',
    'meter', 'set', 'carton', 'bottle'
  )),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, requisition_id, line_no),
  UNIQUE (tenant_id, facility_id, requisition_id, catalog_item_id),
  FOREIGN KEY (tenant_id, facility_id, requisition_id)
    REFERENCES operations.supply_requisitions(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, catalog_item_id)
    REFERENCES operations.supply_catalog_items(tenant_id, facility_id, id)
);

CREATE OR REPLACE FUNCTION operations.assert_supply_requisition_line_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, operations
AS $function$
DECLARE
  v_tenant_id uuid;
  v_facility_id uuid;
  v_requisition_id uuid;
  v_expected integer;
  v_actual integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant_id := OLD.tenant_id;
    v_facility_id := OLD.facility_id;
    v_requisition_id := OLD.requisition_id;
  ELSIF TG_TABLE_NAME = 'supply_requisitions' THEN
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.id;
  ELSE
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.requisition_id;
  END IF;

  SELECT line_count INTO v_expected
    FROM operations.supply_requisitions
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND id = v_requisition_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_actual
    FROM operations.supply_requisition_lines
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND requisition_id = v_requisition_id;
  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'supply requisition line count does not match declared line_count'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$function$;

CREATE CONSTRAINT TRIGGER supply_requisition_line_count_header
  AFTER INSERT ON operations.supply_requisitions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();
CREATE CONSTRAINT TRIGGER supply_requisition_line_count_lines
  AFTER INSERT OR UPDATE OR DELETE ON operations.supply_requisition_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();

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
    )
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = p_tenant_id
         AND i.facility_id = p_facility_id
         AND i.purpose_code = p_purpose_code
         AND i.id = p_workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND (p_supply_requisition_id IS NULL OR i.subject_id = p_supply_requisition_id)
    )
$function$;
REVOKE ALL ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) TO medflow_app;

-- A second permissive insert policy extends the original encounter/maintenance subject policy.
CREATE POLICY workflow_instance_supply_requisition_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND subject_type = 'supply_requisition'
    AND patient_id IS NULL AND encounter_id IS NULL
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
  );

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
    )
  );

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
    )
  );

CREATE POLICY supply_requisition_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'in_progress'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'completed'
  );

CREATE POLICY outbox_append_supply_requisition_decision ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'workflow'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = integration.outbox_events.tenant_id
         AND i.facility_id = integration.outbox_events.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = integration.outbox_events.aggregate_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    )
  );

CREATE POLICY audit_supply_requisition_resources ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND resource_type IN ('supply_catalog_item', 'supply_requisition')
    AND current_setting('medflow.permission_code', true) IN (
      'operations.supply.catalog.create', 'operations.supply.catalog.read',
      'operations.supply.requisition.create', 'operations.supply.requisition.read',
      'operations.supply.requisition.decide', 'workflow.instance.start'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_instance_stage_advance()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.pathway_id IS DISTINCT FROM OLD.pathway_id
     OR NEW.pathway_version IS DISTINCT FROM OLD.pathway_version
     OR NEW.definition_sha256 IS DISTINCT FROM OLD.definition_sha256
     OR NEW.safety_policy_code IS DISTINCT FROM OLD.safety_policy_code
     OR NEW.safety_policy_version IS DISTINCT FROM OLD.safety_policy_version
     OR NEW.safety_policy_sha256 IS DISTINCT FROM OLD.safety_policy_sha256
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.subject_type IS DISTINCT FROM OLD.subject_type
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.started_by_issuer IS DISTINCT FROM OLD.started_by_issuer
     OR NEW.started_by_subject IS DISTINCT FROM OLD.started_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow instance identity and version fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission IN (
    'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ) THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task commands may only update the workflow aggregate version'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.stage.advance' THEN
    IF OLD.subject_type = 'supply_requisition'
       OR NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage
       OR OLD.status NOT IN ('in_progress', 'waiting_external', 'needs_human_review')
       OR NEW.status NOT IN ('in_progress', 'completed')
       OR (NEW.status = 'completed' AND NEW.completed_at IS NULL)
       OR (NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'supply requisitions cannot bypass the independent decision command; workflow stage transition is invalid'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.maintenance.request.verify' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'maintenance_request'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.maintenance_requests r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.verified_at IS NOT NULL
            AND r.verification_evidence_type IS NOT NULL
            AND r.verification_source_code IS NOT NULL
            AND r.verification_source_ref IS NOT NULL
            AND r.verification_sha256 IS NOT NULL
            AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (
              t.owner_issuer <> current_setting('medflow.actor_issuer', true)
              OR t.owner_subject <> current_setting('medflow.actor_subject', true)
            )
       ) THEN
      RAISE EXCEPTION 'maintenance workflow closeout requires verified evidence and an independently completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.supply.requisition.decide' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'supply_requisition'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.supply_requisitions r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.approval_status IN ('approved', 'rejected')
            AND r.decision_evidence_type IS NOT NULL
            AND r.decision_source_system_code IS NOT NULL
            AND r.decision_source_reference IS NOT NULL
            AND r.decision_source_sha256 IS NOT NULL
            AND r.decided_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.decided_by_subject = current_setting('medflow.actor_subject', true)
            AND (r.created_by_issuer <> current_setting('medflow.actor_issuer', true)
                 OR r.created_by_subject <> current_setting('medflow.actor_subject', true))
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (t.owner_issuer <> current_setting('medflow.actor_issuer', true)
                 OR t.owner_subject <> current_setting('medflow.actor_subject', true))
            AND (t.owner_issuer <> r.created_by_issuer OR t.owner_subject <> r.created_by_subject)
       ) THEN
      RAISE EXCEPTION 'supply requisition closeout requires a recorded independent decision and a completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow instance update requires a specific workflow permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

ALTER TABLE operations.supply_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_catalog_items FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY supply_catalog_item_select_scoped ON operations.supply_catalog_items
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) IN (
        'operations.supply.catalog.read', 'operations.supply.requisition.create',
        'operations.supply.requisition.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY supply_catalog_item_insert_scoped ON operations.supply_catalog_items
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY supply_requisition_select_scoped ON operations.supply_requisitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.supply.requisition.decide'
        )
        AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
    )
  );

CREATE POLICY supply_requisition_insert_scoped ON operations.supply_requisitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND approval_status = 'pending'
    AND workflow_instance_id IS NULL
  );

CREATE POLICY supply_requisition_attach_workflow ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.supply_requisitions.tenant_id
         AND i.facility_id = operations.supply_requisitions.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = operations.supply_requisitions.id
    )
  );

CREATE POLICY supply_requisition_decide_scoped ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status IN ('approved', 'rejected')
    AND decision_reason_code IS NOT NULL
    AND decision_evidence_type IS NOT NULL
    AND decision_source_system_code IS NOT NULL
    AND decision_source_reference IS NOT NULL
    AND decision_source_sha256 IS NOT NULL
    AND decided_by_issuer = current_setting('medflow.actor_issuer', true)
    AND decided_by_subject = current_setting('medflow.actor_subject', true)
    AND decided_at IS NOT NULL
  );

CREATE POLICY supply_requisition_line_select_scoped ON operations.supply_requisition_lines
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND (
           current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
           OR (
             current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
             AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
             AND r.created_by_subject = current_setting('medflow.actor_subject', true)
           )
           OR (
             current_setting('medflow.permission_code', true) IN (
               'workflow.instance.start', 'operations.supply.requisition.decide'
             )
             AND r.id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
           )
         )
    )
  );

CREATE POLICY supply_requisition_line_insert_scoped ON operations.supply_requisition_lines
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.created_by_subject = current_setting('medflow.actor_subject', true)
         AND r.approval_status = 'pending'
         AND r.workflow_instance_id IS NULL
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_catalog_items TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisitions TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisition_lines TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.supply_requisitions TO medflow_app;
GRANT UPDATE (
  approval_status, decision_reason_code, decision_evidence_type,
  decision_source_system_code, decision_source_reference, decision_source_sha256,
  decided_by_issuer, decided_by_subject, decided_at, record_version, updated_at
) ON operations.supply_requisitions TO medflow_app;

      AND decision_source_sha256 IS NOT NULL
      AND decision_source_sha256 ~ '^[a-f0-9]{64}      AND decided_by_issuer IS NOT NULL
      AND decided_by_subject IS NOT NULL
      AND decided_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX supply_requisition_workflow_instance_unique
  ON operations.supply_requisitions(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;
CREATE INDEX supply_requisition_pending_idx
  ON operations.supply_requisitions(tenant_id, facility_id, created_at DESC)
  WHERE approval_status = 'pending';
CREATE INDEX supply_catalog_category_idx
  ON operations.supply_catalog_items(tenant_id, facility_id, category, item_code)
  WHERE status = 'active';

CREATE TABLE operations.supply_requisition_lines (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  requisition_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no BETWEEN 1 AND 20),
  catalog_item_id uuid NOT NULL,
  item_code_snapshot text NOT NULL,
  item_label_snapshot text NOT NULL,
  category_snapshot text NOT NULL CHECK (category_snapshot IN (
    'office_supply', 'cleaning_supply', 'linen_supply', 'food_service_supply',
    'facility_maintenance', 'it_supply', 'general_nonclinical'
  )),
  unit_code_snapshot text NOT NULL CHECK (unit_code_snapshot IN (
    'each', 'box', 'pack', 'pair', 'roll', 'liter', 'kilogram',
    'meter', 'set', 'carton', 'bottle'
  )),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, requisition_id, line_no),
  UNIQUE (tenant_id, facility_id, requisition_id, catalog_item_id),
  FOREIGN KEY (tenant_id, facility_id, requisition_id)
    REFERENCES operations.supply_requisitions(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, catalog_item_id)
    REFERENCES operations.supply_catalog_items(tenant_id, facility_id, id)
);

CREATE OR REPLACE FUNCTION operations.assert_supply_requisition_line_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, operations
AS $function$
DECLARE
  v_tenant_id uuid;
  v_facility_id uuid;
  v_requisition_id uuid;
  v_expected integer;
  v_actual integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant_id := OLD.tenant_id;
    v_facility_id := OLD.facility_id;
    v_requisition_id := OLD.requisition_id;
  ELSIF TG_TABLE_NAME = 'supply_requisitions' THEN
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.id;
  ELSE
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.requisition_id;
  END IF;

  SELECT line_count INTO v_expected
    FROM operations.supply_requisitions
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND id = v_requisition_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_actual
    FROM operations.supply_requisition_lines
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND requisition_id = v_requisition_id;
  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'supply requisition line count does not match declared line_count'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$function$;

CREATE CONSTRAINT TRIGGER supply_requisition_line_count_header
  AFTER INSERT ON operations.supply_requisitions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();
CREATE CONSTRAINT TRIGGER supply_requisition_line_count_lines
  AFTER INSERT OR UPDATE OR DELETE ON operations.supply_requisition_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();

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
    )
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = p_tenant_id
         AND i.facility_id = p_facility_id
         AND i.purpose_code = p_purpose_code
         AND i.id = p_workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND (p_supply_requisition_id IS NULL OR i.subject_id = p_supply_requisition_id)
    )
$function$;
REVOKE ALL ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) TO medflow_app;

-- A second permissive insert policy extends the original encounter/maintenance subject policy.
CREATE POLICY workflow_instance_supply_requisition_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND subject_type = 'supply_requisition'
    AND patient_id IS NULL AND encounter_id IS NULL
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
  );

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
    )
  );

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
    )
  );

CREATE POLICY supply_requisition_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'in_progress'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'completed'
  );

CREATE POLICY outbox_append_supply_requisition_decision ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'workflow'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = integration.outbox_events.tenant_id
         AND i.facility_id = integration.outbox_events.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = integration.outbox_events.aggregate_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    )
  );

CREATE POLICY audit_supply_requisition_resources ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND resource_type IN ('supply_catalog_item', 'supply_requisition')
    AND current_setting('medflow.permission_code', true) IN (
      'operations.supply.catalog.create', 'operations.supply.catalog.read',
      'operations.supply.requisition.create', 'operations.supply.requisition.read',
      'operations.supply.requisition.decide'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_instance_stage_advance()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.pathway_id IS DISTINCT FROM OLD.pathway_id
     OR NEW.pathway_version IS DISTINCT FROM OLD.pathway_version
     OR NEW.definition_sha256 IS DISTINCT FROM OLD.definition_sha256
     OR NEW.safety_policy_code IS DISTINCT FROM OLD.safety_policy_code
     OR NEW.safety_policy_version IS DISTINCT FROM OLD.safety_policy_version
     OR NEW.safety_policy_sha256 IS DISTINCT FROM OLD.safety_policy_sha256
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.subject_type IS DISTINCT FROM OLD.subject_type
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.started_by_issuer IS DISTINCT FROM OLD.started_by_issuer
     OR NEW.started_by_subject IS DISTINCT FROM OLD.started_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow instance identity and version fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission IN (
    'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ) THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task commands may only update the workflow aggregate version'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.stage.advance' THEN
    IF OLD.subject_type = 'supply_requisition'
       OR NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage
       OR OLD.status NOT IN ('in_progress', 'waiting_external', 'needs_human_review')
       OR NEW.status NOT IN ('in_progress', 'completed')
       OR (NEW.status = 'completed' AND NEW.completed_at IS NULL)
       OR (NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'supply requisitions cannot bypass the independent decision command; workflow stage transition is invalid'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.maintenance.request.verify' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'maintenance_request'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.maintenance_requests r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.verified_at IS NOT NULL
            AND r.verification_evidence_type IS NOT NULL
            AND r.verification_source_code IS NOT NULL
            AND r.verification_source_ref IS NOT NULL
            AND r.verification_sha256 IS NOT NULL
            AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (
              t.owner_issuer <> current_setting('medflow.actor_issuer', true)
              OR t.owner_subject <> current_setting('medflow.actor_subject', true)
            )
       ) THEN
      RAISE EXCEPTION 'maintenance workflow closeout requires verified evidence and an independently completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.supply.requisition.decide' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'supply_requisition'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.supply_requisitions r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.approval_status IN ('approved', 'rejected')
            AND r.decision_evidence_type IS NOT NULL
            AND r.decision_source_system_code IS NOT NULL
            AND r.decision_source_reference IS NOT NULL
            AND r.decision_source_sha256 IS NOT NULL
            AND r.decided_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.decided_by_subject = current_setting('medflow.actor_subject', true)
            AND (r.created_by_issuer <> current_setting('medflow.actor_issuer', true)
                 OR r.created_by_subject <> current_setting('medflow.actor_subject', true))
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (t.owner_issuer <> current_setting('medflow.actor_issuer', true)
                 OR t.owner_subject <> current_setting('medflow.actor_subject', true))
            AND (t.owner_issuer <> r.created_by_issuer OR t.owner_subject <> r.created_by_subject)
       ) THEN
      RAISE EXCEPTION 'supply requisition closeout requires a recorded independent decision and a completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow instance update requires a specific workflow permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

ALTER TABLE operations.supply_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_catalog_items FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY supply_catalog_item_select_scoped ON operations.supply_catalog_items
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) IN (
        'operations.supply.catalog.read', 'operations.supply.requisition.create',
        'operations.supply.requisition.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY supply_catalog_item_insert_scoped ON operations.supply_catalog_items
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY supply_requisition_select_scoped ON operations.supply_requisitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.supply.requisition.decide'
        )
        AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
    )
  );

CREATE POLICY supply_requisition_insert_scoped ON operations.supply_requisitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND approval_status = 'pending'
    AND workflow_instance_id IS NULL
  );

CREATE POLICY supply_requisition_attach_workflow ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.supply_requisitions.tenant_id
         AND i.facility_id = operations.supply_requisitions.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = operations.supply_requisitions.id
    )
  );

CREATE POLICY supply_requisition_decide_scoped ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status IN ('approved', 'rejected')
    AND decision_reason_code IS NOT NULL
    AND decision_evidence_type IS NOT NULL
    AND decision_source_system_code IS NOT NULL
    AND decision_source_reference IS NOT NULL
    AND decision_source_sha256 IS NOT NULL
    AND decided_by_issuer = current_setting('medflow.actor_issuer', true)
    AND decided_by_subject = current_setting('medflow.actor_subject', true)
    AND decided_at IS NOT NULL
  );

CREATE POLICY supply_requisition_line_select_scoped ON operations.supply_requisition_lines
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND (
           current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
           OR (
             current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
             AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
             AND r.created_by_subject = current_setting('medflow.actor_subject', true)
           )
           OR (
             current_setting('medflow.permission_code', true) IN (
               'workflow.instance.start', 'operations.supply.requisition.decide'
             )
             AND r.id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
           )
         )
    )
  );

CREATE POLICY supply_requisition_line_insert_scoped ON operations.supply_requisition_lines
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.created_by_subject = current_setting('medflow.actor_subject', true)
         AND r.approval_status = 'pending'
         AND r.workflow_instance_id IS NULL
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_catalog_items TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisitions TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisition_lines TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.supply_requisitions TO medflow_app;
GRANT UPDATE (
  approval_status, decision_reason_code, decision_evidence_type,
  decision_source_system_code, decision_source_reference, decision_source_sha256,
  decided_by_issuer, decided_by_subject, decided_at, record_version, updated_at
) ON operations.supply_requisitions TO medflow_app;

      AND decided_by_issuer IS NOT NULL
      AND decided_by_subject IS NOT NULL
      AND decided_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX supply_requisition_workflow_instance_unique
  ON operations.supply_requisitions(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;
CREATE INDEX supply_requisition_pending_idx
  ON operations.supply_requisitions(tenant_id, facility_id, created_at DESC)
  WHERE approval_status = 'pending';
CREATE INDEX supply_catalog_category_idx
  ON operations.supply_catalog_items(tenant_id, facility_id, category, item_code)
  WHERE status = 'active';

CREATE TABLE operations.supply_requisition_lines (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  requisition_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no BETWEEN 1 AND 20),
  catalog_item_id uuid NOT NULL,
  item_code_snapshot text NOT NULL,
  item_label_snapshot text NOT NULL,
  category_snapshot text NOT NULL CHECK (category_snapshot IN (
    'office_supply', 'cleaning_supply', 'linen_supply', 'food_service_supply',
    'facility_maintenance', 'it_supply', 'general_nonclinical'
  )),
  unit_code_snapshot text NOT NULL CHECK (unit_code_snapshot IN (
    'each', 'box', 'pack', 'pair', 'roll', 'liter', 'kilogram',
    'meter', 'set', 'carton', 'bottle'
  )),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, requisition_id, line_no),
  UNIQUE (tenant_id, facility_id, requisition_id, catalog_item_id),
  FOREIGN KEY (tenant_id, facility_id, requisition_id)
    REFERENCES operations.supply_requisitions(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, catalog_item_id)
    REFERENCES operations.supply_catalog_items(tenant_id, facility_id, id)
);

CREATE OR REPLACE FUNCTION operations.assert_supply_requisition_line_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, operations
AS $function$
DECLARE
  v_tenant_id uuid;
  v_facility_id uuid;
  v_requisition_id uuid;
  v_expected integer;
  v_actual integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant_id := OLD.tenant_id;
    v_facility_id := OLD.facility_id;
    v_requisition_id := OLD.requisition_id;
  ELSIF TG_TABLE_NAME = 'supply_requisitions' THEN
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.id;
  ELSE
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.requisition_id;
  END IF;

  SELECT line_count INTO v_expected
    FROM operations.supply_requisitions
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND id = v_requisition_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_actual
    FROM operations.supply_requisition_lines
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND requisition_id = v_requisition_id;
  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'supply requisition line count does not match declared line_count'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$function$;

CREATE CONSTRAINT TRIGGER supply_requisition_line_count_header
  AFTER INSERT ON operations.supply_requisitions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();
CREATE CONSTRAINT TRIGGER supply_requisition_line_count_lines
  AFTER INSERT OR UPDATE OR DELETE ON operations.supply_requisition_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();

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
    )
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = p_tenant_id
         AND i.facility_id = p_facility_id
         AND i.purpose_code = p_purpose_code
         AND i.id = p_workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND (p_supply_requisition_id IS NULL OR i.subject_id = p_supply_requisition_id)
    )
$function$;
REVOKE ALL ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) TO medflow_app;

-- A second permissive insert policy extends the original encounter/maintenance subject policy.
CREATE POLICY workflow_instance_supply_requisition_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND subject_type = 'supply_requisition'
    AND patient_id IS NULL AND encounter_id IS NULL
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
  );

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
    )
  );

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
    )
  );

CREATE POLICY supply_requisition_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'in_progress'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'completed'
  );

CREATE POLICY outbox_append_supply_requisition_decision ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'workflow'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = integration.outbox_events.tenant_id
         AND i.facility_id = integration.outbox_events.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = integration.outbox_events.aggregate_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    )
  );

CREATE POLICY audit_supply_requisition_resources ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND resource_type IN ('supply_catalog_item', 'supply_requisition')
    AND current_setting('medflow.permission_code', true) IN (
      'operations.supply.catalog.create', 'operations.supply.catalog.read',
      'operations.supply.requisition.create', 'operations.supply.requisition.read',
      'operations.supply.requisition.decide'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_instance_stage_advance()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.pathway_id IS DISTINCT FROM OLD.pathway_id
     OR NEW.pathway_version IS DISTINCT FROM OLD.pathway_version
     OR NEW.definition_sha256 IS DISTINCT FROM OLD.definition_sha256
     OR NEW.safety_policy_code IS DISTINCT FROM OLD.safety_policy_code
     OR NEW.safety_policy_version IS DISTINCT FROM OLD.safety_policy_version
     OR NEW.safety_policy_sha256 IS DISTINCT FROM OLD.safety_policy_sha256
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.subject_type IS DISTINCT FROM OLD.subject_type
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.started_by_issuer IS DISTINCT FROM OLD.started_by_issuer
     OR NEW.started_by_subject IS DISTINCT FROM OLD.started_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow instance identity and version fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission IN (
    'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ) THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task commands may only update the workflow aggregate version'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.stage.advance' THEN
    IF OLD.subject_type = 'supply_requisition'
       OR NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage
       OR OLD.status NOT IN ('in_progress', 'waiting_external', 'needs_human_review')
       OR NEW.status NOT IN ('in_progress', 'completed')
       OR (NEW.status = 'completed' AND NEW.completed_at IS NULL)
       OR (NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'supply requisitions cannot bypass the independent decision command; workflow stage transition is invalid'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.maintenance.request.verify' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'maintenance_request'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.maintenance_requests r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.verified_at IS NOT NULL
            AND r.verification_evidence_type IS NOT NULL
            AND r.verification_source_code IS NOT NULL
            AND r.verification_source_ref IS NOT NULL
            AND r.verification_sha256 IS NOT NULL
            AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (
              t.owner_issuer <> current_setting('medflow.actor_issuer', true)
              OR t.owner_subject <> current_setting('medflow.actor_subject', true)
            )
       ) THEN
      RAISE EXCEPTION 'maintenance workflow closeout requires verified evidence and an independently completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.supply.requisition.decide' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'supply_requisition'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.supply_requisitions r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.approval_status IN ('approved', 'rejected')
            AND r.decision_evidence_type IS NOT NULL
            AND r.decision_source_system_code IS NOT NULL
            AND r.decision_source_reference IS NOT NULL
            AND r.decision_source_sha256 IS NOT NULL
            AND r.decided_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.decided_by_subject = current_setting('medflow.actor_subject', true)
            AND (r.created_by_issuer <> current_setting('medflow.actor_issuer', true)
                 OR r.created_by_subject <> current_setting('medflow.actor_subject', true))
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (t.owner_issuer <> current_setting('medflow.actor_issuer', true)
                 OR t.owner_subject <> current_setting('medflow.actor_subject', true))
            AND (t.owner_issuer <> r.created_by_issuer OR t.owner_subject <> r.created_by_subject)
       ) THEN
      RAISE EXCEPTION 'supply requisition closeout requires a recorded independent decision and a completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow instance update requires a specific workflow permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

ALTER TABLE operations.supply_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_catalog_items FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY supply_catalog_item_select_scoped ON operations.supply_catalog_items
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) IN (
        'operations.supply.catalog.read', 'operations.supply.requisition.create',
        'operations.supply.requisition.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY supply_catalog_item_insert_scoped ON operations.supply_catalog_items
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY supply_requisition_select_scoped ON operations.supply_requisitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.supply.requisition.decide'
        )
        AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
    )
  );

CREATE POLICY supply_requisition_insert_scoped ON operations.supply_requisitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND approval_status = 'pending'
    AND workflow_instance_id IS NULL
  );

CREATE POLICY supply_requisition_attach_workflow ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.supply_requisitions.tenant_id
         AND i.facility_id = operations.supply_requisitions.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = operations.supply_requisitions.id
    )
  );

CREATE POLICY supply_requisition_decide_scoped ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status IN ('approved', 'rejected')
    AND decision_reason_code IS NOT NULL
    AND decision_evidence_type IS NOT NULL
    AND decision_source_system_code IS NOT NULL
    AND decision_source_reference IS NOT NULL
    AND decision_source_sha256 IS NOT NULL
    AND decided_by_issuer = current_setting('medflow.actor_issuer', true)
    AND decided_by_subject = current_setting('medflow.actor_subject', true)
    AND decided_at IS NOT NULL
  );

CREATE POLICY supply_requisition_line_select_scoped ON operations.supply_requisition_lines
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND (
           current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
           OR (
             current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
             AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
             AND r.created_by_subject = current_setting('medflow.actor_subject', true)
           )
           OR (
             current_setting('medflow.permission_code', true) IN (
               'workflow.instance.start', 'operations.supply.requisition.decide'
             )
             AND r.id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
           )
         )
    )
  );

CREATE POLICY supply_requisition_line_insert_scoped ON operations.supply_requisition_lines
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.created_by_subject = current_setting('medflow.actor_subject', true)
         AND r.approval_status = 'pending'
         AND r.workflow_instance_id IS NULL
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_catalog_items TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisitions TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisition_lines TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.supply_requisitions TO medflow_app;
GRANT UPDATE (
  approval_status, decision_reason_code, decision_evidence_type,
  decision_source_system_code, decision_source_reference, decision_source_sha256,
  decided_by_issuer, decided_by_subject, decided_at, record_version, updated_at
) ON operations.supply_requisitions TO medflow_app;

      AND decided_by_issuer IS NOT NULL
      AND decided_by_subject IS NOT NULL
      AND decided_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX supply_requisition_workflow_instance_unique
  ON operations.supply_requisitions(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;
CREATE INDEX supply_requisition_pending_idx
  ON operations.supply_requisitions(tenant_id, facility_id, created_at DESC)
  WHERE approval_status = 'pending';
CREATE INDEX supply_catalog_category_idx
  ON operations.supply_catalog_items(tenant_id, facility_id, category, item_code)
  WHERE status = 'active';

CREATE TABLE operations.supply_requisition_lines (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  requisition_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no BETWEEN 1 AND 20),
  catalog_item_id uuid NOT NULL,
  item_code_snapshot text NOT NULL,
  item_label_snapshot text NOT NULL,
  category_snapshot text NOT NULL CHECK (category_snapshot IN (
    'office_supply', 'cleaning_supply', 'linen_supply', 'food_service_supply',
    'facility_maintenance', 'it_supply', 'general_nonclinical'
  )),
  unit_code_snapshot text NOT NULL CHECK (unit_code_snapshot IN (
    'each', 'box', 'pack', 'pair', 'roll', 'liter', 'kilogram',
    'meter', 'set', 'carton', 'bottle'
  )),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, requisition_id, line_no),
  UNIQUE (tenant_id, facility_id, requisition_id, catalog_item_id),
  FOREIGN KEY (tenant_id, facility_id, requisition_id)
    REFERENCES operations.supply_requisitions(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, catalog_item_id)
    REFERENCES operations.supply_catalog_items(tenant_id, facility_id, id)
);

CREATE OR REPLACE FUNCTION operations.assert_supply_requisition_line_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, operations
AS $function$
DECLARE
  v_tenant_id uuid;
  v_facility_id uuid;
  v_requisition_id uuid;
  v_expected integer;
  v_actual integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant_id := OLD.tenant_id;
    v_facility_id := OLD.facility_id;
    v_requisition_id := OLD.requisition_id;
  ELSIF TG_TABLE_NAME = 'supply_requisitions' THEN
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.id;
  ELSE
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.requisition_id;
  END IF;

  SELECT line_count INTO v_expected
    FROM operations.supply_requisitions
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND id = v_requisition_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_actual
    FROM operations.supply_requisition_lines
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND requisition_id = v_requisition_id;
  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'supply requisition line count does not match declared line_count'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$function$;

CREATE CONSTRAINT TRIGGER supply_requisition_line_count_header
  AFTER INSERT ON operations.supply_requisitions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();
CREATE CONSTRAINT TRIGGER supply_requisition_line_count_lines
  AFTER INSERT OR UPDATE OR DELETE ON operations.supply_requisition_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();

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
    )
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = p_tenant_id
         AND i.facility_id = p_facility_id
         AND i.purpose_code = p_purpose_code
         AND i.id = p_workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND (p_supply_requisition_id IS NULL OR i.subject_id = p_supply_requisition_id)
    )
$function$;
REVOKE ALL ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) TO medflow_app;

-- A second permissive insert policy extends the original encounter/maintenance subject policy.
CREATE POLICY workflow_instance_supply_requisition_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND subject_type = 'supply_requisition'
    AND patient_id IS NULL AND encounter_id IS NULL
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
  );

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
    )
  );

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
    )
  );

CREATE POLICY supply_requisition_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'in_progress'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'completed'
  );

CREATE POLICY outbox_append_supply_requisition_decision ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'workflow'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = integration.outbox_events.tenant_id
         AND i.facility_id = integration.outbox_events.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = integration.outbox_events.aggregate_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    )
  );

CREATE POLICY audit_supply_requisition_resources ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND resource_type IN ('supply_catalog_item', 'supply_requisition')
    AND current_setting('medflow.permission_code', true) IN (
      'operations.supply.catalog.create', 'operations.supply.catalog.read',
      'operations.supply.requisition.create', 'operations.supply.requisition.read',
      'operations.supply.requisition.decide'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_instance_stage_advance()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.pathway_id IS DISTINCT FROM OLD.pathway_id
     OR NEW.pathway_version IS DISTINCT FROM OLD.pathway_version
     OR NEW.definition_sha256 IS DISTINCT FROM OLD.definition_sha256
     OR NEW.safety_policy_code IS DISTINCT FROM OLD.safety_policy_code
     OR NEW.safety_policy_version IS DISTINCT FROM OLD.safety_policy_version
     OR NEW.safety_policy_sha256 IS DISTINCT FROM OLD.safety_policy_sha256
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.subject_type IS DISTINCT FROM OLD.subject_type
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.started_by_issuer IS DISTINCT FROM OLD.started_by_issuer
     OR NEW.started_by_subject IS DISTINCT FROM OLD.started_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow instance identity and version fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission IN (
    'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ) THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task commands may only update the workflow aggregate version'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.stage.advance' THEN
    IF OLD.subject_type = 'supply_requisition'
       OR NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage
       OR OLD.status NOT IN ('in_progress', 'waiting_external', 'needs_human_review')
       OR NEW.status NOT IN ('in_progress', 'completed')
       OR (NEW.status = 'completed' AND NEW.completed_at IS NULL)
       OR (NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'supply requisitions cannot bypass the independent decision command; workflow stage transition is invalid'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.maintenance.request.verify' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'maintenance_request'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.maintenance_requests r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.verified_at IS NOT NULL
            AND r.verification_evidence_type IS NOT NULL
            AND r.verification_source_code IS NOT NULL
            AND r.verification_source_ref IS NOT NULL
            AND r.verification_sha256 IS NOT NULL
            AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (
              t.owner_issuer <> current_setting('medflow.actor_issuer', true)
              OR t.owner_subject <> current_setting('medflow.actor_subject', true)
            )
       ) THEN
      RAISE EXCEPTION 'maintenance workflow closeout requires verified evidence and an independently completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.supply.requisition.decide' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'supply_requisition'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.supply_requisitions r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.approval_status IN ('approved', 'rejected')
            AND r.decision_evidence_type IS NOT NULL
            AND r.decision_source_system_code IS NOT NULL
            AND r.decision_source_reference IS NOT NULL
            AND r.decision_source_sha256 IS NOT NULL
            AND r.decided_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.decided_by_subject = current_setting('medflow.actor_subject', true)
            AND (r.created_by_issuer <> current_setting('medflow.actor_issuer', true)
                 OR r.created_by_subject <> current_setting('medflow.actor_subject', true))
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (t.owner_issuer <> current_setting('medflow.actor_issuer', true)
                 OR t.owner_subject <> current_setting('medflow.actor_subject', true))
            AND (t.owner_issuer <> r.created_by_issuer OR t.owner_subject <> r.created_by_subject)
       ) THEN
      RAISE EXCEPTION 'supply requisition closeout requires a recorded independent decision and a completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow instance update requires a specific workflow permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

ALTER TABLE operations.supply_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_catalog_items FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY supply_catalog_item_select_scoped ON operations.supply_catalog_items
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) IN (
        'operations.supply.catalog.read', 'operations.supply.requisition.create',
        'operations.supply.requisition.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY supply_catalog_item_insert_scoped ON operations.supply_catalog_items
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY supply_requisition_select_scoped ON operations.supply_requisitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.supply.requisition.decide'
        )
        AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
    )
  );

CREATE POLICY supply_requisition_insert_scoped ON operations.supply_requisitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND approval_status = 'pending'
    AND workflow_instance_id IS NULL
  );

CREATE POLICY supply_requisition_attach_workflow ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.supply_requisitions.tenant_id
         AND i.facility_id = operations.supply_requisitions.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = operations.supply_requisitions.id
    )
  );

CREATE POLICY supply_requisition_decide_scoped ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status IN ('approved', 'rejected')
    AND decision_reason_code IS NOT NULL
    AND decision_evidence_type IS NOT NULL
    AND decision_source_system_code IS NOT NULL
    AND decision_source_reference IS NOT NULL
    AND decision_source_sha256 IS NOT NULL
    AND decided_by_issuer = current_setting('medflow.actor_issuer', true)
    AND decided_by_subject = current_setting('medflow.actor_subject', true)
    AND decided_at IS NOT NULL
  );

CREATE POLICY supply_requisition_line_select_scoped ON operations.supply_requisition_lines
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND (
           current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
           OR (
             current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
             AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
             AND r.created_by_subject = current_setting('medflow.actor_subject', true)
           )
           OR (
             current_setting('medflow.permission_code', true) IN (
               'workflow.instance.start', 'operations.supply.requisition.decide'
             )
             AND r.id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
           )
         )
    )
  );

CREATE POLICY supply_requisition_line_insert_scoped ON operations.supply_requisition_lines
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.created_by_subject = current_setting('medflow.actor_subject', true)
         AND r.approval_status = 'pending'
         AND r.workflow_instance_id IS NULL
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_catalog_items TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisitions TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisition_lines TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.supply_requisitions TO medflow_app;
GRANT UPDATE (
  approval_status, decision_reason_code, decision_evidence_type,
  decision_source_system_code, decision_source_reference, decision_source_sha256,
  decided_by_issuer, decided_by_subject, decided_at, record_version, updated_at
) ON operations.supply_requisitions TO medflow_app;

      AND decision_source_sha256 IS NOT NULL
      AND decision_source_sha256 ~ '^[a-f0-9]{64}      AND decided_by_issuer IS NOT NULL
      AND decided_by_subject IS NOT NULL
      AND decided_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX supply_requisition_workflow_instance_unique
  ON operations.supply_requisitions(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;
CREATE INDEX supply_requisition_pending_idx
  ON operations.supply_requisitions(tenant_id, facility_id, created_at DESC)
  WHERE approval_status = 'pending';
CREATE INDEX supply_catalog_category_idx
  ON operations.supply_catalog_items(tenant_id, facility_id, category, item_code)
  WHERE status = 'active';

CREATE TABLE operations.supply_requisition_lines (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  requisition_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no BETWEEN 1 AND 20),
  catalog_item_id uuid NOT NULL,
  item_code_snapshot text NOT NULL,
  item_label_snapshot text NOT NULL,
  category_snapshot text NOT NULL CHECK (category_snapshot IN (
    'office_supply', 'cleaning_supply', 'linen_supply', 'food_service_supply',
    'facility_maintenance', 'it_supply', 'general_nonclinical'
  )),
  unit_code_snapshot text NOT NULL CHECK (unit_code_snapshot IN (
    'each', 'box', 'pack', 'pair', 'roll', 'liter', 'kilogram',
    'meter', 'set', 'carton', 'bottle'
  )),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, requisition_id, line_no),
  UNIQUE (tenant_id, facility_id, requisition_id, catalog_item_id),
  FOREIGN KEY (tenant_id, facility_id, requisition_id)
    REFERENCES operations.supply_requisitions(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, catalog_item_id)
    REFERENCES operations.supply_catalog_items(tenant_id, facility_id, id)
);

CREATE OR REPLACE FUNCTION operations.assert_supply_requisition_line_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, operations
AS $function$
DECLARE
  v_tenant_id uuid;
  v_facility_id uuid;
  v_requisition_id uuid;
  v_expected integer;
  v_actual integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant_id := OLD.tenant_id;
    v_facility_id := OLD.facility_id;
    v_requisition_id := OLD.requisition_id;
  ELSIF TG_TABLE_NAME = 'supply_requisitions' THEN
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.id;
  ELSE
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.requisition_id;
  END IF;

  SELECT line_count INTO v_expected
    FROM operations.supply_requisitions
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND id = v_requisition_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_actual
    FROM operations.supply_requisition_lines
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND requisition_id = v_requisition_id;
  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'supply requisition line count does not match declared line_count'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$function$;

CREATE CONSTRAINT TRIGGER supply_requisition_line_count_header
  AFTER INSERT ON operations.supply_requisitions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();
CREATE CONSTRAINT TRIGGER supply_requisition_line_count_lines
  AFTER INSERT OR UPDATE OR DELETE ON operations.supply_requisition_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();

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
    )
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = p_tenant_id
         AND i.facility_id = p_facility_id
         AND i.purpose_code = p_purpose_code
         AND i.id = p_workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND (p_supply_requisition_id IS NULL OR i.subject_id = p_supply_requisition_id)
    )
$function$;
REVOKE ALL ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) TO medflow_app;

-- A second permissive insert policy extends the original encounter/maintenance subject policy.
CREATE POLICY workflow_instance_supply_requisition_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND subject_type = 'supply_requisition'
    AND patient_id IS NULL AND encounter_id IS NULL
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
  );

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
    )
  );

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
    )
  );

CREATE POLICY supply_requisition_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'in_progress'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'completed'
  );

CREATE POLICY outbox_append_supply_requisition_decision ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'workflow'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = integration.outbox_events.tenant_id
         AND i.facility_id = integration.outbox_events.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = integration.outbox_events.aggregate_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    )
  );

CREATE POLICY audit_supply_requisition_resources ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND resource_type IN ('supply_catalog_item', 'supply_requisition')
    AND current_setting('medflow.permission_code', true) IN (
      'operations.supply.catalog.create', 'operations.supply.catalog.read',
      'operations.supply.requisition.create', 'operations.supply.requisition.read',
      'operations.supply.requisition.decide'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_instance_stage_advance()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.pathway_id IS DISTINCT FROM OLD.pathway_id
     OR NEW.pathway_version IS DISTINCT FROM OLD.pathway_version
     OR NEW.definition_sha256 IS DISTINCT FROM OLD.definition_sha256
     OR NEW.safety_policy_code IS DISTINCT FROM OLD.safety_policy_code
     OR NEW.safety_policy_version IS DISTINCT FROM OLD.safety_policy_version
     OR NEW.safety_policy_sha256 IS DISTINCT FROM OLD.safety_policy_sha256
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.subject_type IS DISTINCT FROM OLD.subject_type
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.started_by_issuer IS DISTINCT FROM OLD.started_by_issuer
     OR NEW.started_by_subject IS DISTINCT FROM OLD.started_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow instance identity and version fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission IN (
    'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ) THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task commands may only update the workflow aggregate version'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.stage.advance' THEN
    IF OLD.subject_type = 'supply_requisition'
       OR NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage
       OR OLD.status NOT IN ('in_progress', 'waiting_external', 'needs_human_review')
       OR NEW.status NOT IN ('in_progress', 'completed')
       OR (NEW.status = 'completed' AND NEW.completed_at IS NULL)
       OR (NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'supply requisitions cannot bypass the independent decision command; workflow stage transition is invalid'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.maintenance.request.verify' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'maintenance_request'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.maintenance_requests r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.verified_at IS NOT NULL
            AND r.verification_evidence_type IS NOT NULL
            AND r.verification_source_code IS NOT NULL
            AND r.verification_source_ref IS NOT NULL
            AND r.verification_sha256 IS NOT NULL
            AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (
              t.owner_issuer <> current_setting('medflow.actor_issuer', true)
              OR t.owner_subject <> current_setting('medflow.actor_subject', true)
            )
       ) THEN
      RAISE EXCEPTION 'maintenance workflow closeout requires verified evidence and an independently completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.supply.requisition.decide' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'supply_requisition'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.supply_requisitions r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.approval_status IN ('approved', 'rejected')
            AND r.decision_evidence_type IS NOT NULL
            AND r.decision_source_system_code IS NOT NULL
            AND r.decision_source_reference IS NOT NULL
            AND r.decision_source_sha256 IS NOT NULL
            AND r.decided_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.decided_by_subject = current_setting('medflow.actor_subject', true)
            AND (r.created_by_issuer <> current_setting('medflow.actor_issuer', true)
                 OR r.created_by_subject <> current_setting('medflow.actor_subject', true))
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (t.owner_issuer <> current_setting('medflow.actor_issuer', true)
                 OR t.owner_subject <> current_setting('medflow.actor_subject', true))
            AND (t.owner_issuer <> r.created_by_issuer OR t.owner_subject <> r.created_by_subject)
       ) THEN
      RAISE EXCEPTION 'supply requisition closeout requires a recorded independent decision and a completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow instance update requires a specific workflow permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

ALTER TABLE operations.supply_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_catalog_items FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY supply_catalog_item_select_scoped ON operations.supply_catalog_items
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) IN (
        'operations.supply.catalog.read', 'operations.supply.requisition.create',
        'operations.supply.requisition.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY supply_catalog_item_insert_scoped ON operations.supply_catalog_items
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY supply_requisition_select_scoped ON operations.supply_requisitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.supply.requisition.decide'
        )
        AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
    )
  );

CREATE POLICY supply_requisition_insert_scoped ON operations.supply_requisitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND approval_status = 'pending'
    AND workflow_instance_id IS NULL
  );

CREATE POLICY supply_requisition_attach_workflow ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.supply_requisitions.tenant_id
         AND i.facility_id = operations.supply_requisitions.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = operations.supply_requisitions.id
    )
  );

CREATE POLICY supply_requisition_decide_scoped ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status IN ('approved', 'rejected')
    AND decision_reason_code IS NOT NULL
    AND decision_evidence_type IS NOT NULL
    AND decision_source_system_code IS NOT NULL
    AND decision_source_reference IS NOT NULL
    AND decision_source_sha256 IS NOT NULL
    AND decided_by_issuer = current_setting('medflow.actor_issuer', true)
    AND decided_by_subject = current_setting('medflow.actor_subject', true)
    AND decided_at IS NOT NULL
  );

CREATE POLICY supply_requisition_line_select_scoped ON operations.supply_requisition_lines
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND (
           current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
           OR (
             current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
             AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
             AND r.created_by_subject = current_setting('medflow.actor_subject', true)
           )
           OR (
             current_setting('medflow.permission_code', true) IN (
               'workflow.instance.start', 'operations.supply.requisition.decide'
             )
             AND r.id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
           )
         )
    )
  );

CREATE POLICY supply_requisition_line_insert_scoped ON operations.supply_requisition_lines
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.created_by_subject = current_setting('medflow.actor_subject', true)
         AND r.approval_status = 'pending'
         AND r.workflow_instance_id IS NULL
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_catalog_items TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisitions TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisition_lines TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.supply_requisitions TO medflow_app;
GRANT UPDATE (
  approval_status, decision_reason_code, decision_evidence_type,
  decision_source_system_code, decision_source_reference, decision_source_sha256,
  decided_by_issuer, decided_by_subject, decided_at, record_version, updated_at
) ON operations.supply_requisitions TO medflow_app;

      AND decided_by_issuer IS NOT NULL
      AND decided_by_subject IS NOT NULL
      AND decided_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX supply_requisition_workflow_instance_unique
  ON operations.supply_requisitions(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;
CREATE INDEX supply_requisition_pending_idx
  ON operations.supply_requisitions(tenant_id, facility_id, created_at DESC)
  WHERE approval_status = 'pending';
CREATE INDEX supply_catalog_category_idx
  ON operations.supply_catalog_items(tenant_id, facility_id, category, item_code)
  WHERE status = 'active';

CREATE TABLE operations.supply_requisition_lines (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  requisition_id uuid NOT NULL,
  line_no integer NOT NULL CHECK (line_no BETWEEN 1 AND 20),
  catalog_item_id uuid NOT NULL,
  item_code_snapshot text NOT NULL,
  item_label_snapshot text NOT NULL,
  category_snapshot text NOT NULL CHECK (category_snapshot IN (
    'office_supply', 'cleaning_supply', 'linen_supply', 'food_service_supply',
    'facility_maintenance', 'it_supply', 'general_nonclinical'
  )),
  unit_code_snapshot text NOT NULL CHECK (unit_code_snapshot IN (
    'each', 'box', 'pack', 'pair', 'roll', 'liter', 'kilogram',
    'meter', 'set', 'carton', 'bottle'
  )),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0 AND quantity <= 1000000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, requisition_id, line_no),
  UNIQUE (tenant_id, facility_id, requisition_id, catalog_item_id),
  FOREIGN KEY (tenant_id, facility_id, requisition_id)
    REFERENCES operations.supply_requisitions(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, catalog_item_id)
    REFERENCES operations.supply_catalog_items(tenant_id, facility_id, id)
);

CREATE OR REPLACE FUNCTION operations.assert_supply_requisition_line_count()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, operations
AS $function$
DECLARE
  v_tenant_id uuid;
  v_facility_id uuid;
  v_requisition_id uuid;
  v_expected integer;
  v_actual integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant_id := OLD.tenant_id;
    v_facility_id := OLD.facility_id;
    v_requisition_id := OLD.requisition_id;
  ELSIF TG_TABLE_NAME = 'supply_requisitions' THEN
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.id;
  ELSE
    v_tenant_id := NEW.tenant_id;
    v_facility_id := NEW.facility_id;
    v_requisition_id := NEW.requisition_id;
  END IF;

  SELECT line_count INTO v_expected
    FROM operations.supply_requisitions
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND id = v_requisition_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*)::integer INTO v_actual
    FROM operations.supply_requisition_lines
   WHERE tenant_id = v_tenant_id AND facility_id = v_facility_id AND requisition_id = v_requisition_id;
  IF v_actual <> v_expected THEN
    RAISE EXCEPTION 'supply requisition line count does not match declared line_count'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$function$;

CREATE CONSTRAINT TRIGGER supply_requisition_line_count_header
  AFTER INSERT ON operations.supply_requisitions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();
CREATE CONSTRAINT TRIGGER supply_requisition_line_count_lines
  AFTER INSERT OR UPDATE OR DELETE ON operations.supply_requisition_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION operations.assert_supply_requisition_line_count();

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
    )
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = p_tenant_id
         AND i.facility_id = p_facility_id
         AND i.purpose_code = p_purpose_code
         AND i.id = p_workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND (p_supply_requisition_id IS NULL OR i.subject_id = p_supply_requisition_id)
    )
$function$;
REVOKE ALL ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workflow.is_supply_requisition_workflow_subject(uuid, uuid, text, uuid, uuid) TO medflow_app;

-- A second permissive insert policy extends the original encounter/maintenance subject policy.
CREATE POLICY workflow_instance_supply_requisition_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND subject_type = 'supply_requisition'
    AND patient_id IS NULL AND encounter_id IS NULL
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
  );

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
    )
  );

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
    )
  );

CREATE POLICY supply_requisition_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'in_progress'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'supply_requisition'
    AND subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND status = 'completed'
  );

CREATE POLICY outbox_append_supply_requisition_decision ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'workflow'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = integration.outbox_events.tenant_id
         AND i.facility_id = integration.outbox_events.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = integration.outbox_events.aggregate_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    )
  );

CREATE POLICY audit_supply_requisition_resources ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND resource_type IN ('supply_catalog_item', 'supply_requisition')
    AND current_setting('medflow.permission_code', true) IN (
      'operations.supply.catalog.create', 'operations.supply.catalog.read',
      'operations.supply.requisition.create', 'operations.supply.requisition.read',
      'operations.supply.requisition.decide'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

CREATE OR REPLACE FUNCTION workflow.guard_instance_stage_advance()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.pathway_id IS DISTINCT FROM OLD.pathway_id
     OR NEW.pathway_version IS DISTINCT FROM OLD.pathway_version
     OR NEW.definition_sha256 IS DISTINCT FROM OLD.definition_sha256
     OR NEW.safety_policy_code IS DISTINCT FROM OLD.safety_policy_code
     OR NEW.safety_policy_version IS DISTINCT FROM OLD.safety_policy_version
     OR NEW.safety_policy_sha256 IS DISTINCT FROM OLD.safety_policy_sha256
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.subject_type IS DISTINCT FROM OLD.subject_type
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id
     OR NEW.correlation_id IS DISTINCT FROM OLD.correlation_id
     OR NEW.started_by_issuer IS DISTINCT FROM OLD.started_by_issuer
     OR NEW.started_by_subject IS DISTINCT FROM OLD.started_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'workflow instance identity and version fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission IN (
    'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
    'workflow.sla.process'
  ) THEN
    IF NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.completed_at IS DISTINCT FROM OLD.completed_at THEN
      RAISE EXCEPTION 'task commands may only update the workflow aggregate version'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'workflow.stage.advance' THEN
    IF OLD.subject_type = 'supply_requisition'
       OR NEW.current_stage IS NOT DISTINCT FROM OLD.current_stage
       OR OLD.status NOT IN ('in_progress', 'waiting_external', 'needs_human_review')
       OR NEW.status NOT IN ('in_progress', 'completed')
       OR (NEW.status = 'completed' AND NEW.completed_at IS NULL)
       OR (NEW.status <> 'completed' AND NEW.completed_at IS DISTINCT FROM OLD.completed_at) THEN
      RAISE EXCEPTION 'supply requisitions cannot bypass the independent decision command; workflow stage transition is invalid'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.maintenance.request.verify' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'maintenance_request'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.maintenance_requests r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.verified_at IS NOT NULL
            AND r.verification_evidence_type IS NOT NULL
            AND r.verification_source_code IS NOT NULL
            AND r.verification_source_ref IS NOT NULL
            AND r.verification_sha256 IS NOT NULL
            AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (
              t.owner_issuer <> current_setting('medflow.actor_issuer', true)
              OR t.owner_subject <> current_setting('medflow.actor_subject', true)
            )
       ) THEN
      RAISE EXCEPTION 'maintenance workflow closeout requires verified evidence and an independently completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'operations.supply.requisition.decide' THEN
    IF OLD.purpose_code <> 'operations'
       OR OLD.subject_type <> 'supply_requisition'
       OR OLD.subject_id IS DISTINCT FROM NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
       OR NEW.current_stage IS DISTINCT FROM OLD.current_stage
       OR OLD.status <> 'in_progress'
       OR NEW.status <> 'completed'
       OR OLD.completed_at IS NOT NULL
       OR NEW.completed_at IS NULL
       OR NOT EXISTS (
         SELECT 1
           FROM operations.supply_requisitions r
           JOIN workflow.tasks t
             ON t.tenant_id = r.tenant_id
            AND t.facility_id = r.facility_id
            AND t.purpose_code = r.purpose_code
            AND t.workflow_instance_id = r.workflow_instance_id
          WHERE r.tenant_id = OLD.tenant_id
            AND r.facility_id = OLD.facility_id
            AND r.purpose_code = 'operations'
            AND r.id = OLD.subject_id
            AND r.workflow_instance_id = OLD.id
            AND r.approval_status IN ('approved', 'rejected')
            AND r.decision_evidence_type IS NOT NULL
            AND r.decision_source_system_code IS NOT NULL
            AND r.decision_source_reference IS NOT NULL
            AND r.decision_source_sha256 IS NOT NULL
            AND r.decided_by_issuer = current_setting('medflow.actor_issuer', true)
            AND r.decided_by_subject = current_setting('medflow.actor_subject', true)
            AND (r.created_by_issuer <> current_setting('medflow.actor_issuer', true)
                 OR r.created_by_subject <> current_setting('medflow.actor_subject', true))
            AND t.status = 'completed'
            AND t.owner_issuer IS NOT NULL
            AND t.owner_subject IS NOT NULL
            AND (t.owner_issuer <> current_setting('medflow.actor_issuer', true)
                 OR t.owner_subject <> current_setting('medflow.actor_subject', true))
            AND (t.owner_issuer <> r.created_by_issuer OR t.owner_subject <> r.created_by_subject)
       ) THEN
      RAISE EXCEPTION 'supply requisition closeout requires a recorded independent decision and a completed task'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'workflow instance update requires a specific workflow permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

ALTER TABLE operations.supply_catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_catalog_items FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisitions FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.supply_requisition_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY supply_catalog_item_select_scoped ON operations.supply_catalog_items
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) IN (
        'operations.supply.catalog.read', 'operations.supply.requisition.create',
        'operations.supply.requisition.read'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY supply_catalog_item_insert_scoped ON operations.supply_catalog_items
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.catalog.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY supply_requisition_select_scoped ON operations.supply_requisitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.supply.requisition.decide'
        )
        AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
      )
    )
  );

CREATE POLICY supply_requisition_insert_scoped ON operations.supply_requisitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND approval_status = 'pending'
    AND workflow_instance_id IS NULL
  );

CREATE POLICY supply_requisition_attach_workflow ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.supply_requisitions.tenant_id
         AND i.facility_id = operations.supply_requisitions.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'supply_requisition'
         AND i.subject_id = operations.supply_requisitions.id
    )
  );

CREATE POLICY supply_requisition_decide_scoped ON operations.supply_requisitions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.decide'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status = 'pending'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND approval_status IN ('approved', 'rejected')
    AND decision_reason_code IS NOT NULL
    AND decision_evidence_type IS NOT NULL
    AND decision_source_system_code IS NOT NULL
    AND decision_source_reference IS NOT NULL
    AND decision_source_sha256 IS NOT NULL
    AND decided_by_issuer = current_setting('medflow.actor_issuer', true)
    AND decided_by_subject = current_setting('medflow.actor_subject', true)
    AND decided_at IS NOT NULL
  );

CREATE POLICY supply_requisition_line_select_scoped ON operations.supply_requisition_lines
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND (
           current_setting('medflow.permission_code', true) = 'operations.supply.requisition.read'
           OR (
             current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
             AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
             AND r.created_by_subject = current_setting('medflow.actor_subject', true)
           )
           OR (
             current_setting('medflow.permission_code', true) IN (
               'workflow.instance.start', 'operations.supply.requisition.decide'
             )
             AND r.id = NULLIF(current_setting('medflow.supply_requisition_id', true), '')::uuid
           )
         )
    )
  );

CREATE POLICY supply_requisition_line_insert_scoped ON operations.supply_requisition_lines
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.supply.requisition.create'
    AND EXISTS (
      SELECT 1 FROM operations.supply_requisitions r
       WHERE r.tenant_id = supply_requisition_lines.tenant_id
         AND r.facility_id = supply_requisition_lines.facility_id
         AND r.id = supply_requisition_lines.requisition_id
         AND r.created_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.created_by_subject = current_setting('medflow.actor_subject', true)
         AND r.approval_status = 'pending'
         AND r.workflow_instance_id IS NULL
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_catalog_items TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisitions TO medflow_app;
GRANT SELECT, INSERT ON operations.supply_requisition_lines TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.supply_requisitions TO medflow_app;
GRANT UPDATE (
  approval_status, decision_reason_code, decision_evidence_type,
  decision_source_system_code, decision_source_reference, decision_source_sha256,
  decided_by_issuer, decided_by_subject, decided_at, record_version, updated_at
) ON operations.supply_requisitions TO medflow_app;
