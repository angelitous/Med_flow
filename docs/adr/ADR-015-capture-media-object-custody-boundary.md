# ADR-015 — Capture media object custody boundary

- **Status:** Accepted for the synthetic development foundation; production suitability pending.
- **Date:** 2026-12-17
- **Scope:** On-premises Capture media object storage, manifest, scanner, retention and reconciliation boundary.
- **Related:** ADR-008, ADR-011, ADR-013 and ADR-014.

## Context

Persisted Capture initially stored synthetic structured candidates and field-level provenance in PostgreSQL but no original source files. The accepted architecture requires evidence bytes in institution-controlled encrypted storage and integrity metadata/authorized references in PostgreSQL.

No hospital deployment target, production KMS/HSM, approved antimalware engine, retention schedule or object-storage product has been selected. A cloud-specific dependency or generic HTTP upload endpoint would violate the on-premises invariant and bypass missing institutional custody decisions.

## Decisions

1. Define a provider-neutral media object storage port with opaque UUIDs and receipts containing SHA-256, byte size, media type, storage provider/version and encryption key identifier.
2. Implement a local filesystem adapter using AES-256-GCM authenticated encryption. Bind the object ID, key ID, nonce, SHA-256, size and media type into authenticated additional data.
3. Inject a versioned 256-bit key provider. Never persist encryption keys in PostgreSQL, source control or object metadata.
4. Add a tenant/facility/purpose-scoped PostgreSQL media manifest that references a persisted Capture import, stores custody metadata only and uses forced RLS, separated permissions, audit and transactional outbox.
5. Coordinate PostgreSQL and object storage with an explicit two-phase saga. A durable `upload_pending` manifest precedes storage; a `delete_pending` tombstone precedes external deletion. Idempotent object IDs allow upload retries without replacing existing content.
6. Require a malware-scanner port and bind its verdict to the exact scanned SHA-256. Missing scanners, scanner exceptions and digest mismatches never produce a clean verdict.
7. Keep all uploaded bytes in quarantine until a human with `capture.media.review` authority approves a clean object. Bytes are retrievable only when state is available, the scanner verdict is clean and the scanned hash equals the stored hash.
8. Do not expose HTTP upload/download routes until a production scanner, KMS/HSM adapter, reconciliation worker, retention/disposition, threat model and institution-specific approvals exist.
9. Treat deletion as logical object removal only; do not claim forensic secure erasure.
10. Add a clamd INSTREAM scanner adapter with bounded chunking, daemon-version capture, exact-hash binding and fail-closed error handling. The institution must deploy and monitor the daemon; repository tests use a fake daemon.
11. Define an institution-managed historical data-key service port with no local fallback. This is not a vendor KMS/HSM driver; the current AES-GCM file adapter still receives key bytes in-process.
12. Add a permission-gated reconciliation service for pending upload/delete sagas and scan-error retries. It uses idempotent object operations and transactional audit/outbox events; an actual scheduler, persistent worker leases, backoff and dead-letter escalation remain deployment work.
13. Add per-object retention dates and actor-attributed legal holds. Both manual delete and automatic retention disposition must fail closed while a hold is active; disposition commits `delete_pending` before touching storage.
14. Keep real hospital uploads disabled until the institution provisions the daemon, a production key service, scheduler identity, retention policy, recovery/DR and approval.

## Consequences

**Positive:** the modular monolith has a provider-neutral storage boundary, cryptographic object integrity, an RLS-scoped manifest, retryable cross-system lifecycle, scanner attestation, auditable human approval and tombstone-first deletion.

**Costs and residual risks:** application-level encryption does not replace encrypted disks, backups or key custody. File signature checks are not malware detection. The clamd adapter is protocol implementation, not a deployed or managed antimalware service. The key-provider contract is not a vendor KMS/HSM integration and current encryption receives exportable key bytes in-process. Reconciliation is callable but not scheduled and does not yet use persistent leases/backoff/dead-lettering. Retention/legal-hold controls exist but do not replace institution-approved records-management policy or archival disposition. Backup/restore, content disarm, non-exportable HSM crypto and DR remain unproven. No real patient media or PHI is authorized.

## Alternatives considered

- **Cloud object storage SDK now:** deferred; no provider was institutionally selected and hosted dependencies are outside the on-prem deployment invariant.
- **Plaintext filesystem storage:** rejected for original evidence bytes.
- **Encryption key embedded in config/source or database:** rejected because it collapses key custody and data custody.
- **Immediate generic upload API:** rejected because it bypasses quarantine, RLS manifest, real malware detection, key custody and institutional approval.
- **Store original bytes in PostgreSQL:** rejected because large evidence objects belong in institution-controlled object storage, not transactional rows.

## Validation and reversal conditions

Development tests validate AES-256-GCM readback, hash integrity, tamper rejection, idempotent object IDs, format/size controls and versioned-key lookup. Scanner tests exercise the clamd INSTREAM framing against a local protocol test server. PostgreSQL 17 integration tests validate RLS-scoped manifests, exact-hash scan reconciliation, quarantine and human approval, pending-upload recovery, legal-hold enforcement, retention-triggered disposition, deletion crash recovery, idempotency and audit/outbox events.

Before production or PHI, MEDFLOW requires institution-approved identity/purpose policies, selected vendor KMS/HSM or approved envelope-key service, the daemon deployment and malware-signature operations, a scheduled worker identity with persistent retry/lease/dead-letter controls, backup/restore and DR, retention/legal-hold/export/disposition policies, a threat model, security/privacy/legal/clinical review and explicit institutional acceptance.
