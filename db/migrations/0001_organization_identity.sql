-- MEDFLOW identity, tenant boundary and patient/encounter foundation.
-- Applied by the migration owner, never by the runtime application role.

CREATE SCHEMA IF NOT EXISTS organization;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS patient_administration;
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE organization.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organization.facilities (
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,62}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE identity.principals (
  issuer text NOT NULL CHECK (issuer ~ '^https://'),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 512),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  display_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (issuer, subject)
);

CREATE TABLE identity.tenant_memberships (
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  issuer text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, issuer, subject),
  FOREIGN KEY (issuer, subject) REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE identity.facility_memberships (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  issuer text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, issuer, subject),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES organization.facilities(tenant_id, id),
  FOREIGN KEY (tenant_id, issuer, subject) REFERENCES identity.tenant_memberships(tenant_id, issuer, subject)
);

CREATE TABLE identity.role_bindings (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  issuer text NOT NULL,
  subject text NOT NULL,
  role_code text NOT NULL CHECK (role_code ~ '^[a-z][a-z0-9_]{1,63}$'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, issuer, subject, role_code),
  FOREIGN KEY (tenant_id, facility_id, issuer, subject)
    REFERENCES identity.facility_memberships(tenant_id, facility_id, issuer, subject),
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);

CREATE TABLE identity.role_permission_grants (
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  role_code text NOT NULL,
  permission_code text NOT NULL CHECK (permission_code IN (
    'patient.read', 'patient.create', 'encounter.read', 'encounter.create'
  )),
  purpose_code text NOT NULL CHECK (purpose_code IN (
    'treatment', 'payment', 'operations', 'quality', 'research'
  )),
  policy_version text NOT NULL CHECK (length(policy_version) BETWEEN 1 AND 128),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'revoked')),
  approved_by_issuer text NOT NULL,
  approved_by_subject text NOT NULL,
  approved_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, role_code, permission_code, purpose_code),
  FOREIGN KEY (approved_by_issuer, approved_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE identity.revoked_access_tokens (
  issuer text NOT NULL,
  token_jti text NOT NULL CHECK (length(token_jti) BETWEEN 1 AND 256),
  subject text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz NOT NULL DEFAULT now(),
  reason_code text NOT NULL CHECK (reason_code IN (
    'user_logout', 'credential_compromise', 'account_suspension', 'administrative_revocation'
  )),
  revoked_by_issuer text NOT NULL,
  revoked_by_subject text NOT NULL,
  PRIMARY KEY (issuer, token_jti),
  FOREIGN KEY (issuer, subject) REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (revoked_by_issuer, revoked_by_subject)
    REFERENCES identity.principals(issuer, subject) DEFERRABLE INITIALLY DEFERRED
);
