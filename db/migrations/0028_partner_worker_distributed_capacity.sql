-- Distributed, institution-wide admission control for partner FHIR workers.
-- PostgreSQL is the shared coordination plane; no Redis or process-local quota is trusted.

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
    'integration.partner.sandbox.process', 'integration.partner.worker.capacity.manage'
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
  tenant_id uuid NOT NULL,
  service_code text NOT NULL CHECK (service_code = 'partner_fhir_poll'),
  max_concurrent integer NOT NULL CHECK (max_concurrent BETWEEN 1 AND 32),
  max_requests_per_minute integer NOT NULL CHECK (max_requests_per_minute BETWEEN 1 AND 3600),
  rate_tokens numeric(12,4) NOT NULL CHECK (
    rate_tokens >= 0 AND rate_tokens <= max_requests_per_minute
  ),
  rate_updated_at timestamptz NOT NULL DEFAULT now(),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  updated_by_issuer text NOT NULL,
  updated_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  PRIMARY KEY (tenant_id, service_code),
  FOREIGN KEY (tenant_id)
    REFERENCES organization.tenants(id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (updated_by_issuer, updated_by_subject)
    REFERENCES identity.principals(issuer, subject)
);
CREATE TABLE integration.partner_worker_capacity_leases (
  tenant_id uuid NOT NULL,
  service_code text NOT NULL CHECK (service_code = 'partner_fhir_poll'),
  facility_id uuid NOT NULL,
  job_id uuid NOT NULL,
  lease_token uuid NOT NULL,
  lease_generation integer NOT NULL CHECK (lease_generation >= 1),
  owner_issuer text NOT NULL,
  owner_subject text NOT NULL,
  lease_until timestamptz NOT NULL,
  acquired_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, service_code, lease_token),
  FOREIGN KEY (tenant_id, service_code)
    REFERENCES integration.partner_worker_capacity_policies(tenant_id, service_code)
    ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, facility_id, job_id)
    REFERENCES integration.partner_poll_jobs(tenant_id, facility_id, id),
  FOREIGN KEY (owner_issuer, owner_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX partner_worker_capacity_leases_active_idx
  ON integration.partner_worker_capacity_leases (tenant_id, service_code, lease_until);

COMMENT ON TABLE integration.partner_worker_capacity_leases IS
  'Tenant-wide admission reservations. Facility/job identifiers and owner fields are not selectable by medflow_app; no patient or clinical data is stored.';

COMMENT ON TABLE integration.partner_worker_capacity_policies IS
  'Institution-controlled tenant-wide admission limits for partner worker service scopes. The row lock serializes all replica admissions across facilities and replicas.';
COMMENT ON COLUMN integration.partner_worker_capacity_policies.max_concurrent IS
  'Maximum unexpired partner poll job leases admitted concurrently for this institution/service across all facilities.';
COMMENT ON COLUMN integration.partner_worker_capacity_policies.rate_tokens IS
  'Token-bucket balance for poll admissions; refill is computed from database time under the policy row lock.';

-- Existing active connectors receive one conservative policy per institution. New tenants
-- are initialized lazily by the first authorized worker claim using the same fixed defaults.
INSERT INTO integration.partner_worker_capacity_policies (
  tenant_id, service_code, max_concurrent,
  max_requests_per_minute, rate_tokens, rate_updated_at,
  created_by_issuer, created_by_subject, updated_by_issuer, updated_by_subject
)
SELECT DISTINCT ON (tenant_id)
  tenant_id, 'partner_fhir_poll', 2, 60, 60, now(),
  activated_by_issuer, activated_by_subject,
  activated_by_issuer, activated_by_subject
FROM integration.partner_connectors
WHERE activated_by_issuer IS NOT NULL AND activated_by_subject IS NOT NULL
ORDER BY tenant_id, facility_id, id
ON CONFLICT (tenant_id, service_code) DO NOTHING;

-- Backfill live reservations so a rolling migration does not temporarily erase
-- capacity already consumed by jobs claimed before this migration.
INSERT INTO integration.partner_worker_capacity_leases (
  tenant_id, service_code, facility_id, job_id, lease_token, lease_generation,
  owner_issuer, owner_subject, lease_until
)
SELECT j.tenant_id, 'partner_fhir_poll', j.facility_id, j.id, j.lease_token,
       j.lease_generation, j.lease_owner_issuer, j.lease_owner_subject, j.lease_until
FROM integration.partner_poll_jobs j
WHERE j.status = 'leased' AND j.lease_until > now()
ON CONFLICT (tenant_id, service_code, lease_token) DO NOTHING;


CREATE FUNCTION integration.guard_partner_worker_capacity_policy_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.service_code IS DISTINCT FROM OLD.service_code
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'partner worker capacity policy identity is immutable'
      USING ERRCODE = '42501';
  END IF;

  IF current_setting('medflow.permission_code', true)
       IS DISTINCT FROM 'integration.partner.worker.capacity.manage'
     AND (
       NEW.max_concurrent IS DISTINCT FROM OLD.max_concurrent
       OR NEW.max_requests_per_minute IS DISTINCT FROM OLD.max_requests_per_minute
       OR NEW.updated_by_issuer IS DISTINCT FROM OLD.updated_by_issuer
       OR NEW.updated_by_subject IS DISTINCT FROM OLD.updated_by_subject
       OR NEW.updated_at IS DISTINCT FROM OLD.updated_at
       OR NEW.record_version IS DISTINCT FROM OLD.record_version
     ) THEN
    RAISE EXCEPTION 'only an institutional manager may change worker capacity limits'
      USING ERRCODE = '42501';
  END IF;

  IF current_setting('medflow.permission_code', true) = 'integration.partner.worker.capacity.manage'
     AND (
       NEW.updated_by_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
       OR NEW.updated_by_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true)
     ) THEN
    RAISE EXCEPTION 'capacity policy editor must be the authenticated actor'
      USING ERRCODE = '42501';
  END IF;

  IF current_setting('medflow.permission_code', true)
       IS DISTINCT FROM 'integration.partner.worker.capacity.manage' THEN
    IF NEW.rate_updated_at < OLD.rate_updated_at
       OR NEW.rate_updated_at > clock_timestamp() THEN
      RAISE EXCEPTION 'worker token-bucket timestamp cannot move backwards or into the future'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.rate_tokens > LEAST(
         OLD.max_requests_per_minute::numeric,
         OLD.rate_tokens + GREATEST(
           0,
           EXTRACT(EPOCH FROM (NEW.rate_updated_at - OLD.rate_updated_at))
             * OLD.max_requests_per_minute::numeric / 60.0
         )
       ) THEN
      RAISE EXCEPTION 'worker process cannot mint request-rate tokens'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_worker_capacity_policy_guard
  BEFORE UPDATE ON integration.partner_worker_capacity_policies
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_worker_capacity_policy_update();

CREATE FUNCTION integration.guard_partner_worker_capacity_lease_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_max_concurrent integer;
  v_max_requests_per_minute integer;
  v_rate_tokens numeric(12,4);
  v_rate_updated_at timestamptz;
  v_active_leases integer;
  v_available_tokens numeric;
BEGIN
  IF NEW.facility_id IS DISTINCT FROM NULLIF(current_setting('medflow.facility_id', true), '')::uuid
     OR NEW.owner_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
     OR NEW.owner_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true) THEN
    RAISE EXCEPTION 'capacity reservation must belong to the current facility worker'
      USING ERRCODE = '42501';
  END IF;

  -- Job lookup is filtered by the current facility's partner_poll_jobs RLS.
  IF NOT EXISTS (
    SELECT 1
      FROM integration.partner_poll_jobs j
     WHERE j.tenant_id = NEW.tenant_id
       AND j.facility_id = NEW.facility_id
       AND j.id = NEW.job_id
       AND j.status = 'leased'
       AND j.lease_token = NEW.lease_token
       AND j.lease_generation = NEW.lease_generation
       AND j.lease_until = NEW.lease_until
       AND j.lease_owner_issuer = NEW.owner_issuer
       AND j.lease_owner_subject = NEW.owner_subject
  ) THEN
    RAISE EXCEPTION 'capacity reservation must match a current facility-scoped poll lease'
      USING ERRCODE = '42501';
  END IF;

  -- The policy row serializes both concurrency and token-bucket admission at
  -- the database boundary, even if a caller bypasses the repository method.
  SELECT max_concurrent, max_requests_per_minute, rate_tokens, rate_updated_at
    INTO v_max_concurrent, v_max_requests_per_minute, v_rate_tokens, v_rate_updated_at
    FROM integration.partner_worker_capacity_policies
   WHERE tenant_id = NEW.tenant_id AND service_code = NEW.service_code
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'distributed worker capacity policy is missing'
      USING ERRCODE = '55000';
  END IF;

  SELECT count(lease_token)::integer
    INTO v_active_leases
    FROM integration.partner_worker_capacity_leases
   WHERE tenant_id = NEW.tenant_id
     AND service_code = NEW.service_code
     AND lease_until > clock_timestamp();
  IF v_active_leases >= v_max_concurrent THEN
    RAISE EXCEPTION 'institution-wide worker concurrency limit reached'
      USING ERRCODE = '55000';
  END IF;

  v_available_tokens := LEAST(
    v_max_requests_per_minute::numeric,
    v_rate_tokens + GREATEST(
      0,
      EXTRACT(EPOCH FROM (clock_timestamp() - v_rate_updated_at))
        * v_max_requests_per_minute::numeric / 60.0
    )
  );
  IF v_available_tokens < 1 THEN
    RAISE EXCEPTION 'institution-wide partner worker request rate limit reached'
      USING ERRCODE = '55000';
  END IF;

  UPDATE integration.partner_worker_capacity_policies
     SET rate_tokens = v_available_tokens - 1,
         rate_updated_at = clock_timestamp()
   WHERE tenant_id = NEW.tenant_id AND service_code = NEW.service_code;
  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_worker_capacity_lease_insert_guard
  BEFORE INSERT ON integration.partner_worker_capacity_leases
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_worker_capacity_lease_insert();

CREATE FUNCTION integration.guard_partner_poll_unexpired_lease_owner()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'leased' AND OLD.lease_until > clock_timestamp() THEN
    IF OLD.lease_owner_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
       OR OLD.lease_owner_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true) THEN
      RAISE EXCEPTION 'only the owning worker may transition an unexpired partner poll lease'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NEW.status = 'leased' AND (
    NEW.lease_generation <> OLD.lease_generation + 1
    OR NEW.lease_token IS NULL
    OR NEW.lease_token IS NOT DISTINCT FROM OLD.lease_token
    OR NEW.lease_owner_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
    OR NEW.lease_owner_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true)
    OR NEW.lease_until <= clock_timestamp()
  ) THEN
    RAISE EXCEPTION 'a new partner poll lease requires a fresh fencing generation, token and current owner'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_poll_job_unexpired_lease_owner_guard
  BEFORE UPDATE OF status, lease_token, lease_generation, lease_owner_issuer,
                   lease_owner_subject, lease_until
  ON integration.partner_poll_jobs
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_poll_unexpired_lease_owner();

CREATE FUNCTION integration.guard_partner_poll_job_initial_status()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'leased' THEN
    RAISE EXCEPTION 'partner poll jobs must be enqueued pending and claimed through a lease transition'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_poll_job_initial_status_guard
  BEFORE INSERT ON integration.partner_poll_jobs
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_poll_job_initial_status();

CREATE FUNCTION integration.reserve_partner_worker_capacity_after_job_lease()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO integration.partner_worker_capacity_leases (
    tenant_id, service_code, facility_id, job_id, lease_token, lease_generation,
    owner_issuer, owner_subject, lease_until
  ) VALUES (
    NEW.tenant_id, 'partner_fhir_poll', NEW.facility_id, NEW.id,
    NEW.lease_token, NEW.lease_generation,
    NEW.lease_owner_issuer, NEW.lease_owner_subject, NEW.lease_until
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_poll_job_capacity_reservation_after_insert
  AFTER INSERT ON integration.partner_poll_jobs
  FOR EACH ROW WHEN (NEW.status = 'leased')
  EXECUTE FUNCTION integration.reserve_partner_worker_capacity_after_job_lease();

CREATE TRIGGER partner_poll_job_capacity_reservation_after_lease
  AFTER UPDATE OF status, lease_token, lease_generation
  ON integration.partner_poll_jobs
  FOR EACH ROW
  WHEN (
    NEW.status = 'leased'
    AND (
      OLD.status IS DISTINCT FROM 'leased'
      OR OLD.lease_token IS DISTINCT FROM NEW.lease_token
      OR OLD.lease_generation IS DISTINCT FROM NEW.lease_generation
      OR OLD.lease_owner_issuer IS DISTINCT FROM NEW.lease_owner_issuer
      OR OLD.lease_owner_subject IS DISTINCT FROM NEW.lease_owner_subject
      OR OLD.lease_until IS DISTINCT FROM NEW.lease_until
    )
  )
  EXECUTE FUNCTION integration.reserve_partner_worker_capacity_after_job_lease();

CREATE FUNCTION integration.guard_partner_worker_capacity_lease_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.lease_until > clock_timestamp() THEN
    IF OLD.facility_id IS DISTINCT FROM NULLIF(current_setting('medflow.facility_id', true), '')::uuid
       OR OLD.owner_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
       OR OLD.owner_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true) THEN
      RAISE EXCEPTION 'a live capacity reservation may only be released by its owning facility worker'
        USING ERRCODE = '42501';
    END IF;

    -- A live reservation cannot be dropped while its job still carries the
    -- same active lease. Expiry cleanup is the only cross-facility delete path.
    IF EXISTS (
      SELECT 1
        FROM integration.partner_poll_jobs j
       WHERE j.tenant_id = OLD.tenant_id
         AND j.facility_id = OLD.facility_id
         AND j.id = OLD.job_id
         AND j.status = 'leased'
         AND j.lease_token = OLD.lease_token
         AND j.lease_generation = OLD.lease_generation
         AND j.lease_until > clock_timestamp()
    ) THEN
      RAISE EXCEPTION 'a live capacity reservation cannot be deleted before its job lease is released'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER partner_worker_capacity_lease_delete_guard
  BEFORE DELETE ON integration.partner_worker_capacity_leases
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_worker_capacity_lease_delete();
ALTER TABLE integration.partner_worker_capacity_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_worker_capacity_policies FORCE ROW LEVEL SECURITY;

ALTER TABLE integration.partner_worker_capacity_leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.partner_worker_capacity_leases FORCE ROW LEVEL SECURITY;

CREATE POLICY partner_worker_capacity_lease_select
  ON integration.partner_worker_capacity_leases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.worker.capacity.manage',
      'integration.partner.sandbox.process'
    )
  );

CREATE POLICY partner_worker_capacity_lease_insert
  ON integration.partner_worker_capacity_leases
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );

CREATE POLICY partner_worker_capacity_lease_delete
  ON integration.partner_worker_capacity_leases
  FOR DELETE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );

CREATE POLICY partner_worker_capacity_policy_select
  ON integration.partner_worker_capacity_policies
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.sandbox.read',
      'integration.partner.worker.capacity.manage',
      'integration.partner.sandbox.process'
    )
  );

CREATE POLICY partner_worker_capacity_policy_insert
  ON integration.partner_worker_capacity_policies
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND updated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND updated_by_subject = current_setting('medflow.actor_subject', true)
    AND (
      current_setting('medflow.permission_code', true) = 'integration.partner.worker.capacity.manage'
      OR
      (
        current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
        AND max_concurrent = 2
        AND max_requests_per_minute = 60
        AND rate_tokens = 60
      )
    )
  );

CREATE POLICY partner_worker_capacity_policy_update
  ON integration.partner_worker_capacity_policies
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.worker.capacity.manage',
      'integration.partner.sandbox.process'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) IN (
      'integration.partner.worker.capacity.manage',
      'integration.partner.sandbox.process'
    )
  );

GRANT SELECT, INSERT ON integration.partner_worker_capacity_policies TO medflow_app;
GRANT UPDATE (
  rate_tokens, rate_updated_at,
  max_concurrent, max_requests_per_minute,
  updated_by_issuer, updated_by_subject, updated_at, record_version
) ON integration.partner_worker_capacity_policies TO medflow_app;
GRANT SELECT (tenant_id, service_code, lease_token, lease_generation, lease_until)
  ON integration.partner_worker_capacity_leases TO medflow_app;
GRANT INSERT, DELETE ON integration.partner_worker_capacity_leases TO medflow_app;
GRANT USAGE ON SCHEMA integration TO medflow_app;
