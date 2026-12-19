import { readFile } from "node:fs/promises";
import { createServiceOperationsValidators, validateServiceRegister, validateServiceDossier, validateServiceDiscoveryWorkPackages, validateQueretaroReferenceScope, validateQueretaroDocumentLeadRegister, validateQueretaroFieldworkPlan, validateQueretaroSusFramework, validateInstitutionalDocumentLeadRegister, validateInstitutionalProcedureExtractRegister, validateClinicalDocumentationEvidenceRegister, validateClinicalDocumentationDepthStandard, validateUniversalServiceActivityProtocol, validateUniversalServiceActivityRecord } from "../src/service-operations/validator.js";

const readJson = async relativePath =>
  JSON.parse(await readFile(new URL(relativePath, import.meta.url), "utf8"));

const validators = await createServiceOperationsValidators();
const register = await readJson("../config/service-operations/service-register.v1.json");
const example = await readJson("../examples/service-operations/pat-reg-dossier.synthetic.example.json");
const discoveryPackages = await readJson("../config/service-operations/service-discovery-work-packages.v1.json");
const promptLibrary = await readJson("../config/service-operations/service-discovery-prompt-library.v1.json");
const serviceSpecificProfiles = await readJson("../config/service-operations/service-specific-discovery-profiles.v1.json");
const queretaroInstitutions = await readJson("../config/service-operations/queretaro-reference-institutions.v1.json");
const queretaroFacilityScope = await readJson("../config/service-operations/queretaro-facility-service-scope.v1.json");
const queretaroSeseqDocumentLeads = await readJson("../config/service-operations/queretaro-seseq-hgq-document-leads.v1.json");
const queretaroFieldworkPlan = await readJson("../config/service-operations/queretaro-institutional-fieldwork-plan.v1.json");
const queretaroSusFramework = await readJson("../config/service-operations/queretaro-cross-institutional-sus-framework.v1.json");
const queretaroImssDocumentLeads = await readJson("../config/service-operations/queretaro-imss-document-leads.v1.json");
const queretaroImssProcedureExtracts = await readJson("../config/service-operations/queretaro-imss-procedure-evidence-extracts.v1.json");
const queretaroIsssteDocumentLeads = await readJson("../config/service-operations/queretaro-issste-document-leads.v1.json");
const universalActivityProtocol = await readJson("../config/service-operations/universal-service-activity-protocol.v1.json");
const clinicalDocumentationDepth = await readJson("../config/service-operations/clinical-documentation-depth-standard.v1.json");
const clinicalDocumentationEvidence = await readJson("../config/service-operations/clinical-documentation-evidence-register.v1.json");
const universalActivityRecordExample = await readJson("../examples/service-operations/universal-service-activity-record.synthetic.example.json");
const universalNonclinicalActivityRecordExample = await readJson("../examples/service-operations/universal-service-activity-record.nonclinical.synthetic.example.json");

const registerResult = validateServiceRegister(register, validators);
const dossierResult = validateServiceDossier(example, validators);
const discoveryResult = validateServiceDiscoveryWorkPackages(discoveryPackages, register, validators, promptLibrary, serviceSpecificProfiles);
const queretaroResult = validateQueretaroReferenceScope(queretaroInstitutions, register, queretaroFacilityScope, validators);
const documentLeadResult = validateQueretaroDocumentLeadRegister(queretaroSeseqDocumentLeads, queretaroInstitutions, register, validators);
const fieldworkPlanResult = validateQueretaroFieldworkPlan(queretaroFieldworkPlan, queretaroInstitutions, register, queretaroFacilityScope, validators);
const susFrameworkResult = validateQueretaroSusFramework(queretaroSusFramework, queretaroInstitutions, validators);
const imssDocumentResult = validateInstitutionalDocumentLeadRegister(queretaroImssDocumentLeads, queretaroInstitutions, register, validators);
const isssteDocumentResult = validateInstitutionalDocumentLeadRegister(queretaroIsssteDocumentLeads, queretaroInstitutions, register, validators);
const imssProcedureExtractResult = validateInstitutionalProcedureExtractRegister(queretaroImssProcedureExtracts, queretaroInstitutions, register, queretaroFacilityScope, queretaroImssDocumentLeads, validators);
const documentationEvidenceResult = validateClinicalDocumentationEvidenceRegister(clinicalDocumentationEvidence, queretaroInstitutions, validators);
const clinicalDepthResult = validateClinicalDocumentationDepthStandard(clinicalDocumentationDepth, clinicalDocumentationEvidence, queretaroInstitutions, validators);
const universalActivityProtocolResult = validateUniversalServiceActivityProtocol(universalActivityProtocol, register, validators);
const universalActivityRecordResult = validateUniversalServiceActivityRecord(universalActivityRecordExample, queretaroInstitutions, register, validators, queretaroFacilityScope);
const universalNonclinicalActivityRecordResult = validateUniversalServiceActivityRecord(universalNonclinicalActivityRecordExample, queretaroInstitutions, register, validators, queretaroFacilityScope);
const failures = [];

if (!registerResult.valid) failures.push({ artifact: "service-register", errors: registerResult.errors });
if (!dossierResult.valid) failures.push({ artifact: "synthetic-example-dossier", errors: dossierResult.errors });
if (!discoveryResult.valid) failures.push({ artifact: "service-discovery-work-packages", errors: discoveryResult.errors });
if (!queretaroResult.valid) failures.push({ artifact: "queretaro-reference-scope", errors: queretaroResult.errors });
if (!documentLeadResult.valid) failures.push({ artifact: "queretaro-seseq-document-leads", errors: documentLeadResult.errors });
if (!fieldworkPlanResult.valid) failures.push({ artifact: "queretaro-fieldwork-plan", errors: fieldworkPlanResult.errors });
if (!susFrameworkResult.valid) failures.push({ artifact: "queretaro-sus-framework", errors: susFrameworkResult.errors });
if (!imssDocumentResult.valid) failures.push({ artifact: "queretaro-imss-document-leads", errors: imssDocumentResult.errors });
if (!isssteDocumentResult.valid) failures.push({ artifact: "queretaro-issste-document-leads", errors: isssteDocumentResult.errors });
if (!imssProcedureExtractResult.valid) failures.push({ artifact: "queretaro-imss-procedure-evidence-extracts", errors: imssProcedureExtractResult.errors });
if (!documentationEvidenceResult.valid) failures.push({ artifact: "clinical-documentation-evidence-register", errors: documentationEvidenceResult.errors });
if (!clinicalDepthResult.valid) failures.push({ artifact: "clinical-documentation-depth-standard", errors: clinicalDepthResult.errors });
if (!universalActivityProtocolResult.valid) failures.push({ artifact: "universal-service-activity-protocol", errors: universalActivityProtocolResult.errors });
if (!universalActivityRecordResult.valid) failures.push({ artifact: "synthetic-universal-service-activity-record", errors: universalActivityRecordResult.errors });
if (!universalNonclinicalActivityRecordResult.valid) failures.push({ artifact: "synthetic-nonclinical-universal-service-activity-record", errors: universalNonclinicalActivityRecordResult.errors });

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
    queretaroOrganizations: queretaroResult.organizationCount,
    queretaroHospitalSites: queretaroResult.hospitalCount,
    queretaroServiceSiteAssignments: queretaroResult.assignmentCount,
    queretaroUnverifiedPresenceAssignments: queretaroResult.unknownPresenceCount,
    queretaroPublishedAsOfferedAssignments: queretaroResult.publishedAsOfferedCount,
    queretaroHistoricalProcedureDocumentedAssignments: queretaroResult.historicalProcedureDocumentedCount,
    queretaroSeseqDocumentLeads: documentLeadResult.documentCount,
    queretaroSeseqDocumentLeadsFullTextReviewed: documentLeadResult.fullTextReviewedCount,
    queretaroSeseqDocumentLeadsMetadataOnly: documentLeadResult.metadataOnlyCount,
    queretaroActiveAssignments: queretaroResult.activeAssignmentCount,
    queretaroRelatedNonHospitalSites: queretaroResult.relatedNonHospitalSiteCount,
    queretaroPrimaryFieldworkSites: fieldworkPlanResult.primarySiteCount,
    queretaroComparatorSites: fieldworkPlanResult.comparatorSiteCount,
    queretaroPhase1bSites: fieldworkPlanResult.phase1bSiteCount,
    queretaroFieldworkWorkstreams: fieldworkPlanResult.workstreamCount,
    queretaroFieldworkPhases: fieldworkPlanResult.phaseCount,
    queretaroInterviewRoles: fieldworkPlanResult.interviewRoleCount,
    queretaroArtifactRequests: fieldworkPlanResult.artifactRequestCount,
    queretaroSUSMandatoryInstitutions: susFrameworkResult.mandatoryInstitutions,
    queretaroSUSStateIncorporationStatus: susFrameworkResult.stateIncorporationState,
    queretaroSUSAccessRoutes: susFrameworkResult.accessRoutes,
    queretaroSUSTechnicalComponents: susFrameworkResult.technicalComponents,
    queretaroSUSComplementaryInstruments: susFrameworkResult.complementaryInstruments,
    queretaroSUSProductionConnectorAllowed: susFrameworkResult.productionConnectorAllowed,
    queretaroImssDocumentLeads: imssDocumentResult.documentCount,
    queretaroImssDocumentLeadsPartialContentReviewed: imssDocumentResult.partialContentReviewedCount,
    queretaroIsssteDocumentLeads: isssteDocumentResult.documentCount,
    queretaroIsssteDocumentLeadsPartialContentReviewed: isssteDocumentResult.partialContentReviewedCount,
    queretaroImssProcedureEvidenceExtracts: imssProcedureExtractResult.extractCount,
    queretaroImssProcedureEvidenceSteps: imssProcedureExtractResult.stepCount,
    queretaroImssProcedureFormReferences: imssProcedureExtractResult.formReferenceCount,
    queretaroProcedureStepsNotObserved: imssProcedureExtractResult.allStepsNotObserved,
    queretaroProcedureExtractsBlocked: imssProcedureExtractResult.allExtractsBlocked,
    clinicalDocumentationEvidenceSources: documentationEvidenceResult.evidenceCount,
    clinicalDocumentProfiles: clinicalDepthResult.recordProfiles,
    clinicalDocumentationDepthTiers: clinicalDepthResult.depthTiers,
    clinicalMedicolegalControls: clinicalDepthResult.medicolegalControls,
    universalActivityLayers: universalActivityProtocolResult.recordLayers,
    universalActivityRecordClasses: universalActivityProtocolResult.recordClasses,
    universalActivityMinimumFields: universalActivityProtocolResult.minimumActivityFields,
    syntheticActivityRecordValid: universalActivityRecordResult.valid,
    syntheticNonclinicalActivityRecordValid: universalNonclinicalActivityRecordResult.valid,
    syntheticExample: dossierResult.counts,
    note: "Validation proves contract consistency only. It does not prove that current-state work has been observed or that any service is institutionally approved."
  }, null, 2) + "\n");
}
