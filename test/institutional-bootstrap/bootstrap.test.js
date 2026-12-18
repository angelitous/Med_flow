import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validateInstitutionProfile, createBootstrapReport } from "../../src/institutional-bootstrap/profile.js";

const profile = JSON.parse(await readFile(
  new URL("../../deployment/profiles/synthetic-reference.json", import.meta.url), "utf8"
));

test("synthetic institution profile conforms to the versioned bootstrap contract", () => {
  const result = validateInstitutionProfile(profile);
  assert.deepEqual(result, { valid: true, issues: [] });
  const report = createBootstrapReport(profile, {});
  assert.equal(report.status, "sandbox_ready");
  assert.equal(report.facility_count, 1);
  assert.equal(report.department_count, 4);
  assert.ok(report.requested_modules.every(module => module.status === "requested_not_activated"));
  assert.equal(report.integration_controls.write_back_enabled, false);
  assert.equal(report.integration_controls.automatic_network_scanning, false);
});

test("production profile reports missing environment variable names without exposing values", () => {
  const production = structuredClone(profile);
  production.deployment.environment = "production";
  const report = createBootstrapReport(production, {
    MEDFLOW_DATABASE_URL: "postgres://secret-user:secret-password@db/medflow"
  });
  assert.equal(report.status, "production_configuration_incomplete");
  assert.deepEqual(report.missing_environment, [
    "MEDFLOW_OIDC_ISSUER",
    "MEDFLOW_OIDC_AUDIENCE",
    "MEDFLOW_OIDC_JWKS_URL"
  ]);
  assert.equal(JSON.stringify(report).includes("secret-password"), false);
  assert.equal(report.production_activation.startsWith("requires institutional"), true);
});

test("profile validation rejects duplicate IDs, unknown fields and attempted write-back activation", () => {
  const duplicate = structuredClone(profile);
  duplicate.facilities.push(structuredClone(duplicate.facilities[0]));
  assert.equal(validateInstitutionProfile(duplicate).valid, false);

  const unknown = structuredClone(profile);
  unknown.unreviewed_override = true;
  assert.equal(validateInstitutionProfile(unknown).valid, false);

  const writeBack = structuredClone(profile);
  writeBack.integrations.push({
    id: "HIS-01",
    system_type: "HIS",
    protocol: "fhir-r4",
    endpoint_url: "https://his.example.test/fhir",
    activation: "write_back",
    data_direction: "read_only",
    system_owner: "Hospital IT",
    credential_ref: "secret://integrations/his/token"
  });
  assert.equal(validateInstitutionProfile(writeBack).valid, false);
});

test("FHIR profile must use an HTTPS origin on the explicit allowlist", () => {
  const unapproved = structuredClone(profile);
  unapproved.integrations.push({
    id: "HIS-01",
    system_type: "HIS",
    protocol: "fhir-r4",
    endpoint_url: "https://his.example.test/fhir",
    activation: "discovery_only",
    data_direction: "not_configured",
    system_owner: "Hospital IT"
  });
  assert.equal(validateInstitutionProfile(unapproved).valid, false);

  unapproved.integration_policy.allowed_fhir_origins.push("https://his.example.test");
  assert.equal(validateInstitutionProfile(unapproved).valid, true);
});
