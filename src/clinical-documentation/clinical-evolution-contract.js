import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const v1SchemaUrl = new URL("../../contracts/v1/clinical-evolution-draft-create.schema.json", import.meta.url);
const v2SchemaUrl = new URL("../../contracts/v2/clinical-evolution-draft-create.schema.json", import.meta.url);
const v1Schema = JSON.parse(readFileSync(v1SchemaUrl, "utf8"));
const v2Schema = JSON.parse(readFileSync(v2SchemaUrl, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validators = new Map([
  [1, ajv.compile(v1Schema)],
  [2, ajv.compile(v2Schema)]
]);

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
  const contractVersion = input.contract_version === 2 ? 2 : 1;
  const validate = validators.get(contractVersion);
  if (!validate(input)) {
    fail(400, "CLINICAL_EVOLUTION_CONTRACT_INVALID",
      `Clinical-evolution draft does not satisfy the MEDFLOW v${contractVersion} contract`,
      (validate.errors || []).map(error => ({
        path: error.instancePath, keyword: error.keyword, message: error.message
      })));
  }
  if (input.input_modes.includes("voice")) {
    fail(409, "VOICE_CANDIDATE_REVIEW_REQUIRED",
      "Voice input is not accepted until a persisted extraction candidate has been reviewed and explicitly confirmed");
  }
  if (!NOTE_DOCUMENT_TYPES[input.note_type]) {
    fail(409, "CLINICAL_DOCUMENT_TYPE_MAPPING_REQUIRED",
      "The note type requires an approved institutional document-type mapping before it can be persisted");
  }

  const evidenceRefs = [];
  const authoredSections = [];
  for (const section of input.sections) {
    if (section.state === "present" && !section.content.trim()) {
      fail(400, "PRESENT_SECTION_WITHOUT_CONTENT",
        "A section marked present must contain documented content");
    }
    if (contractVersion === 2 && section.authored_input_mode) {
      if (section.state !== "present") {
        fail(400, "AUTHORED_INPUT_REQUIRES_PRESENT_SECTION",
          "Only a present section can carry authored-input provenance");
      }
      if (!input.input_modes.includes(section.authored_input_mode)) {
        fail(400, "AUTHORED_INPUT_MODE_NOT_DECLARED",
          "The section authored_input_mode must also be declared in input_modes");
      }
      authoredSections.push({
        section_code: section.section_code,
        input_mode: section.authored_input_mode,
        content: section.content
      });
    }
    for (const evidenceRef of section.evidence_refs) {
      if (!VERIFIED_EVIDENCE_PATTERNS.some(pattern => pattern.test(evidenceRef))) {
        fail(400, "UNVERIFIABLE_CLINICAL_EVIDENCE_REFERENCE",
          "Section evidence_refs must use a canonical MEDFLOW evidence reference; source_refs remain provenance only");
      }
      evidenceRefs.push(evidenceRef);
    }
    if (contractVersion === 2 && section.state === "present" &&
        section.evidence_refs.length === 0 && !section.authored_input_mode) {
      fail(400, "PRESENT_SECTION_REQUIRES_EVIDENCE_OR_AUTHORED_SOURCE",
        "A present section requires independently resolvable evidence or an explicit authored_input_mode");
    }
  }

  return deepFreeze({
    contract_ref: `contracts/v${contractVersion}/clinical-evolution-draft-create.schema.json`,
    contract_version: contractVersion,
    snapshot: structuredClone(input),
    note_document_type: NOTE_DOCUMENT_TYPES[input.note_type],
    evidence_refs: [...new Set(evidenceRefs)],
    authored_sections: authoredSections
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
