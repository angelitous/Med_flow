# ADR-028 — Bounded partner sandbox pull and shadow runtime

- **Status:** Accepted for synthetic sandbox execution only.
- **Date:** 2026-12-22
- **Related:** ADR-011, ADR-027, `docs/architecture/partner-sandbox-runtime.md`.

## Context

ADR-027 established a synthetic HL7 v2 / FHIR R4 adapter contract but explicitly left network transport, endpoint identity, source cursor and shadow comparison for later work. The existing FHIR CapabilityStatement probe only discovers metadata. A separate execution layer is required to test conditional reads, transport trust boundaries, bounded retries, idempotent shadow evidence and safe cursor advancement.

## Decision

1. Add a closed connector contract that binds one synthetic FHIR R4 partner profile to a tenant, facility, exact HTTPS allowlist, mTLS secret reference, server identity and strict read-only permissions.
2. Execute only a single FHIR R4 Encounter GET using a pre-authorized resource ID. Do not search Patient or Encounter, accept arbitrary endpoint URLs, follow redirects or call global fetch directly.
3. Delegate actual TLS termination, certificate validation and secret retrieval to an institution-managed transport port. The runtime requires an attestation of mTLS scheme, peer validation, credential reference and expected server name; the attestation is not itself a TLS implementation.
4. Process the resource through the existing FHIR adapter and trusted identity/location crosswalk. Preserve FHIR ETag and `meta.versionId` as opaque version lineage.
5. Persist only redacted shadow observations; do not write to clinical domains, the event inbox/outbox or partner resources.
6. Use idempotent shadow append followed by cursor compare-and-swap. Cursor advancement is prohibited until shadow evidence is durably confirmed.
7. Return bounded retry plans to an external scheduler. Authentication failures and source-not-found states do not receive blind retries.

## Consequences

**Positive:** executable HTTP read path, conditional polling, bounded responses/timeouts, explicit mTLS trust handoff, idempotent shadow evidence, race-safe cursor semantics, no clinical side effects.

**Negative:** no concrete mTLS/secret-manager provider, connector database repository, scheduler, real partner sandbox, host egress enforcement or production activation is included. The current synthetic transport attestation is an interface contract, not proof of a live TLS session.

## Alternatives rejected

- Direct use of global `fetch` with arbitrary caller URLs: rejected because it bypasses institutional endpoint and trust controls.
- Patient/Encounter search during initial sandbox exercise: rejected; use only a trusted pre-authorized Encounter reference.
- Advancing a cursor before recording shadow evidence: rejected because worker interruption could lose an observation.
- Writing partner events directly into the clinical inbox during shadow mode: rejected because this would trigger domain processing rather than comparison only.
- Automatic retry of authentication and 404 errors: rejected because retries cannot repair revoked credentials or absent source records.

## Reversal / next gate

A live connector requires an institution-controlled mTLS transport and Vault/secret-provider implementation, a persisted registry/cursor/shadow-evidence repository with tenant/facility row-level isolation, network egress controls, partner sandbox approval, certificate lifecycle, a leased scheduler, replay/reconciliation operator tooling, and clinical/security/privacy sign-off. Promotion from shadow to a domain workflow requires a separate ADR and acceptance test.
