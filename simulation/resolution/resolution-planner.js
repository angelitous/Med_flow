const ALLOWED_COMMANDS = new Set([
  "maintenance.work_order.create",
  "supply.replenishment.prepare",
  "administrative.document_notice.prepare",
  "workforce.exception.review"
]);

const SHA256 = /^[a-f0-9]{64}$/;
const REF = /^urn:medflow:[a-z0-9-]+:[A-Za-z0-9._:-]{1,160}$/;

export class ResolutionPlanningError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ResolutionPlanningError";
    this.code = code;
  }
}

function requiredString(value, name) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new ResolutionPlanningError("INVALID_INPUT", name + " must be a non-empty string");
  }
}

function validTimestamp(value, name) {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new ResolutionPlanningError("INVALID_TIMESTAMP", name + " must be a valid timestamp");
  }
  return parsed;
}

function validateEnvelope({ caseRecord, pathway, policy, now }) {
  if (!caseRecord || typeof caseRecord !== "object" || Array.isArray(caseRecord)) {
    throw new ResolutionPlanningError("INVALID_CASE", "caseRecord is required");
  }
  if (!REF.test(caseRecord.case_ref || "")) {
    throw new ResolutionPlanningError("INVALID_CASE_REFERENCE", "case_ref must be an opaque MEDFLOW reference");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/.test(caseRecord.tenant_id || "") ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/.test(caseRecord.facility_id || "")) {
    throw new ResolutionPlanningError("INVALID_CASE_SCOPE", "tenant_id and facility_id must be opaque identifiers");
  }
  if (typeof caseRecord.idempotency_key !== "string" || !/^[A-Za-z0-9._~-]{8,128}$/.test(caseRecord.idempotency_key)) {
    throw new ResolutionPlanningError("INVALID_IDEMPOTENCY_KEY", "idempotency_key must match the workflow command format");
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(caseRecord.correlation_id || "")) {
    throw new ResolutionPlanningError("INVALID_CORRELATION_ID", "correlation_id must be a UUID");
  }
  if (!Number.isInteger(caseRecord.version) || caseRecord.version < 1) {
    throw new ResolutionPlanningError("INVALID_CASE_VERSION", "case version must be a positive integer");
  }

  if (!pathway || typeof pathway !== "object" || Array.isArray(pathway)) {
    throw new ResolutionPlanningError("INVALID_PATHWAY", "approved pathway is required");
  }
  requiredString(pathway.id, "pathway.id");
  requiredString(pathway.version, "pathway.version");
  if (pathway.status !== "approved" || !SHA256.test(pathway.sha256 || "")) {
    throw new ResolutionPlanningError("PATHWAY_NOT_APPROVED", "pathway must be approved and hash-pinned");
  }
  if (!Array.isArray(pathway.required_evidence)) {
    throw new ResolutionPlanningError("INVALID_PATHWAY", "required_evidence must be an array");
  }
  if (!ALLOWED_COMMANDS.has(pathway.command_type)) {
    throw new ResolutionPlanningError("COMMAND_NOT_ALLOWLISTED", "pathway command is not allowlisted");
  }
  if (!REF.test(pathway.command_args_ref || "")) {
    throw new ResolutionPlanningError("INVALID_COMMAND_REFERENCE", "command_args_ref must be an opaque MEDFLOW reference");
  }

  if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
    throw new ResolutionPlanningError("POLICY_REQUIRED", "policy evaluation is required");
  }
  requiredString(policy.policy_id, "policy.policy_id");
  requiredString(policy.policy_version, "policy.policy_version");
  if (!SHA256.test(policy.policy_sha256 || "")) {
    throw new ResolutionPlanningError("INVALID_POLICY_HASH", "policy hash must be SHA-256");
  }
  const policyEvaluatedAt = validTimestamp(policy.evaluated_at, "policy.evaluated_at");
  const policyExpiry = validTimestamp(policy.expires_at, "policy.expires_at");
  const currentTime = validTimestamp(now, "now");
  if (policyEvaluatedAt > currentTime || policyExpiry <= policyEvaluatedAt) {
    throw new ResolutionPlanningError("INVALID_POLICY_TIME", "policy evaluation time and expiry are inconsistent");
  }
  if (policyExpiry <= currentTime) {
    throw new ResolutionPlanningError("POLICY_EXPIRED", "policy evaluation has expired");
  }
  if (!["allow", "require_approval", "defer", "deny"].includes(policy.decision)) {
    throw new ResolutionPlanningError("INVALID_POLICY_DECISION", "unsupported policy decision");
  }
  return currentTime;
}

export function planCaseResolution(input) {
  const currentTime = validateEnvelope(input);
  const { caseRecord, pathway, policy, evidence = [], approval = null, execution = null, readback = null } = input;

  if (!Array.isArray(evidence)) {
    throw new ResolutionPlanningError("INVALID_EVIDENCE", "evidence must be an array");
  }

  const evidenceByKey = new Map();
  for (const item of evidence) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new ResolutionPlanningError("INVALID_EVIDENCE", "evidence item must be an object");
    }
    requiredString(item.key, "evidence.key");
    if (evidenceByKey.has(item.key)) {
      throw new ResolutionPlanningError("DUPLICATE_EVIDENCE", "duplicate evidence key: " + item.key);
    }
    evidenceByKey.set(item.key, item);
  }

  const missing = [];
  const conflicted = [];
  for (const requirement of pathway.required_evidence) {
    requiredString(requirement.key, "required_evidence.key");
    const item = evidenceByKey.get(requirement.key);
    if (!item || item.status === "missing" || item.status === "unavailable") {
      missing.push(requirement.key);
      continue;
    }
    if (["conflict", "rejected", "pending_review"].includes(item.status)) {
      conflicted.push(requirement.key);
      continue;
    }
    if (item.status !== "accepted" || !REF.test(item.source_ref || "") || !SHA256.test(item.sha256 || "")) {
      missing.push(requirement.key);
      continue;
    }
    const observedAt = validTimestamp(item.observed_at, "evidence." + requirement.key + ".observed_at");
    const maxAge = requirement.max_age_seconds;
    if (maxAge !== undefined && (!Number.isInteger(maxAge) || maxAge < 0)) {
      throw new ResolutionPlanningError("INVALID_EVIDENCE_REQUIREMENT", "max_age_seconds must be a non-negative integer");
    }
    if (observedAt > currentTime) {
      conflicted.push(requirement.key);
      continue;
    }
    if (Number.isInteger(maxAge) && maxAge > 0 && currentTime - observedAt > maxAge * 1000) {
      missing.push(requirement.key);
    }
  }

  if (conflicted.length > 0) {
    return Object.freeze({
      state: "needs_human_review",
      reason: "evidence_conflict_or_rejected",
      required_review: Object.freeze(conflicted),
      command: null
    });
  }
  if (missing.length > 0) {
    return Object.freeze({
      state: "awaiting_evidence",
      reason: "required_evidence_missing_stale_or_unverified",
      required_evidence: Object.freeze(missing),
      command: null
    });
  }

  if (policy.decision === "deny") {
    return Object.freeze({ state: "denied", reason: "policy_denied", command: null });
  }
  if (policy.decision === "defer") {
    return Object.freeze({ state: "deferred", reason: "policy_requires_more_facts_or_freshness", command: null });
  }

  const approvalRequired = pathway.approval_required === true || policy.decision === "require_approval";
  if (approvalRequired && (!approval || approval.status !== "approved" || !REF.test(approval.approval_ref || ""))) {
    return Object.freeze({
      state: approval && approval.status === "rejected" ? "denied" : "awaiting_authority",
      reason: approval && approval.status === "rejected" ? "approval_rejected" : "authorized_human_approval_required",
      command: null
    });
  }

  const command = Object.freeze({
    command_type: pathway.command_type,
    command_args_ref: pathway.command_args_ref,
    tenant_id: caseRecord.tenant_id,
    facility_id: caseRecord.facility_id,
    case_ref: caseRecord.case_ref,
    expected_version: caseRecord.version,
    idempotency_key: caseRecord.idempotency_key,
    correlation_id: caseRecord.correlation_id,
    pathway_id: pathway.id,
    pathway_version: pathway.version,
    pathway_sha256: pathway.sha256,
    policy_id: policy.policy_id,
    policy_version: policy.policy_version,
    policy_sha256: policy.policy_sha256
  });

  if (!execution) {
    return Object.freeze({ state: "ready_to_execute", reason: "preconditions_verified", command });
  }
  if (execution.status === "failed") {
    return Object.freeze({ state: "execution_failed", reason: "domain_command_failed", command: null });
  }
  if (execution.status === "unknown") {
    return Object.freeze({ state: "reconciliation_required", reason: "execution_outcome_unknown", command: null });
  }
  if (execution.status !== "accepted" || !REF.test(execution.result_ref || "") || !SHA256.test(execution.expected_state_sha256 || "")) {
    throw new ResolutionPlanningError("INVALID_EXECUTION_RESULT", "execution must be accepted with an opaque result reference and expected state hash");
  }

  if (!readback || readback.status === "unavailable") {
    return Object.freeze({ state: "verification_pending", reason: "authoritative_readback_unavailable", command: null });
  }
  if (readback.status === "mismatch") {
    return Object.freeze({ state: "reconciliation_required", reason: "authoritative_state_mismatch", command: null });
  }
  if (readback.status !== "verified" || !REF.test(readback.source_ref || "") || !SHA256.test(readback.actual_state_sha256 || "")) {
    return Object.freeze({ state: "verification_pending", reason: "authoritative_state_not_verified", command: null });
  }
  if (readback.actual_state_sha256 !== execution.expected_state_sha256) {
    return Object.freeze({ state: "reconciliation_required", reason: "authoritative_state_hash_mismatch", command: null });
  }

  return Object.freeze({
    state: "resolved",
    reason: "authoritative_readback_matches_expected_state",
    result_ref: execution.result_ref,
    verified_source_ref: readback.source_ref,
    command: null
  });
}
