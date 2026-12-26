const MODULE_ID = /^[a-z][a-z0-9-]{1,63}$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function parseVersion(value) {
  const match = SEMVER.exec(value || "");
  return match ? match.slice(1).map(Number) : null;
}

export function satisfiesContractRange(version, range) {
  const actual = parseVersion(version);
  if (!actual || typeof range !== "string") return false;
  const operator = range[0];
  const requested = parseVersion(["^", "~", "="].includes(operator) ? range.slice(1) : range);
  if (!requested) return false;
  if (!["^", "~", "="].includes(operator)) return false;
  if (operator === "=") return actual.every((part, index) => part === requested[index]);
  const greaterOrEqual = actual[0] > requested[0] ||
    (actual[0] === requested[0] && (actual[1] > requested[1] ||
      (actual[1] === requested[1] && actual[2] >= requested[2])));
  if (!greaterOrEqual) return false;
  if (operator === "~") return actual[0] === requested[0] && actual[1] === requested[1];
  if (requested[0] > 0) return actual[0] === requested[0];
  if (requested[1] > 0) return actual[0] === 0 && actual[1] === requested[1];
  return actual[0] === 0 && actual[1] === 0 && actual[2] === requested[2];
}

export function validateModuleCatalog(catalog) {
  const errors = [];
  if (!catalog || catalog.schemaVersion !== "medflow.module-catalog.v1" ||
      !Array.isArray(catalog.modules)) {
    return { valid: false, errors: ["invalid_module_catalog_root"], mergeOrder: [] };
  }

  const byId = new Map();
  for (const module of catalog.modules) {
    if (!module || !MODULE_ID.test(module.moduleId || "")) {
      errors.push("invalid_module_id");
      continue;
    }
    if (byId.has(module.moduleId)) errors.push("duplicate_module_id:" + module.moduleId);
    byId.set(module.moduleId, module);
    if (!["implemented", "pending_pr"].includes(module.status)) {
      errors.push("invalid_module_status:" + module.moduleId);
    }
    if (!parseVersion(module.contractVersion)) {
      errors.push("invalid_contract_version:" + module.moduleId);
    }
    if (!Array.isArray(module.requiredPaths) || !Array.isArray(module.dependsOn)) {
      errors.push("invalid_module_paths_or_dependencies:" + module.moduleId);
    }
    if (module.status === "pending_pr" && (!Number.isInteger(module.pullRequest) || module.pullRequest < 1)) {
      errors.push("pending_module_missing_pull_request:" + module.moduleId);
    }
    if (!["none", "owned_domain_only", "requires_cross_domain_adr"].includes(module.migrationPolicy)) {
      errors.push("invalid_migration_policy:" + module.moduleId);
    }
  }

  const modulesByDomain = new Map();
  for (const module of byId.values()) {
    if (typeof module.domainId !== "string" || !MODULE_ID.test(module.domainId) ||
        !Array.isArray(module.readsFrom) || !Array.isArray(module.writesTo) ||
        new Set(module.readsFrom).size !== module.readsFrom.length ||
        new Set(module.writesTo).size !== module.writesTo.length ||
        module.readsFrom.some(value => typeof value !== "string" || !MODULE_ID.test(value)) ||
        module.writesTo.some(value => typeof value !== "string" || !MODULE_ID.test(value))) {
      errors.push("invalid_domain_boundary_contract:" + module.moduleId);
      continue;
    }
    if (!modulesByDomain.has(module.domainId)) modulesByDomain.set(module.domainId, []);
    modulesByDomain.get(module.domainId).push(module);
    if (!module.writesTo.includes(module.domainId) ||
        module.writesTo.some(domainId => domainId !== module.domainId)) {
      errors.push("cross_domain_write_forbidden:" + module.moduleId);
    }
  }

  // A bounded context has one root owner. Extensions may share the domain only
  // when their dependency graph leads back to that root module.
  function dependsOnModule(moduleId, targetModuleId, visited = new Set()) {
    if (visited.has(moduleId)) return false;
    visited.add(moduleId);
    const module = byId.get(moduleId);
    for (const dependency of module?.dependsOn || []) {
      if (dependency.moduleId === targetModuleId) return true;
      if (byId.has(dependency.moduleId) &&
          dependsOnModule(dependency.moduleId, targetModuleId, visited)) return true;
    }
    return false;
  }

  const domainOwners = new Map();
  for (const [domainId, modules] of modulesByDomain) {
    const roots = modules.filter(module =>
      !(module.dependsOn || []).some(dependency =>
        byId.get(dependency.moduleId)?.domainId === domainId
      )
    );
    if (roots.length !== 1) {
      errors.push((roots.length > 1 ? "duplicate_domain_owner:" : "missing_domain_owner:") + domainId);
      continue;
    }
    const ownerModule = roots[0];
    domainOwners.set(domainId, ownerModule);
    for (const module of modules) {
      if (module.moduleId === ownerModule.moduleId) continue;
      if (module.owner !== ownerModule.owner) {
        errors.push("domain_owner_mismatch:" + module.moduleId + "->" + ownerModule.moduleId);
      }
      if (!dependsOnModule(module.moduleId, ownerModule.moduleId)) {
        errors.push("missing_domain_owner_dependency:" + module.moduleId + "->" + ownerModule.moduleId);
      }
    }
  }

  for (const module of byId.values()) {
    for (const readDomain of module.readsFrom || []) {
      const ownerModule = domainOwners.get(readDomain);
      if (!ownerModule) {
        errors.push("unknown_read_domain:" + module.moduleId + "->" + readDomain);
        continue;
      }
      if (readDomain !== module.domainId &&
          !(module.dependsOn || []).some(dependency => dependency.moduleId === ownerModule.moduleId)) {
        errors.push("missing_domain_read_dependency:" + module.moduleId + "->" + ownerModule.moduleId);
      }
    }
  }

  for (const module of byId.values()) {
    for (const dependency of module.dependsOn || []) {
      const target = byId.get(dependency.moduleId);
      if (!target) {
        errors.push("missing_dependency:" + module.moduleId + "->" + dependency.moduleId);
        continue;
      }
      if (!satisfiesContractRange(target.contractVersion, dependency.contractRange)) {
        errors.push("incompatible_dependency:" + module.moduleId + "->" + dependency.moduleId);
      }
    }
  }

  const visited = new Set();
  const active = new Set();
  const mergeOrder = [];
  function visit(moduleId) {
    if (active.has(moduleId)) {
      errors.push("dependency_cycle:" + moduleId);
      return;
    }
    if (visited.has(moduleId)) return;
    active.add(moduleId);
    const module = byId.get(moduleId);
    for (const dependency of module?.dependsOn || []) {
      if (byId.has(dependency.moduleId)) visit(dependency.moduleId);
    }
    active.delete(moduleId);
    visited.add(moduleId);
    if (module) mergeOrder.push(moduleId);
  }
  for (const moduleId of byId.keys()) visit(moduleId);

  return { valid: errors.length === 0, errors, mergeOrder };
}

export function buildMergeReadinessReport(catalog, { existingPaths = [] } = {}) {
  const validation = validateModuleCatalog(catalog);
  const pathSet = new Set(existingPaths);
  const missingImplementedPaths = [];
  const stagedModules = [];
  const availableModules = [];

  for (const module of catalog?.modules || []) {
    if (module.status === "implemented") {
      availableModules.push(module.moduleId);
      for (const path of module.requiredPaths || []) {
        if (!pathSet.has(path)) missingImplementedPaths.push(module.moduleId + ":" + path);
      }
    } else if (module.status === "pending_pr") {
      stagedModules.push({ moduleId: module.moduleId, pullRequest: module.pullRequest });
    }
  }

  const errors = [...validation.errors, ...missingImplementedPaths.map(path => "missing_implemented_path:" + path)];
  return {
    valid: errors.length === 0,
    readyToMerge: false,
    errors,
    availableModules,
    stagedModules,
    dependencyOrder: validation.mergeOrder
  };
}
