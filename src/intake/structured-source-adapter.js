const PATIENT_REFERENCE = /^DEMO-[A-Z0-9-]{1,24}$/;
const SOURCE_SYSTEM = /^DEMO-[A-Z0-9-]{1,32}$/;
const SOURCE_RECORD = /^SRC-DEMO-[A-Z0-9-]{1,48}$/;
const SOURCE_VERSION = /^v?[0-9]{1,3}(?:\.[0-9]{1,3}){0,2}$/;

const FIELD_RULES = Object.freeze({
  name: value => typeof value === "string" && value.trim().length > 0 && value.length <= 120 && !/[\u0000-\u001f]/.test(value),
  age: value => Number.isInteger(value) && value >= 0 && value <= 130,
  sex: value => ["F", "M", "U"].includes(value),
  encounter: value => typeof value === "string" && /^ENC-DEMO-[A-Z0-9-]{1,40}$/.test(value),
  service: value => typeof value === "string" && value.trim().length > 0 && value.length <= 80 && !/[\u0000-\u001f]/.test(value)
});

const PATIENT_FIELDS = Object.freeze({
  name: "name",
  age: "age",
  sex: "sex",
  encounter: "encounter",
  service: "unit"
});

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function exactKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw httpError(400, "UNKNOWN_FIELD", `Unsupported ${label} field: ${key}`);
    }
  }
}

function assertObject(value, code, message) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw httpError(400, code, message);
  }
}

function assertSource(source) {
  assertObject(source, "INVALID_SOURCE_PROVENANCE", "Each candidate field requires source provenance");
  exactKeys(source, ["system", "record_id", "version", "observed_at"], "source");
  if (typeof source.system !== "string" || !SOURCE_SYSTEM.test(source.system)) {
    throw httpError(400, "INVALID_SOURCE_SYSTEM", "Source system must use a DEMO- namespace");
  }
  if (typeof source.record_id !== "string" || !SOURCE_RECORD.test(source.record_id)) {
    throw httpError(400, "INVALID_SOURCE_RECORD", "Source record must use an SRC-DEMO- reference");
  }
  if (typeof source.version !== "string" || !SOURCE_VERSION.test(source.version)) {
    throw httpError(400, "INVALID_SOURCE_VERSION", "Source record version is invalid");
  }
  if (
    typeof source.observed_at !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(source.observed_at) ||
    !Number.isFinite(Date.parse(source.observed_at))
  ) {
    throw httpError(400, "INVALID_SOURCE_TIMESTAMP", "Source observed_at must be an ISO 8601 timestamp with timezone");
  }
  return {
    system: source.system,
    record_id: source.record_id,
    version: source.version,
    observed_at: new Date(source.observed_at).toISOString()
  };
}

export function assertStructuredIntakeImport(body) {
  assertObject(body, "INVALID_IMPORT_BODY", "Structured intake import must be a JSON object");
  exactKeys(body, ["target_patient_id", "patient_reference", "synthetic", "fields"], "import");

  if (body.synthetic !== true) {
    throw httpError(400, "NON_SYNTHETIC_SOURCE_REJECTED", "This adapter accepts synthetic demonstration sources only");
  }
  if (
    typeof body.target_patient_id !== "string" ||
    !PATIENT_REFERENCE.test(body.target_patient_id) ||
    typeof body.patient_reference !== "string" ||
    !PATIENT_REFERENCE.test(body.patient_reference)
  ) {
    throw httpError(400, "INVALID_PATIENT_REFERENCE", "Patient references must use the DEMO- namespace");
  }
  if (body.patient_reference !== body.target_patient_id) {
    throw httpError(409, "PATIENT_REFERENCE_MISMATCH", "Imported patient reference does not match the selected record");
  }

  assertObject(body.fields, "INVALID_CANDIDATE_FIELDS", "Import fields must be an object");
  const keys = Object.keys(body.fields);
  if (keys.length < 1 || keys.length > Object.keys(FIELD_RULES).length) {
    throw httpError(400, "INVALID_CANDIDATE_FIELDS", "Provide between one and five supported candidate fields");
  }

  const fields = {};
  for (const [name, candidate] of Object.entries(body.fields)) {
    const validator = FIELD_RULES[name];
    if (!validator) throw httpError(400, "UNKNOWN_CANDIDATE_FIELD", `Unsupported candidate field: ${name}`);
    assertObject(candidate, "INVALID_CANDIDATE_FIELD", `Candidate ${name} must include a value and provenance`);
    exactKeys(candidate, ["value", "source"], name);
    if (!Object.hasOwn(candidate, "value") || !Object.hasOwn(candidate, "source")) {
      throw httpError(400, "INVALID_CANDIDATE_FIELD", `Candidate ${name} must include a value and source provenance`);
    }
    if (!validator(candidate.value)) {
      throw httpError(400, "INVALID_CANDIDATE_VALUE", `Candidate value for ${name} is invalid`);
    }
    fields[name] = {
      value: candidate.value,
      source: assertSource(candidate.source)
    };
  }

  return {
    target_patient_id: body.target_patient_id,
    patient_reference: body.patient_reference,
    fields
  };
}

function comparable(value) {
  if (typeof value === "number") return String(value);
  return String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("es-MX");
}

export function buildStructuredIntakePreview(command, patient) {
  const fields = Object.entries(command.fields).map(([name, candidate]) => {
    const currentValue = patient[PATIENT_FIELDS[name]];
    const comparison = comparable(candidate.value) === comparable(currentValue) ? "match" : "discrepancy";
    return {
      field: name,
      candidate_value: candidate.value,
      current_value: currentValue,
      comparison,
      review_status: "candidate",
      provenance: {
        source_system: candidate.source.system,
        source_record_id: candidate.source.record_id,
        source_record_version: candidate.source.version,
        retrieved_at: candidate.source.observed_at
      }
    };
  });

  return {
    patient_reference: command.patient_reference,
    source_type: "synthetic-structured-json",
    review_state: "pending_human_review",
    fields
  };
}
