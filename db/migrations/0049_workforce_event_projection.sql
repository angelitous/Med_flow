-- Durable institutional Workforce event projection; no names, OIDC subjects or credential data.
CREATE SCHEMA IF NOT EXISTS workforce;
CREATE TABLE workforce.assignment_event_projection (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'operations' CHECK (purpose_code='operations'),
  consumer_id text NOT NULL CHECK (consumer_id='workforce-operations-projection-v1'),
  assignment_id uuid NOT NULL,
  aggregate_version integer NOT NULL CHECK (aggregate_version>=1),
  event_id uuid NOT NULL,
  service_id uuid NOT NULL,
  workforce_role_code text NOT NULL CHECK (workforce_role_code IN (
    'medical_intern','resident','attending_physician','nurse','nursing_supervisor',
    'porter','laboratory_professional','imaging_professional','pharmacist',
    'patient_access','social_worker','operations_coordinator'
  )),
  assignment_status text NOT NULL CHECK (assignment_status IN ('pending_approval','active','suspended')),
  valid_from timestamptz NOT NULL,
  valid_until timestamptz,
  projected_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,facility_id,purpose_code,consumer_id,assignment_id),
  UNIQUE (tenant_id,facility_id,consumer_id,event_id),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (tenant_id,facility_id,service_id) REFERENCES organization.hospital_services(tenant_id,facility_id,id),
  CHECK (valid_until IS NULL OR valid_until>valid_from)
);
CREATE INDEX workforce_assignment_projection_service_idx
  ON workforce.assignment_event_projection(tenant_id,facility_id,purpose_code,service_id,assignment_status);
ALTER TABLE workforce.assignment_event_projection ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce.assignment_event_projection FORCE ROW LEVEL SECURITY;
CREATE POLICY workforce_projection_consumer_scope
  ON workforce.assignment_event_projection FOR ALL TO medflow_consumer
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND consumer_id=current_setting('medflow.consumer_id',true)
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND consumer_id=current_setting('medflow.consumer_id',true)
  );
CREATE POLICY workforce_projection_app_read
  ON workforce.assignment_event_projection FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='workforce.assignment.read'
    AND (NULLIF(current_setting('medflow.service_id',true),'') IS NULL
         OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid)
  );
GRANT USAGE ON SCHEMA workforce TO medflow_app,medflow_consumer;
GRANT SELECT ON workforce.assignment_event_projection TO medflow_app;
GRANT SELECT,INSERT,UPDATE ON workforce.assignment_event_projection TO medflow_consumer;
COMMENT ON TABLE workforce.assignment_event_projection IS
  'Tenant/facility/purpose-scoped minimized read model maintained through the durable Workforce inbox consumer.';
