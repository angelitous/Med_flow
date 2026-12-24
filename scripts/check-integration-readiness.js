import { readFile, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { buildMergeReadinessReport, validateModuleCatalog } from "../src/integration/module-registry.js";
import { SUPPORTED_AGGREGATE_TYPES, EVENT_TYPE_PATTERN } from "../src/integration/event-catalog.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");

async function readJson(relativePath) {
  return JSON.parse(await readFile(resolve(root, relativePath), "utf8"));
}

async function pathExists(relativePath) {
  try {
    const target = resolve(root, relativePath);
    if (!target.startsWith(root + sep)) return false;
    await stat(target);
    return true;
  } catch {
    return false;
  }
}


export function validateCurrentBase(plan, {
  baseRef, baseSha, headRef, headSha, isAncestor
} = {}) {
  if (!baseRef) return { valid: true, checked: false, errors: [] };
  const errors = [];
  const integrationBranch = plan?.baseline?.branch;
  if (baseRef === integrationBranch) {
    // Feature PR: the target integration branch must still contain the pinned snapshot.
    if (typeof isAncestor !== "function" || !baseSha ||
        !isAncestor(plan?.baseline?.commit, baseSha)) {
      errors.push("merge_plan_snapshot_not_in_current_base_history");
    }
  } else if (headRef === integrationBranch) {
    // Promotion PR: the current target base and pinned snapshot must both precede the candidate head.
    if (typeof isAncestor !== "function" || !baseSha || !headSha) {
      errors.push("integration_candidate_ancestry_unavailable");
    } else {
      if (!isAncestor(plan?.baseline?.commit, headSha)) {
        errors.push("merge_plan_snapshot_not_in_candidate_history");
      }
      if (!isAncestor(baseSha, headSha)) {
        errors.push("current_base_not_in_integration_candidate_history");
      }
    }
  } else {
    const stackedBase = (plan?.stackedBases || []).find(item => item.branch === baseRef);
    if (!stackedBase) {
      errors.push("merge_plan_base_branch_mismatch");
    } else if (typeof isAncestor !== "function" || !baseSha || !headSha) {
      errors.push("stacked_pr_ancestry_unavailable");
    } else {
      if (baseSha !== stackedBase.headSha) errors.push("stacked_parent_base_sha_stale:" + stackedBase.pullRequest);
      if (!isAncestor(baseSha, headSha)) errors.push("stacked_pr_base_not_in_candidate_history");
      if (!isAncestor(plan?.baseline?.commit, headSha)) errors.push("merge_plan_snapshot_not_in_candidate_history");
      if (!isAncestor(stackedBase.baseSha, stackedBase.headSha)) errors.push("stacked_parent_base_not_in_parent_history:" + stackedBase.pullRequest);
    }
  }
  return { valid: errors.length === 0, checked: true, errors };
}

export function validateStagedBranchRefs(plan, {
  resolveRef,
  isAncestor,
  countBehind
} = {}) {
  const errors = [];
  if (typeof resolveRef !== "function" || typeof isAncestor !== "function" ||
      typeof countBehind !== "function") {
    return { valid: false, errors: ["staged_branch_git_inspector_required"] };
  }
  const integrationRef = "refs/remotes/origin/" + plan?.baseline?.branch;
  const integrationSha = resolveRef(integrationRef);
  if (!integrationSha) {
    errors.push("integration_base_ref_missing");
    return { valid: false, errors };
  }
  if (!isAncestor(plan.baseline.commit, integrationSha)) {
    errors.push("integration_base_no_longer_contains_snapshot");
  }
  for (const item of plan.sequence || []) {
    const headRef = "refs/remotes/origin/" + item.branch;
    const targetBaseRef = "refs/remotes/origin/" + item.baseBranch;
    const actualHead = resolveRef(headRef);
    const actualBase = resolveRef(targetBaseRef);
    if (!actualHead) {
      errors.push("staged_pr_branch_missing:" + item.pullRequest);
      continue;
    }
    if (!actualBase) {
      errors.push("staged_pr_base_branch_missing:" + item.pullRequest);
      continue;
    }
    if (actualHead !== item.headSha) {
      errors.push("staged_pr_head_sha_stale:" + item.pullRequest);
    }
    if (item.baseBranch === plan.baseline.branch) {
      if (!isAncestor(item.baseSha, plan.baseline.commit)) {
        errors.push("staged_pr_base_sha_not_in_integration_snapshot:" + item.pullRequest);
      }
    } else if (!isAncestor(item.baseSha, actualBase)) {
      errors.push("staged_pr_base_sha_not_in_target_history:" + item.pullRequest);
    }
    if (!isAncestor(item.baseSha, actualHead)) {
      errors.push("staged_pr_head_does_not_contain_base:" + item.pullRequest);
    }
    const targetBaseForCount = item.baseBranch === plan.baseline.branch
      ? plan.baseline.commit
      : actualBase;
    const behindTarget = countBehind(actualHead, targetBaseForCount);
    if (behindTarget !== item.commitsBehindTargetBase) {
      errors.push("staged_pr_target_behind_count_stale:" + item.pullRequest);
    }
    const behindIntegration = countBehind(actualHead, plan.baseline.commit);
    if (behindIntegration !== item.commitsBehindIntegrationSnapshot) {
      errors.push("staged_pr_integration_behind_count_stale:" + item.pullRequest);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function validateMergePlan(plan, catalog) {
  const errors = [];
  if (!plan || plan.schemaVersion !== "medflow.merge-plan.v1" ||
      !Array.isArray(plan.sequence) || !plan.baseline?.branch ||
      !/^[a-f0-9]{40}$/.test(plan.baseline.commit || "")) {
    return { valid: false, errors: ["invalid_merge_plan_root"] };
  }
  if (!Array.isArray(plan.stackedBases)) {
    errors.push("stacked_base_allowlist_required");
  } else {
    const stackedBranches = new Set();
    const stackedPullRequests = new Set();
    for (const item of plan.stackedBases) {
      if (!Number.isInteger(item.pullRequest) || item.pullRequest < 1 ||
          typeof item.branch !== "string" || !item.branch ||
          typeof item.baseBranch !== "string" || !item.baseBranch ||
          !/^[a-f0-9]{40}$/.test(item.baseSha || "") ||
          !/^[a-f0-9]{40}$/.test(item.headSha || "")) {
        errors.push("invalid_stacked_base_reference");
        continue;
      }
      if (stackedBranches.has(item.branch)) errors.push("duplicate_stacked_base_branch:" + item.branch);
      if (stackedPullRequests.has(item.pullRequest)) errors.push("duplicate_stacked_base_pr:" + item.pullRequest);
      stackedBranches.add(item.branch);
      stackedPullRequests.add(item.pullRequest);
    }
  }
  const entries = new Map();
  for (const item of plan.sequence) {
    if (!Number.isInteger(item.pullRequest) || item.pullRequest < 1 ||
        typeof item.branch !== "string" || !Array.isArray(item.after) ||
        !Array.isArray(item.sharedFiles) ||
        typeof item.baseBranch !== "string" ||
        !/^[a-f0-9]{40}$/.test(item.baseSha || "") ||
        !/^[a-f0-9]{40}$/.test(item.headSha || "") ||
        !Number.isInteger(item.commitsBehindTargetBase) || item.commitsBehindTargetBase < 0 ||
        !Number.isInteger(item.commitsBehindIntegrationSnapshot) || item.commitsBehindIntegrationSnapshot < 0 ||
        !["needs_rebase", "stacked_on_pr_77"].includes(item.mergeStatus)) {
      errors.push("invalid_merge_sequence_entry");
      continue;
    }
    if (item.mergeStatus === "stacked_on_pr_77" && !item.after.includes(77)) {
      errors.push("stacked_pr_missing_parent_dependency:" + item.pullRequest);
    }
    if (entries.has(item.pullRequest)) errors.push("duplicate_pull_request:" + item.pullRequest);
    entries.set(item.pullRequest, item);
  }
  const positions = new Map(plan.sequence.map((item, index) => [item.pullRequest, index]));
  for (const item of plan.sequence) {
    for (const dependency of item.after || []) {
      if (!entries.has(dependency)) {
        errors.push("missing_pr_dependency:" + item.pullRequest + "->" + dependency);
      } else if (positions.get(dependency) >= positions.get(item.pullRequest)) {
        errors.push("invalid_pr_merge_order:" + dependency + "->" + item.pullRequest);
      }
    }
  }
  const pendingById = new Map((catalog?.modules || [])
    .filter(module => module.status === "pending_pr")
    .map(module => [module.moduleId, module]));
  for (const module of catalog?.modules || []) {
    if (module.status !== "pending_pr") continue;
    const planEntry = entries.get(module.pullRequest);
    if (!planEntry) {
      errors.push("pending_module_not_in_merge_plan:" + module.moduleId);
      continue;
    }
    for (const dependency of module.dependsOn || []) {
      const pendingDependency = pendingById.get(dependency.moduleId);
      if (!pendingDependency) continue;
      const dependencyEntry = entries.get(pendingDependency.pullRequest);
      if (!dependencyEntry || positions.get(pendingDependency.pullRequest) >= positions.get(module.pullRequest)) {
        errors.push("module_dependency_merge_order:" + dependency.moduleId + "->" + module.moduleId);
      }
      if (!planEntry.after.includes(pendingDependency.pullRequest)) {
        errors.push("pr_dependency_not_declared:" + module.pullRequest + "->" + pendingDependency.pullRequest);
      }
    }
  }
  for (const [path, owners] of Object.entries(plan.sharedPathOwners || {})) {
    if (!Array.isArray(owners) || owners.length < 2 ||
        owners.some(owner => !entries.has(owner))) {
      errors.push("invalid_shared_path_ownership:" + path);
    }
    let previousPosition = -1;
    for (const owner of owners || []) {
      const entry = entries.get(owner);
      const position = positions.get(owner);
      if (entry && !entry.sharedFiles.includes(path)) {
        errors.push("shared_path_not_declared_by_pr:" + owner + ":" + path);
      }
      if (position !== undefined && position <= previousPosition) {
        errors.push("shared_path_merge_order_invalid:" + path + ":" + owner);
      }
      if (position !== undefined) previousPosition = position;
    }
  }
  const requiredGates = [
    "current_base_verified",
    "pull_request_dependencies_satisfied",
    "module_contracts_valid",
    "event_envelope_schema_matches_producer_and_consumer",
    "migration_registry_passes",
    "targeted_module_tests_pass",
    "cross_module_integration_tests_pass",
    "full_repository_ci_passes",
    "security_quality_gates_pass",
    "independent_clinical_or_epidemiology_review_when_applicable"
  ];
  for (const gate of requiredGates) {
    if (!plan.mergeGate?.includes(gate)) errors.push("missing_merge_gate:" + gate);
  }
  return { valid: errors.length === 0, errors };
}

async function main() {
  const [catalog, catalogSchema, plan, mergePlanSchema, eventSchema] = await Promise.all([
    readJson("contracts/integration/v1/module-catalog.json"),
    readJson("contracts/integration/v1/module-catalog.schema.json"),
    readJson("contracts/integration/v1/merge-plan.json"),
    readJson("contracts/integration/v1/merge-plan.schema.json"),
    readJson("contracts/v2/event-envelope.schema.json")
  ]);
  const implementedPaths = [];
  for (const module of catalog.modules || []) {
    if (module.status !== "implemented") continue;
    for (const path of module.requiredPaths || []) {
      if (!await pathExists(path)) {
        process.stderr.write("Missing implemented module path: " + module.moduleId + " -> " + path + "\n");
        process.exitCode = 1;
        return;
      }
      implementedPaths.push(path);
    }
  }
  const catalogResult = validateModuleCatalog(catalog);
  const planResult = validateMergePlan(plan, catalog);
  const baseRef = process.env.GITHUB_BASE_REF || null;
  const headRef = process.env.GITHUB_HEAD_REF || null;
  let baseSha = null;
  if (baseRef) {
    try {
      baseSha = execFileSync("git", ["rev-parse", "origin/" + baseRef], {
        cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
      }).trim();
    } catch {
      baseSha = "unavailable";
    }
  }
  const resolveRef = ref => {
    try {
      return execFileSync("git", ["rev-parse", "--verify", ref], {
        cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
      }).trim();
    } catch {
      return null;
    }
  };
  const headSha = (() => {
    if (!headRef) return null;
    if (process.env.GITHUB_EVENT_NAME === "pull_request") {
      try {
        // GitHub checks out refs/pull/<number>/merge; HEAD^2 is the PR source head.
        return execFileSync("git", ["rev-parse", "--verify", "HEAD^2"], {
          cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
        }).trim();
      } catch {
        // Use a fetched branch ref when not running against the GitHub merge checkout.
      }
    }
    return resolveRef("refs/remotes/origin/" + headRef);
  })();
  const isAncestor = (ancestor, descendant) => {
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", ancestor, descendant], {
        cwd: root, stdio: ["ignore", "ignore", "ignore"]
      });
      return true;
    } catch {
      return false;
    }
  };
  const countBehind = (head, targetBase) => Number(execFileSync("git", ["rev-list", "--count", head + ".." + targetBase], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
  }).trim());
  const baseResult = validateCurrentBase(plan, { baseRef, baseSha, headRef, headSha, isAncestor });
  const stagedBranchResult = validateStagedBranchRefs(plan, { resolveRef, isAncestor, countBehind });
  const catalogAjv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(catalogAjv);
  const validateCatalogSchema = catalogAjv.compile(catalogSchema);
  const catalogSchemaValid = validateCatalogSchema(catalog);
  const catalogSchemaErrors = catalogSchemaValid ? [] : (validateCatalogSchema.errors || [])
    .map(error => "module_catalog_schema:" + error.instancePath + ":" + error.message);
  const validateMergePlanSchema = catalogAjv.compile(mergePlanSchema);
  const mergePlanSchemaValid = validateMergePlanSchema(plan);
  const mergePlanSchemaErrors = mergePlanSchemaValid ? [] : (validateMergePlanSchema.errors || [])
    .map(error => "merge_plan_schema:" + error.instancePath + ":" + error.message);
  const schemaAggregateTypes = eventSchema?.properties?.aggregatetype?.enum || [];
  const missingAggregateTypes = SUPPORTED_AGGREGATE_TYPES.filter(type => !schemaAggregateTypes.includes(type));
  const unexpectedSchemaTypes = schemaAggregateTypes.filter(type => !SUPPORTED_AGGREGATE_TYPES.includes(type));
  const schemaPattern = eventSchema?.properties?.type?.pattern || "";
  const regexEquivalent = new RegExp(schemaPattern).source === EVENT_TYPE_PATTERN.source;
  const errors = [
    ...catalogResult.errors,
    ...planResult.errors,
    ...baseResult.errors,
    ...stagedBranchResult.errors,
    ...catalogSchemaErrors,
    ...mergePlanSchemaErrors,
    ...missingAggregateTypes.map(type => "event_schema_missing_aggregate_type:" + type),
    ...unexpectedSchemaTypes.map(type => "event_schema_has_unsupported_aggregate_type:" + type),
    ...(!regexEquivalent || !EVENT_TYPE_PATTERN.test("com.medflow.integration.health.v1")
      ? ["event_type_pattern_mismatch"] : [])
  ];
  const report = buildMergeReadinessReport(catalog, { existingPaths: implementedPaths });
  if (errors.length || !report.valid) {
    process.stderr.write("MEDFLOW integration readiness check failed:\n");
    for (const error of [...errors, ...report.errors]) process.stderr.write("- " + error + "\n");
    process.exitCode = 1;
    return;
  }
  const pending = report.stagedModules.map(item => "PR #" + item.pullRequest + " (" + item.moduleId + ")");
  process.stdout.write(
    "MEDFLOW integration foundation valid. " +
    report.availableModules.length + " base modules, " +
    pending.length + " staged merge units.\n" +
    "Dependency order: " + report.dependencyOrder.join(" -> ") + "\n" +
    "Staged: " + pending.join(", ") + "\n" +
    "Merge execution remains blocked until each PR is rebased, conflicts resolved, and all gates pass.\n"
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
