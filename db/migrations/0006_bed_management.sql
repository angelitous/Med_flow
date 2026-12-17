-- MEDFLOW ADT: institutional bed inventory and encounter allocation.
-- Occupancy is derived from active assignments; operational status is kept separately.
ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code IN (
    'patient.read', 'patient.create', 'encounter.read', 'encounter.create',
    'encounter.update', 'bed.read', 'bed.assign'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN ('patient.create', 'encounter.create', 'encounter.update', 'bed.assign'));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN ('patient', 'encounter', 'authorization', 'bed', 'bed_assignment'));

CREATE UNIQUE INDEX encounters_tenant_facility_id_unique
  ON patient_administration.encounters(tenant_id, facility_id, id);

CREATE TABLE patient_administration.hospital_units (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, code),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES organization.facilities(tenant_id, id)
);

CREATE TABLE patient_administration.rooms (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  unit_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, unit_id, code),
  FOREIGN KEY (tenant_id, facility_id, unit_id)
    REFERENCES patient_administration.hospital_units(tenant_id, facility_id, id)
);

CREATE TABLE patient_administration.beds (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  room_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$'),
  operational_status text NOT NULL DEFAULT 'available'
    CHECK (operational_status IN ('available', 'blocked', 'maintenance')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, room_id, code),
  FOREIGN KEY (tenant_id, facility_id, room_id)
    REFERENCES patient_administration.rooms(tenant_id, facility_id, id)
);

CREATE TABLE patient_administration.bed_assignments (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL,
  bed_id uuid NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  assigned_by_issuer text NOT NULL,
  assigned_by_subject text NOT NULL,
  released_by_issuer text,
  released_by_subject text,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, facility_id, encounter_id)
    REFERENCES patient_administration.encounters(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, bed_id)
    REFERENCES patient_administration.beds(tenant_id, facility_id, id),
  FOREIGN KEY (assigned_by_issuer, assigned_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (released_by_issuer, released_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (released_at IS NULL AND released_by_issuer IS NULL AND released_by_subject IS NULL)
    OR
    (released_at IS NOT NULL AND released_by_issuer IS NOT NULL AND released_by_subject IS NOT NULL
      AND released_at >= assigned_at)
  )
);

CREATE UNIQUE INDEX bed_one_active_assignment_per_bed
  ON patient_administration.bed_assignments(tenant_id, facility_id, bed_id)
  WHERE released_at IS NULL;
CREATE UNIQUE INDEX encounter_one_active_bed_assignment
  ON patient_administration.bed_assignments(tenant_id, facility_id, encounter_id)
  WHERE released_at IS NULL;
CREATE INDEX bed_assignment_encounter_history
  ON patient_administration.bed_assignments(tenant_id, facility_id, encounter_id, assigned_at DESC);

ALTER TABLE patient_administration.hospital_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.hospital_units FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.rooms FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.beds ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.beds FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.bed_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.bed_assignments FORCE ROW LEVEL SECURITY;

CREATE POLICY hospital_unit_context_select ON patient_administration.hospital_units
  FOR SELECT TO medflow_app
  USING (tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND status = 'active'
    AND current_setting('medflow.permission_code', true) IN ('bed.read', 'bed.assign'));
CREATE POLICY room_context_select ON patient_administration.rooms
  FOR SELECT TO medflow_app
  USING (tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND status = 'active'
    AND current_setting('medflow.permission_code', true) IN ('bed.read', 'bed.assign'));
CREATE POLICY bed_context_select ON patient_administration.beds
  FOR SELECT TO medflow_app
  USING (tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN ('bed.read', 'bed.assign'));
CREATE POLICY encounter_bed_assignment_version_update ON patient_administration.encounters
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'bed.assign'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = encounters.tenant_id
         AND pas.patient_id = encounters.patient_id
         AND pas.facility_id = encounters.facility_id
         AND pas.purpose_code = encounters.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'bed.assign'
  );

CREATE POLICY bed_assignment_context_select ON patient_administration.bed_assignments
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN ('bed.read', 'bed.assign', 'encounter.update')
    AND EXISTS (
      SELECT 1 FROM patient_administration.encounters e
      JOIN patient_administration.patient_access_scopes pas
        ON pas.tenant_id = e.tenant_id AND pas.patient_id = e.patient_id
       AND pas.facility_id = e.facility_id AND pas.purpose_code = e.purpose_code
      WHERE e.tenant_id = bed_assignments.tenant_id
        AND e.facility_id = bed_assignments.facility_id
        AND e.id = bed_assignments.encounter_id
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );
CREATE POLICY bed_assignment_context_insert ON patient_administration.bed_assignments
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND assigned_by_issuer = current_setting('medflow.actor_issuer', true)
    AND assigned_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'bed.assign'
    AND EXISTS (
      SELECT 1 FROM patient_administration.encounters e
      JOIN patient_administration.patient_access_scopes pas
        ON pas.tenant_id = e.tenant_id AND pas.patient_id = e.patient_id
       AND pas.facility_id = e.facility_id AND pas.purpose_code = e.purpose_code
      WHERE e.tenant_id = bed_assignments.tenant_id
        AND e.facility_id = bed_assignments.facility_id
        AND e.id = bed_assignments.encounter_id
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.beds b
      WHERE b.tenant_id = bed_assignments.tenant_id
        AND b.facility_id = bed_assignments.facility_id
        AND b.id = bed_assignments.bed_id
        AND b.operational_status = 'available'
    )
  );
CREATE POLICY bed_assignment_context_update ON patient_administration.bed_assignments
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) = 'bed.assign'
    AND EXISTS (
      SELECT 1 FROM patient_administration.encounters e
      JOIN patient_administration.patient_access_scopes pas
        ON pas.tenant_id = e.tenant_id AND pas.patient_id = e.patient_id
       AND pas.facility_id = e.facility_id AND pas.purpose_code = e.purpose_code
      WHERE e.tenant_id = bed_assignments.tenant_id
        AND e.facility_id = bed_assignments.facility_id
        AND e.id = bed_assignments.encounter_id
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND released_by_issuer = current_setting('medflow.actor_issuer', true)
    AND released_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'bed.assign'
    AND EXISTS (
      SELECT 1 FROM patient_administration.encounters e
      JOIN patient_administration.patient_access_scopes pas
        ON pas.tenant_id = e.tenant_id AND pas.patient_id = e.patient_id
       AND pas.facility_id = e.facility_id AND pas.purpose_code = e.purpose_code
      WHERE e.tenant_id = bed_assignments.tenant_id
        AND e.facility_id = bed_assignments.facility_id
        AND e.id = bed_assignments.encounter_id
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

GRANT USAGE ON SCHEMA patient_administration TO medflow_app;
GRANT SELECT ON patient_administration.hospital_units, patient_administration.rooms,
  patient_administration.beds, patient_administration.bed_assignments TO medflow_app;
GRANT INSERT ON patient_administration.bed_assignments TO medflow_app;
GRANT UPDATE (released_at, released_by_issuer, released_by_subject)
  ON patient_administration.bed_assignments TO medflow_app;

-- bed.assign may advance the encounter version but must never mutate its clinical lifecycle.
CREATE OR REPLACE FUNCTION patient_administration.guard_bed_assignment_encounter_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  IF current_setting('medflow.permission_code', true) = 'bed.assign' THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.ended_at IS DISTINCT FROM OLD.ended_at
       OR NEW.started_at IS DISTINCT FROM OLD.started_at
       OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
       OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
       OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
       OR NEW.record_version <> OLD.record_version + 1
       OR NEW.updated_at < OLD.updated_at THEN
      RAISE EXCEPTION 'bed.assign may only advance encounter record_version'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$medflow$;
CREATE TRIGGER guard_bed_assignment_encounter_update
  BEFORE UPDATE ON patient_administration.encounters
  FOR EACH ROW EXECUTE FUNCTION patient_administration.guard_bed_assignment_encounter_update();

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) = 'patient.create')
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN ('encounter.create', 'encounter.update', 'bed.assign'))
    )
  );
