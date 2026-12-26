# ADR-057 — Integration readiness for domain extensions and promotion PRs

- **Status:** accepted for the integration staging train; does not authorize merging the release train into main.
- **Date:** 2026-12-23
- **Related:** ADR-002 modular monolith; ADR-010 schema validation; ADR-035 module integration governance.
- **Evidence:** E-001, E-002, E-010, E-012, E-024, E-025 and E-026 in the engineering evidence register.

## Context

Two false-positive integration blockers were observed:

1. The readiness checker treated every implemented module in a bounded context as a separate domain owner. Clinical Intelligence legitimately contains a root module plus extensions that reuse its domain and persistence boundary.
2. The checker required the pinned integration snapshot to be an ancestor of the PR base branch in all cases. That is correct for a feature PR targeting the integration branch, but impossible for the integration-train promotion PR targeting main: the snapshot is on the PR head and enters main only after merge.

Disabling these checks would weaken MEDFLOW's module boundaries and promotion controls. The correction must distinguish ownership from extension and the two Git integration modes.

## Decisions

### 1. One root owner per bounded context

- Modules are grouped by domainId.
- The root owner is the unique module in that domain that does not depend on another module in the same domain.
- A domain with multiple roots fails with duplicate_domain_owner; a dependency cycle or a domain without a root fails closed.
- Every extension must have a dependency path to the root and declare the same owning team.
- Cross-domain reads still require a direct, versioned dependency on the target domain's root owner.
- A module may write only to its declared domainId. Extensions do not acquire cross-domain write privileges.
- The dependency graph remains cycle-checked independently; tests cover transitive extension ownership, duplicate roots, owner mismatch and cross-domain-write rejection.

### 2. Validate the correct side of a pull request

- **Feature PR to the integration branch:** the target integration branch must contain the plan's pinned baseline.commit.
- **Integration promotion PR to main:** the PR source branch must equal baseline.branch; the PR head must contain both the pinned snapshot and the current main tip.
- GitHub's pull_request workflow runs against a temporary merge ref. The checker therefore inspects HEAD^2 as the PR source-branch head, rather than requiring the source-branch snapshot to exist in the target branch before merge.
- Other PR base/head combinations fail closed. A branch name alone is insufficient; both ancestry predicates must pass.

### 3. No automatic promotion

The checker remains a static integration-readiness gate and always reports readyToMerge=false. Green software tests do not establish clinical validity, epidemiological validity, legal compliance, institutional authorization or production readiness. Human review and all independent domain-specific gates remain required.

## Consequences

- Valid same-domain extensions can be integrated without weakening single-writer bounded-context ownership.
- Duplicate domain roots, orphaned extensions, cross-domain writes, stale snapshots and outdated target bases remain detectable.
- The integration-train PR can validate its own candidate before its snapshot enters main.
- Clinical-learning remains offline research infrastructure; no live secondary-use patient-data access, autonomous retraining, clinical inference, model promotion or EHR write-back is enabled by this ADR.

## Validation

The repository regression suite tests both PR modes and the ownership graph. The full integration workflow must pass on the exact updated integration head, including PostgreSQL-backed tests, schema checks, simulations, security, secret-protection, supply-chain and adversarial jobs where configured. The promotion PR must then be re-evaluated at its exact merge candidate SHA.
