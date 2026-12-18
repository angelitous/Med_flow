import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  assertClinicalDocumentDraft, assertClinicalReasonCode,
  assertAttestationReferences
} from "../../src/clinical-documentation/clinical-document-contract.js";

const ajv = new Ajv2020({ allErrors: true, strict: true });
addFormats(ajv);

async function validator(path) {
  const schema = JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  return ajv.compile(schema);
}

const identityRef = "urn:medflow:evidence:identity-decision:550e8400-e29b-41d4-a716-446655440000:550e8400-e29b-41d4-a716-446655440001";
const mediaRef = "urn:medflow:evidence:capture-media:550e8400-e29b-41d4-a716-446655440000:" + "a".repeat(64);
const fieldRef = "urn:medflow:evidence:capture-field:550e8400-e29b-41d4-a716-446655440000:name";

const draft = {
  document_type: "progress_note",
  title: "Synthetic progression note",
  synthetic: true,
  content: {
    sections: {
      subjective: "Synthetic only.",
      objective: "No real measurements.",
      assessment: "Synthetic placeholder.",
      plan: "No clinical action."
    }
  },
  source_evidence_refs: [identityRef, mediaRef, fieldRef]
};

test("clinical document contract accepts only bounded synthetic draft content", () => {
  const accepted = assertClinicalDocumentDraft(draft);
  assert.equal(accepted.syntheticOnly, true);
  assert.deepEqual(accepted.evidenceRefs, [identityRef, mediaRef, fieldRef]);
  assert.throws(() => assertClinicalDocumentDraft({ ...draft, synthetic: false }),
    error => error.code === "SYNTHETIC_DOCUMENTS_ONLY");
  assert.throws(() => assertClinicalDocumentDraft({ ...draft, status: "signed" }),
    error => error.code === "UNKNOWN_FIELD");
  assert.throws(() => assertClinicalDocumentDraft({
    ...draft, source_evidence_refs: ["urn:medflow:evidence:synthetic:forged"]
  }), error => error.code === "INVALID_EVIDENCE_REFERENCES");
  assert.throws(() => assertClinicalDocumentDraft({
    ...draft, content: { sections: { subjective: "ok", diagnosis: "unbounded" } }
  }), error => error.code === "UNKNOWN_DOCUMENT_SECTION");
});

test("clinical reason and attestation references are opaque and bounded", () => {
  assert.equal(assertClinicalReasonCode("correction_after_review"), "correction_after_review");
  assert.throws(() => assertClinicalReasonCode("free text"), error => error.code === "INVALID_REASON_CODE");
  assert.deepEqual(assertAttestationReferences({
    credentialRef: "opaque-credential-001", attestationRef: "opaque-attestation-001"
  }), { credentialRef: "opaque-credential-001", attestationRef: "opaque-attestation-001" });
  assert.throws(() => assertAttestationReferences({
    credentialRef: "", attestationRef: "opaque-attestation-001"
  }), error => error.code === "INVALID_ATTESTATION_REFERENCE");
});

test("clinical document JSON schemas constrain each lifecycle command", async () => {
  const create = await validator("../../contracts/v1/clinical-document-create.schema.json");
  const revision = await validator("../../contracts/v1/clinical-document-revision.schema.json");
  const review = await validator("../../contracts/v1/clinical-document-review.schema.json");
  const submit = await validator("../../contracts/v1/clinical-document-submit.schema.json");
  const sign = await validator("../../contracts/v1/clinical-document-sign.schema.json");
  const amend = await validator("../../contracts/v1/clinical-document-amend.schema.json");

  assert.equal(create(draft), true);
  assert.equal(create({ ...draft, synthetic: false }), false);
  assert.equal(create({ ...draft, status: "signed" }), false);
  assert.equal(revision({
    synthetic: true, content: draft.content, source_evidence_refs: [identityRef], expected_version: 1
  }), true);
  assert.equal(revision({
    synthetic: true, content: draft.content, expected_version: 1, author_verified: true
  }), false);
  assert.equal(review({ expected_version: 2, decision: "approve", reason_code: "independent_review" }), true);
  assert.equal(review({ expected_version: 2, decision: "signed", reason_code: "self" }), false);
  assert.equal(submit({ expected_version: 1 }), true);
  assert.equal(sign({
    expected_version: 3, credential_ref: "credential-ref", attestation_ref: "attestation-ref"
  }), true);
  assert.equal(sign({
    expected_version: 3, credential_ref: "credential-ref", attestation_ref: "attestation-ref",
    verified: true
  }), false);
  assert.equal(amend({
    synthetic: true, content: draft.content, expected_version: 4,
    reason_code: "correction_after_review", source_evidence_refs: [identityRef]
  }), true);
  assert.equal(amend({
    synthetic: true, content: draft.content, expected_version: 4,
    source_evidence_refs: [identityRef]
  }), false);
});
