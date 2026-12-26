-- MEDFLOW migration 0054: versioned institutional authority sources and human verification.
-- No legal/clinical sources are seeded. A source is usable only after institution-specific verification and activation.
-- SHA-256 records the exact document bytes attested by the verifier; it is not a substitute for legal review.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code = ANY (ARRAY[
    'patient.read',
    'patient.create',
    'encounter.read',
    'encounter.create',
    'encounter.update',
    'bed.read',
    'bed.assign',
    'patient.identity.match',
    'patient.identity.adjudicate',
    'patient.care_team.read',
    'patient.care_team.assign',
    'patient.care_team.approve',
    'patient.care_team.end',
    'patient.care_team.initial_intake',
    'capture.import.create',
    'capture.import.read',
    'capture.import.review',
    'capture.media.create',
    'capture.media.read',
    'capture.media.review',
    'capture.media.delete',
    'capture.media.reconcile',
    'capture.media.retention',
    'workflow.definition.read',
    'workflow.instance.start',
    'workflow.instance.read',
    'workflow.task.read',
    'workflow.task.claim',
    'workflow.task.update',
    'workflow.task.escalate',
    'workflow.stage.advance',
    'workflow.handoff.create',
    'workflow.handoff.read',
    'workflow.handoff.respond',
    'workflow.handoff.cancel',
    'workflow.sla.process',
    'organization.profile.read',
    'organization.profile.create',
    'organization.profile.revise',
    'organization.profile.approve',
    'organization.profile.activate',
    'organization.commissioning.read',
    'organization.services.read',
    'organization.services.create',
    'organization.services.approve',
    'organization.services.activate',
    'workforce.self.read',
    'workforce.assignment.read',
    'workforce.assignment.create',
    'workforce.assignment.approve',
    'workforce.assignment.suspend',
    'workforce.lifecycle.read',
    'workforce.lifecycle.review',
    'workforce.lifecycle.reinstate',
    'piset.read',
    'piset.aggregate.import',
    'piset.alert.review',
    'operations.maintenance.asset.read',
    'operations.maintenance.asset.create',
    'operations.maintenance.request.read',
    'operations.maintenance.request.create',
    'operations.maintenance.request.verify',
    'operations.supply.catalog.read',
    'operations.supply.catalog.create',
    'operations.supply.requisition.read',
    'operations.supply.requisition.create',
    'operations.supply.requisition.decide',
    'integration.partner.sandbox.read',
    'integration.partner.sandbox.manage',
    'integration.partner.sandbox.capacity.manage',
    'integration.partner.sandbox.process',
    'clinical.intelligence.assessment.read',
    'clinical.intelligence.assessment.create',
    'clinical.intelligence.hypothesis.feedback.read',
    'clinical.intelligence.hypothesis.feedback',
    'clinical.outcome.read',
    'clinical.outcome.reconcile',
    'clinical.outcome.adjudication.read',
    'clinical.outcome.adjudicate',
    'clinical.learning.authorization.read',
    'clinical.learning.authorization.manage',
    'clinical.learning.eligibility.read',
    'clinical.learning.eligibility.evaluate',
    'clinical.document.create',
    'clinical.document.read',
    'clinical.document.revise',
    'clinical.document.submit',
    'clinical.document.review',
    'clinical.document.sign',
    'clinical.document.amend',
    'clinical.configuration.read',
    'clinical.configuration.create',
    'clinical.configuration.revise',
    'clinical.configuration.approve',
    'clinical.configuration.activate',
    'clinical.configuration.source.read',
    'clinical.configuration.source.create',
    'clinical.configuration.source.revise',
    'clinical.configuration.source.verify',
    'clinical.configuration.source.activate',
    'clinical.configuration.source.suspend'
  ]::text[]));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type = ANY (ARRAY[
    'patient.create',
    'encounter.create',
    'encounter.update',
    'bed.assign',
    'patient.identity.match',
    'patient.identity.adjudicate',
    'capture.import.create',
    'capture.import.review',
    'capture.media.create',
    'capture.media.review',
    'capture.media.delete',
    'capture.media.retention',
    'workflow.instance.start',
    'workflow.task.claim',
    'workflow.task.update',
    'workflow.task.escalate',
    'workflow.stage.advance',
    'workflow.handoff.create',
    'workflow.handoff.respond',
    'workflow.handoff.cancel',
    'organization.services.create',
    'organization.services.approve',
    'organization.services.activate',
    'workforce.assignment.create',
    'workforce.assignment.approve',
    'workforce.assignment.suspend',
    'patient.care_team.assign',
    'patient.care_team.approve',
    'patient.care_team.end',
    'operations.maintenance.asset.create',
    'operations.maintenance.request.create',
    'operations.maintenance.request.verify',
    'operations.supply.catalog.create',
    'operations.supply.requisition.create',
    'operations.supply.requisition.decide',
    'clinical.intelligence.assessment.create',
    'clinical.intelligence.hypothesis.feedback',
    'clinical.outcome.reconcile',
    'clinical.outcome.adjudicate',
    'clinical.learning.authorization.manage',
    'clinical.learning.eligibility.evaluate',
    'clinical.document.create',
    'clinical.document.revise',
    'clinical.document.submit',
    'clinical.document.review',
    'clinical.document.sign',
    'clinical.document.amend',
    'clinical.configuration.create',
    'clinical.configuration.revise',
    'clinical.configuration.approve',
    'clinical.configuration.activate',
    'clinical.configuration.source.create',
    'clinical.configuration.source.revise',
    'clinical.configuration.source.verify',
    'clinical.configuration.source.activate',
    'clinical.configuration.source.suspend'
  ]::text[]));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type = ANY (ARRAY[
    'patient',
    'encounter',
    'authorization',
    'bed',
    'bed_assignment',
    'capture_import',
    'capture_media_object',
    'identity_match_case',
    'workflow_definition',
    'workflow_instance',
    'workflow_task',
    'workflow_stage_transition',
    'workflow_safety_evaluation',
    'workflow_task_evidence',
    'workflow_handoff',
    'workflow_task_sla_event',
    'institution_profile',
    'commissioning_preflight',
    'piset_import_batch',
    'piset_alert',
    'piset_operational_capacity',
    'maintenance_asset',
    'maintenance_request',
    'supply_catalog_item',
    'supply_requisition',
    'hospital_service',
    'workforce_assignment',
    'workforce_lifecycle_profile',
    'workforce_access_block',
    'workforce_identity_link',
    'patient_care_team_assignment',
    'partner_connector',
    'partner_connector_target',
    'partner_poll_job',
    'partner_shadow_observation',
    'partner_worker_capacity_policy',
    'clinical_assessment_snapshot',
    'clinical_hypothesis_feedback',
    'clinical_outcome_reconciliation',
    'clinical_diagnostic_adjudication',
    'clinical_learning_authorization',
    'clinical_learning_eligibility',
    'clinical_document',
    'clinical_document_revision',
    'clinical_document_evidence',
    'clinical_document_review',
    'clinical_document_signature',
    'clinical_document_configuration',
    'clinical_document_configuration_revision',
    'clinical_document_authority_source',
    'clinical_document_authority_source_revision'
  ]::text[]));

CREATE TABLE clinical.document_authority_sources (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment','quality','research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_code text NOT NULL CHECK (source_code ~ '^[a-z0-9][a-z0-9._-]{2,95}$'),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  active_version integer,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  UNIQUE (tenant_id,facility_id,purpose_code,source_code),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (active_version IS NULL OR active_version BETWEEN 1 AND current_version)
);

CREATE TABLE clinical.document_authority_source_revisions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment','quality','research')),
  source_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  source_type text NOT NULL CHECK (source_type IN (
    'law','regulation','official_standard','institutional_policy','clinical_guideline',
    'quality_recommendation','technical_standard'
  )),
  jurisdiction text NOT NULL CHECK (jurisdiction IN ('federal','state','municipal','institutional','professional')),
  source_identifier text NOT NULL CHECK (length(source_identifier) BETWEEN 2 AND 180),
  title text NOT NULL CHECK (length(title) BETWEEN 4 AND 300),
  issuing_authority text NOT NULL CHECK (length(issuing_authority) BETWEEN 2 AND 180),
  official_uri text NOT NULL CHECK (official_uri LIKE 'https://%'),
  document_register_ref text NOT NULL CHECK (document_register_ref ~ '^urn:medflow:[a-z0-9][a-z0-9:._/-]{2,190}$'),
  source_document_sha256 text NOT NULL CHECK (source_document_sha256 ~ '^[a-f0-9]{64}$'),
  publication_date date NOT NULL,
  effective_from timestamptz NOT NULL,
  effective_until timestamptz,
  default_locator text CHECK (default_locator IS NULL OR length(default_locator) <= 180),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','verified','active','superseded','suspended','withdrawn')),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  verification_method text CHECK (verification_method IS NULL OR verification_method IN (
    'official_registry','official_gazette','institutional_document_register','signed_institutional_copy'
  )),
  verification_evidence_ref text CHECK (verification_evidence_ref IS NULL OR
    verification_evidence_ref ~ '^urn:medflow:[a-z0-9][a-z0-9:._/-]{2,190}$'),
  verification_note text CHECK (verification_note IS NULL OR length(verification_note) BETWEEN 12 AND 2000),
  verified_by_issuer text,
  verified_by_subject text,
  verified_at timestamptz,
  activated_by_issuer text,
  activated_by_subject text,
  activated_at timestamptz,
  suspension_reason text CHECK (suspension_reason IS NULL OR length(suspension_reason) BETWEEN 3 AND 500),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,source_id,version),
  UNIQUE (tenant_id,facility_id,purpose_code,source_id,version),
  FOREIGN KEY (tenant_id,facility_id,source_id)
    REFERENCES clinical.document_authority_sources(tenant_id,facility_id,id),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (verified_by_issuer,verified_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (activated_by_issuer,activated_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (effective_until IS NULL OR effective_until > effective_from),
  CHECK (
    (source_type IN ('law','regulation','official_standard') AND jurisdiction IN ('federal','state','municipal'))
    OR (source_type='institutional_policy' AND jurisdiction='institutional')
    OR (source_type='clinical_guideline' AND jurisdiction IN ('institutional','professional'))
    OR source_type IN ('quality_recommendation','technical_standard')
  ),
  CHECK (
    (status='draft' AND verification_method IS NULL AND verification_evidence_ref IS NULL
      AND verification_note IS NULL AND verified_by_issuer IS NULL AND verified_by_subject IS NULL
      AND verified_at IS NULL AND activated_by_issuer IS NULL AND activated_by_subject IS NULL
      AND activated_at IS NULL AND suspension_reason IS NULL)
    OR
    (status='verified' AND verification_method IS NOT NULL AND verification_evidence_ref IS NOT NULL
      AND verification_note IS NOT NULL AND verified_by_issuer IS NOT NULL AND verified_by_subject IS NOT NULL
      AND verified_at IS NOT NULL AND activated_by_issuer IS NULL AND activated_by_subject IS NULL
      AND activated_at IS NULL AND suspension_reason IS NULL)
    OR
    (status IN ('active','superseded') AND verification_method IS NOT NULL
      AND verification_evidence_ref IS NOT NULL AND verification_note IS NOT NULL
      AND verified_by_issuer IS NOT NULL AND verified_by_subject IS NOT NULL AND verified_at IS NOT NULL
      AND activated_by_issuer IS NOT NULL AND activated_by_subject IS NOT NULL AND activated_at IS NOT NULL
      AND suspension_reason IS NULL)
    OR
    (status IN ('suspended','withdrawn') AND verification_method IS NOT NULL
      AND verification_evidence_ref IS NOT NULL AND verification_note IS NOT NULL
      AND verified_by_issuer IS NOT NULL AND verified_by_subject IS NOT NULL AND verified_at IS NOT NULL
      AND activated_by_issuer IS NOT NULL AND activated_by_subject IS NOT NULL AND activated_at IS NOT NULL
      AND suspension_reason IS NOT NULL)
  )
);

CREATE UNIQUE INDEX clinical_authority_source_one_draft
  ON clinical.document_authority_source_revisions(tenant_id,facility_id,source_id)
  WHERE status='draft';
CREATE UNIQUE INDEX clinical_authority_source_one_active
  ON clinical.document_authority_source_revisions(tenant_id,facility_id,source_id)
  WHERE status='active';
CREATE INDEX clinical_authority_source_lookup
  ON clinical.document_authority_sources(tenant_id,facility_id,purpose_code,source_code);
CREATE INDEX clinical_authority_source_revision_status
  ON clinical.document_authority_source_revisions(tenant_id,facility_id,source_id,status,effective_from,effective_until);

ALTER TABLE clinical.document_authority_sources
  ADD CONSTRAINT clinical_document_authority_sources_active_revision_fk
  FOREIGN KEY (tenant_id,facility_id,id,active_version)
  REFERENCES clinical.document_authority_source_revisions(tenant_id,facility_id,source_id,version)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE clinical.document_authority_source_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment','quality','research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL,
  version integer NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('draft','verified','active','superseded','suspended','withdrawn')),
  to_status text NOT NULL CHECK (to_status IN ('draft','verified','active','superseded','suspended','withdrawn')),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN (
    'source_registered','source_revision_created','source_independently_verified',
    'source_activated','previous_source_version_superseded','source_suspended','source_withdrawn'
  )),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,facility_id,source_id,version)
    REFERENCES clinical.document_authority_source_revisions(tenant_id,facility_id,source_id,version),
  FOREIGN KEY (actor_issuer,actor_subject) REFERENCES identity.principals(issuer,subject)
);

CREATE OR REPLACE FUNCTION clinical.guard_authority_source_parent()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, clinical
AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'clinical authority source identity cannot be deleted';
  END IF;
  IF ROW(
    NEW.tenant_id,NEW.facility_id,NEW.purpose_code,NEW.id,NEW.source_code,
    NEW.created_by_issuer,NEW.created_by_subject,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.tenant_id,OLD.facility_id,OLD.purpose_code,OLD.id,OLD.source_code,
    OLD.created_by_issuer,OLD.created_by_subject,OLD.created_at
  ) THEN
    RAISE EXCEPTION 'clinical authority source identity and scope are immutable';
  END IF;
  IF current_setting('medflow.permission_code',true)='clinical.configuration.source.revise'
     AND NEW.current_version=OLD.current_version+1
     AND NEW.active_version IS NOT DISTINCT FROM OLD.active_version
     AND EXISTS (
       SELECT 1 FROM clinical.document_authority_source_revisions r
        WHERE r.tenant_id=OLD.tenant_id AND r.facility_id=OLD.facility_id
          AND r.purpose_code=OLD.purpose_code AND r.source_id=OLD.id
          AND r.version=NEW.current_version AND r.status='draft'
          AND r.created_by_issuer=current_setting('medflow.actor_issuer',true)
          AND r.created_by_subject=current_setting('medflow.actor_subject',true)
     ) THEN
    RETURN NEW;
  END IF;
  IF current_setting('medflow.permission_code',true)='clinical.configuration.source.activate'
     AND NEW.current_version=OLD.current_version
     AND NEW.active_version=NEW.current_version
     AND EXISTS (
       SELECT 1 FROM clinical.document_authority_source_revisions r
        WHERE r.tenant_id=OLD.tenant_id AND r.facility_id=OLD.facility_id
          AND r.purpose_code=OLD.purpose_code AND r.source_id=OLD.id
          AND r.version=NEW.active_version AND r.status='active'
          AND r.activated_by_issuer=current_setting('medflow.actor_issuer',true)
          AND r.activated_by_subject=current_setting('medflow.actor_subject',true)
     ) THEN
    RETURN NEW;
  END IF;
  IF current_setting('medflow.permission_code',true)='clinical.configuration.source.suspend'
     AND NEW.current_version=OLD.current_version
     AND OLD.active_version IS NOT NULL
     AND NEW.active_version IS NULL
     AND EXISTS (
       SELECT 1 FROM clinical.document_authority_source_revisions r
        WHERE r.tenant_id=OLD.tenant_id AND r.facility_id=OLD.facility_id
          AND r.purpose_code=OLD.purpose_code AND r.source_id=OLD.id
          AND r.version=OLD.active_version AND r.status IN ('suspended','withdrawn')
     ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invalid clinical authority source pointer transition';
END;
$$;

CREATE TRIGGER clinical_authority_source_parent_guard
  BEFORE UPDATE OR DELETE ON clinical.document_authority_sources
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_authority_source_parent();

CREATE OR REPLACE FUNCTION clinical.guard_authority_source_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, clinical
AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'clinical authority source revisions are immutable and cannot be deleted';
  END IF;
  IF ROW(
    NEW.tenant_id,NEW.facility_id,NEW.purpose_code,NEW.source_id,NEW.version,
    NEW.source_type,NEW.jurisdiction,NEW.source_identifier,NEW.title,NEW.issuing_authority,
    NEW.official_uri,NEW.document_register_ref,NEW.source_document_sha256,NEW.publication_date,
    NEW.effective_from,NEW.effective_until,NEW.default_locator,NEW.created_by_issuer,
    NEW.created_by_subject,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.tenant_id,OLD.facility_id,OLD.purpose_code,OLD.source_id,OLD.version,
    OLD.source_type,OLD.jurisdiction,OLD.source_identifier,OLD.title,OLD.issuing_authority,
    OLD.official_uri,OLD.document_register_ref,OLD.source_document_sha256,OLD.publication_date,
    OLD.effective_from,OLD.effective_until,OLD.default_locator,OLD.created_by_issuer,
    OLD.created_by_subject,OLD.created_at
  ) THEN
    RAISE EXCEPTION 'authority source document identity, hash and scope are immutable';
  END IF;
  IF OLD.status<>'draft' AND ROW(
    NEW.verification_method,NEW.verification_evidence_ref,NEW.verification_note,
    NEW.verified_by_issuer,NEW.verified_by_subject,NEW.verified_at
  ) IS DISTINCT FROM ROW(
    OLD.verification_method,OLD.verification_evidence_ref,OLD.verification_note,
    OLD.verified_by_issuer,OLD.verified_by_subject,OLD.verified_at
  ) THEN
    RAISE EXCEPTION 'authority source verification evidence is immutable after verification';
  END IF;
  IF NOT (
    (OLD.status='draft' AND NEW.status='verified'
      AND (NEW.created_by_issuer<>current_setting('medflow.actor_issuer',true)
        OR NEW.created_by_subject<>current_setting('medflow.actor_subject',true))
      AND NEW.verified_by_issuer=current_setting('medflow.actor_issuer',true)
      AND NEW.verified_by_subject=current_setting('medflow.actor_subject',true)
      AND NEW.verified_at IS NOT NULL)
    OR
    (OLD.status='verified' AND NEW.status='active'
      AND NEW.verified_by_issuer=OLD.verified_by_issuer AND NEW.verified_by_subject=OLD.verified_by_subject
      AND NEW.verified_at=OLD.verified_at
      AND NEW.activated_by_issuer=current_setting('medflow.actor_issuer',true)
      AND NEW.activated_by_subject=current_setting('medflow.actor_subject',true)
      AND NEW.activated_at IS NOT NULL)
    OR
    (OLD.status='active' AND NEW.status='superseded'
      AND NEW.verified_by_issuer=OLD.verified_by_issuer AND NEW.verified_by_subject=OLD.verified_by_subject
      AND NEW.verified_at=OLD.verified_at
      AND NEW.activated_by_issuer=OLD.activated_by_issuer AND NEW.activated_by_subject=OLD.activated_by_subject
      AND NEW.activated_at=OLD.activated_at)
    OR
    (OLD.status='active' AND NEW.status IN ('suspended','withdrawn')
      AND NEW.verified_by_issuer=OLD.verified_by_issuer AND NEW.verified_by_subject=OLD.verified_by_subject
      AND NEW.verified_at=OLD.verified_at
      AND NEW.activated_by_issuer=OLD.activated_by_issuer AND NEW.activated_by_subject=OLD.activated_by_subject
      AND NEW.activated_at=OLD.activated_at
      AND NEW.suspension_reason IS NOT NULL)
  ) THEN
    RAISE EXCEPTION 'invalid clinical authority source lifecycle transition';
  END IF;
  IF NEW.record_version<>OLD.record_version+1 THEN
    RAISE EXCEPTION 'authority source record_version must advance by one';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clinical_authority_source_revision_immutable
  BEFORE UPDATE OR DELETE ON clinical.document_authority_source_revisions
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_authority_source_revision();

CREATE OR REPLACE FUNCTION clinical.guard_authority_source_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, clinical
AS $$
BEGIN
  RAISE EXCEPTION 'clinical authority source transition history is append-only';
END;
$$;

CREATE TRIGGER clinical_authority_source_transition_immutable
  BEFORE UPDATE OR DELETE ON clinical.document_authority_source_transitions
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_authority_source_transition();

ALTER TABLE clinical.document_configuration_revisions
  ADD COLUMN authority_source_id uuid,
  ADD COLUMN authority_source_version integer,
  ADD COLUMN authority_locator text;
ALTER TABLE clinical.document_configuration_revisions
  ADD CONSTRAINT clinical_document_configuration_authority_source_fk
  FOREIGN KEY (tenant_id,facility_id,purpose_code,authority_source_id,authority_source_version)
  REFERENCES clinical.document_authority_source_revisions(tenant_id,facility_id,purpose_code,source_id,version);
CREATE OR REPLACE FUNCTION clinical.guard_document_configuration_revision()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, clinical
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'clinical configuration revisions are immutable and cannot be deleted';
  END IF;
  IF ROW(
    NEW.tenant_id,NEW.facility_id,NEW.purpose_code,NEW.configuration_id,NEW.version,
    NEW.schema_version,NEW.content,NEW.content_sha256,NEW.authority_class,NEW.authority_reference,
    NEW.source_title,NEW.issuing_body,NEW.source_uri,NEW.effective_from,NEW.effective_until,
    NEW.created_by_issuer,NEW.created_by_subject,NEW.created_at,
    NEW.authority_source_id,NEW.authority_source_version,NEW.authority_locator
  ) IS DISTINCT FROM ROW(
    OLD.tenant_id,OLD.facility_id,OLD.purpose_code,OLD.configuration_id,OLD.version,
    OLD.schema_version,OLD.content,OLD.content_sha256,OLD.authority_class,OLD.authority_reference,
    OLD.source_title,OLD.issuing_body,OLD.source_uri,OLD.effective_from,OLD.effective_until,
    OLD.created_by_issuer,OLD.created_by_subject,OLD.created_at,
    OLD.authority_source_id,OLD.authority_source_version,OLD.authority_locator
  ) THEN
    RAISE EXCEPTION 'clinical configuration revision content and scope are immutable';
  END IF;
  IF NOT (
    (OLD.status='draft' AND NEW.status='approved'
      AND NEW.approved_by_issuer=current_setting('medflow.actor_issuer',true)
      AND NEW.approved_by_subject=current_setting('medflow.actor_subject',true)
      AND NEW.approved_at IS NOT NULL
      AND NEW.activated_by_issuer IS NULL AND NEW.activated_by_subject IS NULL AND NEW.activated_at IS NULL)
    OR
    (OLD.status='approved' AND NEW.status='active'
      AND NEW.approved_by_issuer=OLD.approved_by_issuer AND NEW.approved_by_subject=OLD.approved_by_subject
      AND NEW.approved_at=OLD.approved_at
      AND NEW.activated_by_issuer=current_setting('medflow.actor_issuer',true)
      AND NEW.activated_by_subject=current_setting('medflow.actor_subject',true)
      AND NEW.activated_at IS NOT NULL)
    OR
    (OLD.status='active' AND NEW.status='superseded'
      AND NEW.approved_by_issuer=OLD.approved_by_issuer AND NEW.approved_by_subject=OLD.approved_by_subject
      AND NEW.approved_at=OLD.approved_at
      AND NEW.activated_by_issuer=OLD.activated_by_issuer AND NEW.activated_by_subject=OLD.activated_by_subject
      AND NEW.activated_at=OLD.activated_at)
  ) THEN
    RAISE EXCEPTION 'invalid clinical configuration revision state transition';
  END IF;
  IF NEW.record_version <> OLD.record_version + 1 THEN
    RAISE EXCEPTION 'clinical configuration revision record_version must advance by one';
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE clinical.document_configuration_revisions
  ADD CONSTRAINT clinical_document_configuration_authority_source_pair_check
  CHECK (
    (schema_version='medflow.clinical-document-template.v1'
      AND authority_source_id IS NULL AND authority_source_version IS NULL AND authority_locator IS NULL)
    OR
    (schema_version='medflow.clinical-document-policy.v1'
      AND ((authority_source_id IS NULL AND authority_source_version IS NULL)
        OR (authority_source_id IS NOT NULL AND authority_source_version IS NOT NULL
          AND authority_source_version>=1 AND authority_locator IS NOT NULL
          AND length(authority_locator) BETWEEN 1 AND 180)))
  );

ALTER TABLE clinical.document_authority_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_authority_sources FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_authority_source_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_authority_source_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_authority_source_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_authority_source_transitions FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_authority_source_select ON clinical.document_authority_sources
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN (
      'clinical.configuration.source.read','clinical.configuration.source.create',
      'clinical.configuration.source.revise','clinical.configuration.source.verify',
      'clinical.configuration.source.activate','clinical.configuration.source.suspend',
      'clinical.configuration.create','clinical.configuration.revise',
      'clinical.configuration.approve','clinical.configuration.activate',
      'clinical.document.create','clinical.document.revise','clinical.document.amend'
    )
  );

CREATE POLICY clinical_authority_source_insert ON clinical.document_authority_sources
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='clinical.configuration.source.create'
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND current_version=1 AND active_version IS NULL
  );

CREATE POLICY clinical_authority_source_update ON clinical.document_authority_sources
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN (
      'clinical.configuration.source.revise','clinical.configuration.source.verify',
      'clinical.configuration.source.activate','clinical.configuration.source.suspend'
    )
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
  );

CREATE POLICY clinical_authority_source_revision_select ON clinical.document_authority_source_revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND EXISTS (
      SELECT 1 FROM clinical.document_authority_sources s
      WHERE s.tenant_id=clinical.document_authority_source_revisions.tenant_id
        AND s.facility_id=clinical.document_authority_source_revisions.facility_id
        AND s.id=clinical.document_authority_source_revisions.source_id
    )
  );

CREATE POLICY clinical_authority_source_revision_insert ON clinical.document_authority_source_revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN (
      'clinical.configuration.source.create','clinical.configuration.source.revise'
    )
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND status='draft' AND record_version=1
    AND EXISTS (
      SELECT 1 FROM clinical.document_authority_sources s
      WHERE s.tenant_id=clinical.document_authority_source_revisions.tenant_id
        AND s.facility_id=clinical.document_authority_source_revisions.facility_id
        AND s.id=clinical.document_authority_source_revisions.source_id
    )
  );

CREATE POLICY clinical_authority_source_revision_verify ON clinical.document_authority_source_revisions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='clinical.configuration.source.verify'
    AND status='draft'
    AND (created_by_issuer<>current_setting('medflow.actor_issuer',true)
      OR created_by_subject<>current_setting('medflow.actor_subject',true))
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND status='verified'
    AND verified_by_issuer=current_setting('medflow.actor_issuer',true)
    AND verified_by_subject=current_setting('medflow.actor_subject',true)
  );

CREATE POLICY clinical_authority_source_revision_activate ON clinical.document_authority_source_revisions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='clinical.configuration.source.activate'
    AND status IN ('verified','active')
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND status IN ('active','superseded')
  );

CREATE POLICY clinical_authority_source_revision_suspend ON clinical.document_authority_source_revisions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='clinical.configuration.source.suspend'
    AND status='active'
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND status IN ('suspended','withdrawn')
  );

CREATE POLICY clinical_authority_source_transition_select ON clinical.document_authority_source_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND EXISTS (
      SELECT 1 FROM clinical.document_authority_sources s
      WHERE s.tenant_id=clinical.document_authority_source_transitions.tenant_id
        AND s.facility_id=clinical.document_authority_source_transitions.facility_id
        AND s.id=clinical.document_authority_source_transitions.source_id
    )
  );

CREATE POLICY clinical_authority_source_transition_insert ON clinical.document_authority_source_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN (
      'clinical.configuration.source.create','clinical.configuration.source.revise',
      'clinical.configuration.source.verify','clinical.configuration.source.activate',
      'clinical.configuration.source.suspend'
    )
    AND actor_issuer=current_setting('medflow.actor_issuer',true)
    AND actor_subject=current_setting('medflow.actor_subject',true)
  );

CREATE POLICY clinical_document_configuration_revision_source_select ON clinical.document_configuration_revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND (authority_source_id IS NULL OR EXISTS (
      SELECT 1 FROM clinical.document_authority_source_revisions r
      WHERE r.tenant_id=clinical.document_configuration_revisions.tenant_id
        AND r.facility_id=clinical.document_configuration_revisions.facility_id
        AND r.purpose_code=clinical.document_configuration_revisions.purpose_code
        AND r.source_id=clinical.document_configuration_revisions.authority_source_id
        AND r.version=clinical.document_configuration_revisions.authority_source_version
    ))
  );

GRANT SELECT,INSERT,UPDATE ON clinical.document_authority_sources TO medflow_app;
GRANT SELECT,INSERT,UPDATE ON clinical.document_authority_source_revisions TO medflow_app;
GRANT SELECT,INSERT ON clinical.document_authority_source_transitions TO medflow_app;
REVOKE DELETE ON clinical.document_authority_sources,clinical.document_authority_source_revisions,clinical.document_authority_source_transitions FROM medflow_app;
