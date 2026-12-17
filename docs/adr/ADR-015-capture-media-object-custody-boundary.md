# ADR-015 — Capture media object custody boundary

- **Status:** Accepted for the synthetic development foundation; production suitability pending.
- **Date:** 2026-12-17
- **Scope:** On-premises Capture media object storage adapter.
- **Related:** ADR-008, ADR-011, ADR-013 and ADR-014.

## Context

Persisted Capture currently stores synthetic structured candidates and field-level provenance in PostgreSQL. It does not store original source files. The accepted system architecture requires evidence bytes to remain in institution-controlled object storage, while PostgreSQL stores integrity metadata and authorized references.

No hospital deployment target, KMS/HSM, antimalware engine, retention schedule or storage product has been selected. A cloud-specific SDK or mandatory hosted storage service would violate the on-premises deployment invariant. Enabling generic document upload would also create an unjustified PHI-ingestion path before custody, identity, quarantine and institutional approval exist.

## Decision

1. Define a provider-neutral media object storage port with opaque object IDs and receipts containing SHA-256, byte size, media type, storage provider/version and encryption key ID.
2. Implement a local filesystem adapter as a development/on-premises foundation. Encrypt each object with AES-256-GCM before writing it; bind object identity and integrity metadata as authenticated additional data.
3. Inject a versioned 256-bit key provider. Do not store encryption keys in PostgreSQL, source control or object metadata. The storage adapter does not invent a key-management system.
4. Accept only PDF, JPEG and PNG signatures with a bounded size. Type identification is not a malware scan or a content-safety determination.
5. Keep the adapter unexposed from HTTP routes until the transactional media manifest, authorization/RLS, quarantine, malware controls, retention/deletion and institutional key-management decisions exist.
6. Treat deletion as logical unlinking only; do not claim secure erasure.

## Consequences

**Positive:** the modular monolith gains a testable storage port; the local adapter encrypts bytes at application level; receipts can later be bound to Capture imports in PostgreSQL; key identifiers permit historical-key lookup after rotation.

**Costs and residual risks:** application-level encryption does not replace encrypted disks, backups or key custody. Filesystem permissions and symlink protections depend on host behavior. Full file-format validation, malware scanning, key rotation/revocation, transactional reconciliation, retention, legal hold and disaster recovery remain open. Without a production key provider, the adapter is not deployable for real patient media.

## Alternatives considered

- **Cloud object storage SDK now:** deferred because no institution-approved provider has been selected and public cloud dependency is outside the accepted on-premises invariant.
- **Plaintext filesystem storage:** rejected because original media requires encrypted custody.
- **Encryption key embedded in config/source or database:** rejected because it collapses the key/data trust boundary.
- **Expose a generic upload endpoint immediately:** rejected because it would bypass the missing manifest, quarantine, authorization and malware controls.
- **Store original media bytes in PostgreSQL:** rejected because large evidence objects should be separated from transactional records.

## Validation and reversal conditions

Unit tests must prove encryption at rest, authenticated decryption, checksum verification, tamper rejection, file type and size checks, opaque object identifiers, versioned-key lookup and safe logical deletion. Before HTTP exposure, add PostgreSQL custody manifests and RLS, authorization and audit/outbox integration, a production key provider, antimalware/quarantine, retention and export/disposition flows, plus a threat model and institution-specific approval.

A future institution may choose a different adapter (for example, a local S3-compatible service or vendor-managed object store) without changing Capture application contracts if it satisfies the same port and security tests.
