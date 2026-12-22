-- MEDFLOW CL-01: institution-scoped, append-only clinical learning persistence.
-- This migration deliberately does not enable API routes, permissions, outbox event types
-- or model workers. Those are wired in CL-02 after the IAM/event contracts are extended.

CREATE SCHEMA IF NOT EXISTS clinical_intelligence;
REVOKE ALL ON SCHEMA clinical_intelligence FROM PUBLIC;

-- Composite encounter key ensures every clinical-intelligence resource is attached to
-- the same patient and facility as the source encounter, not merely the same tenant.
ALTER TABLE patient_administration.encounters
  ADD CONSTRAINT encounters_tenant_facility_patient_encounter_key
  UNIQUE (tenant_id, facility_id, patient_id, id);

CREATE TABLE clinical_intelligence.prediction_snapshots (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'treatment' CHECK (purpose_code = 'treatment'),
  pathway_code text NOT NULL CHECK (pathway_code ~ '^[a-z][a-z0-9._-]{1,63}$'),
  pathway_version text NOT NULL CHECK (length(pathway_version) BETWEEN 1 AND 64),
  patient_context_snapshot_ref text NOT NULL
    CHECK (patient_context_snapshot_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  patient_context_snapshot_sha256 text NOT NULL
    CHECK (patient_context_snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  context_as_of timestamptz NOT NULL,
  model_id text NOT NULL CHECK (model_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$'),
  model_version text NOT NULL CHECK (length(model_version) BETWEEN 1 AND 128),
  model_artifact_sha256 text NOT NULL CHECK (model_artifact_sha256 ~ '^[a-f0-9]{64}$'),
  knowledge_package_ref text
    CHECK (knowledge_package_ref IS NULL OR knowledge_package_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  knowledge_package_version text CHECK (knowledge_package_version IS NULL OR length(knowledge_package_version) BETWEEN 1 AND 128),
  calibration_profile_ref text
    CHECK (calibration_profile_ref IS NULL OR calibration_profile_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  calibration_profile_version text CHECK (calibration_profile_version IS NULL OR length(calibration_profile_version) BETWEEN 1 AND 128),
  intended_use_code text NOT NULL CHECK (intended_use_code IN (
    'clinical_decision_support', 'differential_navigation', 'workflow_navigation'
  )),
  prediction_payload jsonb NOT NULL CHECK (jsonb_typeof(prediction_payload) = 'object'),
  prediction_payload_sha256 text NOT NULL CHECK (prediction_payload_sha256 ~ '^[a-f0-9]{64}$'),
  uncertainty_flags jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(uncertainty_flags) = 'array'),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence_refs) = 'array'),
  generated_by_issuer text NOT NULL,
  generated_by_subject text NOT NULL,
  generated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id)
    REFERENCES patient_administration.encounters(tenant_id, facility_id, patient_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (generated_by_issuer, generated_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (context_as_of <= generated_at),
  CHECK (
    (knowledge_package_ref IS NULL AND knowledge_package_version IS NULL)
    OR (knowledge_package_ref IS NOT NULL AND knowledge_package_version IS NOT NULL)
  ),
  CHECK (
    (calibration_profile_ref IS NULL AND calibration_profile_version IS NULL)
    OR (calibration_profile_ref IS NOT NULL AND calibration_profile_version IS NOT NULL)
  )
);

CREATE INDEX prediction_snapshots_encounter_timeline_idx
  ON clinical_intelligence.prediction_snapshots(tenant_id, facility_id, encounter_id, generated_at DESC);
CREATE INDEX prediction_snapshots_model_version_idx
  ON clinical_intelligence.prediction_snapshots(tenant_id, model_id, model_version, generated_at DESC);

CREATE TABLE clinical_intelligence.hypothesis_feedback_events (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'treatment' CHECK (purpose_code = 'treatment'),
  prediction_id uuid NOT NULL,
  hypothesis_ref text,
  decision text NOT NULL CHECK (decision IN (
    'accepted_as_relevant', 'rejected_as_not_relevant', 'modified_by_physician',
    'added_by_physician', 'deferred_for_information', 'prioritized_for_evaluation',
    'clinically_confirmed', 'clinically_ruled_out', 'unresolved_at_closure'
  )),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  rationale text CHECK (rationale IS NULL OR length(rationale) <= 3000),
  evidence_refs jsonb NOT NULL CHECK (
    jsonb_typeof(evidence_refs) = 'array' AND jsonb_array_length(evidence_refs) BETWEEN 1 AND 50
  ),
  clinician_hypothesis jsonb CHECK (
    clinician_hypothesis IS NULL OR jsonb_typeof(clinician_hypothesis) = 'object'
  ),
  expected_hypothesis_set_version integer NOT NULL CHECK (expected_hypothesis_set_version >= 1),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{16,128}$'),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  recorded_by_issuer text NOT NULL,
  recorded_by_subject text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, prediction_id)
    REFERENCES clinical_intelligence.prediction_snapshots(tenant_id, facility_id, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (recorded_by_issuer, recorded_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, recorded_by_issuer, recorded_by_subject, idempotency_key),
  CHECK (
    (decision = 'added_by_physician' AND hypothesis_ref IS NULL AND clinician_hypothesis IS NOT NULL)
    OR
    (decision = 'modified_by_physician' AND hypothesis_ref IS NOT NULL AND clinician_hypothesis IS NOT NULL)
    OR
    (decision NOT IN ('added_by_physician', 'modified_by_physician')
      AND hypothesis_ref IS NOT NULL AND clinician_hypothesis IS NULL)
  ),
  CHECK (
    (decision NOT IN ('clinically_confirmed', 'clinically_ruled_out'))
    OR (rationale IS NOT NULL AND length(trim(rationale)) >= 8)
  ),
  CHECK (hypothesis_ref IS NULL OR hypothesis_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$')
);

CREATE INDEX hypothesis_feedback_prediction_timeline_idx
  ON clinical_intelligence.hypothesis_feedback_events(tenant_id, facility_id, prediction_id, recorded_at);

CREATE TABLE clinical_intelligence.clinical_outcomes (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'treatment' CHECK (purpose_code = 'treatment'),
  outcome_version integer NOT NULL CHECK (outcome_version >= 1),
  supersedes_outcome_id uuid,
  supersedes_outcome_version integer,
  signed_discharge_document_ref text NOT NULL
    CHECK (signed_discharge_document_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  signed_discharge_document_sha256 text NOT NULL
    CHECK (signed_discharge_document_sha256 ~ '^[a-f0-9]{64}$'),
  diagnostic_resolution text NOT NULL CHECK (diagnostic_resolution IN (
    'diagnosis_established', 'partially_resolved', 'undetermined'
  )),
  primary_diagnosis jsonb CHECK (
    primary_diagnosis IS NULL OR jsonb_typeof(primary_diagnosis) = 'object'
  ),
  secondary_diagnoses jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(secondary_diagnoses) = 'array' AND jsonb_array_length(secondary_diagnoses) <= 30),
  disposition text NOT NULL CHECK (disposition IN (
    'home', 'transfer_to_another_facility', 'referral',
    'left_against_medical_advice', 'death', 'other_documented'
  )),
  pending_result_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(pending_result_refs) = 'array' AND jsonb_array_length(pending_result_refs) <= 100),
  unresolved_items jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(unresolved_items) = 'array' AND jsonb_array_length(unresolved_items) <= 50),
  follow_up_required boolean NOT NULL,
  follow_up_plan_ref text
    CHECK (follow_up_plan_ref IS NULL OR follow_up_plan_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  treatment_response_ref text
    CHECK (treatment_response_ref IS NULL OR treatment_response_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  expected_encounter_version integer NOT NULL CHECK (expected_encounter_version >= 1),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{16,128}$'),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  reconciled_by_issuer text NOT NULL,
  reconciled_by_subject text NOT NULL,
  reconciled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, encounter_id, outcome_version),
  UNIQUE (tenant_id, facility_id, patient_id, encounter_id, outcome_version, id),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id)
    REFERENCES patient_administration.encounters(tenant_id, facility_id, patient_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, supersedes_outcome_version, supersedes_outcome_id)
    REFERENCES clinical_intelligence.clinical_outcomes(
      tenant_id, facility_id, patient_id, encounter_id, outcome_version, id
    ),
  FOREIGN KEY (reconciled_by_issuer, reconciled_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, reconciled_by_issuer, reconciled_by_subject, idempotency_key),
  CHECK (
    (outcome_version = 1 AND supersedes_outcome_id IS NULL AND supersedes_outcome_version IS NULL)
    OR
    (outcome_version > 1 AND supersedes_outcome_id IS NOT NULL
      AND supersedes_outcome_version IS NOT NULL AND supersedes_outcome_version < outcome_version)
  ),
  CHECK (
    (diagnostic_resolution = 'diagnosis_established' AND primary_diagnosis IS NOT NULL)
    OR
    (diagnostic_resolution = 'undetermined' AND primary_diagnosis IS NULL)
    OR diagnostic_resolution = 'partially_resolved'
  ),
  CHECK (
    (follow_up_required AND follow_up_plan_ref IS NOT NULL)
    OR
    (NOT follow_up_required AND follow_up_plan_ref IS NULL)
  ),
  CHECK (
    jsonb_array_length(pending_result_refs) = 0
    OR (follow_up_required AND follow_up_plan_ref IS NOT NULL)
  )
);

CREATE INDEX clinical_outcomes_encounter_timeline_idx
  ON clinical_intelligence.clinical_outcomes(tenant_id, facility_id, encounter_id, outcome_version DESC);

CREATE TABLE clinical_intelligence.diagnostic_adjudications (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality', 'research')),
  outcome_id uuid NOT NULL,
  outcome_version integer NOT NULL CHECK (outcome_version >= 1),
  diagnosis_ref text NOT NULL CHECK (diagnosis_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  verdict text NOT NULL CHECK (verdict IN (
    'confirmed_against_reference', 'supported_without_definitive_reference',
    'provisional', 'indeterminate', 'refuted', 'not_verifiable'
  )),
  reference_standard text NOT NULL CHECK (reference_standard IN (
    'histopathology', 'microbiology', 'validated_imaging_criteria', 'operative_finding',
    'independent_expert_panel', 'longitudinal_follow_up', 'predefined_clinical_criteria',
    'administrative_coding_only', 'none'
  )),
  evidence_refs jsonb NOT NULL CHECK (
    jsonb_typeof(evidence_refs) = 'array' AND jsonb_array_length(evidence_refs) <= 100
  ),
  rationale text NOT NULL CHECK (length(trim(rationale)) BETWEEN 8 AND 4000),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{16,128}$'),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  reviewed_by_issuer text NOT NULL,
  reviewed_by_subject text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, patient_id, encounter_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, outcome_version, outcome_id)
    REFERENCES clinical_intelligence.clinical_outcomes(
      tenant_id, facility_id, patient_id, encounter_id, outcome_version, id
    ),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (reviewed_by_issuer, reviewed_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, reviewed_by_issuer, reviewed_by_subject, idempotency_key),
  CHECK (
    verdict NOT IN ('confirmed_against_reference', 'refuted')
    OR (
      jsonb_array_length(evidence_refs) >= 1
      AND reference_standard NOT IN ('administrative_coding_only', 'none')
    )
  ),
  CHECK (
    verdict NOT IN ('supported_without_definitive_reference', 'provisional')
    OR jsonb_array_length(evidence_refs) >= 1
  ),
  CHECK (
    reference_standard <> 'none'
    OR verdict IN ('indeterminate', 'not_verifiable')
  )
);

CREATE INDEX diagnostic_adjudications_outcome_timeline_idx
  ON clinical_intelligence.diagnostic_adjudications(tenant_id, facility_id, outcome_id, reviewed_at);

CREATE TABLE clinical_intelligence.learning_eligibility_decisions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  purpose_code text NOT NULL,
  outcome_id uuid NOT NULL,
  outcome_version integer NOT NULL CHECK (outcome_version >= 1),
  use_type text NOT NULL CHECK (use_type IN (
    'quality_evaluation', 'safety_analysis', 'model_development', 'model_validation', 'model_recalibration'
  )),
  status text NOT NULL CHECK (status IN ('eligible', 'deferred', 'ineligible')),
  reason_codes jsonb NOT NULL CHECK (
    jsonb_typeof(reason_codes) = 'array' AND jsonb_array_length(reason_codes) BETWEEN 1 AND 30
  ),
  eligibility_policy_ref text NOT NULL CHECK (eligibility_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  eligibility_policy_version integer NOT NULL CHECK (eligibility_policy_version >= 1),
  data_use_authorization_ref text NOT NULL
    CHECK (data_use_authorization_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  privacy_assessment_ref text NOT NULL
    CHECK (privacy_assessment_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  source_manifest_ref text NOT NULL CHECK (source_manifest_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  patient_level_partition_policy_ref text
    CHECK (patient_level_partition_policy_ref IS NULL OR patient_level_partition_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  diagnostic_label_quality text NOT NULL CHECK (diagnostic_label_quality IN (
    'confirmed_against_reference', 'adjudicated_supported', 'provisional', 'indeterminate', 'not_applicable'
  )),
  human_governance_review_required boolean NOT NULL DEFAULT true CHECK (human_governance_review_required),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._:-]{16,128}$'),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  evaluated_by_issuer text NOT NULL,
  evaluated_by_subject text NOT NULL,
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, patient_id, encounter_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, outcome_version, outcome_id)
    REFERENCES clinical_intelligence.clinical_outcomes(
      tenant_id, facility_id, patient_id, encounter_id, outcome_version, id
    ),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (evaluated_by_issuer, evaluated_by_subject)
    REFERENCES identity.principals(issuer, subject),
  UNIQUE (tenant_id, facility_id, evaluated_by_issuer, evaluated_by_subject, idempotency_key),
  CHECK (
    (use_type IN ('quality_evaluation', 'safety_analysis') AND purpose_code = 'quality')
    OR
    (use_type IN ('model_development', 'model_validation', 'model_recalibration') AND purpose_code = 'research')
  ),
  CHECK (
    use_type NOT IN ('model_development', 'model_validation', 'model_recalibration')
    OR (
      patient_level_partition_policy_ref IS NOT NULL
    )
  ),
  CHECK (
    status <> 'eligible'
    OR use_type NOT IN ('model_development', 'model_validation', 'model_recalibration')
    OR diagnostic_label_quality IN ('confirmed_against_reference', 'adjudicated_supported')
  )
);

CREATE INDEX learning_eligibility_outcome_timeline_idx
  ON clinical_intelligence.learning_eligibility_decisions(tenant_id, facility_id, outcome_id, evaluated_at DESC);


ALTER TABLE clinical_intelligence.diagnostic_adjudications
  ADD CONSTRAINT diagnostic_adjudications_patient_purpose_id_key
  UNIQUE (tenant_id, facility_id, patient_id, encounter_id, purpose_code, id);

CREATE TABLE clinical_intelligence.learning_eligibility_adjudication_links (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality', 'research')),
  learning_eligibility_decision_id uuid NOT NULL,
  diagnostic_adjudication_id uuid NOT NULL,
  linked_by_issuer text NOT NULL,
  linked_by_subject text NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (
    tenant_id, facility_id, learning_eligibility_decision_id, diagnostic_adjudication_id
  ),
  FOREIGN KEY (
    tenant_id, facility_id, patient_id, encounter_id, purpose_code, learning_eligibility_decision_id
  ) REFERENCES clinical_intelligence.learning_eligibility_decisions(
    tenant_id, facility_id, patient_id, encounter_id, purpose_code, id
  ),
  FOREIGN KEY (
    tenant_id, facility_id, patient_id, encounter_id, purpose_code, diagnostic_adjudication_id
  ) REFERENCES clinical_intelligence.diagnostic_adjudications(
    tenant_id, facility_id, patient_id, encounter_id, purpose_code, id
  ),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes(tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (linked_by_issuer, linked_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX learning_eligibility_adjudication_links_lookup_idx
  ON clinical_intelligence.learning_eligibility_adjudication_links(
    tenant_id, facility_id, learning_eligibility_decision_id
  );

CREATE OR REPLACE FUNCTION clinical_intelligence.assert_eligible_model_has_adjudication()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  adjudication_count integer;
BEGIN
  IF NEW.status = 'eligible'
     AND NEW.use_type IN ('model_development', 'model_validation', 'model_recalibration') THEN
    SELECT count(*)::integer
      INTO adjudication_count
      FROM clinical_intelligence.learning_eligibility_adjudication_links l
     WHERE l.tenant_id = NEW.tenant_id
       AND l.facility_id = NEW.facility_id
       AND l.learning_eligibility_decision_id = NEW.id;
    IF adjudication_count < 1 THEN
      RAISE EXCEPTION 'eligible predictive model records require at least one linked diagnostic adjudication'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END
$function$;

CREATE CONSTRAINT TRIGGER learning_eligibility_requires_adjudication
  AFTER INSERT ON clinical_intelligence.learning_eligibility_decisions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.assert_eligible_model_has_adjudication();

-- Historical clinical/learning records are corrected by appending a new version/event.
-- Even a future repository bug cannot UPDATE or DELETE these rows through ordinary DML.
CREATE OR REPLACE FUNCTION clinical_intelligence.reject_immutable_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION 'clinical intelligence records are append-only; create a linked version or event'
    USING ERRCODE = '55000';
END
$function$;

CREATE TRIGGER prediction_snapshots_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.prediction_snapshots
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_immutable_mutation();
CREATE TRIGGER hypothesis_feedback_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.hypothesis_feedback_events
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_immutable_mutation();
CREATE TRIGGER clinical_outcomes_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.clinical_outcomes
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_immutable_mutation();
CREATE TRIGGER diagnostic_adjudications_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.diagnostic_adjudications
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_immutable_mutation();
CREATE TRIGGER learning_eligibility_decisions_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.learning_eligibility_decisions
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_immutable_mutation();
CREATE TRIGGER learning_eligibility_adjudication_links_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.learning_eligibility_adjudication_links
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_immutable_mutation();

ALTER TABLE clinical_intelligence.prediction_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.prediction_snapshots FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.hypothesis_feedback_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.hypothesis_feedback_events FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.clinical_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.clinical_outcomes FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.diagnostic_adjudications ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.diagnostic_adjudications FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.learning_eligibility_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.learning_eligibility_decisions FORCE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.learning_eligibility_adjudication_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE clinical_intelligence.learning_eligibility_adjudication_links FORCE ROW LEVEL SECURITY;

CREATE POLICY prediction_snapshot_select_scoped ON clinical_intelligence.prediction_snapshots
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.intelligence.assessment.read'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = prediction_snapshots.tenant_id
         AND pas.patient_id = prediction_snapshots.patient_id
         AND pas.facility_id = prediction_snapshots.facility_id
         AND pas.purpose_code = prediction_snapshots.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY prediction_snapshot_insert_scoped ON clinical_intelligence.prediction_snapshots
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.intelligence.assessment.create'
    AND generated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND generated_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = prediction_snapshots.tenant_id
         AND pas.patient_id = prediction_snapshots.patient_id
         AND pas.facility_id = prediction_snapshots.facility_id
         AND pas.purpose_code = prediction_snapshots.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY hypothesis_feedback_select_scoped ON clinical_intelligence.hypothesis_feedback_events
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.intelligence.assessment.read'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = hypothesis_feedback_events.tenant_id
         AND pas.patient_id = hypothesis_feedback_events.patient_id
         AND pas.facility_id = hypothesis_feedback_events.facility_id
         AND pas.purpose_code = hypothesis_feedback_events.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY hypothesis_feedback_insert_scoped ON clinical_intelligence.hypothesis_feedback_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.intelligence.hypothesis.feedback'
    AND recorded_by_issuer = current_setting('medflow.actor_issuer', true)
    AND recorded_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = hypothesis_feedback_events.tenant_id
         AND pas.patient_id = hypothesis_feedback_events.patient_id
         AND pas.facility_id = hypothesis_feedback_events.facility_id
         AND pas.purpose_code = hypothesis_feedback_events.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_outcome_select_scoped ON clinical_intelligence.clinical_outcomes
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.outcome.read'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = clinical_outcomes.tenant_id
         AND pas.patient_id = clinical_outcomes.patient_id
         AND pas.facility_id = clinical_outcomes.facility_id
         AND pas.purpose_code = clinical_outcomes.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY clinical_outcome_insert_scoped ON clinical_intelligence.clinical_outcomes
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.outcome.reconcile'
    AND reconciled_by_issuer = current_setting('medflow.actor_issuer', true)
    AND reconciled_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = clinical_outcomes.tenant_id
         AND pas.patient_id = clinical_outcomes.patient_id
         AND pas.facility_id = clinical_outcomes.facility_id
         AND pas.purpose_code = clinical_outcomes.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY diagnostic_adjudication_select_scoped ON clinical_intelligence.diagnostic_adjudications
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN ('clinical.outcome.read', 'clinical.outcome.adjudicate')
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = diagnostic_adjudications.tenant_id
         AND pas.patient_id = diagnostic_adjudications.patient_id
         AND pas.facility_id = diagnostic_adjudications.facility_id
         AND pas.purpose_code = diagnostic_adjudications.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY diagnostic_adjudication_insert_scoped ON clinical_intelligence.diagnostic_adjudications
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.outcome.adjudicate'
    AND reviewed_by_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewed_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = diagnostic_adjudications.tenant_id
         AND pas.patient_id = diagnostic_adjudications.patient_id
         AND pas.facility_id = diagnostic_adjudications.facility_id
         AND pas.purpose_code = diagnostic_adjudications.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY learning_eligibility_select_scoped ON clinical_intelligence.learning_eligibility_decisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.learning.eligibility.read'
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = learning_eligibility_decisions.tenant_id
         AND pas.patient_id = learning_eligibility_decisions.patient_id
         AND pas.facility_id = learning_eligibility_decisions.facility_id
         AND pas.purpose_code = learning_eligibility_decisions.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY learning_eligibility_insert_scoped ON clinical_intelligence.learning_eligibility_decisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.learning.eligibility.evaluate'
    AND evaluated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND evaluated_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = learning_eligibility_decisions.tenant_id
         AND pas.patient_id = learning_eligibility_decisions.patient_id
         AND pas.facility_id = learning_eligibility_decisions.facility_id
         AND pas.purpose_code = learning_eligibility_decisions.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY learning_eligibility_adjudication_links_select_scoped
  ON clinical_intelligence.learning_eligibility_adjudication_links
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.learning.eligibility.read', 'clinical.learning.eligibility.evaluate'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = learning_eligibility_adjudication_links.tenant_id
         AND pas.patient_id = learning_eligibility_adjudication_links.patient_id
         AND pas.facility_id = learning_eligibility_adjudication_links.facility_id
         AND pas.purpose_code = learning_eligibility_adjudication_links.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

CREATE POLICY learning_eligibility_adjudication_links_insert_scoped
  ON clinical_intelligence.learning_eligibility_adjudication_links
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND current_setting('medflow.permission_code', true) = 'clinical.learning.eligibility.evaluate'
    AND linked_by_issuer = current_setting('medflow.actor_issuer', true)
    AND linked_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes pas
       WHERE pas.tenant_id = learning_eligibility_adjudication_links.tenant_id
         AND pas.patient_id = learning_eligibility_adjudication_links.patient_id
         AND pas.facility_id = learning_eligibility_adjudication_links.facility_id
         AND pas.purpose_code = learning_eligibility_adjudication_links.purpose_code
         AND (pas.expires_at IS NULL OR pas.expires_at > now())
    )
  );

GRANT USAGE ON SCHEMA clinical_intelligence TO medflow_app;
GRANT SELECT, INSERT ON
  clinical_intelligence.prediction_snapshots,
  clinical_intelligence.hypothesis_feedback_events,
  clinical_intelligence.clinical_outcomes,
  clinical_intelligence.diagnostic_adjudications,
  clinical_intelligence.learning_eligibility_decisions,
  clinical_intelligence.learning_eligibility_adjudication_links
TO medflow_app;
REVOKE UPDATE, DELETE, TRUNCATE ON
  clinical_intelligence.prediction_snapshots,
  clinical_intelligence.hypothesis_feedback_events,
  clinical_intelligence.clinical_outcomes,
  clinical_intelligence.diagnostic_adjudications,
  clinical_intelligence.learning_eligibility_decisions,
  clinical_intelligence.learning_eligibility_adjudication_links
FROM medflow_app;
