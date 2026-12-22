# ADR-029 — Durable partner sandbox registry, polling and shadow persistence

- **Status:** Accepted for synthetic sandbox use only.
- **Date:** 2026-12-22
- **Related:** ADR-011, ADR-027, ADR-028, `docs/architecture/partner-sandbox-runtime.md`.
- **Implementation:** migration `0027_partner_sandbox_runtime.sql`, `src/integration/partner-sandbox/persistence-repository.js`, `src/integration/partner-sandbox/poll-worker.js`.

## Context

ADR-028 implemented a bounded FHIR R4 Encounter pull boundary, conditional reads, a redacted shadow observation contract and cursor compare-and-swap interface. It intentionally left the database repositories and scheduler to a later slice. A live hospital connector cannot be operated safely from in-memory or caller-owned cursor state: process restarts, duplicate work, concurrent pollers and stale workers could otherwise lose evidence or advance source state incorrectly.

## Decision

1. Persist partner connector snapshots and profile/connector hashes in the existing `integration` schema. Both partner-profile JSON and connector JSON are validated before registration; profile validation is repeated at the persistence boundary.
2. Require two-person approval before a synthetic connector can become active. The creator cannot approve their own connector. Active status applies only to the declared sandbox environment.
3. Store pre-authorized resource targets as protected-reference URIs plus opaque 256-bit digests. Do not store the partner FHIR Encounter ID in the operational registry, job, cursor or shadow evidence tables.
4. Persist poll jobs with bounded attempt counts, next-attempt time, random lease token, monotonically increasing lease generation, lease owner and lease expiry. Claim due work with `FOR UPDATE SKIP LOCKED`; use the token and generation as fencing conditions for every terminal/retry update.
5. Persist ETag, opaque FHIR `meta.versionId`, source last-updated and cursor revision independently from MEDFLOW's aggregate version.
6. Persist redacted shadow observations as append-only records with an idempotent identity. Reusing an observation identity with a different source digest, version, payload hash or projection outcome is a conflict and is quarantined.
7. Advance the cursor only after the shadow observation is durably confirmed. Use a compare-and-swap revision so concurrent workers cannot overwrite one another's cursor.
8. Reuse the existing `medflow_app` role, institutional authorization resolver and transaction helper. Add facility-scoped `read`, `manage` and `process` permissions; enforce RLS on every new table and use column-level grants. Do not create a cross-tenant BYPASSRLS worker login or a second event queue.
9. Run workers inside one authorized tenant/facility scope at a time, with a bounded batch and concurrency of 1–8. A protected-reference provider and mTLS transport provider remain injected institution-managed ports.

## Consequences

**Positive:** durable cursor and shadow evidence, safe replay/idempotency, recurring due-time polling, concurrent worker safety, explicit connector approval and auditable tenant/facility isolation. No clinical domain write or source-system write-back is necessary.

**Negative:** operators must provision a service principal and scoped permission for each institutional scope; a real Vault/reference provider, mTLS implementation, egress controls, operational quarantine/redrive UI, retention policy and live partner sandbox remain separate deployment gates.

## Alternatives rejected

- Store external Encounter IDs directly in connector/job/cursor rows: rejected because those values are source identifiers and should remain in institution-controlled protected-reference custody.
- Use one global scheduler credential with BYPASSRLS: rejected because it broadens the blast radius and weakens tenant/facility isolation.
- Advance the poll cursor before shadow persistence: rejected because a worker crash could permanently skip unrecorded source state.
- Use only timestamps or FHIR `meta.versionId` ordering: rejected because FHIR version IDs are opaque; the source token is retained for equality/conditional reads, not integer ordering.
- Let all workers mutate job state without a fencing token: rejected because an expired worker could commit after a replacement worker reclaims the job.
- Route shadow observations into the durable clinical inbox during comparison: rejected because it would trigger domain effects rather than shadow-only observation.

## Reversal / next gate

A real hospital adapter requires an approved partner implementation guide, partner endpoint and certificate identity, actual mTLS/Vault integration, DNS and egress enforcement, source-reference protection, terminology and source-authority mappings, service-principal provisioning, operator quarantine/redrive controls, retention/backup validation and clinical/security/privacy/operations sign-off. Any write-back or transition from shadow observation to clinical workflow requires a new ADR and an independently accepted scope.

