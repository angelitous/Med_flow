CREATE TABLE patient_administration.patients (
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  display_reference text NOT NULL CHECK (display_reference ~ '^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$'),
  identity_state text NOT NULL DEFAULT 'unresolved'
    CHECK (identity_state IN ('unresolved', 'needs_human_review', 'verified', 'entered_in_error')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'entered_in_error')),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, display_reference),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE patient_administration.patient_access_scopes (
  tenant_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN (
    'treatment', 'payment', 'operations', 'quality', 'research'
  )),
  granted_by_issuer text NOT NULL,
  granted_by_subject text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  PRIMARY KEY (tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patient_administration.patients(tenant_id, id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (granted_by_issuer, granted_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (expires_at IS NULL OR expires_at > granted_at)
);

CREATE TABLE patient_administration.encounters (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  facility_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'in_progress', 'on_hold', 'completed', 'cancelled')),
  purpose_code text NOT NULL CHECK (purpose_code IN (
    'treatment', 'payment', 'operations', 'quality', 'research'
  )),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patient_administration.patients(tenant_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE TABLE identity.command_idempotency (
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  command_type text NOT NULL CHECK (command_type IN ('patient.create', 'encounter.create')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  response_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, actor_issuer, actor_subject, command_type, idempotency_key),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE audit.access_events (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  facility_id uuid NOT NULL,
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN (
    'treatment', 'payment', 'operations', 'quality', 'research'
  )),
  permission_code text NOT NULL,
  action text NOT NULL CHECK (action IN ('read', 'create', 'update', 'deny')),
  resource_type text NOT NULL CHECK (resource_type IN ('patient', 'encounter', 'authorization')),
  resource_id uuid,
  outcome text NOT NULL CHECK (outcome IN ('allowed', 'denied')),
  policy_version text,
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject)
);
