import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true, validateFormats: true });
addFormats(ajv);

const ref = "opaque:medflow:ref:001";
const idempotency = "request-key-000000001";
const timestamp = "2026-12-18T12:00:00Z";

const cases = [
  {
    path: "../../contracts/v1/workforce-assignment-create.schema.json",
    valid: {
      practitioner_ref: ref, practitioner_role_ref: ref, facility_ref: ref,
      department_ref: ref, service_ref: ref, location_ref: ref,
      workforce_role_code: "resident", credential_refs: [ref],
      supervisor_ref: "opaque:medflow:supervisor:001", shift_ref: ref,
      valid_from: timestamp, valid_until: "2026-12-19T00:00:00Z",
      on_call: true, idempotency_key: idempotency
    },
    invalid: [
      { practitioner_ref: ref },
      {
        practitioner_ref: ref, practitioner_role_ref: ref, facility_ref: ref,
        department_ref: ref, service_ref: ref, location_ref: ref,
        workforce_role_code: "resident", credential_refs: [ref], shift_ref: ref,
        valid_from: timestamp, valid_until: "2026-12-19T00:00:00Z",
        idempotency_key: idempotency
      },
      {
        practitioner_ref: ref, practitioner_role_ref: ref, facility_ref: ref,
        department_ref: ref, service_ref: ref, location_ref: ref,
        workforce_role_code: "root", shift_ref: ref, valid_from: timestamp,
        valid_until: "2026-12-19T00:00:00Z", idempotency_key: idempotency
      }
    ]
  },
  {
    path: "../../contracts/v1/secure-message-create.schema.json",
    valid: {
      recipient: { kind: "role_inbox", role_code: "attending_physician" },
      message_type: "urgent_notification", purpose_code: "patient_safety",
      classification: "clinical_confidential", priority: "critical",
      body: "Review the pending critical-result acknowledgement in the linked workflow.",
      patient_ref: ref, encounter_ref: ref, ack_required: true,
      expires_at: "2026-12-18T12:05:00Z", idempotency_key: idempotency
    },
    invalid: [
      {
        recipient: { kind: "role_inbox", role_code: "attending_physician" },
        message_type: "urgent_notification", purpose_code: "patient_safety",
        classification: "clinical_confidential", priority: "critical",
        body: "Critical alert", ack_required: false, idempotency_key: idempotency
      },
      {
        recipient: { kind: "role_inbox", role_code: "attending_physician" },
        message_type: "clinical_context", purpose_code: "operations",
        classification: "internal_operational", priority: "normal",
        body: "Clinical context", ack_required: false, idempotency_key: idempotency
      },
      {
        recipient: { kind: "public", url: "https://example.org" },
        message_type: "coordination", purpose_code: "operations",
        classification: "internal_operational", priority: "normal",
        body: "Invalid recipient", ack_required: false, idempotency_key: idempotency
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-consultation-create.schema.json",
    valid: {
      patient_ref: ref, encounter_ref: ref,
      target: { kind: "service", service_ref: ref, specialty_code: "cardiology" },
      priority: "urgent", reason_code: "specialty_review",
      clinical_question: "Please assess the patient and advise on the differential and next diagnostic step.",
      context_refs: [ref], due_at: "2026-12-18T13:00:00Z",
      idempotency_key: idempotency
    },
    invalid: [
      {
        patient_ref: ref, encounter_ref: ref, target: { kind: "service", service_ref: ref },
        priority: "urgent", reason_code: "consult", clinical_question: "Assess.",
        context_refs: [], due_at: timestamp, idempotency_key: idempotency
      },
      {
        patient_ref: ref, encounter_ref: ref, target: { kind: "everyone", service_ref: ref },
        priority: "routine", reason_code: "specialty_review",
        clinical_question: "Please review the case in the context of the encounter.",
        context_refs: [], due_at: timestamp, idempotency_key: idempotency
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-handoff-create.schema.json",
    valid: {
      patient_ref: ref, encounter_ref: ref,
      target: { kind: "care_team", care_team_ref: ref }, urgency: "urgent",
      sbar: {
        situation: "Patient transfer of responsibility at shift change.",
        background: "Relevant history is available in the linked approved source documents.",
        assessment: "Current clinical assessment as documented by the responsible clinician.",
        recommendation: "Review the pending result and reassess the patient according to the care plan."
      },
      pending_items: [{ item_ref: ref, item_type: "laboratory_result", priority: "critical", due_at: timestamp }],
      precaution_codes: ["fall_risk", "isolation_precautions"], evidence_refs: [ref],
      expected_encounter_version: 4, idempotency_key: idempotency
    },
    invalid: [
      {
        patient_ref: ref, encounter_ref: ref,
        target: { kind: "care_team", care_team_ref: ref }, urgency: "urgent",
        sbar: { situation: "Transfer", background: "", assessment: "Assessment", recommendation: "Review" },
        pending_items: [], precaution_codes: [], expected_encounter_version: 0,
        idempotency_key: idempotency
      },
      {
        patient_ref: ref, encounter_ref: ref, target: { kind: "role", role_code: "nurse" },
        urgency: "routine",
        sbar: { situation: "Transfer", background: "", assessment: "Assessment", recommendation: "Review" },
        pending_items: [], precaution_codes: [], expected_encounter_version: 1,
        idempotency_key: idempotency
      }
    ]
  },
  {
    path: "../../contracts/v1/clinical-handoff-response.schema.json",
    valid: { decision: "accept", expected_handoff_version: 2, reason_code: "receiver_accepted", idempotency_key: idempotency },
    invalid: [
      { decision: "accept", expected_handoff_version: 0, reason_code: "accepted", idempotency_key: idempotency },
      { decision: "request_clarification", expected_handoff_version: 1, reason_code: "clarify", idempotency_key: idempotency }
    ]
  },
  {
    path: "../../contracts/v1/transport-request-create.schema.json",
    valid: {
      patient_ref: ref, encounter_ref: ref, origin_location_ref: ref,
      destination_location_ref: "opaque:medflow:location:imaging",
      priority: "urgent", transport_mode: "stretcher", mobility_support: "two_person_assist",
      support_requirements: {
        oxygen: true, monitoring: true, infusion: false, isolation: false,
        fall_precautions: true, escort_required: true, escort_role_code: "nurse"
      },
      reason_code: "diagnostic_imaging", idempotency_key: idempotency
    },
    invalid: [
      {
        patient_ref: ref, encounter_ref: ref, origin_location_ref: ref,
        destination_location_ref: ref, priority: "immediate", transport_mode: "stretcher",
        mobility_support: "two_person_assist",
        support_requirements: {
          oxygen: true, monitoring: true, infusion: false, isolation: false,
          fall_precautions: true, escort_required: true
        },
        reason_code: "diagnostic_imaging", idempotency_key: idempotency
      },
      {
        patient_ref: ref, encounter_ref: ref, origin_location_ref: ref,
        destination_location_ref: ref, priority: "routine", transport_mode: "ambulatory",
        mobility_support: "independent",
        support_requirements: {
          oxygen: false, monitoring: false, infusion: false, isolation: false,
          fall_precautions: false, escort_required: false
        },
        reason_code: "transfer", patient_name: "must not be part of a transport command",
        idempotency_key: idempotency
      }
    ]
  },
  {
    path: "../../contracts/v1/voice-capture-session-create.schema.json",
    valid: {
      capture_context_ref: ref, patient_ref: ref, encounter_ref: ref,
      capture_mode: "patient_interview", locale: "es-MX",
      capture_policy_ref: ref, notice_disposition: "patient_notice_acknowledged",
      notice_evidence_ref: ref, record_audio: true, device_ref: ref,
      idempotency_key: idempotency
    },
    invalid: [
      {
        capture_context_ref: ref, capture_mode: "patient_interview", locale: "es-MX",
        capture_policy_ref: ref, notice_disposition: "patient_notice_acknowledged",
        record_audio: true, device_ref: ref, idempotency_key: idempotency
      },
      {
        capture_context_ref: ref, patient_ref: ref, encounter_ref: ref,
        capture_mode: "patient_interview", locale: "es-mx", capture_policy_ref: ref,
        notice_disposition: "patient_notice_acknowledged", notice_evidence_ref: ref,
        record_audio: true, device_ref: ref, idempotency_key: idempotency
      }
    ]
  },
  {
    path: "../../contracts/v1/voice-extraction-candidate.schema.json",
    valid: {
      candidate_id: "candidate-00000001", source_session_ref: ref,
      transcript_revision_ref: ref, source_audio_ref: null, source_audio_sha256: null,
      asr_adapter: "local-asr-adapter", asr_version: "0.1.0",
      extraction_model: "local-extractor", extraction_version: "0.1.0",
      terminology_version: "institution-v1", locale: "es-MX",
      candidate_domain: "nursing_assessment", field_path: "observations.temperature.value",
      candidate_value: "38.1", unit_code: "Cel",
      source_span: {
        start_ms: 2200, end_ms: 3800, start_char: 15, end_char: 41,
        text: "temperatura treinta y ocho punto uno"
      },
      speaker_attribution: "unknown", confidence: 0.87,
      uncertainty_codes: ["numeric_value_requires_review"],
      review_state: "pending_human_review", human_approval_required: true
    },
    invalid: [
      {
        candidate_id: "candidate-00000001", source_session_ref: ref,
        transcript_revision_ref: ref, source_audio_ref: null, source_audio_sha256: null,
        asr_adapter: "local-asr-adapter", asr_version: "0.1.0",
        extraction_model: "local-extractor", extraction_version: "0.1.0",
        terminology_version: "institution-v1", locale: "es-MX",
        candidate_domain: "nursing_assessment", field_path: "observations.temperature.value",
        candidate_value: 38.1,
        source_span: { start_ms: 0, end_ms: 1000, start_char: 0, end_char: 5, text: "38.1" },
        uncertainty_codes: [], review_state: "approved", human_approval_required: false
      },
      {
        candidate_id: "candidate-00000001", source_session_ref: ref,
        transcript_revision_ref: ref, source_audio_ref: null, source_audio_sha256: null,
        asr_adapter: "local-asr-adapter", asr_version: "0.1.0",
        extraction_model: "local-extractor", extraction_version: "0.1.0",
        terminology_version: "institution-v1", locale: "es-MX",
        candidate_domain: "nursing_assessment", field_path: "observations.temperature.value",
        candidate_value: 38.1,
        source_span: { start_ms: 1000, end_ms: 500, start_char: 2, end_char: 1, text: "38.1" },
        uncertainty_codes: [], review_state: "pending_human_review",
        human_approval_required: true, patient_name: "not permitted"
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
