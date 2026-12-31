import { assertClinicalEvolutionDraft } from "./clinical-evolution-contract.js";

const DOCUMENT_TYPES = new Set([
  "progress_note", "assessment_note", "procedure_note",
  "handoff_summary", "discharge_summary", "administrative_note"
]);
const SECTION_KEYS = new Set([
  "subjective", "objective", "assessment", "plan", "procedure",
  "diagnostics", "medication_reconciliation", "handoff", "discharge",
  "follow_up", "administrative"
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EVIDENCE_PATTERNS = [
  /^urn:medflow:evidence:capture-media:[0-9a-f-]{36}:[a-f0-9]{64}$/i,
  /^urn:medflow:evidence:capture-field:[0-9a-f-]{36}:(?:name|age|sex|encounter|service)$/i,
  /^urn:medflow:evidence:identity-decision:[0-9a-f-]{36}:[0-9a-f-]{36}$/i
];

function invalid(code, message, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  throw error;
}

export function assertClinicalDocumentDraft(input, { allowDocumentType = true } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    invalid("INVALID_DOCUMENT_DRAFT", "A clinical document object is required");
  }
  const allowed = allowDocumentType
    ? ["document_type", "title", "synthetic", "content", "source_evidence_refs", "clinical_evolution"]
    : ["synthetic", "content", "source_evidence_refs", "clinical_evolution"];
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) invalid("UNKNOWN_FIELD", "Unsupported clinical document field: " + key);
  }
  if (input.synthetic !== true) {
    invalid("SYNTHETIC_DOCUMENTS_ONLY", "Only synthetic clinical-document fixtures are accepted in this development release", 403);
  }
  if (allowDocumentType) {
    if (!DOCUMENT_TYPES.has(input.document_type)) invalid("INVALID_DOCUMENT_TYPE", "Unsupported clinical document type");
    if (typeof input.title !== "string" || input.title.trim().length < 3 || input.title.trim().length > 160) {
      invalid("INVALID_DOCUMENT_TITLE", "Document title must contain 3 to 160 characters");
    }
  }
  const clinicalEvolution = input.clinical_evolution === undefined
    ? null
    : assertClinicalEvolutionDraft(input.clinical_evolution);
  if (clinicalEvolution && allowDocumentType &&
      clinicalEvolution.note_document_type !== input.document_type) {
    invalid("CLINICAL_DOCUMENT_TYPE_MISMATCH",
      "document_type does not match the clinical-evolution note_type mapping", 409);
  }
  const rawContent = input.content ?? (clinicalEvolution ? { sections: {} } : null);
  if (!rawContent || typeof rawContent !== "object" || Array.isArray(rawContent)) {
    invalid("INVALID_DOCUMENT_CONTENT", "Document content must be an object");
  }
  for (const key of Object.keys(rawContent)) {
    if (key !== "sections") invalid("UNKNOWN_FIELD", "Unsupported content object field: " + key);
  }
  const sections = rawContent.sections ?? (clinicalEvolution ? {} : null);
  if (!sections || typeof sections !== "object" || Array.isArray(sections)) {
    invalid("INVALID_DOCUMENT_SECTIONS", "Document content requires a sections object");
  }
  const sectionKeys = Object.keys(sections);
  if ((!clinicalEvolution && sectionKeys.length < 1) || sectionKeys.length > SECTION_KEYS.size) {
    invalid("INVALID_DOCUMENT_SECTIONS", "At least one supported document section is required");
  }
  for (const [key, value] of Object.entries(sections)) {
    if (!SECTION_KEYS.has(key)) invalid("UNKNOWN_DOCUMENT_SECTION", "Unsupported document section: " + key);
    if (typeof value !== "string" || value.trim().length < 1 || value.length > 4000) {
      invalid("INVALID_DOCUMENT_SECTION_VALUE", "Each document section must contain 1 to 4000 characters");
    }
  }

  const clinicalEvidenceRefs = clinicalEvolution?.evidence_refs ?? [];
  const refs = input.source_evidence_refs ?? clinicalEvidenceRefs;
  if (!Array.isArray(refs) || refs.length > 20 || refs.some(ref =>
    typeof ref !== "string" || ref.length > 512 || !EVIDENCE_PATTERNS.some(pattern => pattern.test(ref))
  )) {
    invalid("INVALID_EVIDENCE_REFERENCES", "Only canonical, source-verified MEDFLOW evidence references are accepted");
  }
  if (new Set(refs).size !== refs.length) invalid("DUPLICATE_EVIDENCE_REFERENCE", "Evidence references must be unique");
  if (clinicalEvolution &&
      [...refs].sort().join("\\n") !== [...clinicalEvidenceRefs].sort().join("\\n")) {
    invalid("CLINICAL_EVIDENCE_REFERENCE_MISMATCH",
      "source_evidence_refs must exactly match the clinical-evolution section evidence_refs");
  }

  const normalizedContent = {
    sections: Object.freeze({ ...sections }),
    ...(clinicalEvolution ? {
      clinical_evolution: Object.freeze({
        contract_ref: clinicalEvolution.contract_ref,
        contract_version: clinicalEvolution.contract_version,
        template_policy_resolution: "unresolved",
        snapshot: clinicalEvolution.snapshot
      })
    } : {})
  };
  return Object.freeze({
    ...(allowDocumentType ? { documentType: input.document_type, title: input.title.trim() } : {}),
    ...(clinicalEvolution ? {
      clinicalEvolution,
      noteDocumentType: clinicalEvolution.note_document_type
    } : {}),
    syntheticOnly: true,
    content: Object.freeze(normalizedContent),
    evidenceRefs: Object.freeze([...refs])
  });
}

export function assertClinicalReasonCode(value) {
  if (typeof value !== "string" || !/^[a-z][a-z0-9_-]{2,63}$/.test(value)) {
    invalid("INVALID_REASON_CODE", "A bounded reason_code is required");
  }
  return value;
}

export function assertExpectedVersion(value) {
  if (!Number.isInteger(value) || value < 1) {
    invalid("INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  return value;
}

export function assertAttestationReferences({ credentialRef, attestationRef }) {
  if (typeof credentialRef !== "string" || credentialRef.trim().length < 1 || credentialRef.length > 256 ||
      typeof attestationRef !== "string" || attestationRef.trim().length < 1 || attestationRef.length > 512) {
    invalid("INVALID_ATTESTATION_REFERENCE", "Opaque credential_ref and attestation_ref are required");
  }
  return {
    credentialRef: credentialRef.trim(),
    attestationRef: attestationRef.trim()
  };
}

export { DOCUMENT_TYPES, SECTION_KEYS };
