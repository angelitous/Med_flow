import { isIP } from "node:net";
import { assertSyntheticPartnerProfile, assertUuid } from "../partner-adapters/profile.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET_MATERIAL_KEY = /(?:access.?token|authorization|client.?secret|private.?key|certificate.?pem|password|bearer)/i;
const VAULT_REFERENCE = /^vault:\/\/[A-Za-z0-9._/-]{8,180}$/;
const RESOURCE_ID = /^[A-Za-z0-9.-]{1,64}$/;

function fail(message, code = "INVALID_SANDBOX_CONNECTOR") {
  const error = new TypeError(message);
  error.code = code;
  return error;
}

function hasInlineSecret(value, path = "connector") {
  if (!value || typeof value !== "object") return false;
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_MATERIAL_KEY.test(key)) return true;
    if (child && typeof child === "object" && hasInlineSecret(child, path + "." + key)) return true;
  }
  return false;
}

function validateAllowedOrigin(value) {
  let url;
  try { url = new URL(value); }
  catch { throw fail("Every allowed origin must be an absolute HTTPS origin"); }
  if (url.protocol !== "https:" || url.origin !== value || url.pathname !== "/" ||
      url.username || url.password || url.search || url.hash) {
    throw fail("Allowed origins must be canonical HTTPS origins without paths or credentials");
  }
  return url.origin;
}

function validateEndpoint(value, allowedOrigins, expectedServerName) {
  if (typeof value !== "string" || value.includes("\\") || /%(?:2e|2f|5c)/i.test(value)) {
    throw fail("FHIR endpoint base URL is invalid");
  }
  let url;
  try { url = new URL(value); }
  catch { throw fail("FHIR endpoint base URL must be absolute"); }

  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw fail("Partner sandbox endpoints require HTTPS and cannot contain credentials, query parameters or fragments");
  }
  if (isIP(url.hostname) !== 0 || !url.hostname.includes(".") ||
      /(?:^|\.)(?:localhost|local|internal)$/.test(url.hostname)) {
    throw fail("Partner endpoint must use an approved DNS hostname, not an IP or local hostname");
  }
  if (!allowedOrigins.includes(url.origin)) {
    throw fail("FHIR endpoint origin is not allowlisted by the connector contract");
  }
  if (url.pathname.split("/").some(segment => segment === "." || segment === "..")) {
    throw fail("FHIR endpoint path traversal is not permitted");
  }
  if (url.hostname !== expectedServerName) {
    throw fail("The configured TLS server identity must match the allowlisted endpoint hostname");
  }
  return url.toString().endsWith("/") ? url.toString() : url.toString() + "/";
}

export function assertTrustedFhirResourceId(value) {
  if (typeof value !== "string" || !RESOURCE_ID.test(value)) {
    throw fail("A trusted, bounded FHIR Encounter resource id is required", "INVALID_SOURCE_REFERENCE");
  }
  return value;
}

/**
 * Validates the connector record loaded from the institution-controlled registry.
 * This is deliberately a sandbox-only, one-resource, read-only contract.
 * It carries secret references, never secret material.
 */
export function validateSandboxConnector(connector, profile) {
  if (!connector || typeof connector !== "object" || Array.isArray(connector)) {
    throw fail("A partner sandbox connector record is required");
  }
  const allowedKeys = new Set([
    "connectorId", "partnerId", "profileVersion", "tenantId", "facilityId",
    "environment", "protocol", "endpointBaseUrl", "allowedOrigins", "auth",
    "permissions", "shadowOnly", "timeoutMs", "maxResponseBytes", "retry"
  ]);
  if (Object.keys(connector).some(key => !allowedKeys.has(key))) {
    throw fail("The connector contains unsupported configuration fields");
  }
  if (hasInlineSecret(connector)) {
    throw fail("Connector records must contain secret references, never credentials or private-key material");
  }

  assertUuid(connector.connectorId, "Connector id");
  assertUuid(connector.tenantId, "Tenant id");
  assertUuid(connector.facilityId, "Facility id");
  assertSyntheticPartnerProfile(profile);

  if (connector.partnerId !== profile.partnerId || connector.profileVersion !== profile.profileVersion ||
      connector.environment !== "sandbox" || connector.protocol !== "fhir-r4" ||
      profile.fhir?.readOnly !== true || profile.writeBack !== false ||
      profile.direction !== "inbound") {
    throw fail("Only the matching inbound-only synthetic FHIR R4 profile can run in this sandbox");
  }
  if (connector.shadowOnly !== true) {
    throw fail("Partner sandbox execution must remain in shadow mode");
  }

  if (!Array.isArray(connector.allowedOrigins) || connector.allowedOrigins.length < 1 ||
      connector.allowedOrigins.length > 10) {
    throw fail("Between one and ten exact HTTPS origins must be allowlisted");
  }
  const allowedOrigins = [...new Set(connector.allowedOrigins.map(validateAllowedOrigin))];
  const auth = connector.auth;
  if (!auth || typeof auth !== "object" ||
      Object.keys(auth).some(key => !["scheme", "credentialRef", "expectedServerName"].includes(key)) ||
      auth.scheme !== "mtls" || !VAULT_REFERENCE.test(auth.credentialRef || "") ||
      typeof auth.expectedServerName !== "string" || auth.expectedServerName.length > 253) {
    throw fail("Sandbox transport requires an mTLS secret reference and an expected server identity");
  }
  const endpointBaseUrl = validateEndpoint(connector.endpointBaseUrl, allowedOrigins, auth.expectedServerName);

  const permissions = connector.permissions;
  if (!permissions || typeof permissions !== "object" ||
      Object.keys(permissions).length !== 5 ||
      permissions.encounterRead !== true ||
      permissions.encounterSearch !== false ||
      permissions.patientRead !== false ||
      permissions.create !== false ||
      permissions.update !== false) {
    throw fail("Sandbox permissions must allow only Encounter read; search and all writes must be disabled");
  }
  if (!Number.isInteger(connector.timeoutMs) || connector.timeoutMs < 250 || connector.timeoutMs > 30000) {
    throw fail("Connector timeoutMs must be between 250 and 30000");
  }
  if (!Number.isInteger(connector.maxResponseBytes) ||
      connector.maxResponseBytes < 1024 || connector.maxResponseBytes > 4 * 1024 * 1024) {
    throw fail("Connector maxResponseBytes must be between 1024 and 4194304");
  }

  const retry = connector.retry;
  if (!retry || typeof retry !== "object" ||
      Object.keys(retry).some(key => !["maxAttempts", "baseDelayMs", "maxDelayMs"].includes(key)) ||
      !Number.isInteger(retry.maxAttempts) || retry.maxAttempts < 1 || retry.maxAttempts > 8 ||
      !Number.isInteger(retry.baseDelayMs) || retry.baseDelayMs < 250 || retry.baseDelayMs > 60000 ||
      !Number.isInteger(retry.maxDelayMs) || retry.maxDelayMs < retry.baseDelayMs || retry.maxDelayMs > 300000) {
    throw fail("Connector retry policy is outside the bounded sandbox limits");
  }

  return Object.freeze({
    ...connector,
    endpointBaseUrl,
    allowedOrigins,
    auth: Object.freeze({ ...auth }),
    permissions: Object.freeze({ ...permissions }),
    retry: Object.freeze({ ...retry })
  });
}
