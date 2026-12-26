import { randomUUID } from "node:crypto";
import { extractBearerToken } from "../infrastructure/identity/oidc-access-token.js";
import { resolveAuthorizationContext } from "../infrastructure/identity/resolve-authorization-context.js";
import { createPatient, createEncounter, listPatients, listEncounters, updateEncounter } from "../patient-administration/repository.js";
import {
  listPatientCareTeamAssignments, createPatientCareTeamAssignment,
  approvePatientCareTeamAssignment, endPatientCareTeamAssignment
} from "../patient-administration/care-team-repository.js";
import {
  assertPatientCareTeamAssignmentCreate, assertCareTeamExpectedVersion,
  assertPatientCareTeamEnd
} from "../patient-administration/care-team-contracts.js";
import { listBeds, changeBedAssignment } from "../patient-administration/bed-management-repository.js";
import { assertPersistedIntakeImport } from "../intake/persisted-intake-contract.js";
import { createPersistedIntakeImport, getPersistedIntakeImport, reviewPersistedIntakeCandidate } from "../intake/persisted-intake-repository.js";
import { createIdentityMatchCase, listIdentityMatchCases, getIdentityMatchCase, adjudicateIdentityMatchCase } from "../patient-administration/identity-reconciliation-repository.js";
import {
  startWorkflowForEncounter, startWorkflowForMaintenanceRequest, startWorkflowForSupplyRequisition,
  listWorkflowTasks, getWorkflowInstance,
  claimWorkflowTask, transitionWorkflowTask, advanceWorkflowStage,
  createWorkflowTaskHandoff, listWorkflowHandoffs, respondWorkflowHandoff,
  cancelWorkflowHandoff
} from "../workflow/workflow-repository.js";
import {
  createClinicalDocument, getClinicalDocument, reviseClinicalDocument,
  submitClinicalDocument, reviewClinicalDocument, signClinicalDocument,
  amendClinicalDocument
} from "../clinical-documentation/clinical-document-repository.js";
import {
  listClinicalDocumentConfigurations, getClinicalDocumentConfiguration,
  createClinicalDocumentConfiguration, reviseClinicalDocumentConfiguration,
  approveClinicalDocumentConfiguration, activateClinicalDocumentConfiguration
} from "../clinical-documentation/clinical-configuration-repository.js";
import {
  listClinicalAuthoritySources,getClinicalAuthoritySource,createClinicalAuthoritySource,
  reviseClinicalAuthoritySource,verifyClinicalAuthoritySource,activateClinicalAuthoritySource,
  suspendClinicalAuthoritySource
} from "../clinical-documentation/clinical-authority-source-repository.js";
import {
  validateInstitutionProfileCommand, listInstitutionProfiles, getInstitutionProfile,
  createInstitutionProfile, createInstitutionProfileRevision,
  approveInstitutionProfile, activateInstitutionProfile
} from "../institutional-bootstrap/profile-registry-repository.js";
import { runInstitutionalCommissioningPreflight } from "../commissioning/preflight-repository.js";
import { assertAggregateImport, assertAlertReview } from "../piset/contracts.js";
import { createPisetAggregateImport, getPisetOverview, listPisetAlerts, listPisetSources, reviewPisetAlert } from "../piset/repository.js";
import {
  createMaintenanceAsset, listMaintenanceAssets, createMaintenanceRequest,
  listMaintenanceRequests, verifyMaintenanceRequest
} from "../operations/maintenance-repository.js";
import {
  createSupplyCatalogItem, listSupplyCatalogItems, createSupplyRequisition,
  listSupplyRequisitions, decideSupplyRequisition
} from "../operations/supply-requisition-repository.js";
import {listHospitalServices,createHospitalService,approveHospitalService,activateHospitalService,listMyWorkforceAssignments,listWorkforceAssignments,createWorkforceAssignment,approveWorkforceAssignment,suspendWorkforceAssignment} from "../workforce/repository.js";
import { getWorkforceOperationalProjection } from "../workforce/projection-repository.js";
import {assertCreateHospitalService,assertCreateWorkforceAssignment,assertExpectedVersion,assertWorkforceSuspension,assertServiceSelectorScope} from "../workforce/contracts.js";
import {listWorkforceLifecycleProfiles,listWorkforceAccessBlocks,reviewWorkforceLifecycleProfile,reinstateWorkforceAccess} from "../workforce/scim-repository.js";

const PURPOSE_CODES = new Set(["treatment", "payment", "operations", "quality", "research"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function sendJson(res, status, traceId, data) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-correlation-id": traceId
  });
  res.end(JSON.stringify({ api_version: "v1", trace_id: traceId, data }));
}

function sendError(res, status, traceId, code, message) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-correlation-id": traceId
  });
  res.end(JSON.stringify({
    api_version: "v1", trace_id: traceId,
    error: { code, message }
  }));
}

async function readJsonBody(req, { maxBytes = 8192 } = {}) {
  if (!/^application\/json(?:\s*;|$)/i.test(String(req.headers["content-type"] || ""))) {
    const error = new Error("Content-Type application/json is required");
    error.status = 415;
    error.code = "UNSUPPORTED_MEDIA_TYPE";
    throw error;
  }
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > maxBytes) {
      const error = new Error("Payload too large");
      error.status = 413;
      error.code = "PAYLOAD_TOO_LARGE";
      throw error;
    }
  }
  try {
    const value = JSON.parse(raw || "{}");
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("Expected object");
    return value;
  } catch {
    const error = new Error("Invalid JSON object");
    error.status = 400;
    error.code = "INVALID_JSON";
    throw error;
  }
}

function assertExactKeys(value, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      const error = new Error(`Unsupported field: ${key}`);
      error.status = 400;
      error.code = "UNKNOWN_FIELD";
      throw error;
    }
  }
}

function requestContextHeaders(req) {
  const tenantId = req.headers["x-medflow-tenant-id"];
  const facilityId = req.headers["x-medflow-facility-id"];
  const purposeCode = req.headers["x-medflow-purpose"];
  const serviceId = req.headers["x-medflow-service-id"];
  if (serviceId !== undefined && (typeof serviceId !== "string" || !UUID_PATTERN.test(serviceId))) { const error = new Error("x-medflow-service-id must be a UUID selector"); error.status=400; error.code="INVALID_SERVICE_CONTEXT"; throw error; }
  if (
    typeof tenantId !== "string" || !UUID_PATTERN.test(tenantId) ||
    typeof facilityId !== "string" || !UUID_PATTERN.test(facilityId) ||
    typeof purposeCode !== "string" || !PURPOSE_CODES.has(purposeCode)
  ) {
    const error = new Error("Institution, facility and purpose headers are required");
    error.status = 400;
    error.code = "INVALID_REQUEST_CONTEXT";
    throw error;
  }
  return { tenantId:tenantId.toLowerCase(), facilityId:facilityId.toLowerCase(), purposeCode, serviceId:serviceId ? serviceId.toLowerCase() : null };
}

export function createCoreV1Handler({ pool, verifyAccessToken, identityKeyring = null, verifyClinicalAttestation = null }) {
  return async function handleCoreV1(req, res, url) {
    if (!url.pathname.startsWith("/core/v1")) return false;
    const incomingTraceId = req.headers["x-correlation-id"];
    const traceId = typeof incomingTraceId === "string" && UUID_PATTERN.test(incomingTraceId)
      ? incomingTraceId : randomUUID();

    if (req.method === "GET" && url.pathname === "/core/v1/health") {
      if (!pool) return sendError(res, 503, traceId, "DATABASE_NOT_CONFIGURED", "Core persistence is not configured"), true;
      try {
        await pool.query("SELECT 1");
        sendJson(res, 200, traceId, { status: "ok", persistence: "postgresql" });
      } catch {
        sendError(res, 503, traceId, "DATABASE_UNAVAILABLE", "Core persistence is unavailable");
      }
      return true;
    }

    if (!pool || !verifyAccessToken) {
      sendError(res, 503, traceId, "CORE_NOT_CONFIGURED", "Institutional identity and PostgreSQL are not configured");
      return true;
    }

    const encounterPath = url.pathname.startsWith("/core/v1/encounters/")
      ? url.pathname.slice("/core/v1/encounters/".length)
      : "";
    const encounterIdMatch = req.method === "PATCH" && /^[0-9a-f-]{36}$/i.test(encounterPath)
      ? [null, encounterPath]
      : null;
    const patientCareTeamListMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/patients\/([0-9a-f-]{36})\/care-team$/i)
      : null;
    const patientCareTeamCreateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/patients\/([0-9a-f-]{36})\/care-team$/i)
      : null;
    const patientCareTeamApproveMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/patient-care-team\/([0-9a-f-]{36})\/approve$/i)
      : null;
    const patientCareTeamEndMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/patient-care-team\/([0-9a-f-]{36})\/end$/i)
      : null;
    const intakeImportMatch = url.pathname.match(/^\/core\/v1\/intake-imports\/([0-9a-f-]{36})$/i);
    const intakeCandidateReviewMatch = url.pathname.match(/^\/core\/v1\/intake-imports\/([0-9a-f-]{36})\/fields\/([a-z]+)$/i);
    const bedAssignmentParts = url.pathname.split("/");
    const bedAssignmentMatch = req.method === "POST" && bedAssignmentParts.length === 6
      && bedAssignmentParts[1] === "core" && bedAssignmentParts[2] === "v1"
      && bedAssignmentParts[3] === "encounters" && UUID_PATTERN.test(bedAssignmentParts[4])
      && bedAssignmentParts[5] === "bed-assignment"
      ? [null, bedAssignmentParts[4]] : null;
    const identityDetailMatch = req.method === "GET"
      ? url.pathname.match(new RegExp("^/core/v1/identity-cases/([0-9a-f-]{36})$", "i"))
      : null;
    const identityCandidateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/patients\/([0-9a-f-]{36})\/identity-cases$/i)
      : null;
    const identityDecisionMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/identity-cases\/([0-9a-f-]{36})\/decision$/i)
      : null;
    const workflowInstanceMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/workflows\/([0-9a-f-]{36})$/i)
      : null;
    const workflowStageAdvanceMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/workflows\/([0-9a-f-]{36})\/advance$/i)
      : null;
    const workflowStartMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/encounters\/([0-9a-f-]{36})\/workflows$/i)
      : null;
    const workflowTaskClaimMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/tasks\/([0-9a-f-]{36})\/claim$/i)
      : null;
    const workflowTaskEscalationMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/tasks\/([0-9a-f-]{36})\/escalations$/i)
      : null;
    const workflowTaskUpdateMatch = req.method === "PATCH"
      ? url.pathname.match(/^\/core\/v1\/tasks\/([0-9a-f-]{36})$/i)
      : null;
    const workflowTaskHandoffCreateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/tasks\/([0-9a-f-]{36})\/handoffs$/i)
      : null;
    const workflowHandoffRespondMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/handoffs\/([0-9a-f-]{36})\/respond$/i)
      : null;
    const workflowHandoffCancelMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/handoffs\/([0-9a-f-]{36})\/cancel$/i)
      : null;
    const institutionProfileDetailMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/institution-profiles\/([0-9a-f-]{36})$/i)
      : null;
    const institutionProfileRevisionMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/institution-profiles\/([0-9a-f-]{36})\/revisions$/i)
      : null;
    const institutionProfileApproveMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/institution-profiles\/([0-9a-f-]{36})\/approve$/i)
      : null;
    const institutionProfileActivateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/institution-profiles\/([0-9a-f-]{36})\/activate$/i)
      : null;
    const clinicalAuthoritySourceDetailMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/clinical-authority-sources\/([0-9a-f-]{36})$/i)
      : null;
    const clinicalAuthoritySourceRevisionMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-authority-sources\/([0-9a-f-]{36})\/revisions$/i)
      : null;
    const clinicalAuthoritySourceVerifyMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-authority-sources\/([0-9a-f-]{36})\/verify$/i)
      : null;
    const clinicalAuthoritySourceActivateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-authority-sources\/([0-9a-f-]{36})\/activate$/i)
      : null;
    const clinicalAuthoritySourceSuspendMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-authority-sources\/([0-9a-f-]{36})\/suspend$/i)
      : null;
    const clinicalConfigurationDetailMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/clinical-document-configurations\/([0-9a-f-]{36})$/i)
      : null;
    const clinicalConfigurationRevisionMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-document-configurations\/([0-9a-f-]{36})\/revisions$/i)
      : null;
    const clinicalConfigurationApproveMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-document-configurations\/([0-9a-f-]{36})\/approve$/i)
      : null;
    const clinicalConfigurationActivateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-document-configurations\/([0-9a-f-]{36})\/activate$/i)
      : null;
    const clinicalDocumentMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/clinical-documents\/([0-9a-f-]{36})$/i)
      : null;
    const clinicalDocumentCreateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/encounters\/([0-9a-f-]{36})\/clinical-documents$/i)
      : null;
    const clinicalDocumentRevisionMatch = req.method === "PATCH"
      ? url.pathname.match(/^\/core\/v1\/clinical-documents\/([0-9a-f-]{36})$/i)
      : null;
    const clinicalDocumentSubmitMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-documents\/([0-9a-f-]{36})\/submit$/i)
      : null;
    const clinicalDocumentReviewMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-documents\/([0-9a-f-]{36})\/review$/i)
      : null;
    const clinicalDocumentSignMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-documents\/([0-9a-f-]{36})\/sign$/i)
      : null;
    const clinicalDocumentAmendMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-documents\/([0-9a-f-]{36})\/amend$/i)
      : null;
    const pisetAlertReviewMatch = req.method === "POST"
      ? url.pathname.match(new RegExp("^/core/v1/piset/alerts/([0-9a-f-]{36})/reviews$","i"))
      : null;
    const maintenanceWorkflowStartMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/maintenance-requests\/([0-9a-f-]{36})\/workflow$/i)
      : null;
    const maintenanceRequestVerifyMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/maintenance-requests\/([0-9a-f-]{36})\/verify$/i)
      : null;
    const supplyWorkflowStartMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/supply-requisitions\/([0-9a-f-]{36})\/workflow$/i)
      : null;
    const supplyRequisitionDecisionMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/supply-requisitions\/([0-9a-f-]{36})\/decision$/i)
      : null;
    const serviceApproveMatch = req.method === "POST" ? url.pathname.match(new RegExp("^/core/v1/services/([0-9a-f-]{36})/approve$","i")) : null;
    const serviceActivateMatch = req.method === "POST" ? url.pathname.match(new RegExp("^/core/v1/services/([0-9a-f-]{36})/activate$","i")) : null;
    const workforceAssignmentApproveMatch = req.method === "POST" ? url.pathname.match(new RegExp("^/core/v1/workforce/assignments/([0-9a-f-]{36})/approve$","i")) : null;
    const workforceAssignmentSuspendMatch = req.method === "POST" ? url.pathname.match(new RegExp("^/core/v1/workforce/assignments/([0-9a-f-]{36})/suspend$","i")) : null;
    const workforceLifecycleProfileReviewMatch = req.method === "POST" ? url.pathname.match(new RegExp("^/core/v1/workforce/lifecycle-profiles/([0-9a-f-]{36})/review$","i")) : null;
    const workforceAccessBlockReinstateMatch = req.method === "POST" ? url.pathname.match(new RegExp("^/core/v1/workforce/access-blocks/([0-9a-f-]{36})/reinstate$","i")) : null;
    const route = req.method === "GET" && url.pathname === "/core/v1/supply-catalog-items" ? "operations.supply.catalog.read"
      : req.method === "POST" && url.pathname === "/core/v1/supply-catalog-items" ? "operations.supply.catalog.create"
      : req.method === "GET" && url.pathname === "/core/v1/supply-requisitions" ? "operations.supply.requisition.read"
      : req.method === "POST" && url.pathname === "/core/v1/supply-requisitions" ? "operations.supply.requisition.create"
      : supplyWorkflowStartMatch ? "workflow.instance.start"
      : supplyRequisitionDecisionMatch ? "operations.supply.requisition.decide"
      : req.method === "GET" && url.pathname === "/core/v1/services" ? "organization.services.read"
      : req.method === "POST" && url.pathname === "/core/v1/services" ? "organization.services.create"
      : serviceApproveMatch ? "organization.services.approve"
      : serviceActivateMatch ? "organization.services.activate"
      : req.method === "GET" && url.pathname === "/core/v1/workforce/me" ? "workforce.self.read"
      : req.method === "GET" && url.pathname === "/core/v1/workforce/assignments" ? "workforce.assignment.read"
      : req.method === "GET" && url.pathname === "/core/v1/workforce/projection" ? "workforce.assignment.read"
      : req.method === "POST" && url.pathname === "/core/v1/workforce/assignments" ? "workforce.assignment.create"
      : workforceAssignmentApproveMatch ? "workforce.assignment.approve"
      : workforceAssignmentSuspendMatch ? "workforce.assignment.suspend"
      : req.method === "GET" && url.pathname === "/core/v1/workforce/lifecycle-profiles" ? "workforce.lifecycle.read"
      : req.method === "GET" && url.pathname === "/core/v1/workforce/access-blocks" ? "workforce.lifecycle.read"
      : workforceLifecycleProfileReviewMatch ? "workforce.lifecycle.review"
      : workforceAccessBlockReinstateMatch ? "workforce.lifecycle.reinstate"
      : req.method === "GET" && url.pathname === "/core/v1/maintenance-assets" ? "operations.maintenance.asset.read"
      : req.method === "POST" && url.pathname === "/core/v1/maintenance-assets" ? "operations.maintenance.asset.create"
      : req.method === "GET" && url.pathname === "/core/v1/maintenance-requests" ? "operations.maintenance.request.read"
      : req.method === "POST" && url.pathname === "/core/v1/maintenance-requests" ? "operations.maintenance.request.create"
      : maintenanceWorkflowStartMatch ? "workflow.instance.start"
      : maintenanceRequestVerifyMatch ? "operations.maintenance.request.verify"
      : patientCareTeamListMatch ? "patient.care_team.read"
      : patientCareTeamCreateMatch ? "patient.care_team.assign"
      : patientCareTeamApproveMatch ? "patient.care_team.approve"
      : patientCareTeamEndMatch ? "patient.care_team.end"
      : req.method === "GET" && url.pathname === "/core/v1/patients" ? "patient.read"
      : req.method === "POST" && url.pathname === "/core/v1/patients" ? "patient.create"
      : req.method === "GET" && url.pathname === "/core/v1/encounters" ? "encounter.read"
      : req.method === "POST" && url.pathname === "/core/v1/encounters" ? "encounter.create"
      : req.method === "GET" && url.pathname === "/core/v1/beds" ? "bed.read"
      : req.method === "POST" && url.pathname === "/core/v1/intake-imports" ? "capture.import.create"
      : req.method === "GET" && intakeImportMatch ? "capture.import.read"
      : req.method === "PATCH" && intakeCandidateReviewMatch ? "capture.import.review"
      : identityDetailMatch ? "patient.identity.adjudicate"
      : req.method === "GET" && url.pathname === "/core/v1/identity-cases" ? "patient.identity.adjudicate"
      : identityCandidateMatch ? "patient.identity.match"
      : identityDecisionMatch ? "patient.identity.adjudicate"
      : req.method === "GET" && url.pathname === "/core/v1/tasks" ? "workflow.task.read"
      : workflowInstanceMatch ? "workflow.instance.read"
      : workflowStageAdvanceMatch ? "workflow.stage.advance"
      : workflowStartMatch ? "workflow.instance.start"
      : workflowTaskClaimMatch ? "workflow.task.claim"
      : workflowTaskUpdateMatch ? "workflow.task.update"
      : workflowTaskEscalationMatch ? "workflow.task.escalate"
      : req.method === "GET" && url.pathname === "/core/v1/handoffs" ? "workflow.handoff.read"
      : workflowTaskHandoffCreateMatch ? "workflow.handoff.create"
      : workflowHandoffRespondMatch ? "workflow.handoff.respond"
      : workflowHandoffCancelMatch ? "workflow.handoff.cancel"
      : req.method === "GET" && url.pathname === "/core/v1/commissioning/preflight" ? "organization.commissioning.read"
      : req.method === "POST" && url.pathname === "/core/v1/institution-profiles/validate" ? "organization.profile.read"
      : req.method === "GET" && url.pathname === "/core/v1/institution-profiles" ? "organization.profile.read"
      : institutionProfileDetailMatch ? "organization.profile.read"
      : req.method === "POST" && url.pathname === "/core/v1/institution-profiles" ? "organization.profile.create"
      : institutionProfileRevisionMatch ? "organization.profile.revise"
      : institutionProfileApproveMatch ? "organization.profile.approve"
      : institutionProfileActivateMatch ? "organization.profile.activate"
      : req.method === "GET" && url.pathname === "/core/v1/clinical-authority-sources" ? "clinical.configuration.source.read"
      : clinicalAuthoritySourceDetailMatch ? "clinical.configuration.source.read"
      : req.method === "POST" && url.pathname === "/core/v1/clinical-authority-sources" ? "clinical.configuration.source.create"
      : clinicalAuthoritySourceRevisionMatch ? "clinical.configuration.source.revise"
      : clinicalAuthoritySourceVerifyMatch ? "clinical.configuration.source.verify"
      : clinicalAuthoritySourceActivateMatch ? "clinical.configuration.source.activate"
      : clinicalAuthoritySourceSuspendMatch ? "clinical.configuration.source.suspend"
      : req.method === "GET" && url.pathname === "/core/v1/clinical-document-configurations" ? "clinical.configuration.read"
      : clinicalConfigurationDetailMatch ? "clinical.configuration.read"
      : req.method === "POST" && url.pathname === "/core/v1/clinical-document-configurations" ? "clinical.configuration.create"
      : clinicalConfigurationRevisionMatch ? "clinical.configuration.revise"
      : clinicalConfigurationApproveMatch ? "clinical.configuration.approve"
      : clinicalConfigurationActivateMatch ? "clinical.configuration.activate"
      : clinicalDocumentCreateMatch ? "clinical.document.create"
      : clinicalDocumentMatch ? "clinical.document.read"
      : clinicalDocumentRevisionMatch ? "clinical.document.revise"
      : clinicalDocumentSubmitMatch ? "clinical.document.submit"
      : clinicalDocumentReviewMatch ? "clinical.document.review"
      : clinicalDocumentSignMatch ? "clinical.document.sign"
      : clinicalDocumentAmendMatch ? "clinical.document.amend"
      : req.method === "GET" && url.pathname === "/core/v1/piset/overview" ? "piset.read"
      : req.method === "GET" && url.pathname === "/core/v1/piset/alerts" ? "piset.read"
      : req.method === "GET" && url.pathname === "/core/v1/piset/sources" ? "piset.read"
      : req.method === "POST" && url.pathname === "/core/v1/piset/imports" ? "piset.aggregate.import"
      : pisetAlertReviewMatch ? "piset.alert.review"
      : bedAssignmentMatch ? "bed.assign"
      : encounterIdMatch ? "encounter.update"
      : null;

    if (!route) {
      sendError(res, 404, traceId, "NOT_FOUND", "Core endpoint not found");
      return true;
    }

    try {
      const token = extractBearerToken(req.headers.authorization);
      const verifiedToken = await verifyAccessToken(token);
      const context = await resolveAuthorizationContext({
        pool,
        verifiedToken,
        ...requestContextHeaders(req),
        permissionCode: route
      });
      assertServiceSelectorScope(route, context.serviceId, context.purposeCode);

      if ((route.startsWith("operations.maintenance.") || route.startsWith("operations.supply.") || supplyWorkflowStartMatch || maintenanceWorkflowStartMatch || route.startsWith("organization.services.") || route.startsWith("workforce.")) && context.purposeCode !== "operations") {
        throw Object.assign(new Error("Maintenance operations require operations purpose"), { status: 403, code: "AUTHORIZATION_DENIED" });
      }

      if (route.startsWith("piset.") && !["operations", "quality", "research"].includes(context.purposeCode)) {
        throw Object.assign(new Error("PISET requires operations, quality or research purpose"), { status: 403, code: "AUTHORIZATION_DENIED" });
      }

      if (route.startsWith("clinical.configuration.") &&
          !["treatment", "quality", "research"].includes(context.purposeCode)) {
        throw Object.assign(new Error("Clinical configuration governance requires treatment, quality or research purpose"), {
          status: 403, code: "AUTHORIZATION_DENIED"
        });
      }

      if ((route.startsWith("organization.profile.") || route === "organization.commissioning.read") && context.purposeCode !== "operations") {
        throw Object.assign(new Error("Institution profile administration requires operations purpose"), {
          status: 403, code: "AUTHORIZATION_DENIED"
        });
      }

      if (route === "organization.services.read" && req.method === "GET") { const result=await listHospitalServices(pool,context,{limit:url.searchParams.get("limit")??100}); sendJson(res,200,traceId,result); return true; }
      if (route === "workforce.self.read" && req.method === "GET") { const result=await listMyWorkforceAssignments(pool,context,{limit:url.searchParams.get("limit")??100}); sendJson(res,200,traceId,result); return true; }
      if (route === "workforce.assignment.read" && req.method === "GET" && url.pathname === "/core/v1/workforce/assignments") { const result=await listWorkforceAssignments(pool,context,{limit:url.searchParams.get("limit")??100}); sendJson(res,200,traceId,result); return true; }
      if (route === "workforce.assignment.read" && req.method === "GET" && url.pathname === "/core/v1/workforce/projection") { const result=await getWorkforceOperationalProjection(pool,context); sendJson(res,200,traceId,result); return true; }

      if (route === "workforce.lifecycle.read" && req.method === "GET" && url.pathname === "/core/v1/workforce/lifecycle-profiles") {
        const result = await listWorkforceLifecycleProfiles(pool, context, { limit: url.searchParams.get("limit") ?? 100 });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "workforce.lifecycle.read" && req.method === "GET" && url.pathname === "/core/v1/workforce/access-blocks") {
        const result = await listWorkforceAccessBlocks(pool, context, { limit: url.searchParams.get("limit") ?? 100 });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "workforce.lifecycle.review" && workforceLifecycleProfileReviewMatch) {
        const body = await readJsonBody(req, { maxBytes: 8192 });
        assertExactKeys(body, ["expected_version", "issuer", "subject"]);
        if (!Number.isSafeInteger(body.expected_version) || body.expected_version < 1 ||
            typeof body.issuer !== "string" || !/^https:\/\//.test(body.issuer) || body.issuer.length > 512 ||
            typeof body.subject !== "string" || body.subject.length < 1 || body.subject.length > 512) {
          throw Object.assign(new Error("expected_version, HTTPS issuer and OIDC subject are required"), { status: 400, code: "INVALID_LIFECYCLE_REVIEW" });
        }
        const result = await reviewWorkforceLifecycleProfile(pool, context, {
          profileId: workforceLifecycleProfileReviewMatch[1],
          expectedVersion: body.expected_version,
          issuer: body.issuer,
          subject: body.subject,
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "workforce.lifecycle.reinstate" && workforceAccessBlockReinstateMatch) {
        const body = await readJsonBody(req, { maxBytes: 8192 });
        assertExactKeys(body, ["expected_version", "reason_code"]);
        if (!Number.isSafeInteger(body.expected_version) || body.expected_version < 1 ||
            !["rehire_verified", "administrative_review"].includes(body.reason_code)) {
          throw Object.assign(new Error("expected_version and a supported reason_code are required"), { status: 400, code: "INVALID_REINSTATEMENT" });
        }
        const result = await reinstateWorkforceAccess(pool, context, {
          blockId: workforceAccessBlockReinstateMatch[1],
          expectedVersion: body.expected_version,
          reasonCode: body.reason_code,
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "organization.commissioning.read" && req.method === "GET" &&
          url.pathname === "/core/v1/commissioning/preflight") {
        const report = await runInstitutionalCommissioningPreflight(pool, context, { correlationId: traceId });
        sendJson(res, 200, traceId, report);
        return true;
      }

      if (route === "organization.profile.read" && req.method === "GET" && url.pathname === "/core/v1/institution-profiles") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const profiles = await listInstitutionProfiles(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, profiles);
        return true;
      }

      if (route === "organization.profile.read" && institutionProfileDetailMatch) {
        const profile = await getInstitutionProfile(pool, context, institutionProfileDetailMatch[1], { correlationId: traceId });
        sendJson(res, 200, traceId, profile);
        return true;
      }

      if (route === "organization.profile.read" && req.method === "POST" && url.pathname === "/core/v1/institution-profiles/validate") {
        const body = await readJsonBody(req, { maxBytes: 131072 });
        assertExactKeys(body, ["profile"]);
        const result = await validateInstitutionProfileCommand(body.profile);
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "piset.read" && req.method === "GET" && url.pathname === "/core/v1/piset/overview") {
        const result = await getPisetOverview(pool, context, { correlationId: traceId });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "piset.read" && req.method === "GET" && url.pathname === "/core/v1/piset/alerts") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const result = await listPisetAlerts(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "piset.read" && req.method === "GET" && url.pathname === "/core/v1/piset/sources") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const result = await listPisetSources(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "workflow.handoff.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const handoffs = await listWorkflowHandoffs(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, handoffs);
        return true;
      }

      if (route === "clinical.configuration.source.read" && req.method === "GET" &&
          url.pathname === "/core/v1/clinical-authority-sources") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const result = await listClinicalAuthoritySources(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.source.read" && clinicalAuthoritySourceDetailMatch) {
        const result = await getClinicalAuthoritySource(pool, context, clinicalAuthoritySourceDetailMatch[1], {
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.source.create") {
        const body = await readJsonBody(req, { maxBytes: 32768 });
        assertExactKeys(body, ["source"]);
        const result = await createClinicalAuthoritySource(pool, context, body.source, {
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.source.revise") {
        const body = await readJsonBody(req, { maxBytes: 32768 });
        assertExactKeys(body, ["source", "expected_version"]);
        const result = await reviseClinicalAuthoritySource(pool, context, clinicalAuthoritySourceRevisionMatch[1], body.source, {
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.source.verify") {
        const body = await readJsonBody(req, { maxBytes: 8192 });
        assertExactKeys(body, ["expected_version", "verification"]);
        const result = await verifyClinicalAuthoritySource(pool, context, clinicalAuthoritySourceVerifyMatch[1], {
          expectedVersion: body.expected_version, verification: body.verification,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.source.activate") {
        const body = await readJsonBody(req, { maxBytes: 8192 });
        assertExactKeys(body, ["expected_version"]);
        const result = await activateClinicalAuthoritySource(pool, context, clinicalAuthoritySourceActivateMatch[1], {
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.source.suspend") {
        const body = await readJsonBody(req, { maxBytes: 8192 });
        assertExactKeys(body, ["expected_version", "status", "reason"]);
        const result = await suspendClinicalAuthoritySource(pool, context, clinicalAuthoritySourceSuspendMatch[1], {
          expectedVersion: body.expected_version, status: body.status, reason: body.reason,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "clinical.configuration.read" && req.method === "GET" &&
          url.pathname === "/core/v1/clinical-document-configurations") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const result = await listClinicalDocumentConfigurations(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.read" && clinicalConfigurationDetailMatch) {
        const result = await getClinicalDocumentConfiguration(pool, context, clinicalConfigurationDetailMatch[1], {
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.create") {
        const body = await readJsonBody(req, { maxBytes: 131072 });
        assertExactKeys(body, ["configuration"]);
        const result = await createClinicalDocumentConfiguration(pool, context, body.configuration, {
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.revise") {
        const body = await readJsonBody(req, { maxBytes: 131072 });
        assertExactKeys(body, ["configuration", "expected_version"]);
        const result = await reviseClinicalDocumentConfiguration(pool, context, clinicalConfigurationRevisionMatch[1], body.configuration, {
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.approve") {
        const body = await readJsonBody(req, { maxBytes: 8192 });
        assertExactKeys(body, ["expected_version"]);
        const result = await approveClinicalDocumentConfiguration(pool, context, clinicalConfigurationApproveMatch[1], {
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.configuration.activate") {
        const body = await readJsonBody(req, { maxBytes: 8192 });
        assertExactKeys(body, ["expected_version"]);
        const result = await activateClinicalDocumentConfiguration(pool, context, clinicalConfigurationActivateMatch[1], {
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "clinical.document.read") {
        const document = await getClinicalDocument(pool, context, {
          documentId: clinicalDocumentMatch[1], correlationId: traceId
        });
        sendJson(res, 200, traceId, document);
        return true;
      }

      if (route === "workflow.task.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const tasks = await listWorkflowTasks(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, tasks);
        return true;
      }

      if (route === "workflow.instance.read") {
        const workflow = await getWorkflowInstance(pool, context, {
          instanceId: workflowInstanceMatch[1], correlationId: traceId
        });
        sendJson(res, 200, traceId, workflow);
        return true;
      }

      if (route === "capture.import.read") {
        const record = await getPersistedIntakeImport(pool, context, intakeImportMatch[1], { correlationId: traceId });
        sendJson(res, 200, traceId, record);
        return true;
      }

      if (route === "patient.care_team.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const assignments = await listPatientCareTeamAssignments(pool, context, {
          patientId: patientCareTeamListMatch[1], limit, correlationId: traceId
        });
        sendJson(res, 200, traceId, assignments);
        return true;
      }

      if (route === "patient.read" || route === "encounter.read" || route === "bed.read" || (route === "patient.identity.adjudicate" && req.method === "GET")) {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const records = route === "patient.read"
          ? await listPatients(pool, context, { limit, correlationId: traceId })
          : route === "encounter.read"
            ? await listEncounters(pool, context, { limit, correlationId: traceId })
            : route === "bed.read"
              ? await listBeds(pool, context, { limit, correlationId: traceId })
              : identityDetailMatch
                ? await getIdentityMatchCase(pool, context, { caseId: identityDetailMatch[1], correlationId: traceId })
                : await listIdentityMatchCases(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, records);
        return true;
      }

      if (route === "operations.supply.catalog.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 200 : Number(rawLimit);
        const catalog = await listSupplyCatalogItems(pool, context, {
          limit, category: url.searchParams.get("category"), correlationId: traceId
        });
        sendJson(res, 200, traceId, catalog);
        return true;
      }

      if (route === "operations.supply.requisition.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const requisitions = await listSupplyRequisitions(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, requisitions);
        return true;
      }

      if (route === "operations.maintenance.asset.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const assets = await listMaintenanceAssets(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, assets);
        return true;
      }

      if (route === "operations.maintenance.request.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const requests = await listMaintenanceRequests(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, requests);
        return true;
      }

      const body = await readJsonBody(req, {
        maxBytes: route === "piset.aggregate.import" ? 2097152
          : route.startsWith("clinical.document.") ? 65536
          : (route.startsWith("organization.profile.") || route.startsWith("organization.services.") || route.startsWith("workforce.")) ? 131072 : 8192
      });

      if (route === "clinical.document.create") {
        const result = await createClinicalDocument(pool, context, {
          encounterId: clinicalDocumentCreateMatch[1], command: body,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }
      if (route === "clinical.document.revise") {
        assertExactKeys(body, ["synthetic", "content", "source_evidence_refs", "expected_version"]);
        const { expected_version: expectedVersion, ...command } = body;
        const result = await reviseClinicalDocument(pool, context, {
          documentId: clinicalDocumentRevisionMatch[1], command, expectedVersion,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.document.submit") {
        assertExactKeys(body, ["expected_version"]);
        const result = await submitClinicalDocument(pool, context, {
          documentId: clinicalDocumentSubmitMatch[1], expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.document.review") {
        assertExactKeys(body, ["expected_version", "decision", "reason_code"]);
        const result = await reviewClinicalDocument(pool, context, {
          documentId: clinicalDocumentReviewMatch[1], expectedVersion: body.expected_version,
          decision: body.decision, reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.document.sign") {
        assertExactKeys(body, ["expected_version", "credential_ref", "attestation_ref"]);
        const result = await signClinicalDocument(pool, context, {
          documentId: clinicalDocumentSignMatch[1], expectedVersion: body.expected_version,
          credentialRef: body.credential_ref, attestationRef: body.attestation_ref,
          verifyClinicalAttestation,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "clinical.document.amend") {
        assertExactKeys(body, ["synthetic", "content", "source_evidence_refs", "expected_version", "reason_code"]);
        const { reason_code: reasonCode, expected_version: expectedVersion, ...command } = body;
        const result = await amendClinicalDocument(pool, context, {
          documentId: clinicalDocumentAmendMatch[1], command, expectedVersion, reasonCode,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "patient.care_team.assign") {
        const command = assertPatientCareTeamAssignmentCreate(body);
        const result = await createPatientCareTeamAssignment(pool, context, {
          patientId: patientCareTeamCreateMatch[1], ...command
        }, { idempotencyKey: req.headers["idempotency-key"], correlationId: traceId });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "patient.care_team.approve") {
        const expectedVersion = assertCareTeamExpectedVersion(body);
        const result = await approvePatientCareTeamAssignment(pool, context, {
          assignmentId: patientCareTeamApproveMatch[1], expectedVersion
        }, { idempotencyKey: req.headers["idempotency-key"], correlationId: traceId });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "patient.care_team.end") {
        const command = assertPatientCareTeamEnd(body);
        const result = await endPatientCareTeamAssignment(pool, context, {
          assignmentId: patientCareTeamEndMatch[1], ...command
        }, { idempotencyKey: req.headers["idempotency-key"], correlationId: traceId });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "organization.services.create") { const command=assertCreateHospitalService(body); const result=await createHospitalService(pool,context,command,{idempotencyKey:req.headers["idempotency-key"],correlationId:traceId}); sendJson(res,result.replayed?200:201,traceId,result); return true; }
      if (route === "organization.services.approve") { const result=await approveHospitalService(pool,context,{serviceId:serviceApproveMatch[1],expectedVersion:assertExpectedVersion(body),idempotencyKey:req.headers["idempotency-key"],correlationId:traceId}); sendJson(res,200,traceId,result); return true; }
      if (route === "organization.services.activate") { const result=await activateHospitalService(pool,context,{serviceId:serviceActivateMatch[1],expectedVersion:assertExpectedVersion(body),idempotencyKey:req.headers["idempotency-key"],correlationId:traceId}); sendJson(res,200,traceId,result); return true; }
      if (route === "workforce.assignment.create") { const command=assertCreateWorkforceAssignment(body); const result=await createWorkforceAssignment(pool,context,command,{idempotencyKey:req.headers["idempotency-key"],correlationId:traceId}); sendJson(res,result.replayed?200:201,traceId,result); return true; }
      if (route === "workforce.assignment.approve") { const result=await approveWorkforceAssignment(pool,context,{assignmentId:workforceAssignmentApproveMatch[1],expectedVersion:assertExpectedVersion(body),idempotencyKey:req.headers["idempotency-key"],correlationId:traceId}); sendJson(res,200,traceId,result); return true; }
      if (route === "workforce.assignment.suspend") { const command=assertWorkforceSuspension(body); const result=await suspendWorkforceAssignment(pool,context,{assignmentId:workforceAssignmentSuspendMatch[1],...command,idempotencyKey:req.headers["idempotency-key"],correlationId:traceId}); sendJson(res,200,traceId,result); return true; }
      if (route === "piset.aggregate.import") {
        const command = assertAggregateImport(body);
        const result = await createPisetAggregateImport(pool, context, command, {
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "piset.alert.review") {
        const command = assertAlertReview(body);
        const result = await reviewPisetAlert(pool, context, {
          alertId: pisetAlertReviewMatch[1], command,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }
      if (route === "organization.profile.create") {
        assertExactKeys(body, ["profile"]);
        const result = await createInstitutionProfile(pool, context, {
          profile: body.profile,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "organization.profile.revise") {
        assertExactKeys(body, ["profile", "expected_version"]);
        const result = await createInstitutionProfileRevision(pool, context, institutionProfileRevisionMatch[1], {
          profile: body.profile,
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "organization.profile.approve") {
        assertExactKeys(body, ["expected_version"]);
        const result = await approveInstitutionProfile(pool, context, institutionProfileApproveMatch[1], {
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "organization.profile.activate") {
        assertExactKeys(body, ["expected_version"]);
        const result = await activateInstitutionProfile(pool, context, institutionProfileActivateMatch[1], {
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "workflow.stage.advance") {
        assertExactKeys(body, ["target_stage", "expected_version", "reason_code"]);
        const result = await advanceWorkflowStage(pool, context, {
          instanceId: workflowStageAdvanceMatch[1],
          targetStage: body.target_stage,
          expectedVersion: body.expected_version,
          reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "operations.supply.catalog.create") {
        const result = await createSupplyCatalogItem(pool, context, {
          command: body, idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "operations.supply.requisition.create") {
        const result = await createSupplyRequisition(pool, context, {
          command: body, idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "operations.supply.requisition.decide") {
        const result = await decideSupplyRequisition(pool, context, {
          requisitionId: supplyRequisitionDecisionMatch[1],
          command: body,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "operations.maintenance.asset.create") {
        const result = await createMaintenanceAsset(pool, context, {
          command: body, idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "operations.maintenance.request.create") {
        const result = await createMaintenanceRequest(pool, context, {
          command: body, idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "operations.maintenance.request.verify") {
        assertExactKeys(body, [
          "expected_version", "evidence_type", "source_system_code",
          "source_reference", "source_sha256"
        ]);
        const result = await verifyMaintenanceRequest(pool, context, {
          requestId: maintenanceRequestVerifyMatch[1],
          expectedVersion: body.expected_version,
          evidence: body,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 200, traceId, result);
        return true;
      }

      if (route === "workflow.instance.start") {
        assertExactKeys(body, ["pathway_id", "pathway_version"]);
        const result = supplyWorkflowStartMatch
          ? await startWorkflowForSupplyRequisition(pool, context, {
              requestId: supplyWorkflowStartMatch[1], pathwayId: body.pathway_id,
              pathwayVersion: body.pathway_version, idempotencyKey: req.headers["idempotency-key"],
              correlationId: traceId
            })
          : maintenanceWorkflowStartMatch
          ? await startWorkflowForMaintenanceRequest(pool, context, {
              requestId: maintenanceWorkflowStartMatch[1], pathwayId: body.pathway_id,
              pathwayVersion: body.pathway_version, idempotencyKey: req.headers["idempotency-key"],
              correlationId: traceId
            })
          : await startWorkflowForEncounter(pool, context, {
              encounterId: workflowStartMatch[1], pathwayId: body.pathway_id,
              pathwayVersion: body.pathway_version, idempotencyKey: req.headers["idempotency-key"],
              correlationId: traceId
            });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "workflow.handoff.create") {
        assertExactKeys(body, ["target_role_code", "expected_version", "reason_code"]);
        const result = await createWorkflowTaskHandoff(pool, context, {
          taskId: workflowTaskHandoffCreateMatch[1],
          targetRoleCode: body.target_role_code,
          expectedVersion: body.expected_version,
          reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "workflow.handoff.respond") {
        assertExactKeys(body, ["decision", "expected_version", "reason_code"]);
        const result = await respondWorkflowHandoff(pool, context, {
          handoffId: workflowHandoffRespondMatch[1],
          decision: body.decision,
          expectedVersion: body.expected_version,
          reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "workflow.handoff.cancel") {
        assertExactKeys(body, ["expected_version", "reason_code"]);
        const result = await cancelWorkflowHandoff(pool, context, {
          handoffId: workflowHandoffCancelMatch[1],
          expectedVersion: body.expected_version,
          reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "workflow.task.claim") {
        assertExactKeys(body, ["expected_version"]);
        const result = await claimWorkflowTask(pool, context, {
          taskId: workflowTaskClaimMatch[1], expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 200, traceId, result);
        return true;
      }

      if (route === "workflow.task.update") {
        assertExactKeys(body, ["operation", "expected_version", "reason_code", "evidence_refs"]);
        const result = await transitionWorkflowTask(pool, context, {
          taskId: workflowTaskUpdateMatch[1], operation: body.operation,
          expectedVersion: body.expected_version, reasonCode: body.reason_code,
          evidenceRefs: body.evidence_refs ?? [], idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "workflow.task.escalate") {
        assertExactKeys(body, ["expected_version", "reason_code", "evidence_refs"]);
        const result = await transitionWorkflowTask(pool, context, {
          taskId: workflowTaskEscalationMatch[1], operation: "escalate",
          expectedVersion: body.expected_version, reasonCode: body.reason_code,
          evidenceRefs: body.evidence_refs ?? [], idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "capture.import.create") {
        const command = assertPersistedIntakeImport(body);
        const result = await createPersistedIntakeImport(pool, context, command, {
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "capture.import.review") {
        assertExactKeys(body, ["review_status", "expected_version"]);
        const result = await reviewPersistedIntakeCandidate(pool, context, {
          importId: intakeCandidateReviewMatch[1], fieldKey: intakeCandidateReviewMatch[2],
          reviewStatus: body.review_status, expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "patient.create") {
        assertExactKeys(body, []);
        const patient = await createPatient(pool, context, {
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, patient.replayed ? 200 : 201, traceId, patient);
        return true;
      }

      if (route === "patient.identity.match") {
        if (!identityKeyring) {
          sendError(res, 503, traceId, "IDENTITY_TOKENIZATION_NOT_CONFIGURED", "Institutional identity tokenization is not configured");
          return true;
        }
        assertExactKeys(body, ["identifier_system", "identifier_type", "identifier_value", "source_record_ref", "expected_version"]);
        const result = await createIdentityMatchCase(pool, context, {
          patientId: identityCandidateMatch[1],
          identifierSystem: body.identifier_system,
          identifierType: body.identifier_type,
          identifierValue: body.identifier_value,
          sourceRecordRef: body.source_record_ref,
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId,
          keyring: identityKeyring
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "patient.identity.adjudicate" && req.method === "POST") {
        assertExactKeys(body, ["decision", "expected_version", "reason_code"]);
        const result = await adjudicateIdentityMatchCase(pool, context, {
          caseId: identityDecisionMatch[1],
          decision: body.decision,
          expectedVersion: body.expected_version,
          reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "bed.assign") {
        assertExactKeys(body, ["operation", "bed_id", "expected_version"]);
        const result = await changeBedAssignment(pool, context, {
          encounterId: bedAssignmentMatch[1],
          operation: body.operation,
          bedId: body.bed_id ?? null,
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "encounter.update") {
        assertExactKeys(body, ["status", "expected_version"]);
        const encounter = await updateEncounter(pool, context, {
          encounterId: encounterIdMatch[1],
          status: body.status,
          expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, 200, traceId, encounter);
        return true;
      }

      assertExactKeys(body, ["patient_id"]);
      const encounter = await createEncounter(pool, context, {
        patientId: body.patient_id,
        idempotencyKey: req.headers["idempotency-key"],
        correlationId: traceId
      });
      sendJson(res, encounter.replayed ? 200 : 201, traceId, encounter);
      return true;
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      const code = status === 500 ? "INTERNAL_ERROR" : (error.code || "REQUEST_FAILED");
      const message = status === 500 ? "Core request failed" : error.message;
      sendError(res, status, traceId, code, message);
      return true;
    }
  };
}
