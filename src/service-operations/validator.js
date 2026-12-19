import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const SCHEMA_FILES = {
  serviceDefinition: "service-definition.schema.json",
  decisionTable: "decision-table.schema.json",
  activity: "activity-inventory.schema.json",
  form: "form-template.schema.json",
  rule: "service-rule.schema.json",
  dossier: "service-dossier.schema.json",
  register: "service-register.schema.json",
  observation: "work-observation.schema.json",
  process: "process-model.schema.json",
  evidence: "evidence-source.schema.json",
  role: "role-authority.schema.json",
  discoveryWorkPackage: "discovery-work-package.schema.json",
  discoveryWorkPackageRegister: "service-discovery-work-package-register.schema.json",
  discoveryPromptLibrary: "service-discovery-prompt-library.schema.json",
  serviceSpecificDiscoveryProfile: "service-specific-discovery-profile.schema.json",
  serviceSpecificDiscoveryProfileRegister: "service-specific-discovery-profile-register.schema.json",
  referenceInstitutionRegister: "reference-institution-register.schema.json",
  facilityServiceScopeRegister: "facility-service-scope-register.schema.json",
  queretaroSeseqDocumentLeadRegister: "queretaro-seseq-document-lead-register.schema.json",
  queretaroFieldworkPlan: "queretaro-fieldwork-plan.schema.json",
  institutionalDocumentLeadRegister: "institutional-document-lead-register.schema.json",
  institutionalProcedureExtractRegister: "institutional-procedure-extract-register.schema.json",
  queretaroCrossInstitutionalSusFramework: "queretaro-cross-institutional-sus-framework.schema.json",
  universalServiceActivityRecord: "universal-service-activity-record.schema.json",
  universalServiceActivityProtocol: "universal-service-activity-protocol.schema.json",
  clinicalDocumentationDepthStandard: "clinical-documentation-depth-standard.schema.json",
  clinicalDocumentationEvidenceRegister: "clinical-documentation-evidence-register.schema.json"
};

const requiredCoverage = [
  "scope_and_mandate",
  "roles_and_credentials",
  "process_inventory",
  "work_as_done_observation",
  "manual_and_digital_artifacts",
  "data_and_source_authority",
  "forms_and_records",
  "rules_and_normative_mapping",
  "exceptions_and_downtime",
  "automation_safety",
  "metrics_and_baseline",
  "security_privacy_retention",
  "integration_inventory",
  "testing_and_acceptance"
];

const completeStates = new Set(["approved", "not_applicable_with_evidence"]);

function pushError(errors, code, path, message) {
  errors.push({ code, path, message });
}

function uniqueMap(items, key, label, errors, path) {
  const map = new Map();
  for (const [index, item] of items.entries()) {
    const value = item?.[key];
    if (!value) {
      pushError(errors, "MISSING_ID", `${path}[${index}].${key}`, `Missing ${key}.`);
      continue;
    }
    if (map.has(value)) {
      pushError(errors, "DUPLICATE_ID", `${path}[${index}].${key}`, `Duplicate ${label}: ${value}.`);
      continue;
    }
    map.set(value, item);
  }
  return map;
}

function checkReferenceList(refs, known, errors, path, label) {
  for (const [index, ref] of (refs ?? []).entries()) {
    if (!known.has(ref)) {
      pushError(errors, "UNKNOWN_REFERENCE", `${path}[${index}]`, `Unknown ${label} reference: ${ref}.`);
    }
  }
}

function collectConditionFields(condition, output = []) {
  if (!condition || typeof condition !== "object") return output;
  if (typeof condition.field_ref === "string") output.push(condition.field_ref);
  for (const key of ["all_of", "any_of"]) {
    if (Array.isArray(condition[key])) {
      for (const child of condition[key]) collectConditionFields(child, output);
    }
  }
  if (condition.not) collectConditionFields(condition.not, output);
  return output;
}

function validateAgainst(validator, value, label, errors, path) {
  if (!validator(value)) {
    for (const issue of validator.errors ?? []) {
      pushError(
        errors,
        "SCHEMA_VALIDATION",
        `${path}${issue.instancePath || ""}`,
        `${label}: ${issue.message ?? "invalid"}`
      );
    }
  }
}

export async function createServiceOperationsValidators() {
  const ajv = new Ajv2020({
    allErrors: true,
    strict: true,
    validateFormats: true
  });
  addFormats(ajv);

  const validators = {};
  for (const [name, filename] of Object.entries(SCHEMA_FILES)) {
    const schemaUrl = new URL(`../../contracts/service-operations/v1/${filename}`, import.meta.url);
    const schema = JSON.parse(await readFile(schemaUrl, "utf8"));
    validators[name] = ajv.compile(schema);
  }
  return validators;
}

export function validateServiceRegister(register, validators) {
  const errors = [];
  validateAgainst(validators.register, register, "Service register", errors, "register");

  if (!register || !Array.isArray(register.services)) {
    return { valid: false, errors };
  }

  if (register.service_count !== register.services.length) {
    pushError(errors, "COUNT_MISMATCH", "register.service_count", "service_count must equal services.length.");
  }

  const serviceMap = uniqueMap(register.services, "service_code", "service_code", errors, "register.services");
  if (register.status === "approved" && register.services.some(service => service.activation_state === "active" && service.dossier_state !== "approved")) {
    pushError(errors, "UNAPPROVED_SERVICE_ACTIVE", "register.services", "An active service must have an approved dossier.");
  }

  for (const [index, service] of register.services.entries()) {
    if (service.activation_state === "active" && service.dossier_state !== "approved") {
      pushError(errors, "ACTIVATION_WITHOUT_DOSSIER", `register.services[${index}]`, "Service activation is prohibited until its dossier is approved.");
    }
  }

  return { valid: errors.length === 0, errors, serviceCount: serviceMap.size };
}


const requiredWorkModes = [
  "manual_paper",
  "manual_digital_entry",
  "telephone_or_radio",
  "email_or_messaging",
  "spreadsheet_or_shared_file",
  "physical_movement_or_check",
  "cognitive_review_or_judgement",
  "device_generated_data",
  "existing_software",
  "system_integration",
  "workaround_or_shadow_system"
];

const requiredProcessDomains = [
  "demand_and_intake",
  "eligibility_and_scope",
  "identity_or_resource_context",
  "capacity_and_scheduling",
  "execution_and_delivery",
  "documentation_and_record_creation",
  "communication_and_coordination",
  "handoff_and_acceptance",
  "quality_and_verification",
  "exceptions_and_recovery",
  "resource_and_inventory",
  "regulatory_and_management_reporting",
  "closure_and_followup",
  "staffing_training_and_governance"
];

const requiredArtifactTypes = [
  "paper_form",
  "digital_form",
  "clinical_note_or_report",
  "spreadsheet",
  "printed_list_or_board",
  "email_template",
  "messaging_pattern",
  "telephone_script",
  "barcode_or_label",
  "log_or_register",
  "checklist",
  "consent_or_authorization",
  "evidence_attachment",
  "inventory_record",
  "work_order",
  "schedule_or_roster",
  "policy_or_sop",
  "training_or_job_aid",
  "external_submission",
  "other"
];

const requiredObservationContexts = [
  "day_shift",
  "evening_shift",
  "night_shift",
  "weekend",
  "holiday",
  "routine",
  "surge",
  "high_acuity",
  "low_volume",
  "downtime",
  "remote_or_external",
  "cross_facility"
];

const requiredDiscoveryMethods = [
  "direct_observation",
  "shadowing",
  "semi_structured_interview",
  "focus_group",
  "document_sampling",
  "system_log_review",
  "time_motion_sampling",
  "process_workshop",
  "incident_review",
  "usability_evaluation"
];

function requireExactCoverage(items, key, expected, errors, path) {
  const actual = new Set((items ?? []).map(item => item?.[key]));
  for (const value of expected) {
    if (!actual.has(value)) {
      pushError(errors, "DISCOVERY_COVERAGE_MISSING", path, `Required discovery dimension is missing: ${value}.`);
    }
  }
  if (actual.size !== (items ?? []).length) {
    pushError(errors, "DISCOVERY_COVERAGE_DUPLICATE", path, "Discovery dimensions must not contain duplicates.");
  }
}

function validateNotApplicableEvidence(items, errors, path) {
  for (const [index, item] of (items ?? []).entries()) {
    if (item?.status === "not_applicable_with_evidence") {
      if (!item.not_applicable_rationale || !(item.evidence_refs ?? item.observation_refs ?? []).length) {
        pushError(errors, "MISSING_NOT_APPLICABLE_EVIDENCE", `${path}[${index}]`, "Not-applicable decisions require rationale and evidence.");
      }
    }
  }
}






export function validateClinicalDocumentationEvidenceRegister(register, institutionRegister, validators) {
  const errors = [];
  validateAgainst(validators.clinicalDocumentationEvidenceRegister, register, "Clinical documentation evidence register", errors, "documentationEvidence");
  if (!register || !Array.isArray(register.sources)) return { valid: false, errors };
  const sourceMap = uniqueMap(register.sources, "source_id", "source_id", errors, "documentationEvidence.sources");
  if (register.evidence_count !== register.sources.length) {
    pushError(errors, "DOCUMENTATION_EVIDENCE_COUNT_MISMATCH", "documentationEvidence.evidence_count", "evidence_count must equal sources.length.");
  }

  const institutionEvidence = new Set((institutionRegister?.evidence_sources ?? []).map(item => item.evidence_id));
  for (const sourceId of [
    "QRO.EV.NOM.004.2012",
    "QRO.EV.NOM.024.2012",
    "QRO.EV.LGPDPPSO.2025",
    "QRO.EV.LFPDPPP.2025",
    "QRO.EV.SCJN.AMPLARO.DIRECTO.7.2021",
    "QRO.EV.CONAMED.MODELO.ARBITRAJE.2023"
  ]) {
    if (!sourceMap.has(sourceId) || !institutionEvidence.has(sourceId)) {
      pushError(errors, "DOCUMENTATION_NORMATIVE_EVIDENCE_MISSING", "documentationEvidence.sources", `Required canonical evidence reference is missing or not reconciled to the institutional evidence register: ${sourceId}.`);
    }
  }

  const mandatoryResearch = [
    "EVID.TSOU.COPYPASTE.2017",
    "EVID.ZEGERS.RECORDQUALITY.2011",
    "EVID.WAHYUNI.NURSING.2024",
    "EVID.PALLACI.EMERGENCY.MEDICOLEGAL.2025",
    "EVID.VUKMIR.EHR.MEDICOLEGAL.2024",
    "EVID.VIRAPONGSE.EHR.CLAIMS.2008"
  ];
  for (const sourceId of mandatoryResearch) {
    if (!sourceMap.has(sourceId)) {
      pushError(errors, "DOCUMENTATION_RESEARCH_EVIDENCE_MISSING", "documentationEvidence.sources", `Required research evidence is missing: ${sourceId}.`);
    }
  }

  const ehrs = sourceMap.get("EVID.VIRAPONGSE.EHR.CLAIMS.2008");
  if (ehrs && (!ehrs.evidence_summary.some(item => item.toLowerCase().includes("not statistically significant") && item.includes("0.69")) ||
      !ehrs.limitations.toLowerCase().includes("not causal evidence"))) {
    pushError(errors, "EHR_CLAIMS_EVIDENCE_OVERSTATED", "documentationEvidence.sources.EVID.VIRAPONGSE.EHR.CLAIMS.2008", "The EHR-malpractice study must preserve its adjusted inconclusive result.");
  }

  for (const source of register.sources) {
    if (["Mexican_NOM", "Mexican_law", "Mexican_judicial_decision"].includes(source.source_type) && source.jurisdiction !== "Mexico") {
      pushError(errors, "MEXICAN_SOURCE_JURISDICTION_MISMATCH", `documentationEvidence.sources.${source.source_id}.jurisdiction`, "Mexican legal sources must retain Mexico jurisdiction.");
    }
    if (source.source_type === "Mexican_professional_guidance" && source.evidence_strength === "binding_normative") {
      pushError(errors, "NONBINDING_GUIDANCE_MISCLASSIFIED", `documentationEvidence.sources.${source.source_id}.evidence_strength`, "Professional guidance must not be classified as binding law.");
    }
    if (source.source_type === "Mexican_judicial_decision" && source.evidence_strength !== "official_legal_case") {
      pushError(errors, "JUDICIAL_EVIDENCE_STRENGTH_INVALID", `documentationEvidence.sources.${source.source_id}.evidence_strength`, "A judicial decision must be labeled as case-specific judicial evidence.");
    }
    if (source.jurisdiction !== "Mexico" && source.applicability_to_medflow.toLowerCase().includes("mandatory mexican")) {
      pushError(errors, "FOREIGN_EVIDENCE_AS_MEXICAN_LAW", `documentationEvidence.sources.${source.source_id}.applicability_to_medflow`, "International research cannot be relabeled as Mexican legal obligation.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    evidenceCount: sourceMap.size,
    MexicanNormsAndLaws: register.sources.filter(item => ["Mexican_NOM", "Mexican_law"].includes(item.source_type)).length,
    judicialSources: register.sources.filter(item => item.source_type === "Mexican_judicial_decision").length,
    researchSources: register.sources.filter(item => !["Mexican_NOM", "Mexican_law", "Mexican_judicial_decision", "Mexican_professional_guidance"].includes(item.source_type)).length
  };
}

export function validateClinicalDocumentationDepthStandard(standard, evidenceRegister, institutionRegister, validators) {
  const errors = [];
  validateAgainst(validators.clinicalDocumentationDepthStandard, standard, "Clinical documentation depth standard", errors, "clinicalDepth");
  if (!standard || !Array.isArray(standard.record_profiles) || !Array.isArray(standard.depth_tiers)) return { valid: false, errors };

  const tiers = standard.depth_tiers.map(item => item.tier_code);
  if (tiers.length !== 4 || ["T0", "T1", "T2", "T3"].some(code => !tiers.includes(code)) || new Set(tiers).size !== 4) {
    pushError(errors, "CLINICAL_DEPTH_TIERS_INVALID", "clinicalDepth.depth_tiers", "Exactly T0, T1, T2 and T3 must be defined once.");
  }
  const profiles = uniqueMap(standard.record_profiles, "profile_code", "profile_code", errors, "clinicalDepth.record_profiles");
  if (profiles.size !== 18) {
    pushError(errors, "CLINICAL_RECORD_PROFILE_COUNT_MISMATCH", "clinicalDepth.record_profiles", "This approved draft baseline expects 18 differentiated document profiles.");
  }

  const evidence = new Set((evidenceRegister?.sources ?? []).map(item => item.source_id));
  for (const [index, sourceRef] of (standard.normative_baseline ?? []).entries()) {
    if (!evidence.has(sourceRef.source_ref)) {
      pushError(errors, "CLINICAL_NORMATIVE_SOURCE_UNKNOWN", `clinicalDepth.normative_baseline[${index}].source_ref`, `Evidence reference is absent from the controlled evidence register: ${sourceRef.source_ref}.`);
    }
  }
  for (const [index, profile] of (standard.record_profiles ?? []).entries()) {
    for (const sourceRef of profile.normative_source_refs ?? []) {
      if (!evidence.has(sourceRef)) {
        pushError(errors, "CLINICAL_PROFILE_SOURCE_UNKNOWN", `clinicalDepth.record_profiles[${index}].normative_source_refs`, `Document profile references unknown evidence: ${sourceRef}.`);
      }
    }
  }

  if (standard.jurisdiction?.institutional_scope?.length !== 3 ||
      !["QRO.SESA", "QRO.IMSS", "QRO.ISSSTE"].every(code => standard.jurisdiction.institutional_scope.includes(code))) {
    pushError(errors, "CLINICAL_DEPTH_INSTITUTION_SCOPE_MISMATCH", "clinicalDepth.jurisdiction.institutional_scope", "The standard must keep all three Querétaro institutions in separate local approval scope.");
  }
  if (standard.privacy_and_retention?.minimum_nmx_retention_years !== 5 ||
      !standard.privacy_and_retention?.deletion_gate?.toLowerCase().includes("no ejecutar borrado automático")) {
    pushError(errors, "CLINICAL_RETENTION_FLOOR_OR_PURGE_POLICY_INVALID", "clinicalDepth.privacy_and_retention", "The five-year NOM minimum must not be treated as an automatic deletion date.");
  }
  if (standard.documentation_principles?.some(item => /word count|longitud|competencia profesional/i.test(item)) === false) {
    pushError(errors, "CLINICAL_NO_LENGTH_SCORING_PRINCIPLE_MISSING", "clinicalDepth.documentation_principles", "The standard must explicitly reject length-only or word-count scoring.");
  }

  const auto = new Map((standard.automation_boundaries ?? []).map(item => [item.boundary_code, item]));
  for (const requiredCode of ["CLIN-AUTO-01", "CLIN-AUTO-02", "CLIN-AUTO-05", "CLIN-AUTO-06", "CLIN-AUTO-07"]) {
    if (!auto.has(requiredCode)) {
      pushError(errors, "CLINICAL_AUTOMATION_BOUNDARY_MISSING", "clinicalDepth.automation_boundaries", `Required clinical automation boundary missing: ${requiredCode}.`);
    }
  }
  const institutionCodes = new Set((institutionRegister?.organizations ?? []).map(item => item.organization_code));
  for (const org of standard.jurisdiction?.institutional_scope ?? []) {
    if (!institutionCodes.has(org)) {
      pushError(errors, "CLINICAL_DEPTH_ORGANIZATION_UNKNOWN", "clinicalDepth.jurisdiction.institutional_scope", `Unknown institution: ${org}.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    depthTiers: tiers.length,
    recordProfiles: profiles.size,
    qualityDimensions: standard.quality_dimensions?.length ?? 0,
    medicolegalControls: standard.medicolegal_controls?.length ?? 0,
    automationBoundaries: auto.size,
    acceptanceGates: standard.acceptance_gates?.length ?? 0
  };
}

export function validateUniversalServiceActivityProtocol(protocol, register, validators) {
  const errors = [];
  validateAgainst(validators.universalServiceActivityProtocol, protocol, "Universal service activity protocol", errors, "activityProtocol");
  if (!protocol || !Array.isArray(protocol.record_layers) || !Array.isArray(protocol.record_taxonomy)) return { valid: false, errors };

  const layerCodes = new Set(protocol.record_layers.map(item => item.layer_code));
  for (const requiredLayer of ["source_artifact", "normalized_fact", "service_activity", "clinical_document", "workflow_state", "audit_event", "derived_summary", "regulatory_export"]) {
    if (!layerCodes.has(requiredLayer)) {
      pushError(errors, "UNIVERSAL_ACTIVITY_LAYER_MISSING", "activityProtocol.record_layers", `Required information layer missing: ${requiredLayer}.`);
    }
  }
  const classCodes = new Set(protocol.record_taxonomy.map(item => item.record_class));
  const requiredClasses = ["clinical", "operational", "administrative", "technical", "quality_safety", "governance", "logistical", "financial", "regulatory"];
  for (const recordClass of requiredClasses) {
    if (!classCodes.has(recordClass)) {
      pushError(errors, "UNIVERSAL_ACTIVITY_RECORD_CLASS_MISSING", "activityProtocol.record_taxonomy", `Required record class missing: ${recordClass}.`);
    }
  }
  const serviceCodes = new Set((register?.services ?? []).map(item => item.service_code));
  if (!register || !Array.isArray(register.services) || serviceCodes.size !== 155) {
    pushError(errors, "UNIVERSAL_ACTIVITY_CANONICAL_SERVICE_REGISTER_INVALID", "serviceRegister", "Universal activity protocol requires the canonical MEDFLOW service register.");
  }
  const requiredMinimumFields = [
    "organization_code", "facility_code", "service_code", "process_id", "activity_id",
    "event_type_and_event_time", "recorded_time_and_timezone", "performer_ref_and_role_ref", "authority_scope_ref",
    "input_and_output_references", "outcome_and_state_transition_references",
    "evidence_and_source_provenance", "privacy_classification_and_retention_policy",
    "attestation_and_signature_state", "content_hash_version_and_amendment_lineage"
  ];
  for (const field of requiredMinimumFields) {
    if (!protocol.minimum_activity_contract.includes(field)) {
      pushError(errors, "UNIVERSAL_ACTIVITY_MINIMUM_FIELD_MISSING", "activityProtocol.minimum_activity_contract", `Required activity contract concept missing: ${field}.`);
    }
  }

  if (protocol.event_model?.envelope_schema_ref !== "contracts/v2/event-envelope.schema.json") {
    pushError(errors, "UNIVERSAL_ACTIVITY_EVENT_ENVELOPE_MISMATCH", "activityProtocol.event_model.envelope_schema_ref", "Universal service activity events must reuse the canonical CloudEvents v2 envelope.");
  }
  if (protocol.event_model?.payload_policy?.toLowerCase().includes("no patient clinical narrative") !== true) {
    pushError(errors, "UNIVERSAL_ACTIVITY_PHI_EVENT_POLICY_MISSING", "activityProtocol.event_model.payload_policy", "Event envelopes must not carry patient clinical narrative or direct identifiers.");
  }
  if (protocol.clinical_depth_binding?.no_global_word_count !== true ||
      protocol.clinical_depth_binding?.tiers?.join(",") !== "T0,T1,T2,T3") {
    pushError(errors, "UNIVERSAL_ACTIVITY_DEPTH_BINDING_INVALID", "activityProtocol.clinical_depth_binding", "Universal activity protocol must bind risk-adaptive T0–T3 depth without word-count scoring.");
  }
  const gateIds = new Set((protocol.acceptance_gates ?? []).map(item => item.gate_id));
  for (let index = 1; index <= 10; index += 1) {
    const id = `UNIV-ACT-GATE-${String(index).padStart(2, "0")}`;
    if (!gateIds.has(id)) pushError(errors, "UNIVERSAL_ACTIVITY_GATE_MISSING", "activityProtocol.acceptance_gates", `Missing acceptance gate ${id}.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    recordLayers: layerCodes.size,
    recordClasses: classCodes.size,
    minimumActivityFields: protocol.minimum_activity_contract.length,
    automationBoundaries: protocol.automation_boundaries?.length ?? 0,
    acceptanceGates: gateIds.size,
    canonicalServiceCount: serviceCodes.size
  };
}

export function validateUniversalServiceActivityRecord(record, institutionRegister, serviceRegister, validators, facilityScopeRegister) {
  const errors = [];
  validateAgainst(validators.universalServiceActivityRecord, record, "Universal service activity record", errors, "activityRecord");
  if (!record) return { valid: false, errors };
  const organizationMap = new Map((institutionRegister?.organizations ?? []).map(item => [item.organization_code, item]));
  const facilityMap = new Map([
    ...(institutionRegister?.facilities ?? []),
    ...(institutionRegister?.related_non_hospital_sites ?? []).map(item => ({ ...item, facility_code: item.site_code }))
  ].map(item => [item.facility_code, item]));
  const services = new Set((serviceRegister?.services ?? []).map(item => item.service_code));

  if (!organizationMap.has(record.organization_code)) {
    pushError(errors, "ACTIVITY_UNKNOWN_ORGANIZATION", "activityRecord.organization_code", `Unknown organization: ${record.organization_code}.`);
  }
  const facility = facilityMap.get(record.facility_code);
  if (!facility) {
    pushError(errors, "ACTIVITY_UNKNOWN_FACILITY", "activityRecord.facility_code", `Unknown facility/site: ${record.facility_code}.`);
  } else if (facility.organization_code !== record.organization_code) {
    pushError(errors, "ACTIVITY_FACILITY_ORGANIZATION_MISMATCH", "activityRecord.facility_code", "The activity facility must belong to the declared organization.");
  }
  if (!services.has(record.service_code)) {
    pushError(errors, "ACTIVITY_UNKNOWN_SERVICE", "activityRecord.service_code", `Unknown canonical service: ${record.service_code}.`);
  }
  if (facilityScopeRegister?.facility_assignments) {
    const facilityScope = facilityScopeRegister.facility_assignments.find(item => item.facility_code === record.facility_code);
    if (!facilityScope) {
      pushError(errors, "ACTIVITY_FACILITY_SCOPE_MISSING", "activityRecord.facility_code", "Facility must be present in the canonical facility/service scope register.");
    } else if (!(facilityScope.service_assignments ?? []).some(item => item.service_code === record.service_code)) {
      pushError(errors, "ACTIVITY_SERVICE_FACILITY_ASSIGNMENT_MISSING", "activityRecord.service_code", "The service code must have a facility-specific discovery assignment even while its presence remains unknown.");
    }
  }

  if (record.record_class === "clinical") {
    const hasPatientContext = Boolean(
      record.subject?.subject_type === "patient" ||
      record.subject?.subject_type === "encounter" ||
      record.subject?.patient_ref ||
      record.subject?.encounter_ref
    );
    if (!hasPatientContext) {
      pushError(errors, "CLINICAL_ACTIVITY_PATIENT_CONTEXT_MISSING", "activityRecord.subject", "Clinical activity requires an explicit patient/encounter reference or an equivalent clinical subject.");
    }
    if (record.privacy?.classification !== "clinical" && record.privacy?.classification !== "restricted") {
      pushError(errors, "CLINICAL_ACTIVITY_PRIVACY_CLASSIFICATION_INVALID", "activityRecord.privacy.classification", "Clinical activity must be classified clinical or restricted.");
    }
  }

  if (record.actor?.performer_type === "human" && !record.actor?.role_ref) {
    pushError(errors, "ACTIVITY_HUMAN_ROLE_MISSING", "activityRecord.actor.role_ref", "Human activity requires a role reference.");
  }
  if (record.actor?.performer_type === "human" && !record.actor?.credential_ref &&
      ["clinical", "quality_safety"].includes(record.record_class)) {
    pushError(errors, "ACTIVITY_HUMAN_CREDENTIAL_REQUIRED", "activityRecord.actor.credential_ref", "Clinical or safety human actions require the applicable credential/privilege reference.");
  }
  if (record.event?.entry_timing === "delayed_entry" && !record.event?.delay_reason_code) {
    pushError(errors, "ACTIVITY_DELAYED_ENTRY_REASON_MISSING", "activityRecord.event.delay_reason_code", "Delayed entry requires a reason code and separate actual/recorded times.");
  }
  if (record.attestation?.attestation_state === "signed") {
    if (!record.attestation?.signer_ref || !record.attestation?.signed_at || !record.attestation?.signature_ref) {
      pushError(errors, "ACTIVITY_SIGNED_ATTESTATION_INCOMPLETE", "activityRecord.attestation", "Signed activity requires signer, signed_at and signature reference.");
    }
  }
  if (record.lifecycle_state === "attested" && record.attestation?.attestation_state !== "signed") {
    pushError(errors, "ACTIVITY_LIFECYCLE_ATTESTATION_MISMATCH", "activityRecord.lifecycle_state", "An attested record must contain a signed attestation.");
  }
  if (record.action?.decision_record?.decision_made === true) {
    const decision = record.action.decision_record;
    if (!decision.rationale_ref || !decision.decision_owner_ref || decision.decision_type === "none") {
      pushError(errors, "ACTIVITY_DECISION_TRACEABILITY_INCOMPLETE", "activityRecord.action.decision_record", "A decision requires a rationale, decision owner and non-none decision type.");
    }
  }
  for (const [index, handoff] of (record.handoffs ?? []).entries()) {
    if (handoff.acceptance_state === "rejected" && !handoff.rejection_reason_code) {
      pushError(errors, "ACTIVITY_HANDOFF_REJECTION_REASON_MISSING", `activityRecord.handoffs[${index}].rejection_reason_code`, "Rejected handoff requires an explicit reason code.");
    }
    if (handoff.acceptance_state === "accepted" && !handoff.received_at) {
      pushError(errors, "ACTIVITY_HANDOFF_ACCEPTANCE_TIME_MISSING", `activityRecord.handoffs[${index}].received_at`, "Accepted handoff requires a received_at timestamp.");
    }
  }
  if (record.integrity?.version > 1 && !record.integrity?.previous_version_ref) {
    pushError(errors, "ACTIVITY_AMENDMENT_LINEAGE_MISSING", "activityRecord.integrity.previous_version_ref", "A record version after the first must reference its prior immutable version.");
  }
  if (record.lifecycle_state === "amended" && !record.integrity?.amendment_reason_code) {
    pushError(errors, "ACTIVITY_AMENDMENT_REASON_MISSING", "activityRecord.integrity.amendment_reason_code", "An amended record requires a reason code.");
  }
  if (record.provenance?.ai_assistance_used === true &&
      record.record_class === "clinical" &&
      record.provenance.human_verification_state !== "reviewed" &&
      record.provenance.human_verification_state !== "corrected") {
    pushError(errors, "ACTIVITY_AI_CLINICAL_CANDIDATE_NOT_REVIEWED", "activityRecord.provenance.human_verification_state", "AI-assisted clinical activity must be reviewed/corrected by an authorized human before it can be attested.");
  }

  return {
    valid: errors.length === 0,
    errors,
    organizationCode: record.organization_code,
    facilityCode: record.facility_code,
    serviceCode: record.service_code,
    recordClass: record.record_class,
    evidenceCount: record.evidence_refs?.length ?? 0,
    handoffCount: record.handoffs?.length ?? 0,
    lifecycleState: record.lifecycle_state
  };
}

export function validateQueretaroSusFramework(framework, institutionRegister, validators) {
  const errors = [];
  validateAgainst(
    validators.queretaroCrossInstitutionalSusFramework,
    framework,
    "Querétaro cross-institutional SUS framework",
    errors,
    "susFramework"
  );
  if (!framework || !Array.isArray(framework.institution_participation)) {
    pushError(errors, "SUS_FRAMEWORK_INVALID", "susFramework", "SUS framework must include institution participation.");
    return { valid: false, errors };
  }
  if (!institutionRegister || !Array.isArray(institutionRegister.organizations) ||
      !Array.isArray(institutionRegister.evidence_sources)) {
    pushError(errors, "SUS_INSTITUTION_REGISTER_MISSING", "institutionRegister", "Canonical organization and evidence references are required.");
    return { valid: false, errors };
  }

  const organizations = new Map(institutionRegister.organizations.map(item => [item.organization_code, item]));
  const evidence = uniqueMap(institutionRegister.evidence_sources, "evidence_id", "evidence_id", errors, "institutionRegister.evidence_sources");
  const participants = uniqueMap(framework.institution_participation, "organization_code", "organization_code", errors, "susFramework.institution_participation");
  const expected = new Map([
    ["QRO.SESA", "voluntary_state_incorporation_convenio_required"],
    ["QRO.IMSS", "mandatory_under_general_lineamientos"],
    ["QRO.ISSSTE", "mandatory_under_general_lineamientos"]
  ]);
  if (participants.size !== expected.size || [...expected.keys()].some(code => !participants.has(code))) {
    pushError(errors, "SUS_INSTITUTION_PARTICIPATION_COVERAGE_MISMATCH", "susFramework.institution_participation", "Exactly SESA/SESEQ, IMSS and ISSSTE must be represented separately.");
  }

  for (const [code, basis] of expected.entries()) {
    const participant = participants.get(code);
    if (!participant) continue;
    if (!organizations.has(code)) {
      pushError(errors, "SUS_UNKNOWN_ORGANIZATION", "susFramework.institution_participation", `Unknown organization ${code}.`);
    }
    if (participant.legal_participation_basis !== basis) {
      pushError(errors, "SUS_PARTICIPATION_BASIS_MISMATCH", `susFramework.institution_participation.${code}.legal_participation_basis`, `Incorrect legal participation basis for ${code}.`);
    }
    if (participant.operating_identity_preserved !== true) {
      pushError(errors, "SUS_INSTITUTION_IDENTITY_NOT_PRESERVED", `susFramework.institution_participation.${code}`, "SUS integration cannot merge or override the institution's legal and operational identity.");
    }
    for (const evidenceRef of participant.evidence_refs ?? []) {
      if (!evidence.has(evidenceRef)) {
        pushError(errors, "SUS_UNKNOWN_PARTICIPATION_EVIDENCE", `susFramework.institution_participation.${code}.evidence_refs`, `Unknown evidence ${evidenceRef}.`);
      }
    }
    if (code === "QRO.SESA") {
      if (participant.participation_state === "in_scope_mandatory") {
        pushError(errors, "SESA_AUTOMATIC_SUS_INCORPORATION_PROHIBITED", "susFramework.institution_participation.QRO.SESA", "SESA/SESEQ must not be treated as mandatory SUS member without its formal voluntary incorporation agreement.");
      }
      if (participant.participation_state === "voluntary_incorporation_verified") {
        const agreementRef = participant.incorporation_convenio_ref;
        if (!agreementRef || !evidence.has(agreementRef) || !participant.incorporation_effective_at) {
          pushError(errors, "SESA_SUS_INCORPORATION_EVIDENCE_MISSING", "susFramework.institution_participation.QRO.SESA", "Verified state incorporation requires the signed agreement evidence and effective date.");
        }
      } else if (participant.participation_state !== "voluntary_incorporation_not_verified") {
        pushError(errors, "SESA_SUS_STATUS_INVALID", "susFramework.institution_participation.QRO.SESA.participation_state", "SESA must remain unverified until a formal SUS incorporation agreement is evidenced.");
      }
    } else if (participant.participation_state !== "in_scope_mandatory") {
      pushError(errors, "MANDATORY_FEDERAL_SUS_STATUS_MISMATCH", `susFramework.institution_participation.${code}.participation_state`, `${code} falls within the mandatory general SUS scope.`);
    }
  }

  const governingEvidence = evidence.get(framework.governing_instrument?.evidence_ref);
  if (!governingEvidence || governingEvidence.source_class !== "official_legal_instrument" ||
      governingEvidence.review_state !== "source_verified_content_reviewed" ||
      governingEvidence.source_uri !== "https://sidof.segob.gob.mx/notas/docFuente/5807501") {
    pushError(errors, "SUS_GOVERNING_INSTRUMENT_EVIDENCE_INVALID", "susFramework.governing_instrument.evidence_ref", "The general SUS lineamientos must bind to the current official SIDOF legal source.");
  }

  const state = framework.state_incorporation;
  if (state?.current_status === "formal_convenio_verified") {
    const ref = state.incorporation_convenio_ref;
    const incorporationEvidence = ref ? evidence.get(ref) : undefined;
    const hasSignedIncorporationEvidence = Boolean(
      incorporationEvidence &&
      incorporationEvidence.source_class === "official_legal_instrument" &&
      /incorporaci[oó]n/i.test(incorporationEvidence.title) &&
      ref !== "QRO.EV.SUS.QRO.CONVENIOS.2025" &&
      ref !== "QRO.EV.SUS.QRO.CONVENIO.REGISTER.2022"
    );
    if (!hasSignedIncorporationEvidence) {
      pushError(errors, "SUS_STATE_INCORPORATION_EVIDENCE_INVALID", "susFramework.state_incorporation.incorporation_convenio_ref", "A formally incorporated state requires an official legal instrument that is specifically a SUS incorporation agreement; a legacy exchange listing/register is insufficient.");
    }
    const sesaParticipant = participants.get("QRO.SESA");
    if (sesaParticipant?.participation_state !== "voluntary_incorporation_verified" ||
        sesaParticipant.incorporation_convenio_ref !== ref ||
        sesaParticipant.incorporation_effective_at !== state.incorporation_effective_at) {
      pushError(errors, "SUS_STATE_PARTICIPATION_STATE_MISMATCH", "susFramework.state_incorporation.current_status", "State framework status, incorporation evidence and organization participation state/effective date must agree.");
    }
  } else if (state?.current_status === "not_verified" &&
      participants.get("QRO.SESA")?.participation_state !== "voluntary_incorporation_not_verified") {
    pushError(errors, "SUS_STATE_NOT_VERIFIED_MISMATCH", "susFramework.state_incorporation.current_status", "State incorporation remains unverified and cannot be represented as active.");
  }

  const legacy = state?.legacy_exchange_convenio;
  if (legacy) {
    for (const ref of [legacy.official_listing_evidence_ref, legacy.archival_register_evidence_ref]) {
      if (!evidence.has(ref)) {
        pushError(errors, "SUS_LEGACY_AGREEMENT_EVIDENCE_MISSING", "susFramework.state_incorporation.legacy_exchange_convenio", `Unknown legacy agreement evidence: ${ref}.`);
      }
    }
    if (legacy.convenio_code !== "QRO-01-2021-ES" ||
        legacy.relationship_to_sus !== "Separate legal instrument; it is not evidence of SESA/SESEQ incorporation into SUS.") {
      pushError(errors, "SUS_LEGACY_AGREEMENT_CONFLATED", "susFramework.state_incorporation.legacy_exchange_convenio", "The 2021 Querétaro exchange agreement must remain separate from state SUS incorporation.");
    }
    if (legacy.current_scope_status === "full_terms_reviewed" && legacy.suspension_or_termination_check !== "confirmed_in_force") {
      pushError(errors, "SUS_LEGACY_AGREEMENT_CURRENT_STATUS_UNSUPPORTED", "susFramework.state_incorporation.legacy_exchange_convenio", "A legacy agreement cannot be treated as current before full terms and current validity are confirmed.");
    }
  }

  if (framework.interoperability_model?.centralized_database_prohibited !== true ||
      framework.interoperability_model?.production_connector_allowed !== false) {
    pushError(errors, "SUS_INTEROPERABILITY_BOUNDARY_VIOLATION", "susFramework.interoperability_model", "SUS architecture must preserve institutional source systems and keep production connectors disabled until official specifications are approved.");
  }
  if (framework.interoperability_model?.official_standards_state === "official_specs_issued_and_reviewed" &&
      !framework.complementary_instruments?.some(item => item.instrument_code === "SUS.INST.DATA.CYBER" && item.state_as_of_register === "reviewed_and_approved" && item.evidence_ref && evidence.has(item.evidence_ref))) {
    pushError(errors, "SUS_TECHNICAL_SPECIFICATION_WITHOUT_EVIDENCE", "susFramework.interoperability_model.official_standards_state", "Claiming reviewed official interoperability specifications requires evidence for the data/cybersecurity instruments.");
  }

  for (const [index, instrument] of (framework.complementary_instruments ?? []).entries()) {
    if (instrument.state_as_of_register === "published_pending_full_review" ||
        instrument.state_as_of_register === "reviewed_and_approved") {
      if (!instrument.evidence_ref || !evidence.has(instrument.evidence_ref)) {
        pushError(errors, "SUS_COMPLEMENTARY_INSTRUMENT_EVIDENCE_MISSING", `susFramework.complementary_instruments[${index}]`, "A published or reviewed complementary instrument requires an official evidence reference.");
      }
    }
  }

  const components = new Set((framework.technical_components ?? []).map(component => component.component_code));
  const requiredComponents = ["sus_interoperability_layer", "sus_service_layer", "standardized_procedure_reference", "cross_attention_individual_register", "financial_clearing_house"];
  for (const component of requiredComponents) {
    if (!components.has(component)) {
      pushError(errors, "SUS_TECHNICAL_COMPONENT_MISSING", "susFramework.technical_components", `Required SUS component missing: ${component}.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    institutionCount: participants.size,
    mandatoryInstitutions: framework.institution_participation.filter(item => item.legal_participation_basis === "mandatory_under_general_lineamientos").length,
    stateIncorporationState: state?.current_status,
    legacyAgreements: framework.legacy_agreements?.length ?? 0,
    accessRoutes: framework.access_routes?.length ?? 0,
    technicalComponents: components.size,
    complementaryInstruments: framework.complementary_instruments?.length ?? 0,
    activationGates: framework.activation_gates?.length ?? 0,
    productionConnectorAllowed: framework.interoperability_model?.production_connector_allowed
  };
}

export function validateQueretaroFieldworkPlan(plan, institutionRegister, serviceRegister, facilityScopeRegister, validators) {
  const errors = [];
  validateAgainst(validators.queretaroFieldworkPlan, plan, "Querétaro institutional fieldwork plan", errors, "fieldworkPlan");

  if (!plan || !plan.site_selection || !plan.baseline_snapshot) {
    pushError(errors, "FIELDWORK_PLAN_INVALID", "fieldworkPlan", "Fieldwork plan must contain site selection and baseline snapshot.");
    return { valid: false, errors };
  }
  if (!institutionRegister || !Array.isArray(institutionRegister.facilities) || !Array.isArray(institutionRegister.related_non_hospital_sites)) {
    pushError(errors, "REFERENCE_INSTITUTION_REGISTER_MISSING", "institutionRegister", "Canonical Querétaro institution and related-site registers are required.");
    return { valid: false, errors };
  }
  if (!serviceRegister || !Array.isArray(serviceRegister.services)) {
    pushError(errors, "SERVICE_REGISTER_MISSING", "serviceRegister", "Canonical MEDFLOW service register is required.");
    return { valid: false, errors };
  }
  if (!facilityScopeRegister || !Array.isArray(facilityScopeRegister.facility_assignments)) {
    pushError(errors, "FACILITY_SCOPE_REGISTER_MISSING", "facilityScopeRegister", "Canonical Querétaro facility/service scope register is required.");
    return { valid: false, errors };
  }

  const facilityMap = new Map(institutionRegister.facilities.map(item => [item.facility_code, item]));
  const organizationMap = new Map((institutionRegister.organizations ?? []).map(item => [item.organization_code, item]));
  const relatedSiteMap = new Map(institutionRegister.related_non_hospital_sites.map(item => [item.site_code, item]));
  const scopeMap = new Map(facilityScopeRegister.facility_assignments.map(item => [item.facility_code, item]));
  const services = new Set(serviceRegister.services.map(item => item.service_code));
  const primaryExpected = new Map([
    ["QRO.SESA.HGQ", "QRO.SESA"],
    ["QRO.IMSS.HGR1", "QRO.IMSS"],
    ["QRO.ISSSTE.HGQ", "QRO.ISSSTE"]
  ]);
  const comparatorExpected = new Map([["QRO.IMSS.HGR2", "QRO.IMSS"]]);
  const phase1bExpected = new Map([["QRO.IMSS.HGZ3.SJR", "QRO.IMSS"]]);
  const relatedExpected = new Map([
    ["QRO.SESA.CETS", "QRO.SESA"],
    ["QRO.ISSSTE.CMFEQ.SJR", "QRO.ISSSTE"],
    ["QRO.SESA.HEMODIALYSIS", "QRO.SESA"],
    ["QRO.SESA.CRUM", "QRO.SESA"]
  ]);

  const checkSiteBindings = (items, expected, path, expectedRole) => {
    const seen = new Set();
    for (const [index, item] of (items ?? []).entries()) {
      const itemPath = `${path}[${index}]`;
      if (seen.has(item.facility_code)) {
        pushError(errors, "DUPLICATE_FIELDWORK_SITE", `${itemPath}.facility_code`, `Duplicate site: ${item.facility_code}.`);
      }
      seen.add(item.facility_code);
      const canonical = facilityMap.get(item.facility_code);
      if (!canonical || !expected.has(item.facility_code)) {
        pushError(errors, "UNEXPECTED_FIELDWORK_SITE", `${itemPath}.facility_code`, `Site is not in the expected institutional scope: ${item.facility_code}.`);
        continue;
      }
      if (item.organization_code !== expected.get(item.facility_code) || item.organization_code !== canonical.organization_code) {
        pushError(errors, "FIELDWORK_SITE_ORGANIZATION_MISMATCH", `${itemPath}.organization_code`, "Plan organization must match the institution register and selected scope.");
      }
      if (expectedRole && item.role !== expectedRole) {
        pushError(errors, "FIELDWORK_SITE_ROLE_MISMATCH", `${itemPath}.role`, `Expected site role ${expectedRole}.`);
      }
      if (item.activation_status === "active" || canonical.service_discovery_state === "not_started" && item.activation_status === "active") {
        pushError(errors, "FIELDWORK_SITE_PREMATURE_ACTIVATION", `${itemPath}.activation_status`, "A fieldwork plan cannot activate a site before approved discovery and institutional authorization.");
      }
    }
    for (const code of expected.keys()) {
      if (!seen.has(code)) {
        pushError(errors, "MISSING_FIELDWORK_SITE", path, `Required site is missing from fieldwork plan: ${code}.`);
      }
    }
  };

  checkSiteBindings(plan.site_selection.primary_sites, primaryExpected, "fieldworkPlan.site_selection.primary_sites", "primary_fieldwork_site");
  checkSiteBindings(plan.site_selection.comparator_sites, comparatorExpected, "fieldworkPlan.site_selection.comparator_sites", "network_comparator");
  checkSiteBindings(plan.site_selection.phase_1b_sites, phase1bExpected, "fieldworkPlan.site_selection.phase_1b_sites", "phase_1b_extension");

  const relatedSeen = new Set();
  for (const [index, item] of (plan.site_selection.related_non_hospital_watchlist ?? []).entries()) {
    const itemPath = `fieldworkPlan.site_selection.related_non_hospital_watchlist[${index}]`;
    const canonical = relatedSiteMap.get(item.facility_code);
    if (relatedSeen.has(item.facility_code)) {
      pushError(errors, "DUPLICATE_RELATED_FIELDWORK_SITE", `${itemPath}.facility_code`, `Duplicate related site: ${item.facility_code}.`);
    }
    relatedSeen.add(item.facility_code);
    if (!canonical || !relatedExpected.has(item.facility_code)) {
      pushError(errors, "UNKNOWN_RELATED_FIELDWORK_SITE", `${itemPath}.facility_code`, `Related site is not in the canonical non-hospital watchlist: ${item.facility_code}.`);
      continue;
    }
    if (item.organization_code !== canonical.organization_code || item.organization_code !== relatedExpected.get(item.facility_code)) {
      pushError(errors, "RELATED_FIELDWORK_SITE_ORGANIZATION_MISMATCH", `${itemPath}.organization_code`, "Related site organization must match its canonical record.");
    }
    if (item.role !== "related_non_hospital_watchlist" || item.activation_status === "active") {
      pushError(errors, "RELATED_SITE_SCOPE_OR_ACTIVATION_INVALID", itemPath, "A related non-hospital site must remain a watchlist item until separately scoped and approved.");
    }
  }
  for (const code of relatedExpected.keys()) {
    if (!relatedSeen.has(code)) {
      pushError(errors, "MISSING_RELATED_FIELDWORK_SITE", "fieldworkPlan.site_selection.related_non_hospital_watchlist", `Required related-site watchlist item missing: ${code}.`);
    }
  }

  for (const [code, organizationCode] of primaryExpected.entries()) {
    if (!facilityMap.has(code) || !organizationMap.has(organizationCode)) {
      pushError(errors, "PRIMARY_SITE_REFERENCE_MISSING", "institutionRegister", `Primary institution/facility reference missing: ${organizationCode} / ${code}.`);
    }
  }

  const actualFacilityCount = facilityScopeRegister.facility_assignments.length;
  const canonicalCount = services.size;
  const actualCounts = {
    unknown: 0,
    published_as_offered: 0,
    historical_procedure_documented: 0,
    confirmed_offered: 0,
    confirmed_not_offered: 0,
    outsourced_or_shared: 0,
    planned: 0,
    suspended: 0,
    active: 0
  };
  for (const [index, facilityScope] of facilityScopeRegister.facility_assignments.entries()) {
    const facilityPath = `facilityScopeRegister.facility_assignments[${index}]`;
    if (!facilityMap.has(facilityScope.facility_code)) {
      pushError(errors, "UNKNOWN_SCOPE_FACILITY", `${facilityPath}.facility_code`, `Unknown facility: ${facilityScope.facility_code}.`);
    }
    const assignments = facilityScope.service_assignments ?? [];
    const localCounts = { unknown: 0, published_as_offered: 0, historical_procedure_documented: 0 };
    if (assignments.length !== canonicalCount) {
      pushError(errors, "FIELDWORK_BASELINE_ASSIGNMENT_COUNT_MISMATCH", `${facilityPath}.service_assignments`, "Every facility must have one scope assignment for every canonical service.");
    }
    for (const [assignmentIndex, assignment] of assignments.entries()) {
      if (!services.has(assignment.service_code)) {
        pushError(errors, "UNKNOWN_BASELINE_SERVICE", `${facilityPath}.service_assignments[${assignmentIndex}].service_code`, `Unknown service: ${assignment.service_code}.`);
      }
      if (Object.hasOwn(actualCounts, assignment.presence_state)) actualCounts[assignment.presence_state] += 1;
      if (Object.hasOwn(localCounts, assignment.presence_state)) localCounts[assignment.presence_state] += 1;
      if (assignment.activation_state === "active") actualCounts.active += 1;
      if (assignment.activation_state !== "blocked" || assignment.discovery_state !== "not_started") {
        if (plan.status === "draft") {
          pushError(errors, "FIELDWORK_BASELINE_STATUS_DRIFT", `${facilityPath}.service_assignments[${assignmentIndex}]`, "Draft fieldwork baseline expects all initial site-service assignments to remain not_started and blocked.");
        }
      }
    }
    const baselineSite = plan.baseline_snapshot.by_site.find(item => item.facility_code === facilityScope.facility_code);
    if (!baselineSite) {
      pushError(errors, "FIELDWORK_BASELINE_SITE_MISSING", "fieldworkPlan.baseline_snapshot.by_site", `Missing baseline counts for ${facilityScope.facility_code}.`);
    } else {
      if (baselineSite.assignment_count !== assignments.length || baselineSite.assignment_count !== canonicalCount) {
        pushError(errors, "FIELDWORK_BASELINE_SITE_COUNT_MISMATCH", `fieldworkPlan.baseline_snapshot.by_site.${facilityScope.facility_code}`, "Baseline site assignment count must match actual canonical assignments.");
      }
      for (const [state, count] of Object.entries(localCounts)) {
        if (baselineSite.presence_counts?.[state] !== count) {
          pushError(errors, "FIELDWORK_BASELINE_SITE_PRESENCE_MISMATCH", `fieldworkPlan.baseline_snapshot.by_site.${facilityScope.facility_code}.presence_counts.${state}`, "Per-site presence count must match the canonical facility scope register.");
        }
      }
      if (baselineSite.discovery_not_started !== assignments.filter(item => item.discovery_state === "not_started").length ||
          baselineSite.blocked_count !== assignments.filter(item => item.activation_state === "blocked").length ||
          baselineSite.active_count !== assignments.filter(item => item.activation_state === "active").length) {
        pushError(errors, "FIELDWORK_BASELINE_SITE_READINESS_MISMATCH", `fieldworkPlan.baseline_snapshot.by_site.${facilityScope.facility_code}`, "Per-site discovery/activation counts must match the canonical facility scope register.");
      }
    }
  }

  if (actualFacilityCount !== facilityMap.size || facilityScopeRegister.assignment_count !== actualFacilityCount * canonicalCount) {
    pushError(errors, "FIELDWORK_BASELINE_TOTAL_ASSIGNMENT_MISMATCH", "fieldworkPlan.baseline_snapshot", "Baseline facility/assignment counts do not reconcile to the canonical registers.");
  }
  for (const [state, count] of Object.entries(actualCounts)) {
    if (plan.baseline_snapshot.assignment_state_counts?.[state] !== count) {
      pushError(errors, "FIELDWORK_BASELINE_STATE_COUNT_MISMATCH", `fieldworkPlan.baseline_snapshot.assignment_state_counts.${state}`, "Global assignment-state count must match the canonical facility scope register.");
    }
  }
  if (plan.baseline_snapshot.canonical_service_count !== canonicalCount ||
      plan.baseline_snapshot.hospital_site_count !== facilityMap.size ||
      plan.baseline_snapshot.facility_service_assignment_count !== facilityScopeRegister.assignment_count) {
    pushError(errors, "FIELDWORK_BASELINE_METADATA_MISMATCH", "fieldworkPlan.baseline_snapshot", "Snapshot metadata must match the canonical service and facility registers.");
  }

  const phaseIds = (plan.phases ?? []).map(item => item.phase_id);
  const uniquePhaseIds = new Set(phaseIds);
  if (uniquePhaseIds.size !== 9 || phaseIds.some((id, index) => id !== `QRO-PHASE-${String(index + 1).padStart(2, "0")}`)) {
    pushError(errors, "FIELDWORK_PHASE_ORDER_INVALID", "fieldworkPlan.phases", "Exactly nine phases numbered QRO-PHASE-01 through QRO-PHASE-09 in order are required.");
  }
  const workstreamIds = (plan.discovery_workstreams ?? []).map(item => item.workstream_id);
  if (new Set(workstreamIds).size !== workstreamIds.length || workstreamIds.length < 10) {
    pushError(errors, "FIELDWORK_WORKSTREAM_COVERAGE_INVALID", "fieldworkPlan.discovery_workstreams", "Workstream identifiers must be unique and the full investigation coverage retained.");
  }
  if (!workstreamIds.includes("QRO.WS.11")) {
    pushError(errors, "FIELDWORK_SUS_WORKSTREAM_MISSING", "fieldworkPlan.discovery_workstreams", "The SUS cross-institutional operating model must be investigated as a separate workstream.");
  }
  const roleCodes = new Set((plan.interview_role_catalog ?? []).map(item => item.role_code));
  for (const requiredRole of ["ROLE.DIRECTOR", "ROLE.MEDICAL_DIRECTOR", "ROLE.NURSING_DIRECTOR", "ROLE.ADMIN_DIRECTOR", "ROLE.IT_DIRECTOR", "ROLE.QUALITY_HEAD", "ROLE.ARCHIVE_HEAD", "ROLE.DATA_STEWARD"]) {
    if (!roleCodes.has(requiredRole)) {
      pushError(errors, "FIELDWORK_INTERVIEW_ROLE_MISSING", "fieldworkPlan.interview_role_catalog", `Required role interview not covered: ${requiredRole}.`);
    }
  }
  for (const requiredRole of ["ROLE.SUS.INSTITUTIONAL_LIAISON", "ROLE.SUS.REFERRAL_LIAISON", "ROLE.SUS.INTEROPERABILITY_OWNER", "ROLE.SUS.DATA_GOVERNANCE", "ROLE.SUS.FINANCIAL_SETTLEMENT", "ROLE.SUS.ACCESS_NAVIGATION"]) {
    if (!roleCodes.has(requiredRole)) {
      pushError(errors, "FIELDWORK_SUS_ROLE_MISSING", "fieldworkPlan.interview_role_catalog", `Required SUS role interview not covered: ${requiredRole}.`);
    }
  }
  const artifactCodes = new Set((plan.artifact_request_catalog ?? []).map(item => item.artifact_code));
  for (const requiredArtifact of ["ART.ORG.MANUAL", "ART.SERVICE.PORTFOLIO", "ART.ROLE.CREDENTIAL", "ART.SOP.CLINICAL", "ART.FORMS.BLANK", "ART.SYSTEM.INVENTORY", "ART.RETENTION.ARCHIVE", "ART.PRIVACY.SECURITY"]) {
    if (!artifactCodes.has(requiredArtifact)) {
      pushError(errors, "FIELDWORK_ARTIFACT_REQUEST_MISSING", "fieldworkPlan.artifact_request_catalog", `Required artifact request missing: ${requiredArtifact}.`);
    }
  }

  for (const requiredArtifact of ["ART.SUS.INCORPORATION.CONVENIO", "ART.SUS.SERVICE.CATALOGUE", "ART.SUS.REFERRAL.NAVIGATION", "ART.SUS.INTEROP.SPECS", "ART.SUS.CROSSATTENTION.FINANCE", "ART.SUS.CAPACITY.AVAILABILITY"]) {
    if (!artifactCodes.has(requiredArtifact)) {
      pushError(errors, "FIELDWORK_SUS_ARTIFACT_MISSING", "fieldworkPlan.artifact_request_catalog", `Required SUS artifact request missing: ${requiredArtifact}.`);
    }
  }
  if (!(plan.acceptance_gates ?? []).some(gate => gate.gate_id === "QRO-GATE-09")) {
    pushError(errors, "FIELDWORK_SUS_GATE_MISSING", "fieldworkPlan.acceptance_gates", "SUS participation and interoperability require a dedicated acceptance gate.");
  }

  const primaryAssignments = plan.site_selection.primary_sites.map(site => ({
    facility_code: site.facility_code,
    service_count: scopeMap.get(site.facility_code)?.service_assignments?.length ?? 0
  }));
  return {
    valid: errors.length === 0,
    errors,
    primarySiteCount: plan.site_selection.primary_sites.length,
    comparatorSiteCount: plan.site_selection.comparator_sites.length,
    phase1bSiteCount: plan.site_selection.phase_1b_sites.length,
    relatedWatchlistCount: plan.site_selection.related_non_hospital_watchlist.length,
    facilityCount: actualFacilityCount,
    canonicalServiceCount: canonicalCount,
    assignmentCount: facilityScopeRegister.assignment_count,
    assignmentStateCounts: actualCounts,
    workstreamCount: plan.discovery_workstreams.length,
    phaseCount: plan.phases.length,
    interviewRoleCount: plan.interview_role_catalog.length,
    artifactRequestCount: plan.artifact_request_catalog.length,
    primaryAssignments
  };
}



export function validateInstitutionalProcedureExtractRegister(extractRegister, institutionRegister, serviceRegister, facilityScopeRegister, institutionalDocumentRegister, validators) {
  const errors = [];
  validateAgainst(validators.institutionalProcedureExtractRegister, extractRegister, "Institutional procedure evidence extract register", errors, "extractRegister");
  if (!extractRegister || !Array.isArray(extractRegister.extracts)) {
    pushError(errors, "PROCEDURE_EXTRACT_REGISTER_INVALID", "extractRegister", "Procedure extract register must contain an extracts array.");
    return { valid: false, errors };
  }
  if (!institutionRegister || !Array.isArray(institutionRegister.organizations) || !Array.isArray(institutionRegister.facilities) || !Array.isArray(institutionRegister.evidence_sources)) {
    pushError(errors, "INSTITUTION_REGISTER_MISSING", "institutionRegister", "Canonical organization, facility and evidence registers are required.");
    return { valid: false, errors };
  }
  if (!serviceRegister || !Array.isArray(serviceRegister.services)) {
    pushError(errors, "SERVICE_REGISTER_MISSING", "serviceRegister", "Canonical MEDFLOW service register is required.");
    return { valid: false, errors };
  }
  if (!facilityScopeRegister || !Array.isArray(facilityScopeRegister.facility_assignments)) {
    pushError(errors, "FACILITY_SCOPE_REGISTER_MISSING", "facilityScopeRegister", "Canonical facility service scope register is required.");
    return { valid: false, errors };
  }
  if (!institutionalDocumentRegister || !Array.isArray(institutionalDocumentRegister.documents)) {
    pushError(errors, "INSTITUTIONAL_DOCUMENT_REGISTER_MISSING", "institutionalDocumentRegister", "Institution-specific document lead register is required.");
    return { valid: false, errors };
  }

  const organizations = new Map(institutionRegister.organizations.map(item => [item.organization_code, item]));
  const facilities = new Map(institutionRegister.facilities.map(item => [item.facility_code, item]));
  const evidence = new Map(institutionRegister.evidence_sources.map(item => [item.evidence_id, item]));
  const services = new Map(serviceRegister.services.map(item => [item.service_code, item]));
  const documentLeads = new Map(institutionalDocumentRegister.documents.map(item => [item.document_id, item]));
  const facilityScope = new Map(facilityScopeRegister.facility_assignments.map(item => [item.facility_code, item]));

  if (extractRegister.institution_code !== institutionalDocumentRegister.institution_code) {
    pushError(errors, "PROCEDURE_EXTRACT_INSTITUTION_MISMATCH", "extractRegister.institution_code", "Procedure extract register must match the institution of its document lead register.");
  }
  if (!organizations.has(extractRegister.institution_code)) {
    pushError(errors, "UNKNOWN_PROCEDURE_EXTRACT_INSTITUTION", "extractRegister.institution_code", `Unknown institution: ${extractRegister.institution_code}.`);
  }
  const facility = facilities.get(extractRegister.facility_code);
  if (!facility) {
    pushError(errors, "UNKNOWN_PROCEDURE_EXTRACT_FACILITY", "extractRegister.facility_code", `Unknown facility: ${extractRegister.facility_code}.`);
  } else if (facility.organization_code !== extractRegister.institution_code) {
    pushError(errors, "PROCEDURE_EXTRACT_FACILITY_INSTITUTION_MISMATCH", "extractRegister.facility_code", "Procedure extract facility must belong to the same institution as its register.");
  }

  const extractIds = uniqueMap(extractRegister.extracts, "extract_id", "extract_id", errors, "extractRegister.extracts");
  if (extractRegister.total_extracts !== extractIds.size) {
    pushError(errors, "PROCEDURE_EXTRACT_TOTAL_MISMATCH", "extractRegister.total_extracts", "total_extracts must equal the unique extract count.");
  }

  let totalSteps = 0;
  let totalForms = 0;
  for (const [extractIndex, extract] of extractRegister.extracts.entries()) {
    const extractPath = `extractRegister.extracts[${extractIndex}]`;
    const document = documentLeads.get(extract.source_document_id);
    if (!document) {
      pushError(errors, "UNKNOWN_PROCEDURE_EXTRACT_DOCUMENT", `${extractPath}.source_document_id`, `Unknown institutional document lead: ${extract.source_document_id}.`);
    } else {
      if (document.institution_code !== extractRegister.institution_code) {
        pushError(errors, "PROCEDURE_EXTRACT_DOCUMENT_INSTITUTION_MISMATCH", `${extractPath}.source_document_id`, "Source document belongs to a different institution.");
      }
      if (document.document_code !== extract.source_document_code) {
        pushError(errors, "PROCEDURE_EXTRACT_DOCUMENT_CODE_MISMATCH", `${extractPath}.source_document_code`, "Source document code must match the institutional document lead register.");
      }
      if (document.source_evidence_id !== extract.source_evidence_id) {
        pushError(errors, "PROCEDURE_EXTRACT_DOCUMENT_EVIDENCE_MISMATCH", `${extractPath}.source_evidence_id`, "Extract evidence reference must match the institutional document lead source.");
      }
      if (document.document_uri !== extract.source_uri) {
        pushError(errors, "PROCEDURE_EXTRACT_DOCUMENT_URI_MISMATCH", `${extractPath}.source_uri`, "Extract URI must match the direct reviewed document URI.");
      }
      if (document.content_review_state !== "partial_content_reviewed") {
        pushError(errors, "PROCEDURE_EXTRACT_SOURCE_NOT_PARTIALLY_REVIEWED", `${extractPath}.source_document_id`, "Procedure extract requires a partially reviewed source document.");
      }
      if (document.page_count && document.page_count !== extract.document_page_count) {
        pushError(errors, "PROCEDURE_EXTRACT_PAGE_COUNT_MISMATCH", `${extractPath}.document_page_count`, "Document page count must match the source document register.");
      }
    }

    const evidenceSource = evidence.get(extract.source_evidence_id);
    if (!evidenceSource) {
      pushError(errors, "UNKNOWN_PROCEDURE_EXTRACT_EVIDENCE", `${extractPath}.source_evidence_id`, `Unknown evidence reference: ${extract.source_evidence_id}.`);
    } else if (evidenceSource.source_uri !== extract.source_uri) {
      pushError(errors, "PROCEDURE_EXTRACT_EVIDENCE_URI_MISMATCH", `${extractPath}.source_uri`, "Source URI must match the root institutional evidence record.");
    }

    const scopeAssignments = facilityScope.get(extractRegister.facility_code)?.service_assignments ?? [];
    for (const serviceCode of extract.service_codes ?? []) {
      if (!services.has(serviceCode)) {
        pushError(errors, "UNKNOWN_PROCEDURE_EXTRACT_SERVICE", `${extractPath}.service_codes`, `Unknown canonical service: ${serviceCode}.`);
      }
      const assignment = scopeAssignments.find(item => item.service_code === serviceCode);
      if (!assignment) {
        pushError(errors, "MISSING_PROCEDURE_EXTRACT_FACILITY_SERVICE_ASSIGNMENT", `${extractPath}.service_codes`, `No facility-service assignment exists for ${serviceCode}.`);
      } else if (assignment.presence_state === "unknown" && extract.applicability_state !== "candidate_pending_hospital_confirmation") {
        pushError(errors, "PROCEDURE_EXTRACT_UNKNOWN_SERVICE_MUST_REMAIN_CANDIDATE", `${extractPath}.applicability_state`, "A procedure extract cannot claim local applicability when facility service presence is unknown.");
      }
    }

    for (const pageRef of extract.review_scope ?? []) {
      if (pageRef.pdf_page_number > extract.document_page_count) {
        pushError(errors, "PROCEDURE_EXTRACT_PAGE_OUT_OF_RANGE", `${extractPath}.review_scope`, `Page ${pageRef.pdf_page_number} is beyond document page count ${extract.document_page_count}.`);
      }
    }

    const steps = uniqueMap(extract.process_steps ?? [], "step_code", "step_code", errors, `${extractPath}.process_steps`);
    const forms = uniqueMap(extract.form_references ?? [], "form_code", "form_code", errors, `${extractPath}.form_references`);
    totalSteps += steps.size;
    totalForms += forms.size;

    for (const [stepIndex, step] of (extract.process_steps ?? []).entries()) {
      const stepPath = `${extractPath}.process_steps[${stepIndex}]`;
      for (const pageRef of step.source_pages ?? []) {
        if (pageRef.pdf_page_number > extract.document_page_count) {
          pushError(errors, "PROCEDURE_STEP_PAGE_OUT_OF_RANGE", `${stepPath}.source_pages`, "Activity source page exceeds PDF page count.");
        }
      }
      for (const formCode of step.form_codes ?? []) {
        if (!forms.has(formCode)) {
          pushError(errors, "PROCEDURE_STEP_UNKNOWN_FORM", `${stepPath}.form_codes`, `Activity references an unregistered form/annex: ${formCode}.`);
        }
      }
      if (step.local_observation_state !== "not_observed" || step.local_adoption_state !== "unverified" || step.activation_state !== "blocked") {
        pushError(errors, "PROCEDURE_STEP_PREMATURE_LOCAL_CONFIRMATION", stepPath, "Document-derived steps must remain not observed, locally unverified and blocked.");
      }
    }

    for (const [formIndex, form] of (extract.form_references ?? []).entries()) {
      const formPath = `${extractPath}.form_references[${formIndex}]`;
      for (const stepCode of form.used_by_step_codes ?? []) {
        if (!steps.has(stepCode)) {
          pushError(errors, "PROCEDURE_FORM_UNKNOWN_STEP", `${formPath}.used_by_step_codes`, `Form references an unknown step: ${stepCode}.`);
        }
      }
    }

    for (const [systemIndex, system] of (extract.system_references ?? []).entries()) {
      for (const pageRef of system.source_pages ?? []) {
        if (pageRef.pdf_page_number > extract.document_page_count) {
          pushError(errors, "PROCEDURE_SYSTEM_PAGE_OUT_OF_RANGE", `${extractPath}.system_references[${systemIndex}]`, "System source page exceeds PDF page count.");
        }
      }
      if (system.facility_confirmation_state !== "not_confirmed_at_facility") {
        pushError(errors, "PROCEDURE_SYSTEM_PREMATURE_LOCAL_CONFIRMATION", `${extractPath}.system_references[${systemIndex}]`, "Document-derived system references must remain unconfirmed at the facility.");
      }
    }
  }

  if (extractRegister.total_steps !== totalSteps) {
    pushError(errors, "PROCEDURE_EXTRACT_STEP_TOTAL_MISMATCH", "extractRegister.total_steps", "total_steps must match unique step codes.");
  }
  if (extractRegister.total_form_references !== totalForms) {
    pushError(errors, "PROCEDURE_EXTRACT_FORM_TOTAL_MISMATCH", "extractRegister.total_form_references", "total_form_references must match unique form/annex codes.");
  }

  return {
    valid: errors.length === 0,
    errors,
    institutionCode: extractRegister.institution_code,
    facilityCode: extractRegister.facility_code,
    extractCount: extractIds.size,
    stepCount: totalSteps,
    formReferenceCount: totalForms,
    systemReferenceCount: extractRegister.extracts.reduce((sum, item) => sum + (item.system_references?.length ?? 0), 0),
    allStepsNotObserved: extractRegister.extracts.every(item => item.work_as_done_state === "not_observed"),
    allExtractsBlocked: extractRegister.extracts.every(item => item.activation_state === "blocked")
  };
}

export function validateInstitutionalDocumentLeadRegister(documentRegister, institutionRegister, serviceRegister, validators) {
  const errors = [];
  validateAgainst(
    validators.institutionalDocumentLeadRegister,
    documentRegister,
    "Institutional document lead register",
    errors,
    "documentRegister"
  );

  if (!documentRegister || !Array.isArray(documentRegister.documents)) {
    pushError(errors, "INSTITUTIONAL_DOCUMENT_REGISTER_INVALID", "documentRegister", "Institutional document lead register must contain a documents array.");
    return { valid: false, errors };
  }
  if (!institutionRegister || !Array.isArray(institutionRegister.organizations) ||
      !Array.isArray(institutionRegister.facilities) || !Array.isArray(institutionRegister.evidence_sources)) {
    pushError(errors, "INSTITUTION_REGISTER_MISSING", "institutionRegister", "Canonical institution, facility and evidence registers are required.");
    return { valid: false, errors };
  }
  if (!serviceRegister || !Array.isArray(serviceRegister.services)) {
    pushError(errors, "SERVICE_REGISTER_MISSING", "serviceRegister", "Canonical MEDFLOW service register is required.");
    return { valid: false, errors };
  }

  const organizations = new Map(institutionRegister.organizations.map(item => [item.organization_code, item]));
  const facilities = new Map(institutionRegister.facilities.map(item => [item.facility_code, item]));
  const evidence = new Map(institutionRegister.evidence_sources.map(item => [item.evidence_id, item]));
  const services = new Map(serviceRegister.services.map(item => [item.service_code, item]));
  const documents = uniqueMap(documentRegister.documents, "document_id", "document_id", errors, "documentRegister.documents");

  if (!organizations.has(documentRegister.institution_code)) {
    pushError(errors, "UNKNOWN_DOCUMENT_REGISTER_INSTITUTION", "documentRegister.institution_code", `Unknown institution: ${documentRegister.institution_code}.`);
  }
  if (documentRegister.total_documents !== documents.size) {
    pushError(errors, "INSTITUTIONAL_DOCUMENT_COUNT_MISMATCH", "documentRegister.total_documents", "total_documents must equal the unique document count.");
  }

  const partialCount = documentRegister.documents.filter(item => item.content_review_state === "partial_content_reviewed").length;
  const fullCount = documentRegister.documents.filter(item => item.content_review_state === "full_content_reviewed").length;
  const metadataCount = documentRegister.documents.filter(item => ["metadata_only", "document_not_retrievable"].includes(item.content_review_state)).length;
  if (documentRegister.partial_content_reviewed_count !== partialCount) {
    pushError(errors, "INSTITUTIONAL_DOCUMENT_PARTIAL_REVIEW_COUNT_MISMATCH", "documentRegister.partial_content_reviewed_count", "partial_content_reviewed_count must equal the number of partially reviewed documents.");
  }
  if (documentRegister.full_text_reviewed_count !== fullCount) {
    pushError(errors, "INSTITUTIONAL_DOCUMENT_FULL_TEXT_COUNT_MISMATCH", "documentRegister.full_text_reviewed_count", "full_text_reviewed_count must equal the number of fully reviewed documents.");
  }
  if (documentRegister.metadata_only_count !== metadataCount) {
    pushError(errors, "INSTITUTIONAL_DOCUMENT_METADATA_COUNT_MISMATCH", "documentRegister.metadata_only_count", "metadata_only_count must equal the number of documents that remain metadata-only or unretrieved.");
  }
  if (documentRegister.status === "approved" && fullCount !== documentRegister.documents.length) {
    pushError(errors, "DOCUMENT_REGISTER_APPROVED_WITH_UNREVIEWED_CONTENT", "documentRegister.status", "An approved institutional document register cannot contain metadata-only or partially reviewed documents.");
  }

  for (const [index, document] of documentRegister.documents.entries()) {
    const path = `documentRegister.documents[${index}]`;
    if (document.institution_code !== documentRegister.institution_code) {
      pushError(errors, "DOCUMENT_INSTITUTION_MISMATCH", `${path}.institution_code`, "Every document must belong to the same institution as its register.");
    }

    const source = evidence.get(document.source_evidence_id);
    if (!source) {
      pushError(errors, "UNKNOWN_DOCUMENT_EVIDENCE", `${path}.source_evidence_id`, `Unknown source evidence: ${document.source_evidence_id}.`);
    } else {
      const expectedUri = document.source_kind === "catalogue_listing" ? document.catalogue_uri : document.document_uri;
      if (source.source_uri !== expectedUri) {
        pushError(errors, "DOCUMENT_EVIDENCE_URI_MISMATCH", `${path}.source_evidence_id`, "The evidence URI must match the catalogue listing or direct document URI selected by source_kind.");
      }
      if (document.content_review_state === "partial_content_reviewed" &&
          !["source_verified_partial_content_reviewed", "source_verified_content_reviewed"].includes(source.review_state)) {
        pushError(errors, "DOCUMENT_PARTIAL_REVIEW_SOURCE_STATE_MISMATCH", `${path}.content_review_state`, "A partially reviewed document must reference evidence marked as partial or full source-content reviewed.");
      }
      if (document.content_review_state === "full_content_reviewed" && source.review_state !== "source_verified_content_reviewed") {
        pushError(errors, "DOCUMENT_FULL_REVIEW_SOURCE_STATE_MISMATCH", `${path}.content_review_state`, "A fully reviewed document must reference source evidence marked content-reviewed.");
      }
    }

    for (const evidenceRef of document.supporting_evidence_refs ?? []) {
      if (!evidence.has(evidenceRef)) {
        pushError(errors, "UNKNOWN_SUPPORTING_DOCUMENT_EVIDENCE", `${path}.supporting_evidence_refs`, `Unknown supporting evidence reference: ${evidenceRef}.`);
      }
    }

    for (const facilityCode of document.candidate_facility_codes ?? []) {
      const facility = facilities.get(facilityCode);
      if (!facility) {
        pushError(errors, "UNKNOWN_DOCUMENT_CANDIDATE_FACILITY", `${path}.candidate_facility_codes`, `Unknown candidate facility: ${facilityCode}.`);
      } else if (facility.organization_code !== documentRegister.institution_code) {
        pushError(errors, "DOCUMENT_CANDIDATE_FACILITY_INSTITUTION_MISMATCH", `${path}.candidate_facility_codes`, "A candidate facility must belong to the same institution as the document register.");
      }
    }

    for (const serviceCode of document.candidate_service_codes ?? []) {
      if (!services.has(serviceCode)) {
        pushError(errors, "UNKNOWN_DOCUMENT_CANDIDATE_SERVICE", `${path}.candidate_service_codes`, `Unknown canonical service: ${serviceCode}.`);
      }
    }

    if (["candidate_mapping", "validated_mapping"].includes(document.service_mapping_state) &&
        !(document.candidate_service_codes ?? []).length) {
      pushError(errors, "DOCUMENT_SERVICE_MAPPING_WITHOUT_SERVICE", `${path}.candidate_service_codes`, "Candidate or validated mapping requires at least one canonical service code.");
    }
    if (document.service_mapping_state === "no_canonical_service_mapping" &&
        (document.candidate_service_codes ?? []).length) {
      pushError(errors, "DOCUMENT_NO_MAPPING_STATE_MISMATCH", `${path}.candidate_service_codes`, "A document marked as having no canonical service mapping cannot list candidate services.");
    }
    if (document.applicability_state === "confirmed_applicable" &&
        !(document.applicability_evidence_refs ?? []).length) {
      pushError(errors, "DOCUMENT_APPLICABILITY_WITHOUT_EVIDENCE", `${path}.applicability_state`, "Confirmed applicability requires institution-specific evidence.");
    }
    if (document.supersession_status === "confirmed_current_as_of_source_date" &&
        document.content_review_state === "metadata_only") {
      pushError(errors, "DOCUMENT_CURRENT_WITHOUT_CONTENT_REVIEW", `${path}.supersession_status`, "A metadata-only record cannot be declared current without reviewing the document body and effective status.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    institutionCode: documentRegister.institution_code,
    documentCount: documents.size,
    partialContentReviewedCount: partialCount,
    fullTextReviewedCount: fullCount,
    metadataOnlyCount: metadataCount,
    candidateFacilityCount: new Set(documentRegister.documents.flatMap(item => item.candidate_facility_codes ?? [])).size,
    candidateServiceMappingCount: documentRegister.documents.filter(item => item.service_mapping_state === "candidate_mapping").length,
    documentsWithNoServiceMapping: documentRegister.documents.filter(item => item.service_mapping_state === "no_canonical_service_mapping").length
  };
}

export function validateQueretaroDocumentLeadRegister(documentRegister, institutionRegister, serviceRegister, validators) {
  const errors = [];
  validateAgainst(validators.queretaroSeseqDocumentLeadRegister, documentRegister, "Querétaro SESEQ document lead register", errors, "documentRegister");

  if (!documentRegister || !Array.isArray(documentRegister.documents)) {
    pushError(errors, "SESEQ_DOCUMENT_REGISTER_INVALID", "documentRegister", "SESEQ document lead register must contain a documents array.");
    return { valid: false, errors };
  }
  if (!institutionRegister || !Array.isArray(institutionRegister.evidence_sources)) {
    pushError(errors, "INSTITUTION_EVIDENCE_REGISTER_MISSING", "institutionRegister.evidence_sources", "The canonical institutional evidence register is required.");
    return { valid: false, errors };
  }
  if (!serviceRegister || !Array.isArray(serviceRegister.services)) {
    pushError(errors, "SERVICE_REGISTER_MISSING", "serviceRegister", "Canonical MEDFLOW service register is required.");
    return { valid: false, errors };
  }

  const documents = uniqueMap(documentRegister.documents, "document_id", "document_id", errors, "documentRegister.documents");
  const evidence = uniqueMap(institutionRegister.evidence_sources, "evidence_id", "evidence_id", errors, "institutionRegister.evidence_sources");
  const services = new Map(serviceRegister.services.map(service => [service.service_code, service]));
  const reviewedCount = documentRegister.documents.filter(document => document.full_text_review_status === "reviewed").length;

  if (documentRegister.metadata_count !== documents.size) {
    pushError(errors, "DOCUMENT_METADATA_COUNT_MISMATCH", "documentRegister.metadata_count", "metadata_count must equal the unique document count.");
  }
  if (documentRegister.full_text_reviewed_count !== reviewedCount) {
    pushError(errors, "DOCUMENT_FULL_TEXT_COUNT_MISMATCH", "documentRegister.full_text_reviewed_count", "full_text_reviewed_count must equal the number of documents marked reviewed.");
  }

  for (const [index, document] of documentRegister.documents.entries()) {
    const path = `documentRegister.documents[${index}]`;
    const source = evidence.get(document.source_evidence_id);
    if (!source) {
      pushError(errors, "UNKNOWN_DOCUMENT_SOURCE_EVIDENCE", `${path}.source_evidence_id`, `Unknown institutional source evidence: ${document.source_evidence_id}.`);
    } else {
      if (source.source_uri !== document.download_uri) {
        pushError(errors, "DOCUMENT_SOURCE_URI_MISMATCH", `${path}.download_uri`, "Document download URI must match its institutional evidence source URI.");
      }
      if (source.title !== document.title) {
        pushError(errors, "DOCUMENT_SOURCE_TITLE_MISMATCH", `${path}.title`, "Document title must match the institutional evidence source title.");
      }
      if (source.review_state === "listed_link_body_not_retrieved" && document.full_text_review_status === "reviewed") {
        pushError(errors, "DOCUMENT_REVIEW_SOURCE_STATE_MISMATCH", `${path}.full_text_review_status`, "A document cannot be marked reviewed while its source evidence says its body was not retrieved.");
      }
      if (document.full_text_review_status !== "reviewed" && source.review_state === "source_verified_content_reviewed") {
        pushError(errors, "DOCUMENT_REVIEW_STATE_MISMATCH", `${path}.full_text_review_status`, "The document and its source evidence review states must agree.");
      }
    }
    if (document.source_reference && !evidence.has(document.source_reference)) {
      pushError(errors, "UNKNOWN_DOCUMENT_PORTAL_SOURCE", `${path}.source_reference`, `Unknown portal metadata source: ${document.source_reference}.`);
    } else if (document.source_reference && evidence.has(document.source_reference) && evidence.get(document.source_reference).source_uri !== document.portal_uri) {
      pushError(errors, "DOCUMENT_PORTAL_SOURCE_URI_MISMATCH", `${path}.portal_uri`, "Document portal URI must match the referenced official portal evidence source.");
    }
    for (const serviceCode of document.candidate_service_codes ?? []) {
      if (!services.has(serviceCode)) {
        pushError(errors, "UNKNOWN_DOCUMENT_SERVICE_REFERENCE", `${path}.candidate_service_codes`, `Unknown canonical service code: ${serviceCode}.`);
      }
    }
    if (["candidate_mapping", "validated_mapping"].includes(document.service_mapping_state) && !(document.candidate_service_codes ?? []).length) {
      pushError(errors, "DOCUMENT_SERVICE_MAPPING_EMPTY", `${path}.candidate_service_codes`, "Candidate/validated service mapping requires at least one canonical service reference.");
    }
    if (document.service_scope_level === "institution" && (document.candidate_service_codes ?? []).length) {
      pushError(errors, "INSTITUTION_DOCUMENT_MAPPED_TO_SERVICE", `${path}.candidate_service_codes`, "Institution-level governance documents must not be automatically assigned to a clinical service.");
    }
    if (document.service_mapping_state === "no_canonical_service_mapping" && (document.candidate_service_codes ?? []).length) {
      pushError(errors, "DOCUMENT_MAPPING_STATE_MISMATCH", `${path}.service_mapping_state`, "A document marked as having no canonical service mapping must not carry candidate service codes.");
    }
    if (document.supersession_status === "confirmed_current" && document.full_text_review_status !== "reviewed") {
      pushError(errors, "DOCUMENT_CURRENT_STATUS_WITHOUT_REVIEW", `${path}.supersession_status`, "A document cannot be declared current without full-text review and version verification.");
    }
    if (document.full_text_review_status === "reviewed" && (!document.content_sha256 || !document.full_text_reviewed_at || !document.full_text_reviewer_role_ref)) {
      pushError(errors, "DOCUMENT_REVIEW_EVIDENCE_INCOMPLETE", path, "Full-text review requires a content hash, reviewer role and review timestamp.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    documentCount: documents.size,
    fullTextReviewedCount: reviewedCount,
    metadataOnlyCount: documentRegister.documents.filter(document => document.full_text_review_status !== "reviewed").length,
    candidateServiceReferenceCount: documentRegister.documents.reduce((sum, document) => sum + (document.candidate_service_codes?.length ?? 0), 0),
    institutionalDocuments: documentRegister.documents.filter(document => document.service_scope_level === "institution").length,
    networkDocuments: documentRegister.documents.filter(document => document.service_scope_level === "network").length,
    serviceProcedureLeads: documentRegister.documents.filter(document => document.service_scope_level === "service").length,
    candidateServiceMappings: documentRegister.documents.filter(document => document.service_mapping_state === "candidate_mapping").length
  };
}

export function validateQueretaroReferenceScope(institutionRegister, serviceRegister, facilityScopeRegister, validators) {
  const errors = [];
  validateAgainst(validators.referenceInstitutionRegister, institutionRegister, "Querétaro reference institution register", errors, "institutionRegister");
  validateAgainst(validators.facilityServiceScopeRegister, facilityScopeRegister, "Facility service scope register", errors, "facilityScopeRegister");

  if (!institutionRegister || !Array.isArray(institutionRegister.organizations) || !Array.isArray(institutionRegister.facilities)) {
    pushError(errors, "REFERENCE_INSTITUTION_REGISTER_INVALID", "institutionRegister", "Institution register must contain organizations and facilities.");
    return { valid: false, errors };
  }
  if (!facilityScopeRegister || !Array.isArray(facilityScopeRegister.facility_assignments)) {
    pushError(errors, "FACILITY_SCOPE_REGISTER_INVALID", "facilityScopeRegister", "Facility scope register must contain facility assignments.");
    return { valid: false, errors };
  }
  if (!serviceRegister || !Array.isArray(serviceRegister.services)) {
    pushError(errors, "SERVICE_REGISTER_MISSING", "serviceRegister", "Canonical MEDFLOW service register is required.");
    return { valid: false, errors };
  }

  const organizations = uniqueMap(institutionRegister.organizations, "organization_code", "organization_code", errors, "institutionRegister.organizations");
  const facilities = uniqueMap(institutionRegister.facilities, "facility_code", "facility_code", errors, "institutionRegister.facilities");
  const evidence = uniqueMap(institutionRegister.evidence_sources, "evidence_id", "evidence_id", errors, "institutionRegister.evidence_sources");
  const canonicalServices = new Map(serviceRegister.services.map(service => [service.service_code, service]));
  const facilityAssignments = uniqueMap(facilityScopeRegister.facility_assignments, "facility_code", "facility_code", errors, "facilityScopeRegister.facility_assignments");

  if (institutionRegister.organization_count !== organizations.size) {
    pushError(errors, "ORGANIZATION_COUNT_MISMATCH", "institutionRegister.organization_count", "organization_count must match the organization array.");
  }
  if (institutionRegister.hospital_site_count !== facilities.size) {
    pushError(errors, "HOSPITAL_SITE_COUNT_MISMATCH", "institutionRegister.hospital_site_count", "hospital_site_count must match the facility array.");
  }
  if (facilityScopeRegister.facility_count !== facilities.size) {
    pushError(errors, "FACILITY_COUNT_MISMATCH", "facilityScopeRegister.facility_count", "facility_count must match the canonical hospital facility count.");
  }
  if (facilityScopeRegister.service_count !== canonicalServices.size) {
    pushError(errors, "SERVICE_COUNT_MISMATCH", "facilityScopeRegister.service_count", "service_count must match the canonical service register.");
  }

  const requiredOrganizations = ["QRO.SESA", "QRO.IMSS", "QRO.ISSSTE"];
  for (const code of requiredOrganizations) {
    if (!organizations.has(code)) {
      pushError(errors, "MISSING_REFERENCE_ORGANIZATION", "institutionRegister.organizations", `Required Querétaro institution is missing: ${code}.`);
    }
  }

  const requiredFacilities = [
    "QRO.SESA.HGQ",
    "QRO.IMSS.HGR1",
    "QRO.IMSS.HGR2",
    "QRO.IMSS.HGZ3.SJR",
    "QRO.ISSSTE.HGQ"
  ];
  for (const code of requiredFacilities) {
    if (!facilities.has(code)) {
      pushError(errors, "MISSING_REFERENCE_HOSPITAL", "institutionRegister.facilities", `Required Querétaro reference hospital is missing: ${code}.`);
    }
    if (!facilityAssignments.has(code)) {
      pushError(errors, "MISSING_FACILITY_SERVICE_SCOPE", "facilityScopeRegister.facility_assignments", `No service discovery scope exists for hospital ${code}.`);
    }
  }

  for (const [index, organization] of institutionRegister.organizations.entries()) {
    for (const evidenceRef of organization.evidence_refs ?? []) {
      if (!evidence.has(evidenceRef)) {
        pushError(errors, "UNKNOWN_INSTITUTION_EVIDENCE", `institutionRegister.organizations[${index}].evidence_refs`, `Unknown evidence reference: ${evidenceRef}.`);
      }
    }
    for (const [relationshipIndex, relationship] of (organization.funding_relationships ?? []).entries()) {
      for (const evidenceRef of relationship.evidence_refs ?? []) {
        if (!evidence.has(evidenceRef)) {
          pushError(errors, "UNKNOWN_FUNDING_EVIDENCE", `institutionRegister.organizations[${index}].funding_relationships[${relationshipIndex}]`, `Unknown funding evidence: ${evidenceRef}.`);
        }
      }
      if (relationship.agreement_ref && !evidence.has(relationship.agreement_ref)) {
        pushError(errors, "UNKNOWN_FUNDING_AGREEMENT", `institutionRegister.organizations[${index}].funding_relationships[${relationshipIndex}].agreement_ref`, `Unknown funding agreement: ${relationship.agreement_ref}.`);
      }
      if (relationship.relationship_type === "federal_subsidy_transfer" && relationship.does_not_imply_operational_control !== true) {
        pushError(errors, "FUNDING_CONTROL_CONFLATION", `institutionRegister.organizations[${index}].funding_relationships[${relationshipIndex}]`, "A federal subsidy transfer must explicitly avoid implying institutional operational control.");
      }
    }
  }

  for (const [index, facility] of institutionRegister.facilities.entries()) {
    if (!organizations.has(facility.organization_code)) {
      pushError(errors, "UNKNOWN_FACILITY_ORGANIZATION", `institutionRegister.facilities[${index}].organization_code`, `Unknown organization: ${facility.organization_code}.`);
    }
    for (const evidenceRef of facility.evidence_refs ?? []) {
      if (!evidence.has(evidenceRef)) {
        pushError(errors, "UNKNOWN_FACILITY_EVIDENCE", `institutionRegister.facilities[${index}].evidence_refs`, `Unknown evidence reference: ${evidenceRef}.`);
      }
    }
    for (const [claimIndex, claim] of (facility.public_service_claims ?? []).entries()) {
      for (const evidenceRef of claim.evidence_refs ?? []) {
        if (!evidence.has(evidenceRef)) {
          pushError(errors, "UNKNOWN_PUBLIC_CLAIM_EVIDENCE", `institutionRegister.facilities[${index}].public_service_claims[${claimIndex}]`, `Unknown public claim evidence: ${evidenceRef}.`);
        }
      }
    }
  }

  const inactiveSiteMap = uniqueMap(institutionRegister.inactive_or_historical_sites ?? [], "site_code", "site_code", errors, "institutionRegister.inactive_or_historical_sites");
  for (const [index, site] of (institutionRegister.inactive_or_historical_sites ?? []).entries()) {
    if (!organizations.has(site.organization_code)) {
      pushError(errors, "UNKNOWN_INACTIVE_SITE_ORGANIZATION", `institutionRegister.inactive_or_historical_sites[${index}].organization_code`, `Unknown organization: ${site.organization_code}.`);
    }
    for (const evidenceRef of site.evidence_refs ?? []) {
      if (!evidence.has(evidenceRef)) {
        pushError(errors, "UNKNOWN_INACTIVE_SITE_EVIDENCE", `institutionRegister.inactive_or_historical_sites[${index}].evidence_refs`, `Unknown evidence reference: ${evidenceRef}.`);
      }
    }
    if (site.baseline_inclusion === "excluded_non_operational" && [...facilities.keys()].includes(site.site_code)) {
      pushError(errors, "INACTIVE_SITE_IN_OPERATIONAL_REGISTER", `institutionRegister.inactive_or_historical_sites[${index}].site_code`, "A historical/inactive site cannot be included in the operational hospital register.");
    }
  }

  const expectedServiceCodes = new Set(canonicalServices.keys());
  let assignmentCount = 0;
  let unknownPresenceCount = 0;
  let publishedAsOfferedCount = 0;
  let historicalProcedureDocumentedCount = 0;
  let activeAssignmentCount = 0;

  for (const [index, scope] of facilityScopeRegister.facility_assignments.entries()) {
    const path = `facilityScopeRegister.facility_assignments[${index}]`;
    const facility = facilities.get(scope.facility_code);
    if (!facility) {
      pushError(errors, "UNKNOWN_SCOPE_FACILITY", `${path}.facility_code`, `Unknown facility: ${scope.facility_code}.`);
      continue;
    }
    if (scope.organization_code !== facility.organization_code || scope.scope_role !== facility.hospital_scope_role) {
      pushError(errors, "FACILITY_SCOPE_BINDING_MISMATCH", path, "Facility scope organization and role must match the canonical institution register.");
    }

    const facilityClaimIds = new Set((facility.public_service_claims ?? []).map(claim => claim.claim_id));
    const serviceAssignments = uniqueMap(scope.service_assignments ?? [], "service_code", "service_code", errors, `${path}.service_assignments`);
    if (serviceAssignments.size !== expectedServiceCodes.size) {
      pushError(errors, "FACILITY_SERVICE_COUNT_MISMATCH", `${path}.service_assignments`, "Every hospital facility must have exactly one discovery assignment for every canonical service.");
    }

    for (const [serviceIndex, assignment] of (scope.service_assignments ?? []).entries()) {
      assignmentCount += 1;
      if (!expectedServiceCodes.has(assignment.service_code)) {
        pushError(errors, "UNKNOWN_FACILITY_SERVICE", `${path}.service_assignments[${serviceIndex}].service_code`, `Unknown canonical service: ${assignment.service_code}.`);
      }
      if (assignment.presence_state === "unknown") unknownPresenceCount += 1;
      if (assignment.presence_state === "published_as_offered") publishedAsOfferedCount += 1;
      if (assignment.presence_state === "historical_procedure_documented") historicalProcedureDocumentedCount += 1;
      if (assignment.activation_state === "active") activeAssignmentCount += 1;
      for (const evidenceRef of assignment.evidence_refs ?? []) {
        if (!evidence.has(evidenceRef)) {
          pushError(errors, "UNKNOWN_FACILITY_SERVICE_EVIDENCE", `${path}.service_assignments[${serviceIndex}].evidence_refs`, `Unknown site-service evidence: ${evidenceRef}.`);
        }
      }
      for (const claimRef of assignment.public_portfolio_claim_refs ?? []) {
        if (!facilityClaimIds.has(claimRef)) {
          pushError(errors, "UNKNOWN_FACILITY_PORTFOLIO_CLAIM", `${path}.service_assignments[${serviceIndex}].public_portfolio_claim_refs`, `Unknown public portfolio claim for this facility: ${claimRef}.`);
        }
      }
      if (assignment.presence_state === "published_as_offered" && !(assignment.public_portfolio_claim_refs ?? []).length) {
        pushError(errors, "MISSING_PUBLIC_PORTFOLIO_CLAIM", `${path}.service_assignments[${serviceIndex}]`, "A published-as-offered service must cite a facility-level public portfolio claim.");
      }
      if (assignment.presence_state === "unknown" && assignment.activation_state !== "blocked") {
        pushError(errors, "UNKNOWN_SERVICE_MUST_REMAIN_BLOCKED", `${path}.service_assignments[${serviceIndex}]`, "An unknown site-service presence must remain blocked.");
      }
      if (assignment.presence_state === "historical_procedure_documented" && (!(assignment.evidence_refs ?? []).length || assignment.activation_state !== "blocked" || assignment.discovery_state === "approved")) {
        pushError(errors, "HISTORICAL_PROCEDURE_IS_NOT_CURRENT_CONFIRMATION", `${path}.service_assignments[${serviceIndex}]`, "Historical procedure evidence is a lead only; it requires evidence, remains not approved, and cannot activate a service.");
      }
      if (assignment.presence_state === "published_as_offered" && (assignment.activation_state !== "blocked" || assignment.discovery_state === "approved")) {
        pushError(errors, "PUBLISHED_PORTFOLIO_IS_NOT_SITE_CONFIRMATION", `${path}.service_assignments[${serviceIndex}]`, "A public listing is not institutional confirmation; retain blocked/not-started state until site discovery validates it.");
      }
      if (assignment.presence_state === "confirmed_not_offered" && assignment.discovery_state !== "approved") {
        pushError(errors, "UNVERIFIED_ABSENCE_CLAIM", `${path}.service_assignments[${serviceIndex}]`, "A service cannot be marked as not offered without an approved discovery decision.");
      }
      if (["published_as_offered", "historical_procedure_documented", "confirmed_offered", "outsourced_or_shared"].includes(assignment.presence_state) && !(assignment.evidence_refs ?? []).length) {
        pushError(errors, "MISSING_SERVICE_PRESENCE_EVIDENCE", `${path}.service_assignments[${serviceIndex}]`, "A claimed or historically documented service presence/shared-delivery arrangement requires evidence.");
      }
      if (["confirmed_offered", "confirmed_not_offered", "outsourced_or_shared"].includes(assignment.presence_state) && assignment.discovery_state !== "approved") {
        pushError(errors, "CONFIRMED_PRESENCE_WITHOUT_DISCOVERY", `${path}.service_assignments[${serviceIndex}]`, "A confirmed presence/absence/shared arrangement requires approved institution-specific discovery.");
      }
      if (assignment.activation_state === "active" && (!["confirmed_offered", "outsourced_or_shared"].includes(assignment.presence_state) || assignment.discovery_state !== "approved" || !(assignment.evidence_refs ?? []).length)) {
        pushError(errors, "SITE_SERVICE_ACTIVATION_WITHOUT_APPROVAL", `${path}.service_assignments[${serviceIndex}]`, "A site-service assignment can activate only after institution-confirmed offer/shared delivery, approved discovery and evidence.");
      }
    }

    for (const serviceCode of expectedServiceCodes) {
      if (!serviceAssignments.has(serviceCode)) {
        pushError(errors, "MISSING_FACILITY_SERVICE", `${path}.service_assignments`, `Missing assignment for service ${serviceCode} at facility ${scope.facility_code}.`);
      }
    }
  }

  for (const facilityCode of facilities.keys()) {
    if (!facilityAssignments.has(facilityCode)) {
      pushError(errors, "MISSING_FACILITY_SCOPE", "facilityScopeRegister.facility_assignments", `Missing facility service scope for ${facilityCode}.`);
    }
  }

  if (facilityScopeRegister.assignment_count !== assignmentCount) {
    pushError(errors, "ASSIGNMENT_COUNT_MISMATCH", "facilityScopeRegister.assignment_count", "assignment_count must equal the number of facility-service assignments.");
  }

  return {
    valid: errors.length === 0,
    errors,
    organizationCount: organizations.size,
    hospitalCount: facilities.size,
    serviceCount: canonicalServices.size,
    assignmentCount,
    unknownPresenceCount,
    publishedAsOfferedCount,
    historicalProcedureDocumentedCount,
    activeAssignmentCount,
    relatedNonHospitalSiteCount: institutionRegister.related_non_hospital_sites?.length ?? 0,
    inactiveHistoricalSiteCount: inactiveSiteMap.size
  };
}

export function validateServiceDiscoveryWorkPackages(workPackageRegister, serviceRegister, validators, promptLibrary, serviceSpecificProfileRegister) {
  const errors = [];
  validateAgainst(validators.discoveryWorkPackageRegister, workPackageRegister, "Service discovery work-package register", errors, "workPackageRegister");
  if (!workPackageRegister || !Array.isArray(workPackageRegister.services)) {
    return { valid: false, errors };
  }

  const hasPromptLibrary = Boolean(promptLibrary && Array.isArray(promptLibrary.profiles));
  if (hasPromptLibrary) {
    validateAgainst(validators.discoveryPromptLibrary, promptLibrary, "Service discovery prompt library", errors, "promptLibrary");
  }
  const hasServiceSpecificProfileRegister = Boolean(
    serviceSpecificProfileRegister && Array.isArray(serviceSpecificProfileRegister.profiles)
  );
  if (hasServiceSpecificProfileRegister) {
    validateAgainst(
      validators.serviceSpecificDiscoveryProfileRegister,
      serviceSpecificProfileRegister,
      "Service-specific discovery profile register",
      errors,
      "serviceSpecificProfileRegister"
    );
  }

  if (workPackageRegister.total_services !== workPackageRegister.services.length) {
    pushError(errors, "COUNT_MISMATCH", "workPackageRegister.total_services", "total_services must equal services.length.");
  }

  const packageMap = uniqueMap(workPackageRegister.services, "service_code", "service_code", errors, "workPackageRegister.services");
  const sourceServices = new Map((serviceRegister?.services ?? []).map(service => [service.service_code, service]));
  const promptProfileMap = hasPromptLibrary
    ? uniqueMap(promptLibrary.profiles, "profile_id", "profile_id", errors, "promptLibrary.profiles")
    : new Map();
  const serviceSpecificProfileMap = hasServiceSpecificProfileRegister
    ? uniqueMap(serviceSpecificProfileRegister.profiles, "profile_id", "profile_id", errors, "serviceSpecificProfileRegister.profiles")
    : new Map();
  const serviceSpecificProfileByService = hasServiceSpecificProfileRegister
    ? new Map(serviceSpecificProfileRegister.profiles.map(profile => [profile.service_code, profile]))
    : new Map();
  const promptProfileByFamily = new Map();
  if (hasPromptLibrary) {
    for (const profile of promptLibrary.profiles) {
      if (promptProfileByFamily.has(profile.family_code)) {
        pushError(errors, "DUPLICATE_PROMPT_FAMILY", "promptLibrary.profiles", `More than one prompt profile for family ${profile.family_code}.`);
      }
      promptProfileByFamily.set(profile.family_code, profile);
    }
    const requiredFamilies = ["GOV", "PAT", "ACUTE", "MED", "SURG", "WC", "NA", "DIAG", "RX", "BLOOD", "WF", "LOG", "FIN", "QPS", "RE", "IT", "SUPPORT"];
    for (const family of requiredFamilies) {
      if (!promptProfileByFamily.has(family)) {
        pushError(errors, "MISSING_PROMPT_FAMILY", "promptLibrary.profiles", `Missing discovery prompt profile for family ${family}.`);
      }
    }
  }
  if (packageMap.size !== sourceServices.size) {
    pushError(errors, "SERVICE_COVERAGE_COUNT_MISMATCH", "workPackageRegister.services", "Every catalogue service must have exactly one discovery work package.");
  }
  const expectedCapabilityCount = hasServiceSpecificProfileRegister
    ? serviceSpecificProfileRegister.profiles.reduce((sum, profile) => sum + (profile.capabilities?.length ?? 0), 0)
    : 0;
  const expectedFormatCount = hasServiceSpecificProfileRegister
    ? serviceSpecificProfileRegister.profiles.reduce((sum, profile) => sum + (profile.candidate_document_formats?.length ?? 0), 0)
    : 0;
  if (hasServiceSpecificProfileRegister) {
    if (serviceSpecificProfileMap.size !== sourceServices.size || serviceSpecificProfileRegister.total_services !== sourceServices.size) {
      pushError(errors, "SERVICE_PROFILE_COVERAGE_COUNT_MISMATCH", "serviceSpecificProfileRegister.profiles", "Every catalogue service must have exactly one service-specific discovery profile.");
    }
    if (serviceSpecificProfileRegister.total_capability_hypotheses !== expectedCapabilityCount || serviceSpecificProfileRegister.total_candidate_formats !== expectedFormatCount) {
      pushError(errors, "SERVICE_PROFILE_TOTAL_MISMATCH", "serviceSpecificProfileRegister", "Capability and candidate format totals must match profile content.");
    }
  }

  for (const [index, item] of workPackageRegister.services.entries()) {
    const path = `workPackageRegister.services[${index}]`;
    validateAgainst(validators.discoveryWorkPackage, item, "Discovery work package", errors, path);
    const recordingPolicyRefs = item.recording_policy_refs ?? {};
    const expectedRecordingRefs = {
      universal_activity_protocol_ref: "config/service-operations/universal-service-activity-protocol.v1.json",
      activity_record_contract_ref: "contracts/service-operations/v1/universal-service-activity-record.schema.json",
      clinical_documentation_depth_standard_ref: "config/service-operations/clinical-documentation-depth-standard.v1.json",
      clinical_documentation_evidence_register_ref: "config/service-operations/clinical-documentation-evidence-register.v1.json"
    };
    for (const [field, expectedRef] of Object.entries(expectedRecordingRefs)) {
      if (recordingPolicyRefs[field] !== expectedRef) {
        pushError(errors, "SERVICE_RECORDING_POLICY_BINDING_MISMATCH", `${path}.recording_policy_refs.${field}`, `Every service package must bind the canonical recording policy reference: ${expectedRef}.`);
      }
    }
    if (recordingPolicyRefs.clinical_applicability_rule !== "Apply T0–T3 depth profiles only to clinical records and clinical activities; all non-clinical work uses the universal service activity contract without forcing a clinical note.") {
      pushError(errors, "SERVICE_CLINICAL_DEPTH_SCOPE_MISMATCH", `${path}.recording_policy_refs.clinical_applicability_rule`, "Clinical depth policy must apply only when the activity/record is clinical.");
    }
    const source = sourceServices.get(item.service_code);
    if (!source) {
      pushError(errors, "UNKNOWN_SERVICE", `${path}.service_code`, `Service is not in the canonical service register: ${item.service_code}.`);
      continue;
    }

    for (const field of ["family_code", "display_name", "primary_owner_context"]) {
      if (item[field] !== source[field]) {
        pushError(errors, "SERVICE_BINDING_MISMATCH", `${path}.${field}`, `Discovery package ${field} differs from the canonical service register.`);
      }
    }
    for (const field of ["workflow_template_refs", "worker_template_refs"]) {
      const actual = [...(item[field] ?? [])].sort();
      const expected = [...(source[field] ?? [])].sort();
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        pushError(errors, "SERVICE_BINDING_MISMATCH", `${path}.${field}`, `Discovery package ${field} differs from the canonical service register.`);
      }
    }

    const expectedProfile = hasPromptLibrary ? promptProfileByFamily.get(item.family_code) : undefined;
    const serviceSpecificProfile = serviceSpecificProfileByService.get(item.service_code);
    if (hasServiceSpecificProfileRegister && !serviceSpecificProfile) {
      pushError(errors, "MISSING_SERVICE_SPECIFIC_PROFILE", `${path}.service_task_profile_ref`, "A service-specific discovery profile is required.");
    } else if (serviceSpecificProfile) {
      validateAgainst(validators.serviceSpecificDiscoveryProfile, serviceSpecificProfile, "Service-specific discovery profile", errors, `serviceSpecificProfileRegister.profiles[serviceSpecificProfile]`);
      if (item.service_task_profile_ref !== serviceSpecificProfile.profile_id || item.family_code !== serviceSpecificProfile.family_code || item.display_name !== serviceSpecificProfile.display_name) {
        pushError(errors, "SERVICE_SPECIFIC_PROFILE_BINDING_MISMATCH", `${path}.service_task_profile_ref`, "Service discovery package must reference its exact canonical service-specific profile.");
      }
      const expectedCapabilities = [...(source.capability_codes ?? [])].sort();
      const actualCapabilities = [...(serviceSpecificProfile.capabilities ?? []).map(capability => capability.capability_code)].sort();
      if (JSON.stringify(expectedCapabilities) !== JSON.stringify(actualCapabilities)) {
        pushError(errors, "SERVICE_CAPABILITY_CATALOGUE_MISMATCH", `${path}.service_task_profile_ref`, "Service-specific profile capabilities must match the canonical service catalogue.");
      }
      const taskProfileMap = new Map((serviceSpecificProfile.capabilities ?? []).map(capability => [capability.prompt_id, capability]));
      const formatProfileMap = new Map((serviceSpecificProfile.candidate_document_formats ?? []).map(format => [format.format_ref, format]));
      const taskReviews = new Map((item.capability_task_review ?? []).map(review => [review.prompt_id, review]));
      const formatReviews = new Map((item.service_specific_format_review ?? []).map(review => [review.format_ref, review]));
      if (taskReviews.size !== taskProfileMap.size || [...taskProfileMap.keys()].some(id => !taskReviews.has(id))) {
        pushError(errors, "CAPABILITY_TASK_REVIEW_COVERAGE_MISMATCH", `${path}.capability_task_review`, "Every service-specific capability hypothesis must have exactly one review entry.");
      }
      if (formatReviews.size !== formatProfileMap.size || [...formatProfileMap.keys()].some(id => !formatReviews.has(id))) {
        pushError(errors, "CAPABILITY_FORMAT_REVIEW_COVERAGE_MISMATCH", `${path}.service_specific_format_review`, "Every capability-linked candidate format must have exactly one review entry.");
      }
      for (const [promptId, review] of taskReviews) {
        const expected = taskProfileMap.get(promptId);
        if (!expected || review.capability_code !== expected.capability_code) {
          pushError(errors, "CAPABILITY_TASK_BINDING_MISMATCH", `${path}.capability_task_review`, `Task review does not match profile prompt ${promptId}.`);
        }
      }
      for (const [formatRef, review] of formatReviews) {
        const expected = formatProfileMap.get(formatRef);
        if (!expected || review.capability_code !== expected.capability_code) {
          pushError(errors, "CAPABILITY_FORMAT_BINDING_MISMATCH", `${path}.service_specific_format_review`, `Format review does not match profile format ${formatRef}.`);
        }
      }
    }

    if (hasPromptLibrary && (!expectedProfile || item.discovery_prompt_profile_ref !== expectedProfile.profile_id || !promptProfileMap.has(item.discovery_prompt_profile_ref))) {
      pushError(errors, "PROMPT_PROFILE_BINDING_MISMATCH", `${path}.discovery_prompt_profile_ref`, "Discovery package must reference the canonical prompt profile for its service family.");
    } else if (hasPromptLibrary && expectedProfile) {
      const expectedTaskIds = new Set(expectedProfile.candidate_task_hypotheses.map(prompt => prompt.prompt_id));
      const actualTaskIds = new Set((item.task_hypothesis_review ?? []).map(review => review.prompt_id));
      for (const id of expectedTaskIds) {
        if (!actualTaskIds.has(id)) pushError(errors, "MISSING_TASK_HYPOTHESIS_REVIEW", `${path}.task_hypothesis_review`, `Missing review for candidate task ${id}.`);
      }
      for (const id of actualTaskIds) {
        if (!expectedTaskIds.has(id)) pushError(errors, "UNKNOWN_TASK_HYPOTHESIS", `${path}.task_hypothesis_review`, `Unknown candidate task hypothesis ${id}.`);
      }

      const expectedFormatIds = new Set(expectedProfile.candidate_document_formats.map(format => format.format_ref));
      const actualFormatIds = new Set((item.candidate_format_review ?? []).map(review => review.format_ref));
      for (const id of expectedFormatIds) {
        if (!actualFormatIds.has(id)) pushError(errors, "MISSING_FORMAT_REVIEW", `${path}.candidate_format_review`, `Missing review for candidate format ${id}.`);
      }
      for (const id of actualFormatIds) {
        if (!expectedFormatIds.has(id)) pushError(errors, "UNKNOWN_CANDIDATE_FORMAT", `${path}.candidate_format_review`, `Unknown candidate format ${id}.`);
      }
    }

    if (!Array.isArray(item.service_specific_questions) || item.service_specific_questions.length < 5) {
      pushError(errors, "SERVICE_DISCOVERY_QUESTIONS_MISSING", `${path}.service_specific_questions`, "Each service requires at least five service-specific discovery questions.");
    }

    requireExactCoverage(item.work_mode_inventory, "work_mode", requiredWorkModes, errors, `${path}.work_mode_inventory`);
    requireExactCoverage(item.process_domain_inventory, "domain_code", requiredProcessDomains, errors, `${path}.process_domain_inventory`);
    requireExactCoverage(item.artifact_inventory, "artifact_type", requiredArtifactTypes, errors, `${path}.artifact_inventory`);
    requireExactCoverage(item.observation_context_inventory, "context_code", requiredObservationContexts, errors, `${path}.observation_context_inventory`);
    requireExactCoverage(item.discovery_method_plan, "method", requiredDiscoveryMethods, errors, `${path}.discovery_method_plan`);

    validateNotApplicableEvidence(item.work_mode_inventory, errors, `${path}.work_mode_inventory`);
    validateNotApplicableEvidence(item.process_domain_inventory, errors, `${path}.process_domain_inventory`);
    validateNotApplicableEvidence(item.artifact_inventory, errors, `${path}.artifact_inventory`);

    if (item.readiness?.activation_state === "active") {
      const reviewArrays = [
        item.work_mode_inventory,
        item.process_domain_inventory,
        item.artifact_inventory,
        item.observation_context_inventory,
        item.discovery_method_plan
      ];
      if (reviewArrays.some(entries => entries.some(entry => !completeStates.has(entry.status)))) {
        pushError(errors, "ACTIVATION_DISCOVERY_GAP", `${path}.readiness`, "Every work mode, process domain, artifact type, observation context and discovery method must be approved or evidenced as not applicable before activation.");
      }
      if (item.status !== "approved" || item.evidence_review?.status !== "approved" || item.baseline_measurement?.status !== "approved" || item.approval_state !== "approved" || !(item.approval_refs ?? []).length || !(item.readiness?.activation_signoff_refs ?? []).length) {
        pushError(errors, "ACTIVATION_DISCOVERY_NOT_APPROVED", `${path}.readiness`, "Discovery, evidence review, baseline, approval and activation sign-off are mandatory.");
      }
      const unresolvedTaskHypotheses = (item.task_hypothesis_review ?? []).filter(review =>
        !["observed_confirmed", "documented_confirmed", "ruled_out_with_evidence"].includes(review.verification_state) ||
        !(review.evidence_refs ?? []).length ||
        (review.verification_state !== "ruled_out_with_evidence" && !(review.activity_refs ?? []).length) ||
        (review.verification_state === "ruled_out_with_evidence" && !review.rationale)
      );
      if (unresolvedTaskHypotheses.length) {
        pushError(errors, "ACTIVATION_TASK_HYPOTHESES_UNRESOLVED", `${path}.task_hypothesis_review`, "Every candidate task must be confirmed with an activity/evidence reference or explicitly ruled out with evidence and rationale.");
      }
      const unresolvedFormats = (item.candidate_format_review ?? []).filter(review =>
        review.verification_state === "unverified_candidate" ||
        !["found_blank_template", "found_in_use", "confirmed_not_used", "replaced_by_approved_system_form"].includes(review.verification_state) ||
        !(review.evidence_refs ?? []).length ||
        (review.verification_state !== "confirmed_not_used" && !(review.artifact_refs ?? []).length) ||
        (["confirmed_not_used", "replaced_by_approved_system_form"].includes(review.verification_state) && !review.rationale)
      );
      if (unresolvedFormats.length) {
        pushError(errors, "ACTIVATION_FORMAT_HYPOTHESES_UNRESOLVED", `${path}.candidate_format_review`, "Every candidate form/artifact must be located or explicitly ruled out/replaced with evidence and rationale.");
      }
      const unresolvedCapabilityTasks = (item.capability_task_review ?? []).filter(review =>
        !["observed_confirmed", "documented_confirmed", "ruled_out_with_evidence"].includes(review.verification_state) ||
        !(review.evidence_refs ?? []).length ||
        (review.verification_state !== "ruled_out_with_evidence" && !(review.activity_refs ?? []).length) ||
        (review.verification_state === "ruled_out_with_evidence" && !review.rationale)
      );
      if (unresolvedCapabilityTasks.length) {
        pushError(errors, "ACTIVATION_CAPABILITY_TASKS_UNRESOLVED", `${path}.capability_task_review`, "Every capability-derived task must be observed/documented with evidence or ruled out with evidence and rationale.");
      }
      const unresolvedServiceFormats = (item.service_specific_format_review ?? []).filter(review =>
        review.verification_state === "unverified_candidate" ||
        !(review.evidence_refs ?? []).length ||
        (review.verification_state !== "confirmed_not_used" && !(review.artifact_refs ?? []).length) ||
        (["confirmed_not_used", "replaced_by_approved_system_form"].includes(review.verification_state) && !review.rationale)
      );
      if (unresolvedServiceFormats.length) {
        pushError(errors, "ACTIVATION_SERVICE_FORMATS_UNRESOLVED", `${path}.service_specific_format_review`, "Every service-specific candidate format must be located or ruled out/replaced with evidence.");
      }
      if ((item.readiness?.blocking_gaps ?? []).length > 0 || item.readiness?.blocking_gap_count !== 0) {
        pushError(errors, "ACTIVATION_BLOCKING_GAPS", `${path}.readiness`, "Active discovery work package cannot retain blocking gaps.");
      }
    } else if (item.readiness?.activation_state === "blocked" && item.readiness?.blocking_gap_count === 0) {
      pushError(errors, "BLOCKER_COUNT_MISMATCH", `${path}.readiness.blocking_gap_count`, "A blocked package must declare at least one blocking gap.");
    }
  }

  for (const serviceCode of sourceServices.keys()) {
    if (!packageMap.has(serviceCode)) {
      pushError(errors, "MISSING_SERVICE_WORK_PACKAGE", "workPackageRegister.services", `Missing discovery package for service ${serviceCode}.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    serviceCount: packageMap.size,
    workPackagesNotStarted: workPackageRegister.services.filter(item => item.status === "not_started").length,
    activePackages: workPackageRegister.services.filter(item => item.readiness?.activation_state === "active").length,
    promptProfiles: promptProfileMap.size,
    serviceSpecificProfiles: serviceSpecificProfileMap.size,
    serviceCapabilityHypotheses: expectedCapabilityCount,
    serviceSpecificCandidateFormats: expectedFormatCount,
    taskHypothesisReviews: workPackageRegister.services.reduce((sum, item) => sum + (item.task_hypothesis_review?.length ?? 0), 0),
    candidateFormatReviews: workPackageRegister.services.reduce((sum, item) => sum + (item.candidate_format_review?.length ?? 0), 0)
  };
}

export function validateServiceDossier(dossier, validators) {
  const errors = [];
  validateAgainst(validators.dossier, dossier, "Service dossier", errors, "dossier");
  if (!dossier || typeof dossier !== "object") return { valid: false, errors };

  validateAgainst(validators.serviceDefinition, dossier.service_definition, "Service definition", errors, "dossier.service_definition");

  const serviceCode = dossier.service_code;
  const definedFacilityRefs = new Set(dossier.service_definition?.scope?.facility_refs ?? []);
  if (!definedFacilityRefs.has(dossier.facility_code)) {
    pushError(errors, "DOSSIER_FACILITY_NOT_IN_SERVICE_SCOPE", "dossier.facility_code", "The dossier facility_code must be listed in the service definition facility scope.");
  }
  for (const [index, observation] of (dossier.work_observations ?? []).entries()) {
    if (observation.organization_code !== dossier.organization_code) {
      pushError(errors, "OBSERVATION_ORGANIZATION_MISMATCH", `dossier.work_observations[${index}].organization_code`, "Work observation organization must match the service dossier organization.");
    }
    if (observation.facility_code !== dossier.facility_code) {
      pushError(errors, "OBSERVATION_FACILITY_MISMATCH", `dossier.work_observations[${index}].facility_code`, "Work observation facility must match the service dossier facility.");
    }
  }
  if (dossier.service_definition?.service_code !== serviceCode) {
    pushError(errors, "SERVICE_CODE_MISMATCH", "dossier.service_definition.service_code", "Service definition must match dossier.service_code.");
  }

  const decisionTables = Array.isArray(dossier.decision_tables) ? dossier.decision_tables : [];
  const activities = Array.isArray(dossier.activity_inventory) ? dossier.activity_inventory : [];
  const forms = Array.isArray(dossier.form_templates) ? dossier.form_templates : [];
  const rules = Array.isArray(dossier.rules) ? dossier.rules : [];
  const processes = Array.isArray(dossier.process_models) ? dossier.process_models : [];
  const evidence = Array.isArray(dossier.evidence_register) ? dossier.evidence_register : [];
  const observations = Array.isArray(dossier.work_observations) ? dossier.work_observations : [];
  const roles = Array.isArray(dossier.role_authority_matrices) ? dossier.role_authority_matrices : [];
  const fields = Array.isArray(dossier.field_registry) ? dossier.field_registry : [];

  const decisionTableMap = uniqueMap(decisionTables, "decision_table_id", "decision_table_id", errors, "dossier.decision_tables");
  const activityMap = uniqueMap(activities, "activity_id", "activity_id", errors, "dossier.activity_inventory");
  const formMap = uniqueMap(forms, "form_id", "form_id", errors, "dossier.form_templates");
  const ruleMap = uniqueMap(rules, "rule_id", "rule_id", errors, "dossier.rules");
  const processMap = uniqueMap(processes, "process_id", "process_id", errors, "dossier.process_models");
  const evidenceMap = uniqueMap(evidence, "evidence_id", "evidence_id", errors, "dossier.evidence_register");
  const observationMap = uniqueMap(observations, "observation_id", "observation_id", errors, "dossier.work_observations");
  const roleMap = uniqueMap(roles, "role_ref", "role_ref", errors, "dossier.role_authority_matrices");
  const fieldMap = uniqueMap(fields, "field_ref", "field_ref", errors, "dossier.field_registry");

  for (const [index, activity] of activities.entries()) {
    const path = `dossier.activity_inventory[${index}]`;
    validateAgainst(validators.activity, activity, "Activity inventory", errors, path);
    if (activity.service_code !== serviceCode) {
      pushError(errors, "SERVICE_CODE_MISMATCH", `${path}.service_code`, "Activity must belong to the dossier service.");
    }
    if (activity.process_id && !processMap.has(activity.process_id)) {
      pushError(errors, "UNKNOWN_PROCESS", `${path}.process_id`, `Unknown process model: ${activity.process_id}.`);
    }
    checkReferenceList(activity.forms_refs, formMap, errors, `${path}.forms_refs`, "form");
    checkReferenceList(activity.rule_refs, ruleMap, errors, `${path}.rule_refs`, "rule");
    checkReferenceList(activity.evidence_refs, evidenceMap, errors, `${path}.evidence_refs`, "evidence");
    checkReferenceList(activity.workflow_refs, new Set(dossier.service_definition?.workflow_refs ?? []), errors, `${path}.workflow_refs`, "workflow");
    checkReferenceList(activity.work_as_done?.observation_refs, observationMap, errors, `${path}.work_as_done.observation_refs`, "work observation");
    for (const [actorIndex, actor] of (activity.actors ?? []).entries()) {
      if (!roleMap.has(actor.role_ref)) {
        pushError(errors, "UNKNOWN_ROLE", `${path}.actors[${actorIndex}].role_ref`, `Unknown role: ${actor.role_ref}.`);
      }
    }
  }

  for (const [index, form] of forms.entries()) {
    const path = `dossier.form_templates[${index}]`;
    validateAgainst(validators.form, form, "Form template", errors, path);
    if (form.service_code !== serviceCode) {
      pushError(errors, "SERVICE_CODE_MISMATCH", `${path}.service_code`, "Form must belong to the dossier service.");
    }
    const fieldCodes = (form.fields ?? []).map(field => field.field_code);
    if (new Set(fieldCodes).size !== fieldCodes.length) {
      pushError(errors, "DUPLICATE_FORM_FIELD", `${path}.fields`, "Form field_code values must be unique.");
    }
    for (const [fieldIndex, field] of (form.fields ?? []).entries()) {
      if (field.source_authority_ref && !evidenceMap.has(field.source_authority_ref) && !field.data_element_ref) {
        pushError(errors, "UNTRACED_FORM_FIELD", `${path}.fields[${fieldIndex}]`, "A field source must link to evidence or a governed data element.");
      }
    }
  }

  for (const [index, rule] of rules.entries()) {
    const path = `dossier.rules[${index}]`;
    validateAgainst(validators.rule, rule, "Service rule", errors, path);
    if (rule.service_code !== serviceCode) {
      pushError(errors, "SERVICE_CODE_MISMATCH", `${path}.service_code`, "Rule must belong to the dossier service.");
    }
    if (!(rule.applicability?.service_codes ?? []).includes(serviceCode)) {
      pushError(errors, "RULE_SCOPE_MISMATCH", `${path}.applicability.service_codes`, "Rule applicability must explicitly include the dossier service.");
    }
    for (const fieldRef of collectConditionFields(rule.when)) {
      if (!fieldMap.has(fieldRef)) {
        pushError(errors, "UNDECLARED_RULE_FIELD", `${path}.when`, `Rule uses an undeclared field: ${fieldRef}.`);
      }
    }
    for (const [sourceIndex, source] of (rule.source_refs ?? []).entries()) {
      if (!evidenceMap.has(source.source_id)) {
        pushError(errors, "UNKNOWN_RULE_SOURCE", `${path}.source_refs[${sourceIndex}].source_id`, `Rule source is missing from evidence register: ${source.source_id}.`);
      }
    }
    for (const [approvalIndex, approval] of (rule.approvals ?? []).entries()) {
      if (!roleMap.has(approval.approval_role_ref)) {
        pushError(errors, "UNKNOWN_APPROVAL_ROLE", `${path}.approvals[${approvalIndex}]`, `Unknown approval role: ${approval.approval_role_ref}.`);
      }
    }
  }


  for (const [index, table] of decisionTables.entries()) {
    const path = `dossier.decision_tables[${index}]`;
    validateAgainst(validators.decisionTable, table, "Decision table", errors, path);
    if (table.service_code !== serviceCode) {
      pushError(errors, "SERVICE_CODE_MISMATCH", `${path}.service_code`, "Decision table must belong to the dossier service.");
    }
    if (!roleMap.has(table.decision_owner_role_ref)) {
      pushError(errors, "UNKNOWN_DECISION_OWNER", `${path}.decision_owner_role_ref`, `Unknown decision owner role: ${table.decision_owner_role_ref}.`);
    }

    const inputMap = uniqueMap(table.inputs ?? [], "input_id", "input_id", errors, `${path}.inputs`);
    const outputMap = uniqueMap(table.outputs ?? [], "output_id", "output_id", errors, `${path}.outputs`);
    uniqueMap(table.rules ?? [], "rule_id", "rule_id", errors, `${path}.rules`);

    for (const [inputIndex, input] of (table.inputs ?? []).entries()) {
      if (!fieldMap.has(input.field_ref)) {
        pushError(errors, "UNDECLARED_DECISION_INPUT_FIELD", `${path}.inputs[${inputIndex}].field_ref`, `Decision input uses an undeclared field: ${input.field_ref}.`);
      }
    }
    for (const [outputIndex, output] of (table.outputs ?? []).entries()) {
      for (const [roleIndex, roleRef] of (output.human_gate_role_refs ?? []).entries()) {
        if (!roleMap.has(roleRef)) {
          pushError(errors, "UNKNOWN_DECISION_GATE_ROLE", `${path}.outputs[${outputIndex}].human_gate_role_refs[${roleIndex}]`, `Unknown human-gate role: ${roleRef}.`);
        }
      }
      if (output.action_class === "prohibited_autonomous_action" && output.human_gate_required !== true) {
        pushError(errors, "PROHIBITED_AUTONOMOUS_DECISION", `${path}.outputs[${outputIndex}]`, "Prohibited autonomous actions must require a human gate and must not be auto-executed.");
      }
    }

    checkReferenceList(table.default_output_refs, outputMap, errors, `${path}.default_output_refs`, "decision output");
    for (const [rowIndex, row] of (table.rules ?? []).entries()) {
      if (!outputMap.has(row.output_ref)) {
        pushError(errors, "UNKNOWN_DECISION_OUTPUT", `${path}.rules[${rowIndex}].output_ref`, `Unknown output reference: ${row.output_ref}.`);
      }
      const seenInputIds = new Set();
      for (const [entryIndex, entry] of (row.input_entries ?? []).entries()) {
        if (!inputMap.has(entry.input_id)) {
          pushError(errors, "UNKNOWN_DECISION_INPUT", `${path}.rules[${rowIndex}].input_entries[${entryIndex}].input_id`, `Unknown input reference: ${entry.input_id}.`);
        }
        if (seenInputIds.has(entry.input_id)) {
          pushError(errors, "DUPLICATE_DECISION_INPUT", `${path}.rules[${rowIndex}].input_entries[${entryIndex}].input_id`, "A decision row may contain only one entry per input.");
        }
        seenInputIds.add(entry.input_id);
      }
      if (table.hit_policy === "UNIQUE" && !Number.isInteger(row.priority)) {
        pushError(errors, "DECISION_PRIORITY_REQUIRED", `${path}.rules[${rowIndex}].priority`, "Unique decision table rows require explicit deterministic priority metadata.");
      }
    }
    for (const [testIndex, testCase] of (table.test_cases ?? []).entries()) {
      if (!outputMap.has(testCase.expected_output_ref)) {
        pushError(errors, "UNKNOWN_DECISION_TEST_OUTPUT", `${path}.test_cases[${testIndex}].expected_output_ref`, "Decision test expected output must exist.");
      }
      for (const inputId of Object.keys(testCase.input_values ?? {})) {
        if (!inputMap.has(inputId)) {
          pushError(errors, "UNKNOWN_DECISION_TEST_INPUT", `${path}.test_cases[${testIndex}].input_values`, `Decision test uses unknown input: ${inputId}.`);
        }
      }
    }
    for (const [sourceIndex, source] of (table.source_refs ?? []).entries()) {
      if (!evidenceMap.has(source.source_id)) {
        pushError(errors, "UNKNOWN_DECISION_SOURCE", `${path}.source_refs[${sourceIndex}].source_id`, `Decision table source is missing from evidence register: ${source.source_id}.`);
      }
    }
  }

  for (const [index, process] of processes.entries()) {
    const path = `dossier.process_models[${index}]`;
    validateAgainst(validators.process, process, "Process model", errors, path);
    if (process.service_code !== serviceCode) {
      pushError(errors, "SERVICE_CODE_MISMATCH", `${path}.service_code`, "Process model must belong to the dossier service.");
    }
    const states = new Set(process.states ?? []);
    for (const [transitionIndex, transition] of (process.transitions ?? []).entries()) {
      if (!states.has(transition.from_state) || !states.has(transition.to_state)) {
        pushError(errors, "UNKNOWN_PROCESS_STATE", `${path}.transitions[${transitionIndex}]`, "Every transition endpoint must be declared in process.states.");
      }
      if (!roleMap.has(transition.actor_role_ref)) {
        pushError(errors, "UNKNOWN_PROCESS_ROLE", `${path}.transitions[${transitionIndex}].actor_role_ref`, `Unknown transition role: ${transition.actor_role_ref}.`);
      }
    }
    for (const terminal of process.terminal_states ?? []) {
      if (!states.has(terminal)) {
        pushError(errors, "UNKNOWN_TERMINAL_STATE", `${path}.terminal_states`, `Terminal state is not declared: ${terminal}.`);
      }
    }
    for (const [handoffIndex, handoff] of (process.handoffs ?? []).entries()) {
      if (!roleMap.has(handoff.from_role_ref) || !roleMap.has(handoff.to_role_ref)) {
        pushError(errors, "UNKNOWN_HANDOFF_ROLE", `${path}.handoffs[${handoffIndex}]`, "Handoff sender and recipient must be declared roles.");
      }
    }
  }

  for (const [index, source] of evidence.entries()) {
    validateAgainst(validators.evidence, source, "Evidence source", errors, `dossier.evidence_register[${index}]`);
  }
  for (const [index, observation] of observations.entries()) {
    validateAgainst(validators.observation, observation, "Work observation", errors, `dossier.work_observations[${index}]`);
    if (observation.service_code !== serviceCode) {
      pushError(errors, "SERVICE_CODE_MISMATCH", `dossier.work_observations[${index}].service_code`, "Observation must belong to the dossier service.");
    }
  }
  for (const [index, role] of roles.entries()) {
    validateAgainst(validators.role, role, "Role authority", errors, `dossier.role_authority_matrices[${index}]`);
    if (role.service_code !== serviceCode) {
      pushError(errors, "SERVICE_CODE_MISMATCH", `dossier.role_authority_matrices[${index}].service_code`, "Role matrix must belong to the dossier service.");
    }
  }

  for (const [index, role] of (dossier.service_definition?.accountability?.process_owner_role_refs ?? []).entries()) {
    if (!roleMap.has(role)) {
      pushError(errors, "UNKNOWN_SERVICE_OWNER_ROLE", `dossier.service_definition.accountability.process_owner_role_refs[${index}]`, `Unknown process owner role: ${role}.`);
    }
  }

  if (dossier.activation?.state === "active") {
    const coverage = dossier.discovery_coverage ?? {};
    for (const key of requiredCoverage) {
      if (!completeStates.has(coverage[key])) {
        pushError(errors, "ACTIVATION_COVERAGE_GAP", `dossier.discovery_coverage.${key}`, "Every required discovery domain must be approved or explicitly not applicable with evidence before activation.");
      }
    }
    if (dossier.service_definition?.status !== "active" || dossier.service_definition?.governance?.approval_status !== "approved") {
      pushError(errors, "SERVICE_NOT_APPROVED", "dossier.service_definition", "Active service requires an approved active service definition.");
    }
    if (activities.length === 0 || activities.some(activity => activity.status !== "approved" || activity.work_as_done?.discovery_status !== "approved" || !(activity.work_as_done?.observation_refs ?? []).length)) {
      pushError(errors, "ACTIVITY_DISCOVERY_INCOMPLETE", "dossier.activity_inventory", "Every activity must be observed, triangulated, approved and linked to observation evidence before activation.");
    }
    if (forms.length === 0 || forms.some(form => form.status !== "approved" || form.governance?.approval_status !== "approved")) {
      pushError(errors, "FORM_APPROVAL_INCOMPLETE", "dossier.form_templates", "Every operational form/record template must be approved before activation.");
    }
    if (decisionTables.length === 0 || decisionTables.some(table => table.status !== "active" || !(table.governance?.approval_refs ?? []).length || (table.test_cases ?? []).some(testCase => testCase.passed !== true || !testCase.evidence_ref) || (table.source_refs ?? []).some(source => !["binding_applicable", "institution_approved"].includes(source.authority_status)))) {
      pushError(errors, "DECISION_TABLE_GOVERNANCE_INCOMPLETE", "dossier.decision_tables", "Active decision tables require approved sources, passed tests and institutional approvals.");
    }
    if (rules.length === 0 || rules.some(rule =>
      rule.lifecycle?.status !== "active" ||
      (rule.approvals ?? []).some(approval => approval.status !== "approved") ||
      (rule.test_cases ?? []).some(testCase => testCase.passed !== true || !testCase.evidence_ref) ||
      (rule.source_refs ?? []).some(source => !["binding_applicable", "institution_approved"].includes(source.authority_status))
    )) {
      pushError(errors, "RULE_GOVERNANCE_INCOMPLETE", "dossier.rules", "Active rules require approved authorities, completed tests and human approvals.");
    }
    if (processes.length === 0 || processes.some(process => process.governance?.status !== "active" || !process.governance?.approval_refs?.length)) {
      pushError(errors, "PROCESS_APPROVAL_INCOMPLETE", "dossier.process_models", "Every executable process model must be approved and active.");
    }
    if (observations.length === 0 || observations.some(item => item.evidence_status !== "approved")) {
      pushError(errors, "OBSERVATION_EVIDENCE_INCOMPLETE", "dossier.work_observations", "Approved work-as-done observation evidence is required for all activities before activation.");
    }
    if (roles.length === 0 || roles.some(role => role.approval_state !== "approved" || !role.approval_refs?.length)) {
      pushError(errors, "ROLE_GOVERNANCE_INCOMPLETE", "dossier.role_authority_matrices", "Role authority matrices must be institutionally approved.");
    }
    const criticalGaps = (dossier.unresolved_gaps ?? []).filter(gap =>
      ["critical", "high"].includes(gap.severity) && !["resolved", "accepted_by_authority"].includes(gap.resolution_status)
    );
    if (criticalGaps.length) {
      pushError(errors, "UNRESOLVED_CRITICAL_GAPS", "dossier.unresolved_gaps", "Critical/high gaps must be resolved or explicitly accepted by an authorized owner before activation.");
    }
    if (!(dossier.activation?.authorized_signoff_refs ?? []).length) {
      pushError(errors, "MISSING_ACTIVATION_SIGNOFF", "dossier.activation.authorized_signoff_refs", "Institutional sign-off evidence is required.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    counts: {
      decisionTables: decisionTableMap.size,
      activities: activityMap.size,
      forms: formMap.size,
      rules: ruleMap.size,
      processes: processMap.size,
      evidenceSources: evidenceMap.size,
      observations: observationMap.size,
      roles: roleMap.size,
      declaredFields: fieldMap.size
    }
  };
}

export function assertValidServiceDossier(dossier, validators) {
  const result = validateServiceDossier(dossier, validators);
  if (!result.valid) {
    const summary = result.errors.map(error => `${error.code} at ${error.path}: ${error.message}`).join("\n");
    throw new Error(`MEDFLOW service dossier validation failed:\n${summary}`);
  }
  return result;
}
