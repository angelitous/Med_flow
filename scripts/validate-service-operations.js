import { readFile } from "node:fs/promises";
import { createServiceOperationsValidators, validateServiceRegister, validateServiceDossier, validateServiceDiscoveryWorkPackages } from "../src/service-operations/validator.js";

const readJson = async relativePath =>
  JSON.parse(await readFile(new URL(relativePath, import.meta.url), "utf8"));

const validators = await createServiceOperationsValidators();
const register = await readJson("../config/service-operations/service-register.v1.json");
const example = await readJson("../examples/service-operations/pat-reg-dossier.synthetic.example.json");
const discoveryPackages = await readJson("../config/service-operations/service-discovery-work-packages.v1.json");
const promptLibrary = await readJson("../config/service-operations/service-discovery-prompt-library.v1.json");
const serviceSpecificProfiles = await readJson("../config/service-operations/service-specific-discovery-profiles.v1.json");

const registerResult = validateServiceRegister(register, validators);
const dossierResult = validateServiceDossier(example, validators);
const discoveryResult = validateServiceDiscoveryWorkPackages(discoveryPackages, register, validators, promptLibrary, serviceSpecificProfiles);
const failures = [];

if (!registerResult.valid) failures.push({ artifact: "service-register", errors: registerResult.errors });
if (!dossierResult.valid) failures.push({ artifact: "synthetic-example-dossier", errors: dossierResult.errors });
if (!discoveryResult.valid) failures.push({ artifact: "service-discovery-work-packages", errors: discoveryResult.errors });

if (register.status === "approved" && register.services.some(service => service.activation_state !== "active" && service.dossier_state === "approved")) {
  failures.push({
    artifact: "service-register",
    errors: [{ code: "REGISTER_STATE_CONFLICT", path: "services", message: "Approved service dossier and activation state must be reconciled." }]
  });
}

if (failures.length) {
  process.stderr.write(JSON.stringify({ valid: false, failures }, null, 2) + "\n");
  process.exitCode = 1;
} else {
  const activeServices = register.services.filter(service => service.activation_state === "active").length;
  process.stdout.write(JSON.stringify({
    valid: true,
    serviceCount: registerResult.serviceCount,
    activeServices,
    servicesRequiringDiscovery: register.services.filter(service => service.dossier_state === "not_started").length,
    discoveryWorkPackages: discoveryResult.serviceCount,
    discoveryPackagesNotStarted: discoveryResult.workPackagesNotStarted,
    activeDiscoveryPackages: discoveryResult.activePackages,
    promptProfiles: discoveryResult.promptProfiles,
    taskHypothesisReviews: discoveryResult.taskHypothesisReviews,
    candidateFormatReviews: discoveryResult.candidateFormatReviews,
    serviceSpecificProfiles: discoveryResult.serviceSpecificProfiles,
    serviceCapabilityHypotheses: discoveryResult.serviceCapabilityHypotheses,
    serviceSpecificCandidateFormats: discoveryResult.serviceSpecificCandidateFormats,
    syntheticExample: dossierResult.counts,
    note: "Validation proves contract consistency only. It does not prove that current-state work has been observed or that any service is institutionally approved."
  }, null, 2) + "\n");
}
