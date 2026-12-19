import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createServiceOperationsValidators,
  validateServiceDossier,
  validateServiceRegister,
  validateServiceDiscoveryWorkPackages,
  validateQueretaroReferenceScope,
  validateQueretaroDocumentLeadRegister,
  validateQueretaroFieldworkPlan,
  validateQueretaroSusFramework,
  validateInstitutionalDocumentLeadRegister,
  validateInstitutionalProcedureExtractRegister,
  validateClinicalDocumentationEvidenceRegister,
  validateClinicalDocumentationDepthStandard,
  validateUniversalServiceActivityProtocol,
  validateUniversalServiceActivityRecord
} from "../../src/service-operations/validator.js";

const readJson = async relativePath =>
  JSON.parse(await readFile(new URL(relativePath, import.meta.url), "utf8"));

const validators = await createServiceOperationsValidators();
const register = await readJson("../../config/service-operations/service-register.v1.json");
const example = await readJson("../../examples/service-operations/pat-reg-dossier.synthetic.example.json");
const discoveryPackages = await readJson("../../config/service-operations/service-discovery-work-packages.v1.json");
const promptLibrary = await readJson("../../config/service-operations/service-discovery-prompt-library.v1.json");
const serviceSpecificProfiles = await readJson("../../config/service-operations/service-specific-discovery-profiles.v1.json");
const queretaroInstitutions = await readJson("../../config/service-operations/queretaro-reference-institutions.v1.json");
const queretaroFacilityScope = await readJson("../../config/service-operations/queretaro-facility-service-scope.v1.json");
const queretaroSeseqDocumentLeads = await readJson("../../config/service-operations/queretaro-seseq-hgq-document-leads.v1.json");
const queretaroFieldworkPlan = await readJson("../../config/service-operations/queretaro-institutional-fieldwork-plan.v1.json");
const queretaroSusFramework = await readJson("../../config/service-operations/queretaro-cross-institutional-sus-framework.v1.json");
const queretaroImssDocumentLeads = await readJson("../../config/service-operations/queretaro-imss-document-leads.v1.json");
const queretaroImssProcedureExtracts = await readJson("../../config/service-operations/queretaro-imss-procedure-evidence-extracts.v1.json");
const queretaroIsssteDocumentLeads = await readJson("../../config/service-operations/queretaro-issste-document-leads.v1.json");
const universalActivityProtocol = await readJson("../../config/service-operations/universal-service-activity-protocol.v1.json");
const clinicalDocumentationDepth = await readJson("../../config/service-operations/clinical-documentation-depth-standard.v1.json");
const clinicalDocumentationEvidence = await readJson("../../config/service-operations/clinical-documentation-evidence-register.v1.json");
const universalActivityRecordExample = await readJson("../../examples/service-operations/universal-service-activity-record.synthetic.example.json");
const universalNonclinicalActivityRecordExample = await readJson("../../examples/service-operations/universal-service-activity-record.nonclinical.synthetic.example.json");

test("all service operations JSON Schema contracts compile under JSON Schema 2020-12", () => {
  assert.equal(Object.keys(validators).length, 27);
  for (const validator of Object.values(validators)) {
    assert.equal(typeof validator, "function");
  }
});

test("institutional service register is strict, complete and fail-disabled", () => {
  const result = validateServiceRegister(register, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.serviceCount, 155);
  assert.equal(register.service_count, 155);
  assert.ok(register.services.every(service => service.activation_state === "disabled"));
  assert.ok(register.services.every(service => service.dossier_state === "not_started"));
  assert.equal(new Set(register.services.map(service => service.service_code)).size, 155);
});

test("synthetic PAT.REG dossier demonstrates the draft package contract without activating a service", () => {
  const result = validateServiceDossier(example, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.counts.decisionTables, 1);
  assert.equal(result.counts.activities, 3);
  assert.equal(result.counts.forms, 2);
  assert.equal(result.counts.rules, 3);
  assert.equal(example.activation.state, "discovery");
  assert.equal(example.service_definition.status, "discovery");
  assert.ok(example.rules.every(rule => rule.lifecycle.status === "draft"));
  assert.ok(example.work_observations.every(observation => observation.evidence_status === "draft"));
});

test("service dossier rejects cross-service activity injection", () => {
  const mutated = structuredClone(example);
  mutated.activity_inventory[0].service_code = "DIAG.LAB";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SERVICE_CODE_MISMATCH"));
});

test("service dossier rejects references to undeclared forms", () => {
  const mutated = structuredClone(example);
  mutated.activity_inventory[0].forms_refs.push("PAT.REG.FORM.UNDECLARED");
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_REFERENCE"));
});

test("rule conditions must use declared, governed data fields", () => {
  const mutated = structuredClone(example);
  mutated.rules[0].when.field_ref = "identity.unapproved_field";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNDECLARED_RULE_FIELD"));
});

test("rule sources must resolve to evidence records in the same dossier", () => {
  const mutated = structuredClone(example);
  mutated.evidence_register = mutated.evidence_register.filter(item => item.evidence_id !== "EVIDENCE.IDENTITY.POLICY_TEMPLATE");
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_RULE_SOURCE"));
});

test("workflow transition endpoints and actors must exist in the process model and role matrix", () => {
  const mutated = structuredClone(example);
  mutated.process_models[0].transitions[0].to_state = "undefined_state";
  mutated.process_models[0].transitions[1].actor_role_ref = "unapproved_role";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_PROCESS_STATE"));
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_PROCESS_ROLE"));
});

test("form field identifiers are unique inside each versioned template", () => {
  const mutated = structuredClone(example);
  mutated.form_templates[0].fields.push(structuredClone(mutated.form_templates[0].fields[0]));
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "DUPLICATE_FORM_FIELD"));
});

test("unknown contract properties fail closed", () => {
  const mutated = structuredClone(example);
  mutated.rules[0].arbitrary_javascript = "return true";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
});

test("a service cannot be activated while discovery coverage is incomplete", () => {
  const mutated = structuredClone(example);
  mutated.activation.state = "active";
  mutated.service_definition.status = "active";
  mutated.service_definition.governance.approval_status = "approved";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "ACTIVATION_COVERAGE_GAP"));
  assert.ok(result.errors.some(error => error.code === "ACTIVITY_DISCOVERY_INCOMPLETE"));
  assert.ok(result.errors.some(error => error.code === "RULE_GOVERNANCE_INCOMPLETE"));
  assert.ok(result.errors.some(error => error.code === "MISSING_ACTIVATION_SIGNOFF"));
});

test("service register rejects duplicate service codes and unsafe activation", () => {
  const mutated = structuredClone(register);
  mutated.services[1].service_code = mutated.services[0].service_code;
  mutated.service_count = mutated.services.length;
  mutated.services[1].activation_state = "active";
  mutated.services[1].dossier_state = "not_started";
  const result = validateServiceRegister(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "DUPLICATE_ID"));
  assert.ok(result.errors.some(error => error.code === "ACTIVATION_WITHOUT_DOSSIER"));
});

test("all 155 services have a strictly typed discovery work package", () => {
  const result = validateServiceDiscoveryWorkPackages(discoveryPackages, register, validators, promptLibrary, serviceSpecificProfiles);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.serviceCount, 155);
  assert.equal(result.workPackagesNotStarted, 155);
  assert.equal(result.activePackages, 0);
  assert.equal(result.promptProfiles, 17);
  assert.equal(result.taskHypothesisReviews, 930);
  assert.equal(result.candidateFormatReviews, 1428);
  assert.equal(result.serviceSpecificProfiles, 155);
  assert.equal(result.serviceCapabilityHypotheses, 542);
  assert.equal(result.serviceSpecificCandidateFormats, 542);
  assert.equal(discoveryPackages.total_services, 155);
  assert.ok(discoveryPackages.services.every(item => item.status === "not_started"));
  assert.ok(discoveryPackages.services.every(item => item.readiness.activation_state === "blocked"));
});

test("discovery work package must inventory all work modes, process domains and artefact formats", () => {
  const mutated = structuredClone(discoveryPackages);
  mutated.services[0].work_mode_inventory.pop();
  const result = validateServiceDiscoveryWorkPackages(mutated, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION" || error.code === "DISCOVERY_COVERAGE_MISSING"));
});

test("discovery work packages cannot drift from canonical service ownership and workflow bindings", () => {
  const mutated = structuredClone(discoveryPackages);
  mutated.services[0].primary_owner_context = "unowned_context";
  const result = validateServiceDiscoveryWorkPackages(mutated, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SERVICE_BINDING_MISMATCH"));
});

test("discovery work package cannot mark an artifact not applicable without evidence", () => {
  const mutated = structuredClone(discoveryPackages);
  mutated.services[0].artifact_inventory[0].status = "not_applicable_with_evidence";
  mutated.services[0].artifact_inventory[0].not_applicable_rationale = "Assumed not used.";
  const result = validateServiceDiscoveryWorkPackages(mutated, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "MISSING_NOT_APPLICABLE_EVIDENCE"));
});

test("service decision table is schema-valid and references declared fields, roles and evidence", () => {
  const result = validateServiceDossier(example, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  const table = example.decision_tables[0];
  assert.equal(table.hit_policy, "UNIQUE");
  assert.ok(table.outputs.some(output => output.action_class === "prohibited_autonomous_action" && output.human_gate_required));
  assert.ok(table.test_cases.some(testCase => testCase.test_type === "unknown_input"));
});

test("decision table rejects undeclared input fields and unknown output references", () => {
  const mutated = structuredClone(example);
  mutated.decision_tables[0].inputs[0].field_ref = "identity.not_declared";
  mutated.decision_tables[0].rules[0].output_ref = "PAT.REG.OUT.UNKNOWN";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNDECLARED_DECISION_INPUT_FIELD"));
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_DECISION_OUTPUT"));
});

test("decision table cannot assign a prohibited autonomous action without a human gate", () => {
  const mutated = structuredClone(example);
  const output = mutated.decision_tables[0].outputs.find(item => item.action_class === "prohibited_autonomous_action");
  output.human_gate_required = false;
  output.human_gate_role_refs = [];
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
  assert.ok(result.errors.some(error => error.code === "PROHIBITED_AUTONOMOUS_DECISION"));
});

test("17 family prompt profiles define unverified task and document-format hypotheses", () => {
  assert.equal(promptLibrary.profiles.length, 17);
  assert.equal(new Set(promptLibrary.profiles.map(profile => profile.family_code)).size, 17);
  assert.ok(promptLibrary.profiles.every(profile => profile.status === "unverified_template"));
  assert.ok(promptLibrary.profiles.every(profile => profile.candidate_task_hypotheses.length >= 6));
  assert.ok(promptLibrary.profiles.every(profile => profile.candidate_document_formats.length >= 6));
  assert.ok(promptLibrary.profiles.every(profile => profile.candidate_task_hypotheses.every(task => task.verification_state === "unverified_candidate")));
});

test("each service-specific discovery package references the correct family profile and includes unresolved task/form reviews", () => {
  const result = validateServiceDiscoveryWorkPackages(discoveryPackages, register, validators, promptLibrary);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.ok(discoveryPackages.services.every(item => item.discovery_prompt_profile_ref === `PROMPT_PROFILE.${item.family_code}`));
  assert.ok(discoveryPackages.services.every(item => item.service_specific_questions.length >= 5));
  assert.ok(discoveryPackages.services.every(item => item.task_hypothesis_review.every(review => review.verification_state === "unverified_candidate")));
  assert.ok(discoveryPackages.services.every(item => item.candidate_format_review.every(review => review.verification_state === "unverified_candidate")));
});

test("service package cannot be activated while even one task or format hypothesis remains unresolved", () => {
  const mutated = structuredClone(discoveryPackages);
  const item = mutated.services[0];
  item.readiness.activation_state = "active";
  item.readiness.blocking_gap_count = 0;
  item.readiness.blocking_gaps = [];
  item.status = "approved";
  item.evidence_review.status = "approved";
  item.baseline_measurement.status = "approved";
  item.approval_state = "approved";
  item.approval_refs = ["TEST.APPROVAL"];
  item.readiness.activation_signoff_refs = ["TEST.SIGNOFF"];
  for (const collection of [item.work_mode_inventory, item.process_domain_inventory, item.artifact_inventory, item.observation_context_inventory, item.discovery_method_plan]) {
    for (const entry of collection) {
      entry.status = "approved";
      entry.evidence_refs ??= ["TEST.EVIDENCE"];
      entry.observation_refs ??= ["TEST.EVIDENCE"];
    }
  }
  item.task_hypothesis_review[0].verification_state = "unverified_candidate";
  const result = validateServiceDiscoveryWorkPackages(mutated, register, validators, promptLibrary);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "ACTIVATION_TASK_HYPOTHESES_UNRESOLVED"));
});

test("every service has one capability-derived discovery profile and a matching source catalogue", () => {
  assert.equal(serviceSpecificProfiles.total_services, 155);
  assert.equal(serviceSpecificProfiles.profiles.length, 155);
  assert.equal(serviceSpecificProfiles.total_capability_hypotheses, 542);
  assert.equal(serviceSpecificProfiles.total_candidate_formats, 542);
  assert.equal(new Set(serviceSpecificProfiles.profiles.map(profile => profile.service_code)).size, 155);
  assert.ok(serviceSpecificProfiles.profiles.every(profile => profile.status === "unverified_service_specific_template"));
  assert.ok(serviceSpecificProfiles.profiles.every(profile => profile.capabilities.length >= 1));
});

test("all service packages contain a separate review record for every capability and candidate artifact", () => {
  const result = validateServiceDiscoveryWorkPackages(discoveryPackages, register, validators, promptLibrary, serviceSpecificProfiles);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.ok(discoveryPackages.services.every(item => item.service_task_profile_ref === `SERVICE_PROFILE.${item.service_code}`));
  assert.equal(discoveryPackages.services.reduce((sum, item) => sum + item.capability_task_review.length, 0), 542);
  assert.equal(discoveryPackages.services.reduce((sum, item) => sum + item.service_specific_format_review.length, 0), 542);
  assert.ok(discoveryPackages.services.every(item => item.capability_task_review.every(review => review.verification_state === "unverified_candidate")));
  assert.ok(discoveryPackages.services.every(item => item.service_specific_format_review.every(review => review.verification_state === "unverified_candidate")));
});

test("service-specific capability profile cannot drift from canonical service capabilities", () => {
  const mutated = structuredClone(serviceSpecificProfiles);
  mutated.profiles[0].capabilities[0].capability_code = "unapproved_capability";
  const result = validateServiceDiscoveryWorkPackages(discoveryPackages, register, validators, promptLibrary, mutated);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SERVICE_CAPABILITY_CATALOGUE_MISMATCH"));
});

test("service package cannot be activated with unresolved service-specific capability tasks or formats", () => {
  const mutated = structuredClone(discoveryPackages);
  const item = mutated.services[0];
  item.readiness.activation_state = "active";
  item.readiness.blocking_gap_count = 0;
  item.readiness.blocking_gaps = [];
  item.status = "approved";
  item.evidence_review.status = "approved";
  item.baseline_measurement.status = "approved";
  item.approval_state = "approved";
  item.approval_refs = ["TEST.APPROVAL"];
  item.readiness.activation_signoff_refs = ["TEST.SIGNOFF"];
  for (const collection of [item.work_mode_inventory, item.process_domain_inventory, item.artifact_inventory, item.observation_context_inventory, item.discovery_method_plan]) {
    for (const entry of collection) {
      entry.status = "approved";
      entry.evidence_refs ??= ["TEST.EVIDENCE"];
      entry.observation_refs ??= ["TEST.EVIDENCE"];
    }
  }
  for (const review of item.task_hypothesis_review) {
    review.verification_state = "observed_confirmed";
    review.activity_refs = ["TEST.ACTIVITY"];
    review.evidence_refs = ["TEST.EVIDENCE"];
  }
  for (const review of item.candidate_format_review) {
    review.verification_state = "found_in_use";
    review.artifact_refs = ["TEST.FORM"];
    review.evidence_refs = ["TEST.EVIDENCE"];
  }
  for (const review of item.capability_task_review) {
    review.verification_state = "observed_confirmed";
    review.activity_refs = ["TEST.ACTIVITY"];
    review.evidence_refs = ["TEST.EVIDENCE"];
  }
  item.capability_task_review[0].verification_state = "unverified_candidate";
  const result = validateServiceDiscoveryWorkPackages(mutated, register, validators, promptLibrary, serviceSpecificProfiles);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "ACTIVATION_CAPABILITY_TASKS_UNRESOLVED"));
});

test("Querétaro reference register keeps SESA, IMSS and ISSSTE as distinct authorities", () => {
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.organizationCount, 3);
  assert.equal(result.hospitalCount, 5);
  assert.equal(result.serviceCount, 155);
  assert.equal(result.assignmentCount, 775);
  assert.equal(result.unknownPresenceCount, 710);
  assert.equal(result.publishedAsOfferedCount, 62);
  assert.equal(result.historicalProcedureDocumentedCount, 3);
  assert.equal(result.activeAssignmentCount, 0);
  assert.equal(result.relatedNonHospitalSiteCount, 4);
  assert.equal(result.inactiveHistoricalSiteCount, 1);
  assert.equal(queretaroInstitutions.organizations.length, 3);
  assert.deepEqual(
    queretaroInstitutions.organizations.map(item => item.organization_code).sort(),
    ["QRO.IMSS", "QRO.ISSSTE", "QRO.SESA"]
  );
});

test("Querétaro state health network is not silently reassigned to IMSS-Bienestar by a funding agreement", () => {
  const mutated = structuredClone(queretaroInstitutions);
  mutated.organizations.find(item => item.organization_code === "QRO.SESA").funding_relationships[0].does_not_imply_operational_control = false;
  const result = validateQueretaroReferenceScope(mutated, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "FUNDING_CONTROL_CONFLATION"));
});

test("a hospital site cannot add a service not present in the canonical MEDFLOW service catalogue", () => {
  const mutated = structuredClone(queretaroFacilityScope);
  mutated.facility_assignments[0].service_assignments[0].service_code = "UNREGISTERED.SERVICE";
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_FACILITY_SERVICE"));
  assert.ok(result.errors.some(error => error.code === "MISSING_FACILITY_SERVICE"));
});

test("a service of unknown presence cannot be activated at a Querétaro hospital", () => {
  const mutated = structuredClone(queretaroFacilityScope);
  mutated.facility_assignments[0].service_assignments[0].activation_state = "active";
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_SERVICE_MUST_REMAIN_BLOCKED"));
});

test("the ISSSTE San Juan del Río CMFEQ remains a non-hospital watchlist item with unknown current status", () => {
  const site = queretaroInstitutions.related_non_hospital_sites.find(item => item.site_code === "QRO.ISSSTE.CMFEQ.SJR");
  assert.ok(site);
  assert.equal(site.site_type, "clinic_with_specialties_and_or");
  assert.equal(site.operational_readiness, "unknown");
  assert.ok(site.notes.includes("2026-10-18"));
  assert.equal(site.baseline_inclusion, "readiness_watchlist");
  assert.equal(queretaroInstitutions.facilities.some(item => item.facility_code === site.site_code), false);
});

test("the former SESEQ Hospital General building is excluded from the operational hospital baseline", () => {
  const oldSite = queretaroInstitutions.inactive_or_historical_sites.find(item => item.site_code === "QRO.SESA.HGQ.OLD");
  assert.ok(oldSite);
  assert.equal(oldSite.operational_status, "closed_since_2021");
  assert.equal(oldSite.baseline_inclusion, "excluded_non_operational");
  assert.equal(oldSite.organization_code, "QRO.SESA");
  assert.equal(queretaroInstitutions.facilities.some(item => item.facility_code === oldSite.site_code), false);
});

test("historical hospital records must reference evidence and cannot become operational facilities", () => {
  const mutated = structuredClone(queretaroInstitutions);
  mutated.inactive_or_historical_sites[0].evidence_refs = ["QRO.EV.UNKNOWN"];
  const result = validateQueretaroReferenceScope(mutated, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_INACTIVE_SITE_EVIDENCE"));
});

test("published facility service assignments must cite public portfolio claims from that same hospital", () => {
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.publishedAsOfferedCount, 62);
  for (const facilityScope of queretaroFacilityScope.facility_assignments) {
    const facility = queretaroInstitutions.facilities.find(item => item.facility_code === facilityScope.facility_code);
    const claimIds = new Set(facility.public_service_claims.map(claim => claim.claim_id));
    for (const assignment of facilityScope.service_assignments.filter(item => item.presence_state === "published_as_offered")) {
      assert.ok(assignment.public_portfolio_claim_refs?.length);
      assert.ok(assignment.public_portfolio_claim_refs.every(ref => claimIds.has(ref)));
      assert.ok(assignment.evidence_refs.length);
      assert.equal(assignment.activation_state, "blocked");
      assert.equal(assignment.discovery_state, "not_started");
    }
  }
});

test("a site service cannot cite a public portfolio claim belonging to a different hospital or an unknown claim", () => {
  const mutated = structuredClone(queretaroFacilityScope);
  const assignment = mutated.facility_assignments.find(item => item.facility_code === "QRO.SESA.HGQ").service_assignments.find(item => item.presence_state === "published_as_offered");
  assignment.public_portfolio_claim_refs = ["QRO.CLAIM.ISSSTE.01"];
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_FACILITY_PORTFOLIO_CLAIM"));
});

test("Querétaro institutional public evidence distinguishes SESEQ roles, IMSS historical leads and ISSSTE dated activity", () => {
  const seSeq = queretaroInstitutions.facilities.find(item => item.facility_code === "QRO.SESA.HGQ");
  const imssHgr1 = queretaroInstitutions.facilities.find(item => item.facility_code === "QRO.IMSS.HGR1");
  const issste = queretaroInstitutions.facilities.find(item => item.facility_code === "QRO.ISSSTE.HGQ");
  assert.ok(seSeq.public_service_claims.some(claim => claim.claim_type === "published_organizational_roles" && claim.role_titles.includes("Jefatura de Estadística")));
  assert.ok(imssHgr1.public_service_claims.some(claim => claim.claim_type === "historical_contract_or_externalization" && claim.evidence_refs.includes("QRO.EV.IMSS.HGR1.STERILIZATION.2024")));
  assert.ok(issste.public_service_claims.some(claim => claim.claim_id === "QRO.CLAIM.ISSSTE.BEDS.2026"));
  assert.ok(issste.public_service_claims.some(claim => claim.claim_id === "QRO.CLAIM.ISSSTE.CATARACT.2026"));
  assert.ok(issste.public_service_claims.some(claim => claim.claim_id === "QRO.CLAIM.ISSSTE.DONATION.2026"));
});

test("published service assignments do not activate site services or convert dated public evidence into observed work", () => {
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  for (const facility of queretaroFacilityScope.facility_assignments) {
    for (const assignment of facility.service_assignments) {
      if (assignment.presence_state === "published_as_offered") {
        assert.equal(assignment.discovery_state, "not_started");
        assert.equal(assignment.activation_state, "blocked");
      }
    }
  }
  assert.equal(result.activeAssignmentCount, 0);
});

test("SESEQ Hospital General document lead register has exact portal metadata and unresolved full-text state", () => {
  const result = validateQueretaroDocumentLeadRegister(queretaroSeseqDocumentLeads, queretaroInstitutions, register, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.documentCount, 21);
  assert.equal(result.fullTextReviewedCount, 0);
  assert.equal(result.metadataOnlyCount, 21);
  assert.equal(result.institutionalDocuments, 2);
  assert.equal(result.networkDocuments, 3);
  assert.equal(result.serviceProcedureLeads, 16);
  assert.equal(result.candidateServiceMappings, 19);
  assert.ok(queretaroSeseqDocumentLeads.documents.every(item => item.full_text_review_status === "download_link_not_accessible_to_research_client"));
  assert.ok(queretaroSeseqDocumentLeads.documents.every(item => item.supersession_status === "unknown_pending_current_version_check"));
});

test("SESEQ document lead register rejects unknown service mappings and mismatched portal evidence", () => {
  const mutated = structuredClone(queretaroSeseqDocumentLeads);
  mutated.documents[0].candidate_service_codes = ["UNKNOWN.SERVICE"];
  mutated.documents[1].portal_uri = "https://invalid.example/portal";
  const result = validateQueretaroDocumentLeadRegister(mutated, queretaroInstitutions, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_DOCUMENT_SERVICE_REFERENCE"));
  assert.ok(result.errors.some(error => error.code === "DOCUMENT_PORTAL_SOURCE_URI_MISMATCH"));
});

test("a SESEQ document cannot be marked current or full-text reviewed without content hash, reviewer and matching source evidence", () => {
  const mutated = structuredClone(queretaroSeseqDocumentLeads);
  mutated.documents[0].full_text_review_status = "reviewed";
  mutated.documents[0].supersession_status = "confirmed_current";
  const result = validateQueretaroDocumentLeadRegister(mutated, queretaroInstitutions, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
  assert.ok(result.errors.some(error => error.code === "DOCUMENT_REVIEW_SOURCE_STATE_MISMATCH"));
  assert.ok(result.errors.some(error => error.code === "DOCUMENT_REVIEW_EVIDENCE_INCOMPLETE"));
});

test("SESEQ organization manual and organigram are not falsely assigned to a clinical service", () => {
  const institutionDocs = queretaroSeseqDocumentLeads.documents.filter(item => item.service_scope_level === "institution");
  assert.equal(institutionDocs.length, 2);
  assert.ok(institutionDocs.every(item => item.service_mapping_state === "no_canonical_service_mapping"));
  assert.ok(institutionDocs.every(item => item.candidate_service_codes.length === 0));
  assert.ok(institutionDocs.some(item => item.document_id === "QRO.DOC.SESEQ.MANUAL.ORGANIZATION.2026"));
  assert.ok(institutionDocs.some(item => item.document_id === "QRO.DOC.SESEQ.ORGANIGRAM.2026"));
});

test("institution-level SESEQ governance document cannot be assigned to a clinical service without explicit scope reclassification", () => {
  const mutated = structuredClone(queretaroSeseqDocumentLeads);
  const organizationManual = mutated.documents.find(item => item.document_id === "QRO.DOC.SESEQ.MANUAL.ORGANIZATION.2026");
  organizationManual.candidate_service_codes = ["GOV.DIR"];
  organizationManual.service_mapping_state = "candidate_mapping";
  const result = validateQueretaroDocumentLeadRegister(mutated, queretaroInstitutions, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
});

test("SESEQ historical procedure metadata remains distinct from current public service listings", () => {
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.publishedAsOfferedCount, 62);
  assert.equal(result.historicalProcedureDocumentedCount, 3);
  assert.equal(result.unknownPresenceCount, 710);
  const seSeq = queretaroFacilityScope.facility_assignments.find(item => item.facility_code === "QRO.SESA.HGQ");
  const expected = [
    ["ACUTE.ICU", "QRO.DOC.SESEQ.HGQ.ICU_ADULTS.2023"],
    ["NA.NURSING", "QRO.DOC.SESEQ.HGQ.OR_NURSING_HANDOFF.2023"],
    ["LOG.HVAC", "QRO.DOC.SESEQ.HGQ.WATER_QUALITY.2024"]
  ];
  for (const [serviceCode, evidenceRef] of expected) {
    const assignment = seSeq.service_assignments.find(item => item.service_code === serviceCode);
    assert.equal(assignment.presence_state, "historical_procedure_documented");
    assert.ok(assignment.evidence_refs.includes(evidenceRef));
    assert.equal(assignment.discovery_state, "not_started");
    assert.equal(assignment.activation_state, "blocked");
  }
});

test("historical procedure metadata cannot activate a service or masquerade as current confirmation", () => {
  const mutated = structuredClone(queretaroFacilityScope);
  const assignment = mutated.facility_assignments.find(item => item.facility_code === "QRO.SESA.HGQ").service_assignments.find(item => item.presence_state === "historical_procedure_documented");
  assignment.activation_state = "active";
  assignment.discovery_state = "approved";
  const result = validateQueretaroReferenceScope(queretaroInstitutions, register, mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "HISTORICAL_PROCEDURE_IS_NOT_CURRENT_CONFIRMATION"));
});

test("Querétaro fieldwork plan validates the three primary institutions without conflating their authority", () => {
  const result = validateQueretaroFieldworkPlan(queretaroFieldworkPlan, queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.primarySiteCount, 3);
  assert.equal(result.comparatorSiteCount, 1);
  assert.equal(result.phase1bSiteCount, 1);
  assert.equal(result.relatedWatchlistCount, 4);
  assert.equal(result.facilityCount, 5);
  assert.equal(result.canonicalServiceCount, 155);
  assert.equal(result.assignmentCount, 775);
  assert.equal(result.workstreamCount, 11);
  assert.equal(result.phaseCount, 9);
  assert.equal(result.interviewRoleCount, 33);
  assert.equal(result.artifactRequestCount, 22);
  assert.equal(result.assignmentStateCounts.unknown, 710);
  assert.equal(result.assignmentStateCounts.published_as_offered, 62);
  assert.equal(result.assignmentStateCounts.historical_procedure_documented, 3);
  assert.equal(result.assignmentStateCounts.active, 0);
});

test("Querétaro fieldwork primary sites must remain SESEQ HGQ, IMSS HGR1 and ISSSTE HGQ", () => {
  const mutated = structuredClone(queretaroFieldworkPlan);
  mutated.site_selection.primary_sites[1].facility_code = "QRO.IMSS.HGR2";
  const result = validateQueretaroFieldworkPlan(mutated, queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNEXPECTED_FIELDWORK_SITE"));
  assert.ok(result.errors.some(error => error.code === "MISSING_FIELDWORK_SITE"));
});

test("Querétaro work plan baseline must reconcile all 775 site-service assignments against the live scope matrix", () => {
  const mutated = structuredClone(queretaroFieldworkPlan);
  mutated.baseline_snapshot.assignment_state_counts.unknown -= 1;
  const result = validateQueretaroFieldworkPlan(mutated, queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "FIELDWORK_BASELINE_STATE_COUNT_MISMATCH"));
});

test("Querétaro plan must keep CETS distinct from Hospital General and from hospital blood-bank presence", () => {
  const cets = queretaroInstitutions.related_non_hospital_sites.find(site => site.site_code === "QRO.SESA.CETS");
  const hospital = queretaroInstitutions.facilities.find(site => site.facility_code === "QRO.SESA.HGQ");
  const cetsClaim = queretaroInstitutions.evidence_sources.find(source => source.evidence_id === "QRO.EV.SESEQ.HOSPITAL.DIRECTORY.2026");
  const seSeqScope = queretaroFacilityScope.facility_assignments.find(site => site.facility_code === "QRO.SESA.HGQ");
  const bloodBank = seSeqScope.service_assignments.find(assignment => assignment.service_code === "BLOOD.BANK");
  assert.ok(cets);
  assert.equal(cets.site_type, "diagnostic_center");
  assert.equal(cets.baseline_inclusion, "readiness_watchlist");
  assert.equal(cetsClaim.claims_supported.some(claim => claim.includes("QTSSA012125")), true);
  assert.equal(hospital.address, cets.address);
  assert.equal(bloodBank.presence_state, "unknown");
  assert.equal(bloodBank.activation_state, "blocked");
});

test("fieldwork plan cannot treat CETS as a primary hospital or activate a non-hospital watchlist site", () => {
  const mutated = structuredClone(queretaroFieldworkPlan);
  mutated.site_selection.primary_sites[0].facility_code = "QRO.SESA.CETS";
  const result = validateQueretaroFieldworkPlan(mutated, queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNEXPECTED_FIELDWORK_SITE"));
});

test("fieldwork plan requires all nine phases in the approved sequence", () => {
  const mutated = structuredClone(queretaroFieldworkPlan);
  mutated.phases[0].phase_id = "QRO-PHASE-09";
  const result = validateQueretaroFieldworkPlan(mutated, queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "FIELDWORK_PHASE_ORDER_INVALID"));
});

test("SESEQ CETS and the State Hemodialysis Unit remain separate from Hospital General service ownership", () => {
  const cets = queretaroInstitutions.related_non_hospital_sites.find(site => site.site_code === "QRO.SESA.CETS");
  const hemodialysis = queretaroInstitutions.related_non_hospital_sites.find(site => site.site_code === "QRO.SESA.HEMODIALYSIS");
  const hospital = queretaroInstitutions.facilities.find(site => site.facility_code === "QRO.SESA.HGQ");
  const scope = queretaroFacilityScope.facility_assignments.find(site => site.facility_code === "QRO.SESA.HGQ");
  assert.ok(cets);
  assert.ok(hemodialysis);
  assert.notEqual(cets.site_code, hospital.facility_code);
  assert.notEqual(hemodialysis.site_code, hospital.facility_code);
  assert.ok(cets.notes.includes("QTSSA012125"));
  assert.ok(hemodialysis.notes.includes("QTSSA012590"));
  assert.equal(scope.service_assignments.find(item => item.service_code === "BLOOD.BANK").presence_state, "unknown");
  assert.equal(scope.service_assignments.find(item => item.service_code === "BLOOD.BANK").activation_state, "blocked");
});

test("CRUM remains an external prehospital coordination interface, not an internal Hospital General department", () => {
  const crum = queretaroInstitutions.related_non_hospital_sites.find(site => site.site_code === "QRO.SESA.CRUM");
  assert.ok(crum);
  assert.equal(crum.operational_readiness, "operational");
  assert.equal(crum.baseline_inclusion, "readiness_watchlist");
  assert.ok(crum.notes.includes("prehospital/urgency regulation"));
  assert.equal(queretaroInstitutions.facilities.some(site => site.facility_code === "QRO.SESA.CRUM"), false);
});

test("institutional work observations must belong to the same organization and facility as the service dossier", () => {
  const mutated = structuredClone(example);
  mutated.work_observations[0].organization_code = "another-institution";
  mutated.work_observations[0].facility_code = "another-facility";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "OBSERVATION_ORGANIZATION_MISMATCH"));
  assert.ok(result.errors.some(error => error.code === "OBSERVATION_FACILITY_MISMATCH"));
});

test("an institution-specific service dossier cannot claim a facility outside its declared scope", () => {
  const mutated = structuredClone(example);
  mutated.facility_code = "another-facility";
  const result = validateServiceDossier(mutated, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "DOSSIER_FACILITY_NOT_IN_SERVICE_SCOPE"));
});

test("IMSS HGR1 institutional document leads validate with separate manual, SOP, procurement and dated activity classes", () => {
  const result = validateInstitutionalDocumentLeadRegister(queretaroImssDocumentLeads, queretaroInstitutions, register, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.institutionCode, "QRO.IMSS");
  assert.equal(result.documentCount, 23);
  assert.equal(result.partialContentReviewedCount, 10);
  assert.equal(result.fullTextReviewedCount, 0);
  assert.equal(result.metadataOnlyCount, 13);
  assert.ok(queretaroImssDocumentLeads.documents.some(item => item.document_code === "2660-003-052" && item.candidate_service_codes.includes("PAT.APPT")));
  assert.ok(queretaroImssDocumentLeads.documents.some(item => item.document_code === "2660-003-057" && item.candidate_service_codes.includes("MED.NEPH")));
  assert.ok(queretaroImssDocumentLeads.documents.some(item => item.document_code === "2660-003-066" && item.candidate_service_codes.includes("SURG.GEN")));
  assert.ok(queretaroImssDocumentLeads.documents.every(item => item.applicability_state !== "confirmed_applicable"));
  const hospitalization = queretaroImssDocumentLeads.documents.find(item => item.document_code === "2660-003-056");
  assert.equal(hospitalization.content_review_state, "partial_content_reviewed");
  assert.ok(hospitalization.reviewed_sections.some(section => section.includes("2660-009-131")));
  assert.ok(hospitalization.reviewed_sections.some(section => section.includes("4-30-51/72")));
  assert.ok(hospitalization.reviewed_sections.some(section => section.includes("Página 39")));
  const dialysis = queretaroImssDocumentLeads.documents.find(item => item.document_code === "2660-003-057");
  assert.ok(dialysis.reviewed_sections.some(section => section.includes("2660-009-169")));
  assert.ok(dialysis.reviewed_sections.some(section => section.includes("CIRC")));
  assert.ok(dialysis.reviewed_sections.some(section => section.includes("Página 93")));
  assert.equal(dialysis.applicability_state, "candidate_pending_local_confirmation");
});

test("ISSSTE regionalization and dated hospital activity leads validate without becoming operating procedures", () => {
  const result = validateInstitutionalDocumentLeadRegister(queretaroIsssteDocumentLeads, queretaroInstitutions, register, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.institutionCode, "QRO.ISSSTE");
  assert.equal(result.documentCount, 12);
  assert.equal(result.partialContentReviewedCount, 12);
  assert.equal(result.fullTextReviewedCount, 0);
  const dated = queretaroIsssteDocumentLeads.documents.filter(item => item.document_class === "dated_institutional_communication");
  assert.equal(dated.length, 7);
  const datedFacilityActivities = dated.filter(item => item.document_id.startsWith("QRO.DOC.ISSSTE.HGQ."));
  const institutionalCommunications = dated.filter(item => item.document_id.startsWith("QRO.DOC.ISSSTE.HAND.") || item.document_id.startsWith("QRO.DOC.ISSSTE.TRIAGE."));
  assert.equal(datedFacilityActivities.length, 5);
  assert.ok(datedFacilityActivities.every(item => item.supersession_status === "historical"));
  assert.equal(institutionalCommunications.length, 2);
  assert.ok(institutionalCommunications.every(item => item.supersession_status === "unknown_pending_check"));
  assert.ok(dated.every(item => item.content_review_state !== "full_content_reviewed"));
  const regional = queretaroIsssteDocumentLeads.documents.find(item => item.document_class === "regional_operating_rule");
  assert.ok(regional.supporting_evidence_refs.includes("QRO.EV.ISSSTE.REGIONALIZATION.DOF.2025"));
  assert.equal(regional.candidate_service_codes.includes("PAT.REF"), true);
  const manual = queretaroIsssteDocumentLeads.documents.find(item => item.document_code === "MOG-ISSSTE-2010");
  assert.equal(manual.document_class, "organization_manual");
  assert.equal(manual.applicability_state, "not_applicable");
  assert.ok(manual.reviewed_sections.some(section => section.toLowerCase().includes("artículo segundo")));
  assert.ok(manual.authority_limit.includes("Reglamento Orgánico"));
  const programme = queretaroIsssteDocumentLeads.documents.find(item => item.document_code === "PI-ISSSTE-2025-2030");
  assert.equal(programme.document_class, "institutional_programme");
  assert.equal(programme.applicability_state, "applicable_by_institutional_scope_pending_local_confirmation");
  assert.ok(programme.discovery_use.includes("tablero"));

});

test("institutional document lead cannot cite a facility from another organization", () => {
  const mutated = structuredClone(queretaroImssDocumentLeads);
  mutated.documents[0].candidate_facility_codes = ["QRO.ISSSTE.HGQ"];
  const result = validateInstitutionalDocumentLeadRegister(mutated, queretaroInstitutions, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "DOCUMENT_CANDIDATE_FACILITY_INSTITUTION_MISMATCH"));
});

test("institutional document lead cannot cite an unregistered service or wrong source URI", () => {
  const mutated = structuredClone(queretaroImssDocumentLeads);
  mutated.documents[1].candidate_service_codes = ["UNREGISTERED.SERVICE"];
  mutated.documents[2].document_uri = "https://invalid.example/document.pdf";
  const result = validateInstitutionalDocumentLeadRegister(mutated, queretaroInstitutions, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_DOCUMENT_CANDIDATE_SERVICE"));
  assert.ok(result.errors.some(error => error.code === "DOCUMENT_EVIDENCE_URI_MISMATCH"));
});

test("institutional documents cannot become confirmed applicable without institution-specific evidence", () => {
  const mutated = structuredClone(queretaroImssDocumentLeads);
  mutated.documents[0].applicability_state = "confirmed_applicable";
  const result = validateInstitutionalDocumentLeadRegister(mutated, queretaroInstitutions, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
  assert.ok(result.errors.some(error => error.code === "DOCUMENT_APPLICABILITY_WITHOUT_EVIDENCE"));
});

test("IMSS page-level procedure extracts validate source, facility, task and form provenance", () => {
  const result = validateInstitutionalProcedureExtractRegister(queretaroImssProcedureExtracts, queretaroInstitutions, register, queretaroFacilityScope, queretaroImssDocumentLeads, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.institutionCode, "QRO.IMSS");
  assert.equal(result.facilityCode, "QRO.IMSS.HGR1");
  assert.equal(result.extractCount, 5);
  assert.equal(result.stepCount, 101);
  assert.equal(result.formReferenceCount, 59);
  assert.equal(result.systemReferenceCount, 5);
  assert.ok(queretaroImssProcedureExtracts.extracts[0].form_references.some(form => form.form_code === "LIBRETA.CONTROL.INTERNO"));
  const outpatient = queretaroImssProcedureExtracts.extracts.find(item => item.extract_id.includes("OUTPATIENT"));
  const surgical = queretaroImssProcedureExtracts.extracts.find(item => item.extract_id.includes("SURGICAL"));
  assert.equal(outpatient.process_steps.length, 18);
  assert.equal(outpatient.review_scope.length, 8);
  assert.ok(outpatient.process_steps.some(step => step.step_code === "CEE.ED.090"));
  assert.ok(outpatient.form_references.some(form => form.form_code === "4-30-8/98"));
  assert.ok(outpatient.system_references.some(system => system.system_code === "IMSS.MOCE"));
  assert.equal(surgical.process_steps.length, 21);
  assert.ok(surgical.process_steps.some(step => step.step_code === "SURG.ANEST.113"));
  assert.ok(surgical.form_references.some(form => form.form_code === "2430-021-160"));
  assert.ok(surgical.system_references.some(system => system.system_code === "IMSS.INDOQ.CENTRAL"));
  assert.ok(surgical.service_codes.includes("SURG.ANESTH"));
  const pharmacy = queretaroImssProcedureExtracts.extracts.find(item => item.extract_id.includes("PHARMACY"));
  assert.ok(pharmacy);
  assert.equal(pharmacy.process_steps.length, 28);
  assert.equal(pharmacy.form_references.length, 15);
  assert.ok(pharmacy.process_steps.some(step => step.step_code === "PHARM.FIXED.015"));
  assert.ok(pharmacy.process_steps.some(step => step.step_code === "PHARM.CUSTODY.062"));
  assert.ok(pharmacy.process_steps.some(step => step.step_code === "PHARM.RETURN.074"));
  assert.ok(pharmacy.form_references.some(form => form.form_code === "2660-009-003(a)"));
  assert.ok(pharmacy.form_references.some(form => form.form_code === "1082-014-003"));
  assert.ok(pharmacy.system_references.some(system => system.system_code === "IMSS.SAIF"));
  assert.equal(pharmacy.applicability_state, "candidate_pending_hospital_confirmation");
  assert.equal(result.allStepsNotObserved, true);
  assert.equal(result.allExtractsBlocked, true);
  const scope = queretaroFacilityScope.facility_assignments.find(item => item.facility_code === "QRO.IMSS.HGR1");
  assert.equal(scope.service_assignments.find(item => item.service_code === "PAT.BED").presence_state, "unknown");
  assert.equal(scope.service_assignments.find(item => item.service_code === "MED.NEPH").presence_state, "unknown");
});

test("procedure extract cannot cite a source document from another institution or an unregistered PDF", () => {
  const mutated = structuredClone(queretaroImssProcedureExtracts);
  mutated.extracts[0].source_document_id = "QRO.DOC.ISSSTE.UNKNOWN";
  mutated.extracts[1].source_uri = "https://invalid.example/procedure.pdf";
  const result = validateInstitutionalProcedureExtractRegister(mutated, queretaroInstitutions, register, queretaroFacilityScope, queretaroImssDocumentLeads, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "UNKNOWN_PROCEDURE_EXTRACT_DOCUMENT"));
  assert.ok(result.errors.some(error => error.code === "PROCEDURE_EXTRACT_EVIDENCE_URI_MISMATCH"));
});

test("procedure evidence steps cannot be marked as observed or activated from a partially reviewed national SOP", () => {
  const mutated = structuredClone(queretaroImssProcedureExtracts);
  mutated.extracts[0].process_steps[0].local_observation_state = "observed";
  mutated.extracts[0].process_steps[0].activation_state = "active";
  const result = validateInstitutionalProcedureExtractRegister(mutated, queretaroInstitutions, register, queretaroFacilityScope, queretaroImssDocumentLeads, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
  assert.ok(result.errors.some(error => error.code === "PROCEDURE_STEP_PREMATURE_LOCAL_CONFIRMATION"));
});

test("procedure steps cannot cite forms outside the procedure extract catalogue", () => {
  const mutated = structuredClone(queretaroImssProcedureExtracts);
  mutated.extracts[0].process_steps[0].form_codes.push("UNREGISTERED.FORM");
  const result = validateInstitutionalProcedureExtractRegister(mutated, queretaroInstitutions, register, queretaroFacilityScope, queretaroImssDocumentLeads, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "PROCEDURE_STEP_UNKNOWN_FORM"));
});

test("Querétaro SUS framework keeps IMSS/ISSSTE mandatory and SESA/SESEQ voluntary pending formal incorporation", () => {
  const result = validateQueretaroSusFramework(queretaroSusFramework, queretaroInstitutions, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.institutionCount, 3);
  assert.equal(result.mandatoryInstitutions, 2);
  assert.equal(result.stateIncorporationState, "not_verified");
  assert.equal(result.legacyAgreements, 1);
  assert.equal(result.accessRoutes, 4);
  assert.equal(result.technicalComponents, 5);
  assert.equal(result.complementaryInstruments, 8);
  assert.equal(result.activationGates, 8);
  assert.equal(result.productionConnectorAllowed, false);
});

test("SESA/SESEQ cannot be made a mandatory SUS participant by modifying the framework", () => {
  const mutated = structuredClone(queretaroSusFramework);
  const state = mutated.institution_participation.find(item => item.organization_code === "QRO.SESA");
  state.legal_participation_basis = "mandatory_under_general_lineamientos";
  state.participation_state = "in_scope_mandatory";
  const result = validateQueretaroSusFramework(mutated, queretaroInstitutions, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SUS_PARTICIPATION_BASIS_MISMATCH"));
  assert.ok(result.errors.some(error => error.code === "SESA_AUTOMATIC_SUS_INCORPORATION_PROHIBITED"));
});

test("QRO-01-2021-ES cannot be treated as proof of SESA/SESEQ SUS incorporation", () => {
  const mutated = structuredClone(queretaroSusFramework);
  mutated.state_incorporation.current_status = "formal_convenio_verified";
  mutated.state_incorporation.incorporation_convenio_ref = "QRO.EV.SUS.QRO.CONVENIO.REGISTER.2022";
  const result = validateQueretaroSusFramework(mutated, queretaroInstitutions, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SUS_STATE_INCORPORATION_EVIDENCE_INVALID"));
});

test("SUS interoperability cannot use a centralized clinical database or production connector before official specifications", () => {
  const mutated = structuredClone(queretaroSusFramework);
  mutated.interoperability_model.centralized_database_prohibited = false;
  mutated.interoperability_model.production_connector_allowed = true;
  const result = validateQueretaroSusFramework(mutated, queretaroInstitutions, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SUS_INTEROPERABILITY_BOUNDARY_VIOLATION"));
});

test("a SUS tariff or technical specification cannot be marked reviewed without authoritative evidence", () => {
  const mutated = structuredClone(queretaroSusFramework);
  const tariff = mutated.complementary_instruments.find(item => item.instrument_code === "SUS.INST.TARIFF");
  tariff.state_as_of_register = "published_pending_full_review";
  const result = validateQueretaroSusFramework(mutated, queretaroInstitutions, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SUS_COMPLEMENTARY_INSTRUMENT_EVIDENCE_MISSING"));
});

test("Querétaro fieldwork plan requires SUS-specific roles, artifacts, a dedicated workstream and a readiness gate", () => {
  const result = validateQueretaroSusFramework(queretaroSusFramework, queretaroInstitutions, validators);
  const fieldwork = validateQueretaroFieldworkPlan(queretaroFieldworkPlan, queretaroInstitutions, register, queretaroFacilityScope, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(fieldwork.valid, true, JSON.stringify(fieldwork.errors, null, 2));
  assert.ok(queretaroFieldworkPlan.discovery_workstreams.some(item => item.workstream_id === "QRO.WS.11"));
  assert.ok(queretaroFieldworkPlan.acceptance_gates.some(item => item.gate_id === "QRO-GATE-09"));
});

test("clinical documentation evidence register separates Mexican law, judicial precedent, guidance and external research", () => {
  const result = validateClinicalDocumentationEvidenceRegister(clinicalDocumentationEvidence, queretaroInstitutions, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.evidenceCount, 13);
  assert.equal(result.MexicanNormsAndLaws, 4);
  assert.equal(result.judicialSources, 1);
  assert.equal(result.researchSources, 7);
});

test("clinical documentation evidence cannot turn the inconclusive EHR claims study into a guarantee", () => {
  const mutated = structuredClone(clinicalDocumentationEvidence);
  const study = mutated.sources.find(item => item.source_id === "EVID.VIRAPONGSE.EHR.CLAIMS.2008");
  study.evidence_summary[1] = "Electronic health records were proven to prevent paid malpractice claims.";
  study.limitations = "This is a universal causal guarantee.";
  const result = validateClinicalDocumentationEvidenceRegister(mutated, queretaroInstitutions, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "EHR_CLAIMS_EVIDENCE_OVERSTATED"));
});

test("clinical documentation depth standard binds 18 record profiles to exactly four risk-adaptive tiers", () => {
  const result = validateClinicalDocumentationDepthStandard(clinicalDocumentationDepth, clinicalDocumentationEvidence, queretaroInstitutions, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.depthTiers, 4);
  assert.equal(result.recordProfiles, 18);
  assert.equal(result.qualityDimensions, 10);
  assert.equal(result.medicolegalControls, 11);
  assert.equal(result.automationBoundaries, 10);
  assert.equal(result.acceptanceGates, 9);
});

test("clinical documentation depth rejects unsupported source references and missing document tiers", () => {
  const mutated = structuredClone(clinicalDocumentationDepth);
  mutated.record_profiles[0].normative_source_refs.push("UNKNOWN.SOURCE.999");
  mutated.depth_tiers.pop();
  const result = validateClinicalDocumentationDepthStandard(mutated, clinicalDocumentationEvidence, queretaroInstitutions, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "CLINICAL_PROFILE_SOURCE_UNKNOWN"));
  assert.ok(result.errors.some(error => error.code === "CLINICAL_DEPTH_TIERS_INVALID"));
});

test("universal service activity protocol validates separation of operational events, clinical documents and audit layers", () => {
  const result = validateUniversalServiceActivityProtocol(universalActivityProtocol, register, validators);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.recordLayers, 8);
  assert.equal(result.recordClasses, 9);
  assert.equal(result.minimumActivityFields, 23);
  assert.equal(result.automationBoundaries, 10);
  assert.equal(result.acceptanceGates, 10);
  assert.equal(result.canonicalServiceCount, 155);
});

test("universal service activity event envelope cannot carry direct clinical narrative", () => {
  const mutated = structuredClone(universalActivityProtocol);
  mutated.event_model.payload_policy = "Events carry patient clinical narrative directly in broker payloads.";
  const result = validateUniversalServiceActivityProtocol(mutated, register, validators);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
  assert.ok(result.errors.some(error => error.code === "UNIVERSAL_ACTIVITY_PHI_EVENT_POLICY_MISSING"));
});

test("synthetic clinical activity record binds institution, facility, service, subject, evidence and authority", () => {
  const result = validateUniversalServiceActivityRecord(universalActivityRecordExample, queretaroInstitutions, register, validators, queretaroFacilityScope);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.organizationCode, "QRO.SESA");
  assert.equal(result.facilityCode, "QRO.SESA.HGQ");
  assert.equal(result.serviceCode, "ACUTE.ED");
  assert.equal(result.recordClass, "clinical");
  assert.equal(result.handoffCount, 1);
  assert.equal(result.lifecycleState, "draft");
});

test("universal activity record rejects a hospital from another institution and an unknown service", () => {
  const mutated = structuredClone(universalActivityRecordExample);
  mutated.facility_code = "QRO.IMSS.HGR1";
  mutated.service_code = "UNKNOWN.SERVICE";
  const result = validateUniversalServiceActivityRecord(mutated, queretaroInstitutions, register, validators, queretaroFacilityScope);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "ACTIVITY_FACILITY_ORGANIZATION_MISMATCH"));
  assert.ok(result.errors.some(error => error.code === "ACTIVITY_UNKNOWN_SERVICE"));
});

test("universal activity record rejects delayed entry without reason and signed attestation without signer", () => {
  const mutated = structuredClone(universalActivityRecordExample);
  mutated.event.entry_timing = "delayed_entry";
  mutated.attestation.attestation_state = "signed";
  const result = validateUniversalServiceActivityRecord(mutated, queretaroInstitutions, register, validators, queretaroFacilityScope);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SCHEMA_VALIDATION"));
  assert.ok(result.errors.some(error => error.code === "ACTIVITY_DELAYED_ENTRY_REASON_MISSING"));
  assert.ok(result.errors.some(error => error.code === "ACTIVITY_SIGNED_ATTESTATION_INCOMPLETE"));
});

test("universal activity record rejects AI-assisted clinical entries not verified by a human", () => {
  const mutated = structuredClone(universalActivityRecordExample);
  mutated.provenance.ai_assistance_used = true;
  mutated.provenance.human_verification_state = "not_reviewed";
  const result = validateUniversalServiceActivityRecord(mutated, queretaroInstitutions, register, validators, queretaroFacilityScope);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "ACTIVITY_AI_CLINICAL_CANDIDATE_NOT_REVIEWED"));
});

test("all 155 discovery work packages bind the universal activity contract and risk-adaptive clinical depth standard", () => {
  assert.equal(discoveryPackages.services.length, 155);
  assert.ok(discoveryPackages.services.every(item =>
    item.recording_policy_refs?.universal_activity_protocol_ref === "config/service-operations/universal-service-activity-protocol.v1.json" &&
    item.recording_policy_refs?.activity_record_contract_ref === "contracts/service-operations/v1/universal-service-activity-record.schema.json" &&
    item.recording_policy_refs?.clinical_documentation_depth_standard_ref === "config/service-operations/clinical-documentation-depth-standard.v1.json" &&
    item.recording_policy_refs?.clinical_documentation_evidence_register_ref === "config/service-operations/clinical-documentation-evidence-register.v1.json"
  ));
  assert.ok(discoveryPackages.services.every(item => item.recording_policy_refs.clinical_applicability_rule.includes("non-clinical work")));
});

test("service discovery work package cannot substitute a local or unapproved clinical documentation policy", () => {
  const mutated = structuredClone(discoveryPackages);
  mutated.services[0].recording_policy_refs.clinical_documentation_depth_standard_ref = "local/unreviewed/clinical-policy.json";
  const result = validateServiceDiscoveryWorkPackages(mutated, register, validators, promptLibrary, serviceSpecificProfiles);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => error.code === "SERVICE_RECORDING_POLICY_BINDING_MISMATCH"));
});

test("universal activity protocol supports nonclinical technical records without patient context or a clinical note", () => {
  const result = validateUniversalServiceActivityRecord(universalNonclinicalActivityRecordExample, queretaroInstitutions, register, validators, queretaroFacilityScope);
  assert.equal(result.valid, true, JSON.stringify(result.errors, null, 2));
  assert.equal(result.organizationCode, "QRO.SESA");
  assert.equal(result.facilityCode, "QRO.SESA.HGQ");
  assert.equal(result.serviceCode, "LOG.BIOMED");
  assert.equal(result.recordClass, "technical");
  assert.equal(result.lifecycleState, "draft");
  assert.equal(universalNonclinicalActivityRecordExample.subject.subject_type, "asset");
  assert.equal(universalNonclinicalActivityRecordExample.subject.patient_ref, undefined);
});
