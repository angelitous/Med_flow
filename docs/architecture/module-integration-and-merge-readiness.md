# MEDFLOW Module Integration and Merge Readiness

**Status:** integration foundation and automated merge gate implemented; pending feature PRs remain unmerged and require rebase/review.

## Purpose

This capability makes module integration repeatable. It does not merge branches or decide that a feature is clinically ready. It defines what each module owns, what it may read, what it may write, which versioned contracts it consumes, and the order in which independently developed changes can be composed.

## Architecture rules

1. **Single owner per domain:** each bounded context has one authoritative write owner.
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

An extension can share the owning domain of its parent module. It does not receive permission to write another domain's database.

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
