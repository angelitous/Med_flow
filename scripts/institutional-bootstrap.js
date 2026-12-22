#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createBootstrapReport, validateInstitutionProfile } from "../src/institutional-bootstrap/profile.js";
import { isFhirProtocol, probeFhirCapability } from "../src/institutional-bootstrap/fhir-capability-probe.js";

function option(args, name, fallback = null) {
  const inline = args.find(value => value.startsWith(name + "="));
  if (inline) return inline.slice(name.length + 1);
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] || fallback : fallback;
}

async function loadProfile(args) {
  const path = resolve(process.cwd(), option(args, "--profile", "deployment/profiles/synthetic-reference.json"));
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw);
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0] || "check";
  if (command === "check") {
    const profile = await loadProfile(args);
    const validation = validateInstitutionProfile(profile);
    const report = createBootstrapReport(profile, process.env);
    process.stdout.write(JSON.stringify({ validation, report }, null, 2) + "\n");
    if (!validation.valid) process.exitCode = 2;
    return;
  }
  if (command === "probe-fhir") {
    const profile = await loadProfile(args);
    const validation = validateInstitutionProfile(profile);
    if (!validation.valid) throw new Error("Institution profile is invalid; run the check command first");
    const systemId = option(args, "--system-id");
    if (!systemId) throw new Error("probe-fhir requires --system-id");
    const integration = profile.integrations.find(item => item.id === systemId);
    if (!integration) throw new Error("The requested integration id is not present in the profile");
    if (!isFhirProtocol(integration.protocol) || integration.activation !== "discovery_only") {
      throw new Error("Only FHIR integrations explicitly configured as discovery_only can be probed");
    }
    if (integration.data_direction !== "not_configured") {
      throw new Error("FHIR discovery-only profile must not configure data exchange");
    }
    const result = await probeFhirCapability({
      baseUrl: integration.endpoint_url,
      allowedOrigins: profile.integration_policy.allowed_fhir_origins
    });
    process.stdout.write(JSON.stringify({ integration_id: systemId, result }, null, 2) + "\n");
    return;
  }
  throw new Error("Supported commands: check, probe-fhir");
}

main().catch(error => {
  process.stderr.write("MEDFLOW bootstrap: " + error.message + "\n");
  process.exitCode = 1;
});
