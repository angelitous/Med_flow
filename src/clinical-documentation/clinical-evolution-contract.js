import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const schemaUrl = new URL("../../contracts/v1/clinical-evolution-draft-create.schema.json", import.meta.url);
const clinicalEvolutionSchema = JSON.parse(readFileSync(schemaUrl, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateClinicalEvolutionDraft = ajv.compile(clinicalEvolutionSchema);

const NOTE_DOCUMENT_TYPES = Object.freeze({
  daily_inpatient_evolution: "progress_note",
  emergency_evolution: "progress_note",
  consultation_note: "assessment_note",
  nursing_evolution: "progress_note",
  discharge_summary: "discharge_summary"
});
const VERIFIED_EVIDENCE_PATTERNS = [
  /^urn:medflow:evidence:capture-media:[0-9a-f-]{36}:[a-f0-9]{64}$/i,
  /^urn:medflow:evidence:capture-field:[0-9a-f-]{36}:(?:name|age|sex|encounter|service)$/i,
  /^urn:medflow:evidence:identity-decision:[0-9a-f-]{36}:[0-9a-f-]{36}$/i
];

function fail(status, code, message, details = undefined) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  if (details !== undefined) error.details = details;
  throw error;
}
function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const nested of Object.values(value)) deepFreeze(nested);
  return Object.freeze(value);
}

export function assertClinicalEvolutionDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail(400, "INVALID_CLINICAL_EVOLUTION_DRAFT", "A clinical-evolution draft object is required");
  }
  if (!validateClinicalEvolutionDraft(input)) {
    fail(400, "CLINICAL_EVOLUTION_CONTRACT_INVALID",
      "Clinical-evolution draft does not satisfy the MEDFLOW v1 contract",
      (validateClinicalEvolutionDraft.errors || []).map(error => ({
        path: error.instancePath, keyword: error.keyword, message: error.message
      })));
  }
  if (!NOTE_DOCUMENT_TYPES[input.note_type]) {
    fail(409, "CLINICAL_DOCUMENT_TYPE_MAPPING_REQUIRED",
      "The note type requires an approved institutional document-type mapping before it can be persisted");
  }
  const evidenceRefs = [];
  for (const section of input.sections) {
    if (section.state === "present" && !section.content.trim()) {
      fail(400, "PRESENT_SECTION_WITHOUT_CONTENT",
        "A section marked present must contain documented content");
    }
    for (const evidenceRef of section.evidence_refs) {
      if (!VERIFIED_EVIDENCE_PATTERNS.some(pattern => pattern.test(evidenceRef))) {
        fail(400, "UNVERIFIABLE_CLINICAL_EVIDENCE_REFERENCE",
          "Section evidence_refs must use a canonical MEDFLOW evidence reference; generic source_refs remain provenance only");
      }
      evidenceRefs.push(evidenceRef);
    }
  }
  return deepFreeze({
    contract_ref: "contracts/v1/clinical-evolution-draft-create.schema.json",
    contract_version: "v1",
    snapshot: structuredClone(input),
    note_document_type: NOTE_DOCUMENT_TYPES[input.note_type],
    evidence_refs: [...new Set(evidenceRefs)]
  });
}

export function assertClinicalEvolutionContext(snapshot, { patientId, encounterId, encounterVersion }) {
  if (!snapshot) return;
  const input = snapshot.snapshot;
  if (typeof patientId !== "string" || input.patient_ref.toLowerCase() !== patientId.toLowerCase()) {
    fail(409, "CLINICAL_EVOLUTION_PATIENT_MISMATCH",
      "clinical-evolution patient_ref does not match the authorized encounter patient");
  }
  if (typeof encounterId !== "string" || input.encounter_ref.toLowerCase() !== encounterId.toLowerCase()) {
    fail(409, "CLINICAL_EVOLUTION_ENCOUNTER_MISMATCH",
      "clinical-evolution encounter_ref does not match the authorized encounter");
  }
  if (!Number.isInteger(encounterVersion) || input.expected_encounter_version !== encounterVersion) {
    fail(409, "CLINICAL_EVOLUTION_ENCOUNTER_VERSION_CONFLICT",
      "clinical-evolution expected_encounter_version is stale");
  }
}

export function getClinicalEvolutionDocumentType(noteType) {
  return NOTE_DOCUMENT_TYPES[noteType] || null;
}
