# ADR-027 — Synthetic partner-adapter conformance and read-only reconciliation

- **Status:** Accepted for simulation and contract validation only; no live connector activation.
- **Date:** 2026-12-22
- **Decision scope:** first partner interoperability vertical, synthetic inpatient discharge event.
- **Related:** ADR-011 modular monolith/Ports-and-Adapters; ADR-026 integration-first operational wedge; clinical interoperability adapter platform.

## Context

MEDFLOW already has a transactional outbox/inbox, per-consumer aggregate positions, at-least-once delivery, durable deduplication, retry/dead-letter behavior and a FHIR CapabilityStatement probe. Building another queue or general integration platform would duplicate existing reliability infrastructure. A protocol-specific mapping boundary and an executable partner profile are still required to prove that external HL7 v2 and FHIR R4 messages can enter the current event contract without leaking external identifiers or overriding source authority.

## Decision

1. Add a versioned, closed synthetic partner profile for HL7 v2.5.1 `ADT^A03` and FHIR R4 4.0.1 `Encounter`.
2. Keep protocol parsers as pure adapters. A transport layer, endpoint, certificate and authentication configuration must be provided by an institution-managed connector registry in a future release.
3. Resolve patient/encounter/location identities only through trusted crosswalk ports. Adapters must not create or merge identity records.
4. Convert candidates to the existing CloudEvents MEDFLOW v2 envelope. A trusted crosswalk assigns the integer MEDFLOW aggregate version; partner-native FHIR `meta.versionId` remains opaque.
5. Reuse the existing durable inbox for partner-source identity, payload-digest conflict detection, idempotency, per-aggregate ordering and transactional domain effects.
6. Implement source-vs-projection reconciliation as a read-only classification. Version mismatch or same-version content divergence never triggers last-write-wins or automatic mutation.
7. Disable write-back and reject non-synthetic HL7 processing IDs in this harness.

## Consequences

**Positive:** one integration path; explicit source authority; synthetic reproducibility; testable HL7 ACK correlation; FHIR version opacity preserved; no new database schema or broker.

**Negative:** the first profile is intentionally narrow; the HL7 Z-segment sequence is partner-specific and cannot be generalized; each real hospital needs a separate implementation guide/profile and crosswalk; the harness does not test MLLP, OAuth/mTLS or a live FHIR endpoint.

## Alternatives rejected

- Treat FHIR `meta.versionId` as an integer sequence: rejected because it is an opaque version identifier.
- Infer HL7 event order from MSH-7/EVN-2 timestamps: rejected because event time is not a guaranteed aggregate sequence.
- Build a second partner inbox/queue: rejected because durable deduplication, ordering and replay already exist.
- Let the adapter write directly to encounter/bed tables: rejected because each bounded context owns its command and persistence boundary.
- Enable FHIR/HL7 write-back as part of conformance: rejected without partner-specific authority, conditional concurrency, compensation, authorization and clinical acceptance.

## Reversal / next gate

A live partner adapter requires its signed/approved implementation guide, endpoint allowlist, certificate/service identity, transport operations, terminology mappings, patient identity policy, protected payload store, downtime/duplicate/correction contract, sandbox conformance, shadow-mode evidence and hospital clinical/technical/security approval. Any permission to write back requires a separate ADR and narrowly scoped approval.

## Evidence references

- HL7 v2.5.1 ACK / MSA semantics and MSH message identity: HL7 v2.5.1 standard.
- FHIR R4 Encounter and HTTP versioning / If-Match: HL7 FHIR R4 specification.
- OpenHIE interoperability layer: security, routing, transformation, monitoring and integration mediation.
