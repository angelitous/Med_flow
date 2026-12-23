-- Adds a database-enforced token bucket for partner poll-job admissions.
-- This is a job-admission budget, not an HTTP request-rate limit: one admitted
-- poll job may result in more than one outbound FHIR request.
--
-- The existing tenant/service advisory lock is the single serialization point
-- for repository claims, direct reservation inserts and capacity policy changes.

-- Job state and reservation deletion are changed in one transaction. Deferring
-- this FK permits the job to transition out of leased before the reservation is
-- deleted, while still requiring both changes to be consistent at COMMIT.
ALTER TABLE integration.partner_worker_capacity_leases
  DROP CONSTRAINT partner_worker_capacity_lease_job_fk;
ALTER TABLE integration.partner_worker_capacity_leases
  ADD CONSTRAINT partner_worker_capacity_lease_job_fk
  FOREIGN KEY (tenant_id, facility_id, reservation_id)
  REFERENCES integration.partner_poll_jobs(tenant_id, facility_id, capacity_reservation_id)
  ON DELETE CASCADE
  DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE integration.partner_worker_capacity_policies
  ADD COLUMN max_job_admissions_per_minute integer NOT NULL DEFAULT 60
    CHECK (max_job_admissions_per_minute BETWEEN 1 AND 3600),
  ADD COLUMN admission_tokens numeric(12,4) NOT NULL DEFAULT 60
    CHECK (
      admission_tokens >= 0
      AND admission_tokens <= max_job_admissions_per_minute
    ),
  ADD COLUMN admission_refilled_at timestamptz NOT NULL DEFAULT clock_timestamp();

COMMENT ON COLUMN integration.partner_worker_capacity_policies.max_job_admissions_per_minute IS
  'Maximum partner poll-job admissions per minute for this tenant/service. This is not an HTTP request-rate measurement.';
COMMENT ON COLUMN integration.partner_worker_capacity_policies.admission_tokens IS
  'Database-time token bucket balance for poll-job admissions; one token is consumed per capacity reservation.';
COMMENT ON COLUMN integration.partner_worker_capacity_policies.admission_refilled_at IS
  'Last database timestamp used to refill the admission token bucket.';

DROP POLICY IF EXISTS partner_worker_capacity_policy_insert
  ON integration.partner_worker_capacity_policies;
CREATE POLICY partner_worker_capacity_policy_insert
  ON integration.partner_worker_capacity_policies
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND admission_refilled_at <= clock_timestamp()
    AND (
      (
        current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
        AND max_concurrent = 8
        AND max_per_facility = 4
        AND max_job_admissions_per_minute = 60
        AND admission_tokens = 60
        AND updated_by_issuer IS NULL
        AND updated_by_subject IS NULL
      )
      OR
      (
        current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.capacity.manage'
        AND updated_by_issuer = current_setting('medflow.actor_issuer', true)
        AND updated_by_subject = current_setting('medflow.actor_subject', true)
      )
    )
  );

CREATE POLICY partner_worker_capacity_policy_admission_update
  ON integration.partner_worker_capacity_policies
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.purpose_code', true) = 'operations'
    AND current_setting('medflow.permission_code', true) = 'integration.partner.sandbox.process'
  );

CREATE POLICY partner_worker_capacity_policy_manager_update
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
  );

DROP POLICY IF EXISTS partner_worker_capacity_policy_delete
  ON integration.partner_worker_capacity_policies;

GRANT UPDATE (admission_tokens, admission_refilled_at)
  ON integration.partner_worker_capacity_policies TO medflow_app;
GRANT UPDATE (
  max_concurrent, max_per_facility, max_job_admissions_per_minute,
  updated_by_issuer, updated_by_subject, updated_at
) ON integration.partner_worker_capacity_policies TO medflow_app;

CREATE FUNCTION integration.guard_partner_worker_capacity_admission_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_refill numeric;
  v_now timestamptz;
  v_permission text;
BEGIN
  v_permission := current_setting('medflow.permission_code', true);
  v_now := clock_timestamp();

  IF current_setting('medflow.purpose_code', true) IS DISTINCT FROM 'operations'
     OR (
       v_permission IS DISTINCT FROM 'integration.partner.sandbox.process'
       AND v_permission IS DISTINCT FROM 'integration.partner.sandbox.capacity.manage'
     ) THEN
    RAISE EXCEPTION 'only an authorized partner worker or institutional capacity manager may update the capacity policy'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.service_code IS DISTINCT FROM OLD.service_code
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'worker capacity policy identity is immutable'
      USING ERRCODE = '42501';
  END IF;

  IF v_permission = 'integration.partner.sandbox.process' THEN
    IF NEW.max_concurrent IS DISTINCT FROM OLD.max_concurrent
       OR NEW.max_per_facility IS DISTINCT FROM OLD.max_per_facility
       OR NEW.max_job_admissions_per_minute IS DISTINCT FROM OLD.max_job_admissions_per_minute
       OR NEW.updated_by_issuer IS DISTINCT FROM OLD.updated_by_issuer
       OR NEW.updated_by_subject IS DISTINCT FROM OLD.updated_by_subject
       OR NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN
      RAISE EXCEPTION 'worker process cannot change institutional capacity policy configuration'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.admission_refilled_at < OLD.admission_refilled_at
       OR NEW.admission_refilled_at > v_now THEN
      RAISE EXCEPTION 'admission token-bucket timestamp cannot move backwards or into the future'
        USING ERRCODE = '42501';
    END IF;

    v_refill := LEAST(
      OLD.max_job_admissions_per_minute::numeric,
      OLD.admission_tokens + GREATEST(
        0,
        EXTRACT(EPOCH FROM (NEW.admission_refilled_at - OLD.admission_refilled_at))
          * OLD.max_job_admissions_per_minute::numeric / 60.0
      )
    );

    IF NEW.admission_tokens < 0 OR NEW.admission_tokens > v_refill THEN
      RAISE EXCEPTION 'worker process cannot mint admission tokens'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    IF NEW.admission_tokens IS DISTINCT FROM
         LEAST(OLD.admission_tokens, NEW.max_job_admissions_per_minute::numeric)
       OR NEW.admission_refilled_at < OLD.admission_refilled_at
       OR NEW.admission_refilled_at > v_now THEN
      RAISE EXCEPTION 'capacity manager may only clamp the admission bucket when lowering its ceiling'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.updated_by_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
       OR NEW.updated_by_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true)
       OR NEW.updated_at < OLD.updated_at
       OR NEW.updated_at > v_now THEN
      RAISE EXCEPTION 'capacity policy changes must be attributed to the active institutional manager'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_worker_capacity_admission_update_guard
  BEFORE UPDATE ON integration.partner_worker_capacity_policies
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_worker_capacity_admission_update();

CREATE FUNCTION integration.guard_partner_worker_capacity_lease_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_max_concurrent integer;
  v_max_per_facility integer;
  v_max_job_admissions integer;
  v_admission_tokens numeric(12,4);
  v_admission_refilled_at timestamptz;
  v_active_tenant integer;
  v_active_facility integer;
  v_refilled_tokens numeric;
  v_now timestamptz;
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
     OR NEW.facility_id IS DISTINCT FROM NULLIF(current_setting('medflow.facility_id', true), '')::uuid
     OR NEW.service_code IS DISTINCT FROM 'partner_sandbox_poll'
     OR current_setting('medflow.purpose_code', true) IS DISTINCT FROM 'operations'
     OR current_setting('medflow.permission_code', true) IS DISTINCT FROM 'integration.partner.sandbox.process' THEN
    RAISE EXCEPTION 'capacity reservation requires the current facility worker context'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      'medflow.partner-worker-capacity.v1:' || NEW.tenant_id::text || ':' || NEW.service_code,
      0
    )
  );

  IF NOT EXISTS (
    SELECT 1
      FROM integration.partner_poll_jobs job
     WHERE job.tenant_id = NEW.tenant_id
       AND job.facility_id = NEW.facility_id
       AND job.capacity_reservation_id = NEW.reservation_id
       AND job.status = 'leased'
       AND job.lease_until = NEW.lease_until
       AND job.lease_owner_issuer = current_setting('medflow.actor_issuer', true)
       AND job.lease_owner_subject = current_setting('medflow.actor_subject', true)
  ) THEN
    RAISE EXCEPTION 'capacity reservation must match the current facility-scoped job lease'
      USING ERRCODE = '42501';
  END IF;

  SELECT max_concurrent, max_per_facility, max_job_admissions_per_minute,
         admission_tokens, admission_refilled_at
    INTO v_max_concurrent, v_max_per_facility, v_max_job_admissions,
         v_admission_tokens, v_admission_refilled_at
    FROM integration.partner_worker_capacity_policies
   WHERE tenant_id = NEW.tenant_id
     AND service_code = NEW.service_code;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'distributed worker capacity policy is missing'
      USING ERRCODE = '55000';
  END IF;

  SELECT
    count(*) FILTER (WHERE lease_until > clock_timestamp())::integer,
    count(*) FILTER (
      WHERE facility_id = NEW.facility_id AND lease_until > clock_timestamp()
    )::integer
    INTO v_active_tenant, v_active_facility
    FROM integration.partner_worker_capacity_leases
   WHERE tenant_id = NEW.tenant_id
     AND service_code = NEW.service_code;

  IF v_active_tenant >= v_max_concurrent THEN
    RAISE EXCEPTION 'institution-wide partner worker capacity is exhausted'
      USING ERRCODE = '53300';
  END IF;

  IF v_active_facility >= v_max_per_facility THEN
    RAISE EXCEPTION 'facility partner worker capacity is exhausted'
      USING ERRCODE = '53300';
  END IF;

  v_now := clock_timestamp();
  v_refilled_tokens := LEAST(
    v_max_job_admissions::numeric,
    v_admission_tokens + GREATEST(
      0,
      EXTRACT(EPOCH FROM (v_now - v_admission_refilled_at))
        * v_max_job_admissions::numeric / 60.0
    )
  );

  IF v_refilled_tokens < 1 THEN
    RAISE EXCEPTION 'partner poll-job admission rate limit is exhausted'
      USING ERRCODE = '53300';
  END IF;

  UPDATE integration.partner_worker_capacity_policies
     SET admission_tokens = v_refilled_tokens - 1,
         admission_refilled_at = v_now
   WHERE tenant_id = NEW.tenant_id
     AND service_code = NEW.service_code;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'partner worker admission token bucket could not be updated'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_worker_capacity_lease_admission_guard
  BEFORE INSERT ON integration.partner_worker_capacity_leases
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_worker_capacity_lease_insert();

CREATE FUNCTION integration.guard_partner_worker_capacity_lease_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.lease_until > clock_timestamp() THEN
    IF OLD.facility_id IS DISTINCT FROM NULLIF(current_setting('medflow.facility_id', true), '')::uuid
       OR current_setting('medflow.purpose_code', true) IS DISTINCT FROM 'operations'
       OR current_setting('medflow.permission_code', true) IS DISTINCT FROM 'integration.partner.sandbox.process' THEN
      RAISE EXCEPTION 'a live capacity reservation may only be released by its owning facility worker'
        USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
      SELECT 1
        FROM integration.partner_poll_jobs job
       WHERE job.tenant_id = OLD.tenant_id
         AND job.facility_id = OLD.facility_id
         AND job.capacity_reservation_id = OLD.reservation_id
         AND job.status = 'leased'
         AND job.lease_until > clock_timestamp()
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

CREATE FUNCTION integration.guard_partner_poll_job_initial_capacity_state()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'leased' THEN
    RAISE EXCEPTION 'partner poll jobs must be enqueued pending and claimed through a capacity reservation'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER partner_poll_job_initial_capacity_state_guard
  BEFORE INSERT ON integration.partner_poll_jobs
  FOR EACH ROW EXECUTE FUNCTION integration.guard_partner_poll_job_initial_capacity_state();

CREATE FUNCTION integration.assert_partner_poll_job_capacity_reservation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status text;
  v_reservation_id uuid;
  v_lease_until timestamptz;
BEGIN
  SELECT status, capacity_reservation_id, lease_until
    INTO v_status, v_reservation_id, v_lease_until
    FROM integration.partner_poll_jobs
   WHERE tenant_id = NEW.tenant_id
     AND facility_id = NEW.facility_id
     AND id = NEW.id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_status = 'leased' AND v_lease_until > clock_timestamp() THEN
    IF v_reservation_id IS NULL OR NOT EXISTS (
      SELECT 1
        FROM integration.partner_worker_capacity_leases capacity
       WHERE capacity.tenant_id = NEW.tenant_id
         AND capacity.service_code = 'partner_sandbox_poll'
         AND capacity.facility_id = NEW.facility_id
         AND capacity.reservation_id = v_reservation_id
         AND capacity.lease_until = v_lease_until
    ) THEN
      RAISE EXCEPTION 'every active partner poll lease must have exactly one distributed capacity reservation'
        USING ERRCODE = '23514';
    END IF;
  ELSIF v_status <> 'leased' AND TG_OP = 'UPDATE' THEN
    IF OLD.capacity_reservation_id IS NOT NULL AND EXISTS (
      SELECT 1
        FROM integration.partner_worker_capacity_leases capacity
       WHERE capacity.tenant_id = OLD.tenant_id
         AND capacity.service_code = 'partner_sandbox_poll'
         AND capacity.facility_id = OLD.facility_id
         AND capacity.reservation_id = OLD.capacity_reservation_id
    ) THEN
      RAISE EXCEPTION 'a released partner poll job cannot retain a distributed capacity reservation'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER partner_poll_job_capacity_reservation_consistency
  AFTER INSERT OR UPDATE
  ON integration.partner_poll_jobs
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION integration.assert_partner_poll_job_capacity_reservation();
