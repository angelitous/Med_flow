import { randomUUID } from "node:crypto";
import { extractBearerToken } from "../infrastructure/identity/oidc-access-token.js";
import { resolveAuthorizationContext } from "../infrastructure/identity/resolve-authorization-context.js";
import { createPatient, createEncounter, listPatients, listEncounters, updateEncounter } from "../patient-administration/repository.js";
import { listBeds, changeBedAssignment } from "../patient-administration/bed-management-repository.js";
import { assertPersistedIntakeImport } from "../intake/persisted-intake-contract.js";
import { createPersistedIntakeImport, getPersistedIntakeImport, reviewPersistedIntakeCandidate } from "../intake/persisted-intake-repository.js";
import { createIdentityMatchCase, listIdentityMatchCases, getIdentityMatchCase, adjudicateIdentityMatchCase } from "../patient-administration/identity-reconciliation-repository.js";
import {
  startWorkflowForEncounter, listWorkflowTasks, getWorkflowInstance,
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
import { createResolutionCase, listResolutionCases } from "../resolution/resolution-repository.js";
import {
  acknowledgeResolutionCase, triageResolutionCase, createResolutionAssignment,
  listResolutionAssignments, respondResolutionAssignment, cancelResolutionAssignment
} from "../resolution/resolution-command-repository.js";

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
    const resolutionCaseCommandMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/resolution-cases\/([0-9a-f-]{36})\/(acknowledge|triage|assignments)$/i)
      : null;
    const resolutionAssignmentRespondMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/resolution-assignments\/([0-9a-f-]{36})\/respond$/i)
      : null;
    const resolutionAssignmentCancelMatch = req.method === "POST"
      ? url.pathname.match(/^\/core\/v1\/resolution-assignments\/([0-9a-f-]{36})\/cancel$/i)
      : null;
    const resolutionAssignmentQueueMatch = req.method === "GET" && url.pathname === "/core/v1/resolution-assignments";
    const resolutionSecurityDomain = url.searchParams.get("domain") === "privacy_security";
    const route = req.method === "GET" && url.pathname === "/core/v1/patients" ? "patient.read"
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
      : resolutionAssignmentQueueMatch ? (resolutionSecurityDomain
        ? "resolution.case.security.assignment.read" : "resolution.case.assignment.read")
      : resolutionCaseCommandMatch ? (resolutionSecurityDomain
        ? "resolution.case.security." + (resolutionCaseCommandMatch[2] === "assignments" ? "assign" : resolutionCaseCommandMatch[2])
        : "resolution.case." + (resolutionCaseCommandMatch[2] === "assignments" ? "assign" : resolutionCaseCommandMatch[2]))
      : resolutionAssignmentRespondMatch ? (resolutionSecurityDomain
        ? "resolution.case.security.assignment.respond" : "resolution.case.assignment.respond")
      : resolutionAssignmentCancelMatch ? (resolutionSecurityDomain
        ? "resolution.case.security.assignment.cancel" : "resolution.case.assignment.cancel")
      : req.method === "GET" && url.pathname === "/core/v1/resolution-cases" && url.searchParams.get("domain") === "privacy_security" ? "resolution.case.security.read"
      : req.method === "GET" && url.pathname === "/core/v1/resolution-cases" ? "resolution.case.read"
      : req.method === "POST" && url.pathname === "/core/v1/resolution-cases" ? "resolution.case.create"
      : req.method === "GET" && url.pathname === "/core/v1/commissioning/preflight" ? "organization.commissioning.read"
      : req.method === "POST" && url.pathname === "/core/v1/institution-profiles/validate" ? "organization.profile.read"
      : req.method === "GET" && url.pathname === "/core/v1/institution-profiles" ? "organization.profile.read"
      : institutionProfileDetailMatch ? "organization.profile.read"
      : req.method === "POST" && url.pathname === "/core/v1/institution-profiles" ? "organization.profile.create"
      : institutionProfileRevisionMatch ? "organization.profile.revise"
      : institutionProfileApproveMatch ? "organization.profile.approve"
      : institutionProfileActivateMatch ? "organization.profile.activate"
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

      if ((route.startsWith("organization.profile.") || route === "organization.commissioning.read") && context.purposeCode !== "operations") {
        throw Object.assign(new Error("Institution profile administration requires operations purpose"), {
          status: 403, code: "AUTHORIZATION_DENIED"
        });
      }

      if (route === "resolution.case.assignment.read" || route === "resolution.case.security.assignment.read") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 50 : Number(rawLimit);
        const assignments = await listResolutionAssignments(pool, context, { limit, correlationId: traceId });
        sendJson(res, 200, traceId, assignments);
        return true;
      }

      if ((route === "resolution.case.read" || route === "resolution.case.security.read") && req.method === "GET") {
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 50 : Number(rawLimit);
        const cases = await listResolutionCases(pool, context, {
          domain: url.searchParams.get("domain"),
          status: url.searchParams.get("status"),
          limit,
          correlationId: traceId
        });
        sendJson(res, 200, traceId, cases);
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

      const body = await readJsonBody(req, {
        maxBytes: route.startsWith("organization.profile.") ? 131072 : 8192
      });
      if (resolutionCaseCommandMatch && resolutionCaseCommandMatch[2] === "acknowledge") {
        assertExactKeys(body, ["expected_version"]);
        const result = await acknowledgeResolutionCase(pool, context, {
          caseId: resolutionCaseCommandMatch[1], expectedVersion: body.expected_version,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (resolutionCaseCommandMatch && resolutionCaseCommandMatch[2] === "triage") {
        assertExactKeys(body, [
          "expected_version", "triage_severity", "triage_category_code", "triage_reason_code"
        ]);
        const result = await triageResolutionCase(pool, context, {
          caseId: resolutionCaseCommandMatch[1], expectedVersion: body.expected_version,
          triageSeverity: body.triage_severity, triageCategoryCode: body.triage_category_code,
          triageReasonCode: body.triage_reason_code,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (resolutionCaseCommandMatch && resolutionCaseCommandMatch[2] === "assignments") {
        assertExactKeys(body, [
          "expected_version", "target_role_code", "target_issuer", "target_subject", "reason_code"
        ]);
        const result = await createResolutionAssignment(pool, context, {
          caseId: resolutionCaseCommandMatch[1], expectedVersion: body.expected_version,
          targetRoleCode: body.target_role_code, targetIssuer: body.target_issuer ?? null,
          targetSubject: body.target_subject ?? null, reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
        return true;
      }

      if (resolutionAssignmentRespondMatch) {
        assertExactKeys(body, ["decision", "expected_version", "reason_code"]);
        const result = await respondResolutionAssignment(pool, context, {
          assignmentId: resolutionAssignmentRespondMatch[1], decision: body.decision,
          expectedVersion: body.expected_version, reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (resolutionAssignmentCancelMatch) {
        assertExactKeys(body, ["expected_version", "reason_code"]);
        const result = await cancelResolutionAssignment(pool, context, {
          assignmentId: resolutionAssignmentCancelMatch[1],
          expectedVersion: body.expected_version, reasonCode: body.reason_code,
          idempotencyKey: req.headers["idempotency-key"], correlationId: traceId
        });
        sendJson(res, 200, traceId, result);
        return true;
      }

      if (route === "resolution.case.create") {
        assertExactKeys(body, [
          "domain", "event_type", "category_code", "summary", "reported_severity",
          "observed_at", "evidence_refs", "reporter_visibility", "source_channel"
        ]);
        if (body.source_channel !== "staff_ui") {
          throw Object.assign(new Error("Staff intake may only identify staff_ui as its source channel"), {
            status: 403, code: "SOURCE_CHANNEL_NOT_AUTHORIZED"
          });
        }
        const result = await createResolutionCase(pool, context, {
          report: body,
          idempotencyKey: req.headers["idempotency-key"],
          correlationId: traceId
        });
        sendJson(res, result.replayed ? 200 : 201, traceId, result);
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

      if (route === "workflow.instance.start") {
        assertExactKeys(body, ["pathway_id", "pathway_version"]);
        const result = await startWorkflowForEncounter(pool, context, {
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
