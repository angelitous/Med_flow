-- Verified, immutable provenance links between workflow tasks and domain-owned evidence.
-- Evidence references resolve to existing Capture or identity records; arbitrary URN/HTTPS values are not accepted.

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type IN (
    'patient', 'encounter', 'authorization', 'bed', 'bed_assignment',
    'capture_import', 'capture_media_object', 'identity_match_case',
    'workflow_definition', 'workflow_instance', 'workflow_task',
    'workflow_stage_transition', 'workflow_safety_evaluation',
    'workflow_task_evidence'
  ));

CREATE TABLE workflow.task_evidence (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('treatment', 'payment', 'operations', 'quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL,
  evidence_ref text NOT NULL CHECK (length(evidence_ref) BETWEEN 40 AND 512),
  evidence_type text NOT NULL CHECK (evidence_type IN ('capture_media', 'capture_field', 'identity_decision')),
  source_resource_id uuid NOT NULL,
  source_subresource_key text,
  source_sha256 text NOT NULL CHECK (source_sha256 ~ '^[a-f0-9]{64}$'),
  source_version integer NOT NULL CHECK (source_version >= 1),
  source_state text NOT NULL CHECK (source_state IN ('available', 'accepted')),
  source_reviewed_by_issuer text NOT NULL,
  source_reviewed_by_subject text NOT NULL,
  source_reviewed_at timestamptz NOT NULL,
  attached_by_issuer text NOT NULL,
  attached_by_subject text NOT NULL,
  attached_at timestamptz NOT NULL DEFAULT now(),
  correlation_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, task_id, evidence_ref),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, task_id)
    REFERENCES workflow.tasks(tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (source_reviewed_by_issuer, source_reviewed_by_subject)
    REFERENCES identity.principals(issuer, subject),
  FOREIGN KEY (attached_by_issuer, attached_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (evidence_type = 'capture_media'
      AND source_subresource_key IS NULL
      AND source_state = 'available')
    OR
    (evidence_type = 'capture_field'
      AND source_subresource_key IS NOT NULL
      AND source_subresource_key IN ('name', 'age', 'sex', 'encounter', 'service')
      AND source_state = 'accepted')
    OR
    (evidence_type = 'identity_decision'
      AND source_subresource_key IS NOT NULL
      AND source_subresource_key ~ '^[0-9a-f-]{36}$'
      AND source_state = 'accepted')
  )
);

CREATE INDEX workflow_task_evidence_task_idx
  ON workflow.task_evidence(tenant_id, facility_id, purpose_code, task_id, attached_at);

ALTER TABLE workflow.task_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE workflow.task_evidence FORCE ROW LEVEL SECURITY;

CREATE POLICY workflow_task_evidence_scoped_select ON workflow.task_evidence
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'workflow.instance.read', 'workflow.task.read', 'workflow.task.claim',
      'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1
        FROM workflow.tasks AS t
        JOIN workflow.instances AS i
          ON i.tenant_id=t.tenant_id
         AND i.facility_id=t.facility_id
         AND i.purpose_code=t.purpose_code
         AND i.id=t.workflow_instance_id
        JOIN patient_administration.patient_access_scopes AS pas
          ON pas.tenant_id=i.tenant_id
         AND pas.patient_id=i.patient_id
         AND pas.facility_id=i.facility_id
         AND pas.purpose_code=i.purpose_code
       WHERE t.tenant_id=task_evidence.tenant_id
         AND t.facility_id=task_evidence.facility_id
         AND t.purpose_code=task_evidence.purpose_code
         AND t.id=task_evidence.task_id
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY workflow_task_evidence_scoped_insert ON workflow.task_evidence
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('workflow.task.update', 'workflow.task.escalate')
    AND attached_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attached_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1
        FROM workflow.tasks AS t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Capture evidence resolution is read-only and scoped by patient-access purpose.
DROP POLICY intake_import_select_context ON capture.intake_imports;
CREATE POLICY intake_import_select_context ON capture.intake_imports
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review',
      'capture.media.create', 'capture.media.read', 'capture.media.review',
      'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes AS pas
       WHERE pas.tenant_id = intake_imports.tenant_id
         AND pas.patient_id = intake_imports.patient_id
         AND pas.facility_id = intake_imports.facility_id
         AND pas.purpose_code = intake_imports.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

DROP POLICY intake_candidate_select_context ON capture.intake_candidates;
CREATE POLICY intake_candidate_select_context ON capture.intake_candidates
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'capture.import.create', 'capture.import.read', 'capture.import.review',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1
        FROM capture.intake_imports AS i
       WHERE i.tenant_id = intake_candidates.tenant_id
         AND i.facility_id = intake_candidates.facility_id
         AND i.id = intake_candidates.import_id
         AND i.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );

DROP POLICY media_objects_select_context ON capture.media_objects;
CREATE POLICY media_objects_select_context ON capture.media_objects
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'capture.media.create', 'capture.media.read', 'capture.media.review',
      'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1
        FROM capture.intake_imports AS i
       WHERE i.tenant_id = media_objects.tenant_id
         AND i.facility_id = media_objects.facility_id
         AND i.id = media_objects.import_id
         AND i.purpose_code = media_objects.purpose_code
    )
  );

-- Identity decision evidence remains bound to the patient access scope and purpose.
DROP POLICY identity_match_case_context_select
  ON patient_administration.identity_match_cases;
CREATE POLICY identity_match_case_context_select
  ON patient_administration.identity_match_cases
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'patient.identity.match', 'patient.identity.adjudicate',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes AS pas
       WHERE pas.tenant_id = identity_match_cases.tenant_id
         AND pas.patient_id = identity_match_cases.patient_id
         AND pas.facility_id = identity_match_cases.facility_id
         AND pas.purpose_code = identity_match_cases.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

DROP POLICY identity_match_decision_context_select
  ON patient_administration.identity_match_decisions;
CREATE POLICY identity_match_decision_context_select
  ON patient_administration.identity_match_decisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND current_setting('medflow.permission_code', true) IN (
      'patient.identity.match', 'patient.identity.adjudicate',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1
        FROM patient_administration.identity_match_cases AS c
       WHERE c.tenant_id = identity_match_decisions.tenant_id
         AND c.id = identity_match_decisions.case_id
         AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
         AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );


-- Accepted/rejected Capture candidates are immutable evidence sources. The import's patient/encounter
-- binding is already immutable; this trigger makes the field-level review terminal at the database boundary.
CREATE OR REPLACE FUNCTION capture.guard_intake_candidate_review_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  IF current_setting('medflow.permission_code', true) <> 'capture.import.review'
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.import_id IS DISTINCT FROM OLD.import_id
     OR NEW.field_key IS DISTINCT FROM OLD.field_key
     OR NEW.candidate_value IS DISTINCT FROM OLD.candidate_value
     OR NEW.source_system IS DISTINCT FROM OLD.source_system
     OR NEW.source_record_id IS DISTINCT FROM OLD.source_record_id
     OR NEW.source_record_version IS DISTINCT FROM OLD.source_record_version
     OR NEW.source_observed_at IS DISTINCT FROM OLD.source_observed_at
     OR NEW.comparison_status IS DISTINCT FROM OLD.comparison_status
     OR OLD.review_status <> 'candidate'
     OR NEW.review_status NOT IN ('accepted', 'rejected')
     OR NEW.reviewed_by_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
     OR NEW.reviewed_by_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true)
     OR NEW.reviewed_at IS NULL THEN
    RAISE EXCEPTION 'Capture candidate permits one attributed terminal review only'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER guard_intake_candidate_review_update
  BEFORE UPDATE ON capture.intake_candidates
  FOR EACH ROW EXECUTE FUNCTION capture.guard_intake_candidate_review_update();


CREATE OR REPLACE FUNCTION patient_administration.guard_identity_match_case_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  IF OLD.status NOT IN ('pending', 'conflict') THEN
    RAISE EXCEPTION 'terminal identity match cases are immutable'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.purpose_code IS DISTINCT FROM OLD.purpose_code
     OR NEW.patient_id IS DISTINCT FROM OLD.patient_id
     OR NEW.matched_patient_id IS DISTINCT FROM OLD.matched_patient_id
     OR NEW.identifier_system IS DISTINCT FROM OLD.identifier_system
     OR NEW.identifier_type IS DISTINCT FROM OLD.identifier_type
     OR NEW.identifier_hmac IS DISTINCT FROM OLD.identifier_hmac
     OR NEW.key_version IS DISTINCT FROM OLD.key_version
     OR NEW.source_record_ref IS DISTINCT FROM OLD.source_record_ref
     OR NEW.match_state IS DISTINCT FROM OLD.match_state
     OR NEW.created_by_issuer IS DISTINCT FROM OLD.created_by_issuer
     OR NEW.created_by_subject IS DISTINCT FROM OLD.created_by_subject
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.record_version <> OLD.record_version + 1
     OR NEW.reviewed_by_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
     OR NEW.reviewed_by_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true)
     OR NEW.reviewed_at IS NULL
     OR NEW.reason_code IS NULL THEN
    RAISE EXCEPTION 'identity match case allows only an attributed terminal adjudication'
      USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM patient_administration.identity_match_decisions d
    WHERE d.tenant_id = NEW.tenant_id
      AND d.case_id = NEW.id
      AND d.case_version = NEW.record_version
      AND d.reason_code = NEW.reason_code
      AND d.decided_by_issuer = NEW.reviewed_by_issuer
      AND d.decided_by_subject = NEW.reviewed_by_subject
  ) THEN
    RAISE EXCEPTION 'terminal identity match case requires an immutable decision record'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.status = 'pending' AND NEW.status NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'pending identity match case may only be accepted or rejected'
      USING ERRCODE = '42501';
  END IF;
  IF OLD.status = 'conflict' AND NEW.status NOT IN ('rejected', 'escalated') THEN
    RAISE EXCEPTION 'conflicting identity match case may only be rejected or escalated'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

-- Identity adjudication is terminal. Evidence readers rely on accepted cases and their
-- append-only decision rows remaining stable after adjudication.
-- Accepted/rejected Capture candidates are immutable evidence sources. The import's patient/encounter
-- binding is already immutable; this trigger makes the field-level review terminal at the database boundary.
CREATE OR REPLACE FUNCTION capture.guard_intake_candidate_review_update()
RETURNS trigger LANGUAGE plpgsql AS $medflow$
BEGIN
  IF current_setting('medflow.permission_code', true) <> 'capture.import.review'
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.facility_id IS DISTINCT FROM OLD.facility_id
     OR NEW.import_id IS DISTINCT FROM OLD.import_id
     OR NEW.field_key IS DISTINCT FROM OLD.field_key
     OR NEW.candidate_value IS DISTINCT FROM OLD.candidate_value
     OR NEW.source_system IS DISTINCT FROM OLD.source_system
     OR NEW.source_record_id IS DISTINCT FROM OLD.source_record_id
     OR NEW.source_record_version IS DISTINCT FROM OLD.source_record_version
     OR NEW.source_observed_at IS DISTINCT FROM OLD.source_observed_at
     OR NEW.comparison_status IS DISTINCT FROM OLD.comparison_status
     OR OLD.review_status <> 'candidate'
     OR NEW.review_status NOT IN ('accepted', 'rejected')
     OR NEW.reviewed_by_issuer IS DISTINCT FROM current_setting('medflow.actor_issuer', true)
     OR NEW.reviewed_by_subject IS DISTINCT FROM current_setting('medflow.actor_subject', true)
     OR NEW.reviewed_at IS NULL THEN
    RAISE EXCEPTION 'Capture candidate permits one attributed terminal review only'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$medflow$;

CREATE TRIGGER guard_intake_candidate_review_update
  BEFORE UPDATE ON capture.intake_candidates
  FOR EACH ROW EXECUTE FUNCTION capture.guard_intake_candidate_review_update();
