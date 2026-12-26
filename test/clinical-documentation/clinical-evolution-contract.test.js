import test from "node:test";
import assert from "node:assert/strict";
import { assertClinicalEvolutionDraft, assertClinicalEvolutionContext } from "../../src/clinical-documentation/clinical-evolution-contract.js";
const patientId = "11111111-1111-4111-8111-111111111111";
const encounterId = "22222222-2222-4222-8222-222222222222";
const mediaEvidence = "urn:medflow:evidence:capture-media:33333333-3333-4333-8333-333333333333:" + "a".repeat(64);
const validDraft = () => ({
  patient_ref: patientId, encounter_ref: encounterId, note_type: "daily_inpatient_evolution",
  template_ref: "template:medflow.progress-note", template_version: 3,
  input_modes: ["free_text"], policy_ref: "policy:medflow.documentation.v1",
  expected_encounter_version: 7, source_refs: ["capture-session:synthetic-001"],
  sections: [{ section_code: "subjective", state: "unknown", content: "", evidence_refs: [], exception_reason_code: "not_assessed" }],
  review_state: "draft", idempotency_key: "medflow-synthetic-test-0001", human_review_required: true
});
test("validates and preserves the MEDFLOW clinical-evolution v1 snapshot", () => {
  const draft = validDraft(); const result = assertClinicalEvolutionDraft(draft);
  assert.equal(result.contract_ref, "contracts/v1/clinical-evolution-draft-create.schema.json");
  assert.equal(result.contract_version, "v1"); assert.equal(result.note_document_type, "progress_note");
  assert.deepEqual(result.snapshot, draft); assert.deepEqual(result.evidence_refs, []);
});
test("preserves unknown as unknown and does not coerce it into a negative finding", () => {
  const result = assertClinicalEvolutionDraft(validDraft());
  assert.equal(result.snapshot.sections[0].state, "unknown");
  assert.equal(result.snapshot.sections[0].content, "");
  assert.equal(result.snapshot.sections[0].exception_reason_code, "not_assessed");
});
test("requires canonical MEDFLOW evidence for a present section", () => {
  const draft = validDraft(); draft.sections = [{ section_code: "objective", state: "present", content: "Synthetic observation recorded.", evidence_refs: [mediaEvidence] }];
  assert.deepEqual(assertClinicalEvolutionDraft(draft).evidence_refs, [mediaEvidence]);
});
test("does not treat arbitrary provenance references as verified section evidence", () => {
  const draft = validDraft(); draft.sections = [{ section_code: "objective", state: "present", content: "Synthetic observation recorded.", evidence_refs: ["urn:external:paper:123"] }];
  assert.throws(() => assertClinicalEvolutionDraft(draft), error => error.code === "UNVERIFIABLE_CLINICAL_EVIDENCE_REFERENCE");
});
test("rejects a present section without content", () => {
  const draft = validDraft(); draft.sections = [{ section_code: "objective", state: "present", content: "", evidence_refs: [mediaEvidence] }];
  assert.throws(() => assertClinicalEvolutionDraft(draft), error => error.code === "PRESENT_SECTION_WITHOUT_CONTENT");
});
test("binds snapshot to authenticated patient, encounter and encounter version", () => {
  const snapshot = assertClinicalEvolutionDraft(validDraft());
  assert.doesNotThrow(() => assertClinicalEvolutionContext(snapshot, { patientId, encounterId, encounterVersion: 7 }));
  assert.throws(() => assertClinicalEvolutionContext(snapshot, { patientId: "44444444-4444-4444-8444-444444444444", encounterId, encounterVersion: 7 }), error => error.code === "CLINICAL_EVOLUTION_PATIENT_MISMATCH");
  assert.throws(() => assertClinicalEvolutionContext(snapshot, { patientId, encounterId, encounterVersion: 8 }), error => error.code === "CLINICAL_EVOLUTION_ENCOUNTER_VERSION_CONFLICT");
});

test("v2 permits a present section attributed to free text without mislabeling it as verified evidence", () => {
  const draft = {
    contract_version: 2,
    ...validDraft(),
    input_modes: ["free_text"],
    sections: [{
      section_code: "subjective",
      state: "present",
      content: "Synthetic authored statement.",
      evidence_refs: [],
      authored_input_mode: "free_text"
    }]
  };
  const result = assertClinicalEvolutionDraft(draft);
  assert.equal(result.contract_version, 2);
  assert.equal(result.contract_ref, "contracts/v2/clinical-evolution-draft-create.schema.json");
  assert.deepEqual(result.evidence_refs, []);
  assert.deepEqual(result.authored_sections, [{
    section_code: "subjective",
    input_mode: "free_text",
    content: "Synthetic authored statement."
  }]);
});

test("v2 rejects a present section that has neither resolvable evidence nor authored-input provenance", () => {
  const draft = {
    contract_version: 2,
    ...validDraft(),
    sections: [{
      section_code: "objective",
      state: "present",
      content: "Synthetic statement without provenance.",
      evidence_refs: []
    }]
  };
  assert.throws(() => assertClinicalEvolutionDraft(draft),
    error => error.code === "CLINICAL_EVOLUTION_CONTRACT_INVALID");
});

test("v2 rejects a declared authored mode that was not declared in input_modes", () => {
  const draft = {
    contract_version: 2,
    ...validDraft(),
    input_modes: ["structured_form"],
    sections: [{
      section_code: "objective",
      state: "present",
      content: "Synthetic structured statement.",
      evidence_refs: [],
      authored_input_mode: "free_text"
    }]
  };
  assert.throws(() => assertClinicalEvolutionDraft(draft),
    error => error.code === "AUTHORED_INPUT_MODE_NOT_DECLARED");
});

test("voice cannot bypass persisted candidate review and confirmation", () => {
  const draft = {
    contract_version: 2,
    ...validDraft(),
    input_modes: ["voice"],
    sections: [{
      section_code: "subjective",
      state: "present",
      content: "Unreviewed synthetic transcript.",
      evidence_refs: [],
      authored_input_mode: "free_text"
    }]
  };
  assert.throws(() => assertClinicalEvolutionDraft(draft),
    error => error.code === "CLINICAL_EVOLUTION_CONTRACT_INVALID" ||
      error.code === "VOICE_CANDIDATE_REVIEW_REQUIRED");
});
