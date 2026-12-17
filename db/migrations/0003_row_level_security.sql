ALTER TABLE organization.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization.tenants FORCE ROW LEVEL SECURITY;
ALTER TABLE organization.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization.facilities FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.principals ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.principals FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.tenant_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.facility_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.facility_memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.role_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.role_bindings FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.role_permission_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.role_permission_grants FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.revoked_access_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.revoked_access_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.patients FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.patient_access_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.patient_access_scopes FORCE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.encounters ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_administration.encounters FORCE ROW LEVEL SECURITY;
ALTER TABLE identity.command_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.command_idempotency FORCE ROW LEVEL SECURITY;
ALTER TABLE audit.access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit.access_events FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_self_scope ON organization.tenants
  FOR SELECT TO medflow_app
  USING (id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid);

CREATE POLICY facility_context_scope ON organization.facilities
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
  );

CREATE POLICY principal_self_scope ON identity.principals
  FOR SELECT TO medflow_app
  USING (
    issuer = current_setting('medflow.actor_issuer', true)
    AND subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY tenant_membership_self_scope ON identity.tenant_memberships
  FOR SELECT TO medflow_app
  USING (
    issuer = current_setting('medflow.actor_issuer', true)
    AND subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY facility_membership_self_scope ON identity.facility_memberships
  FOR SELECT TO medflow_app
  USING (
    issuer = current_setting('medflow.actor_issuer', true)
    AND subject = current_setting('medflow.actor_subject', true)
    AND tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
  );

CREATE POLICY role_binding_self_scope ON identity.role_bindings
  FOR SELECT TO medflow_app
  USING (
    issuer = current_setting('medflow.actor_issuer', true)
    AND subject = current_setting('medflow.actor_subject', true)
    AND tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
  );

CREATE POLICY role_permission_tenant_scope ON identity.role_permission_grants
  FOR SELECT TO medflow_app
  USING (tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid);

CREATE POLICY revoked_token_self_scope ON identity.revoked_access_tokens
  FOR SELECT TO medflow_app
  USING (
    issuer = current_setting('medflow.actor_issuer', true)
    AND subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY patient_scope_select ON patient_administration.patient_access_scopes
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND (expires_at IS NULL OR expires_at > now())
  );

CREATE POLICY patient_scope_insert ON patient_administration.patient_access_scopes
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND granted_by_issuer = current_setting('medflow.actor_issuer', true)
    AND granted_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'patient.create'
  );

CREATE POLICY patient_select_via_active_scope ON patient_administration.patients
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = patients.tenant_id
         AND pas.patient_id = patients.id
    )
  );

CREATE POLICY patient_insert_by_authorized_actor ON patient_administration.patients
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'patient.create'
    AND identity_state = 'unresolved'
    AND status = 'active'
    AND record_version = 1
  );

CREATE POLICY encounter_select_in_context ON patient_administration.encounters
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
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

CREATE POLICY encounter_insert_in_context ON patient_administration.encounters
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'encounter.create'
    AND status = 'registered'
    AND record_version = 1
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

CREATE POLICY idempotency_actor_scope ON identity.command_idempotency
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND command_type = current_setting('medflow.permission_code', true)
  );

CREATE POLICY idempotency_actor_insert ON identity.command_idempotency
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND command_type = current_setting('medflow.permission_code', true)
  );

CREATE POLICY idempotency_actor_update ON identity.command_idempotency
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND command_type = current_setting('medflow.permission_code', true)
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND command_type = current_setting('medflow.permission_code', true)
  );

CREATE POLICY audit_insert_context ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND permission_code = current_setting('medflow.permission_code', true)
  );

GRANT USAGE ON SCHEMA organization, identity, patient_administration, audit TO medflow_app;
GRANT SELECT ON organization.tenants, organization.facilities TO medflow_app;
GRANT SELECT ON identity.principals, identity.tenant_memberships,
  identity.facility_memberships, identity.role_bindings,
  identity.role_permission_grants, identity.revoked_access_tokens TO medflow_app;
GRANT SELECT, INSERT ON patient_administration.patients,
  patient_administration.patient_access_scopes,
  patient_administration.encounters TO medflow_app;
GRANT SELECT, INSERT ON identity.command_idempotency TO medflow_app;
GRANT UPDATE (response_payload) ON identity.command_idempotency TO medflow_app;
GRANT INSERT ON audit.access_events TO medflow_app;
