CREATE SCHEMA IF NOT EXISTS integration;

CREATE TABLE integration.outbox_events (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  facility_id uuid NOT NULL,
  aggregate_type text NOT NULL CHECK (aggregate_type IN ('patient', 'encounter')),
  aggregate_id uuid NOT NULL,
  aggregate_version integer NOT NULL CHECK (aggregate_version >= 1),
  event_type text NOT NULL CHECK (event_type ~ '^com\.medflow(?:\.[a-z0-9-]+)+\.v[1-9][0-9]*$'),
  envelope jsonb NOT NULL CHECK (jsonb_typeof(envelope) = 'object'),
  envelope_sha256 text NOT NULL CHECK (envelope_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'dead_lettered')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_owner text,
  lease_token uuid,
  lease_expires_at timestamptz,
  published_at timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code ~ '^[A-Z0-9_]{1,64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, aggregate_type, aggregate_id, aggregate_version, event_type),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id),
  CHECK (envelope->>'id' = id::text),
  CHECK (envelope->>'tenantid' = tenant_id::text),
  CHECK (envelope->>'facilityid' = facility_id::text),
  CHECK (envelope->>'type' = event_type),
  CHECK (
    (lease_owner IS NULL AND lease_token IS NULL AND lease_expires_at IS NULL)
    OR
    (lease_owner IS NOT NULL AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL)
  ),
  CHECK ((status = 'published' AND published_at IS NOT NULL) OR status <> 'published')
);

CREATE INDEX outbox_pending_dispatch_idx
  ON integration.outbox_events (next_attempt_at, created_at, id)
  WHERE status = 'pending';

CREATE INDEX outbox_aggregate_order_idx
  ON integration.outbox_events (tenant_id, aggregate_type, aggregate_id, aggregate_version);

CREATE TABLE integration.inbox_messages (
  consumer_id text NOT NULL CHECK (consumer_id ~ '^[a-z][a-z0-9._-]{1,63}$'),
  source text NOT NULL CHECK (length(source) BETWEEN 1 AND 512),
  event_id text NOT NULL CHECK (length(event_id) BETWEEN 1 AND 256),
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  facility_id uuid,
  aggregate_type text NOT NULL CHECK (aggregate_type IN ('patient', 'encounter')),
  aggregate_id uuid NOT NULL,
  aggregate_version integer NOT NULL CHECK (aggregate_version >= 1),
  event_sha256 text NOT NULL CHECK (event_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK (status IN ('processed', 'stale_rejected')),
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer_id, source, event_id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES organization.facilities(tenant_id, id)
);

CREATE INDEX inbox_tenant_processed_idx
  ON integration.inbox_messages (tenant_id, consumer_id, processed_at);

CREATE TABLE integration.consumer_aggregate_positions (
  consumer_id text NOT NULL CHECK (consumer_id ~ '^[a-z][a-z0-9._-]{1,63}$'),
  tenant_id uuid NOT NULL REFERENCES organization.tenants(id),
  aggregate_type text NOT NULL CHECK (aggregate_type IN ('patient', 'encounter')),
  aggregate_id uuid NOT NULL,
  aggregate_version integer NOT NULL CHECK (aggregate_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (consumer_id, tenant_id, aggregate_type, aggregate_id)
);

ALTER TABLE integration.outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.outbox_events FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.inbox_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.inbox_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE integration.consumer_aggregate_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE integration.consumer_aggregate_positions FORCE ROW LEVEL SECURITY;

CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) = 'patient.create')
      OR
      (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) = 'encounter.create')
    )
  );

CREATE POLICY outbox_relay_select ON integration.outbox_events
  FOR SELECT TO medflow_relay USING (true);

CREATE POLICY outbox_relay_update ON integration.outbox_events
  FOR UPDATE TO medflow_relay USING (true) WITH CHECK (true);

CREATE POLICY inbox_consumer_scope ON integration.inbox_messages
  FOR ALL TO medflow_consumer
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
  );

CREATE POLICY consumer_position_scope ON integration.consumer_aggregate_positions
  FOR ALL TO medflow_consumer
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND consumer_id = current_setting('medflow.consumer_id', true)
  );

GRANT USAGE ON SCHEMA integration TO medflow_app, medflow_relay, medflow_consumer;
GRANT INSERT ON integration.outbox_events TO medflow_app;
GRANT SELECT ON integration.outbox_events TO medflow_relay;
GRANT UPDATE (
  status, attempt_count, next_attempt_at, lease_owner,
  lease_token, lease_expires_at, published_at, last_error_code
) ON integration.outbox_events TO medflow_relay;
GRANT SELECT, INSERT ON integration.inbox_messages TO medflow_consumer;
GRANT SELECT, INSERT, UPDATE ON integration.consumer_aggregate_positions TO medflow_consumer;
