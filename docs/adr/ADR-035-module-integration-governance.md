# ADR-035 — Module integration contracts and merge readiness

- **Status:** accepted for integration governance; does not authorize automatic merge.
- **Date:** 2026-12-23
- **Related:** ADR-031 Adaptive Clinical Learning; ADR-033 PISET Population Signals; ADR-034 PISET Workforce Census.

## Context

MEDFLOW has independently developed modules and open pull requests that modify overlapping files and depend on each other's contracts. A simple merge queue cannot resolve domain ownership, version compatibility, producer/consumer drift or shared-file composition safely.

## Decision

1. Maintain a versioned module catalog containing module identity, owning domain, contract version, dependencies, required paths, explicit read domains and write domains.
2. Each bounded context has one implemented owner. Extensions may run within an existing domain but cannot claim a second owner.
3. Runtime and CI validation reject any module that declares a write outside its own domain.
4. Cross-domain reads require a declared owner module and direct versioned dependency.
5. Use a single versioned CloudEvents contract shared by producer validation, inbox validation and JSON Schema.
6. Keep a machine-readable PR merge plan with dependency order and shared-file owners.
7. Run the integration readiness command as a CI gate before full tests and migrations.
8. Keep module PRs in draft until each is rebased to the current integration base, conflicts are resolved, all tests pass and reviewers approve the domain changes.
9. Never auto-merge a module solely because the static integration checker passes; the checker reports readiness blockers and always returns readyToMerge=false.

## Consequences

- Ownership and dependency decisions become reviewable and testable.
- Shared files are deliberately composed rather than overwritten with stale branch versions.
- A module may be syntactically valid and still not be mergeable because its base is stale, its tests fail, or independent clinical/epidemiology approval is missing.
- No additional clinical data replication or cross-domain write path is introduced by this governance layer.

## Validation

The CI gate validates the module catalog and JSON Schema, SemVer contract ranges, dependency graph, PR ordering, shared-path declarations, event producer/consumer/schema compatibility, required module source paths and the mandatory merge-gate inventory. Full repository CI remains independently required.
