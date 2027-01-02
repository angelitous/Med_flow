import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const schemaUrl = new URL("../../contracts/v1/clinical-document-configuration.schema.json", import.meta.url);
const schema = JSON.parse(readFileSync(schemaUrl, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validate = ajv.compile(schema);

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(code, message, status = 400, details = undefined) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  if (details !== undefined) error.details = details;
  throw error;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const nested of Object.values(value)) deepFreeze(nested);
  return Object.freeze(value);
}

export function assertClinicalConfigurationDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    fail("INVALID_CLINICAL_CONFIGURATION", "A clinical configuration object is required");
  }
  if (!validate(input)) {
    fail(
      "CLINICAL_CONFIGURATION_CONTRACT_INVALID",
      "Clinical configuration does not satisfy the MEDFLOW v1 contract",
      400,
      (validate.errors || []).map(error => ({
        path: error.instancePath,
        keyword: error.keyword,
        message: error.message
      }))
    );
  }
  if (input.service_id !== null && !UUID_PATTERN.test(input.service_id)) {
    fail("INVALID_SERVICE_SCOPE", "service_id must be a UUID or null");
  }
  const effectiveFrom = Date.parse(input.effective_from);
  const effectiveUntil = input.effective_until === null ? null : Date.parse(input.effective_until);
  if (!Number.isFinite(effectiveFrom) ||
      (effectiveUntil !== null && (!Number.isFinite(effectiveUntil) || effectiveUntil <= effectiveFrom))) {
    fail("INVALID_EFFECTIVE_WINDOW", "effective_until must be later than effective_from");
  }
  if (input.artifact_type === "policy") {
    if (!UUID_PATTERN.test(input.authority_source_id || "") ||
        !Number.isSafeInteger(input.authority_source_version) || input.authority_source_version < 1 ||
        typeof input.authority_locator !== "string" ||
        input.authority_locator.trim().length < 1 || input.authority_locator.length > 180) {
      fail("INVALID_AUTHORITY_SOURCE_BINDING",
        "Policies must bind an authority source UUID, positive version and specific article/section locator");
    }
  }
  const sectionCodes = input.artifact_type === "template"
    ? input.content.sections.map(section => section.section_code)
    : [];
  if (new Set(sectionCodes).size !== sectionCodes.length) {
    fail("DUPLICATE_TEMPLATE_SECTION", "Template section_code values must be unique");
  }
  if (input.artifact_type === "template" &&
      input.content.sections.every(section => section.input_modes.length === 0)) {
    fail("TEMPLATE_HAS_NO_INPUT_MODE", "A template must permit at least one explicit input mode");
  }
  // AI-generated suggestions are intentionally not an authority_class or artifact_type.
  // They cannot be registered or resolved as institutional policy through this contract.
  return deepFreeze(structuredClone(input));
}

export function assertClinicalConfigurationScope(context, configuration) {
  if (!context || typeof context.tenantId !== "string" ||
      typeof context.facilityId !== "string" || typeof context.purposeCode !== "string") {
    fail("INVALID_CONFIGURATION_CONTEXT", "An authorized institutional context is required", 403);
  }
  if ((configuration.service_id ?? null) !== (context.serviceId ?? null)) {
    fail("CONFIGURATION_SERVICE_SCOPE_MISMATCH",
      "A configuration can only be managed through the matching authorized service context", 403);
  }
  return configuration;
}
