# Capture media operations: scanner, reconciliation and retention

**Status:** Development implementation in a synthetic-only branch. No hospital HTTP upload route, production KMS/HSM, or production PHI approval.

## ClamAV scanner adapter

`src/infrastructure/security/clamav-instream-scanner.js` implements the clamd `INSTREAM` protocol over either a Unix-domain socket or a configured TCP endpoint. It:
- queries the daemon `VERSION` before scanning and persists a sanitized engine version;
- streams data in bounded, 4-byte big-endian length-prefixed chunks (maximum 1 MiB each);
- bounds total scan size to 50 MiB by default and applies a finite socket timeout;
- maps `OK` to clean, `FOUND` to infected and `ERROR`/transport/protocol failures to error;
- independently computes SHA-256 and rejects mismatched caller metadata before contacting the daemon;
- does not invoke shell commands or accept a client-supplied engine identity.

Use a Unix socket where the daemon shares a host with the MEDFLOW service. TCP must be restricted to a trusted hospital network; clamd must not be exposed to untrusted clients. The adapter is real protocol code, but CI tests use an in-process fake clamd server. The institution still has to deploy and harden clamd, maintain its signature database, configure its resource limits, observe its health and validate operational performance. This repository does not install or update ClamAV.

## Institution-managed data-key adapter

`src/capture-media/institutional-media-key-provider.js` adapts an institution-owned service exposing:
- `getActiveDataKey({ purpose, algorithm })`;
- `getDataKey({ purpose, keyId, algorithm })`.

The adapter requires a 256-bit AES-256-GCM key and binds historical retrieval to the requested key identifier. It contains no environment-file, local-file or hard-coded key fallback.

**This is an integration contract, not a vendor KMS/HSM driver.** The current AES-GCM filesystem adapter consumes key bytes in the application process. A non-exportable HSM design would require a different crypto port that performs encrypt/decrypt operations inside the HSM or uses an institution-approved envelope-encryption service. No real provider, key ceremony, rotation/revocation operation, wrapping-key policy or DR process is included.

## Reconciliation service

`reconcileCaptureMediaObjects(pool, context, { store, scanner, limit })` requires a server-resolved `capture.media.reconcile` authorization context. It is intended to be invoked by an institution-controlled scheduler/worker identity; there is no public route or anonymous worker identity.

It examines:
- `upload_pending`: retrieves the already-written encrypted object, verifies the exact manifest receipt/hash, scans the recovered bytes and finalizes quarantine/rejection;
- `quarantined` with scan status `error`: retries the scan;
- `delete_pending`: retries storage deletion and finalizes the manifest as deleted if the object is absent or successfully removed;
- retention-due, unheld `quarantined`, `available` or `rejected` objects: commits `delete_pending` before attempting external deletion.

Each manifest transition writes an audit event and transactional outbox event. The database row is locked for each state transition; storage deletion is idempotent and may safely be retried after a process interruption. The worker returns bounded counts and sanitized error codes rather than document content.

The worker deliberately does not invent source bytes when an `upload_pending` manifest has no corresponding object. That condition remains retryable and must be surfaced by scheduler monitoring/operations. It also does not yet implement persistent leases, exponential retry metadata, dead-letter handling, or a scheduled service runner. These are deployment gates, not hidden assumptions.

## Retention and legal hold

`setCaptureMediaRetention` requires the separate `capture.media.retention` IAM permission, optimistic record version, idempotency key and correlation ID. The update records:
- optional retention policy code and a timezone-explicit `retain_until`;
- active legal-hold state and a reason (10–500 characters);
- the authenticated actor and timestamp that placed the hold.

Clearing a hold clears active hold metadata but leaves the audit/outbox history. Manual deletion rejects an active legal hold. The reconciliation worker will not begin retention disposition while `legal_hold = true`; once the hold is released and `retain_until` has elapsed, it commits `delete_pending`, removes the object and marks the manifest deleted.

No default legal retention period is inferred. An institution must define retention rules per record class, purpose, jurisdiction and contract. No legal-hold intake/release workflow, records-management approval, archival export or secure-erasure certification is claimed.

## IAM and migration

Migration `0009_capture_media_operations.sql` adds:
- `capture.media.reconcile` for the worker service principal;
- `capture.media.retention` for authorized records-management operators;
- retention and legal-hold columns with actor-attributed constraints;
- forced-RLS policy extensions and trigger-enforced permission/state boundaries.

The institution must provision service identities and grant these permissions through its own IAM approval process. Do not grant them to ordinary clinical roles by default.

## Operational acceptance still required

Before any real patient documents:
1. Select and configure the hospital's KMS/HSM or approved envelope-key service and prove historical-key retrieval, key rotation, revocation, backup and disaster recovery.
2. Deploy ClamAV (or another institution-approved scanner/content-disarm service), secure its local socket/network boundary, update signatures, monitor it and run an institution-approved malware test corpus in a controlled environment.
3. Add persistent worker leases, backoff/jitter, bounded retries, dead-letter escalation, metrics/alerts and an actual scheduler service identity.
4. Define institution-approved retention schedules, legal-hold authority, disposition evidence, export and restore procedures.
5. Validate backup/restore, threat model, isolation, filesystem/object-store recovery, capacity and failure behavior.
6. Complete institutional security, privacy, legal and clinical governance.

All repository integration tests use synthetic fixtures. They do not certify the external scanner, key service or hospital operational controls.
