# MEDFLOW Development Contracts v1

## Purpose
All modules evolve under shared, versioned contracts. A module may not depend on another module's database tables or internal implementation. Cross-domain access uses published commands, typed contracts and versioned events.

## Contract families
- Identity: tenant, membership, user profile, facility scope and verified authorization context.
- Clinical: patient reference, encounter, clinical document, capture asset, candidate fact, review decision and amendment.
- Operations: bed/resource, encounter location, workflow definition, workflow task, SLA and census snapshot.
- Integration: endpoint, source-of-truth declaration, canonical event envelope, external resource link and reconciliation result.
- Evidence: provenance record, content hash, actor, timestamp, correlation/causation and audit reference.
- Intelligence: metric definition, dataset manifest, model registry entry, execution plan, evaluation and artifact receipt.

## Non-negotiable invariants
1. Every institution-owned object is tenant-scoped; facility scope is explicit where relevant.
2. IDs are opaque; external IDs are namespaced by assigning authority.
3. UTC timestamps are canonical; retain source timezone/offset when operationally material.
4. Clinical source material is immutable by default. Derivatives carry parent hash and transformation metadata.
5. Candidate/extracted facts are not approved clinical facts. Unknown, not assessed, not documented, not applicable and conflicting are distinct states.
6. Approved records are amended append-only; no silent overwrite.
7. Every workflow task has owner/role, state, due/SLA, version and idempotency key.
8. Event consumers are idempotent; event payloads contain opaque references, not unnecessary PHI.
9. Missing, stale or unavailable data is explicit and can never increase automation authority.
10. Cross-domain commands use application services or events, never direct table writes.
11. All contract changes are versioned. Breaking changes require a new major version and migration/compatibility tests.
12. Synthetic tests, operational acceptance, security validation and clinical validation are separate evidence classes.

## OncoPrecision engineering patterns adopted
MEDFLOW reuses general engineering patterns from OncoPrecision: versioned semantic contracts and strict validation; immutable manifests and SHA-256 provenance for source/derived artifacts; deterministic execution plans and idempotent operations; resumable workers, checkpoints, bounded retries and crash recovery; explicit UNKNOWN, NOT_AVAILABLE, NEEDS_REVIEW and abstention states; source/derivative separation, bounded caches and retention policies; audit receipts linking input version, code version, policy version and output; and synthetic fixtures isolated from authorized real-world validation.

Image-specific contracts, mammography feature taxonomies and model pipelines are not imported into MEDFLOW.

## Module contract template
Every module must publish its bounded-context owner and purpose; public commands, queries and events; request/response schemas and semantic version; authorization policy and tenant/facility scope; data classification, provenance and retention; idempotency, retry, timeout and recovery semantics; failure/abstention states; unit, contract, integration and E2E tests; migration and rollback/forward-fix plan; operational metrics and runbook.

## Prototype boundary
The current visual prototype uses synthetic in-memory data and demo role switching. It is not institutional authentication, durable persistence, a validated audit ledger or a hospital integration. These boundaries remain visible until replaced by institution-approved implementations.