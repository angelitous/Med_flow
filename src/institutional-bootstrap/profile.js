import Ajv2020 from "ajv/dist/2020.js";
import { readFile } from "node:fs/promises";

const schemaUrl = new URL("../../contracts/institutional-bootstrap/v1/institution-profile.schema.json", import.meta.url);
const schema = JSON.parse(await readFile(schemaUrl, "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: true });
const validateSchema = ajv.compile(schema);

function uniqueValues(items, key) {
  const seen = new Set();
  const duplicates = [];
  for (const item of items || []) {
    const value = item?.[key];
    if (typeof value !== "string") continue;
    if (seen.has(value)) duplicates.push(value);
    seen.add(value);
  }
  return duplicates;
}

export function validateInstitutionProfile(profile) {
  const valid = validateSchema(profile);
  const issues = (validateSchema.errors || []).map(error => ({
    path: error.instancePath || "/",
    message: error.message || "Invalid value"
  }));

  if (valid && profile) {
    for (const id of uniqueValues(profile.facilities, "id")) {
      issues.push({ path: "/facilities", message: "Duplicate facility id: " + id });
    }
    for (let i = 0; i < (profile.facilities || []).length; i += 1) {
      const facility = profile.facilities[i];
      for (const id of uniqueValues(facility.departments, "id")) {
        issues.push({
          path: "/facilities/" + i + "/departments",
          message: "Duplicate department id within facility: " + id
        });
      }
    }
    for (const id of uniqueValues(profile.integrations, "id")) {
      issues.push({ path: "/integrations", message: "Duplicate integration id: " + id });
    }

    const allowedOrigins = new Set(profile.integration_policy.allowed_fhir_origins);
    for (let i = 0; i < profile.integrations.length; i += 1) {
      const integration = profile.integrations[i];
      if (!integration.endpoint_url) continue;
      let endpoint;
      try {
        endpoint = new URL(integration.endpoint_url);
      } catch {
        issues.push({ path: "/integrations/" + i + "/endpoint_url", message: "Endpoint must be an absolute URL" });
        continue;
      }
      if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        issues.push({
          path: "/integrations/" + i + "/endpoint_url",
          message: "Endpoint URLs cannot contain credentials, query parameters or fragments; use credential_ref for secret references"
        });
      }
      if (["fhir-r4", "fhir-r4b", "fhir-r5"].includes(integration.protocol)) {
        if (endpoint.protocol !== "https:") {
          issues.push({ path: "/integrations/" + i + "/endpoint_url", message: "FHIR discovery requires HTTPS" });
        }
        if (!allowedOrigins.has(endpoint.origin)) {
          issues.push({
            path: "/integrations/" + i + "/endpoint_url",
            message: "FHIR endpoint origin is not present in integration_policy.allowed_fhir_origins"
          });
        }
      }
      if (integration.activation === "discovery_only" && integration.data_direction !== "not_configured") {
        issues.push({
          path: "/integrations/" + i + "/data_direction",
          message: "Discovery-only integrations cannot exchange institutional data"
        });
      }
    }
  }

  return { valid: issues.length === 0, issues };
}

export function createBootstrapReport(profile, env = {}) {
  const validation = validateInstitutionProfile(profile);
  if (!validation.valid) {
    return {
      status: "invalid_profile",
      profile_id: typeof profile?.profile_id === "string" ? profile.profile_id : null,
      validation,
      missing_environment: [],
      requested_modules: [],
      integrations: [],
      production_activation: "blocked"
    };
  }

  const production = profile.deployment.environment === "production";
  const requiredEnvironment = [
    "MEDFLOW_DATABASE_URL",
    "MEDFLOW_OIDC_ISSUER",
    "MEDFLOW_OIDC_AUDIENCE",
    "MEDFLOW_OIDC_JWKS_URL"
  ];
  const missingEnvironment = production
    ? requiredEnvironment.filter(name => typeof env[name] !== "string" || env[name].trim() === "")
    : [];

  const integrations = profile.integrations.map(integration => ({
    id: integration.id,
    system_type: integration.system_type,
    protocol: integration.protocol,
    status: integration.activation === "disabled" ? "disabled" : "discovery_configured_pending_probe",
    writes_enabled: false
  }));

  const status = production
    ? (missingEnvironment.length ? "production_configuration_incomplete" : "pending_institutional_acceptance")
    : "sandbox_ready";

  return {
    status,
    profile_id: profile.profile_id,
    schema_version: profile.schema_version,
    institution_code: profile.institution.code,
    facility_count: profile.facilities.length,
    department_count: profile.facilities.reduce((count, facility) => count + facility.departments.length, 0),
    requested_modules: profile.requested_modules.map(module => ({
      id: module,
      status: "requested_not_activated"
    })),
    integrations,
    missing_environment: missingEnvironment,
    integration_controls: {
      automatic_network_scanning: false,
      automatic_patient_matching: false,
      write_back_enabled: false,
      fhir_discovery_requires_allowlisted_origin: true
    },
    production_activation: production ? "requires institutional security, identity, data-governance and workflow acceptance" : "not_applicable_to_sandbox"
  };
}
