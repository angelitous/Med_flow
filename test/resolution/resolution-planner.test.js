import test from "node:test";
import assert from "node:assert/strict";
import { planCaseResolution, ResolutionPlanningError } from "../../simulation/resolution/resolution-planner.js";

const now = "2026-12-21T12:00:00.000Z";
const base = {
  now,
  caseRecord: {
    case_ref: "urn:medflow:case:case-001",
    tenant_id: "tenant-qro",
    facility_id: "facility-a",
    version: 4,
    idempotency_key: "00000000-0000-4000-8000-000000000001",
    correlation_id: "00000000-0000-4000-8000-000000000002"
  },
  pathway: {
    id: "maintenance-work-order",
    version: "1.0.0",
    status: "approved",
    sha256: "a".repeat(64),
    required_evidence: [
      { key: "asset_record", max_age_seconds: 86400 },
      { key: "request_record", max_age_seconds: 86400 }
    ],
    approval_required: true,
    command_type: "maintenance.work_order.create",
    command_args_ref: "urn:medflow:command-arguments:args-0001"
  },
  evidence: [
    {
      key: "asset_record",
      status: "accepted",
      source_ref: "urn:medflow:asset:asset-001",
      sha256: "b".repeat(64),
      observed_at: "2026-12-21T11:00:00.000Z"
    },
    {
      key: "request_record",
      status: "accepted",
      source_ref: "urn:medflow:maintenance-request:request-001",
      sha256: "c".repeat(64),
      observed_at: "2026-12-21T11:05:00.000Z"
    }
  ],
  policy: {
    decision: "allow",
    policy_id: "maintenance-policy",
    policy_version: "1.0.0",
    policy_sha256: "d".repeat(64),
    evaluated_at: "2026-12-21T11:59:00.000Z",
    expires_at: "2026-12-21T12:05:00.000Z"
  }
};

test("blocks unapproved or unhashed pathways", () => {
  const input = structuredClone(base);
  input.pathway.status = "draft";
  assert.throws(
    () => planCaseResolution(input),
    error => error instanceof ResolutionPlanningError && error.code === "PATHWAY_NOT_APPROVED"
  );
});

test("waits for missing or stale evidence instead of preparing a command", () => {
  const missing = structuredClone(base);
  missing.evidence = missing.evidence.slice(0, 1);
  const missingResult = planCaseResolution(missing);
  assert.equal(missingResult.state, "awaiting_evidence");
  assert.equal(missingResult.command, null);

  const stale = structuredClone(base);
  stale.evidence[0].observed_at = "2026-12-19T00:00:00.000Z";
  assert.equal(planCaseResolution(stale).state, "awaiting_evidence");

  const future = structuredClone(base);
  future.evidence[0].observed_at = "2026-12-22T12:00:00.000Z";
  assert.equal(planCaseResolution(future).state, "needs_human_review");
});

test("routes conflicting evidence to human review", () => {
  const input = structuredClone(base);
  input.evidence[0].status = "conflict";
  const result = planCaseResolution(input);
  assert.equal(result.state, "needs_human_review");
  assert.equal(result.command, null);
});

test("policy denial and deferral never produce executable commands", () => {
  const denied = structuredClone(base);
  denied.policy.decision = "deny";
  assert.equal(planCaseResolution(denied).state, "denied");
  assert.equal(planCaseResolution(denied).command, null);

  const deferred = structuredClone(base);
  deferred.policy.decision = "defer";
  assert.equal(planCaseResolution(deferred).state, "deferred");
  assert.equal(planCaseResolution(deferred).command, null);
});

test("requires an approved human authority before preparing a restricted command", () => {
  const input = structuredClone(base);
  assert.equal(planCaseResolution(input).state, "awaiting_authority");
  input.approval = {
    status: "approved",
    approval_ref: "urn:medflow:approval:approval-001"
  };
  const result = planCaseResolution(input);
  assert.equal(result.state, "ready_to_execute");
  assert.equal(result.command.command_type, "maintenance.work_order.create");
  assert.equal(result.command.expected_version, 4);
  assert.equal(result.command.command_args_ref, "urn:medflow:command-arguments:args-0001");
});

test("rejects arbitrary domain commands", () => {
  const input = structuredClone(base);
  input.pathway.command_type = "database.sql.execute";
  assert.throws(
    () => planCaseResolution(input),
    error => error instanceof ResolutionPlanningError && error.code === "COMMAND_NOT_ALLOWLISTED"
  );
});

test("requires authoritative readback before declaring a case resolved", () => {
  const input = structuredClone(base);
  input.approval = {
    status: "approved",
    approval_ref: "urn:medflow:approval:approval-001"
  };
  input.execution = {
    status: "accepted",
    result_ref: "urn:medflow:command-result:result-001",
    expected_state_sha256: "e".repeat(64)
  };
  input.readback = {
    status: "verified",
    source_ref: "urn:medflow:maintenance-ledger:work-order-001",
    actual_state_sha256: "f".repeat(64)
  };
  assert.equal(planCaseResolution(input).state, "reconciliation_required");
  input.readback.actual_state_sha256 = "e".repeat(64);
  const resolved = planCaseResolution(input);
  assert.equal(resolved.state, "resolved");
  assert.equal(resolved.command, null);
});

test("treats unknown command outcome as reconciliation, not success", () => {
  const input = structuredClone(base);
  input.approval = {
    status: "approved",
    approval_ref: "urn:medflow:approval:approval-001"
  };
  input.execution = { status: "unknown" };
  assert.equal(planCaseResolution(input).state, "reconciliation_required");
});

test("rejects expired policy evaluations", () => {
  const input = structuredClone(base);
  input.policy.evaluated_at = "2026-12-21T11:00:00.000Z";
  input.policy.evaluated_at = "2026-12-21T11:00:00.000Z";
  input.policy.expires_at = "2026-12-21T11:59:00.000Z";
  assert.throws(
    () => planCaseResolution(input),
    error => error instanceof ResolutionPlanningError && error.code === "POLICY_EXPIRED"
  );
});
