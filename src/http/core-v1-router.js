import { randomUUID } from "node:crypto";
import { extractBearerToken } from "../infrastructure/identity/oidc-access-token.js";
import { resolveAuthorizationContext } from "../infrastructure/identity/resolve-authorization-context.js";
import { createPatient, createEncounter, listPatients, listEncounters, updateEncounter } from "../patient-administration/repository.js";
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
import {
  createClinicalAssessmentSnapshot, recordClinicalHypothesisFeedback, reconcileClinicalOutcome,
  createLearningDataUseAuthorization, createClinicalDiagnosticAdjudication,
  createLearningEligibilityDecision, getClinicalAssessmentSnapshot, getClinicalOutcome,
  listLearningEligibilityDecisions, listClinicalAssessmentsForEncounter,
  getLatestClinicalOutcomeForEncounter
} from "../clinical-intelligence/clinical-learning-repository.js";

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

function mapClinicalDiagnosis(value, name = "diagnosis") {
  if (value == null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    const error = new Error(name + " must be an object");
    error.status = 400;
    error.code = "INVALID_" + name.toUpperCase();
    throw error;
  }
  assertExactKeys(value, ["concept_code", "code_system", "display", "certainty", "evidence_refs"]);
  return {
    conceptCode: value.concept_code,
    codeSystem: value.code_system,
    display: value.display,
    certainty: value.certainty,
    evidenceRefs: value.evidence_refs
  };
}

function mapClinicianHypothesis(value) {
  if (value == null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    const error = new Error("clinician_hypothesis must be an object");
    error.status = 400;
    error.code = "INVALID_CLINICIAN_HYPOTHESIS";
    throw error;
  }
  assertExactKeys(value, ["concept_code", "code_system", "display", "certainty", "evidence_refs"]);
  return {
    conceptCode: value.concept_code,
    codeSystem: value.code_system,
    display: value.display,
    certainty: value.certainty,
    evidenceRefs: value.evidence_refs
  };
}

function requestContextHeaders(req) {
  const tenantId = req.headers["x-medflow-tenant-id"];
  const facilityId = req.headers["x-medflow-facility-id"];
  const purposeCode = req.headers["x-medflow-purpose"];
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
  return { tenantId: tenantId.toLowerCase(), facilityId: facilityId.toLowerCase(), purposeCode };
}

export function createCoreV1Handler({ pool, verifyAccessToken, identityKeyring = null }) {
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
    const clinicalAssessmentListMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/encounters\/([0-9a-f-]{36})\/clinical-assessments$/i)
      : null;
    const clinicalLatestOutcomeMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/encounters\/([0-9a-f-]{36})\/clinical-outcomes\/latest$/i)
      : null;
    const clinicalAssessmentCreateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/encounters\/([0-9a-f-]{36})\/clinical-assessments$/i)
      : null;
    const clinicalAssessmentDetailMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/clinical-assessments\/([0-9a-f-]{36})$/i)
      : null;
    const clinicalHypothesisFeedbackMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-assessments\/([0-9a-f-]{36})\/hypothesis-feedback$/i)
      : null;
    const clinicalOutcomeReconcileMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/encounters\/([0-9a-f-]{36})\/clinical-outcome-reconciliations$/i)
      : null;
    const clinicalOutcomeDetailMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/clinical-outcomes\/([0-9a-f-]{36})$/i)
      : null;
    const clinicalLearningAuthorizationMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-outcomes\/([0-9a-f-]{36})\/data-use-authorizations$/i)
      : null;
    const clinicalDiagnosticAdjudicationMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-outcomes\/([0-9a-f-]{36})\/diagnostic-adjudications$/i)
      : null;
    const clinicalLearningEligibilityEvaluateMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/clinical-outcomes\/([0-9a-f-]{36})\/learning-eligibility-evaluations$/i)
      : null;
    const clinicalLearningEligibilityListMatch = req.method === "GET"
      ? url.pathname.match(/^\/core\/v1\/clinical-outcomes\/([0-9a-f-]{36})\/learning-eligibility$/i)
      : null;
    const route = req.method === "GET" && url.pathname === "/core/v1/supply-catalog-items" ? "operations.supply.catalog.read"
      : req.method === "POST" && url.pathname === "/core/v1/supply-catalog-items" ? "operations.supply.catalog.create"
      : req.method === "GET" && url.pathname === "/core/v1/supply-requisitions" ? "operations.supply.requisition.read"
      : req.method === "POST" && url.pathname === "/core/v1/supply-requisitions" ? "operations.supply.requisition.create"
      : supplyWorkflowStartMatch ? "workflow.instance.start"
      : supplyRequisitionDecisionMatch ? "operations.supply.requisition.decide"
      : clinicalAssessmentListMatch ? "clinical.intelligence.assessment.read"
      : clinicalLatestOutcomeMatch ? "clinical.outcome.read"
      : clinicalAssessmentCreateMatch ? "clinical.intelligence.assessment.create"
      : clinicalAssessmentDetailMatch ? "clinical.intelligence.assessment.read"
      : clinicalHypothesisFeedbackMatch ? "clinical.intelligence.hypothesis.feedback"
      : clinicalOutcomeReconcileMatch ? "clinical.outcome.reconcile"
      : clinicalOutcomeDetailMatch ? "clinical.outcome.read"
      : clinicalLearningAuthorizationMatch ? "clinical.learning.authorization.manage"
      : clinicalDiagnosticAdjudicationMatch ? "clinical.outcome.adjudicate"
      : clinicalLearningEligibilityEvaluateMatch ? "clinical.learning.eligibility.evaluate"
      : clinicalLearningEligibilityListMatch ? "clinical.learning.eligibility.read"
      : req.method === "GET" && url.pathname === "/core/v1/maintenance-assets" ? "operations.maintenance.asset.read"
      : req.method === "POST" && url.pathname === "/core/v1/maintenance-assets" ? "operations.maintenance.asset.create"
      : req.method === "GET" && url.pathname === "/core/v1/maintenance-requests" ? "operations.maintenance.request.read"
      : req.method === "POST" && url.pathname === "/core/v1/maintenance-requests" ? "operations.maintenance.request.create"
      : maintenanceWorkflowStartMatch ? "workflow.instance.start"
      : maintenanceRequestVerifyMatch ? "operations.maintenance.request.verify"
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

      if ((route.startsWith("operations.maintenance.") || route.startsWith("operations.supply.") ||
           maintenanceWorkflowStartMatch || supplyWorkflowStartMatch) && context.purposeCode !== "operations") {
        throw Object.assign(new Error("Maintenance operations require operations purpose"), { status: 403, code: "AUTHORIZATION_DENIED" });
      }

      if (route.startsWith("piset.") && !["operations", "quality", "research"].includes(context.purposeCode)) {
        throw Object.assign(new Error("PISET requires operations, quality or research purpose"), { status: 403, code: "AUTHORIZATION_DENIED" });
      }
      if ((route.startsWith("clinical.intelligence.") || route === "clinical.outcome.read" ||
           route === "clinical.outcome.reconcile") && context.purposeCode !== "treatment") {
        throw Object.assign(new Error("Clinical care intelligence and outcome commands require treatment purpose"), {
          status: 403, code: "AUTHORIZATION_DENIED"
        });
      }

      if ((route.startsWith("clinical.learning.") || route === "clinical.outcome.adjudicate") &&
          !["quality", "research"].includes(context.purposeCode)) {
        throw Object.assign(new Error("Clinical adjudication and secondary learning require quality or research purpose"), {
          status: 403, code: "AUTHORIZATION_DENIED"
        });
      }

      if ((route.startsWith("organization.profile.") || route === "organization.commissioning.read") && context.purposeCode !== "operations") {
        throw Object.assign(new Error("Institution profile administration requires operations purpose"), {
          status: 403, code: "AUTHORIZATION_DENIED"
        });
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

      if (route === "clinical.intelligence.assessment.read" && clinicalAssessmentListMatch) {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const records = await listClinicalAssessmentsForEncounter(
          pool, context, clinicalAssessmentListMatch[1], { limit, correlationId: traceId }
        );
        sendJson(res, 200, traceId, records);
        return true;
      }

      if (route === "clinical.outcome.read" && clinicalLatestOutcomeMatch) {
        const outcome = await getLatestClinicalOutcomeForEncounter(
          pool, context, clinicalLatestOutcomeMatch[1], { correlationId: traceId }
        );
        sendJson(res, 200, traceId, outcome);
        return true;
      }

      if (route === "clinical.intelligence.assessment.read" && clinicalAssessmentDetailMatch) {
        const record = await getClinicalAssessmentSnapshot(pool, context, clinicalAssessmentDetailMatch[1], {
          correlationId: traceId
        });
        sendJson(res, 200, traceId, record);
        return true;
      }

      if (route === "clinical.outcome.read" && clinicalOutcomeDetailMatch) {
        const record = await getClinicalOutcome(pool, context, clinicalOutcomeDetailMatch[1], {
          correlationId: traceId
        });
        sendJson(res, 200, traceId, record);
        return true;
      }

      if (route === "clinical.learning.eligibility.read" && clinicalLearningEligibilityListMatch) {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const records = await listLearningEligibilityDecisions(
          pool, context, clinicalLearningEligibilityListMatch[1], { limit, correlationId: traceId }
        );
        sendJson(res, 200, traceId, records);
        return true;
      }

      if (route === "workflow.handoff.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 100 : Number(rawLimit);
        const handoffs = await listWorkflowHandoffs(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, handoffs);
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
          : route.startsWith("organization.profile.") || route.startsWith("clinical.") ||
            route === "clinical.outcome.reconcile" || route === "clinical.outcome.adjudicate"
            ? 131072 : 8192
      });

      if (route === "clinical.intelligence.assessment.create" && clinicalAssessmentCreateMatch) {
        assertExactKeys(body, [
          "patient_id", "model_id", "model_version", "model_artifact_sha256",
          "context_snapshot_ref", "context_snapshot_sha256", "context_as_of",
          "knowledge_package_version", "calibration_profile_version",
          "uncertainty_status", "intended_use_code", "hypotheses"
        ]);
        if (!Array.isArray(body.hypotheses)) {
          const error = new Error("hypotheses must be an array");
          error.status = 400;
          error.code = "INVALID_HYPOTHESES";
          throw error;
        }
        const hypotheses = body.hypotheses.map((hypothesis, index) => {
          if (!hypothesis || typeof hypothesis !== "object" || Array.isArray(hypothesis)) {
            const error = new Error("hypotheses[" + index + "] must be an object");
            error.status = 400;
            error.code = "INVALID_HYPOTHESIS";
            throw error;
          }
          assertExactKeys(hypothesis, [
            "concept_code", "code_system", "display", "probability",
            "probability_status", "evidence_refs"
          ]);
          return {
            conceptCode: hypothesis.concept_code,
            codeSystem: hypothesis.code_system,
            display: hypothesis.display,
            probability: hypothesis.probability,
            probabilityStatus: hypothesis.probability_status,
            evidenceRefs: hypothesis.evidence_refs
          };
        });
        const result = await createClinicalAssessmentSnapshot(pool, context, {
          patientId: body.patient_id,
          encounterId: clinicalAssessmentCreateMatch[1],
          modelId: body.model_id,
          modelVersion: body.model_version,
          modelArtifactSha256: body.model_artifact_sha256,
          contextSnapshotRef: body.context_snapshot_ref,
          contextSnapshotSha256: body.context_snapshot_sha256,
          contextAsOf: body.context_as_of,
          knowledgePackageVersion: body.knowledge_package_version,
          calibrationProfileVersion: body.calibration_profile_version ?? null,
          uncertaintyStatus: body.uncertainty_status,
          intendedUseCode: body.intended_use_code,
          hypotheses,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "clinical.intelligence.hypothesis.feedback" && clinicalHypothesisFeedbackMatch) {
        assertExactKeys(body, [
          "hypothesis_id", "decision", "reason_code", "rationale",
          "evidence_refs", "clinician_hypothesis", "expected_hypothesis_set_version"
        ]);
        const result = await recordClinicalHypothesisFeedback(pool, context, {
          assessmentId: clinicalHypothesisFeedbackMatch[1],
          hypothesisId: body.hypothesis_id ?? null,
          decision: body.decision,
          reasonCode: body.reason_code,
          rationale: body.rationale ?? null,
          evidenceRefs: body.evidence_refs ?? [],
          clinicianHypothesis: mapClinicianHypothesis(body.clinician_hypothesis),
          expectedHypothesisSetVersion: body.expected_hypothesis_set_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "clinical.outcome.reconcile" && clinicalOutcomeReconcileMatch) {
        assertExactKeys(body, [
          "expected_encounter_version", "expected_outcome_version", "signed_discharge_document_ref",
          "signed_discharge_document_version", "signed_discharge_document_sha256",
          "diagnostic_resolution", "primary_diagnosis", "secondary_diagnoses",
          "disposition", "pending_result_refs", "unresolved_items",
          "follow_up_required", "follow_up_plan_ref", "treatment_response_ref"
        ]);
        const secondaryDiagnoses = body.secondary_diagnoses ?? [];
        if (!Array.isArray(secondaryDiagnoses)) {
          const error = new Error("secondary_diagnoses must be an array");
          error.status = 400;
          error.code = "INVALID_SECONDARY_DIAGNOSES";
          throw error;
        }
        const unresolvedItems = body.unresolved_items ?? [];
        if (!Array.isArray(unresolvedItems)) {
          const error = new Error("unresolved_items must be an array");
          error.status = 400;
          error.code = "INVALID_UNRESOLVED_ITEMS";
          throw error;
        }
        const mappedUnresolvedItems = unresolvedItems.map((item, index) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            const error = new Error("unresolved_items[" + index + "] must be an object");
            error.status = 400;
            error.code = "INVALID_UNRESOLVED_ITEM";
            throw error;
          }
          assertExactKeys(item, ["item_code", "task_ref", "safety_relevance", "due_at"]);
          return {
            itemCode: item.item_code,
            taskRef: item.task_ref,
            safetyRelevance: item.safety_relevance,
            dueAt: item.due_at
          };
        });
        const result = await reconcileClinicalOutcome(pool, context, {
          encounterId: clinicalOutcomeReconcileMatch[1],
          expectedEncounterVersion: body.expected_encounter_version,
          expectedOutcomeVersion: body.expected_outcome_version,
          signedDischargeDocumentRef: body.signed_discharge_document_ref,
          signedDischargeDocumentVersion: body.signed_discharge_document_version,
          signedDischargeDocumentSha256: body.signed_discharge_document_sha256 ?? null,
          diagnosticResolution: body.diagnostic_resolution,
          primaryDiagnosis: mapClinicalDiagnosis(body.primary_diagnosis, "primary_diagnosis"),
          secondaryDiagnoses: secondaryDiagnoses.map((diagnosis, index) =>
            mapClinicalDiagnosis(diagnosis, "secondary_diagnosis_" + index)
          ),
          disposition: body.disposition,
          pendingResultRefs: body.pending_result_refs ?? [],
          unresolvedItems: mappedUnresolvedItems,
          followUpRequired: body.follow_up_required,
          followUpPlanRef: body.follow_up_plan_ref ?? null,
          treatmentResponseRef: body.treatment_response_ref ?? null,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "clinical.learning.authorization.manage" && clinicalLearningAuthorizationMatch) {
        assertExactKeys(body, [
          "patient_id", "encounter_id", "use_type", "status",
          "authorization_chain_id", "record_version", "supersedes_authorization_id",
          "basis_code", "legal_basis_ref", "privacy_assessment_ref",
          "authority_record_ref", "decision_reason_code"
        ]);
        const result = await createLearningDataUseAuthorization(pool, context, {
          patientId: body.patient_id,
          encounterId: body.encounter_id,
          sourceOutcomeId: clinicalLearningAuthorizationMatch[1],
          useType: body.use_type,
          status: body.status ?? "approved",
          authorizationChainId: body.authorization_chain_id ?? null,
          recordVersion: body.record_version ?? 1,
          supersedesAuthorizationId: body.supersedes_authorization_id ?? null,
          basisCode: body.basis_code,
          legalBasisRef: body.legal_basis_ref,
          privacyAssessmentRef: body.privacy_assessment_ref,
          authorityRecordRef: body.authority_record_ref,
          decisionReasonCode: body.decision_reason_code,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "clinical.outcome.adjudicate" && clinicalDiagnosticAdjudicationMatch) {
        assertExactKeys(body, [
          "patient_id", "encounter_id", "data_use_authorization_id",
          "diagnosis_ref", "verdict", "reference_standard", "evidence_refs",
          "rationale", "expected_outcome_version"
        ]);
        const result = await createClinicalDiagnosticAdjudication(pool, context, {
          patientId: body.patient_id,
          encounterId: body.encounter_id,
          sourceOutcomeId: clinicalDiagnosticAdjudicationMatch[1],
          dataUseAuthorizationId: body.data_use_authorization_id,
          diagnosisRef: body.diagnosis_ref,
          verdict: body.verdict,
          referenceStandard: body.reference_standard,
          evidenceRefs: body.evidence_refs,
          rationale: body.rationale,
          expectedOutcomeVersion: body.expected_outcome_version,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (route === "clinical.learning.eligibility.evaluate" && clinicalLearningEligibilityEvaluateMatch) {
        assertExactKeys(body, [
          "patient_id", "encounter_id", "data_use_authorization_id",
          "expected_outcome_version", "use_type", "status", "reason_codes",
          "eligibility_policy_ref", "eligibility_policy_version", "source_manifest_ref",
          "diagnostic_adjudication_refs", "patient_level_partition_policy_ref",
          "diagnostic_label_quality", "dataset_record_ref"
        ]);
        const result = await createLearningEligibilityDecision(pool, context, {
          patientId: body.patient_id,
          encounterId: body.encounter_id,
          sourceOutcomeId: clinicalLearningEligibilityEvaluateMatch[1],
          dataUseAuthorizationId: body.data_use_authorization_id,
          expectedOutcomeVersion: body.expected_outcome_version,
          useType: body.use_type,
          status: body.status,
          reasonCodes: body.reason_codes,
          eligibilityPolicyRef: body.eligibility_policy_ref,
          eligibilityPolicyVersion: body.eligibility_policy_version,
          sourceManifestRef: body.source_manifest_ref,
          diagnosticAdjudicationRefs: body.diagnostic_adjudication_refs ?? [],
          patientLevelPartitionPolicyRef: body.patient_level_partition_policy_ref ?? null,
          diagnosticLabelQuality: body.diagnostic_label_quality,
          datasetRecordRef: body.dataset_record_ref ?? null,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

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
