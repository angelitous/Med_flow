-- Generalize workflow subjects for non-clinical operational cases.
-- Maintenance requests reuse the durable task engine without inventing patient/encounter references.
-- Clinical stage advancement and Clinical Safety Hooks remain encounter-only.

CREATE SCHEMA IF NOT EXISTS operations;

ALTER TABLE workflow.instances
  ALTER COLUMN patient_id DROP NOT NULL,
  ALTER COLUMN encounter_id DROP NOT NULL,
  ADD COLUMN subject_type text NOT NULL DEFAULT 'encounter',
  ADD COLUMN subject_id uuid;

UPDATE workflow.instances
   SET subject_id = encounter_id
 WHERE subject_id IS NULL;

ALTER TABLE workflow.instances
  ALTER COLUMN subject_id SET NOT NULL,
  ADD CONSTRAINT workflow_instance_subject_type_check
    CHECK (subject_type IN ('encounter', 'maintenance_request')),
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
      (subject_type = 'maintenance_request'
       AND patient_id IS NULL
       AND encounter_id IS NULL
       AND safety_policy_code IS NULL
       AND safety_policy_version IS NULL
       AND safety_policy_sha256 IS NULL)
    );

CREATE INDEX workflow_instance_subject_lookup
  ON workflow.instances(tenant_id, facility_id, purpose_code, subject_type, subject_id, created_at DESC);

CREATE UNIQUE INDEX workflow_maintenance_subject_single_active_instance
  ON workflow.instances(tenant_id, facility_id, purpose_code, subject_id)
  WHERE subject_type = 'maintenance_request'
    AND status NOT IN ('cancelled', 'failed_terminal');

CREATE TABLE operations.maintenance_assets (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  asset_code text NOT NULL CHECK (asset_code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,63}$'),
  asset_type text NOT NULL CHECK (asset_type IN (
    'medical_equipment', 'building_system', 'it_equipment',
    'transport_equipment', 'utility_system', 'other'
  )),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 2 AND 160),
  location_code text NOT NULL CHECK (location_code ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{1,95}$'),
  criticality text NOT NULL CHECK (criticality IN ('low', 'normal', 'high', 'critical')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'out_of_service', 'retired')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, asset_code),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE operations.maintenance_requests (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'operations' CHECK (purpose_code = 'operations'),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL,
  request_type text NOT NULL CHECK (request_type IN ('corrective', 'preventive', 'inspection', 'safety_check')),
  issue_code text NOT NULL CHECK (issue_code IN (
    'power_failure', 'mechanical_fault', 'calibration_due',
    'physical_damage', 'environmental_control', 'preventive_due', 'other'
  )),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  source_code text NOT NULL CHECK (source_code IN ('staff_report', 'scheduled_plan', 'inspection', 'system_alert')),
  due_at timestamptz,
  workflow_instance_id uuid,
  verification_evidence_type text,
  verification_source_code text,
  verification_source_ref text,
  verification_sha256 text,
  verified_by_issuer text,
  verified_by_subject text,
  verified_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, asset_id)
    REFERENCES operations.maintenance_assets(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, workflow_instance_id)
    REFERENCES workflow.instances(tenant_id, facility_id, purpose_code, id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (verified_by_issuer, verified_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (verification_evidence_type IS NULL
      AND verification_source_code IS NULL
      AND verification_source_ref IS NULL
      AND verification_sha256 IS NULL
      AND verified_by_issuer IS NULL
      AND verified_by_subject IS NULL
      AND verified_at IS NULL)
    OR
    (verification_evidence_type IS NOT NULL
      AND verification_evidence_type IN (
        'work_order_report', 'service_report', 'inspection_report',
        'calibration_certificate', 'photo_record'
      )
      AND verification_source_code IS NOT NULL
      AND verification_source_code IN ('institution_dms', 'facility_cmms', 'vendor_service_portal')
      AND verification_source_ref IS NOT NULL
      AND verification_source_ref ~ '^urn:medflow:source:maintenance:[A-Za-z0-9._:-]{3,160}
      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND EXISTS (
      SELECT 1 FROM operations.maintenance_requests r
       WHERE r.tenant_id = workflow.instances.tenant_id
         AND r.facility_id = workflow.instances.facility_id
         AND r.purpose_code = 'operations'
         AND r.id = workflow.instances.subject_id
         AND r.workflow_instance_id = workflow.instances.id
         AND r.verified_at IS NOT NULL
         AND r.verification_evidence_type IS NOT NULL
         AND r.verification_source_code IS NOT NULL
         AND r.verification_source_ref IS NOT NULL
         AND r.verification_sha256 IS NOT NULL
         AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
    )
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
    AND EXISTS (
      SELECT 1
        FROM workflow.instances i
        JOIN workflow.tasks t
          ON t.tenant_id = i.tenant_id
         AND t.facility_id = i.facility_id
         AND t.purpose_code = i.purpose_code
         AND t.workflow_instance_id = i.id
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = operations.maintenance_requests.workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
         AND i.status = 'in_progress'
         AND t.status = 'completed'
         AND t.owner_issuer IS NOT NULL
         AND t.owner_subject IS NOT NULL
         AND (
           t.owner_issuer <> current_setting('medflow.actor_issuer', true)
           OR t.owner_subject <> current_setting('medflow.actor_subject', true)
         )
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verification_sha256 IS NOT NULL
      AND verification_sha256 ~ '^[a-f0-9]{64}
      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND EXISTS (
      SELECT 1 FROM operations.maintenance_requests r
       WHERE r.tenant_id = workflow.instances.tenant_id
         AND r.facility_id = workflow.instances.facility_id
         AND r.purpose_code = 'operations'
         AND r.id = workflow.instances.subject_id
         AND r.workflow_instance_id = workflow.instances.id
         AND r.verified_at IS NOT NULL
         AND r.verification_evidence_type IS NOT NULL
         AND r.verification_source_code IS NOT NULL
         AND r.verification_source_ref IS NOT NULL
         AND r.verification_sha256 IS NOT NULL
         AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
    )
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
    AND EXISTS (
      SELECT 1
        FROM workflow.instances i
        JOIN workflow.tasks t
          ON t.tenant_id = i.tenant_id
         AND t.facility_id = i.facility_id
         AND t.purpose_code = i.purpose_code
         AND t.workflow_instance_id = i.id
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = operations.maintenance_requests.workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
         AND i.status = 'in_progress'
         AND t.status = 'completed'
         AND t.owner_issuer IS NOT NULL
         AND t.owner_subject IS NOT NULL
         AND (
           t.owner_issuer <> current_setting('medflow.actor_issuer', true)
           OR t.owner_subject <> current_setting('medflow.actor_subject', true)
         )
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verification_sha256 IS NOT NULL
      AND verification_sha256 ~ '^[a-f0-9]{64}'
      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND EXISTS (
      SELECT 1 FROM operations.maintenance_requests r
       WHERE r.tenant_id = workflow.instances.tenant_id
         AND r.facility_id = workflow.instances.facility_id
         AND r.purpose_code = 'operations'
         AND r.id = workflow.instances.subject_id
         AND r.workflow_instance_id = workflow.instances.id
         AND r.verified_at IS NOT NULL
         AND r.verification_evidence_type IS NOT NULL
         AND r.verification_source_code IS NOT NULL
         AND r.verification_source_ref IS NOT NULL
         AND r.verification_sha256 IS NOT NULL
         AND r.verified_by_issuer = current_setting('medflow.actor_issuer', true)
         AND r.verified_by_subject = current_setting('medflow.actor_subject', true)
    )
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
    AND EXISTS (
      SELECT 1
        FROM workflow.instances i
        JOIN workflow.tasks t
          ON t.tenant_id = i.tenant_id
         AND t.facility_id = i.facility_id
         AND t.purpose_code = i.purpose_code
         AND t.workflow_instance_id = i.id
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = operations.maintenance_requests.workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
         AND i.status = 'in_progress'
         AND t.status = 'completed'
         AND t.owner_issuer IS NOT NULL
         AND t.owner_subject IS NOT NULL
         AND (
           t.owner_issuer <> current_setting('medflow.actor_issuer', true)
           OR t.owner_subject <> current_setting('medflow.actor_subject', true)
         )
    )
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verification_sha256 IS NOT NULL
      AND verification_sha256 ~ '^[a-f0-9]{64}'
      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;

      AND verified_by_issuer IS NOT NULL
      AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL
      AND workflow_instance_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX maintenance_request_workflow_instance_unique
  ON operations.maintenance_requests(tenant_id, facility_id, purpose_code, workflow_instance_id)
  WHERE workflow_instance_id IS NOT NULL;

CREATE INDEX maintenance_request_asset_history_idx
  ON operations.maintenance_requests(tenant_id, facility_id, asset_id, created_at DESC);

CREATE INDEX maintenance_request_pending_idx
  ON operations.maintenance_requests(tenant_id, facility_id, created_at DESC)
  WHERE verified_at IS NULL;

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
    'operations.maintenance.request.verify'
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
    'operations.maintenance.request.verify'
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
    'piset_operational_capacity', 'maintenance_asset', 'maintenance_request'
  ));

DROP POLICY IF EXISTS workflow_instance_scoped_select ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_task_version_update ON workflow.instances;
DROP POLICY IF EXISTS maintenance_workflow_instance_closeout ON workflow.instances;
DROP POLICY IF EXISTS workflow_instance_scoped_insert ON workflow.instances;
CREATE POLICY workflow_instance_scoped_insert ON workflow.instances
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND started_by_issuer = current_setting('medflow.actor_issuer', true)
    AND started_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      (subject_type = 'encounter' AND subject_id = encounter_id
        AND patient_id IS NOT NULL AND encounter_id IS NOT NULL)
      OR
      (subject_type = 'maintenance_request' AND purpose_code = 'operations'
        AND patient_id IS NULL AND encounter_id IS NULL
        AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid)
    )
  );

CREATE POLICY workflow_instance_scoped_select ON workflow.instances
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
             AND t.owner_subject = current_setting('medflow.actor_subject', true)
             AND t.owner_role_code = current_setting('medflow.role_code', true)
             AND (
               t.status = 'in_progress'
               OR (
                 t.status = 'waiting_external'
                 AND EXISTS (
                   SELECT 1 FROM workflow.handoffs h
                    WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                      AND h.purpose_code = t.purpose_code AND h.task_id = t.id
                      AND h.status = 'pending'
                      AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                      AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                      AND h.source_role_code = current_setting('medflow.role_code', true)
                 )
               )
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.tasks t
           WHERE t.tenant_id = instances.tenant_id AND t.facility_id = instances.facility_id
             AND t.purpose_code = instances.purpose_code AND t.workflow_instance_id = instances.id
             AND EXISTS (
               SELECT 1 FROM workflow.handoffs h
                WHERE h.tenant_id = t.tenant_id AND h.facility_id = t.facility_id
                  AND h.purpose_code = t.purpose_code AND h.task_id = t.id
             )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.sla.process'
        AND EXISTS (
          SELECT 1 FROM workflow.task_sla_events e
           WHERE e.tenant_id = instances.tenant_id
             AND e.facility_id = instances.facility_id
             AND e.purpose_code = instances.purpose_code
             AND e.workflow_instance_id = instances.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND subject_type = 'maintenance_request'
      )
    )
  );

CREATE POLICY workflow_instance_task_version_update ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
      'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond',
      'workflow.handoff.cancel', 'workflow.sla.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY maintenance_workflow_instance_closeout ON workflow.instances
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'in_progress'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND subject_type = 'maintenance_request'
    AND subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND status = 'completed'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
  );

DROP POLICY IF EXISTS workflow_task_scoped_select ON workflow.tasks;
CREATE POLICY workflow_task_scoped_select ON workflow.tasks
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (
      current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read',
        'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
        'workflow.stage.advance'
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.handoff.create'
        AND owner_issuer = current_setting('medflow.actor_issuer', true)
        AND owner_subject = current_setting('medflow.actor_subject', true)
        AND owner_role_code = current_setting('medflow.role_code', true)
        AND (
          status = 'in_progress'
          OR (
            status = 'waiting_external'
            AND EXISTS (
              SELECT 1 FROM workflow.handoffs h
               WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
                 AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
                 AND h.status = 'pending'
                 AND h.source_owner_issuer = current_setting('medflow.actor_issuer', true)
                 AND h.source_owner_subject = current_setting('medflow.actor_subject', true)
                 AND h.source_role_code = current_setting('medflow.role_code', true)
            )
          )
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.handoffs h
           WHERE h.tenant_id = tasks.tenant_id AND h.facility_id = tasks.facility_id
             AND h.purpose_code = tasks.purpose_code AND h.task_id = tasks.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'operations.maintenance.request.read', 'operations.maintenance.request.verify'
        )
        AND EXISTS (
          SELECT 1 FROM workflow.instances i
           WHERE i.tenant_id = workflow.tasks.tenant_id
             AND i.facility_id = workflow.tasks.facility_id
             AND i.purpose_code = workflow.tasks.purpose_code
             AND i.id = workflow.tasks.workflow_instance_id
             AND i.subject_type = 'maintenance_request'
        )
      )
    )
  );

DROP POLICY IF EXISTS outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR
      (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate', 'workflow.stage.advance',
        'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel',
        'workflow.sla.process'
      ))
      OR
      (aggregate_type = 'workflow'
       AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
       AND EXISTS (
         SELECT 1 FROM workflow.instances i
          WHERE i.tenant_id = integration.outbox_events.tenant_id
            AND i.facility_id = integration.outbox_events.facility_id
            AND i.purpose_code = 'operations'
            AND i.id = integration.outbox_events.aggregate_id
            AND i.subject_type = 'maintenance_request'
            AND i.subject_id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
       ))
    )
  );

ALTER TABLE operations.maintenance_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_assets FORCE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations.maintenance_requests FORCE ROW LEVEL SECURITY;

CREATE POLICY maintenance_asset_select_scoped ON operations.maintenance_assets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
        )
      )
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND id = NULLIF(current_setting('medflow.maintenance_asset_id', true), '')::uuid
      )
      OR (
        current_setting('medflow.permission_code', true) = 'workflow.instance.start'
        AND EXISTS (
          SELECT 1 FROM operations.maintenance_requests r
           WHERE r.tenant_id = operations.maintenance_assets.tenant_id
             AND r.facility_id = operations.maintenance_assets.facility_id
             AND r.asset_id = operations.maintenance_assets.id
             AND r.id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
        )
      )
    )
  );

CREATE POLICY maintenance_asset_insert_scoped ON operations.maintenance_assets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.asset.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_select_scoped ON operations.maintenance_requests
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND (
      current_setting('medflow.permission_code', true) = 'operations.maintenance.request.read'
      OR (
        current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
        AND created_by_issuer = current_setting('medflow.actor_issuer', true)
        AND created_by_subject = current_setting('medflow.actor_subject', true)
      )
      OR (
        current_setting('medflow.permission_code', true) IN (
          'workflow.instance.start', 'operations.maintenance.request.verify'
        )
        AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
      )
    )
  );

CREATE POLICY maintenance_request_insert_scoped ON operations.maintenance_requests
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY maintenance_request_attach_workflow ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'workflow.instance.start'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM workflow.instances i
       WHERE i.tenant_id = operations.maintenance_requests.tenant_id
         AND i.facility_id = operations.maintenance_requests.facility_id
         AND i.purpose_code = 'operations'
         AND i.id = workflow_instance_id
         AND i.subject_type = 'maintenance_request'
         AND i.subject_id = operations.maintenance_requests.id
    )
  );

CREATE POLICY maintenance_request_verify_scoped ON operations.maintenance_requests
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code = 'operations'
    AND current_setting('medflow.permission_code', true) = 'operations.maintenance.request.verify'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verified_at IS NULL
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'operations'
    AND id = NULLIF(current_setting('medflow.maintenance_request_id', true), '')::uuid
    AND workflow_instance_id IS NOT NULL
    AND verification_evidence_type IS NOT NULL
    AND verification_source_code IS NOT NULL
    AND verification_source_ref IS NOT NULL
    AND verification_sha256 IS NOT NULL
    AND verified_by_issuer = current_setting('medflow.actor_issuer', true)
    AND verified_by_subject = current_setting('medflow.actor_subject', true)
    AND verified_at IS NOT NULL
  );

GRANT USAGE ON SCHEMA operations TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_assets TO medflow_app;
GRANT SELECT, INSERT ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (workflow_instance_id, record_version, updated_at)
  ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (
  verification_evidence_type, verification_source_code, verification_source_ref,
  verification_sha256, verified_by_issuer, verified_by_subject,
  verified_at, record_version, updated_at
) ON operations.maintenance_requests TO medflow_app;
GRANT UPDATE (status, completed_at, record_version, updated_at)
  ON workflow.instances TO medflow_app;
