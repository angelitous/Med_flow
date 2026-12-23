-- MEDFLOW CL-01: append-only clinical learning persistence with care-team scoped treatment access.
-- This migration adds persistence and RLS only. It does not expose HTTP routes,
-- enable training, approve secondary use, promote models, or write back clinical decisions.

ALTER TABLE identity.role_permission_grants
  DROP CONSTRAINT IF EXISTS role_permission_grants_permission_code_check;
ALTER TABLE identity.role_permission_grants
  ADD CONSTRAINT role_permission_grants_permission_code_check
  CHECK (permission_code = ANY (ARRAY['patient.read', 'patient.create', 'encounter.read', 'encounter.create', 'encounter.update', 'bed.read', 'bed.assign', 'patient.identity.match', 'patient.identity.adjudicate', 'patient.care_team.read', 'patient.care_team.assign', 'patient.care_team.approve', 'patient.care_team.end', 'patient.care_team.initial_intake', 'capture.import.create', 'capture.import.read', 'capture.import.review', 'capture.media.create', 'capture.media.read', 'capture.media.review', 'capture.media.delete', 'capture.media.reconcile', 'capture.media.retention', 'workflow.definition.read', 'workflow.instance.start', 'workflow.instance.read', 'workflow.task.read', 'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.read', 'workflow.handoff.respond', 'workflow.handoff.cancel', 'workflow.sla.process', 'organization.profile.read', 'organization.profile.create', 'organization.profile.revise', 'organization.profile.approve', 'organization.profile.activate', 'organization.commissioning.read', 'organization.services.read', 'organization.services.create', 'organization.services.approve', 'organization.services.activate', 'workforce.self.read', 'workforce.assignment.read', 'workforce.assignment.create', 'workforce.assignment.approve', 'workforce.assignment.suspend', 'workforce.lifecycle.read', 'workforce.lifecycle.review', 'workforce.lifecycle.reinstate', 'piset.read', 'piset.aggregate.import', 'piset.alert.review', 'operations.maintenance.asset.read', 'operations.maintenance.asset.create', 'operations.maintenance.request.read', 'operations.maintenance.request.create', 'operations.maintenance.request.verify', 'operations.supply.catalog.read', 'operations.supply.catalog.create', 'operations.supply.requisition.read', 'operations.supply.requisition.create', 'operations.supply.requisition.decide', 'integration.partner.sandbox.read', 'integration.partner.sandbox.manage', 'integration.partner.sandbox.capacity.manage', 'integration.partner.sandbox.process', 'clinical.intelligence.assessment.read', 'clinical.intelligence.assessment.create', 'clinical.intelligence.hypothesis.feedback.read', 'clinical.intelligence.hypothesis.feedback', 'clinical.outcome.read', 'clinical.outcome.reconcile', 'clinical.outcome.adjudication.read', 'clinical.outcome.adjudicate', 'clinical.learning.authorization.read', 'clinical.learning.authorization.manage', 'clinical.learning.eligibility.read', 'clinical.learning.eligibility.evaluate']::text[]));

ALTER TABLE identity.command_idempotency
  DROP CONSTRAINT IF EXISTS command_idempotency_command_type_check;
ALTER TABLE identity.command_idempotency
  ADD CONSTRAINT command_idempotency_command_type_check
  CHECK (command_type = ANY (ARRAY['patient.create', 'encounter.create', 'encounter.update', 'bed.assign', 'patient.identity.match', 'patient.identity.adjudicate', 'capture.import.create', 'capture.import.review', 'capture.media.create', 'capture.media.review', 'capture.media.delete', 'capture.media.retention', 'workflow.instance.start', 'workflow.task.claim', 'workflow.task.update', 'workflow.task.escalate', 'workflow.stage.advance', 'workflow.handoff.create', 'workflow.handoff.respond', 'workflow.handoff.cancel', 'organization.services.create', 'organization.services.approve', 'organization.services.activate', 'workforce.assignment.create', 'workforce.assignment.approve', 'workforce.assignment.suspend', 'patient.care_team.assign', 'patient.care_team.approve', 'patient.care_team.end', 'operations.maintenance.asset.create', 'operations.maintenance.request.create', 'operations.maintenance.request.verify', 'operations.supply.catalog.create', 'operations.supply.requisition.create', 'operations.supply.requisition.decide', 'clinical.intelligence.assessment.create', 'clinical.intelligence.hypothesis.feedback', 'clinical.outcome.reconcile', 'clinical.outcome.adjudicate', 'clinical.learning.authorization.manage', 'clinical.learning.eligibility.evaluate']::text[]));

ALTER TABLE audit.access_events
  DROP CONSTRAINT IF EXISTS access_events_resource_type_check;
ALTER TABLE audit.access_events
  ADD CONSTRAINT access_events_resource_type_check
  CHECK (resource_type = ANY (ARRAY['patient', 'encounter', 'authorization', 'bed', 'bed_assignment', 'capture_import', 'capture_media_object', 'identity_match_case', 'workflow_definition', 'workflow_instance', 'workflow_task', 'workflow_stage_transition', 'workflow_safety_evaluation', 'workflow_task_evidence', 'workflow_handoff', 'workflow_task_sla_event', 'institution_profile', 'commissioning_preflight', 'piset_import_batch', 'piset_alert', 'piset_operational_capacity', 'maintenance_asset', 'maintenance_request', 'supply_catalog_item', 'supply_requisition', 'hospital_service', 'workforce_assignment', 'workforce_lifecycle_profile', 'workforce_access_block', 'workforce_identity_link', 'patient_care_team_assignment', 'partner_connector', 'partner_connector_target', 'partner_poll_job', 'partner_shadow_observation', 'partner_worker_capacity_policy', 'clinical_assessment_snapshot', 'clinical_hypothesis_feedback', 'clinical_outcome_reconciliation', 'clinical_diagnostic_adjudication', 'clinical_learning_authorization', 'clinical_learning_eligibility']::text[]));

ALTER TABLE integration.outbox_events
  DROP CONSTRAINT IF EXISTS outbox_events_aggregate_type_check;
ALTER TABLE integration.outbox_events
  ADD CONSTRAINT outbox_events_aggregate_type_check
  CHECK (aggregate_type = ANY (ARRAY['patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance']::text[]));

ALTER TABLE integration.inbox_messages
  DROP CONSTRAINT IF EXISTS inbox_messages_aggregate_type_check;
ALTER TABLE integration.inbox_messages
  ADD CONSTRAINT inbox_messages_aggregate_type_check
  CHECK (aggregate_type = ANY (ARRAY['patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance']::text[]));

ALTER TABLE integration.consumer_aggregate_positions
  DROP CONSTRAINT IF EXISTS consumer_aggregate_positions_aggregate_type_check;
ALTER TABLE integration.consumer_aggregate_positions
  ADD CONSTRAINT consumer_aggregate_positions_aggregate_type_check
  CHECK (aggregate_type = ANY (ARRAY['patient', 'encounter', 'capture_import', 'capture_media_object', 'workflow', 'clinical_assessment', 'clinical_outcome', 'clinical_learning_governance']::text[]));

CREATE SCHEMA IF NOT EXISTS clinical_intelligence;

-- Composite FK target required to bind clinical snapshots to an exact encounter/patient/purpose.
CREATE UNIQUE INDEX IF NOT EXISTS encounters_clinical_intelligence_scope_uq
  ON patient_administration.encounters
    (tenant_id, facility_id, purpose_code, patient_id, id);

CREATE TABLE clinical_intelligence.assessment_snapshots (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'treatment' CHECK (purpose_code = 'treatment'),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  model_id text NOT NULL CHECK (model_id ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}$'),
  model_version text NOT NULL CHECK (length(model_version) BETWEEN 1 AND 128),
  model_artifact_sha256 text NOT NULL CHECK (model_artifact_sha256 ~ '^[a-f0-9]{64}$'),
  context_snapshot_ref text NOT NULL CHECK (context_snapshot_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  context_snapshot_sha256 text NOT NULL CHECK (context_snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  context_as_of timestamptz NOT NULL,
  knowledge_package_version text NOT NULL CHECK (length(knowledge_package_version) BETWEEN 1 AND 128),
  calibration_profile_version text CHECK (
    calibration_profile_version IS NULL OR length(calibration_profile_version) BETWEEN 1 AND 128
  ),
  uncertainty_status text NOT NULL CHECK (uncertainty_status IN (
    'within_domain', 'out_of_distribution', 'insufficient_data', 'not_calibrated'
  )),
  intended_use_code text NOT NULL CHECK (intended_use_code IN (
    'clinical_decision_support', 'workflow_navigation', 'silent_evaluation'
  )),
  hypothesis_set_version integer NOT NULL DEFAULT 1 CHECK (hypothesis_set_version >= 1),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, id),
  UNIQUE (tenant_id, facility_id, purpose_code, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, patient_id, encounter_id)
    REFERENCES patient_administration.encounters
      (tenant_id, facility_id, purpose_code, patient_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes
      (tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject)
);

CREATE INDEX clinical_assessment_patient_timeline_idx
  ON clinical_intelligence.assessment_snapshots
    (tenant_id, facility_id, patient_id, context_as_of DESC, id DESC);

CREATE INDEX clinical_assessment_encounter_timeline_idx
  ON clinical_intelligence.assessment_snapshots
    (tenant_id, facility_id, encounter_id, created_at DESC, id DESC);

CREATE TABLE clinical_intelligence.assessment_hypotheses (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'treatment' CHECK (purpose_code = 'treatment'),
  assessment_id uuid NOT NULL,
  hypothesis_id uuid NOT NULL DEFAULT gen_random_uuid(),
  rank integer NOT NULL CHECK (rank BETWEEN 1 AND 100),
  concept_code text NOT NULL CHECK (length(concept_code) BETWEEN 1 AND 128),
  code_system text NOT NULL CHECK (code_system ~ '^https?://'),
  display text NOT NULL CHECK (length(trim(display)) BETWEEN 2 AND 240),
  probability numeric(7,6) CHECK (probability IS NULL OR probability BETWEEN 0 AND 1),
  probability_status text NOT NULL CHECK (probability_status IN (
    'calibrated', 'not_calibrated', 'not_applicable', 'suppressed'
  )),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(evidence_refs) = 'array'),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, assessment_id, hypothesis_id),
  UNIQUE (tenant_id, facility_id, purpose_code, assessment_id, rank),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, assessment_id)
    REFERENCES clinical_intelligence.assessment_snapshots
      (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (probability_status = 'calibrated' AND probability IS NOT NULL)
    OR
    (probability_status <> 'calibrated' AND probability IS NULL)
  )
);

CREATE TABLE clinical_intelligence.hypothesis_feedback_events (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'treatment' CHECK (purpose_code = 'treatment'),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  assessment_id uuid NOT NULL,
  hypothesis_id uuid,
  decision text NOT NULL CHECK (decision IN (
    'accepted_as_relevant', 'rejected_as_not_relevant', 'modified_by_physician',
    'added_by_physician', 'deferred_for_information', 'prioritized_for_evaluation',
    'clinically_confirmed', 'clinically_ruled_out', 'unresolved_at_closure'
  )),
  reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  rationale text CHECK (rationale IS NULL OR length(rationale) <= 3000),
  evidence_refs jsonb NOT NULL CHECK (jsonb_typeof(evidence_refs) = 'array'),
  clinician_hypothesis jsonb CHECK (
    clinician_hypothesis IS NULL OR jsonb_typeof(clinician_hypothesis) = 'object'
  ),
  expected_hypothesis_set_version integer NOT NULL CHECK (expected_hypothesis_set_version >= 1),
  resulting_hypothesis_set_version integer NOT NULL CHECK (
    resulting_hypothesis_set_version = expected_hypothesis_set_version + 1
  ),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9._~-]{8,128}$'),
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  actor_issuer text NOT NULL,
  actor_subject text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, assessment_id, resulting_hypothesis_set_version),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, assessment_id)
    REFERENCES clinical_intelligence.assessment_snapshots
      (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, patient_id, encounter_id, assessment_id)
    REFERENCES clinical_intelligence.assessment_snapshots
      (tenant_id, facility_id, purpose_code, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, assessment_id, hypothesis_id)
    REFERENCES clinical_intelligence.assessment_hypotheses
      (tenant_id, facility_id, purpose_code, assessment_id, hypothesis_id),
  FOREIGN KEY (actor_issuer, actor_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (decision = 'added_by_physician' AND hypothesis_id IS NULL AND clinician_hypothesis IS NOT NULL)
    OR
    (decision = 'modified_by_physician' AND hypothesis_id IS NOT NULL AND clinician_hypothesis IS NOT NULL)
    OR
    (decision NOT IN ('added_by_physician', 'modified_by_physician')
      AND hypothesis_id IS NOT NULL AND clinician_hypothesis IS NULL)
  ),
  CHECK (
    decision NOT IN ('clinically_confirmed', 'clinically_ruled_out')
    OR (rationale IS NOT NULL AND length(trim(rationale)) >= 8
      AND CASE WHEN jsonb_typeof(evidence_refs) = 'array'
        THEN jsonb_array_length(evidence_refs) >= 1 ELSE false END)
  )
);

CREATE INDEX clinical_hypothesis_feedback_assessment_idx
  ON clinical_intelligence.hypothesis_feedback_events
    (tenant_id, facility_id, assessment_id, resulting_hypothesis_set_version);

CREATE TABLE clinical_intelligence.outcome_reconciliations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL DEFAULT 'treatment' CHECK (purpose_code = 'treatment'),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  record_version integer NOT NULL CHECK (record_version >= 1),
  supersedes_outcome_id uuid,
  signed_discharge_document_ref text NOT NULL CHECK (
    signed_discharge_document_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  signed_discharge_document_version integer NOT NULL CHECK (signed_discharge_document_version >= 1),
  signed_discharge_document_sha256 text CHECK (
    signed_discharge_document_sha256 IS NULL OR signed_discharge_document_sha256 ~ '^[a-f0-9]{64}$'
  ),
  diagnostic_resolution text NOT NULL CHECK (diagnostic_resolution IN (
    'diagnosis_established', 'partially_resolved', 'undetermined'
  )),
  primary_diagnosis jsonb,
  secondary_diagnoses jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(secondary_diagnoses) = 'array'),
  disposition text NOT NULL CHECK (disposition IN (
    'home', 'transfer_to_another_facility', 'referral',
    'left_against_medical_advice', 'death', 'other_documented'
  )),
  pending_result_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(pending_result_refs) = 'array'),
  unresolved_items jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(unresolved_items) = 'array'),
  follow_up_required boolean NOT NULL,
  follow_up_plan_ref text CHECK (
    follow_up_plan_ref IS NULL OR follow_up_plan_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  treatment_response_ref text CHECK (
    treatment_response_ref IS NULL OR treatment_response_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, encounter_id, record_version),
  UNIQUE (tenant_id, facility_id, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, patient_id, encounter_id)
    REFERENCES patient_administration.encounters
      (tenant_id, facility_id, purpose_code, patient_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes
      (tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, supersedes_outcome_id)
    REFERENCES clinical_intelligence.outcome_reconciliations
      (tenant_id, facility_id, patient_id, encounter_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (record_version = 1 AND supersedes_outcome_id IS NULL)
    OR
    (record_version > 1 AND supersedes_outcome_id IS NOT NULL)
  ),
  CHECK (
    (diagnostic_resolution = 'diagnosis_established' AND jsonb_typeof(primary_diagnosis) = 'object')
    OR
    (diagnostic_resolution = 'partially_resolved'
      AND (primary_diagnosis IS NULL OR jsonb_typeof(primary_diagnosis) = 'object'))
    OR
    (diagnostic_resolution = 'undetermined' AND primary_diagnosis IS NULL)
  ),
  CHECK (
    CASE WHEN jsonb_typeof(pending_result_refs) = 'array'
      THEN (jsonb_array_length(pending_result_refs) = 0
        OR (follow_up_required = true AND follow_up_plan_ref IS NOT NULL))
      ELSE false END
  ),
  CHECK (follow_up_required = false OR follow_up_plan_ref IS NOT NULL),
  CHECK (follow_up_required = true OR follow_up_plan_ref IS NULL)
);

CREATE INDEX clinical_outcome_encounter_history_idx
  ON clinical_intelligence.outcome_reconciliations
    (tenant_id, facility_id, encounter_id, record_version DESC);

CREATE TABLE clinical_intelligence.learning_data_use_authorizations (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  authorization_chain_id uuid NOT NULL DEFAULT gen_random_uuid(),
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  supersedes_authorization_id uuid,
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  source_outcome_id uuid NOT NULL,
  use_type text NOT NULL CHECK (use_type IN (
    'diagnostic_adjudication', 'quality_evaluation', 'safety_analysis',
    'model_development', 'model_validation', 'model_recalibration'
  )),
  status text NOT NULL CHECK (status IN ('approved', 'revoked')),
  basis_code text NOT NULL CHECK (basis_code IN (
    'institutional_quality_authority', 'research_ethics_approval',
    'documented_consent', 'other_approved_legal_basis'
  )),
  legal_basis_ref text NOT NULL CHECK (
    legal_basis_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  privacy_assessment_ref text NOT NULL CHECK (
    privacy_assessment_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  authority_record_ref text NOT NULL CHECK (
    authority_record_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  decision_reason_code text NOT NULL CHECK (decision_reason_code ~ '^[a-z][a-z0-9_-]{2,63}$'),
  created_by_issuer text NOT NULL,
  created_by_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  UNIQUE (tenant_id, facility_id, purpose_code, authorization_chain_id, id),
  UNIQUE (tenant_id, facility_id, purpose_code, authorization_chain_id, record_version),
  UNIQUE (tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, source_outcome_id, use_type),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, source_outcome_id)
    REFERENCES clinical_intelligence.outcome_reconciliations
      (tenant_id, facility_id, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes
      (tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (
    tenant_id, facility_id, purpose_code, authorization_chain_id, supersedes_authorization_id
  ) REFERENCES clinical_intelligence.learning_data_use_authorizations
    (tenant_id, facility_id, purpose_code, authorization_chain_id, id),
  FOREIGN KEY (created_by_issuer, created_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (record_version = 1 AND supersedes_authorization_id IS NULL AND status = 'approved')
    OR
    (record_version > 1 AND supersedes_authorization_id IS NOT NULL)
  ),
  CHECK (
    (status = 'approved' AND decision_reason_code NOT LIKE 'revoked_%')
    OR
    (status = 'revoked' AND decision_reason_code LIKE 'revoked_%')
  )
);

CREATE INDEX clinical_learning_authorization_lookup_idx
  ON clinical_intelligence.learning_data_use_authorizations
    (tenant_id, facility_id, purpose_code, patient_id, encounter_id, use_type, record_version DESC);

CREATE TABLE clinical_intelligence.diagnostic_adjudications (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  source_outcome_id uuid NOT NULL,
  data_use_authorization_id uuid NOT NULL,
  use_type text NOT NULL DEFAULT 'diagnostic_adjudication' CHECK (use_type = 'diagnostic_adjudication'),
  diagnosis_ref text NOT NULL CHECK (diagnosis_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'),
  verdict text NOT NULL CHECK (verdict IN (
    'confirmed_against_reference', 'supported_without_definitive_reference',
    'provisional', 'indeterminate', 'refuted', 'not_verifiable'
  )),
  reference_standard text NOT NULL CHECK (reference_standard IN (
    'histopathology', 'microbiology', 'validated_imaging_criteria',
    'operative_finding', 'independent_expert_panel', 'longitudinal_follow_up',
    'predefined_clinical_criteria', 'administrative_coding_only', 'none'
  )),
  evidence_refs jsonb NOT NULL CHECK (jsonb_typeof(evidence_refs) = 'array'),
  rationale text NOT NULL CHECK (length(trim(rationale)) BETWEEN 8 AND 4000),
  expected_outcome_version integer NOT NULL CHECK (expected_outcome_version >= 1),
  reviewer_issuer text NOT NULL,
  reviewer_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, data_use_authorization_id,
    patient_id, encounter_id, source_outcome_id, use_type)
    REFERENCES clinical_intelligence.learning_data_use_authorizations
      (tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, source_outcome_id, use_type),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, source_outcome_id)
    REFERENCES clinical_intelligence.outcome_reconciliations
      (tenant_id, facility_id, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes
      (tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (reviewer_issuer, reviewer_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    verdict NOT IN ('confirmed_against_reference', 'refuted')
    OR (
      CASE WHEN jsonb_typeof(evidence_refs) = 'array'
        THEN jsonb_array_length(evidence_refs) >= 1 ELSE false END
      AND reference_standard NOT IN ('administrative_coding_only', 'none')
    )
  ),
  CHECK (
    verdict <> 'confirmed_against_reference'
    OR reference_standard IN (
      'histopathology', 'microbiology', 'validated_imaging_criteria',
      'operative_finding', 'independent_expert_panel'
    )
  ),
  CHECK (
    reference_standard <> 'none'
    OR verdict IN ('indeterminate', 'not_verifiable')
  )
);

CREATE INDEX clinical_diagnostic_adjudication_outcome_idx
  ON clinical_intelligence.diagnostic_adjudications
    (tenant_id, facility_id, source_outcome_id, created_at DESC);

CREATE TABLE clinical_intelligence.learning_eligibility_decisions (
  tenant_id uuid NOT NULL,
  facility_id uuid NOT NULL,
  purpose_code text NOT NULL CHECK (purpose_code IN ('quality', 'research')),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL,
  encounter_id uuid NOT NULL,
  source_outcome_id uuid NOT NULL,
  data_use_authorization_id uuid NOT NULL,
  expected_outcome_version integer NOT NULL CHECK (expected_outcome_version >= 1),
  use_type text NOT NULL CHECK (use_type IN (
    'quality_evaluation', 'safety_analysis',
    'model_development', 'model_validation', 'model_recalibration'
  )),
  status text NOT NULL CHECK (status IN ('eligible', 'deferred', 'ineligible')),
  reason_codes jsonb NOT NULL CHECK (
    CASE WHEN jsonb_typeof(reason_codes) = 'array'
      THEN jsonb_array_length(reason_codes) BETWEEN 1 AND 30 ELSE false END
  ),
  eligibility_policy_ref text NOT NULL CHECK (
    eligibility_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  eligibility_policy_version integer NOT NULL CHECK (eligibility_policy_version >= 1),
  source_manifest_ref text NOT NULL CHECK (
    source_manifest_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  diagnostic_adjudication_refs jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(diagnostic_adjudication_refs) = 'array'),
  patient_level_partition_policy_ref text CHECK (
    patient_level_partition_policy_ref IS NULL OR
    patient_level_partition_policy_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  diagnostic_label_quality text NOT NULL CHECK (diagnostic_label_quality IN (
    'confirmed_against_reference', 'adjudicated_supported',
    'provisional', 'indeterminate', 'not_applicable'
  )),
  dataset_record_ref text CHECK (
    dataset_record_ref IS NULL OR dataset_record_ref ~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$'
  ),
  human_governance_review_required boolean NOT NULL DEFAULT true CHECK (human_governance_review_required),
  evaluated_by_issuer text NOT NULL,
  evaluated_by_subject text NOT NULL,
  evaluated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, facility_id, purpose_code, id),
  FOREIGN KEY (tenant_id, facility_id, purpose_code, data_use_authorization_id,
    patient_id, encounter_id, source_outcome_id, use_type)
    REFERENCES clinical_intelligence.learning_data_use_authorizations
      (tenant_id, facility_id, purpose_code, id, patient_id, encounter_id, source_outcome_id, use_type),
  FOREIGN KEY (tenant_id, facility_id, patient_id, encounter_id, source_outcome_id)
    REFERENCES clinical_intelligence.outcome_reconciliations
      (tenant_id, facility_id, patient_id, encounter_id, id),
  FOREIGN KEY (tenant_id, patient_id, facility_id, purpose_code)
    REFERENCES patient_administration.patient_access_scopes
      (tenant_id, patient_id, facility_id, purpose_code),
  FOREIGN KEY (evaluated_by_issuer, evaluated_by_subject)
    REFERENCES identity.principals(issuer, subject),
  CHECK (
    (status = 'eligible' AND dataset_record_ref IS NOT NULL)
    OR
    (status IN ('deferred', 'ineligible') AND dataset_record_ref IS NULL)
  ),
  CHECK (
    use_type NOT IN ('model_development', 'model_validation', 'model_recalibration')
    OR (
      patient_level_partition_policy_ref IS NOT NULL
      AND CASE WHEN jsonb_typeof(diagnostic_adjudication_refs) = 'array'
        THEN jsonb_array_length(diagnostic_adjudication_refs) >= 1 ELSE false END
      AND diagnostic_label_quality IN ('confirmed_against_reference', 'adjudicated_supported')
    )
  )
);

CREATE INDEX clinical_learning_eligibility_outcome_idx
  ON clinical_intelligence.learning_eligibility_decisions
    (tenant_id, facility_id, source_outcome_id, use_type, evaluated_at DESC);

-- Enforce sequential authorization versions. Revocation and re-authorization are new rows.
CREATE OR REPLACE FUNCTION clinical_intelligence.guard_authorization_chain()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, clinical_intelligence
AS $function$
DECLARE
  previous_row clinical_intelligence.learning_data_use_authorizations%ROWTYPE;
BEGIN
  IF NEW.record_version = 1 THEN
    IF NEW.supersedes_authorization_id IS NOT NULL OR NEW.status <> 'approved' THEN
      RAISE EXCEPTION 'first data-use authorization version must be approved and cannot supersede another record'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.tenant_id::text || ':' || NEW.facility_id::text || ':clinical_data_use_authorization:' || NEW.authorization_chain_id::text, 0
  ));

  SELECT * INTO previous_row
    FROM clinical_intelligence.learning_data_use_authorizations
   WHERE tenant_id = NEW.tenant_id
     AND facility_id = NEW.facility_id
     AND purpose_code = NEW.purpose_code
     AND authorization_chain_id = NEW.authorization_chain_id
     AND id = NEW.supersedes_authorization_id;

  IF NOT FOUND
     OR previous_row.record_version + 1 <> NEW.record_version
     OR previous_row.patient_id <> NEW.patient_id
     OR previous_row.encounter_id <> NEW.encounter_id
     OR previous_row.source_outcome_id <> NEW.source_outcome_id
     OR previous_row.use_type <> NEW.use_type
     OR previous_row.status = NEW.status THEN
    RAISE EXCEPTION 'data-use authorization must append the next version in the same chain and change status'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$function$;

CREATE TRIGGER learning_data_use_authorization_version_guard
  BEFORE INSERT ON clinical_intelligence.learning_data_use_authorizations
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.guard_authorization_chain();

-- Corrections to outcomes create a linked version instead of changing a prior attestation.
CREATE OR REPLACE FUNCTION clinical_intelligence.guard_outcome_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, clinical_intelligence
AS $function$
DECLARE
  previous_version integer;
BEGIN
  IF NEW.record_version = 1 THEN
    IF NEW.supersedes_outcome_id IS NOT NULL THEN
      RAISE EXCEPTION 'first clinical outcome version cannot supersede another record'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    NEW.tenant_id::text || ':' || NEW.facility_id::text || ':clinical_encounter_outcome:' || NEW.encounter_id::text, 0
  ));

  SELECT record_version INTO previous_version
    FROM clinical_intelligence.outcome_reconciliations
   WHERE tenant_id = NEW.tenant_id
     AND facility_id = NEW.facility_id
     AND patient_id = NEW.patient_id
     AND encounter_id = NEW.encounter_id
     AND id = NEW.supersedes_outcome_id;

  IF previous_version IS NULL OR previous_version + 1 <> NEW.record_version THEN
    RAISE EXCEPTION 'clinical outcome amendment must supersede the immediately preceding version'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$function$;

CREATE TRIGGER clinical_outcome_version_guard
  BEFORE INSERT ON clinical_intelligence.outcome_reconciliations
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.guard_outcome_version();

-- These source and adjudication records are append-only. No runtime UPDATE/DELETE grants are issued.
CREATE OR REPLACE FUNCTION clinical_intelligence.reject_historical_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION 'clinical intelligence history is append-only; create a new linked version'
    USING ERRCODE = '42501';
END
$function$;

CREATE TRIGGER clinical_assessment_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.assessment_snapshots
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_historical_mutation();
CREATE TRIGGER clinical_hypothesis_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.assessment_hypotheses
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_historical_mutation();
CREATE TRIGGER clinical_feedback_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.hypothesis_feedback_events
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_historical_mutation();
CREATE TRIGGER clinical_outcome_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.outcome_reconciliations
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_historical_mutation();
CREATE TRIGGER clinical_authorization_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.learning_data_use_authorizations
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_historical_mutation();
CREATE TRIGGER clinical_adjudication_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.diagnostic_adjudications
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_historical_mutation();
CREATE TRIGGER clinical_eligibility_append_only
  BEFORE UPDATE OR DELETE ON clinical_intelligence.learning_eligibility_decisions
  FOR EACH ROW EXECUTE FUNCTION clinical_intelligence.reject_historical_mutation();

-- Force RLS even when a table owner is used by a service role.
DO $rls$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'assessment_snapshots', 'assessment_hypotheses',
    'hypothesis_feedback_events', 'outcome_reconciliations',
    'learning_data_use_authorizations', 'diagnostic_adjudications',
    'learning_eligibility_decisions'
  ] LOOP
    EXECUTE format('ALTER TABLE clinical_intelligence.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE clinical_intelligence.%I FORCE ROW LEVEL SECURITY', table_name);
  END LOOP;
END
$rls$;

-- Clinical-care records: treatment purpose plus an unexpired patient/facility scope.
CREATE POLICY clinical_assessment_select ON clinical_intelligence.assessment_snapshots
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.intelligence.assessment.read',
      'clinical.intelligence.assessment.create',
      'clinical.intelligence.hypothesis.feedback.read',
      'clinical.intelligence.hypothesis.feedback',
      'clinical.outcome.read', 'clinical.outcome.reconcile'
    )
    AND patient_administration.actor_has_active_care_team_access(
      assessment_snapshots.tenant_id, assessment_snapshots.facility_id, assessment_snapshots.patient_id,
      NULLIF(current_setting('medflow.service_id', true), '')::uuid,
      assessment_snapshots.purpose_code
    )
  );

CREATE POLICY clinical_assessment_insert ON clinical_intelligence.assessment_snapshots
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) = 'clinical.intelligence.assessment.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND patient_administration.actor_has_active_care_team_access(
      assessment_snapshots.tenant_id, assessment_snapshots.facility_id, assessment_snapshots.patient_id,
      NULLIF(current_setting('medflow.service_id', true), '')::uuid,
      assessment_snapshots.purpose_code
    )
  );

CREATE POLICY clinical_hypothesis_select ON clinical_intelligence.assessment_hypotheses
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.intelligence.assessment.read',
      'clinical.intelligence.assessment.create',
      'clinical.intelligence.hypothesis.feedback.read',
      'clinical.intelligence.hypothesis.feedback'
    )
    AND EXISTS (
      SELECT 1 FROM clinical_intelligence.assessment_snapshots a
       WHERE a.tenant_id = assessment_hypotheses.tenant_id
         AND a.facility_id = assessment_hypotheses.facility_id
         AND a.purpose_code = assessment_hypotheses.purpose_code
         AND a.id = assessment_hypotheses.assessment_id
         AND patient_administration.actor_has_active_care_team_access(
           a.tenant_id, a.facility_id, a.patient_id,
           NULLIF(current_setting('medflow.service_id', true), '')::uuid,
           a.purpose_code
         )
    )
  );

CREATE POLICY clinical_hypothesis_insert ON clinical_intelligence.assessment_hypotheses
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) = 'clinical.intelligence.assessment.create'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM clinical_intelligence.assessment_snapshots a
       WHERE a.tenant_id = assessment_hypotheses.tenant_id
         AND a.facility_id = assessment_hypotheses.facility_id
         AND a.purpose_code = assessment_hypotheses.purpose_code
         AND a.id = assessment_hypotheses.assessment_id
         AND patient_administration.actor_has_active_care_team_access(
           a.tenant_id, a.facility_id, a.patient_id,
           NULLIF(current_setting('medflow.service_id', true), '')::uuid,
           a.purpose_code
         )
    )
  );

CREATE POLICY clinical_feedback_select ON clinical_intelligence.hypothesis_feedback_events
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.intelligence.hypothesis.feedback.read',
      'clinical.intelligence.hypothesis.feedback',
      'clinical.outcome.read', 'clinical.outcome.reconcile'
    )
    AND patient_administration.actor_has_active_care_team_access(
      hypothesis_feedback_events.tenant_id, hypothesis_feedback_events.facility_id, hypothesis_feedback_events.patient_id,
      NULLIF(current_setting('medflow.service_id', true), '')::uuid,
      hypothesis_feedback_events.purpose_code
    )
  );

CREATE POLICY clinical_feedback_insert ON clinical_intelligence.hypothesis_feedback_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) = 'clinical.intelligence.hypothesis.feedback'
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND patient_administration.actor_has_active_care_team_access(
      hypothesis_feedback_events.tenant_id, hypothesis_feedback_events.facility_id, hypothesis_feedback_events.patient_id,
      NULLIF(current_setting('medflow.service_id', true), '')::uuid,
      hypothesis_feedback_events.purpose_code
    )
  );

CREATE POLICY clinical_outcome_select ON clinical_intelligence.outcome_reconciliations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.outcome.read', 'clinical.outcome.reconcile'
    )
    AND patient_administration.actor_has_active_care_team_access(
      outcome_reconciliations.tenant_id, outcome_reconciliations.facility_id, outcome_reconciliations.patient_id,
      NULLIF(current_setting('medflow.service_id', true), '')::uuid,
      outcome_reconciliations.purpose_code
    )
  );

CREATE POLICY clinical_outcome_insert ON clinical_intelligence.outcome_reconciliations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) = 'treatment'
    AND current_setting('medflow.permission_code', true) = 'clinical.outcome.reconcile'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND patient_administration.actor_has_active_care_team_access(
      outcome_reconciliations.tenant_id, outcome_reconciliations.facility_id, outcome_reconciliations.patient_id,
      NULLIF(current_setting('medflow.service_id', true), '')::uuid,
      outcome_reconciliations.purpose_code
    )
  );

CREATE POLICY clinical_outcome_secondary_use_select ON clinical_intelligence.outcome_reconciliations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = 'treatment'
    AND current_setting('medflow.purpose_code', true) IN ('quality', 'research')
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.outcome.adjudicate',
      'clinical.learning.eligibility.evaluate'
    )
    AND EXISTS (
      SELECT 1
        FROM clinical_intelligence.learning_data_use_authorizations a
       WHERE a.tenant_id = outcome_reconciliations.tenant_id
         AND a.facility_id = outcome_reconciliations.facility_id
         AND a.purpose_code = current_setting('medflow.purpose_code', true)
         AND a.patient_id = outcome_reconciliations.patient_id
         AND a.encounter_id = outcome_reconciliations.encounter_id
         AND a.source_outcome_id = outcome_reconciliations.id
         AND a.status = 'approved'
         AND (
           (current_setting('medflow.permission_code', true) = 'clinical.outcome.adjudicate'
             AND a.use_type = 'diagnostic_adjudication')
           OR
           (current_setting('medflow.permission_code', true) = 'clinical.learning.eligibility.evaluate'
             AND a.use_type IN (
               'quality_evaluation', 'safety_analysis',
               'model_development', 'model_validation', 'model_recalibration'
             ))
         )
         AND NOT EXISTS (
           SELECT 1
             FROM clinical_intelligence.learning_data_use_authorizations newer
            WHERE newer.tenant_id = a.tenant_id
              AND newer.facility_id = a.facility_id
              AND newer.purpose_code = a.purpose_code
              AND newer.authorization_chain_id = a.authorization_chain_id
              AND newer.record_version > a.record_version
         )
    )
    AND EXISTS (
      SELECT 1
        FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = outcome_reconciliations.tenant_id
         AND s.patient_id = outcome_reconciliations.patient_id
         AND s.facility_id = outcome_reconciliations.facility_id
         AND s.purpose_code = current_setting('medflow.purpose_code', true)
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );

-- Secondary use is scoped independently through explicit quality/research patient access.
CREATE POLICY clinical_learning_authorization_select ON clinical_intelligence.learning_data_use_authorizations
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code IN ('quality', 'research')
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.learning.authorization.read',
      'clinical.learning.authorization.manage',
      'clinical.outcome.adjudicate',
      'clinical.learning.eligibility.evaluate',
      'clinical.learning.eligibility.read'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = learning_data_use_authorizations.tenant_id
         AND s.patient_id = learning_data_use_authorizations.patient_id
         AND s.facility_id = learning_data_use_authorizations.facility_id
         AND s.purpose_code = learning_data_use_authorizations.purpose_code
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );

CREATE POLICY clinical_learning_authorization_insert ON clinical_intelligence.learning_data_use_authorizations
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code IN ('quality', 'research')
    AND current_setting('medflow.permission_code', true) = 'clinical.learning.authorization.manage'
    AND created_by_issuer = current_setting('medflow.actor_issuer', true)
    AND created_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = learning_data_use_authorizations.tenant_id
         AND s.patient_id = learning_data_use_authorizations.patient_id
         AND s.facility_id = learning_data_use_authorizations.facility_id
         AND s.purpose_code = learning_data_use_authorizations.purpose_code
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );

CREATE POLICY clinical_diagnostic_adjudication_select ON clinical_intelligence.diagnostic_adjudications
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code IN ('quality', 'research')
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.outcome.adjudication.read',
      'clinical.outcome.adjudicate',
      'clinical.learning.eligibility.evaluate',
      'clinical.learning.eligibility.read'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = diagnostic_adjudications.tenant_id
         AND s.patient_id = diagnostic_adjudications.patient_id
         AND s.facility_id = diagnostic_adjudications.facility_id
         AND s.purpose_code = diagnostic_adjudications.purpose_code
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );

CREATE POLICY clinical_diagnostic_adjudication_insert ON clinical_intelligence.diagnostic_adjudications
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code IN ('quality', 'research')
    AND current_setting('medflow.permission_code', true) = 'clinical.outcome.adjudicate'
    AND reviewer_issuer = current_setting('medflow.actor_issuer', true)
    AND reviewer_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1
        FROM clinical_intelligence.learning_data_use_authorizations a
       WHERE a.tenant_id = diagnostic_adjudications.tenant_id
         AND a.facility_id = diagnostic_adjudications.facility_id
         AND a.purpose_code = diagnostic_adjudications.purpose_code
         AND a.id = diagnostic_adjudications.data_use_authorization_id
         AND a.patient_id = diagnostic_adjudications.patient_id
         AND a.encounter_id = diagnostic_adjudications.encounter_id
         AND a.source_outcome_id = diagnostic_adjudications.source_outcome_id
         AND a.use_type = 'diagnostic_adjudication'
         AND a.status = 'approved'
         AND NOT EXISTS (
           SELECT 1
             FROM clinical_intelligence.learning_data_use_authorizations newer
            WHERE newer.tenant_id = a.tenant_id
              AND newer.facility_id = a.facility_id
              AND newer.purpose_code = a.purpose_code
              AND newer.authorization_chain_id = a.authorization_chain_id
              AND newer.record_version > a.record_version
         )
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = diagnostic_adjudications.tenant_id
         AND s.patient_id = diagnostic_adjudications.patient_id
         AND s.facility_id = diagnostic_adjudications.facility_id
         AND s.purpose_code = diagnostic_adjudications.purpose_code
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );

CREATE POLICY clinical_learning_eligibility_select ON clinical_intelligence.learning_eligibility_decisions
  FOR SELECT TO medflow_app
  USING (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code IN ('quality', 'research')
    AND current_setting('medflow.permission_code', true) IN (
      'clinical.learning.eligibility.read',
      'clinical.learning.eligibility.evaluate'
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = learning_eligibility_decisions.tenant_id
         AND s.patient_id = learning_eligibility_decisions.patient_id
         AND s.facility_id = learning_eligibility_decisions.facility_id
         AND s.purpose_code = learning_eligibility_decisions.purpose_code
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );

CREATE POLICY clinical_learning_eligibility_insert ON clinical_intelligence.learning_eligibility_decisions
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND purpose_code IN ('quality', 'research')
    AND current_setting('medflow.permission_code', true) = 'clinical.learning.eligibility.evaluate'
    AND evaluated_by_issuer = current_setting('medflow.actor_issuer', true)
    AND evaluated_by_subject = current_setting('medflow.actor_subject', true)
    AND EXISTS (
      SELECT 1
        FROM clinical_intelligence.learning_data_use_authorizations a
       WHERE a.tenant_id = learning_eligibility_decisions.tenant_id
         AND a.facility_id = learning_eligibility_decisions.facility_id
         AND a.purpose_code = learning_eligibility_decisions.purpose_code
         AND a.id = learning_eligibility_decisions.data_use_authorization_id
         AND a.patient_id = learning_eligibility_decisions.patient_id
         AND a.encounter_id = learning_eligibility_decisions.encounter_id
         AND a.source_outcome_id = learning_eligibility_decisions.source_outcome_id
         AND a.use_type = learning_eligibility_decisions.use_type
         AND a.status = 'approved'
         AND NOT EXISTS (
           SELECT 1
             FROM clinical_intelligence.learning_data_use_authorizations newer
            WHERE newer.tenant_id = a.tenant_id
              AND newer.facility_id = a.facility_id
              AND newer.purpose_code = a.purpose_code
              AND newer.authorization_chain_id = a.authorization_chain_id
              AND newer.record_version > a.record_version
         )
    )
    AND EXISTS (
      SELECT 1 FROM patient_administration.patient_access_scopes s
       WHERE s.tenant_id = learning_eligibility_decisions.tenant_id
         AND s.patient_id = learning_eligibility_decisions.patient_id
         AND s.facility_id = learning_eligibility_decisions.facility_id
         AND s.purpose_code = learning_eligibility_decisions.purpose_code
         AND (s.expires_at IS NULL OR s.expires_at > now())
    )
  );

-- Domain event insertion is a separate permissive policy so existing workflows remain unchanged.
CREATE POLICY outbox_append_clinical_intelligence ON integration.outbox_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND (
      (aggregate_type = 'clinical_assessment'
        AND current_setting('medflow.purpose_code', true) = 'treatment'
        AND current_setting('medflow.permission_code', true) IN (
          'clinical.intelligence.assessment.create',
          'clinical.intelligence.hypothesis.feedback'
        ))
      OR
      (aggregate_type = 'clinical_outcome'
        AND current_setting('medflow.purpose_code', true) = 'treatment'
        AND current_setting('medflow.permission_code', true) = 'clinical.outcome.reconcile')
      OR
      (aggregate_type = 'clinical_learning_governance'
        AND current_setting('medflow.purpose_code', true) IN ('quality', 'research')
        AND current_setting('medflow.permission_code', true) IN (
          'clinical.learning.authorization.manage',
          'clinical.outcome.adjudicate',
          'clinical.learning.eligibility.evaluate'
        ))
    )
  );

CREATE POLICY audit_clinical_intelligence_resources ON audit.access_events
  FOR INSERT TO medflow_app
  WITH CHECK (
    tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid
    AND facility_id = NULLIF(current_setting('medflow.facility_id', true), '')::uuid
    AND actor_issuer = current_setting('medflow.actor_issuer', true)
    AND actor_subject = current_setting('medflow.actor_subject', true)
    AND purpose_code = current_setting('medflow.purpose_code', true)
    AND permission_code = current_setting('medflow.permission_code', true)
    AND resource_type IN (
      'clinical_assessment_snapshot', 'clinical_hypothesis_feedback',
      'clinical_outcome_reconciliation', 'clinical_diagnostic_adjudication',
      'clinical_learning_authorization', 'clinical_learning_eligibility'
    )
  );

GRANT USAGE ON SCHEMA clinical_intelligence TO medflow_app;
GRANT SELECT, INSERT ON
  clinical_intelligence.assessment_snapshots,
  clinical_intelligence.assessment_hypotheses,
  clinical_intelligence.hypothesis_feedback_events,
  clinical_intelligence.outcome_reconciliations,
  clinical_intelligence.learning_data_use_authorizations,
  clinical_intelligence.diagnostic_adjudications,
  clinical_intelligence.learning_eligibility_decisions
TO medflow_app;

REVOKE UPDATE, DELETE ON
  clinical_intelligence.assessment_snapshots,
  clinical_intelligence.assessment_hypotheses,
  clinical_intelligence.hypothesis_feedback_events,
  clinical_intelligence.outcome_reconciliations,
  clinical_intelligence.learning_data_use_authorizations,
  clinical_intelligence.diagnostic_adjudications,
  clinical_intelligence.learning_eligibility_decisions
FROM medflow_app;

