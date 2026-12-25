-- MEDFLOW migration 0051: synthetic-only clinical document lifecycle port.
-- Forward-only platform extension. Preserve the current permission, event and RLS registries.
CREATE SCHEMA IF NOT EXISTS clinical;

ALTER TABLE identity.role_permission_grants DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants ADD CONSTRAINT role_permission_grants_permission_code_check CHECK (permission_code = ANY (ARRAY['patient.read', 'patient.create', 'encounter.read', 'encounter.create', 'encounter.update', 'bed.read', 'bed.assign', 'patient.identity.match', 'patient.identity.adjudicate', 'patient.care_team.read', 'patient.care_team.assign', 'patient.care_team.approve', 'patient.care_team.end', 'patient.care_team.initial_intake', 'capture.import.create', 'capture.import.read', 'capture.import.review', 'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention', 'workflow.definition.read', 'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read', 'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel', 'workflow.sla.process', 'organization.profile.read', 'organization.profile.create', 'organization.profile.revise', 'organization.profile.approve', 'organization.profile.activate', 'organization.commissioning.read', 'organization.services.read', 'organization.services.create', 'organization.services.approve', 'organization.services.activate', 'workforce.self.read', 'workforce.assignment.read', 'workforce.assignment.create', 'workforce.assignment.approve', 'workforce.assignment.suspend', 'workforce.lifecycle.read', 'workforce.lifecycle.review', 'workforce.lifecycle.reinstate', 'piset.read', 'piset.aggregate.import', 'piset.alert.review', 'operations.maintenance.asset.read', 'operations.maintenance.asset.create', 'operations.maintenance.request.read', 'operations.maintenance.request.create', 'operations.maintenance.request.verify', 'operations.supply.catalog.read', 'operations.supply.catalog.create', 'operations.supply.requisition.read', 'operations.supply.requisition.create', 'operations.supply.requisition.decide', 'integration.partner.sandbox.read', 'integration.partner.sandbox.manage', 'integration.partner.sandbox.capacity.manage', 'integration.partner.sandbox.process', 'clinical.intelligence.assessment.read', 'clinical.intelligence.assessment.create', 'clinical.intelligence.hypothesis.feedback.read', 'clinical.intelligence.hypothesis.feedback', 'clinical.outcome.read', 'clinical.outcome.reconcile', 'clinical.outcome.adjudication.read', 'clinical.outcome.adjudicate', 'clinical.learning.authorization.read', 'clinical.learning.authorization.manage', 'clinical.learning.eligibility.read', 'clinical.learning.eligibility.evaluate', 'clinical.document.create', 'clinical.document.read', 'clinical.document.revise', 'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend']::text[]));

ALTER TABLE identity.command_idempotency DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency ADD CONSTRAINT command_idempotency_command_type_check CHECK (command_type = ANY (ARRAY['patient.create', 'encounter.create', 'encounter.update', 'bed.assign', 'patient.identity.match', 'patient.identity.adjudicate', 'capture.import.create', 'capture.import.review', 'capture.media.create', 'capture.media.review', 'capture.media.delete', 'capture.media.retention', 'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel', 'organization.services.create', 'organization.services.approve', 'organization.services.activate', 'workforce.assignment.create', 'workforce.assignment.approve', 'workforce.assignment.suspend', 'patient.care_team.assign', 'patient.care_team.approve', 'patient.care_team.end', 'operations.maintenance.asset.create', 'operations.maintenance.request.create', 'operations.maintenance.request.verify', 'operations.supply.catalog.create', 'operations.supply.requisition.create', 'operations.supply.requisition.decide', 'clinical.intelligence.assessment.create', 'clinical.intelligence.hypothesis.feedback', 'clinical.outcome.reconcile', 'clinical.outcome.adjudicate', 'clinical.learning.authorization.manage', 'clinical.learning.eligibility.evaluate', 'clinical.document.create', 'clinical.document.revise', 'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign', 'clinical.document.amend']::text[]));

ALTER TABLE audit.access_events DROP CONSTRAINT IF EXISTS access_events_action_check;
ALTER TABLE audit.access_events ADD CONSTRAINT access_events_action_check CHECK (action = ANY (ARRAY['read', 'create', 'update', 'deny', 'piset.aggregate_import.created', 'piset.candidate_alert.generated', 'piset.alert.reviewed', 'approve', 'reject', 'sign']::text[]));

ALTER TABLE audit.access_events DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events ADD CONSTRAINT access_events_resource_type_check CHECK (resource_type = ANY (ARRAY['patient', 'encounter', 'authorization', 'bed', 'bed_assignment', 'capture_import', 'capture_media_object', 'identity_match_case', 'workflow_definition', 'workflow_instance', 'workflow_task', 'workflow_stage_transition', 'workflow_safety_evaluation', 'workflow_task_evidence', 'workflow_handoff', 'workflow_task_sla_event', 'institution_profile', 'commissioning_preflight', 'piset_import_batch', 'piset_alert', 'piset_operational_capacity', 'maintenance_asset', 'maintenance_request', 'supply_catalog_item', 'supply_requisition', 'hospital_service', 'workforce_assignment', 'workforce_lifecycle_profile', 'workforce_access_block', 'workforce_identity_link', 'patient_care_team_assignment', 'partner_connector', 'partner_connector_target', 'partner_poll_job', 'partner_shadow_observation', 'partner_worker_capacity_policy', 'clinical_assessment_snapshot', 'clinical_hypothesis_feedback', 'clinical_outcome_reconciliation', 'clinical_diagnostic_adjudication', 'clinical_learning_authorization', 'clinical_learning_eligibility', 'clinical_document', 'clinical_document_revision', 'clinical_document_evidence', 'clinical_document_review', 'clinical_document_signature']::text[]));

ALTER TABLE integration.outbox_events DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events ADD CONSTRAINT outbox_events_aggregate_type_check CHECK (aggregate_type = ANY (ARRAY['patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance', 'workforce_assignment', 'clinical_document']::text[]));

ALTER TABLE integration.inbox_messages DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages ADD CONSTRAINT inbox_messages_aggregate_type_check CHECK (aggregate_type = ANY (ARRAY['patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance', 'workforce_assignment', 'clinical_document']::text[]));

ALTER TABLE integration.consumer_aggregate_positions DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check CHECK (aggregate_type = ANY (ARRAY['patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance', 'workforce_assignment', 'clinical_document']::text[]));


-- Materialize workflow task patient/encounter scope before new clinical-document policies.
-- Materialize the patient/encounter key on workflow tasks to avoid
-- reciprocal RLS policy references between workflow.tasks and workflow.instances.
-- workflow.instances remains authoritative; the composite FK makes this projection exact.
ALTER TABLE workflow.instances
  ADD CONSTRAINT workflow_instances_task_patient_scope_key
  UNIQUE (tenant_id, facility_id, purpose_code, id, patient_id, encounter_id);

ALTER TABLE workflow.tasks
  ADD COLUMN patient_id uuid,
  ADD COLUMN encounter_id uuid;

-- The migration connection must own both tables. Temporarily remove FORCE only
-- for that owner inside this transaction; the non-owner runtime role remains subject
-- to RLS. Disable the task-update state guard only while filling schema-derived columns.
ALTER TABLE workflow.instances NO FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.tasks NO FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.tasks DISABLE TRIGGER workflow_task_update_guard;

UPDATE workflow.tasks t
   SET patient_id = i.patient_id,
       encounter_id = i.encounter_id
  FROM workflow.instances i
 WHERE i.tenant_id = t.tenant_id
   AND i.facility_id = t.facility_id
   AND i.purpose_code = t.purpose_code
   AND i.id = t.workflow_instance_id;

ALTER TABLE workflow.tasks ENABLE TRIGGER workflow_task_update_guard;
ALTER TABLE workflow.tasks FORCE ROW LEVEL SECURITY;
ALTER TABLE workflow.instances FORCE ROW LEVEL SECURITY;

ALTER TABLE workflow.tasks
  ADD CONSTRAINT workflow_tasks_patient_scope_pair_check
    CHECK (
      (patient_id IS NULL AND encounter_id IS NULL)
      OR (patient_id IS NOT NULL AND encounter_id IS NOT NULL)
    ),
  ADD CONSTRAINT workflow_tasks_patient_scope_fk
    FOREIGN KEY (
      tenant_id, facility_id, purpose_code, workflow_instance_id, patient_id, encounter_id
    )
    REFERENCES workflow.instances (
      tenant_id, facility_id, purpose_code, id, patient_id, encounter_id
    )
    ON UPDATE RESTRICT
    ON DELETE RESTRICT;

CREATE INDEX workflow_tasks_clinical_patient_scope_idx
  ON workflow.tasks (
    tenant_id, facility_id, purpose_code, patient_id, encounter_id, status
  )
  WHERE status = 'completed';

CREATE OR REPLACE FUNCTION workflow.derive_task_patient_scope()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, workflow
AS $$
DECLARE
  v_patient_id uuid;
  v_encounter_id uuid;
BEGIN
  SELECT i.patient_id, i.encounter_id
    INTO v_patient_id, v_encounter_id
    FROM workflow.instances i
   WHERE i.tenant_id = NEW.tenant_id
     AND i.facility_id = NEW.facility_id
     AND i.purpose_code = NEW.purpose_code
     AND i.id = NEW.workflow_instance_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'workflow instance is not available for task patient scope'
      USING ERRCODE = '23503';
  END IF;

  NEW.patient_id := v_patient_id;
  NEW.encounter_id := v_encounter_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER workflow_tasks_derive_patient_scope_insert
  BEFORE INSERT ON workflow.tasks
  FOR EACH ROW
  EXECUTE FUNCTION workflow.derive_task_patient_scope();

CREATE TRIGGER workflow_tasks_derive_patient_scope_update
  BEFORE UPDATE OF tenant_id, facility_id, purpose_code, workflow_instance_id, patient_id, encounter_id
  ON workflow.tasks
  FOR EACH ROW
  EXECUTE FUNCTION workflow.derive_task_patient_scope();

CREATE TABLE clinical.documents (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  document_type text NOT NULL CHECK (document_type IN (
    'progress_note', 'assessment_note', 'procedure_note',
    'handoff_summary', 'discharge_summary', 'administrative_note'
  )),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 160),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'in_review', 'changes_requested', 'approved', 'signed', 'amended', 'entered_in_error', 'archived')),
  current_revision_number integer NOT NULL DEFAULT 1 CHECK (current_revision_number >= 1),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  updated_by_issuer text NOT NULL,
  updated_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only IS TRUE),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, encounter_id)
    REFERENCES patient_administration.encounters(tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, patient_id)
    REFERENCES patient_administration.patients(tenant_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (updated_by_issuer, updated_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX clinical_documents_encounter_idx
  ON clinical.documents(tenant_id, facility_id, purpose_code, encounter_id, created_at DESC);
CREATE INDEX clinical_documents_patient_idx
  ON clinical.documents(tenant_id, facility_id, purpose_code, patient_id, created_at DESC);

CREATE OR REPLACE FUNCTION clinical.guard_document_patient_encounter()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM patient_administration.encounters e
     WHERE e.tenant_id=NEW.tenant_id
       AND e.facility_id=NEW.facility_id
       AND e.id=NEW.encounter_id
       AND e.patient_id=NEW.patient_id
       AND e.purpose_code=NEW.purpose_code
  ) THEN
    RAISE EXCEPTION 'clinical document patient and encounter must match'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_document_patient_encounter_guard
  BEFORE INSERT ON clinical.documents
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_document_patient_encounter();

CREATE TABLE clinical.document_revisions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  revision_number integer NOT NULL CHECK (revision_number >= 1),
  supersedes_revision_number integer,
  revision_reason_code text NOT NULL CHECK (revision_reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  evidence_manifest_sha256 text NOT NULL CHECK (evidence_manifest_sha256 ~ '^[a-f0-9]{64}$'),
  authored_by_issuer text NOT NULL,
  authored_by_subject text NOT NULL,
  authored_at timestamptz NOT NULL DEFAULT now(),
  synthetic_only boolean NOT NULL DEFAULT true CHECK (synthetic_only IS TRUE),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id)
    REFERENCES clinical.documents(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (authored_by_issuer, authored_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (supersedes_revision_number IS NULL OR
    (supersedes_revision_number >= 1 AND supersedes_revision_number < revision_number))
);

CREATE OR REPLACE FUNCTION clinical.guard_document_revision_append()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
DECLARE
  permission text := current_setting('medflow.permission_code', true);
  actor_issuer text := current_setting('medflow.actor_issuer', true);
  actor_subject text := current_setting('medflow.actor_subject', true);
  document_state text;
  current_revision integer;
BEGIN
  IF permission = 'clinical.document.create' THEN
    SELECT status, current_revision_number
      INTO document_state, current_revision
      FROM clinical.documents
     WHERE tenant_id=NEW.tenant_id
       AND facility_id=NEW.facility_id
       AND purpose_code=NEW.purpose_code
       AND id=NEW.document_id;
  ELSE
    SELECT status, current_revision_number
      INTO document_state, current_revision
      FROM clinical.documents
     WHERE tenant_id=NEW.tenant_id
       AND facility_id=NEW.facility_id
       AND purpose_code=NEW.purpose_code
       AND id=NEW.document_id
     FOR UPDATE;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'clinical document revision parent does not exist'
      USING ERRCODE = '23503';
  END IF;

  IF NEW.authored_by_issuer IS DISTINCT FROM actor_issuer
     OR NEW.authored_by_subject IS DISTINCT FROM actor_subject
     OR NEW.synthetic_only IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'clinical document revision actor or synthetic boundary is invalid'
      USING ERRCODE = '42501';
  END IF;

  IF permission = 'clinical.document.create' THEN
    IF document_state <> 'draft'
       OR current_revision <> 1
       OR NEW.revision_number <> 1
       OR NEW.supersedes_revision_number IS NOT NULL
       OR NEW.revision_reason_code <> 'initial_draft' THEN
      RAISE EXCEPTION 'initial clinical document revision must start at revision one'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'clinical.document.revise' THEN
    IF document_state NOT IN ('draft', 'changes_requested')
       OR NEW.revision_number <> current_revision + 1
       OR NEW.supersedes_revision_number <> current_revision THEN
      RAISE EXCEPTION 'editable clinical document revision must supersede the current revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'clinical.document.amend' THEN
    IF document_state <> 'signed'
       OR NEW.revision_number <> current_revision + 1
       OR NEW.supersedes_revision_number <> current_revision
       OR NEW.revision_reason_code = 'initial_draft' THEN
      RAISE EXCEPTION 'signed clinical document amendment must append a reasoned revision'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'clinical document revision requires create, revise or amend permission'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_document_revision_append_guard
  BEFORE INSERT ON clinical.document_revisions
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_document_revision_append();

CREATE TABLE clinical.document_evidence (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  task_evidence_id uuid NOT NULL,
  evidence_ref text NOT NULL CHECK (length(evidence_ref) BETWEEN 40 AND 512),
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  source_version integer NOT NULL CHECK (source_version >= 1),
  attached_by_issuer text NOT NULL,
  attached_by_subject text NOT NULL,
  attached_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number, evidence_ref),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical.document_revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, task_evidence_id)
    REFERENCES workflow.task_evidence(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (attached_by_issuer, attached_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE clinical.document_reviews (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approve', 'request_changes')),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  reviewed_content_sha256 text NOT NULL CHECK (reviewed_content_sha256 ~ '^[a-f0-9]{64}$'),
  reviewer_issuer text NOT NULL,
  reviewer_subject text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number, reviewer_issuer, reviewer_subject),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical.document_revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (reviewer_issuer, reviewer_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE TABLE clinical.document_signatures (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  revision_number integer NOT NULL,
  signer_issuer text NOT NULL,
  signer_subject text NOT NULL,
  credential_ref text NOT NULL CHECK (length(credential_ref) BETWEEN 1 AND 256),
  provider_code text NOT NULL CHECK (provider_code ~ '^[a-z][a-z0-9._-]{1,63}$'),
  attestation_ref text NOT NULL CHECK (length(attestation_ref) BETWEEN 1 AND 512),
  signed_content_sha256 text NOT NULL CHECK (signed_content_sha256 ~ '^[a-f0-9]{64}$'),
  evidence_manifest_sha256 text NOT NULL CHECK (evidence_manifest_sha256 ~ '^[a-f0-9]{64}$'),
  verification_status text NOT NULL CHECK (verification_status = 'verified'),
  verified_at timestamptz NOT NULL,
  correlation_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, document_id, revision_number)
    REFERENCES clinical.document_revisions(tenant_id, facility_id, purpose_code, document_id, revision_number),
  FOREIGN KEY (signer_issuer, signer_subject)
    REFERENCES identity.principals(issuer, subject)
);

ALTER TABLE clinical.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.documents FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_evidence FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_reviews FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_signatures ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_signatures FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_documents_scoped_select ON clinical.documents
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.read', 'clinical.document.create', 'clinical.document.revise',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign',
      'clinical.document.amend'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id=clinical.documents.tenant_id
         AND pas.patient_id=clinical.documents.patient_id
         AND pas.facility_id=clinical.documents.facility_id
         AND pas.purpose_code=clinical.documents.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_scoped_insert ON clinical.documents
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND updated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND updated_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id=clinical.documents.tenant_id
         AND pas.patient_id=clinical.documents.patient_id
         AND pas.facility_id=clinical.documents.facility_id
         AND pas.purpose_code=clinical.documents.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_documents_scoped_update ON clinical.documents
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.revise', 'clinical.document.submit', 'clinical.document.review',
      'clinical.document.sign', 'clinical.document.amend'
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND updated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND updated_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY clinical_revisions_scoped_select ON clinical.document_revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM clinical.documents d
       WHERE d.tenant_id=clinical.document_revisions.tenant_id
         AND d.facility_id=clinical.document_revisions.facility_id
         AND d.purpose_code=clinical.document_revisions.purpose_code
         AND d.id=clinical.document_revisions.document_id
    )
  );

CREATE POLICY clinical_revisions_scoped_insert ON clinical.document_revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND authored_by_issuer = current_setting('medflow.actor_issuer', true)
    AND authored_by_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY clinical_document_evidence_scoped_select ON clinical.document_evidence
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM clinical.documents d
       WHERE d.tenant_id=clinical.document_evidence.tenant_id
         AND d.facility_id=clinical.document_evidence.facility_id
         AND d.purpose_code=clinical.document_evidence.purpose_code
         AND d.id=clinical.document_evidence.document_id
    )
  );

CREATE POLICY clinical_document_evidence_scoped_insert ON clinical.document_evidence
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.amend'
    )
    AND attached_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attached_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1
        FROM workflow.task_evidence te
        JOIN workflow.tasks t
          ON t.tenant_id=te.tenant_id AND t.facility_id=te.facility_id
         AND t.purpose_code=te.purpose_code AND t.id=te.task_id
        JOIN workflow.instances wi
          ON wi.tenant_id=t.tenant_id AND wi.facility_id=t.facility_id
         AND wi.purpose_code=t.purpose_code AND wi.id=t.workflow_instance_id
       WHERE te.tenant_id=clinical.document_evidence.tenant_id
         AND te.facility_id=clinical.document_evidence.facility_id
         AND te.purpose_code=clinical.document_evidence.purpose_code
         AND te.id=clinical.document_evidence.task_evidence_id
         AND wi.patient_id=(SELECT d.patient_id FROM clinical.documents d
           WHERE d.tenant_id=clinical.document_evidence.tenant_id
             AND d.facility_id=clinical.document_evidence.facility_id
             AND d.purpose_code=clinical.document_evidence.purpose_code
             AND d.id=clinical.document_evidence.document_id)
         AND wi.encounter_id=(SELECT d.encounter_id FROM clinical.documents d
           WHERE d.tenant_id=clinical.document_evidence.tenant_id
             AND d.facility_id=clinical.document_evidence.facility_id
             AND d.purpose_code=clinical.document_evidence.purpose_code
             AND d.id=clinical.document_evidence.document_id)
    )
  );

CREATE POLICY clinical_reviews_scoped_select ON clinical.document_reviews
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM clinical.documents d
       WHERE d.tenant_id=clinical.document_reviews.tenant_id
         AND d.facility_id=clinical.document_reviews.facility_id
         AND d.purpose_code=clinical.document_reviews.purpose_code
         AND d.id=clinical.document_reviews.document_id
    )
  );

CREATE POLICY clinical_reviews_scoped_insert ON clinical.document_reviews
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.review'
    AND reviewer_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewer_subject = current_setting('medflow.actor_subject', true)
  );

CREATE POLICY clinical_signatures_scoped_select ON clinical.document_signatures
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND EXISTS (
      SELECT 1 FROM clinical.documents d
       WHERE d.tenant_id=clinical.document_signatures.tenant_id
         AND d.facility_id=clinical.document_signatures.facility_id
         AND d.purpose_code=clinical.document_signatures.purpose_code
         AND d.id=clinical.document_signatures.document_id
    )
  );

CREATE POLICY clinical_signatures_scoped_insert ON clinical.document_signatures
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.sign'
    AND signer_issuer = current_setting('medflow.actor_issuer', true)
    AND signer_subject = current_setting('medflow.actor_subject', true)
    AND verification_status = 'verified'
  );

CREATE OR REPLACE FUNCTION clinical.guard_document_update()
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
     OR NEW.title IS DISTINCT FROM OLD.title
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.synthetic_only IS DISTINCT FROM OLD.synthetic_only
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.updated_at < OLD.updated_at
     OR NEW.updated_by_issuer IS DISTINCT FROM actor_issuer
     OR NEW.updated_by_subject IS DISTINCT FROM actor_subject THEN
    RAISE EXCEPTION 'clinical document identity and history fields are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF permission = 'clinical.document.revise' THEN
    IF OLD.status NOT IN ('draft', 'changes_requested')
       OR NEW.status <> 'draft'
       OR NEW.current_revision_number <> OLD.current_revision_number + 1
       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
      RAISE EXCEPTION 'clinical document revision requires an editable draft state'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'clinical.document.submit' THEN
    IF OLD.status NOT IN ('draft', 'amended')
       OR NEW.status <> 'in_review'
       OR NEW.current_revision_number <> OLD.current_revision_number
       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at THEN
      RAISE EXCEPTION 'clinical document submission requires a current draft'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'clinical.document.review' THEN
    IF OLD.status <> 'in_review'
       OR NEW.status NOT IN ('approved', 'changes_requested')
       OR NEW.current_revision_number <> OLD.current_revision_number
       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
       OR NOT EXISTS (
         SELECT 1 FROM clinical.document_revisions r
         JOIN clinical.document_reviews rv
           ON rv.tenant_id=r.tenant_id AND rv.facility_id=r.facility_id
          AND rv.purpose_code=r.purpose_code AND rv.document_id=r.document_id
          AND rv.revision_number=r.revision_number
         WHERE r.tenant_id=OLD.tenant_id AND r.facility_id=OLD.facility_id
           AND r.purpose_code=OLD.purpose_code AND r.document_id=OLD.id
           AND r.revision_number=OLD.current_revision_number
           AND r.content_sha256=rv.reviewed_content_sha256
           AND rv.reviewer_issuer=actor_issuer AND rv.reviewer_subject=actor_subject
           AND ((rv.decision='approve' AND NEW.status='approved')
             OR (rv.decision='request_changes' AND NEW.status='changes_requested'))
       ) THEN
      RAISE EXCEPTION 'clinical document review requires an immutable decision for the current revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'clinical.document.sign' THEN
    IF OLD.status <> 'approved'
       OR NEW.status <> 'signed'
       OR NEW.current_revision_number <> OLD.current_revision_number
       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
       OR NOT EXISTS (
         SELECT 1 FROM clinical.document_revisions r
         JOIN clinical.document_signatures s
           ON s.tenant_id=r.tenant_id AND s.facility_id=r.facility_id
          AND s.purpose_code=r.purpose_code AND s.document_id=r.document_id
          AND s.revision_number=r.revision_number
         WHERE r.tenant_id=OLD.tenant_id AND r.facility_id=OLD.facility_id
           AND r.purpose_code=OLD.purpose_code AND r.document_id=OLD.id
           AND r.revision_number=OLD.current_revision_number
           AND r.content_sha256=s.signed_content_sha256
           AND r.evidence_manifest_sha256=s.evidence_manifest_sha256
           AND s.signer_issuer=actor_issuer AND s.signer_subject=actor_subject
           AND s.verification_status='verified'
       ) THEN
      RAISE EXCEPTION 'clinical document signing requires a verified attestation bound to the current revision'
        USING ERRCODE = '42501';
    END IF;
  ELSIF permission = 'clinical.document.amend' THEN
    IF OLD.status <> 'signed'
       OR NEW.status <> 'amended'
       OR NEW.current_revision_number <> OLD.current_revision_number + 1
       OR NEW.archived_at IS DISTINCT FROM OLD.archived_at
       OR NOT EXISTS (
         SELECT 1 FROM clinical.document_revisions r
         WHERE r.tenant_id=NEW.tenant_id AND r.facility_id=NEW.facility_id
           AND r.purpose_code=NEW.purpose_code AND r.document_id=NEW.id
           AND r.revision_number=NEW.current_revision_number
           AND r.supersedes_revision_number=OLD.current_revision_number
       )
       OR NOT EXISTS (
         SELECT 1 FROM clinical.document_signatures s
         WHERE s.tenant_id=OLD.tenant_id AND s.facility_id=OLD.facility_id
           AND s.purpose_code=OLD.purpose_code AND s.document_id=OLD.id
           AND s.revision_number=OLD.current_revision_number
           AND s.verification_status='verified'
       ) THEN
      RAISE EXCEPTION 'clinical document amendment must append a revision and preserve the prior signature'
        USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'clinical document update requires a specific permission'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER clinical_document_update_guard
  BEFORE UPDATE ON clinical.documents
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_document_update();

GRANT USAGE ON SCHEMA clinical TO medflow_app;
GRANT SELECT ON clinical.documents, clinical.document_revisions, clinical.document_evidence,
  clinical.document_reviews, clinical.document_signatures TO medflow_app;
GRANT INSERT ON clinical.documents, clinical.document_revisions, clinical.document_evidence,
  clinical.document_reviews, clinical.document_signatures TO medflow_app;
GRANT UPDATE (status, current_revision_number, record_version, updated_by_issuer,
  updated_by_subject, updated_at, archived_at) ON clinical.documents TO medflow_app;

-- Clinical-document operations may read only the task-evidence snapshot already scoped to the same patient.
CREATE POLICY clinical_document_task_evidence_scoped_select ON workflow.task_evidence
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.instance.read', 'workflow.task.read', 'workflow.task.claim',
      'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance',
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign',
      'clinical.document.amend'
    )
    AND EXISTS (
      SELECT 1
        FROM workflow.tasks AS t
        JOIN patient_administration.patient_access_scopes AS pas
          ON pas.tenant_id=t.tenant_id AND pas.patient_id=t.patient_id
         AND pas.facility_id=t.facility_id AND pas.purpose_code=t.purpose_code
       WHERE t.tenant_id=task_evidence.tenant_id
         AND t.facility_id=task_evidence.facility_id
         AND t.purpose_code=task_evidence.purpose_code
         AND t.id=task_evidence.task_id
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
         AND t.status = 'completed'
    )
  );

-- Add clinical-document append access without replacing policies owned by other domains.
CREATE POLICY outbox_append_clinical_document ON integration.outbox_events
  AS PERMISSIVE FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND aggregate_type = 'clinical_document'
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create','clinical.document.revise','clinical.document.submit',
      'clinical.document.review','clinical.document.sign','clinical.document.amend'
    )
    AND event_type LIKE 'com.medflow.clinical-document.%'
  );

-- Additional permissive policies grant clinical-document commands only the
-- completed workflow evidence associated with an actively scoped patient.
-- Existing PR #27 handoff/SLA policies remain intact and continue to apply.

CREATE POLICY clinical_document_patient_instance_select
  ON workflow.instances
  AS PERMISSIVE
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign',
      'clinical.document.amend'
    )
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = workflow.instances.tenant_id
         AND pas.patient_id = workflow.instances.patient_id
         AND pas.facility_id = workflow.instances.facility_id
         AND pas.purpose_code = workflow.instances.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_document_completed_task_select
  ON workflow.tasks
  AS PERMISSIVE
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign',
      'clinical.document.amend'
    )
    AND status = 'completed'
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = workflow.tasks.tenant_id
         AND pas.patient_id = workflow.tasks.patient_id
         AND pas.facility_id = workflow.tasks.facility_id
         AND pas.purpose_code = workflow.tasks.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

DROP POLICY IF EXISTS clinical_document_intake_import_select ON capture.intake_imports;
CREATE POLICY clinical_document_intake_import_select ON capture.intake_imports
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review',
      'capture.media.create', 'capture.media.read', 'capture.media.review',
      'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance',
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id=intake_imports.tenant_id
         AND pas.patient_id=intake_imports.patient_id
         AND pas.facility_id=intake_imports.facility_id
         AND pas.purpose_code=intake_imports.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

DROP POLICY IF EXISTS clinical_document_intake_candidate_select ON capture.intake_candidates;
CREATE POLICY clinical_document_intake_candidate_select ON capture.intake_candidates
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review',
      'workflow.task.update', 'workflow.stage.advance',
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
       WHERE i.tenant_id=intake_candidates.tenant_id
         AND i.facility_id=intake_candidates.facility_id
         AND i.id=intake_candidates.import_id
         AND i.purpose_code=current_setting('medflow.purpose_code', true)
    )
  );

DROP POLICY IF EXISTS clinical_document_media_objects_select ON capture.media_objects;
CREATE POLICY clinical_document_media_objects_select ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review',
      'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance',
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
       WHERE i.tenant_id=media_objects.tenant_id
         AND i.facility_id=media_objects.facility_id
         AND i.id=media_objects.import_id
         AND i.purpose_code=media_objects.purpose_code
    )
  );

DROP POLICY IF EXISTS clinical_document_identity_match_case_select
  ON patient_administration.identity_match_cases;
CREATE POLICY clinical_document_identity_match_case_select
  ON patient_administration.identity_match_cases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'patient.identity.match', 'patient.identity.adjudicate',
      'workflow.task.update', 'workflow.stage.advance',
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id=identity_match_cases.tenant_id
         AND pas.patient_id=identity_match_cases.patient_id
         AND pas.facility_id=identity_match_cases.facility_id
         AND pas.purpose_code=identity_match_cases.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

DROP POLICY IF EXISTS clinical_document_identity_match_decision_select
  ON patient_administration.identity_match_decisions;
CREATE POLICY clinical_document_identity_match_decision_select
  ON patient_administration.identity_match_decisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'patient.identity.match', 'patient.identity.adjudicate',
      'workflow.task.update', 'workflow.stage.advance',
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.read', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.identity_match_cases c
       WHERE c.tenant_id=identity_match_decisions.tenant_id
         AND c.id=identity_match_decisions.case_id
         AND c.facility_id=NULLIF(current_setting('medflow.facility_id', true), '')::uuid
         AND c.purpose_code=current_setting('medflow.purpose_code', true)
         AND EXISTS (
           SELECT 1 FROM patient_administration.patient_access_scopes pas
            WHERE pas.tenant_id=c.tenant_id AND pas.patient_id=c.patient_id
              AND pas.facility_id=c.facility_id AND pas.purpose_code=c.purpose_code
              AND (pas.expires_at IS NULL OR pas.expires_at > now())
         )
    )
  );



-- Re-state document update and append policies with patient-access scope and source-bound invariants.
DROP POLICY clinical_documents_scoped_update ON clinical.documents;
CREATE POLICY clinical_documents_scoped_update ON clinical.documents
  FOR UPDATE TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.revise', 'clinical.document.submit', 'clinical.document.review',
      'clinical.document.sign', 'clinical.document.amend'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id=clinical.documents.tenant_id
         AND pas.patient_id=clinical.documents.patient_id
         AND pas.facility_id=clinical.documents.facility_id
         AND pas.purpose_code=clinical.documents.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  )
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND updated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND updated_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id=clinical.documents.tenant_id
         AND pas.patient_id=clinical.documents.patient_id
         AND pas.facility_id=clinical.documents.facility_id
         AND pas.purpose_code=clinical.documents.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

DROP POLICY clinical_revisions_scoped_insert ON clinical.document_revisions;
CREATE POLICY clinical_revisions_scoped_insert ON clinical.document_revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND authored_by_issuer = current_setting('medflow.actor_issuer', true)
    AND authored_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM clinical.documents d
      JOIN patient_administration.patient_access_scopes pas
        ON pas.tenant_id=d.tenant_id AND pas.patient_id=d.patient_id
       AND pas.facility_id=d.facility_id AND pas.purpose_code=d.purpose_code
       AND (pas.expires_at IS NULL OR pas.expires_at > now())
      WHERE d.tenant_id=clinical.document_revisions.tenant_id
        AND d.facility_id=clinical.document_revisions.facility_id
        AND d.purpose_code=clinical.document_revisions.purpose_code
        AND d.id=clinical.document_revisions.document_id
    )
  );

DROP POLICY clinical_document_evidence_scoped_insert ON clinical.document_evidence;
CREATE POLICY clinical_document_evidence_scoped_insert ON clinical.document_evidence
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.document.create', 'clinical.document.revise', 'clinical.document.amend',
      'clinical.document.submit', 'clinical.document.review', 'clinical.document.sign'
    )
    AND attached_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attached_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1
        FROM clinical.documents d
        JOIN patient_administration.patient_access_scopes pas
          ON pas.tenant_id=d.tenant_id AND pas.patient_id=d.patient_id
         AND pas.facility_id=d.facility_id AND pas.purpose_code=d.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
        JOIN workflow.task_evidence te
          ON te.tenant_id=d.tenant_id AND te.facility_id=d.facility_id
         AND te.purpose_code=d.purpose_code AND te.id=clinical.document_evidence.task_evidence_id
        JOIN workflow.tasks t
          ON t.tenant_id=te.tenant_id AND t.facility_id=te.facility_id
         AND t.purpose_code=te.purpose_code AND t.id=te.task_id
        JOIN workflow.instances wi
          ON wi.tenant_id=t.tenant_id AND wi.facility_id=t.facility_id
         AND wi.purpose_code=t.purpose_code AND wi.id=t.workflow_instance_id
       WHERE d.tenant_id=clinical.document_evidence.tenant_id
         AND d.facility_id=clinical.document_evidence.facility_id
         AND d.purpose_code=clinical.document_evidence.purpose_code
         AND d.id=clinical.document_evidence.document_id
         AND d.id=clinical.document_evidence.document_id
         AND t.status='completed'
         AND wi.patient_id=d.patient_id
         AND wi.encounter_id=d.encounter_id
         AND te.evidence_ref=clinical.document_evidence.evidence_ref
         AND te.source_sha256=clinical.document_evidence.source_sha256
         AND te.source_version=clinical.document_evidence.source_version
    )
  );

DROP POLICY clinical_reviews_scoped_insert ON clinical.document_reviews;
CREATE POLICY clinical_reviews_scoped_insert ON clinical.document_reviews
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.review'
    AND reviewer_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewer_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1
        FROM clinical.documents d
        JOIN clinical.document_revisions r
          ON r.tenant_id=d.tenant_id AND r.facility_id=d.facility_id
         AND r.purpose_code=d.purpose_code AND r.document_id=d.id
        JOIN patient_administration.patient_access_scopes pas
          ON pas.tenant_id=d.tenant_id AND pas.patient_id=d.patient_id
         AND pas.facility_id=d.facility_id AND pas.purpose_code=d.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
       WHERE d.tenant_id=clinical.document_reviews.tenant_id
         AND d.facility_id=clinical.document_reviews.facility_id
         AND d.purpose_code=clinical.document_reviews.purpose_code
         AND d.id=clinical.document_reviews.document_id
         AND r.revision_number=clinical.document_reviews.revision_number
         AND r.content_sha256=clinical.document_reviews.reviewed_content_sha256
         AND (r.authored_by_issuer <> reviewer_issuer OR r.authored_by_subject <> reviewer_subject)
    )
  );

DROP POLICY clinical_signatures_scoped_insert ON clinical.document_signatures;
CREATE POLICY clinical_signatures_scoped_insert ON clinical.document_signatures
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.document.sign'
    AND signer_issuer = current_setting('medflow.actor_issuer', true)
    AND signer_subject = current_setting('medflow.actor_subject', true)
    AND verification_status = 'verified'
    AND EXISTS (
      SELECT 1
        FROM clinical.documents d
        JOIN clinical.document_revisions r
          ON r.tenant_id=d.tenant_id AND r.facility_id=d.facility_id
         AND r.purpose_code=d.purpose_code AND r.document_id=d.id
        JOIN clinical.document_reviews rv
          ON rv.tenant_id=r.tenant_id AND rv.facility_id=r.facility_id
         AND rv.purpose_code=r.purpose_code AND rv.document_id=r.document_id
         AND rv.revision_number=r.revision_number
        JOIN patient_administration.patient_access_scopes pas
          ON pas.tenant_id=d.tenant_id AND pas.patient_id=d.patient_id
         AND pas.facility_id=d.facility_id AND pas.purpose_code=d.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
       WHERE d.tenant_id=clinical.document_signatures.tenant_id
         AND d.facility_id=clinical.document_signatures.facility_id
         AND d.purpose_code=clinical.document_signatures.purpose_code
         AND d.id=clinical.document_signatures.document_id
         AND r.revision_number=clinical.document_signatures.revision_number
         AND r.content_sha256=clinical.document_signatures.signed_content_sha256
         AND r.evidence_manifest_sha256=clinical.document_signatures.evidence_manifest_sha256
         AND rv.decision='approve'
         AND rv.reviewed_content_sha256=r.content_sha256
    )
  );
