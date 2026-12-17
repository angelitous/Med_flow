-- MEDFLOW ADT: versioned encounter lifecycle transitions.
-- Runtime access remains constrained by the existing institutional authorization context.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;

ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code IN (
    'patient.read', 'patient.create', 'encounter.read',
    'encounter.create', 'encounter.update'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;

ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN ('patient.create', 'encounter.create', 'encounter.update'));

ALTER TABLE patient_administration.encounters
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

GRANT UPDATE (status, record_version, ended_at, updated_at)
  ON patient_administration.encounters TO medflow_app;

CREATE POLICY encounter_update_in_context
  ON patient_administration.encounters
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'encounter.update'
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes pas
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
    AND current_setting('medflow.permission_code', true) = 'encounter.update'
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = encounters.tenant_id
         AND pas.patient_id = encounters.patient_id
         AND pas.facility_id = encounters.facility_id
         AND pas.purpose_code = encounters.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;

CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) = 'patient.create')
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN ('encounter.create', 'encounter.update'))
    )
  );
