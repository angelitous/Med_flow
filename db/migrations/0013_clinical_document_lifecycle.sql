-- Clinical document lifecycle: immutable revisions, governed review and external attestation.
-- Payload bytes are stored only through an injected encrypted payload-store port; PostgreSQL stores metadata and opaque receipts.
-- Synthetic-only remains enforced until an institution-approved payload/KMS/attestation adapter and PHI governance exist.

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
    'workflow.task.read', 'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate',
    'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
    'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend',
    'clinical.document.void'
  ));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type IN (
    'patient.create', 'encounter.create', 'encounter.update', 'bed.assign',
    'patient.identity.match', 'patient.identity.adjudicate',
    'capture.import.create', 'capture.import.review',
    'capture.media.create', 'capture.media.review', 'capture.media.delete',
    'capture.media.retention',
    'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
    'workflow.task.escalate',
    'clinical.document.create', 'clinical.document.submit_review',
    'clinical.document.review', 'clinical.document.sign',
    'clinical.document.amend', 'clinical.document.void'
  ));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task',
    'clinical_document', 'clinical_document_revision', 'clinical_document_attestation'
  ));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'clinical_document'
  ));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'clinical_document'
  ));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type IN (
    'patient', 'encounter', 'capture_import', 'capture_media_object',
    'workflow', 'clinical_document'
  ));

-- A composite encounter key binds the document to the encounter's patient and purpose.
CREATE UNIQUE INDEX encounters_tenant_facility_id_patient_purpose_unique
  ON patient_administration.encounters(tenant_id, facility_id, id, patient_id, purpose_code);

CREATE SCHEMA IF NOT EXISTS clinical_record;

CREATE TABLE clinical_record.documents (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  document_type text NOT NULL CHECK (document_type IN (
    'clinical_note', 'progress_note', 'consultation_note', 'procedure_note',
    'nursing_note', 'discharge_summary', 'consent_record', 'medication_reconciliation',
    'diagnostic_report', 'other'
  )),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'in_review', 'reviewed', 'signed', 'entered_in_error', 'archived')),
  current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision >= 1),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only = true),
  void_reason_code text,
  voided_by_issuer text,
  voided_by_subject text,
  voided_at timestamptz,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (tenant_id, facility_id, encounter_id, patient_id, purpose_code)
    REFERENCES patient_administration.encounters(tenant_id, facility_id, id, patient_id, purpose_code),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (voided_by_issuer, voided_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (status = 'entered_in_error' AND void_reason_code IS NOT NULL
      AND voided_by_issuer IS NOT NULL AND voided_by_subject IS NOT NULL AND voided_at IS NOT NULL)
    OR
    (status <> 'entered_in_error' AND void_reason_code IS NULL
      AND voided_by_issuer IS NULL AND voided_by_subject IS NULL AND voided_at IS NULL)
  )
);

CREATE INDEX clinical_documents_encounter_idx
  ON clinical_record.documents(tenant_id, facility_id, purpose_code, encounter_id, created_at DESC);

CREATE TABLE clinical_record.revisions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  revision_number integer NOT NULL CHECK (revision_number >= 1),
  parent_revision_id uuid,
  payload_object_id uuid NOT NULL,
  payload_storage_provider text NOT NULL CHECK (payload_storage_provider ~ '^[a-z][a-z0-9._-]{1,63}
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(source_refs) = 'array' AND jsonb_array_length(source_refs) <= 20),
  author_issuer text NOT NULL,
  author_subject text NOT NULL,
  payload_state text NOT NULL DEFAULT 'available' CHECK (payload_state IN ('available', 'unavailable')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, document_id, revision_number),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, id),
  UNIQUE (tenant_id, facility_id, purpose_code, payload_object_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id)
    REFERENCES clinical_record.documents(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, parent_revision_id)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, id),
  FOREIGN KEY (author_issuer, author_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (revision_number = 1 AND parent_revision_id IS NULL)
    OR (revision_number > 1 AND parent_revision_id IS NOT NULL)
  )
);

CREATE INDEX clinical_document_revisions_history_idx
  ON clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number DESC);

CREATE TABLE clinical_record.reviews (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  decision text NOT NULL CHECK (decision IN ('approved_for_signature', 'rejected')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  reviewer_issuer text NOT NULL,
  reviewer_subject text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (reviewer_issuer, reviewer_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX clinical_document_reviews_history_idx
  ON clinical_record.reviews(tenant_id, facility_id, purpose_code, document_id, revision_number, reviewed_at DESC);

CREATE TABLE clinical_record.attestations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_code text NOT NULL CHECK (provider_code ~ '^[a-z][a-z0-9._-]{1,63}$'),
  provider_receipt_ref text NOT NULL CHECK (provider_receipt_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  provider_key_id text NOT NULL CHECK (provider_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
  credential_ref text NOT NULL CHECK (credential_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  revision_sha256 text NOT NULL CHECK (revision_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  attested_by_issuer text NOT NULL,
  attested_by_subject text NOT NULL,
  signed_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL,
  verification_status text NOT NULL CHECK (verification_status IN ('verified', 'revoked', 'invalid')),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (attested_by_issuer, attested_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number)
);

ALTER TABLE clinical_record.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.documents FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_documents_select_context ON clinical_record.documents
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_insert_context ON clinical_record.documents
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.create'
    AND status = 'draft' AND current_revision = 1 AND record_version = 1 AND synthetic_only = true
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_update_context ON clinical_record.documents
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.submit_review', 'clinical.document.review',
      'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY clinical_revisions_select_context ON clinical_record.revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  );

CREATE POLICY clinical_revisions_insert_context ON clinical_record.revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND author_issuer = current_setting('medflow.actor_issuer', true)
    AND author_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.create', 'clinical.document.amend')
    AND payload_state = 'available'
  );

CREATE POLICY clinical_reviews_select_context ON clinical_record.reviews
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.review')
  );

CREATE POLICY clinical_reviews_insert_context ON clinical_record.reviews
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND reviewer_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewer_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.review'
  );

CREATE POLICY clinical_attestations_select_context ON clinical_record.attestations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.sign')
  );

CREATE POLICY clinical_attestations_insert_context ON clinical_record.attestations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND attested_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attested_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.sign'
    AND verification_status = 'verified'
  );

-- The Capture review boundary remains in charge of attachment availability/scanner approval.
DROP POLICY media_objects_select_context ON capture.media_objects;
CREATE POLICY media_objects_select_context ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE OR REPLACE FUNCTION clinical_record.guard_document_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.document_type IS DISTINCT FROM OLD.document_type
     OR NEW.synthetic_only IS DISTINCT FROM OLD.synthetic_only
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'clinical document identity and creation fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'in_review' THEN
    IF permission <> 'clinical.document.submit_review'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NOT NULL THEN
      RAISE EXCEPTION 'document submission requires submit-review permission'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'in_review' AND NEW.status IN ('reviewed', 'draft') THEN
    IF permission <> 'clinical.document.review'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.reviews r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = OLD.current_revision
           AND r.reviewer_issuer = actor_issuer AND r.reviewer_subject = actor_subject
           AND ((NEW.status = 'reviewed' AND r.decision = 'approved_for_signature')
             OR (NEW.status = 'draft' AND r.decision = 'rejected'))
       ) THEN
      RAISE EXCEPTION 'reviewed document state requires a matching reviewer decision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'reviewed' AND NEW.status = 'signed' THEN
    IF permission <> 'clinical.document.sign'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.attestations a
         JOIN clinical_record.revisions r
           ON r.tenant_id = a.tenant_id AND r.facility_id = a.facility_id
          AND r.purpose_code = a.purpose_code AND r.document_id = a.document_id
          AND r.revision_number = a.revision_number
         WHERE a.tenant_id = OLD.tenant_id AND a.facility_id = OLD.facility_id
           AND a.purpose_code = OLD.purpose_code AND a.document_id = OLD.id
           AND a.revision_number = OLD.current_revision
           AND a.attested_by_issuer = actor_issuer AND a.attested_by_subject = actor_subject
           AND a.verification_status = 'verified' AND a.revision_sha256 = r.payload_sha256
       ) THEN
      RAISE EXCEPTION 'signed state requires a verified attestation bound to the active revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'signed' AND NEW.status = 'draft' THEN
    IF permission <> 'clinical.document.amend'
       OR NEW.current_revision <> OLD.current_revision + 1
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.revisions r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = NEW.current_revision
           AND r.parent_revision_id = (
             SELECT parent.id FROM clinical_record.revisions parent
             WHERE parent.tenant_id = OLD.tenant_id AND parent.facility_id = OLD.facility_id
               AND parent.purpose_code = OLD.purpose_code AND parent.document_id = OLD.id
               AND parent.revision_number = OLD.current_revision
           )
       ) THEN
      RAISE EXCEPTION 'amendment requires a new immutable revision linked to the signed revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.status = 'entered_in_error' AND OLD.status NOT IN ('entered_in_error', 'archived') THEN
    IF permission <> 'clinical.document.void'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NULL
       OR length(trim(NEW.void_reason_code)) < 10
       OR length(NEW.void_reason_code) > 128
       OR NEW.voided_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.voided_by_subject IS DISTINCT FROM actor_subject
       OR NEW.voided_at IS NULL THEN
      RAISE EXCEPTION 'entered-in-error requires authorized actor and reason'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid clinical document lifecycle transition'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_document_update_guard
  BEFORE UPDATE ON clinical_record.documents
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_document_update();

CREATE OR REPLACE FUNCTION clinical_record.reject_immutable_record_mutation()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  RAISE EXCEPTION 'clinical evidence history is append-only'
    USING ERRCODE = '42501';
END;
$medflow$;

CREATE TRIGGER clinical_revision_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.revisions
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_review_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_attestation_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.attestations
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();

CREATE OR REPLACE FUNCTION clinical_record.guard_review_insert()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  document_author_issuer text;
  document_author_subject text;
BEGIN
  SELECT r.author_issuer, r.author_subject INTO document_author_issuer, document_author_subject
    FROM clinical_record.revisions r
   WHERE r.tenant_id = NEW.tenant_id AND r.facility_id = NEW.facility_id
     AND r.purpose_code = NEW.purpose_code AND r.document_id = NEW.document_id
     AND r.revision_number = NEW.revision_number;
  IF document_author_issuer IS NULL OR
     (document_author_issuer = NEW.reviewer_issuer AND document_author_subject = NEW.reviewer_subject) THEN
    RAISE EXCEPTION 'clinical document review requires a distinct reviewer'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM clinical_record.documents d
    WHERE d.tenant_id = NEW.tenant_id AND d.facility_id = NEW.facility_id
      AND d.purpose_code = NEW.purpose_code AND d.id = NEW.document_id
      AND d.status = 'in_review' AND d.current_revision = NEW.revision_number
  ) THEN
    RAISE EXCEPTION 'review must target the active in-review revision'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_review_guard
  BEFORE INSERT ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_review_insert();

GRANT USAGE ON SCHEMA clinical_record TO medflow_app;
GRANT SELECT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT INSERT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT UPDATE (status, current_revision, record_version, updated_at,
  void_reason_code, voided_by_issuer, voided_by_subject, voided_at)
  ON clinical_record.documents TO medflow_app;

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate'
      ))
      OR (aggregate_type = 'clinical_document' AND current_setting('medflow.permission_code', true) IN (
        'clinical.document.create', 'clinical.document.submit_review',
        'clinical.document.review', 'clinical.document.sign',
        'clinical.document.amend', 'clinical.document.void'
      ))
    )
  );
),
  payload_storage_version integer NOT NULL CHECK (payload_storage_version >= 1),
  payload_encryption_key_id text NOT NULL CHECK (payload_encryption_key_id ~ '^[A-Za-z0-9._-]{1,64}
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(source_refs) = 'array' AND jsonb_array_length(source_refs) <= 20),
  author_issuer text NOT NULL,
  author_subject text NOT NULL,
  payload_state text NOT NULL DEFAULT 'available' CHECK (payload_state IN ('available', 'unavailable')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, document_id, revision_number),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, id),
  UNIQUE (tenant_id, facility_id, purpose_code, payload_object_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id)
    REFERENCES clinical_record.documents(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, parent_revision_id)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, id),
  FOREIGN KEY (author_issuer, author_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (revision_number = 1 AND parent_revision_id IS NULL)
    OR (revision_number > 1 AND parent_revision_id IS NOT NULL)
  )
);

CREATE INDEX clinical_document_revisions_history_idx
  ON clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number DESC);

CREATE TABLE clinical_record.reviews (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  decision text NOT NULL CHECK (decision IN ('approved_for_signature', 'rejected')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  reviewer_issuer text NOT NULL,
  reviewer_subject text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (reviewer_issuer, reviewer_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX clinical_document_reviews_history_idx
  ON clinical_record.reviews(tenant_id, facility_id, purpose_code, document_id, revision_number, reviewed_at DESC);

CREATE TABLE clinical_record.attestations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_code text NOT NULL CHECK (provider_code ~ '^[a-z][a-z0-9._-]{1,63}$'),
  provider_receipt_ref text NOT NULL CHECK (provider_receipt_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  provider_key_id text NOT NULL CHECK (provider_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
  credential_ref text NOT NULL CHECK (credential_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  revision_sha256 text NOT NULL CHECK (revision_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  attested_by_issuer text NOT NULL,
  attested_by_subject text NOT NULL,
  signed_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL,
  verification_status text NOT NULL CHECK (verification_status IN ('verified', 'revoked', 'invalid')),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (attested_by_issuer, attested_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number)
);

ALTER TABLE clinical_record.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.documents FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_documents_select_context ON clinical_record.documents
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_insert_context ON clinical_record.documents
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.create'
    AND status = 'draft' AND current_revision = 1 AND record_version = 1 AND synthetic_only = true
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_update_context ON clinical_record.documents
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.submit_review', 'clinical.document.review',
      'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY clinical_revisions_select_context ON clinical_record.revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  );

CREATE POLICY clinical_revisions_insert_context ON clinical_record.revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND author_issuer = current_setting('medflow.actor_issuer', true)
    AND author_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.create', 'clinical.document.amend')
    AND payload_state = 'available'
  );

CREATE POLICY clinical_reviews_select_context ON clinical_record.reviews
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.review')
  );

CREATE POLICY clinical_reviews_insert_context ON clinical_record.reviews
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND reviewer_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewer_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.review'
  );

CREATE POLICY clinical_attestations_select_context ON clinical_record.attestations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.sign')
  );

CREATE POLICY clinical_attestations_insert_context ON clinical_record.attestations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND attested_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attested_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.sign'
    AND verification_status = 'verified'
  );

-- The Capture review boundary remains in charge of attachment availability/scanner approval.
DROP POLICY media_objects_select_context ON capture.media_objects;
CREATE POLICY media_objects_select_context ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE OR REPLACE FUNCTION clinical_record.guard_document_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.document_type IS DISTINCT FROM OLD.document_type
     OR NEW.synthetic_only IS DISTINCT FROM OLD.synthetic_only
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'clinical document identity and creation fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'in_review' THEN
    IF permission <> 'clinical.document.submit_review'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NOT NULL THEN
      RAISE EXCEPTION 'document submission requires submit-review permission'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'in_review' AND NEW.status IN ('reviewed', 'draft') THEN
    IF permission <> 'clinical.document.review'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.reviews r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = OLD.current_revision
           AND r.reviewer_issuer = actor_issuer AND r.reviewer_subject = actor_subject
           AND ((NEW.status = 'reviewed' AND r.decision = 'approved_for_signature')
             OR (NEW.status = 'draft' AND r.decision = 'rejected'))
       ) THEN
      RAISE EXCEPTION 'reviewed document state requires a matching reviewer decision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'reviewed' AND NEW.status = 'signed' THEN
    IF permission <> 'clinical.document.sign'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.attestations a
         JOIN clinical_record.revisions r
           ON r.tenant_id = a.tenant_id AND r.facility_id = a.facility_id
          AND r.purpose_code = a.purpose_code AND r.document_id = a.document_id
          AND r.revision_number = a.revision_number
         WHERE a.tenant_id = OLD.tenant_id AND a.facility_id = OLD.facility_id
           AND a.purpose_code = OLD.purpose_code AND a.document_id = OLD.id
           AND a.revision_number = OLD.current_revision
           AND a.attested_by_issuer = actor_issuer AND a.attested_by_subject = actor_subject
           AND a.verification_status = 'verified' AND a.revision_sha256 = r.payload_sha256
       ) THEN
      RAISE EXCEPTION 'signed state requires a verified attestation bound to the active revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'signed' AND NEW.status = 'draft' THEN
    IF permission <> 'clinical.document.amend'
       OR NEW.current_revision <> OLD.current_revision + 1
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.revisions r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = NEW.current_revision
           AND r.parent_revision_id = (
             SELECT parent.id FROM clinical_record.revisions parent
             WHERE parent.tenant_id = OLD.tenant_id AND parent.facility_id = OLD.facility_id
               AND parent.purpose_code = OLD.purpose_code AND parent.document_id = OLD.id
               AND parent.revision_number = OLD.current_revision
           )
       ) THEN
      RAISE EXCEPTION 'amendment requires a new immutable revision linked to the signed revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.status = 'entered_in_error' AND OLD.status NOT IN ('entered_in_error', 'archived') THEN
    IF permission <> 'clinical.document.void'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NULL
       OR length(trim(NEW.void_reason_code)) < 10
       OR length(NEW.void_reason_code) > 128
       OR NEW.voided_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.voided_by_subject IS DISTINCT FROM actor_subject
       OR NEW.voided_at IS NULL THEN
      RAISE EXCEPTION 'entered-in-error requires authorized actor and reason'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid clinical document lifecycle transition'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_document_update_guard
  BEFORE UPDATE ON clinical_record.documents
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_document_update();

CREATE OR REPLACE FUNCTION clinical_record.reject_immutable_record_mutation()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  RAISE EXCEPTION 'clinical evidence history is append-only'
    USING ERRCODE = '42501';
END;
$medflow$;

CREATE TRIGGER clinical_revision_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.revisions
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_review_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_attestation_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.attestations
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();

CREATE OR REPLACE FUNCTION clinical_record.guard_review_insert()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  document_author_issuer text;
  document_author_subject text;
BEGIN
  SELECT r.author_issuer, r.author_subject INTO document_author_issuer, document_author_subject
    FROM clinical_record.revisions r
   WHERE r.tenant_id = NEW.tenant_id AND r.facility_id = NEW.facility_id
     AND r.purpose_code = NEW.purpose_code AND r.document_id = NEW.document_id
     AND r.revision_number = NEW.revision_number;
  IF document_author_issuer IS NULL OR
     (document_author_issuer = NEW.reviewer_issuer AND document_author_subject = NEW.reviewer_subject) THEN
    RAISE EXCEPTION 'clinical document review requires a distinct reviewer'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM clinical_record.documents d
    WHERE d.tenant_id = NEW.tenant_id AND d.facility_id = NEW.facility_id
      AND d.purpose_code = NEW.purpose_code AND d.id = NEW.document_id
      AND d.status = 'in_review' AND d.current_revision = NEW.revision_number
  ) THEN
    RAISE EXCEPTION 'review must target the active in-review revision'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_review_guard
  BEFORE INSERT ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_review_insert();

GRANT USAGE ON SCHEMA clinical_record TO medflow_app;
GRANT SELECT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT INSERT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT UPDATE (status, current_revision, record_version, updated_at,
  void_reason_code, voided_by_issuer, voided_by_subject, voided_at)
  ON clinical_record.documents TO medflow_app;

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate'
      ))
      OR (aggregate_type = 'clinical_document' AND current_setting('medflow.permission_code', true) IN (
        'clinical.document.create', 'clinical.document.submit_review',
        'clinical.document.review', 'clinical.document.sign',
        'clinical.document.amend', 'clinical.document.void'
      ))
    )
  );
),
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[a-f0-9]{64}
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(source_refs) = 'array' AND jsonb_array_length(source_refs) <= 20),
  author_issuer text NOT NULL,
  author_subject text NOT NULL,
  payload_state text NOT NULL DEFAULT 'available' CHECK (payload_state IN ('available', 'unavailable')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, document_id, revision_number),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, id),
  UNIQUE (tenant_id, facility_id, purpose_code, payload_object_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id)
    REFERENCES clinical_record.documents(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, parent_revision_id)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, id),
  FOREIGN KEY (author_issuer, author_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (revision_number = 1 AND parent_revision_id IS NULL)
    OR (revision_number > 1 AND parent_revision_id IS NOT NULL)
  )
);

CREATE INDEX clinical_document_revisions_history_idx
  ON clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number DESC);

CREATE TABLE clinical_record.reviews (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  decision text NOT NULL CHECK (decision IN ('approved_for_signature', 'rejected')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  reviewer_issuer text NOT NULL,
  reviewer_subject text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (reviewer_issuer, reviewer_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX clinical_document_reviews_history_idx
  ON clinical_record.reviews(tenant_id, facility_id, purpose_code, document_id, revision_number, reviewed_at DESC);

CREATE TABLE clinical_record.attestations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_code text NOT NULL CHECK (provider_code ~ '^[a-z][a-z0-9._-]{1,63}$'),
  provider_receipt_ref text NOT NULL CHECK (provider_receipt_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  provider_key_id text NOT NULL CHECK (provider_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
  credential_ref text NOT NULL CHECK (credential_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  revision_sha256 text NOT NULL CHECK (revision_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  attested_by_issuer text NOT NULL,
  attested_by_subject text NOT NULL,
  signed_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL,
  verification_status text NOT NULL CHECK (verification_status IN ('verified', 'revoked', 'invalid')),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (attested_by_issuer, attested_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number)
);

ALTER TABLE clinical_record.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.documents FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_documents_select_context ON clinical_record.documents
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_insert_context ON clinical_record.documents
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.create'
    AND status = 'draft' AND current_revision = 1 AND record_version = 1 AND synthetic_only = true
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_update_context ON clinical_record.documents
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.submit_review', 'clinical.document.review',
      'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY clinical_revisions_select_context ON clinical_record.revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  );

CREATE POLICY clinical_revisions_insert_context ON clinical_record.revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND author_issuer = current_setting('medflow.actor_issuer', true)
    AND author_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.create', 'clinical.document.amend')
    AND payload_state = 'available'
  );

CREATE POLICY clinical_reviews_select_context ON clinical_record.reviews
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.review')
  );

CREATE POLICY clinical_reviews_insert_context ON clinical_record.reviews
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND reviewer_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewer_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.review'
  );

CREATE POLICY clinical_attestations_select_context ON clinical_record.attestations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.sign')
  );

CREATE POLICY clinical_attestations_insert_context ON clinical_record.attestations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND attested_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attested_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.sign'
    AND verification_status = 'verified'
  );

-- The Capture review boundary remains in charge of attachment availability/scanner approval.
DROP POLICY media_objects_select_context ON capture.media_objects;
CREATE POLICY media_objects_select_context ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE OR REPLACE FUNCTION clinical_record.guard_document_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.document_type IS DISTINCT FROM OLD.document_type
     OR NEW.synthetic_only IS DISTINCT FROM OLD.synthetic_only
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'clinical document identity and creation fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'in_review' THEN
    IF permission <> 'clinical.document.submit_review'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NOT NULL THEN
      RAISE EXCEPTION 'document submission requires submit-review permission'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'in_review' AND NEW.status IN ('reviewed', 'draft') THEN
    IF permission <> 'clinical.document.review'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.reviews r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = OLD.current_revision
           AND r.reviewer_issuer = actor_issuer AND r.reviewer_subject = actor_subject
           AND ((NEW.status = 'reviewed' AND r.decision = 'approved_for_signature')
             OR (NEW.status = 'draft' AND r.decision = 'rejected'))
       ) THEN
      RAISE EXCEPTION 'reviewed document state requires a matching reviewer decision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'reviewed' AND NEW.status = 'signed' THEN
    IF permission <> 'clinical.document.sign'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.attestations a
         JOIN clinical_record.revisions r
           ON r.tenant_id = a.tenant_id AND r.facility_id = a.facility_id
          AND r.purpose_code = a.purpose_code AND r.document_id = a.document_id
          AND r.revision_number = a.revision_number
         WHERE a.tenant_id = OLD.tenant_id AND a.facility_id = OLD.facility_id
           AND a.purpose_code = OLD.purpose_code AND a.document_id = OLD.id
           AND a.revision_number = OLD.current_revision
           AND a.attested_by_issuer = actor_issuer AND a.attested_by_subject = actor_subject
           AND a.verification_status = 'verified' AND a.revision_sha256 = r.payload_sha256
       ) THEN
      RAISE EXCEPTION 'signed state requires a verified attestation bound to the active revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'signed' AND NEW.status = 'draft' THEN
    IF permission <> 'clinical.document.amend'
       OR NEW.current_revision <> OLD.current_revision + 1
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.revisions r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = NEW.current_revision
           AND r.parent_revision_id = (
             SELECT parent.id FROM clinical_record.revisions parent
             WHERE parent.tenant_id = OLD.tenant_id AND parent.facility_id = OLD.facility_id
               AND parent.purpose_code = OLD.purpose_code AND parent.document_id = OLD.id
               AND parent.revision_number = OLD.current_revision
           )
       ) THEN
      RAISE EXCEPTION 'amendment requires a new immutable revision linked to the signed revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.status = 'entered_in_error' AND OLD.status NOT IN ('entered_in_error', 'archived') THEN
    IF permission <> 'clinical.document.void'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NULL
       OR length(trim(NEW.void_reason_code)) < 10
       OR length(NEW.void_reason_code) > 128
       OR NEW.voided_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.voided_by_subject IS DISTINCT FROM actor_subject
       OR NEW.voided_at IS NULL THEN
      RAISE EXCEPTION 'entered-in-error requires authorized actor and reason'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid clinical document lifecycle transition'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_document_update_guard
  BEFORE UPDATE ON clinical_record.documents
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_document_update();

CREATE OR REPLACE FUNCTION clinical_record.reject_immutable_record_mutation()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  RAISE EXCEPTION 'clinical evidence history is append-only'
    USING ERRCODE = '42501';
END;
$medflow$;

CREATE TRIGGER clinical_revision_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.revisions
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_review_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_attestation_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.attestations
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();

CREATE OR REPLACE FUNCTION clinical_record.guard_review_insert()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  document_author_issuer text;
  document_author_subject text;
BEGIN
  SELECT r.author_issuer, r.author_subject INTO document_author_issuer, document_author_subject
    FROM clinical_record.revisions r
   WHERE r.tenant_id = NEW.tenant_id AND r.facility_id = NEW.facility_id
     AND r.purpose_code = NEW.purpose_code AND r.document_id = NEW.document_id
     AND r.revision_number = NEW.revision_number;
  IF document_author_issuer IS NULL OR
     (document_author_issuer = NEW.reviewer_issuer AND document_author_subject = NEW.reviewer_subject) THEN
    RAISE EXCEPTION 'clinical document review requires a distinct reviewer'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM clinical_record.documents d
    WHERE d.tenant_id = NEW.tenant_id AND d.facility_id = NEW.facility_id
      AND d.purpose_code = NEW.purpose_code AND d.id = NEW.document_id
      AND d.status = 'in_review' AND d.current_revision = NEW.revision_number
  ) THEN
    RAISE EXCEPTION 'review must target the active in-review revision'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_review_guard
  BEFORE INSERT ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_review_insert();

GRANT USAGE ON SCHEMA clinical_record TO medflow_app;
GRANT SELECT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT INSERT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT UPDATE (status, current_revision, record_version, updated_at,
  void_reason_code, voided_by_issuer, voided_by_subject, voided_at)
  ON clinical_record.documents TO medflow_app;

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate'
      ))
      OR (aggregate_type = 'clinical_document' AND current_setting('medflow.permission_code', true) IN (
        'clinical.document.create', 'clinical.document.submit_review',
        'clinical.document.review', 'clinical.document.sign',
        'clinical.document.amend', 'clinical.document.void'
      ))
    )
  );
),
  payload_size integer NOT NULL CHECK (payload_size BETWEEN 2 AND 65536),
  payload_content_type text NOT NULL DEFAULT 'application/json' CHECK (payload_content_type = 'application/json'),
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(source_refs) = 'array' AND jsonb_array_length(source_refs) <= 20),
  author_issuer text NOT NULL,
  author_subject text NOT NULL,
  payload_state text NOT NULL DEFAULT 'available' CHECK (payload_state IN ('available', 'unavailable')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, document_id, revision_number),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, id),
  UNIQUE (tenant_id, facility_id, purpose_code, payload_object_id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id)
    REFERENCES clinical_record.documents(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, parent_revision_id)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, id),
  FOREIGN KEY (author_issuer, author_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (revision_number = 1 AND parent_revision_id IS NULL)
    OR (revision_number > 1 AND parent_revision_id IS NOT NULL)
  )
);

CREATE INDEX clinical_document_revisions_history_idx
  ON clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number DESC);

CREATE TABLE clinical_record.reviews (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  decision text NOT NULL CHECK (decision IN ('approved_for_signature', 'rejected')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  reviewer_issuer text NOT NULL,
  reviewer_subject text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (reviewer_issuer, reviewer_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX clinical_document_reviews_history_idx
  ON clinical_record.reviews(tenant_id, facility_id, purpose_code, document_id, revision_number, reviewed_at DESC);

CREATE TABLE clinical_record.attestations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider_code text NOT NULL CHECK (provider_code ~ '^[a-z][a-z0-9._-]{1,63}$'),
  provider_receipt_ref text NOT NULL CHECK (provider_receipt_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  provider_key_id text NOT NULL CHECK (provider_key_id ~ '^[A-Za-z0-9._-]{1,64}$'),
  credential_ref text NOT NULL CHECK (credential_ref ~ '^[A-Za-z0-9._:-]{8,256}$'),
  revision_sha256 text NOT NULL CHECK (revision_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_sha256 text NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  attested_by_issuer text NOT NULL,
  attested_by_subject text NOT NULL,
  signed_at timestamptz NOT NULL,
  verified_at timestamptz NOT NULL,
  verification_status text NOT NULL CHECK (verification_status IN ('verified', 'revoked', 'invalid')),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical_record.revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (attested_by_issuer, attested_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number)
);

ALTER TABLE clinical_record.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.documents FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_record.attestations FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_documents_select_context ON clinical_record.documents
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_insert_context ON clinical_record.documents
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.create'
    AND status = 'draft' AND current_revision = 1 AND record_version = 1 AND synthetic_only = true
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = documents.tenant_id AND pas.patient_id = documents.patient_id
        AND pas.facility_id = documents.facility_id AND pas.purpose_code = documents.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_update_context ON clinical_record.documents
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.submit_review', 'clinical.document.review',
      'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
  );

CREATE POLICY clinical_revisions_select_context ON clinical_record.revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
  );

CREATE POLICY clinical_revisions_insert_context ON clinical_record.revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND author_issuer = current_setting('medflow.actor_issuer', true)
    AND author_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.create', 'clinical.document.amend')
    AND payload_state = 'available'
  );

CREATE POLICY clinical_reviews_select_context ON clinical_record.reviews
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.review')
  );

CREATE POLICY clinical_reviews_insert_context ON clinical_record.reviews
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND reviewer_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewer_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.review'
  );

CREATE POLICY clinical_attestations_select_context ON clinical_record.attestations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.document.read', 'clinical.document.sign')
  );

CREATE POLICY clinical_attestations_insert_context ON clinical_record.attestations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND attested_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attested_by_subject = current_setting('medflow.actor_subject', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.sign'
    AND verification_status = 'verified'
  );

-- The Capture review boundary remains in charge of attachment availability/scanner approval.
DROP POLICY media_objects_select_context ON capture.media_objects;
CREATE POLICY media_objects_select_context ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      'clinical.document.create', 'clinical.document.read', 'clinical.document.submit_review',
      'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend', 'clinical.document.void'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
      WHERE pas.tenant_id = intake_imports.tenant_id AND pas.patient_id = intake_imports.patient_id
        AND pas.facility_id = intake_imports.facility_id AND pas.purpose_code = intake_imports.purpose_code
        AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE OR REPLACE FUNCTION clinical_record.guard_document_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.encounter_id IS DISTINCT FROM OLD.encounter_id
     OR NEW.document_type IS DISTINCT FROM OLD.document_type
     OR NEW.synthetic_only IS DISTINCT FROM OLD.synthetic_only
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'clinical document identity and creation fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'in_review' THEN
    IF permission <> 'clinical.document.submit_review'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NOT NULL THEN
      RAISE EXCEPTION 'document submission requires submit-review permission'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'in_review' AND NEW.status IN ('reviewed', 'draft') THEN
    IF permission <> 'clinical.document.review'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.reviews r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = OLD.current_revision
           AND r.reviewer_issuer = actor_issuer AND r.reviewer_subject = actor_subject
           AND ((NEW.status = 'reviewed' AND r.decision = 'approved_for_signature')
             OR (NEW.status = 'draft' AND r.decision = 'rejected'))
       ) THEN
      RAISE EXCEPTION 'reviewed document state requires a matching reviewer decision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'reviewed' AND NEW.status = 'signed' THEN
    IF permission <> 'clinical.document.sign'
       OR NEW.current_revision <> OLD.current_revision
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.attestations a
         JOIN clinical_record.revisions r
           ON r.tenant_id = a.tenant_id AND r.facility_id = a.facility_id
          AND r.purpose_code = a.purpose_code AND r.document_id = a.document_id
          AND r.revision_number = a.revision_number
         WHERE a.tenant_id = OLD.tenant_id AND a.facility_id = OLD.facility_id
           AND a.purpose_code = OLD.purpose_code AND a.document_id = OLD.id
           AND a.revision_number = OLD.current_revision
           AND a.attested_by_issuer = actor_issuer AND a.attested_by_subject = actor_subject
           AND a.verification_status = 'verified' AND a.revision_sha256 = r.payload_sha256
       ) THEN
      RAISE EXCEPTION 'signed state requires a verified attestation bound to the active revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF OLD.status = 'signed' AND NEW.status = 'draft' THEN
    IF permission <> 'clinical.document.amend'
       OR NEW.current_revision <> OLD.current_revision + 1
       OR NOT EXISTS (
         SELECT 1 FROM clinical_record.revisions r
         WHERE r.tenant_id = OLD.tenant_id AND r.facility_id = OLD.facility_id
           AND r.purpose_code = OLD.purpose_code AND r.document_id = OLD.id
           AND r.revision_number = NEW.current_revision
           AND r.parent_revision_id = (
             SELECT parent.id FROM clinical_record.revisions parent
             WHERE parent.tenant_id = OLD.tenant_id AND parent.facility_id = OLD.facility_id
               AND parent.purpose_code = OLD.purpose_code AND parent.document_id = OLD.id
               AND parent.revision_number = OLD.current_revision
           )
       ) THEN
      RAISE EXCEPTION 'amendment requires a new immutable revision linked to the signed revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.status = 'entered_in_error' AND OLD.status NOT IN ('entered_in_error', 'archived') THEN
    IF permission <> 'clinical.document.void'
       OR NEW.current_revision <> OLD.current_revision
       OR NEW.void_reason_code IS NULL
       OR length(trim(NEW.void_reason_code)) < 10
       OR length(NEW.void_reason_code) > 128
       OR NEW.voided_by_issuer IS DISTINCT FROM actor_issuer
       OR NEW.voided_by_subject IS DISTINCT FROM actor_subject
       OR NEW.voided_at IS NULL THEN
      RAISE EXCEPTION 'entered-in-error requires authorized actor and reason'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'invalid clinical document lifecycle transition'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_document_update_guard
  BEFORE UPDATE ON clinical_record.documents
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_document_update();

CREATE OR REPLACE FUNCTION clinical_record.reject_immutable_record_mutation()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  RAISE EXCEPTION 'clinical evidence history is append-only'
    USING ERRCODE = '42501';
END;
$medflow$;

CREATE TRIGGER clinical_revision_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.revisions
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_review_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();
CREATE TRIGGER clinical_attestation_immutable
  BEFORE UPDATE OR DELETE ON clinical_record.attestations
  FOR EACH ROW EXECUTE FUNCTION clinical_record.reject_immutable_record_mutation();

CREATE OR REPLACE FUNCTION clinical_record.guard_review_insert()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  document_author_issuer text;
  document_author_subject text;
BEGIN
  SELECT r.author_issuer, r.author_subject INTO document_author_issuer, document_author_subject
    FROM clinical_record.revisions r
   WHERE r.tenant_id = NEW.tenant_id AND r.facility_id = NEW.facility_id
     AND r.purpose_code = NEW.purpose_code AND r.document_id = NEW.document_id
     AND r.revision_number = NEW.revision_number;
  IF document_author_issuer IS NULL OR
     (document_author_issuer = NEW.reviewer_issuer AND document_author_subject = NEW.reviewer_subject) THEN
    RAISE EXCEPTION 'clinical document review requires a distinct reviewer'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM clinical_record.documents d
    WHERE d.tenant_id = NEW.tenant_id AND d.facility_id = NEW.facility_id
      AND d.purpose_code = NEW.purpose_code AND d.id = NEW.document_id
      AND d.status = 'in_review' AND d.current_revision = NEW.revision_number
  ) THEN
    RAISE EXCEPTION 'review must target the active in-review revision'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_review_guard
  BEFORE INSERT ON clinical_record.reviews
  FOR EACH ROW EXECUTE FUNCTION clinical_record.guard_review_insert();

GRANT USAGE ON SCHEMA clinical_record TO medflow_app;
GRANT SELECT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT INSERT ON clinical_record.documents, clinical_record.revisions,
  clinical_record.reviews, clinical_record.attestations TO medflow_app;
GRANT UPDATE (status, current_revision, record_version, updated_at,
  void_reason_code, voided_by_issuer, voided_by_subject, voided_at)
  ON clinical_record.documents TO medflow_app;

DROP POLICY outbox_append_by_domain_command ON integration.outbox_events;
CREATE POLICY outbox_append_by_domain_command ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'patient' AND current_setting('medflow.permission_code', true) IN (
        'patient.create', 'patient.identity.match', 'patient.identity.adjudicate'
      ))
      OR (aggregate_type = 'encounter' AND current_setting('medflow.permission_code', true) IN (
        'encounter.create', 'encounter.update', 'bed.assign'
      ))
      OR (aggregate_type = 'capture_import' AND current_setting('medflow.permission_code', true) IN (
        'capture.import.create', 'capture.import.review'
      ))
      OR (aggregate_type = 'capture_media_object' AND current_setting('medflow.permission_code', true) IN (
        'capture.media.create', 'capture.media.review', 'capture.media.delete',
        'capture.media.reconcile', 'capture.media.retention'
      ))
      OR (aggregate_type = 'workflow' AND current_setting('medflow.permission_code', true) IN (
        'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update',
        'workflow.task.escalate'
      ))
      OR (aggregate_type = 'clinical_document' AND current_setting('medflow.permission_code', true) IN (
        'clinical.document.create', 'clinical.document.submit_review',
        'clinical.document.review', 'clinical.document.sign',
        'clinical.document.amend', 'clinical.document.void'
      ))
    )
  );
