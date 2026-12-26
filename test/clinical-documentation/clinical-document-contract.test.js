import test from "node:test";
import assert from "node:assert/strict";
import { assertClinicalDocumentDraft, assertClinicalReasonCode, assertExpectedVersion, assertAttestationReferences } from "../../src/clinical-documentation/clinical-document-contract.js";
const validDraft=()=>({document_type:"progress_note",title:"Synthetic progress note",synthetic:true,content:{sections:{subjective:"Synthetic patient reports improvement."}},source_evidence_refs:[]});
test("accepts a bounded synthetic document draft",()=>{const value=assertClinicalDocumentDraft(validDraft());assert.equal(value.syntheticOnly,true);assert.equal(value.documentType,"progress_note");});
test("rejects non-synthetic clinical data",()=>{const input=validDraft();input.synthetic=false;assert.throws(()=>assertClinicalDocumentDraft(input),e=>e.code==="SYNTHETIC_DOCUMENTS_ONLY"&&e.status===403);});
test("rejects unknown sections and unverified evidence refs",()=>{const badSection=validDraft();badSection.content.sections.unmodeled="x";assert.throws(()=>assertClinicalDocumentDraft(badSection),e=>e.code==="UNKNOWN_DOCUMENT_SECTION");const badRef=validDraft();badRef.source_evidence_refs=["urn:unverified:source"];assert.throws(()=>assertClinicalDocumentDraft(badRef),e=>e.code==="INVALID_EVIDENCE_REFERENCES");});
test("bounds review reasons, versions and attestation references",()=>{assert.equal(assertClinicalReasonCode("documentation_correction"),"documentation_correction");assert.equal(assertExpectedVersion(2),2);assert.deepEqual(assertAttestationReferences({credentialRef:"credential:test",attestationRef:"attestation:test"}),{credentialRef:"credential:test",attestationRef:"attestation:test"});assert.throws(()=>assertExpectedVersion(0),e=>e.code==="INVALID_EXPECTED_VERSION");});

test("persists the full clinical-evolution contract snapshot in a document revision payload", () => {
  const clinicalEvolution = {
    patient_ref: "11111111-1111-4111-8111-111111111111",
    encounter_ref: "22222222-2222-4222-8222-222222222222",
    note_type: "daily_inpatient_evolution",
    template_ref: "template:medflow.progress-note",
    template_version: 3,
    input_modes: ["free_text"],
    policy_ref: "policy:medflow.documentation.v1",
    expected_encounter_version: 7,
    source_refs: ["capture-session:synthetic-001"],
    sections: [{
      section_code: "subjective",
      state: "unknown",
      content: "",
      evidence_refs: [],
      exception_reason_code: "not_assessed"
    }],
    review_state: "draft",
    idempotency_key: "medflow-synthetic-test-0001",
    human_review_required: true
  };
  const result = assertClinicalDocumentDraft({
    document_type: "progress_note",
    title: "Synthetic evolution",
    synthetic: true,
    clinical_evolution: clinicalEvolution
  });
  assert.deepEqual(result.content.clinical_evolution.snapshot, clinicalEvolution);
  assert.equal(result.content.clinical_evolution.template_policy_resolution, "unresolved");
  assert.deepEqual(result.evidenceRefs, []);
});

test("rejects a document evidence list that differs from the clinical-evolution sections", () => {
  const clinicalEvolution = {
    patient_ref: "11111111-1111-4111-8111-111111111111",
    encounter_ref: "22222222-2222-4222-8222-222222222222",
    note_type: "daily_inpatient_evolution",
    template_ref: "template:medflow.progress-note",
    template_version: 3,
    input_modes: ["free_text"],
    policy_ref: "policy:medflow.documentation.v1",
    expected_encounter_version: 7,
    source_refs: ["capture-session:synthetic-001"],
    sections: [{
      section_code: "subjective",
      state: "unknown",
      content: "",
      evidence_refs: [],
      exception_reason_code: "not_assessed"
    }],
    review_state: "draft",
    idempotency_key: "medflow-synthetic-test-0001",
    human_review_required: true
  };
  assert.throws(() => assertClinicalDocumentDraft({
    document_type: "progress_note",
    title: "Synthetic evolution",
    synthetic: true,
    source_evidence_refs: ["urn:medflow:evidence:capture-field:33333333-3333-4333-8333-333333333333:age"],
    clinical_evolution: clinicalEvolution
  }), error => error.code === "CLINICAL_EVIDENCE_REFERENCE_MISMATCH");
});
