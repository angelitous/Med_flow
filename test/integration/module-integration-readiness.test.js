import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { resolve } from "node:path";
import { validateModuleCatalog, satisfiesContractRange } from "../../src/integration/module-registry.js";
import { validateCurrentBase, validateMergePlan, validateStagedBranchRefs } from "../../scripts/check-integration-readiness.js";
import { createDomainEvent } from "../../src/integration/domain-events.js";
import { assertMedflowEventEnvelope, SUPPORTED_AGGREGATE_TYPES } from "../../src/integration/event-catalog.js";

const catalog = JSON.parse(await readFile(resolve("contracts/integration/v1/module-catalog.json"), "utf8"));
const plan = JSON.parse(await readFile(resolve("contracts/integration/v1/merge-plan.json"), "utf8"));

test("merge readiness accepts a current base that descends from the pinned integration snapshot", () => {
  const baseline = { branch: "integration/medflow-platform-train-20261223", commit: "a".repeat(40) };
  const planSnapshot = { baseline };
  const isAncestor = (ancestor, descendant) =>
    ancestor === baseline.commit && ["a".repeat(40), "b".repeat(40)].includes(descendant);
  assert.equal(validateCurrentBase(planSnapshot, {
    baseRef: baseline.branch, baseSha: baseline.commit, isAncestor
  }).valid, true);
  assert.equal(validateCurrentBase(planSnapshot, {
    baseRef: baseline.branch, baseSha: "b".repeat(40), isAncestor
  }).valid, true, "the integration branch may advance after the snapshot is merged");
  assert.equal(validateCurrentBase(planSnapshot, {
    baseRef: baseline.branch, baseSha: "c".repeat(40), isAncestor
  }).errors.includes("merge_plan_snapshot_not_in_current_base_history"), true);
  assert.equal(validateCurrentBase(planSnapshot, {
    baseRef: "main", baseSha: baseline.commit, isAncestor
  }).errors.includes("merge_plan_base_branch_mismatch"), true);
  assert.equal(validateCurrentBase(planSnapshot, {}).checked, false);
});


test("merge readiness permits only explicitly planned stacked feature PRs with verified ancestry", () => {
  const baseline = { branch: "integration", commit: "a".repeat(40) };
  const parentBase = "b".repeat(40);
  const parentHead = "c".repeat(40);
  const childHead = "d".repeat(40);
  const planSnapshot = {
    baseline,
    sequence: [
      {
        pullRequest: 107,
        branch: "feature-parent",
        baseBranch: "integration",
        baseSha: parentBase,
        headSha: parentHead
      }
    ],
    approvedStacks: [{
      parentPullRequest: 107,
      branch: "feature-child",
      baseBranch: "feature-parent",
      baseSha: parentHead,
      sharedFiles: ["README.md"],
      notes: "Explicit child-to-parent relationship"
    }]
  };
  const ancestors = new Set([
    baseline.commit + ":" + parentBase,
    baseline.commit + ":" + parentHead,
    parentBase + ":" + parentHead,
    parentHead + ":" + childHead
  ]);
  const isAncestor = (ancestor, descendant) =>
    ancestor === descendant || ancestors.has(ancestor + ":" + descendant);

  const stacked = validateCurrentBase(planSnapshot, {
    baseRef: "feature-parent",
    baseSha: parentHead,
    headRef: "feature-child",
    headSha: childHead,
    isAncestor
  });
  assert.equal(stacked.valid, true, stacked.errors.join(","));

  const undeclaredStack = validateCurrentBase(planSnapshot, {
    baseRef: "unlisted-parent",
    baseSha: parentHead,
    headRef: "feature-child",
    headSha: childHead,
    isAncestor
  });
  assert.ok(undeclaredStack.errors.includes("merge_plan_base_branch_mismatch"));

  const staleParentBase = validateCurrentBase(planSnapshot, {
    baseRef: "feature-parent",
    baseSha: "e".repeat(40),
    headRef: "feature-child",
    headSha: childHead,
    isAncestor
  });
  assert.ok(staleParentBase.errors.includes("staged_pr_base_sha_stale"));

  const childMissingParent = validateCurrentBase(planSnapshot, {
    baseRef: "feature-parent",
    baseSha: parentHead,
    headRef: "feature-child",
    headSha: "e".repeat(40),
    isAncestor
  });
  assert.ok(childMissingParent.errors.includes("staged_pr_head_does_not_contain_current_base"));
});

test("merge readiness validates integration promotion against PR head, not main history", () => {
  const baseline = { branch: "integration/medflow-platform-train-20261223", commit: "a".repeat(40) };
  const planSnapshot = { baseline };
  const mainSha = "c".repeat(40);
  const candidateSha = "b".repeat(40);
  const ancestors = new Set([
    [baseline.commit, candidateSha].join(":"),
    [mainSha, candidateSha].join(":")
  ]);
  const isAncestor = (ancestor, descendant) =>
    ancestor === descendant || ancestors.has(ancestor + ":" + descendant);

  const valid = validateCurrentBase(planSnapshot, {
    baseRef: "main", baseSha: mainSha, headRef: baseline.branch, headSha: candidateSha, isAncestor
  });
  assert.equal(valid.valid, true, valid.errors.join(","));

  const staleSnapshot = validateCurrentBase(planSnapshot, {
    baseRef: "main", baseSha: mainSha, headRef: baseline.branch, headSha: "d".repeat(40), isAncestor
  });
  assert.ok(staleSnapshot.errors.includes("merge_plan_snapshot_not_in_candidate_history"));

  const staleMain = validateCurrentBase(planSnapshot, {
    baseRef: "main", baseSha: "e".repeat(40), headRef: baseline.branch, headSha: candidateSha, isAncestor
  });
  assert.ok(staleMain.errors.includes("current_base_not_in_integration_candidate_history"));
});

test("staged module refs must match pinned PR heads, contain base commits and preserve behind counts", () => {
  const planFixture = {
    baseline: { branch: "integration", commit: "a".repeat(40) },
    sequence: [
      {
        pullRequest: 76, branch: "topic-clinical", headSha: "b".repeat(40),
        baseBranch: "integration", baseSha: "0".repeat(40),
        commitsBehindTargetBase: 2, commitsBehindIntegrationSnapshot: 2
      },
      {
        pullRequest: 79, branch: "topic-piset-child", headSha: "c".repeat(40),
        baseBranch: "topic-piset", baseSha: "d".repeat(40),
        commitsBehindTargetBase: 0, commitsBehindIntegrationSnapshot: 4
      }
    ]
  };
  const refs = new Map([
    ["refs/remotes/origin/integration", "a".repeat(40)],
    ["refs/remotes/origin/topic-clinical", "b".repeat(40)],
    ["refs/remotes/origin/topic-piset", "d".repeat(40)],
    ["refs/remotes/origin/topic-piset-child", "c".repeat(40)]
  ]);
  const ancestors = new Set([
    ["0".repeat(40), "b".repeat(40)].join(":"),
    ["0".repeat(40), "a".repeat(40)].join(":"),
    ["d".repeat(40), "c".repeat(40)].join(":"),
    ["d".repeat(40), "d".repeat(40)].join(":")
  ]);
  const counts = new Map([
    ["b".repeat(40)+":"+"a".repeat(40), 2],
    ["b".repeat(40)+":"+"a".repeat(40), 2],
    ["c".repeat(40)+":"+"d".repeat(40), 0],
    ["c".repeat(40)+":"+"a".repeat(40), 4]
  ]);
  const inspect = () => validateStagedBranchRefs(planFixture, {
    resolveRef: ref => refs.get(ref) ?? null,
    isAncestor: (ancestor, descendant) => ancestor === descendant || ancestors.has(ancestor + ":" + descendant),
    countBehind: (head, target) => counts.get(head + ":" + target) ?? 0
  });
  assert.equal(inspect().valid, true, inspect().errors.join(","));

  // The target integration branch may advance after the pinned snapshot is merged.
  refs.set("refs/remotes/origin/integration", "e".repeat(40));
  ancestors.add("a".repeat(40) + ":" + "e".repeat(40));
  ancestors.add("0".repeat(40) + ":" + "e".repeat(40));
  counts.set("b".repeat(40) + ":" + "e".repeat(40), 99);
  assert.equal(inspect().valid, true, "behind counts remain pinned to the integration snapshot");
  refs.set("refs/remotes/origin/integration", "a".repeat(40));

  refs.set("refs/remotes/origin/topic-clinical", "e".repeat(40));
  assert.ok(inspect().errors.includes("staged_pr_head_sha_stale:76"));
  refs.set("refs/remotes/origin/topic-clinical", "b".repeat(40));

  counts.set("b".repeat(40)+":"+"a".repeat(40), 5);
  assert.ok(inspect().errors.includes("staged_pr_target_behind_count_stale:76"));
  counts.set("b".repeat(40)+":"+"a".repeat(40), 2);

  refs.delete("refs/remotes/origin/topic-piset-child");
  assert.ok(inspect().errors.includes("staged_pr_branch_missing:79"));
});

test("module catalog resolves a deterministic dependency-first merge order", () => {
  const result = validateModuleCatalog(catalog);
  assert.equal(result.valid, true, result.errors.join(","));
  assert.ok(result.mergeOrder.indexOf("clinical-intelligence") > result.mergeOrder.indexOf("patient-administration"));
  assert.ok(result.mergeOrder.indexOf("population-health-signals") < result.mergeOrder.indexOf("population-alert-provenance"));
});

test("semver compatibility supports caret, tilde and exact contract ranges", () => {
  assert.equal(satisfiesContractRange("1.4.2", "^1.0.0"), true);
  assert.equal(satisfiesContractRange("2.0.0", "^1.0.0"), false);
  assert.equal(satisfiesContractRange("1.4.2", "~1.4.0"), true);
  assert.equal(satisfiesContractRange("1.5.0", "~1.4.0"), false);
  assert.equal(satisfiesContractRange("1.4.2", "=1.4.2"), true);
  assert.equal(satisfiesContractRange("1.4.3", "=1.4.2"), false);
  assert.equal(satisfiesContractRange("0.2.9", "^0.2.0"), true);
  assert.equal(satisfiesContractRange("0.3.0", "^0.2.0"), false);
  assert.equal(satisfiesContractRange("1.2.0", "^0.2.0"), false);
  assert.equal(satisfiesContractRange("0.0.3", "^0.0.3"), true);
  assert.equal(satisfiesContractRange("0.0.4", "^0.0.3"), false);
  assert.equal(satisfiesContractRange("0.1.0", "^0.0.3"), false);
  assert.equal(satisfiesContractRange("1.4.2", "1.4.2"), false);

});


test("completed integration modules preserve source PR traceability and require domain-owned ADR migration policy", () => {
  const pendingModules = catalog.modules.filter(module => module.status === "pending_pr");
  assert.equal(pendingModules.length, 0, "the combined candidate must not leave staged modules unimplemented");
  const sourcePullRequests = new Set(plan.sequence.map(item => item.pullRequest));
  for (const pullRequest of [76, 77, 78, 79, 95]) {
    assert.ok(sourcePullRequests.has(pullRequest), "source PR #" + pullRequest + " must remain traceable until canonical acceptance");
  }
  const workforceCensus = catalog.modules.find(module => module.moduleId === "workforce-census");
  assert.equal(workforceCensus.status, "implemented");
  assert.equal(workforceCensus.migrationPolicy, "requires_cross_domain_adr");
  const invalid = structuredClone(catalog);
  invalid.modules.find(module => module.moduleId === "population-health-signals").migrationPolicy = "unreviewed";
  assert.ok(validateModuleCatalog(invalid).errors.some(error => error.startsWith("invalid_migration_policy:")));
});

test("domain ownership permits cross-domain reads but forbids cross-domain writes", () => {
  const crossWrite = structuredClone(catalog);
  crossWrite.modules.find(module => module.moduleId === "workforce-census").writesTo.push("workforce");
  assert.ok(validateModuleCatalog(crossWrite).errors.some(error => error.startsWith("cross_domain_write_forbidden:workforce-census")));

  const unknownRead = structuredClone(catalog);
  unknownRead.modules.find(module => module.moduleId === "workforce-census").readsFrom.push("finance");
  assert.ok(validateModuleCatalog(unknownRead).errors.some(error => error.startsWith("unknown_read_domain:workforce-census->finance")));

  const missingDependency = structuredClone(catalog);
  const workforceCensus = missingDependency.modules.find(module => module.moduleId === "workforce-census");
  workforceCensus.dependsOn = workforceCensus.dependsOn.filter(dependency => dependency.moduleId !== "workforce");
  assert.ok(validateModuleCatalog(missingDependency).errors.some(error => error.startsWith("missing_domain_read_dependency:workforce-census->workforce")));
});



test("same-domain extensions share one root owner through an explicit dependency path", () => {
  const extended = structuredClone(catalog);
  extended.modules.push({
    moduleId: "clinical-learning-audit-extension",
    owner: "clinical-intelligence",
    contractVersion: "1.0.0",
    status: "implemented",
    requiredPaths: [],
    dependsOn: [{ moduleId: "clinical-diagnostic-learning-gate", contractRange: "^1.0.0" }],
    domainId: "clinical-intelligence",
    readsFrom: ["clinical-intelligence"],
    writesTo: ["clinical-intelligence"],
    migrationPolicy: "none"
  });
  const valid = validateModuleCatalog(extended);
  assert.equal(valid.valid, true, valid.errors.join(","));

  const duplicateOwner = structuredClone(extended);
  duplicateOwner.modules.push({
    moduleId: "clinical-intelligence-second-owner",
    owner: "clinical-intelligence",
    contractVersion: "1.0.0",
    status: "implemented",
    requiredPaths: [],
    dependsOn: [],
    domainId: "clinical-intelligence",
    readsFrom: [],
    writesTo: ["clinical-intelligence"],
    migrationPolicy: "none"
  });
  assert.ok(validateModuleCatalog(duplicateOwner).errors.includes("duplicate_domain_owner:clinical-intelligence"));

  const wrongTeam = structuredClone(extended);
  wrongTeam.modules.find(module => module.moduleId === "clinical-learning-audit-extension").owner = "other-team";
  assert.ok(validateModuleCatalog(wrongTeam).errors.some(error =>
    error.startsWith("domain_owner_mismatch:clinical-learning-audit-extension->")
  ));
});

test("module catalog JSON Schema validates contract shape; runtime enforces cross-domain writes", async () => {
  const schema = JSON.parse(await readFile(resolve("contracts/integration/v1/module-catalog.schema.json"), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const check = ajv.compile(schema);
  assert.equal(check(catalog), true, JSON.stringify(check.errors));
  const crossWrite = structuredClone(catalog);
  crossWrite.modules.find(module => module.moduleId === "workforce-census").writesTo.push("workforce");
  // JSON Schema checks portable structure. Relational domain ownership is enforced by validateModuleCatalog.
  assert.equal(check(crossWrite), true);
  assert.ok(validateModuleCatalog(crossWrite).errors.some(error =>
    error.startsWith("cross_domain_write_forbidden:workforce-census")
  ));
});

test("module catalog rejects missing dependencies, duplicate modules and cycles", () => {
  const duplicate = structuredClone(catalog);
  duplicate.modules.push(structuredClone(duplicate.modules[0]));
  assert.equal(validateModuleCatalog(duplicate).valid, false);
  const missing = structuredClone(catalog);
  missing.modules[0].dependsOn.push({ moduleId: "not-installed", contractRange: "^1.0.0" });
  assert.ok(validateModuleCatalog(missing).errors.some(error => error.startsWith("missing_dependency:")));
  const cycle = structuredClone(catalog);
  cycle.modules[0].dependsOn.push({ moduleId: "piset", contractRange: "^1.0.0" });
  assert.ok(validateModuleCatalog(cycle).errors.some(error => error.startsWith("dependency_cycle:")));
});

test("merge plan JSON Schema pins each PR head, base and rebase status", async () => {
  const schema = JSON.parse(await readFile(resolve("contracts/integration/v1/merge-plan.schema.json"), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  assert.equal(validate(plan), true, JSON.stringify(validate.errors));
  const unpinned = structuredClone(plan);
  delete unpinned.sequence[0].headSha;
  assert.equal(validate(unpinned), false);
  const invalidStatus = structuredClone(plan);
  invalidStatus.sequence[0].mergeStatus = "ready";
  assert.equal(validate(invalidStatus), false);
  const stagedOnIntegration = structuredClone(plan);
  stagedOnIntegration.sequence.find(item => item.pullRequest === 107).mergeStatus = "staged_on_integration";
  assert.equal(validate(stagedOnIntegration), true, JSON.stringify(validate.errors));
  const genericStackedStatus = structuredClone(plan);
  genericStackedStatus.sequence.find(item => item.pullRequest === 79).mergeStatus = "stacked_on_pr_107";
  assert.equal(validate(genericStackedStatus), true, JSON.stringify(validate.errors));
});

test("merge plan captures PR dependencies, shared paths and mandatory merge gates", () => {
  const result = validateMergePlan(plan, catalog);
  assert.equal(result.valid, true, result.errors.join(","));
  const invalid = structuredClone(plan);
  invalid.sequence.find(item => item.pullRequest === 79).after = [];
  assert.equal(validateMergePlan(invalid, catalog).valid, false); // staged module dependency must also be declared in the merge plan
  invalid.sequence.find(item => item.pullRequest === 78).after = [79];
  invalid.sequence.find(item => item.pullRequest === 79).after = [78];
  assert.equal(validateMergePlan(invalid, catalog).valid, false);

  const missingStackParent = structuredClone(plan);
  missingStackParent.approvedStacks = [{
    parentPullRequest: 999,
    branch: "feature-child",
    baseBranch: "feature-parent",
    baseSha: "c".repeat(40),
    sharedFiles: ["README.md"],
    notes: "Invalid synthetic fixture: parent PR is deliberately absent"
  }];
  assert.ok(validateMergePlan(missingStackParent, catalog).errors.includes("approved_stacked_pr_parent_pin_mismatch:999"));

  const wrongSharedOrder = structuredClone(plan);
  wrongSharedOrder.sharedPathOwners["src/piset/repository.js"] = [77, 78, 79];
  assert.equal(validateMergePlan(wrongSharedOrder, catalog).valid, false);
});

test("domain event producer and consumer share aggregate-type contract", () => {
  const context = {
    tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    facilityId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    actorIssuer: "https://issuer.test/",
    actorSubject: "synthetic-actor"
  };
  for (const aggregateType of ["clinical_assessment", "clinical_outcome", "clinical_learning_governance"]) {
    const event = createDomainEvent(context, {
      aggregateType,
      aggregateId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      aggregateVersion: 1,
      eventType: "com.medflow.clinical.learning.updated.v1",
      correlationId: "correlation-1"
    });
    assert.equal(assertMedflowEventEnvelope(event), true);
    assert.ok(SUPPORTED_AGGREGATE_TYPES.includes(aggregateType));
    assert.equal(event.classification, "clinical");
  }
});

test("domain event rejects incompatible aggregate identifiers and unversioned event types", () => {
  const context = {
    tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    facilityId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    actorIssuer: "https://issuer.test/",
    actorSubject: "synthetic-actor"
  };
  assert.throws(() => createDomainEvent(context, {
    aggregateType: "clinical_outcome",
    aggregateId: "patient-123",
    aggregateVersion: 1,
    eventType: "clinical.outcome.reconciled",
    correlationId: "corr"
  }), /UUID/);
  assert.throws(() => createDomainEvent(context, {
    aggregateType: "clinical_outcome",
    aggregateId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    aggregateVersion: 1,
    eventType: "clinical.outcome.reconciled",
    correlationId: "corr"
  }), /eventType/);
});

test("version 2 JSON schema permits the producer aggregate set and rejects unknown aggregate types", async () => {
  const schema = JSON.parse(await readFile(resolve("contracts/v2/event-envelope.schema.json"), "utf8"));
  assert.deepEqual(schema.properties.aggregatetype.enum, [...SUPPORTED_AGGREGATE_TYPES]);
});


test("current HPSIE PR #123 is pinned to the exact validated PR #108 integration head", () => {
  const parent = plan.sequence.find(item => item.pullRequest === 108);
  const stack = plan.approvedStacks.find(item =>
    item.parentPullRequest === 108 &&
    item.branch === "feat/hpsie-foundation-current-train-20261231"
  );
  assert.ok(parent, "current parent integration PR must be registered in the merge plan");
  assert.ok(stack, "HPSIE PR #123 must be an explicit approved stack");
  assert.equal(parent.branch, "integration/clinical-contract-mobile-first-20261225");
  assert.equal(parent.headSha, "358e75c6cad8379ab3600f656b3c311c5869f9f8");
  assert.equal(stack.baseBranch, parent.branch);
  assert.equal(stack.baseSha, parent.headSha);
  assert.deepEqual(stack.sharedFiles, []);

  const candidateHead = "f".repeat(40);
  const ancestry = new Set([
    [plan.baseline.commit, parent.baseSha].join(":"),
    [plan.baseline.commit, parent.headSha].join(":"),
    [parent.baseSha, parent.headSha].join(":"),
    [parent.headSha, candidateHead].join(":")
  ]);
  const isAncestor = (ancestor, descendant) =>
    ancestor === descendant || ancestry.has(ancestor + ":" + descendant);
  const result = validateCurrentBase(plan, {
    baseRef: stack.baseBranch,
    baseSha: stack.baseSha,
    headRef: stack.branch,
    headSha: candidateHead,
    isAncestor
  });
  assert.equal(result.valid, true, result.errors.join(","));
  assert.equal(validateMergePlan(plan, catalog).valid, true);
});
