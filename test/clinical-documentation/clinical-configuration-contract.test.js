import test from "node:test";
import assert from "node:assert/strict";
import { assertClinicalConfigurationDraft, assertClinicalConfigurationScope } from "../../src/clinical-documentation/clinical-configuration-contract.js";

const serviceId = "11111111-1111-4111-8111-111111111111";
const base = () => ({
  artifact_type: "template",
  artifact_code: "progress-note-general",
  document_type: "progress_note",
  service_id: null,
  target_role_code: null,
  schema_version: "medflow.clinical-document-template.v1",
  effective_from: "2026-01-01T00:00:00.000Z",
  effective_until: null,
  content: {
    title: "Synthetic progress note template",
    sections: [{
      section_code: "subjective",
      label: "Subjective",
      required: true,
      allowed_states: ["present", "unknown", "not_assessed"],
      input_modes: ["free_text", "structured_form"]
    }]
  }
});

test("accepts a versioned document template with bounded sections and input modes", () => {
  const result = assertClinicalConfigurationDraft(base());
  assert.equal(result.artifact_type, "template");
  assert.equal(result.content.sections[0].section_code, "subjective");
});

test("rejects repeated template section codes", () => {
  const value = base();
  value.content.sections.push(structuredClone(value.content.sections[0]));
  assert.throws(() => assertClinicalConfigurationDraft(value),
    error => error.code === "DUPLICATE_TEMPLATE_SECTION");
});

test("rejects voice capture as a template input mode until candidate review exists", () => {
  const value = base();
  value.content.sections[0].input_modes = ["voice"];
  assert.throws(() => assertClinicalConfigurationDraft(value),
    error => error.code === "CLINICAL_CONFIGURATION_CONTRACT_INVALID");
});

test("rejects AI suggestions as an institutional policy authority", () => {
  const value = {
    ...base(),
    artifact_type: "policy",
    schema_version: "medflow.clinical-document-policy.v1",
    authority_class: "ai_suggestion",
    authority_source_id: "22222222-2222-4222-8222-222222222222",
    authority_source_version: 1,
    authority_locator: "synthetic paragraph",
    authority_reference: "model-output:123",
    source_title: "AI generated recommendation",
    issuing_body: "MEDFLOW AI",
    content: { statement: "This is not an approved institutional policy.", policy_points: [] }
  };
  assert.throws(() => assertClinicalConfigurationDraft(value),
    error => error.code === "CLINICAL_CONFIGURATION_CONTRACT_INVALID");
});

test("requires source and authority metadata on a policy", () => {
  const value = {
    ...base(),
    artifact_type: "policy",
    schema_version: "medflow.clinical-document-policy.v1",
    authority_class: "institution_policy",
    authority_reference: "HOSP-DOC-001",
    source_title: "Synthetic institutional documentation policy",
    authority_source_id: "22222222-2222-4222-8222-222222222222",
    authority_source_version: 1,
    authority_locator: "section 1",
    issuing_body: "Synthetic governance committee",
    content: { statement: "Synthetic policy content for automated testing only.", policy_points: [] }
  };
  assert.equal(assertClinicalConfigurationDraft(value).authority_class, "institution_policy");
  delete value.source_title;
  assert.throws(() => assertClinicalConfigurationDraft(value),
    error => error.code === "CLINICAL_CONFIGURATION_CONTRACT_INVALID");
});

test("rejects invalid effective date intervals", () => {
  const value = base();
  value.effective_until = "2025-12-31T00:00:00.000Z";
  assert.throws(() => assertClinicalConfigurationDraft(value),
    error => error.code === "INVALID_EFFECTIVE_WINDOW");
});

test("configuration management is bound to the authenticated service scope", () => {
  assert.doesNotThrow(() => assertClinicalConfigurationScope({
    tenantId: "t", facilityId: "f", purposeCode: "treatment", serviceId: null
  }, base()));
  assert.throws(() => assertClinicalConfigurationScope({
    tenantId: "t", facilityId: "f", purposeCode: "treatment", serviceId
  }, { ...base(), service_id: null }),
  error => error.code === "CONFIGURATION_SERVICE_SCOPE_MISMATCH");
});
