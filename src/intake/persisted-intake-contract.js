const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SOURCE_SYSTEM = /^DEMO-[A-Z0-9-]{1,32}$/;
const SOURCE_RECORD = /^SRC-DEMO-[A-Z0-9-]{1,48}$/;
const SOURCE_VERSION = /^v?[0-9]{1,3}(?:[.][0-9]{1,3}){0,2}$/;

const FIELD_RULES = Object.freeze({
  name: value => typeof value === "string" && /^Paciente DEMO-[A-Z0-9-]{1,24}$/.test(value),
  age: value => Number.isInteger(value) && value >= 0 && value <= 130,
  sex: value => ["F", "M", "U"].includes(value),
  encounter: value => typeof value === "string" && /^ENC-DEMO-[A-Z0-9-]{1,40}$/.test(value),
  service: value => typeof value === "string" && /^Servicio DEMO-[A-Z0-9-]{1,32}$/.test(value)
});

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertObject(value, code, message) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw httpError(400, code, message);
  }
}

function exactKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw httpError(400, "UNKNOWN_FIELD", `Unsupported ${label} field: ${key}`);
  }
}

function assertSource(source) {
  assertObject(source, "INVALID_SOURCE_PROVENANCE", "Each candidate field requires source provenance");
  exactKeys(source, ["system", "record_id", "version", "observed_at"], "source");
  if (typeof source.system !== "string" || !SOURCE_SYSTEM.test(source.system)) {
    throw httpError(400, "INVALID_SOURCE_SYSTEM", "Source system must use a reserved DEMO namespace");
  }
  if (typeof source.record_id !== "string" || !SOURCE_RECORD.test(source.record_id)) {
    throw httpError(400, "INVALID_SOURCE_RECORD", "Source record must use a reserved SRC-DEMO reference");
  }
  if (typeof source.version !== "string" || !SOURCE_VERSION.test(source.version)) {
    throw httpError(400, "INVALID_SOURCE_VERSION", "Source record version is invalid");
  }
  if (typeof source.observed_at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(source.observed_at) ||
      !Number.isFinite(Date.parse(source.observed_at))) {
    throw httpError(400, "INVALID_SOURCE_TIMESTAMP", "Source observed_at must be an ISO 8601 timestamp with timezone");
  }
  return {
    system: source.system,
    record_id: source.record_id,
    version: source.version,
    observed_at: new Date(source.observed_at).toISOString()
  };
}

/**
 * Core capture endpoint is deliberately synthetic-only until the institution's
 * identity, protected artifact custody, key management and privacy gates exist.
 * Values use reserved DEMO namespaces; this is not an OCR/LLM or PHI ingestion API.
 */
export function assertPersistedIntakeImport(body) {
  assertObject(body, "INVALID_IMPORT_BODY", "Persisted intake import must be a JSON object");
  exactKeys(body, ["patient_id", "encounter_id", "synthetic", "fields"], "import");
  if (body.synthetic !== true) {
    throw httpError(400, "NON_SYNTHETIC_SOURCE_REJECTED", "Persisted intake currently accepts synthetic demonstration sources only");
  }
  if (typeof body.patient_id !== "string" || !UUID_PATTERN.test(body.patient_id)) {
    throw httpError(400, "INVALID_PATIENT_ID", "patient_id must be an opaque Core UUID");
  }
  if (body.encounter_id !== undefined && body.encounter_id !== null &&
      (typeof body.encounter_id !== "string" || !UUID_PATTERN.test(body.encounter_id))) {
    throw httpError(400, "INVALID_ENCOUNTER_ID", "encounter_id must be null or a Core UUID");
  }
  assertObject(body.fields, "INVALID_CANDIDATE_FIELDS", "Import fields must be an object");
  const entries = Object.entries(body.fields);
  if (entries.length < 1 || entries.length > Object.keys(FIELD_RULES).length) {
    throw httpError(400, "INVALID_CANDIDATE_FIELDS", "Provide between one and five supported candidate fields");
  }

  const fields = {};
  for (const [fieldKey, candidate] of entries) {
    const validator = FIELD_RULES[fieldKey];
    if (!validator) throw httpError(400, "UNKNOWN_CANDIDATE_FIELD", `Unsupported candidate field: ${fieldKey}`);
    assertObject(candidate, "INVALID_CANDIDATE_FIELD", `Candidate ${fieldKey} must include value and provenance`);
    exactKeys(candidate, ["value", "source"], fieldKey);
    if (!Object.hasOwn(candidate, "value") || !Object.hasOwn(candidate, "source")) {
      throw httpError(400, "INVALID_CANDIDATE_FIELD", `Candidate ${fieldKey} requires value and source`);
    }
    if (!validator(candidate.value)) {
      throw httpError(400, "INVALID_CANDIDATE_VALUE", `Candidate value for ${fieldKey} is not an allowed synthetic value`);
    }
    fields[fieldKey] = { value: candidate.value, source: assertSource(candidate.source) };
  }

  return {
    patient_id: body.patient_id,
    encounter_id: body.encounter_id ?? null,
    fields
  };
}
