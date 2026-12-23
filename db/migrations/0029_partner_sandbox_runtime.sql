-- Durable, tenant/facility-scoped partner sandbox registry, target queue,
-- opaque FHIR cursors and append-only redacted shadow observations.
-- No live/production connector or clinical write-back is permitted by this schema.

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
    'partner_shadow_observation'
  ));

CREATE TABLE integration.partner_connectors (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  partner_id text NOT NULL CHECK (partner_id ~ '^[a-z][a-z0-9-]{1,62}$'),
  profile_version text NOT NULL CHECK (profile_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  profile_sha256 text NOT NULL CHECK (profile_sha256 ~ '^[a-f0-9]{64}$'),
  connector_sha256 text NOT NULL CHECK (connector_sha256 ~ '^[a-f0-9]{64}$'),
  partner_profile_json jsonb NOT NULL CHECK (jsonb_typeof(partner_profile_json) = 'object'),
  connector_json jsonb NOT NULL CHECK (jsonb_typeof(connector_json) = 'object'),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'approved', 'active', 'suspended', 'revoked')),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  activated_by_issuer text,
  activated_by_subject text,
  activated_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, partner_id, profile_version),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (approved_by_issuer, approved_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (activated_by_issuer, activated_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    partner_profile_json->>'partnerId' = partner_id
    AND partner_profile_json->>'profileVersion' = profile_version
    AND partner_profile_json->>'environment' = 'synthetic'
    AND partner_profile_json->>'direction' = 'inbound'
    AND partner_profile_json->>'writeBack' = 'false'
    AND connector_json->>'partnerId' = partner_id
    AND connector_json->>'profileVersion' = profile_version
    AND connector_json->>'environment' = 'sandbox'
    AND connector_json->>'protocol' = 'fhir-r4'
    AND connector_json->>'shadowOnly' = 'true'
    AND (connector_json->>'pollIntervalSeconds')::integer BETWEEN 30 AND 86400
    AND connector_json->'auth'->>'scheme' = 'mtls'
    AND connector_json->'auth'->>'credentialRef' LIKE 'vault://%'
  ),
  CHECK (
    (status = 'draft' AND approved_by_issuer IS NULL AND approved_by_subject IS NULL
      AND approved_at IS NULL AND activated_by_issuer IS NULL
      AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status = 'approved' AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL
      AND approved_at IS NOT NULL AND activated_by_issuer IS NULL
      AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status IN ('active', 'suspended', 'revoked')
      AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL
      AND approved_at IS NOT NULL AND activated_by_issuer IS NOT NULL
      AND activated_by_subject IS NOT NULL AND activated_at IS NOT NULL)
  ),
  CHECK (
    approved_by_issuer IS NULL
    OR approved_by_issuer <> created_by_issuer
    OR approved_by_subject <> created_by_subject
  )
);

CREATE UNIQUE INDEX partner_connector_one_active_profile
  ON integration.partner_connectors(tenant_id, facility_id, partner_id)
  WHERE status = 'active';
CREATE INDEX partner_connector_registry_status_idx
  ON integration.partner_connectors(tenant_id, facility_id, status, partner_id);

CREATE TABLE integration.partner_connector_targets (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  connector_id uuid NOT NULL,
  source_reference_digest text NOT NULL CHECK (source_reference_digest ~ '^[a-f0-9]{64}$'),
  protected_reference_ref text NOT NULL
    CHECK (protected_reference_ref ~ '^urn:medflow:protected-reference:partner-resource:[A-Za-z0-9._:-]{8,180}$'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, connector_id, source_reference_digest),
  UNIQUE (tenant_id, facility_id, connector_id, id),
  UNIQUE (tenant_id, facility_id, connector_id, id, source_reference_digest),
  FOREIGN KEY (tenant_id, facility_id, connector_id)
    REFERENCES integration.partner_connectors(tenant_id, facility_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE integration.partner_poll_jobs (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  connector_id uuid NOT NULL,
  target_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'leased', 'completed', 'quarantined', 'dead')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
  max_attempts integer NOT NULL CHECK (max_attempts BETWEEN 1 AND 8),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_generation integer NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_owner_issuer text,
  lease_owner_subject text,
  lease_until timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[A-Z0-9_]{1,64}$'),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, target_id),
  FOREIGN KEY (tenant_id, facility_id, connector_id, target_id)
    REFERENCES integration.partner_connector_targets(tenant_id, facility_id, connector_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (lease_owner_issuer, lease_owner_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (status = 'leased' AND lease_token IS NOT NULL
      AND lease_owner_issuer IS NOT NULL AND lease_owner_subject IS NOT NULL
      AND lease_until IS NOT NULL)
    OR
    (status <> 'leased' AND lease_token IS NULL
      AND lease_owner_issuer IS NULL AND lease_owner_subject IS NULL
      AND lease_until IS NULL)
  ),
  CHECK (attempt_count <= max_attempts)
);

CREATE INDEX partner_poll_job_due_idx
  ON integration.partner_poll_jobs(tenant_id, facility_id, next_attempt_at, created_at, id)
  WHERE status = 'pending';
CREATE INDEX partner_poll_job_expired_lease_idx
  ON integration.partner_poll_jobs(tenant_id, facility_id, lease_until, id)
  WHERE status = 'leased';

CREATE TABLE integration.partner_connector_cursors (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  connector_id uuid NOT NULL,
  target_id uuid NOT NULL,
  source_reference_digest text NOT NULL CHECK (source_reference_digest ~ '^[a-f0-9]{64}$'),
  revision integer NOT NULL CHECK (revision >= 1),
  etag text NOT NULL CHECK (etag ~ '^W/"[A-Za-z0-9.-]{1,64}"$'),
  source_version_token text NOT NULL CHECK (source_version_token ~ '^[A-Za-z0-9.-]{1,64}$'),
  source_last_updated timestamptz NOT NULL,
  observation_id text NOT NULL CHECK (observation_id ~ '^[a-f0-9]{64}$'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, connector_id, source_reference_digest),
  FOREIGN KEY (tenant_id, facility_id, connector_id, target_id, source_reference_digest)
    REFERENCES integration.partner_connector_targets(tenant_id, facility_id, connector_id, id, source_reference_digest)
);

CREATE TABLE integration.partner_shadow_observations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  connector_id uuid NOT NULL,
  target_id uuid NOT NULL,
  observation_id text NOT NULL CHECK (observation_id ~ '^[a-f0-9]{64}$'),
  source_reference_digest text NOT NULL CHECK (source_reference_digest ~ '^[a-f0-9]{64}$'),
  source_version_token text NOT NULL CHECK (source_version_token ~ '^[A-Za-z0-9.-]{1,64}$'),
  source_last_updated timestamptz NOT NULL,
  etag text NOT NULL CHECK (etag ~ '^W/"[A-Za-z0-9.-]{1,64}"$'),
  outcome text NOT NULL CHECK (outcome IN ('discharge_candidate', 'not_discharge')),
  reason_code text CHECK (reason_code IS NULL OR reason_code ~ '^[a-z][a-z0-9_-]{1,63}$'),
  aggregate_id uuid,
  location_id uuid,
  clinical_status text CHECK (clinical_status IS NULL OR clinical_status IN ('finished')),
  occurred_at timestamptz,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}$'),
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, connector_id, observation_id),
  FOREIGN KEY (tenant_id, facility_id, connector_id, target_id, source_reference_digest)
    REFERENCES integration.partner_connector_targets(tenant_id, facility_id, connector_id, id, source_reference_digest),
  CHECK (
    (outcome = 'discharge_candidate' AND reason_code IS NULL
      AND aggregate_id IS NOT NULL AND clinical_status = 'finished'
      AND occurred_at IS NOT NULL)
    OR
    (outcome = 'not_discharge' AND reason_code IS NOT NULL
      AND aggregate_id IS NULL AND clinical_status IS NULL
      AND occurred_at IS NULL AND location_id IS NULL)
  )
);

CREATE TABLE integration.partner_poll_job_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('pending', 'leased', 'completed', 'quarantined', 'dead')),
  to_status text NOT NULL CHECK (to_status IN ('pending', 'leased', 'completed', 'quarantined', 'dead')),
  attempt_count integer NOT NULL CHECK (attempt_count BETWEEN 0 AND 8),
  lease_generation integer NOT NULL CHECK (lease_generation >= 0),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN (
    'poll_enqueued', 'lease_claimed', 'lease_reclaimed', 'poll_completed',
    'retry_scheduled', 'retry_exhausted', 'poll_quarantined'
  )),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, job_id)
    REFERENCES integration.partner_poll_jobs(tenant_id, facility_id, id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX partner_poll_transition_history_idx
  ON integration.partner_poll_job_transitions(tenant_id, facility_id, job_id, occurred_at, id);
CREATE INDEX partner_shadow_observation_history_idx
  ON integration.partner_shadow_observations(tenant_id, facility_id, connector_id, observed_at DESC);

ALTER TABLE integration.partner_connectors ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_connectors FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_connector_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_connector_targets FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_poll_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_poll_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_connector_cursors ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_connector_cursors FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_shadow_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_shadow_observations FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_poll_job_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_poll_job_transitions FORCE ROW LEVEL SECURITY;

CREATE POLICY partner_connector_select ON integration.partner_connectors
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read', 'integration.partner.sandbox.manage',
      'integration.partner.sandbox.process'
    )
  );
CREATE POLICY partner_connector_insert ON integration.partner_connectors
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.manage'
    AND status = 'draft'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );
CREATE POLICY partner_connector_update ON integration.partner_connectors
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.manage'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.manage'
  );

CREATE POLICY partner_target_select ON integration.partner_connector_targets
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read', 'integration.partner.sandbox.manage',
      'integration.partner.sandbox.process'
    )
  );
CREATE POLICY partner_target_insert ON integration.partner_connector_targets
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.manage'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY partner_job_select ON integration.partner_poll_jobs
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read', 'integration.partner.sandbox.manage',
      'integration.partner.sandbox.process'
    )
  );
CREATE POLICY partner_job_insert ON integration.partner_poll_jobs
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.manage'
    AND status = 'pending' AND attempt_count = 0 AND lease_generation = 0
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
  );
CREATE POLICY partner_job_update ON integration.partner_poll_jobs
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );

CREATE POLICY partner_cursor_select ON integration.partner_connector_cursors
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read', 'integration.partner.sandbox.manage',
      'integration.partner.sandbox.process'
    )
  );
CREATE POLICY partner_cursor_insert ON integration.partner_connector_cursors
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );
CREATE POLICY partner_cursor_update ON integration.partner_connector_cursors
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );

CREATE POLICY partner_shadow_select ON integration.partner_shadow_observations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read', 'integration.partner.sandbox.manage',
      'integration.partner.sandbox.process'
    )
  );
CREATE POLICY partner_shadow_insert ON integration.partner_shadow_observations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );

CREATE POLICY partner_poll_transition_select ON integration.partner_poll_job_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read', 'integration.partner.sandbox.manage',
      'integration.partner.sandbox.process'
    )
  );
CREATE POLICY partner_poll_transition_insert ON integration.partner_poll_job_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.manage', 'integration.partner.sandbox.process'
    )
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
  );

GRANT USAGE ON SCHEMA integration TO medflow_app;
GRANT SELECT, INSERT ON integration.partner_connectors TO medflow_app;
GRANT UPDATE (
  status, approved_by_issuer, approved_by_subject, approved_at,
  activated_by_issuer, activated_by_subject, activated_at,
  record_version, updated_at
) ON integration.partner_connectors TO medflow_app;
GRANT SELECT, INSERT ON integration.partner_connector_targets TO medflow_app;
GRANT SELECT, INSERT ON integration.partner_poll_jobs TO medflow_app;
GRANT UPDATE (
  status, attempt_count, next_attempt_at, lease_token, lease_generation,
  lease_owner_issuer, lease_owner_subject, lease_until, last_error_code,
  updated_at, record_version
) ON integration.partner_poll_jobs TO medflow_app;
GRANT SELECT, INSERT ON integration.partner_connector_cursors TO medflow_app;
GRANT UPDATE (
  revision, etag, source_version_token, source_last_updated,
  observation_id, updated_at
) ON integration.partner_connector_cursors TO medflow_app;
GRANT SELECT, INSERT ON integration.partner_shadow_observations TO medflow_app;
GRANT SELECT, INSERT ON integration.partner_poll_job_transitions TO medflow_app;
