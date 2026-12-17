import { createHmac } from "node:crypto";

const KEY_VERSION = /^[A-Za-z0-9._-]{1,32}$/;
const HEX_KEY = /^[a-f0-9]{64}$/i;
const SYSTEM = /^(?:https?:\/\/[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~:/?#\[\]@!$&'()*+,;=-]*)?|urn:[A-Za-z0-9][A-Za-z0-9:.-]{1,200})$/;
const TYPES = new Set(["mrn", "national_id", "local_patient_id", "insurance_member_id", "other"]);
const SOURCE_REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,127}$/;

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function createIdentifierKeyring({ keys, activeVersion }) {
  if (!keys || typeof keys !== "object" || Array.isArray(keys) || !KEY_VERSION.test(activeVersion || "")) {
    throw new TypeError("A valid identity HMAC keyring and active key version are required");
  }
  const entries = Object.entries(keys);
  if (entries.length < 1 || entries.length > 8 || !Object.hasOwn(keys, activeVersion)) {
    throw new TypeError("Identity HMAC keyring must contain the active key and at most seven retained keys");
  }
  const parsed = new Map();
  for (const [version, value] of entries) {
    if (!KEY_VERSION.test(version) || typeof value !== "string" || !HEX_KEY.test(value)) {
      throw new TypeError("Each identity HMAC key must be a versioned 32-byte hexadecimal secret");
    }
    parsed.set(version, Buffer.from(value, "hex"));
  }
  return Object.freeze({
    activeVersion,
    keys: parsed
  });
}

export function loadIdentifierKeyring(env = process.env) {
  const raw = env.MEDFLOW_IDENTITY_HMAC_KEYS_JSON;
  const activeVersion = env.MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION;
  if (!raw || !activeVersion) return null;
  try {
    const keys = JSON.parse(raw);
    return createIdentifierKeyring({ keys, activeVersion });
  } catch {
    throw new Error("MEDFLOW identity HMAC key configuration is invalid");
  }
}

export function validateIdentifierInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw httpError(400, "INVALID_IDENTIFIER_INPUT", "Identifier input must be an object");
  }
  const { identifierSystem, identifierType, identifierValue, sourceRecordRef } = input;
  if (typeof identifierSystem !== "string" || identifierSystem.length > 255 || !SYSTEM.test(identifierSystem)) {
    throw httpError(400, "INVALID_IDENTIFIER_SYSTEM", "identifier_system must be a stable URI or URN");
  }
  if (!TYPES.has(identifierType)) {
    throw httpError(400, "INVALID_IDENTIFIER_TYPE", "Unsupported identifier_type");
  }
  if (typeof identifierValue !== "string") {
    throw httpError(400, "INVALID_IDENTIFIER_VALUE", "identifier_value must be a string");
  }
  const normalizedValue = identifierValue.normalize("NFC").trim();
  if (normalizedValue.length < 1 || normalizedValue.length > 256 || /[\u0000-\u001f]/.test(normalizedValue)) {
    throw httpError(400, "INVALID_IDENTIFIER_VALUE", "identifier_value must contain 1 to 256 printable characters");
  }
  if (typeof sourceRecordRef !== "string" || !SOURCE_REF.test(sourceRecordRef)) {
    throw httpError(400, "INVALID_SOURCE_RECORD_REFERENCE", "source_record_ref must be an opaque source record reference");
  }
  return {
    identifierSystem,
    identifierType,
    normalizedValue,
    sourceRecordRef
  };
}

export function fingerprintIdentifier({ tenantId, identifierSystem, identifierType, normalizedValue }, keyring) {
  if (!keyring?.keys || !keyring.keys.has(keyring.activeVersion)) {
    throw httpError(503, "IDENTITY_TOKENIZATION_NOT_CONFIGURED", "Institutional identity tokenization is not configured");
  }
  const message = [
    "medflow-identifier:v1",
    tenantId,
    identifierSystem,
    identifierType,
    normalizedValue
  ].join("\u0000");
  const fingerprints = [];
  for (const [keyVersion, key] of keyring.keys.entries()) {
    fingerprints.push({
      keyVersion,
      identifierHmac: createHmac("sha256", key).update(message, "utf8").digest("hex")
    });
  }
  const active = fingerprints.find(item => item.keyVersion === keyring.activeVersion);
  return { active, fingerprints };
}

export function assertIdentifierReasonCode(value) {
  const allowed = new Set([
    "source_verified",
    "source_not_trusted",
    "identifier_mismatch",
    "duplicate_identity_suspected",
    "insufficient_evidence",
    "institutional_review_required"
  ]);
  if (!allowed.has(value)) {
    throw httpError(400, "INVALID_IDENTITY_REASON", "A governed identity adjudication reason code is required");
  }
  return value;
}

export { httpError as identityHttpError };
