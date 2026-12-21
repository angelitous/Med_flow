
# ADR-027 — Executable Core API operation registry and module ownership

- **Status:** Accepted for implementation inventory and CI fitness checks; runtime router generation is deferred.
- **Date:** 2026-12-21
- **Scope:** Existing authenticated `/core/v1/*` API operations, owning modules, permissions, transaction/audit policy and published domain events.
- **Related:** ADR-009, ADR-010, ADR-011, ADR-013, ADR-025, ADR-026.

## Context

MEDFLOW already has a Core API router, server-resolved permissions, repository-specific request validation, authorized PostgreSQL transactions, audit writes, command idempotency and durable outbox/inbox processing. The source code, however, did not provide one machine-readable inventory showing which module owns each exposed API operation and which invariants apply.

A strategic module catalogue is not enough to prove an API operation exists. Similarly, a JSON Schema file in the repository does not prove that a route executes that schema at runtime. The registry must describe observed implementation behavior and distinguish validators actually invoked by the route from aspirational contracts.

## Decision

1. Maintain `docs/architecture/module-operation-contracts.v1.json` as the implementation inventory for authenticated Core API operations.
2. Validate its structure using `contracts/architecture/v1/module-operation-contracts.schema.json` under the existing Ajv Draft 2020-12 strict configuration.
3. Register method, path template, owning module, route-to-permission mapping, allowed-purpose policy, actual request validator, transaction boundary, audit policy, idempotency header requirement, expected-version field and emitted event types.
4. Test each route anchor against `src/http/core-v1-router.js`; test module ownership against the module-boundary registry; test each repository's transaction/audit/idempotency implementation and verify every declared event exists in its producer.
5. Record the current implementation only. Do not add operations for planned domains, for repository functions not exposed by Core API, or for synthetic `/api/*` demonstration routes.
6. Preserve existing route implementation as runtime behavior. This registry is an executable review/CI contract, not yet a generated runtime router or OpenAPI replacement.
7. Distinguish actual runtime validators (e.g. `assertPersistedIntakeImport`, `assertAggregateImport`, `assertAlertReview`, `assertExactKeys`) from any JSON Schema used as design/reference material.
8. Commands that mutate durable state must use the authorized transaction boundary, write audit evidence in the same transaction and require the existing `Idempotency-Key` header. Where an operation uses optimistic concurrency, declare the exact `expected_version` field.
9. Events remain CloudEvents structured-mode envelopes with opaque payload references and at-least-once delivery; the registry must not imply exactly-once processing.
10. When changing a route, permission, validator, transaction, audit, event or module owner, update the registry and its test in the same pull request.

## Current inventory

The initial registry contains 38 authenticated Core API operations across:
- patient administration (patients, encounters, beds and identity reconciliation);
- capture/evidence (persisted intake imports and review);
- workflow/safety (workflow instances, tasks, escalations and handoffs);
- organization/facility (institution profiles and commissioning preflight);
- population intelligence (PISET aggregate intelligence).

The event catalogue records 17 event types from the current patient-administration, capture, workflow and identity repositories.

## Alternatives considered

- Generate routes from the JSON registry immediately: deferred because the current router has explicit branch-specific request handling and changing dispatch semantics requires a separate migration and complete HTTP regression suite.
- Treat existing JSON Schemas as proof of route-level validation: rejected because some routes use manual exact-key and repository-specific validators.
- Document only the endpoint names: rejected because permission and transaction semantics are essential parts of the institutional security boundary.
- Include synthetic `/api/*` demo endpoints: rejected because their role/header model is not institutional identity or production authority.

## Consequences

Positive:
- API permissions and module ownership become reviewable and machine-checked.
- CI catches route-permission drift, missing owners, validator drift, removed audit/transaction code and stale event declarations.
- The distinction between implemented and planned modules remains enforceable.

Limits:
- String-based route anchors are intentionally a fitness function, not a formal parser for JavaScript control flow.
- Tests that find an audit/transaction helper in a repository do not prove every branch reaches it; operation-level integration tests remain required.
- The registry does not test deployed authorization grants or institutional IdP configuration.
- It does not replace full OpenAPI conformance, consumer contract testing or API fuzzing.

## Verification

- Ajv strict validation of the operation registry.
- Unique operation IDs and unique method/path pairs.
- Each operation belongs to a non-planned module in the current module registry.
- Route path and permission mapping anchors exist in the Core API router.
- Database operations retain `withAuthorizedTransaction` and `audit.access_events`.
- Commands retain idempotency handling and expected-version declarations.
- Event catalogue entries exist in their declared source repositories, and producers append through the durable outbox.

## References

- MEDFLOW ADR-009 — CloudEvents wire envelope and event semantics.
- MEDFLOW ADR-010 — JSON Schema conformance in CI.
- MEDFLOW ADR-011 — Modular monolith and Ports and Adapters.
- MEDFLOW ADR-013 — Institutional identity, authorization and PostgreSQL RLS.
- MEDFLOW ADR-025 — Runtime PostgreSQL RLS coverage.
- MEDFLOW ADR-026 — Module boundary registry.
