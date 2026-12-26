-- MEDFLOW migration 0053: governed, context-resolved clinical document templates and policies.
-- No defaults are seeded: each institution must create, independently approve and activate its own artifacts.
-- Policy content is a versioned human-governance reference; this migration does not execute clinical rules.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code = ANY (ARRAY[
    'patient.read','patient.create','encounter.read','encounter.create','encounter.update','bed.read','bed.assign',
    'patient.identity.match','patient.identity.adjudicate','patient.care_team.read','patient.care_team.assign',
    'patient.care_team.approve','patient.care_team.end','patient.care_team.initial_intake',
    'capture.import.create','capture.import.read','capture.import.review','capture.media.create','capture.media.read',
    'capture.media.review','capture.media.delete','capture.media.reconcile','capture.media.retention',
    'workflow.definition.read','workflow.instance.start','workflow.instance.read','workflow.task.read',
    'workflow.task.claim','workflow.task.update','workflow.task.escalate','workflow.stage.advance',
    'workflow.handoff.create','workflow.handoff.read','workflow.handoff.respond','workflow.handoff.cancel','workflow.sla.process',
    'organization.profile.read','organization.profile.create','organization.profile.revise','organization.profile.approve',
    'organization.profile.activate','organization.commissioning.read','organization.services.read',
    'organization.services.create','organization.services.approve','organization.services.activate',
    'workforce.self.read','workforce.assignment.read','workforce.assignment.create','workforce.assignment.approve',
    'workforce.assignment.suspend','workforce.lifecycle.read','workforce.lifecycle.review','workforce.lifecycle.reinstate',
    'piset.read','piset.aggregate.import','piset.alert.review',
    'operations.maintenance.asset.read','operations.maintenance.asset.create','operations.maintenance.request.read',
    'operations.maintenance.request.create','operations.maintenance.request.verify','operations.supply.catalog.read',
    'operations.supply.catalog.create','operations.supply.requisition.read','operations.supply.requisition.create',
    'operations.supply.requisition.decide','integration.partner.sandbox.read','integration.partner.sandbox.manage',
    'integration.partner.sandbox.capacity.manage','integration.partner.sandbox.process',
    'clinical.intelligence.assessment.read','clinical.intelligence.assessment.create',
    'clinical.intelligence.hypothesis.feedback.read','clinical.intelligence.hypothesis.feedback',
    'clinical.outcome.read','clinical.outcome.reconcile','clinical.outcome.adjudication.read','clinical.outcome.adjudicate',
    'clinical.learning.authorization.read','clinical.learning.authorization.manage','clinical.learning.eligibility.read',
    'clinical.learning.eligibility.evaluate','clinical.document.create','clinical.document.read','clinical.document.revise',
    'clinical.document.submit','clinical.document.review','clinical.document.sign','clinical.document.amend',
    'clinical.configuration.read','clinical.configuration.create','clinical.configuration.revise',
    'clinical.configuration.approve','clinical.configuration.activate'
  ]::text[]));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type = ANY (ARRAY[
    'patient.create','encounter.create','encounter.update','bed.assign','patient.identity.match','patient.identity.adjudicate',
    'capture.import.create','capture.import.review','capture.media.create','capture.media.review','capture.media.delete',
    'capture.media.retention','workflow.instance.start','workflow.task.claim','workflow.task.update','workflow.task.escalate',
    'workflow.stage.advance','workflow.handoff.create','workflow.handoff.respond','workflow.handoff.cancel',
    'organization.services.create','organization.services.approve','organization.services.activate',
    'workforce.assignment.create','workforce.assignment.approve','workforce.assignment.suspend',
    'patient.care_team.assign','patient.care_team.approve','patient.care_team.end',
    'operations.maintenance.asset.create','operations.maintenance.request.create','operations.maintenance.request.verify',
    'operations.supply.catalog.create','operations.supply.requisition.create','operations.supply.requisition.decide',
    'clinical.intelligence.assessment.create','clinical.intelligence.hypothesis.feedback',
    'clinical.outcome.reconcile','clinical.outcome.adjudicate','clinical.learning.authorization.manage',
    'clinical.learning.eligibility.evaluate','clinical.document.create','clinical.document.revise',
    'clinical.document.submit','clinical.document.review','clinical.document.sign','clinical.document.amend',
    'clinical.configuration.create','clinical.configuration.revise','clinical.configuration.approve','clinical.configuration.activate'
  ]::text[]));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type = ANY (ARRAY[
    'patient','encounter','authorization','bed','bed_assignment','capture_import','capture_media_object',
    'identity_match_case','workflow_definition','workflow_instance','workflow_task','workflow_stage_transition',
    'workflow_safety_evaluation','workflow_task_evidence','workflow_handoff','workflow_task_sla_event',
    'institution_profile','commissioning_preflight','piset_import_batch','piset_alert','piset_operational_capacity',
    'maintenance_asset','maintenance_request','supply_catalog_item','supply_requisition','hospital_service',
    'workforce_assignment','workforce_lifecycle_profile','workforce_access_block','workforce_identity_link',
    'patient_care_team_assignment','partner_connector','partner_connector_target','partner_poll_job',
    'partner_shadow_observation','partner_worker_capacity_policy','clinical_assessment_snapshot',
    'clinical_hypothesis_feedback','clinical_outcome_reconciliation','clinical_diagnostic_adjudication',
    'clinical_learning_authorization','clinical_learning_eligibility','clinical_document','clinical_document_revision',
    'clinical_document_evidence','clinical_document_review','clinical_document_signature',
    'clinical_document_configuration','clinical_document_configuration_revision'
  ]::text[]));

CREATE TABLE clinical.document_configurations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment','quality','research')),
  artifact_type text NOT NULL CHECK (artifact_type IN ('template','policy')),
  artifact_code text NOT NULL CHECK (artifact_code ~ '^[a-z0-9][a-z0-9._-]{2,95}$'),
  document_type text CHECK (document_type IS NULL OR document_type IN (
    'progress_note','assessment_note','procedure_note','handoff_summary','discharge_summary','administrative_note'
  )),
  service_id uuid,
  target_role_code text CHECK (target_role_code IS NULL OR target_role_code ~ '^[a-z][a-z0-9_-]{1,63}$'),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version >= 1),
  active_version integer,
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  UNIQUE NULLS NOT DISTINCT (
    tenant_id,facility_id,purpose_code,artifact_type,artifact_code,document_type,service_id,target_role_code
  ),
  FOREIGN KEY (tenant_id,facility_id) REFERENCES organization.facilities(tenant_id,id),
  FOREIGN KEY (tenant_id,facility_id,service_id)
    REFERENCES organization.hospital_services(tenant_id,facility_id,id),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (artifact_type <> 'template' OR document_type IS NOT NULL),
  CHECK (active_version IS NULL OR active_version BETWEEN 1 AND current_version)
);

CREATE TABLE clinical.document_configuration_revisions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment','quality','research')),
  configuration_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  schema_version text NOT NULL CHECK (schema_version IN (
    'medflow.clinical-document-template.v1','medflow.clinical-document-policy.v1'
  )),
  content jsonb NOT NULL CHECK (jsonb_typeof(content) = 'object'),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  authority_class text CHECK (authority_class IS NULL OR authority_class IN (
    'law_regulation','institution_policy','clinical_guideline','quality_recommendation'
  )),
  authority_reference text,
  source_title text,
  issuing_body text,
  source_uri text,
  effective_from timestamptz NOT NULL,
  effective_until timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','active','superseded')),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by_issuer text,
  approved_by_subject text,
  approved_at timestamptz,
  activated_by_issuer text,
  activated_by_subject text,
  activated_at timestamptz,
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,configuration_id,version),
  FOREIGN KEY (tenant_id,facility_id,configuration_id)
    REFERENCES clinical.document_configurations(tenant_id,facility_id,id),
  FOREIGN KEY (created_by_issuer,created_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (approved_by_issuer,approved_by_subject) REFERENCES identity.principals(issuer,subject),
  FOREIGN KEY (activated_by_issuer,activated_by_subject) REFERENCES identity.principals(issuer,subject),
  CHECK (effective_until IS NULL OR effective_until > effective_from),
  CHECK (
    (schema_version = 'medflow.clinical-document-template.v1' AND authority_class IS NULL
      AND authority_reference IS NULL AND source_title IS NULL AND issuing_body IS NULL AND source_uri IS NULL)
    OR
    (schema_version = 'medflow.clinical-document-policy.v1' AND authority_class IS NOT NULL
      AND authority_reference IS NOT NULL AND source_title IS NOT NULL AND issuing_body IS NOT NULL)
  ),
  CHECK (
    (status = 'draft' AND approved_by_issuer IS NULL AND approved_by_subject IS NULL AND approved_at IS NULL
      AND activated_by_issuer IS NULL AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status = 'approved' AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL
      AND activated_by_issuer IS NULL AND activated_by_subject IS NULL AND activated_at IS NULL)
    OR
    (status IN ('active','superseded') AND approved_by_issuer IS NOT NULL AND approved_by_subject IS NOT NULL AND approved_at IS NOT NULL
      AND activated_by_issuer IS NOT NULL AND activated_by_subject IS NOT NULL AND activated_at IS NOT NULL)
  )
);

ALTER TABLE clinical.document_configurations
  ADD CONSTRAINT clinical_document_configuration_active_revision_fk
  FOREIGN KEY (tenant_id,facility_id,id,active_version)
  REFERENCES clinical.document_configuration_revisions(tenant_id,facility_id,configuration_id,version)
  DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX clinical_document_configuration_one_draft
  ON clinical.document_configuration_revisions(tenant_id,facility_id,configuration_id)
  WHERE status = 'draft';
CREATE UNIQUE INDEX clinical_document_configuration_one_active
  ON clinical.document_configuration_revisions(tenant_id,facility_id,configuration_id)
  WHERE status = 'active';
CREATE INDEX clinical_document_configuration_lookup
  ON clinical.document_configurations(tenant_id,facility_id,purpose_code,artifact_type,artifact_code,document_type,service_id,target_role_code);
CREATE INDEX clinical_document_configuration_history
  ON clinical.document_configuration_revisions(tenant_id,facility_id,configuration_id,version DESC);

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
    NEW.created_by_issuer,NEW.created_by_subject,NEW.created_at
  ) IS DISTINCT FROM ROW(
    OLD.tenant_id,OLD.facility_id,OLD.purpose_code,OLD.configuration_id,OLD.version,
    OLD.schema_version,OLD.content,OLD.content_sha256,OLD.authority_class,OLD.authority_reference,
    OLD.source_title,OLD.issuing_body,OLD.source_uri,OLD.effective_from,OLD.effective_until,
    OLD.created_by_issuer,OLD.created_by_subject,OLD.created_at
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

CREATE TRIGGER clinical_document_configuration_revision_immutable
  BEFORE UPDATE OR DELETE ON clinical.document_configuration_revisions
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_document_configuration_revision();

CREATE TABLE clinical.document_configuration_transitions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment','quality','research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  configuration_id uuid NOT NULL,
  version integer NOT NULL,
  from_status text CHECK (from_status IS NULL OR from_status IN ('draft','approved','active','superseded')),
  to_status text NOT NULL CHECK (to_status IN ('draft','approved','active','superseded')),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  reason_code text NOT NULL CHECK (reason_code IN (
    'configuration_created','revision_created','independent_approval','configuration_activated','previous_version_superseded'
  )),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,facility_id,id),
  FOREIGN KEY (tenant_id,facility_id,configuration_id,version)
    REFERENCES clinical.document_configuration_revisions(tenant_id,facility_id,configuration_id,version),
  FOREIGN KEY (actor_issuer,actor_subject) REFERENCES identity.principals(issuer,subject)
);

CREATE OR REPLACE FUNCTION clinical.guard_document_configuration_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, clinical
AS $$
BEGIN
  RAISE EXCEPTION 'clinical configuration transition history is append-only';
END;
$$;

CREATE TRIGGER clinical_document_configuration_transition_immutable
  BEFORE UPDATE OR DELETE ON clinical.document_configuration_transitions
  FOR EACH ROW EXECUTE FUNCTION clinical.guard_document_configuration_transition();

ALTER TABLE clinical.document_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_configurations FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_configuration_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_configuration_revisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_configuration_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical.document_configuration_transitions FORCE ROW LEVEL SECURITY;

CREATE POLICY clinical_document_configuration_select ON clinical.document_configurations
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND (service_id IS NULL OR service_id=NULLIF(current_setting('medflow.service_id',true),'')::uuid)
    AND current_setting('medflow.permission_code',true) IN (
      'clinical.configuration.read','clinical.configuration.create','clinical.configuration.revise',
      'clinical.configuration.approve','clinical.configuration.activate',
      'clinical.document.create','clinical.document.revise','clinical.document.amend'
    )
  );

CREATE POLICY clinical_document_configuration_insert ON clinical.document_configurations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND service_id IS NOT DISTINCT FROM NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true)='clinical.configuration.create'
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND current_version=1 AND active_version IS NULL
  );

CREATE POLICY clinical_document_configuration_update ON clinical.document_configurations
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND service_id IS NOT DISTINCT FROM NULLIF(current_setting('medflow.service_id',true),'')::uuid
    AND current_setting('medflow.permission_code',true) IN ('clinical.configuration.revise','clinical.configuration.approve','clinical.configuration.activate')
  )
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND service_id IS NOT DISTINCT FROM NULLIF(current_setting('medflow.service_id',true),'')::uuid
  );

CREATE POLICY clinical_document_configuration_revision_select ON clinical.document_configuration_revisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND EXISTS (
      SELECT 1 FROM clinical.document_configurations c
      WHERE c.tenant_id=clinical.document_configuration_revisions.tenant_id
        AND c.facility_id=clinical.document_configuration_revisions.facility_id
        AND c.id=clinical.document_configuration_revisions.configuration_id
    )
  );

CREATE POLICY clinical_document_configuration_revision_insert ON clinical.document_configuration_revisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN ('clinical.configuration.create','clinical.configuration.revise')
    AND created_by_issuer=current_setting('medflow.actor_issuer',true)
    AND created_by_subject=current_setting('medflow.actor_subject',true)
    AND status='draft' AND record_version=1
    AND EXISTS (
      SELECT 1 FROM clinical.document_configurations c
      WHERE c.tenant_id=clinical.document_configuration_revisions.tenant_id
        AND c.facility_id=clinical.document_configuration_revisions.facility_id
        AND c.id=clinical.document_configuration_revisions.configuration_id
    )
  );

CREATE POLICY clinical_document_configuration_revision_approve ON clinical.document_configuration_revisions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='clinical.configuration.approve'
    AND status='draft'
    AND (created_by_issuer<>current_setting('medflow.actor_issuer',true)
      OR created_by_subject<>current_setting('medflow.actor_subject',true))
  )
  WITH CHECK (
    status='approved'
    AND approved_by_issuer=current_setting('medflow.actor_issuer',true)
    AND approved_by_subject=current_setting('medflow.actor_subject',true)
  );

CREATE POLICY clinical_document_configuration_revision_activate ON clinical.document_configuration_revisions
  FOR UPDATE TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true)='clinical.configuration.activate'
    AND status IN ('approved','active')
  )
  WITH CHECK (status IN ('active','superseded'));

CREATE POLICY clinical_document_configuration_transition_select ON clinical.document_configuration_transitions
  FOR SELECT TO medflow_app
  USING (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND EXISTS (
      SELECT 1 FROM clinical.document_configurations c
      WHERE c.tenant_id=clinical.document_configuration_transitions.tenant_id
        AND c.facility_id=clinical.document_configuration_transitions.facility_id
        AND c.id=clinical.document_configuration_transitions.configuration_id
    )
  );

CREATE POLICY clinical_document_configuration_transition_insert ON clinical.document_configuration_transitions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id=NULLIF(current_setting('medflow.tenant_id',true),'')::uuid
    AND facility_id=NULLIF(current_setting('medflow.facility_id',true),'')::uuid
    AND purpose_code=current_setting('medflow.purpose_code',true)
    AND current_setting('medflow.permission_code',true) IN (
      'clinical.configuration.create','clinical.configuration.revise',
      'clinical.configuration.approve','clinical.configuration.activate'
    )
    AND actor_issuer=current_setting('medflow.actor_issuer',true)
    AND actor_subject=current_setting('medflow.actor_subject',true)
  );

GRANT SELECT,INSERT,UPDATE ON clinical.document_configurations TO medflow_app;
GRANT SELECT,INSERT,UPDATE ON clinical.document_configuration_revisions TO medflow_app;
GRANT SELECT,INSERT ON clinical.document_configuration_transitions TO medflow_app;
REVOKE DELETE ON clinical.document_configurations,clinical.document_configuration_revisions,clinical.document_configuration_transitions FROM medflow_app;
