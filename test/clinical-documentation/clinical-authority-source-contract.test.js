import test from "node:test";
import assert from "node:assert/strict";
import {
  assertClinicalAuthoritySource,
  assertClinicalAuthoritySourceVerification,
  assertAuthoritySourceMatchesPolicy
} from "../../src/clinical-documentation/clinical-authority-source-contract.js";

const source = () => ({
  source_code: "nom-004-ssa3-2012",
  source_type: "official_standard",
  jurisdiction: "federal",
  source_identifier: "NOM-004-SSA3-2012",
  title: "Del expediente clínico",
  issuing_authority: "Secretaría de Salud",
  official_uri: "https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/",
  document_register_ref: "urn:medflow:document-register:nom-004",
  source_document_sha256: "a".repeat(64),
  publication_date: "2012-10-15",
  effective_from: "2012-12-13T00:00:00.000Z",
  effective_until: null,
  default_locator: "NOM-004-SSA3-2012"
});

test("accepts a federal official standard with a digest and institutional document-register reference", () => {
  const value = assertClinicalAuthoritySource(source());
  assert.equal(value.source_identifier, "NOM-004-SSA3-2012");
  assert.equal(value.source_document_sha256.length, 64);
});

test("rejects HTTP, credentials, query strings and fragments for official sources", () => {
  for (const official_uri of [
    "http://example.org/document",
    "https://user:secret@example.org/document",
    "https://example.org/document?download=1",
    "https://example.org/document#section"
  ]) {
    assert.throws(() => assertClinicalAuthoritySource({ ...source(), official_uri }),
      error => error.code === "INVALID_AUTHORITY_SOURCE_URI");
  }
});

test("rejects a governmental standard assigned to institutional jurisdiction", () => {
  assert.throws(() => assertClinicalAuthoritySource({
    ...source(), jurisdiction: "institutional"
  }), error => error.code === "AUTHORITY_SOURCE_JURISDICTION_MISMATCH");
});

test("rejects malformed hashes and non-positive effective windows", () => {
  assert.throws(() => assertClinicalAuthoritySource({
    ...source(), source_document_sha256: "not-a-digest"
  }), error => error.code === "CLINICAL_AUTHORITY_SOURCE_CONTRACT_INVALID");
  assert.throws(() => assertClinicalAuthoritySource({
    ...source(), effective_until: "2010-01-01T00:00:00.000Z"
  }), error => error.code === "INVALID_AUTHORITY_SOURCE_EFFECTIVE_WINDOW");
});

test("verification requires a registered evidence reference and human comparison note", () => {
  assert.deepEqual(assertClinicalAuthoritySourceVerification({
    verification_method: "official_registry",
    verification_evidence_ref: "urn:medflow:verification:case-004",
    verification_note: "Compared the published title, issuer and exact archived bytes."
  }), {
    verificationMethod: "official_registry",
    verificationEvidenceRef: "urn:medflow:verification:case-004",
    verificationNote: "Compared the published title, issuer and exact archived bytes."
  });
  assert.throws(() => assertClinicalAuthoritySourceVerification({
    verification_method: "official_registry",
    verification_evidence_ref: "source-004",
    verification_note: "Looks okay."
  }), error => error.code === "INVALID_AUTHORITY_VERIFICATION_EVIDENCE");
});

test("policy authority class must match the registered source type and metadata", () => {
  const registered = {
    source_type: "official_standard",
    source_identifier: "NOM-004-SSA3-2012",
    title: "Del expediente clínico",
    issuing_authority: "Secretaría de Salud",
    official_uri: "https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/"
  };
  assert.equal(assertAuthoritySourceMatchesPolicy(registered, {
    authority_class: "law_regulation",
    authority_reference: registered.source_identifier,
    source_title: registered.title,
    issuing_body: registered.issuing_authority,
    source_uri: registered.official_uri
  }), true);
  assert.throws(() => assertAuthoritySourceMatchesPolicy(registered, {
    authority_class: "institution_policy",
    authority_reference: registered.source_identifier,
    source_title: registered.title,
    issuing_body: registered.issuing_authority,
    source_uri: registered.official_uri
  }), error => error.code === "AUTHORITY_SOURCE_CLASS_MISMATCH");
});
