-- MEDFLOW Capture operational reconciliation, retention and legal-hold controls.
-- No provider is silently selected; the scanner and key-management adapters are configured by the institution.

-- MEDFLOW Capture media manifest, quarantine lifecycle and authorization boundary.
-- This migration adds metadata only; it does not enable HTTP media ingestion or PHI.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code IN (
    'patient.read', 'patient.create', 'encounter.read', 'encounter.create',
    'encounter.update', 'bed.read', 'bed.assign',
    'capture.import.create', 'capture.import.read', 'capture.import.review',
    'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
    'capture.media.reconcile', 'capture.media.retention'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN (
    'patient.create', 'encounter.create', 'encounter.update', 'bed.assign',
    'capture.import.create', 'capture.import.review',
    'capture.media.create', 'capture.media.review', 'capture.media.delete', 'capture.media.retention'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object'
  ));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN ('patient', 'encounter', 'capture_import', 'capture_media_object'));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type IN ('patient', 'encounter', 'capture_import', 'capture_media_object'));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type IN ('patient', 'encounter', 'capture_import', 'capture_media_object'));

-- Media permissions may inspect the linked intake scope, but do not grant access to candidate values.
DROP POLICY intake_import_select_context ON capture.intake_imports;
CREATE POLICY intake_import_select_context ON capture.intake_imports
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review',
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id
        AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id
        AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE TABLE capture.media_objects (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL,
  import_id uuid NOT NULL,
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only = true),
  purpose_code text NOT NULL CHECK (purpose_code IN (
    'treatment', 'payment', 'operations', 'quality', 'research'
  )),
  storage_provider text NOT NULL CHECK (storage_provider ~ '^[a-z][a-z0-9._-]{1,63}$'),
  storage_version integer NOT NULL CHECK (storage_version >= 1),
  sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  byte_size bigint NOT NULL CHECK (byte_size BETWEEN 1 AND 52428800),
  media_type text NOT NULL CHECK (media_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  encryption_key_id text CHECK (encryption_key_id IS NULL OR encryption_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
  storage_state text NOT NULL DEFAULT 'upload_pending'
    CHECK (storage_state IN ('upload_pending', 'quarantined', 'available', 'rejected', 'delete_pending', 'deleted')),
  scan_status text NOT NULL DEFAULT 'not_scanned'
    CHECK (scan_status IN ('not_scanned', 'clean', 'infected', 'error')),
  scan_engine text,
  scan_engine_version text,
  scan_sha256 text CHECK (scan_sha256 IS NULL OR scan_sha256 ~ '^[a-f0-9]{64}$'),
  scanned_at timestamptz,
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending', 'approved', 'rejected', 'not_required')),
  reviewed_by_issuer text,
  reviewed_by_subject text,
  reviewed_at timestamptz,
  deleted_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, import_id)
    REFERENCES capture.intake_imports(tenant_id, facility_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (reviewed_by_issuer, reviewed_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (storage_state = 'upload_pending' AND encryption_key_id IS NULL)
    OR (storage_state <> 'upload_pending' AND encryption_key_id IS NOT NULL)
  ),
  CHECK (
    (storage_state = 'upload_pending' AND scan_status = 'not_scanned'
      AND review_status = 'pending' AND scan_engine IS NULL
      AND scan_engine_version IS NULL AND scan_sha256 IS NULL AND scanned_at IS NULL)
    OR storage_state <> 'upload_pending'
  ),
  CHECK (
    (storage_state = 'upload_pending' AND scan_status = 'not_scanned')
    OR (storage_state <> 'upload_pending' AND scan_status <> 'not_scanned')
  ),
  CHECK (
    (scan_status = 'not_scanned' AND scan_engine IS NULL
      AND scan_engine_version IS NULL AND scan_sha256 IS NULL AND scanned_at IS NULL)
    OR
    (scan_status IN ('clean', 'infected') AND scan_engine IS NOT NULL
      AND scan_engine_version IS NOT NULL AND scan_sha256 IS NOT NULL AND scan_sha256 = sha256 AND scanned_at IS NOT NULL)
    OR
    (scan_status = 'error' AND scanned_at IS NOT NULL)
  ),
  CHECK (
    (review_status IN ('pending', 'not_required') AND reviewed_by_issuer IS NULL
      AND reviewed_by_subject IS NULL AND reviewed_at IS NULL)
    OR
    (review_status IN ('approved', 'rejected') AND reviewed_by_issuer IS NOT NULL
      AND reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL)
  ),
  CHECK (
    (storage_state = 'available' AND scan_status = 'clean'
      AND review_status = 'approved' AND scan_sha256 IS NOT NULL AND scan_sha256 = sha256)
    OR storage_state <> 'available'
  ),
  CHECK (
    (scan_status = 'infected' AND storage_state IN ('rejected', 'delete_pending', 'deleted') AND review_status = 'not_required')
    OR scan_status <> 'infected'
  ),
  CHECK (
    (storage_state = 'deleted' AND deleted_at IS NOT NULL)
    OR (storage_state <> 'deleted' AND deleted_at IS NULL)
  )
);

ALTER TABLE capture.media_objects
  ADD COLUMN retention_policy_code text
    CHECK (retention_policy_code IS NULL OR retention_policy_code ~ '^[a-z][a-z0-9._-]{1,63}
  ON capture.media_objects(tenant_id, facility_id, import_id, created_at DESC);
CREATE INDEX media_objects_quarantine_idx
  ON capture.media_objects(tenant_id, facility_id, created_at)
  WHERE storage_state = 'quarantined';
CREATE INDEX media_objects_delete_reconciliation_idx
  ON capture.media_objects(updated_at)
  WHERE storage_state = 'delete_pending';

ALTER TABLE capture.media_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.media_objects FORCE ROW LEVEL SECURITY;

CREATE POLICY media_objects_select_context ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

CREATE POLICY media_objects_insert_context ON capture.media_objects
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'capture.media.create'
    AND synthetic_only = true
    AND storage_state = 'upload_pending'
    AND scan_status = 'not_scanned'
    AND review_status = 'pending'
    AND record_version = 1
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

CREATE POLICY media_objects_update_context ON capture.media_objects
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

GRANT USAGE ON SCHEMA capture TO medflow_app;
GRANT SELECT, INSERT ON capture.media_objects TO medflow_app;
GRANT UPDATE (
  encryption_key_id, storage_state, scan_status, scan_engine, scan_engine_version, scan_sha256, scanned_at,
  review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at, deleted_at,
  record_version, updated_at,
  retention_policy_code, retain_until, legal_hold, legal_hold_reason,
  legal_hold_by_issuer, legal_hold_by_subject, legal_hold_at
) ON capture.media_objects TO medflow_app;

CREATE OR REPLACE FUNCTION capture.guard_media_object_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF permission <> 'capture.media.retention' AND (
       NEW.retention_policy_code IS DISTINCT FROM OLD.retention_policy_code
       OR NEW.retain_until IS DISTINCT FROM OLD.retain_until
       OR NEW.legal_hold IS DISTINCT FROM OLD.legal_hold
       OR NEW.legal_hold_reason IS DISTINCT FROM OLD.legal_hold_reason
       OR NEW.legal_hold_by_issuer IS DISTINCT FROM OLD.legal_hold_by_issuer
       OR NEW.legal_hold_by_subject IS DISTINCT FROM OLD.legal_hold_by_subject
       OR NEW.legal_hold_at IS DISTINCT FROM OLD.legal_hold_at
     ) THEN
    RAISE EXCEPTION 'retention policy and legal hold require capture.media.retention'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.import_id IS DISTINCT FROM OLD.import_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.storage_provider IS DISTINCT FROM OLD.storage_provider
     OR NEW.storage_version IS DISTINCT FROM OLD.storage_version
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
     OR NEW.media_type IS DISTINCT FROM OLD.media_type
     OR (OLD.encryption_key_id IS NOT NULL AND NEW.encryption_key_id IS DISTINCT FROM OLD.encryption_key_id)
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'media object identity and custody metadata are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission = 'capture.media.retention' THEN
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
       OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
       OR NEW.id IS DISTINCT FROM OLD.id
       OR NEW.import_id IS DISTINCT FROM OLD.import_id
       OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
       OR NEW.storage_provider IS DISTINCT FROM OLD.storage_provider
       OR NEW.storage_version IS DISTINCT FROM OLD.storage_version
       OR NEW.sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
       OR NEW.media_type IS DISTINCT FROM OLD.media_type
       OR NEW.encryption_key_id IS DISTINCT FROM OLD.encryption_key_id
       OR NEW.storage_state IS DISTINCT FROM OLD.storage_state
       OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
       OR NEW.scan_engine IS DISTINCT FROM OLD.scan_engine
       OR NEW.scan_engine_version IS DISTINCT FROM OLD.scan_engine_version
       OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256
       OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
       OR NEW.review_status IS DISTINCT FROM OLD.review_status
       OR NEW.reviewed_by_issuer IS DISTINCT FROM OLD.reviewed_by_issuer
       OR NEW.reviewed_by_subject IS DISTINCT FROM OLD.reviewed_by_subject
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at
       OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
       OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.record_version <> OLD.record_version + 1
       OR NEW.updated_at < OLD.updated_at
       OR (NEW.legal_hold AND (
         NEW.legal_hold_by_issuer IS DISTINCT FROM actor_issuer
         OR NEW.legal_hold_by_subject IS DISTINCT FROM actor_subject
         OR NEW.legal_hold_at IS NULL
       ))
       OR (NOT NEW.legal_hold AND (
         NEW.legal_hold_reason IS NOT NULL
         OR NEW.legal_hold_by_issuer IS NOT NULL
         OR NEW.legal_hold_by_subject IS NOT NULL
         OR NEW.legal_hold_at IS NOT NULL
       )) THEN
      RAISE EXCEPTION 'retention update must be limited to policy and actor-bound legal hold metadata'
        USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSIF permission = 'capture.media.reconcile' THEN
    IF OLD.storage_state = 'upload_pending'
       OR (OLD.storage_state = 'quarantined' AND OLD.scan_status = 'error') THEN
      IF NEW.storage_state NOT IN ('quarantined', 'rejected')
         OR NEW.scan_status NOT IN ('clean', 'infected', 'error')
         OR (NEW.scan_status = 'infected' AND NEW.review_status <> 'not_required')
         OR (NEW.scan_status <> 'infected' AND NEW.review_status <> 'pending')
         OR NEW.reviewed_by_issuer IS NOT NULL OR NEW.reviewed_by_subject IS NOT NULL
         OR NEW.reviewed_at IS NOT NULL OR NEW.deleted_at IS NOT NULL
         OR (NEW.scan_status IN ('clean', 'infected') AND NEW.scan_sha256 IS DISTINCT FROM OLD.sha256) THEN
        RAISE EXCEPTION 'reconciliation scan transition is invalid'
          USING ERRCODE = '42501';
      END IF;
    ELSIF OLD.storage_state IN ('quarantined', 'available', 'rejected')
       AND NEW.storage_state = 'delete_pending' THEN
      IF OLD.legal_hold OR OLD.retain_until IS NULL OR OLD.retain_until > now()
         OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
         OR NEW.scan_engine IS DISTINCT FROM OLD.scan_engine
         OR NEW.scan_engine_version IS DISTINCT FROM OLD.scan_engine_version
         OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256
         OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
         OR NEW.review_status IS DISTINCT FROM OLD.review_status
         OR NEW.reviewed_by_issuer IS DISTINCT FROM OLD.reviewed_by_issuer
         OR NEW.reviewed_by_subject IS DISTINCT FROM OLD.reviewed_by_subject
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
         OR NEW.deleted_at IS NOT NULL THEN
        RAISE EXCEPTION 'retention disposition requires an elapsed retention date and no legal hold'
          USING ERRCODE = '42501';
      END IF;
    ELSIF OLD.storage_state = 'delete_pending' AND NEW.storage_state = 'deleted' THEN
      IF NEW.deleted_at IS NULL
         OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
         OR NEW.scan_engine IS DISTINCT FROM OLD.scan_engine
         OR NEW.scan_engine_version IS DISTINCT FROM OLD.scan_engine_version
         OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256
         OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
         OR NEW.review_status IS DISTINCT FROM OLD.review_status
         OR NEW.reviewed_by_issuer IS DISTINCT FROM OLD.reviewed_by_issuer
         OR NEW.reviewed_by_subject IS DISTINCT FROM OLD.reviewed_by_subject
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
        RAISE EXCEPTION 'reconciliation deletion finalization is invalid'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      RAISE EXCEPTION 'media object is not in a reconcilable state'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'capture.media.create' THEN
    IF OLD.storage_state <> 'upload_pending' THEN
      RAISE EXCEPTION 'media scan requires upload_pending; current state=%', OLD.storage_state
        USING ERRCODE = '42501';
    END IF;
    IF NEW.storage_state NOT IN ('quarantined', 'rejected') THEN
      RAISE EXCEPTION 'media scan target state is invalid: %', NEW.storage_state
        USING ERRCODE = '42501';
    END IF;
    IF NEW.scan_status NOT IN ('clean', 'infected', 'error') THEN
      RAISE EXCEPTION 'media scan verdict is invalid: %', NEW.scan_status
        USING ERRCODE = '42501';
    END IF;
    IF (NEW.scan_status = 'infected' AND NEW.review_status <> 'not_required')
       OR (NEW.scan_status <> 'infected' AND NEW.review_status <> 'pending') THEN
      RAISE EXCEPTION 'media review state does not match scan verdict: scan=%, review=%',
        NEW.scan_status, NEW.review_status USING ERRCODE = '42501';
    END IF;
    IF NEW.reviewed_by_issuer IS NOT NULL OR NEW.reviewed_by_subject IS NOT NULL
       OR NEW.reviewed_at IS NOT NULL OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'media scan cannot set reviewer or deletion metadata'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.scan_status IN ('clean', 'infected') AND NEW.scan_sha256 IS DISTINCT FROM OLD.sha256 THEN
      RAISE EXCEPTION 'media scan digest does not match immutable object digest'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'capture.media.review' THEN
    IF OLD.storage_state <> 'quarantined'
       OR OLD.scan_status <> 'clean'
       OR OLD.scan_sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.storage_state NOT IN ('available', 'rejected')
       OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
       OR NEW.scan_engine IS DISTINCT FROM OLD.scan_engine
       OR NEW.scan_engine_version IS DISTINCT FROM OLD.scan_engine_version
       OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256
       OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
       OR NEW.review_status NOT IN ('approved', 'rejected')
       OR NEW.reviewed_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.reviewed_by_subject IS DISTINCT FROM actor_subject
       OR NEW.reviewed_at IS NULL
       OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'human media review requires a clean scan and scoped reviewer'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'capture.media.delete' THEN
    IF NOT (
      (OLD.storage_state IN ('quarantined', 'available', 'rejected')
        AND NEW.storage_state = 'delete_pending' AND NEW.deleted_at IS NULL)
      OR
      (OLD.storage_state = 'delete_pending'
        AND NEW.storage_state = 'deleted' AND NEW.deleted_at IS NOT NULL)
    )
       OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
       OR NEW.scan_engine IS DISTINCT FROM OLD.scan_engine
       OR NEW.scan_engine_version IS DISTINCT FROM OLD.scan_engine_version
       OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256
       OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
       OR NEW.review_status IS DISTINCT FROM OLD.review_status
       OR NEW.reviewed_by_issuer IS DISTINCT FROM OLD.reviewed_by_issuer
       OR NEW.reviewed_by_subject IS DISTINCT FROM OLD.reviewed_by_subject
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
      RAISE EXCEPTION 'media deletion must follow the delete_pending tombstone lifecycle'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'media object update requires a specific capture media permission'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER guard_media_object_update
  BEFORE UPDATE ON capture.media_objects
  FOR EACH ROW EXECUTE FUNCTION capture.guard_media_object_update();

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
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN ('capture.import.create', 'capture.import.review'))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN ('capture.media.create', 'capture.media.review', 'capture.media.delete'))
    )
  );
),
  ADD COLUMN retain_until timestamptz,
  ADD COLUMN legal_hold boolean NOT NULL DEFAULT false,
  ADD COLUMN legal_hold_reason text,
  ADD COLUMN legal_hold_by_issuer text,
  ADD COLUMN legal_hold_by_subject text,
  ADD COLUMN legal_hold_at timestamptz,
  ADD CONSTRAINT media_objects_legal_hold_state_check CHECK (
    (legal_hold = false AND legal_hold_reason IS NULL
      AND legal_hold_by_issuer IS NULL AND legal_hold_by_subject IS NULL AND legal_hold_at IS NULL)
    OR
    (legal_hold = true AND length(btrim(legal_hold_reason)) BETWEEN 10 AND 500
      AND legal_hold_by_issuer IS NOT NULL AND legal_hold_by_subject IS NOT NULL
      AND legal_hold_at IS NOT NULL)
  ),
  ADD CONSTRAINT media_objects_legal_hold_actor_fk
    FOREIGN KEY (legal_hold_by_issuer, legal_hold_by_subject)
    REFERENCES identity.principals(issuer, subject);

CREATE INDEX media_objects_retention_due_idx
  ON capture.media_objects(tenant_id, facility_id, retain_until)
  WHERE legal_hold = false AND retain_until IS NOT NULL
    AND storage_state IN ('quarantined', 'available', 'rejected');

CREATE INDEX media_objects_import_idx
  ON capture.media_objects(tenant_id, facility_id, import_id, created_at DESC);
CREATE INDEX media_objects_quarantine_idx
  ON capture.media_objects(tenant_id, facility_id, created_at)
  WHERE storage_state = 'quarantined';
CREATE INDEX media_objects_delete_reconciliation_idx
  ON capture.media_objects(updated_at)
  WHERE storage_state = 'delete_pending';

ALTER TABLE capture.media_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE capture.media_objects FORCE ROW LEVEL SECURITY;

CREATE POLICY media_objects_select_context ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

CREATE POLICY media_objects_insert_context ON capture.media_objects
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'capture.media.create'
    AND synthetic_only = true
    AND storage_state = 'upload_pending'
    AND scan_status = 'not_scanned'
    AND review_status = 'pending'
    AND record_version = 1
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

CREATE POLICY media_objects_update_context ON capture.media_objects
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

GRANT USAGE ON SCHEMA capture TO medflow_app;
GRANT SELECT, INSERT ON capture.media_objects TO medflow_app;
GRANT UPDATE (
  encryption_key_id, storage_state, scan_status, scan_engine, scan_engine_version, scan_sha256, scanned_at,
  review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at, deleted_at,
  record_version, updated_at
) ON capture.media_objects TO medflow_app;

CREATE OR REPLACE FUNCTION capture.guard_media_object_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.import_id IS DISTINCT FROM OLD.import_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.storage_provider IS DISTINCT FROM OLD.storage_provider
     OR NEW.storage_version IS DISTINCT FROM OLD.storage_version
     OR NEW.sha256 IS DISTINCT FROM OLD.sha256
     OR NEW.byte_size IS DISTINCT FROM OLD.byte_size
     OR NEW.media_type IS DISTINCT FROM OLD.media_type
     OR (OLD.encryption_key_id IS NOT NULL AND NEW.encryption_key_id IS DISTINCT FROM OLD.encryption_key_id)
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'media object identity and custody metadata are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission = 'capture.media.create' THEN
    IF OLD.storage_state <> 'upload_pending' THEN
      RAISE EXCEPTION 'media scan requires upload_pending; current state=%', OLD.storage_state
        USING ERRCODE = '42501';
    END IF;
    IF NEW.storage_state NOT IN ('quarantined', 'rejected') THEN
      RAISE EXCEPTION 'media scan target state is invalid: %', NEW.storage_state
        USING ERRCODE = '42501';
    END IF;
    IF NEW.scan_status NOT IN ('clean', 'infected', 'error') THEN
      RAISE EXCEPTION 'media scan verdict is invalid: %', NEW.scan_status
        USING ERRCODE = '42501';
    END IF;
    IF (NEW.scan_status = 'infected' AND NEW.review_status <> 'not_required')
       OR (NEW.scan_status <> 'infected' AND NEW.review_status <> 'pending') THEN
      RAISE EXCEPTION 'media review state does not match scan verdict: scan=%, review=%',
        NEW.scan_status, NEW.review_status USING ERRCODE = '42501';
    END IF;
    IF NEW.reviewed_by_issuer IS NOT NULL OR NEW.reviewed_by_subject IS NOT NULL
       OR NEW.reviewed_at IS NOT NULL OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'media scan cannot set reviewer or deletion metadata'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.scan_status IN ('clean', 'infected') AND NEW.scan_sha256 IS DISTINCT FROM OLD.sha256 THEN
      RAISE EXCEPTION 'media scan digest does not match immutable object digest'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'capture.media.review' THEN
    IF OLD.storage_state <> 'quarantined'
       OR OLD.scan_status <> 'clean'
       OR OLD.scan_sha256 IS DISTINCT FROM OLD.sha256
       OR NEW.storage_state NOT IN ('available', 'rejected')
       OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
       OR NEW.scan_engine IS DISTINCT FROM OLD.scan_engine
       OR NEW.scan_engine_version IS DISTINCT FROM OLD.scan_engine_version
       OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256
       OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
       OR NEW.review_status NOT IN ('approved', 'rejected')
       OR NEW.reviewed_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.reviewed_by_subject IS DISTINCT FROM actor_subject
       OR NEW.reviewed_at IS NULL
       OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'human media review requires a clean scan and scoped reviewer'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'capture.media.delete' THEN
    IF NOT (
      (OLD.storage_state IN ('quarantined', 'available', 'rejected')
        AND NEW.storage_state = 'delete_pending' AND NEW.deleted_at IS NULL)
      OR
      (OLD.storage_state = 'delete_pending'
        AND NEW.storage_state = 'deleted' AND NEW.deleted_at IS NOT NULL)
    )
       OR NEW.scan_status IS DISTINCT FROM OLD.scan_status
       OR NEW.scan_engine IS DISTINCT FROM OLD.scan_engine
       OR NEW.scan_engine_version IS DISTINCT FROM OLD.scan_engine_version
       OR NEW.scan_sha256 IS DISTINCT FROM OLD.scan_sha256
       OR NEW.scanned_at IS DISTINCT FROM OLD.scanned_at
       OR NEW.review_status IS DISTINCT FROM OLD.review_status
       OR NEW.reviewed_by_issuer IS DISTINCT FROM OLD.reviewed_by_issuer
       OR NEW.reviewed_by_subject IS DISTINCT FROM OLD.reviewed_by_subject
       OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
      RAISE EXCEPTION 'media deletion must follow the delete_pending tombstone lifecycle'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'media object update requires a specific capture media permission'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER guard_media_object_update
  BEFORE UPDATE ON capture.media_objects
  FOR EACH ROW EXECUTE FUNCTION capture.guard_media_object_update();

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
      OR
      (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN ('capture.import.create', 'capture.import.review'))
      OR
      (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN ('capture.media.create', 'capture.media.review', 'capture.media.delete'))
    )
  );

