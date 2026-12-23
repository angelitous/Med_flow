import test from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { buildExecutionPlan, validateBacklog } from "../../scripts/engineering-loop.mjs";

function task(id, overrides = {}) {
  return {
    id,
    title: "Task " + id,
    workstream: "Test",
    priority: "P1",
    executionClass: "engineering",
    state: "queued",
    dependsOn: [],
    acceptance: ["Behavior is verified."],
    requiredEvidence: ["ci"],
    humanApprovalRequired: false,
    acceptedBy: null,
    evidence: [],
    blockers: [],
    ...overrides
  };
}
const backlog = tasks => ({ schemaVersion: "1.0.0", repository: "test/repo", tasks });

test("selects only dependency-ready tasks and orders P0 before P1", () => {
  const input = backlog([
    task("A", { priority: "P0" }),
    task("B", { dependsOn: ["A"] }),
    task("C", { priority: "P1" })
  ]);
  assert.deepEqual(validateBacklog(input), []);
  const plan = buildExecutionPlan(input, 2);
  assert.deepEqual(plan.nextTasks.map(item => item.id), ["A", "C"]);
  assert.deepEqual(plan.dependencyBlocked, [{ id: "B", waitingFor: ["A"] }]);
  assert.equal(plan.allDone, false);
});

test("rejects duplicate IDs and unknown dependencies", () => {
  const errors = validateBacklog(backlog([task("A", { dependsOn: ["MISSING"] }), task("A")]));
  assert.ok(errors.some(error => error.includes("Duplicate task id: A")));
  assert.ok(errors.some(error => error.includes("unknown dependency MISSING")));
});

test("rejects dependency cycles", () => {
  const input = backlog([task("A", { dependsOn: ["B"] }), task("B", { dependsOn: ["A"] })]);
  assert.ok(validateBacklog(input).some(error => error.includes("Dependency cycle detected")));
});

test("requires every declared evidence class before completion", () => {
  const input = backlog([task("A", {
    state: "done",
    requiredEvidence: ["ci", "security_review"],
    evidence: [{ kind: "ci", ref: "https://example.test/run/1", summary: "CI passed." }]
  })]);
  assert.ok(validateBacklog(input).some(error => error.includes("missing evidence kind security_review")));
});

test("requires an independent acceptance identity for approval-gated work", () => {
  const input = backlog([task("A", {
    state: "done",
    humanApprovalRequired: true,
    evidence: [{ kind: "ci", ref: "https://example.test/run/1", summary: "CI passed." }]
  })]);
  assert.ok(validateBacklog(input).some(error => error.includes("without acceptedBy")));
});

test("does not call externally blocked tasks complete or spin without work", () => {
  const input = backlog([task("A", {
    state: "blocked_external",
    executionClass: "institution",
    blockers: ["Hospital IdP is not provisioned."]
  })]);
  assert.deepEqual(validateBacklog(input), []);
  const plan = buildExecutionPlan(input);
  assert.equal(plan.allDone, false);
  assert.equal(plan.nextTasks.length, 0);
  assert.equal(plan.stopReason, "WAITING_FOR_EXTERNAL_EVIDENCE_OR_DEPENDENCY");
});

test("reports complete only for evidence-backed done tasks", () => {
  const input = backlog([task("A", {
    state: "done",
    evidence: [{ kind: "ci", ref: "https://example.test/run/1", summary: "CI passed." }]
  })]);
  assert.deepEqual(validateBacklog(input), []);
  const plan = buildExecutionPlan(input);
  assert.equal(plan.allDone, true);
  assert.equal(plan.stopReason, "ALL_TASKS_ACCEPTED");
  assert.equal(plan.completionRatio, 1);
});

test("rejects invalid plan limits", () => {
  assert.throws(() => buildExecutionPlan(backlog([task("A")]), 0), RangeError);
});

test("the committed MEDFLOW backlog validates as a dependency graph", async () => {
  const contents = await readFile(new URL("../../docs/roadmap/closed-loop-engineering-backlog.json", import.meta.url), "utf8");
  const actualBacklog = JSON.parse(contents);
  assert.equal(actualBacklog.tasks.length, 44);
  assert.deepEqual(validateBacklog(actualBacklog), []);
  const plan = buildExecutionPlan(actualBacklog);
  assert.equal(plan.allDone, false);
  assert.equal(plan.stopReason, "RESUME_IN_PROGRESS_TASKS");
  assert.ok(plan.inProgress.length > 0);
});
