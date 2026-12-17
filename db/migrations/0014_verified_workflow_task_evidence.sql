-- Verified, immutable provenance links between workflow tasks and domain-owned evidence.
-- Evidence references resolve to existing Capture or identity records; arbitrary URN/HTTPS values are not accepted.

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
    (evidence_type = 'capture_media' AND source_subresource_key IS NULL AND source_state = 'available')
    OR (evidence_type = 'capture_field' AND source_subresource_key IS NOT NULL
      AND source_subresource_key IN ('name', 'age', 'sex', 'encounter', 'service') AND source_state = 'accepted')
    OR (evidence_type = 'identity_decision' AND source_subresource_key IS NOT NULL
      AND source_subresource_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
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
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );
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
  );

CREATE POLICY workflow_task_evidence_scoped_insert ON workflow.task_evidence
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.task.update'
    AND attached_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attached_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );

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
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );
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
  );

CREATE POLICY workflow_task_evidence_scoped_insert ON workflow.task_evidence
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.task.update'
    AND attached_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attached_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );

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
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );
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
  );

CREATE POLICY workflow_task_evidence_scoped_insert ON workflow.task_evidence
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.task.update'
    AND attached_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attached_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );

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
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );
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
  );

CREATE POLICY workflow_task_evidence_scoped_insert ON workflow.task_evidence
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'workflow.task.update'
    AND attached_by_issuer = current_setting('medflow.actor_issuer', true)
    AND attached_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM workflow.tasks t
       WHERE t.tenant_id = task_evidence.tenant_id
         AND t.facility_id = task_evidence.facility_id
         AND t.purpose_code = task_evidence.purpose_code
         AND t.id = task_evidence.task_id
         AND t.owner_issuer = current_setting('medflow.actor_issuer', true)
         AND t.owner_subject = current_setting('medflow.actor_subject', true)
    )
  );

GRANT SELECT, INSERT ON workflow.task_evidence TO medflow_app;

-- Read-only evidence resolution is allowed only inside an authorized workflow task or stage command.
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
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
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
      SELECT 1 FROM capture.intake_imports i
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
      'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete',
      'capture.media.reconcile', 'capture.media.retention',
      'workflow.task.update', 'workflow.stage.advance'
    )
    AND EXISTS (
      SELECT 1 FROM capture.intake_imports i
      WHERE i.tenant_id = media_objects.tenant_id
        AND i.facility_id = media_objects.facility_id
        AND i.id = media_objects.import_id
        AND i.purpose_code = media_objects.purpose_code
    )
  );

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
      SELECT 1 FROM patient_administration.patient_access_scopes pas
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
      SELECT 1 FROM patient_administration.identity_match_cases c
      WHERE c.tenant_id = identity_match_decisions.tenant_id
        AND c.id = identity_match_decisions.case_id
        AND c.facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
        AND c.purpose_code = current_setting('medflow.purpose_code', true)
    )
  );
