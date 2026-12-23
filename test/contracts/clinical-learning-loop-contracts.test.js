import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({
  allErrors: true,
  strict: true,
  strictRequired: false,
  allowUnionTypes: true,
  validateFormats: true
});
addFormats(ajv);

const ref = "opaque:medflow:ref:001";
const key = "clinical-command-000001";
const now = "2026-12-21T12:00:00Z";

const cases = [
  {
    path: "../../contracts/v1/clinical-hypothesis-feedback.schema.json",
    valid: {
      prediction_ref: "opaque:prediction:001",
      hypothesis_ref: "opaque:hypothesis:001",
      decision: "accepted_as_relevant",
      reason_code: "clinical_compatibility",
      rationale: "Documented findings are compatible.",
      evidence_refs: [ref],
      expected_hypothesis_set_version: 1,
      idempotency_key: key
    },
    invalid: [
      {
        prediction_ref: "opaque:prediction:001",
        decision: "accepted_as_relevant",
        reason_code: "clinical_compatibility",
        evidence_refs: [ref],
        expected_hypothesis_set_version: 1,
        idempotency_key: key
      },
      {
        prediction_ref: "opaque:prediction:001",
        hypothesis_ref: "opaque:hypothesis:001",
        decision: "clinically_confirmed",
        reason_code: "confirmed",
        evidence_refs: [],
        rationale: "No supporting evidence.",
        expected_hypothesis_set_version: 1,
        idempotency_key: key
      },
      {
        prediction_ref: "opaque:prediction:001",
        hypothesis_ref: "opaque:hypothesis:001",
        decision: "accepted_as_relevant",
        reason_code: "accepted",
        evidence_refs: [ref],
        expected_hypothesis_set_version: 1,
        idempotency_key: key,
        actor_ref: "client-supplied-actor"
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-outcome-reconcile.schema.json",
    valid: {
      encounter_ref: "opaque:encounter:001",
      signed_discharge_document_ref: "opaque:clinical-document:discharge-001",
      expected_encounter_version: 4,
      diagnostic_resolution: "diagnosis_established",
      primary_diagnosis: {
        concept_code: "J18.9",
        code_system: "https://hl7.org/fhir/sid/icd-10-cm",
        display: "Pneumonia, unspecified organism",
        certainty: "probable",
        evidence_refs: [ref]
      },
      secondary_diagnoses: [],
      disposition: "home",
      pending_result_refs: [],
      unresolved_items: [],
      follow_up_required: true,
      follow_up_plan_ref: "opaque:follow-up:001",
      idempotency_key: key
    },
    invalid: [
      {
        encounter_ref: "opaque:encounter:001",
        expected_encounter_version: 4,
        diagnostic_resolution: "diagnosis_established",
        secondary_diagnoses: [],
        disposition: "home",
        pending_result_refs: [],
        unresolved_items: [],
        follow_up_required: false,
        idempotency_key: key
      },
      {
        encounter_ref: "opaque:encounter:001",
        signed_discharge_document_ref: "opaque:clinical-document:001",
        expected_encounter_version: 4,
        diagnostic_resolution: "diagnosis_established",
        primary_diagnosis: {
          concept_code: "J18.9",
          code_system: "https://hl7.org/fhir/sid/icd-10-cm",
          display: "Pneumonia",
          certainty: "probable",
          evidence_refs: [ref]
        },
        secondary_diagnoses: [],
        disposition: "home",
        pending_result_refs: [],
        unresolved_items: [],
        follow_up_required: true,
        idempotency_key: key
      },
      {
        encounter_ref: "opaque:encounter:001",
        signed_discharge_document_ref: "opaque:clinical-document:001",
        expected_encounter_version: 4,
        diagnostic_resolution: "undetermined",
        primary_diagnosis: null,
        secondary_diagnoses: [],
        disposition: "home",
        pending_result_refs: ["opaque:lab-result:pending-001"],
        unresolved_items: [],
        follow_up_required: false,
        idempotency_key: key
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-diagnostic-adjudication.schema.json",
    valid: {
      outcome_ref: "opaque:clinical-outcome:001",
      diagnosis_ref: "opaque:diagnosis:001",
      verdict: "confirmed_against_reference",
      reference_standard: "histopathology",
      evidence_refs: [ref],
      rationale: "Reference report meets the predefined standard.",
      expected_outcome_version: 2,
      idempotency_key: key
    },
    invalid: [
      {
        outcome_ref: "opaque:clinical-outcome:001",
        diagnosis_ref: "opaque:diagnosis:001",
        verdict: "confirmed_against_reference",
        reference_standard: "administrative_coding_only",
        evidence_refs: [ref],
        rationale: "Coding label only.",
        expected_outcome_version: 2,
        idempotency_key: key
      },
      {
        outcome_ref: "opaque:clinical-outcome:001",
        diagnosis_ref: "opaque:diagnosis:001",
        verdict: "refuted",
        reference_standard: "none",
        evidence_refs: [],
        rationale: "Not enough evidence.",
        expected_outcome_version: 2,
        idempotency_key: key
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-learning-eligibility-evaluate.schema.json",
    valid: {
      outcome_ref: "opaque:clinical-outcome:001",
      use_type: "model_development",
      eligibility_policy_ref: "opaque:eligibility-policy:001",
      eligibility_policy_version: 1,
      data_use_authorization_ref: "opaque:data-use-authorization:001",
      privacy_assessment_ref: "opaque:privacy-assessment:001",
      source_manifest_ref: "opaque:source-manifest:001",
      diagnostic_adjudication_refs: ["opaque:adjudication:001"],
      patient_level_partition_policy_ref: "opaque:partition-policy:patient-level-v1",
      expected_outcome_version: 2,
      idempotency_key: key
    },
    invalid: [
      {
        outcome_ref: "opaque:clinical-outcome:001",
        use_type: "model_development",
        eligibility_policy_ref: "opaque:eligibility-policy:001",
        eligibility_policy_version: 1,
        data_use_authorization_ref: "opaque:data-use-authorization:001",
        privacy_assessment_ref: "opaque:privacy-assessment:001",
        source_manifest_ref: "opaque:source-manifest:001",
        diagnostic_adjudication_refs: [],
        expected_outcome_version: 2,
        idempotency_key: key
      },
      {
        outcome_ref: "opaque:clinical-outcome:001",
        use_type: "quality_evaluation",
        eligibility_policy_ref: "opaque:eligibility-policy:001",
        eligibility_policy_version: 1,
        privacy_assessment_ref: "opaque:privacy-assessment:001",
        source_manifest_ref: "opaque:source-manifest:001",
        diagnostic_adjudication_refs: [],
        expected_outcome_version: 2,
        idempotency_key: key
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-learning-eligibility-decision.schema.json",
    valid: {
      id: "opaque:eligibility-decision:001",
      outcome_ref: "opaque:clinical-outcome:001",
      use_type: "quality_evaluation",
      status: "eligible",
      reason_codes: ["authorized_quality_evaluation"],
      eligibility_policy_ref: "opaque:eligibility-policy:001",
      eligibility_policy_version: 1,
      data_use_authorization_ref: "opaque:data-use-authorization:001",
      privacy_assessment_ref: "opaque:privacy-assessment:001",
      diagnostic_label_quality: "not_applicable",
      source_manifest_ref: "opaque:source-manifest:quality-001",
      diagnostic_adjudication_refs: [],
      evaluated_at: now,
      human_governance_review_required: true
    },
    invalid: [
      {
        id: "opaque:eligibility-decision:001",
        outcome_ref: "opaque:clinical-outcome:001",
        use_type: "model_development",
        status: "eligible",
        reason_codes: ["eligible"],
        eligibility_policy_ref: "opaque:eligibility-policy:001",
        eligibility_policy_version: 1,
        data_use_authorization_ref: "opaque:data-use-authorization:001",
        privacy_assessment_ref: "opaque:privacy-assessment:001",
        diagnostic_label_quality: "indeterminate",
        source_manifest_ref: "opaque:source-manifest:001",
        diagnostic_adjudication_refs: ["opaque:adjudication:001"],
        patient_level_partition_policy_ref: "opaque:partition-policy:patient-level-v1",
        evaluated_at: now,
        human_governance_review_required: true
      },
      {
        id: "opaque:eligibility-decision:001",
        outcome_ref: "opaque:clinical-outcome:001",
        use_type: "model_development",
        status: "eligible",
        reason_codes: ["eligible"],
        eligibility_policy_ref: "opaque:eligibility-policy:001",
        eligibility_policy_version: 1,
        data_use_authorization_ref: "opaque:data-use-authorization:001",
        privacy_assessment_ref: "opaque:privacy-assessment:001",
        diagnostic_label_quality: "confirmed_against_reference",
        source_manifest_ref: "opaque:source-manifest:001",
        diagnostic_adjudication_refs: ["opaque:adjudication:001"],
        patient_level_partition_policy_ref: "opaque:partition-policy:patient-level-v1",
        evaluated_at: now,
        human_governance_review_required: true,
        dataset_record_ref: "opaque:dataset-record:001",
        raw_patient_identifier: "123456"
      }
    ]
  }
];

for (const entry of cases) {
  test(entry.path, async () => {
    const schema = JSON.parse(await readFile(new URL(entry.path, import.meta.url), "utf8"));
    const validate = ajv.compile(schema);
    assert.equal(validate(entry.valid), true, JSON.stringify(validate.errors));
    for (const invalid of entry.invalid) {
      assert.equal(validate(invalid), false, entry.path + " unexpectedly accepted " + JSON.stringify(invalid));
    }
  });
}

test("physician-added hypotheses require a clinician-specified candidate", async () => {
  const schema = JSON.parse(await readFile(new URL(cases[0].path, import.meta.url), "utf8"));
  const validate = ajv.compile(schema);
  const payload = JSON.parse(JSON.stringify(cases[0].valid));
  payload.decision = "added_by_physician";
  delete payload.hypothesis_ref;
  payload.clinician_hypothesis = {
    concept_code: "R50.9",
    code_system: "https://hl7.org/fhir/sid/icd-10-cm",
    display: "Fever, unspecified",
    certainty: "possible",
    evidence_refs: [ref]
  };
  assert.equal(validate(payload), true, JSON.stringify(validate.errors));
  delete payload.clinician_hypothesis;
  assert.equal(validate(payload), false);
});

test("undetermined outcomes preserve pending results and require a follow-up plan", async () => {
  const schema = JSON.parse(await readFile(new URL(cases[1].path, import.meta.url), "utf8"));
  const validate = ajv.compile(schema);
  const payload = {
    encounter_ref: "opaque:encounter:002",
    signed_discharge_document_ref: "opaque:clinical-document:discharge-002",
    expected_encounter_version: 2,
    diagnostic_resolution: "undetermined",
    primary_diagnosis: null,
    secondary_diagnoses: [],
    disposition: "home",
    pending_result_refs: ["opaque:lab-result:pending-002"],
    unresolved_items: [{
      item_code: "pending_reference_result",
      task_ref: "opaque:task:follow-up-002",
      safety_relevance: "time_sensitive",
      due_at: now
    }],
    follow_up_required: true,
    follow_up_plan_ref: "opaque:follow-up:002",
    idempotency_key: key
  };
  assert.equal(validate(payload), true, JSON.stringify(validate.errors));
});

test("eligibility does not claim that a dataset snapshot has already been created", async () => {
  const schema = JSON.parse(await readFile(new URL(cases[4].path, import.meta.url), "utf8"));
  const validate = ajv.compile(schema);
  const eligible = JSON.parse(JSON.stringify(cases[4].valid));
  assert.equal(validate(eligible), true, JSON.stringify(validate.errors));

  const predictiveEligible = JSON.parse(JSON.stringify(cases[4].valid));
  predictiveEligible.use_type = "model_development";
  predictiveEligible.diagnostic_label_quality = "adjudicated_supported";
  predictiveEligible.diagnostic_adjudication_refs = ["opaque:adjudication:001"];
  predictiveEligible.patient_level_partition_policy_ref = "opaque:partition-policy:patient-level-v1";
  assert.equal(validate(predictiveEligible), true, JSON.stringify(validate.errors));

  const predictiveDeferred = JSON.parse(JSON.stringify(predictiveEligible));
  predictiveDeferred.status = "deferred";
  predictiveDeferred.diagnostic_label_quality = "indeterminate";
  assert.equal(validate(predictiveDeferred), true, JSON.stringify(validate.errors));

  const deferred = JSON.parse(JSON.stringify(cases[4].valid));
  deferred.status = "deferred";
  assert.equal(validate(deferred), true, JSON.stringify(validate.errors));
  const falseDatasetClaim = JSON.parse(JSON.stringify(cases[4].valid));
  falseDatasetClaim.dataset_record_ref = "opaque:dataset-record:not-yet-created";
  assert.equal(validate(falseDatasetClaim), false);
});

test("contracts reject client-supplied actor metadata", async () => {
  for (const index of [0, 1, 2, 3, 4]) {
    const schema = JSON.parse(await readFile(new URL(cases[index].path, import.meta.url), "utf8"));
    const validate = ajv.compile(schema);
    const payload = JSON.parse(JSON.stringify(cases[index].valid));
    payload.actor_ref = "client-actor";
    assert.equal(validate(payload), false);
  }
});
