import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const schemaUrl = new URL("../../contracts/v1/clinical-authority-source.schema.json", import.meta.url);
const schema = JSON.parse(readFileSync(schemaUrl, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;

function fail(code, message, status = 400, details) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  if (details !== undefined) error.details = details;
  throw error;
}

export function assertClinicalAuthoritySource(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail("INVALID_CLINICAL_AUTHORITY_SOURCE", "A clinical authority source object is required");
  }
  if (!validate(input)) {
    fail("CLINICAL_AUTHORITY_SOURCE_CONTRACT_INVALID",
      "Authority source does not satisfy the MEDFLOW v1 contract", 400,
      (validate.errors || []).map(error => ({
        path: error.instancePath, keyword: error.keyword, message: error.message
      })));
  }
  let url;
  try { url = new URL(input.official_uri); } catch {
    fail("INVALID_AUTHORITY_SOURCE_URI", "official_uri must be an absolute HTTPS URL");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    fail("INVALID_AUTHORITY_SOURCE_URI",
      "official_uri must use HTTPS and cannot contain credentials, query strings or fragments");
  }
  if (input.source_type === "law" || input.source_type === "regulation" ||
      input.source_type === "official_standard") {
    if (!["federal", "state", "municipal"].includes(input.jurisdiction)) {
      fail("AUTHORITY_SOURCE_JURISDICTION_MISMATCH",
        "Government laws, regulations and official standards require a governmental jurisdiction");
    }
  }
  if (input.source_type === "institutional_policy" && input.jurisdiction !== "institutional") {
    fail("AUTHORITY_SOURCE_JURISDICTION_MISMATCH",
      "Institutional policies must use institutional jurisdiction");
  }
  if (input.source_type === "clinical_guideline" && !["institutional", "professional"].includes(input.jurisdiction)) {
    fail("AUTHORITY_SOURCE_JURISDICTION_MISMATCH",
      "Clinical guidelines must be issued by an institution or professional body");
  }
  if (!SHA256.test(input.source_document_sha256)) {
    fail("INVALID_AUTHORITY_SOURCE_HASH", "source_document_sha256 must be a lowercase SHA-256 digest");
  }
  const start = Date.parse(input.effective_from);
  const end = input.effective_until === null ? null : Date.parse(input.effective_until);
  if (!Number.isFinite(start) || (end !== null && (!Number.isFinite(end) || end <= start))) {
    fail("INVALID_AUTHORITY_SOURCE_EFFECTIVE_WINDOW",
      "effective_until must be later than effective_from");
  }
  return Object.freeze(structuredClone(input));
}

export function assertClinicalAuthoritySourceVerification(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail("INVALID_AUTHORITY_SOURCE_VERIFICATION", "A verification attestation object is required");
  }
  const allowed = ["verification_method", "verification_evidence_ref", "verification_note"];
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) fail("UNKNOWN_FIELD", "Unsupported verification field: " + key);
  }
  if (!["official_registry", "official_gazette", "institutional_document_register", "signed_institutional_copy"].includes(input.verification_method)) {
    fail("INVALID_AUTHORITY_VERIFICATION_METHOD", "Unsupported authority verification method");
  }
  if (typeof input.verification_evidence_ref !== "string" ||
      !/^urn:medflow:[a-z0-9][a-z0-9:._/-]{2,190}$/.test(input.verification_evidence_ref)) {
    fail("INVALID_AUTHORITY_VERIFICATION_EVIDENCE",
      "verification_evidence_ref must be an opaque MEDFLOW evidence reference");
  }
  if (typeof input.verification_note !== "string" ||
      input.verification_note.trim().length < 12 || input.verification_note.length > 2000) {
    fail("INVALID_AUTHORITY_VERIFICATION_NOTE",
      "verification_note must document the manual comparison (12 to 2000 characters)");
  }
  return Object.freeze({
    verificationMethod: input.verification_method,
    verificationEvidenceRef: input.verification_evidence_ref,
    verificationNote: input.verification_note.trim()
  });
}

export function assertClinicalAuthoritySourceScope(context, source) {
  if (!context || typeof context.tenantId !== "string" ||
      typeof context.facilityId !== "string" ||
      !["treatment", "quality", "research"].includes(context.purposeCode)) {
    fail("INVALID_CONFIGURATION_CONTEXT", "Authorized institutional scope is required", 403);
  }
  if (!UUID.test(context.tenantId) || !UUID.test(context.facilityId)) {
    fail("INVALID_CONFIGURATION_CONTEXT", "Tenant and facility identifiers must be UUIDs", 403);
  }
  return source;
}

export function assertAuthoritySourceMatchesPolicy(source, policy) {
  const compatible = {
    law_regulation: new Set(["law", "regulation", "official_standard"]),
    institution_policy: new Set(["institutional_policy"]),
    clinical_guideline: new Set(["clinical_guideline"]),
    quality_recommendation: new Set(["quality_recommendation", "clinical_guideline"])
  };
  if (!compatible[policy.authority_class]?.has(source.source_type)) {
    fail("AUTHORITY_SOURCE_CLASS_MISMATCH",
      "The registered source type does not support the policy authority class");
  }
  if (policy.authority_reference !== source.source_identifier ||
      policy.source_title !== source.title ||
      policy.issuing_body !== source.issuing_authority ||
      policy.source_uri !== source.official_uri) {
    fail("AUTHORITY_SOURCE_METADATA_MISMATCH",
      "Policy metadata must exactly match its registered authority source revision");
  }
  return true;
}
