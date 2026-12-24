# MEDFLOW Module Integration and Merge Readiness

**Status:** integration foundation and automated merge gate implemented; pending feature PRs remain unmerged and require rebase/review.

## Purpose

This capability makes module integration repeatable. It does not merge branches or decide that a feature is clinically ready. It defines what each module owns, what it may read, what it may write, which versioned contracts it consumes, and the order in which independently developed changes can be composed.

## Architecture rules

1. **Single owner per domain:** each bounded context has one authoritative root module and one owning team. Extensions may share the domain only when their dependency graph reaches that root and their declared owner matches it.
2. **No duplicate root claims:** the catalog resolves one root per domain from intra-domain dependencies; multiple roots or disconnected extensions are rejected.
3. **No cross-domain writes:** a module may write only to its declared `domainId`; other domains are changed through their public ports, commands or events.
4. **Read through contracts:** cross-domain reads require an explicit direct dependency on the domain owner with a compatible versioned contract.
5. **Versioned interfaces:** event types are versioned and share one producer/consumer/JSON Schema contract.
6. **Explicit migration ownership:** migrations belong to the domain whose tables, functions, policies or constraints they change. A PR touching multiple domains needs a reviewed migration plan.
7. **Dependency-first integration:** downstream extensions are integrated only after their dependencies are based on the same release train.
8. **Shared-file composition:** package scripts are additive; README sections are additive; PISET repository/UI changes are composed function by function, never resolved by selecting one entire branch file.
9. **Evidence before merge:** targeted tests, cross-domain integration tests, migration registry, full CI and security gates must pass at the exact candidate SHA.
2. **Read through contracts:** cross-domain reads require an explicit read dependency and a versioned repository/adapter contract.
3. **No cross-domain writes:** a module can write only within its declared `domainId`; changes to another domain must be requested through that domain's public port, command or event.
4. **Versioned interfaces:** event types are versioned and share one producer/consumer/JSON Schema contract.
5. **Explicit migration ownership:** migrations belong to the domain whose tables, functions, policies or constraints they change. A PR touching multiple domains needs a reviewed migration plan.
6. **Dependency-first integration:** downstream extensions are integrated only after their dependencies are based on the same release train.
7. **Shared-file composition:** package scripts are additive; README sections are additive; PISET repository/UI changes are composed function by function, never resolved by selecting one entire branch file.
8. **Evidence before merge:** targeted tests, cross-domain integration tests, migration registry, full CI and security gates must pass at the exact candidate SHA.

## Module ownership map

The machine-readable source of truth is `contracts/integration/v1/module-catalog.json`, validated by its JSON Schema and `src/integration/module-registry.js`.

| Module/domain | Write owner | Explicit reads | Staged work |
|---|---|---|---|
| Integration events | Integration Events | None | Producer/inbox contract alignment in this PR |
| Patient administration | Patient Administration | Integration Events | Existing platform |
| Clinical intelligence | Clinical Intelligence | Patient Administration, Integration Events | Existing platform |
| Workforce | Workforce | Integration Events | Existing platform |
| PISET | PISET | Integration Events | Existing platform |
| Partner interoperability | Partner Interoperability | Integration Events | Existing platform |
| Adaptive clinical learning | Clinical Intelligence | Clinical Intelligence, Patient Administration, Integration Events | PR #76 |
| Population health signals | PISET | PISET | PR #77 |
| Population alert provenance | PISET | PISET | PR #79; depends on #77 |
| Workforce census | PISET | PISET, Workforce | PR #78 |
| Health-system registry | Health System | None | PR #97; read-only public-source registry, partial seed |
| Synthetic hospital network | Synthetic Hospital | None; route composition depends on Health System | PR #97; synthetic-only |
| Diagnostic evidence maturation | Clinical Intelligence | Clinical Intelligence | PR #97; review-only, no diagnosis or training release |
| Clinical diagnostic learning gate | Clinical Intelligence | Clinical Intelligence | PR #95 after #76; dataset curation only, safety contract still blocked |
| Clinical case-incidence bridge | PISET | PISET | PR #98 after #77/#79; authorized aggregate-only projection |

An extension can share the owning domain of its parent module. The registry identifies the domain root through the intra-domain dependency graph, requires one root per domain, and checks that each extension has a dependency path back to that root and the same owning team. An extension does not receive permission to write another domain's database.

## Event contract

- One central contract is exported from `src/integration/event-catalog.js`.
- Producer-side validation runs before outbox persistence.
- Inbox validation reuses the same validator.
- `contracts/v2/event-envelope.schema.json` is the language-neutral contract.
- Tenant, facility and aggregate references are UUIDs; actor identity is a one-way hash; event types include a version suffix; clinical aggregates carry clinical classification.
- A future event type requires a contract version, schema fixture, producer and consumer tests, idempotency/order semantics and backward-compatibility review.

## Merge plan for open module PRs

1. **#76** — Adaptive Clinical Learning Runtime. Rebase onto the current platform train; reuse the existing Clinical Intelligence persistence/authorization boundaries rather than introducing a parallel source of truth.
2. **#77** — Population Health Signal Engine. Rebase and integrate the median/MAD engine through PISET's existing observations and alert repository.
3. **#79** — Alert provenance hardening. Integrate after #77 because it modifies the same signal implementation and alert fingerprinting/persistence.
4. **#78** — Workforce census. Integrate after the PISET changes; manually compose `src/piset/repository.js` and `public/core/piset.js` to preserve both the signal engine and workforce read projection.
5. **#95** — Clinical diagnostic learning gate. Stacked on #76; do not integrate until the learning-runtime base is reconciled and the maturity-output contract, label/reference agreement, opaque record references and feature identifier exclusions are corrected and tested.
6. **#98** — Clinical case-rate bridge. Stacked on #79; integrate only after #77/#79 and after the aggregate authorization, privacy, denominator and small-cell suppression tests pass.

**Current integration candidate — #97:** carries the Querétaro public-source registry, synthetic three-hospital network, bounded population frame and review-only diagnostic evidence maturation on the current platform train. It supersedes the stale parallel paths in #89, #92, #93, #94 and #96; those source PRs should be closed after #97 is merged and verified.

PRs are independent proposals, not a single automatic merge. Every branch must be brought onto the then-current base before its merge.

## Shared-file resolution policy

- `package.json`: retain every valid script and dependency addition; never copy an entire stale package file.
- `.github/workflows/test.yml`: preserve all current jobs and insert the readiness check once.
- `src/piset/engine.js`: keep one temporal screening owner; remove duplicate legacy alert behavior only after the new engine's tests are present.
- `src/piset/population-health-signals.js`: combine robust screening and provenance dimensions; keep dataset/source-version/denominator/measure/geography separation.
- `src/piset/repository.js`: compose the signal persistence, alert fingerprint and workforce aggregate read in one file; preserve transaction scoping, audit and purpose checks.
- `test/piset/population-health-signals.test.js`: combine base signal tests and provenance/denominator regression cases.
- `README.md`: append links and module status; preserve unrelated changes.

## Required merge gates

Run `npm run integration:check`, targeted module tests, cross-module contract tests, migrations, PostgreSQL integration, full `npm test`, Core/interop simulations, lint, shell/workflow review, Dockerfile analysis, CodeQL/dependency audit, secret scanning and image scanning. Clinical-learning and epidemiology changes also require their respective independent domain review before operational use.

The readiness checker reports an order and blockers; it always reports `readyToMerge=false`. A human reviewer still decides whether to merge after all checks pass.


## Integration snapshot semantics

`baseline.commit` is an immutable integration snapshot, not a value that must equal the moving target branch head. Validation has two explicit modes:
- For a feature PR targeting the integration branch, the current target branch must descend from the pinned snapshot.
- For the integration-train promotion PR (the plan's integration branch is the PR head and `main` is the base), the candidate head must descend from both the pinned snapshot and the current `main` tip. The checker reads the PR head from the second parent of GitHub's `pull_request` merge-ref checkout; it must not require the integration snapshot to exist in `main` before promotion.
- PRs that match neither mode fail closed.

Behind counts for integration-targeted PRs are calculated against the pinned snapshot; stacked PRs are measured against their pinned parent branch. This prevents the merge-readiness gate from invalidating itself every time the PR containing the plan is merged. A force-push or history rewrite that removes the snapshot from the candidate or its required base history still fails the gate.

The integration CI currently runs repository tests, integration readiness, PostgreSQL migrations/integration, npm audit at high severity, static syntax checks, container smoke/security constraints and code quality. Security or adversarial workflows that are not triggered for integration-targeted PRs must be completed before promotion to `main`; passing the integration train is not a production security approval.


## Repository-wide branch inventory snapshot — 2026-12-23

- **104 branch refs** and **62 open pull requests** were visible in the repository at this audit snapshot.
- The platform integration train is **46 commits ahead of `main` and 2 commits behind `main`**. It is a staging line, not yet a release candidate for promotion to `main`.
- This machine-readable merge plan tracks the immediate integration chain: #76, #77, #79, #78, #95 and #98. The current integration candidate #97 is the PR that carries this updated catalog and plan.
- The other open PR chains remain outside this plan until their base branch, dependency order, shared-file overlap, migration ownership and CI evidence are audited. Do not merge them directly to `main` merely because an individual branch is green.

**Staged-dependency exception:** PR #98 (PISET clinical case-rate bridge) is intentionally outside the machine-checked sequence while its source branch is actively changing. Its work remains open in its own PR; re-add it only after the branch head/base is stable and the required authorization, denominator, source-provenance and small-cell suppression review passes.

## Synthetic intervention validation lab — module registration

The `synthetic-intervention-validation-lab` is an implemented extension of the `synthetic-hospital` bounded context. It depends on `synthetic-hospital-network`, owns no database migration, reads and writes only its own synthetic simulation domain, and is registered with the module catalogue. Its CLI, service API, test contracts and research protocol are all required paths.

The lab remains evaluation-only: no clinical inference, real patient data, treatment effects, model-training eligibility or EHR write-back. Passing its module and CI gates validates software behavior only.
