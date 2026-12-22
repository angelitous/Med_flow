# ADR-033 — Transaction-preserving bounded-context owner ports

**Status:** Proposed; implemented on the PR #65 feature branch pending review/merge  
**Date:** 2026-12-22  
**Scope:** MEDFLOW application modules, PostgreSQL repositories, HTTP composition root and architecture-conformance CI

## Context

MEDFLOW is implemented as a domain-oriented modular monolith. Bounded contexts own their write models, but several high-level hospital commands legitimately span more than one context. Examples include patient admission with initial identity scope, bed assignment with encounter versioning, and maintenance workflow lifecycle.

A naive refactor that moves all cross-context work into separate top-level API calls would create partial-commit risks. For example, a bed could be assigned while the corresponding encounter version update fails, or a workflow could be created while its maintenance request remains unlinked. Opening nested transactions in each repository would create the same problem.

Directly writing another context's tables from the orchestrating repository is also unacceptable: it hides ownership, couples schemas and makes later service extraction unsafe.

## Decision

A bounded context may expose an internal, typed owner command/port for a narrowly defined operation. A caller may invoke that port only as part of its existing authorized PostgreSQL transaction.

The execution flow is:

1. The inbound adapter resolves the caller's institutional authorization context.
2. The application use case opens one authorized transaction through the infrastructure transaction boundary.
3. The orchestrating context performs its own writes and invokes owner ports for cross-context state changes.
4. Each owner port validates the expected permission/purpose and writes only to tables assigned to its bounded context.
5. The outer use case commits or rolls back the complete operation once. Audit and transactional outbox writes remain in that same transaction.
6. The composition root binds concrete owner implementations to application ports. The HTTP router depends only on the application-port interface, not on domain implementation modules.

The owner port is an internal application contract, not a public API and not a substitute for PostgreSQL RLS, authorization revalidation or transaction setup. It must not open a new pool connection or commit independently.

## Implemented owner commands

- **Patient Identity:** creates the patient identity and initial facility/purpose access scope before reading the patient under forced RLS.
- **Patient Administration:** increments the encounter version after a Resource Operations bed-assignment change.
- **Resource Operations:** links a maintenance request to its newly created workflow instance.
- **Workflow:** closes a maintenance workflow only after Resource Operations verifies the maintenance evidence and separation-of-duties requirements.
- **Patient Safety / Clinical Pathways:** exposes a safety-policy evaluator port to Workflow.
- **Resource Operations / Maintenance:** exposes a pathway-definition validation port to Workflow.

These commands receive the caller's active transaction client and institutional authorization context. Missing required ports fail closed. The current integration suite validates patient admission, workflow advancement, bed assignment and maintenance lifecycle against disposable PostgreSQL.

## Invariants

- A domain repository writes only to tables owned by its bounded context, except explicitly registered platform-shared infrastructure surfaces (idempotency, audit and transactional messaging).
- A domain module never imports an inbound or outbound adapter implementation.
- An outbound adapter may depend only on ports in its declared owning context.
- The HTTP router never imports domain implementations; only the composition root binds implementations.
- Owner ports never open a second transaction, acquire an independent pool connection or perform an independent commit.
- The caller's tenant, facility, purpose, actor and permission context is preserved through the transaction.
- An owner-port failure propagates to the outer use case and rolls back all earlier writes in that transaction.
- Cross-context workflows publish durable integration events through the existing transactional outbox where downstream asynchronous processing is appropriate.
- No patient-identifying or clinical payload is copied into generic event envelopes; event payload references remain opaque and separately governed.

## Distributed-system boundary

This ADR applies only while the participating bounded contexts share one MEDFLOW PostgreSQL transaction boundary.

If a bounded context is extracted into a separate service or database, a PostgreSQL client or shared transaction may not cross that service boundary. The integration must be redesigned as an owner API/command plus transactional outbox/inbox, with idempotency, correlation, retries, deduplication, reconciliation and an explicit saga/compensation model where one business operation spans independently committed services.

Do not simulate distributed consistency by sharing database credentials, schemas or direct writes between services.

## Consequences

**Benefits**
- Preserves atomicity for multi-context commands without surrendering write ownership.
- Makes code dependencies explicit and reviewable.
- Keeps RLS and database transaction invariants in force.
- Creates a clean extraction path toward independently deployed services without premature microservices.

**Costs**
- The composition root must wire every required port.
- Owner-port signatures and permission contracts require versioned tests.
- The modular monolith still shares a database and therefore requires strict migration, schema and connection governance.

## Verification

The Architecture Conformance Engine enforces:
- source-module assignment and import direction;
- SQL write ownership with no transitional exceptions;
- explicit ownership for 55 PostgreSQL tables;
- migration registration and declared ENABLE/FORCE RLS coverage.

The current CI run also executes the PostgreSQL integration suite, 311 tests, core and interoperability simulations, Biome, CodeQL, dependency audit, Trivy, OSV, Gitleaks and isolated synthetic adversarial testing.

A passing static gate is not proof of runtime authorization, RLS-policy semantic correctness, clinical safety, institutional commissioning or production readiness. Those remain separate validation requirements.
