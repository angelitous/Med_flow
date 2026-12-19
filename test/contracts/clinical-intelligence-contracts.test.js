import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true, validateFormats: true });
addFormats(ajv);

const ref = "opaque:medflow:ref:001";
const key = "request-key-000000001";
const now = "2026-12-18T12:00:00Z";

const cases = [
  {
    path: "../../contracts/v1/clinical-evolution-draft-create.schema.json",
    valid: {
      patient_ref: ref,
      encounter_ref: "opaque:medflow:encounter:001",
      note_type: "daily_inpatient_evolution",
      template_ref: "opaque:medflow:template:daily-evolution",
      template_version: 2,
      policy_ref: "opaque:medflow:policy:evolution-v1",
      input_modes: ["voice", "free_text"],
      source_refs: [ref, "opaque:medflow:transcript:001"],
      sections: [
        {
          section_code: "interval_history",
          state: "present",
          content: "Patient reports improvement since the previous assessment.",
          evidence_refs: ["opaque:medflow:transcript:001"],
          clinical_effective_at: now
        },
        {
          section_code: "objective",
          state: "not_assessed",
          content: "",
          evidence_refs: [],
          exception_reason_code: "not_performed"
        }
      ],
      expected_encounter_version: 4,
      review_state: "draft",
      human_review_required: true,
      idempotency_key: key
    },
    invalid: [
      {
        encounter_ref: ref,
        note_type: "daily_inpatient_evolution",
        template_ref: ref,
        template_version: 1,
        policy_ref: ref,
        input_modes: ["voice"],
        source_refs: [ref],
        sections: [{ section_code: "subjective", state: "present", content: "History", evidence_refs: [ref] }],
        expected_encounter_version: 1,
        review_state: "draft",
        human_review_required: true,
        idempotency_key: key
      },
      {
        patient_ref: ref,
        encounter_ref: ref,
        note_type: "daily_inpatient_evolution",
        template_ref: ref,
        template_version: 1,
        policy_ref: ref,
        input_modes: ["voice"],
        source_refs: [ref],
        sections: [{ section_code: "assessment", state: "present", content: "Assessment", evidence_refs: [ref] }],
        expected_encounter_version: 1,
        review_state: "signed",
        human_review_required: false,
        idempotency_key: key
      },
      {
        patient_ref: ref,
        encounter_ref: ref,
        note_type: "daily_inpatient_evolution",
        template_ref: ref,
        template_version: 1,
        policy_ref: ref,
        input_modes: ["ambient_always_on"],
        source_refs: [ref],
        sections: [{ section_code: "objective", state: "present", content: "Normal", evidence_refs: [] }],
        expected_encounter_version: 1,
        review_state: "draft",
        human_review_required: true,
        idempotency_key: key,
        unsupported_field: true
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-evolution-review.schema.json",
    valid: {
      decision: "accept_for_signing",
      expected_document_version: 3,
      reason_code: "review_completed",
      field_reviews: [
        { field_ref: ref, decision: "accept" },
        { field_ref: "opaque:medflow:fact:002", decision: "clarification_required", reason_code: "source_conflict" }
      ],
      idempotency_key: key
    },
    invalid: [
      {
        decision: "accept_for_signing",
        expected_document_version: 0,
        reason_code: "review_completed",
        field_reviews: [],
        idempotency_key: key
      },
      {
        decision: "reject_draft",
        expected_document_version: 2,
        reason_code: "reject",
        field_reviews: [],
        idempotency_key: key
      },
      {
        decision: "sign_now",
        expected_document_version: 2,
        reason_code: "review_completed",
        field_reviews: [],
        idempotency_key: key
      }
    ]
  },
  {
    path: "../../contracts/v1/census-definition-create.schema.json",
    valid: {
      definition_code: "ward-occupancy-census",
      census_family: "operational_occupancy",
      unit_of_count: "bed",
      purpose_code: "operations",
      scope: { facility_refs: [ref], service_refs: ["opaque:medflow:service:medicine"] },
      as_of_policy: "current_as_of",
      criteria: {
        all_of: [
          { field_code: "encounter.status", operator: "eq", value: "in-progress" },
          { field_code: "bed.assignment_status", operator: "eq", value: "occupied" }
        ],
        any_of: [],
        excluded: []
      },
      source_authority_refs: ["opaque:medflow:source:adt", "opaque:medflow:source:bed-ledger"],
      freshness_tolerance_seconds: 300,
      idempotency_key: key
    },
    invalid: [
      {
        definition_code: "disease-cohort",
        census_family: "disease_cohort",
        unit_of_count: "unique_patient",
        purpose_code: "research",
        scope: { facility_refs: [ref] },
        as_of_policy: "current_as_of",
        criteria: { all_of: [{ field_code: "condition.code", operator: "eq", value: "diabetes" }] },
        source_authority_refs: [ref],
        freshness_tolerance_seconds: 300,
        privacy_policy_ref: ref,
        idempotency_key: key
      },
      {
        definition_code: "sql-injection-test",
        census_family: "operational_occupancy",
        unit_of_count: "bed",
        purpose_code: "operations",
        scope: { facility_refs: [ref] },
        as_of_policy: "current_as_of",
        criteria: { all_of: [{ field_code: "encounter.status; DROP TABLE patient", operator: "eq", value: "active" }] },
        source_authority_refs: [ref],
        freshness_tolerance_seconds: 300,
        idempotency_key: key
      },
      {
        definition_code: "bad-unit",
        census_family: "operational_occupancy",
        unit_of_count: "clinical_claim",
        purpose_code: "operations",
        scope: { facility_refs: [ref] },
        as_of_policy: "current_as_of",
        criteria: { all_of: [{ field_code: "encounter.status", operator: "eq", value: "active" }] },
        source_authority_refs: [ref],
        freshness_tolerance_seconds: 300,
        idempotency_key: key
      }
    ]
  },
  {
    path: "../../contracts/v1/census-run-create.schema.json",
    valid: {
      definition_ref: ref,
      definition_version: 2,
      as_of: now,
      run_reason: "source_reconciliation",
      scope_ref: "opaque:medflow:facility:001",
      requesting_purpose: "operations",
      idempotency_key: key
    },
    invalid: [
      {
        definition_ref: ref,
        definition_version: 0,
        as_of: now,
        run_reason: "scheduled",
        scope_ref: ref,
        idempotency_key: key
      },
      {
        definition_ref: ref,
        definition_version: 2,
        as_of: "yesterday",
        run_reason: "scheduled",
        scope_ref: ref,
        idempotency_key: key
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-request-review-response.schema.json",
    valid: {
      decision: "return_for_clarification",
      expected_request_version: 4,
      reason_code: "insufficient_context",
      missing_context_codes: ["clinical_question_missing", "recent_examination_required"],
      ack_required: true,
      review_comment: "Please add the current examination and clarify the clinical question.",
      idempotency_key: key
    },
    invalid: [
      {
        decision: "return_for_clarification",
        expected_request_version: 4,
        reason_code: "insufficient_context",
        missing_context_codes: [],
        ack_required: false,
        idempotency_key: key
      },
      {
        decision: "redirect",
        expected_request_version: 4,
        reason_code: "wrong_service",
        review_comment: "Route to the appropriate specialty.",
        idempotency_key: key
      },
      {
        decision: "approve_and_sign",
        expected_request_version: 4,
        reason_code: "review_completed",
        idempotency_key: key
      },
      {
        decision: "decline_out_of_scope",
        expected_request_version: 1,
        reason_code: "out_of_scope",
        idempotency_key: key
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


test("evolution facts require source evidence and exception states require a reason", async () => {
  const schema = JSON.parse(await readFile(new URL(cases[0].path, import.meta.url), "utf8"));
  const validate = ajv.compile(schema);

  const valid = structuredClone(cases[0].valid);
  valid.sections[0].evidence_refs = [];
  assert.equal(validate(valid), false, "present section must link to source evidence");

  const exception = structuredClone(cases[0].valid);
  delete exception.sections[1].exception_reason_code;
  assert.equal(validate(exception), false, "not_assessed section must explain the exception");
});
