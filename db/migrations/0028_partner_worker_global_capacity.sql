-- Institution-wide, database-coordinated admission control for partner sandbox polling.
-- Capacity rows contain only opaque reservations and facility identifiers; clinical payloads remain facility-scoped.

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
    'integration.partner.sandbox.read', 'integration.partner.sandbox.manage',
    'integration.partner.sandbox.capacity.manage',
    'integration.partner.sandbox.process'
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
    'partner_connector', 'partner_connector_target', 'partner_poll_job',
    'partner_shadow_observation', 'partner_worker_capacity_policy'
  ));

CREATE TABLE integration.partner_worker_capacity_policies (
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  service_code text NOT NULL
    CHECK (service_code = 'partner_sandbox_poll'),
  max_concurrent integer NOT NULL DEFAULT 8
    CHECK (max_concurrent BETWEEN 1 AND 256),
  max_per_facility integer NOT NULL DEFAULT 4
    CHECK (max_per_facility BETWEEN 1 AND 50 AND max_per_facility <= max_concurrent),
  updated_by_issuer text,
  updated_by_subject text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, service_code),
  FOREIGN KEY (updated_by_issuer, updated_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (updated_by_issuer IS NULL AND updated_by_subject IS NULL)
    OR
    (updated_by_issuer IS NOT NULL AND updated_by_subject IS NOT NULL)
  )
);

CREATE TABLE integration.partner_worker_capacity_leases (
  tenant_id uuid NOT NULL,
  service_code text NOT NULL
    CHECK (service_code = 'partner_sandbox_poll'),
  reservation_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  lease_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, service_code, reservation_id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id)
);

ALTER TABLE integration.partner_poll_jobs
  ADD COLUMN capacity_reservation_id uuid;

-- Preserve active leases as quota reservations during the code cutover.
-- Stop legacy worker processes before applying this migration: their old finalizers
-- do not know how to release capacity_reservation_id. New workers can safely reclaim
-- any backfilled lease after its original lease_until expires.
INSERT INTO integration.partner_worker_capacity_policies (
  tenant_id, service_code, max_concurrent, max_per_facility
)
SELECT DISTINCT tenant_id, 'partner_sandbox_poll', 8, 4
  FROM integration.partner_poll_jobs
ON CONFLICT (tenant_id, service_code) DO NOTHING;

UPDATE integration.partner_poll_jobs
   SET capacity_reservation_id = gen_random_uuid()
 WHERE status = 'leased';

ALTER TABLE integration.partner_poll_jobs
  ADD CONSTRAINT partner_poll_jobs_capacity_reservation_unique
  UNIQUE (tenant_id, facility_id, capacity_reservation_id);

INSERT INTO integration.partner_worker_capacity_leases (
  tenant_id, service_code, reservation_id, facility_id, lease_until
)
SELECT tenant_id, 'partner_sandbox_poll', capacity_reservation_id, facility_id, lease_until
  FROM integration.partner_poll_jobs
 WHERE status = 'leased';

ALTER TABLE integration.partner_worker_capacity_leases
  ADD CONSTRAINT partner_worker_capacity_lease_job_fk
  FOREIGN KEY (tenant_id, facility_id, reservation_id)
  REFERENCES integration.partner_poll_jobs(tenant_id, facility_id, capacity_reservation_id)
  ON DELETE CASCADE;

ALTER TABLE integration.partner_poll_jobs
  ADD CONSTRAINT partner_poll_jobs_capacity_reservation_check
  CHECK (
    (status = 'leased' AND capacity_reservation_id IS NOT NULL)
    OR
    (status <> 'leased' AND capacity_reservation_id IS NULL)
  ) NOT VALID;
ALTER TABLE integration.partner_poll_jobs
  VALIDATE CONSTRAINT partner_poll_jobs_capacity_reservation_check;

CREATE INDEX partner_worker_capacity_lease_active_idx
  ON integration.partner_worker_capacity_leases(tenant_id, service_code, lease_until);
CREATE INDEX partner_worker_capacity_lease_facility_idx
  ON integration.partner_worker_capacity_leases(tenant_id, service_code, facility_id, lease_until);

ALTER TABLE integration.partner_worker_capacity_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_worker_capacity_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_worker_capacity_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_worker_capacity_leases FORCE ROW LEVEL SECURITY;

-- The policy row is tenant-wide control-plane state. Every caller still needs a
-- verified tenant + facility authorization context; no clinical data is exposed.
CREATE POLICY partner_worker_capacity_policy_select
  ON integration.partner_worker_capacity_policies
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read',
      'integration.partner.sandbox.process',
      'integration.partner.sandbox.capacity.manage'
    )
  );
CREATE POLICY partner_worker_capacity_policy_insert
  ON integration.partner_worker_capacity_policies
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND (
      (
        current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
        AND max_concurrent = 8 AND max_per_facility = 4
        AND updated_by_issuer IS NULL AND updated_by_subject IS NULL
      )
      OR
      (
        current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.capacity.manage'
        AND updated_by_issuer = current_setting('medflow.actor_issuer', true)
        AND updated_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );
CREATE POLICY partner_worker_capacity_policy_update
  ON integration.partner_worker_capacity_policies
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.capacity.manage'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.capacity.manage'
    AND updated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND updated_by_subject = current_setting('medflow.actor_subject', true)
  );

-- Workers can aggregate tenant-wide slot usage, but may only create or remove
-- reservations for the facility in their verified authorization context.
CREATE POLICY partner_worker_capacity_lease_select
  ON integration.partner_worker_capacity_leases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );
CREATE POLICY partner_worker_capacity_lease_insert
  ON integration.partner_worker_capacity_leases
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );
CREATE POLICY partner_worker_capacity_lease_delete
  ON integration.partner_worker_capacity_leases
  FOR DELETE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );

GRANT SELECT, INSERT ON integration.partner_worker_capacity_policies TO medflow_app;
GRANT UPDATE (
  max_concurrent, max_per_facility, updated_by_issuer, updated_by_subject, updated_at
) ON integration.partner_worker_capacity_policies TO medflow_app;
GRANT SELECT, INSERT, DELETE ON integration.partner_worker_capacity_leases TO medflow_app;
GRANT UPDATE (capacity_reservation_id) ON integration.partner_poll_jobs TO medflow_app;
