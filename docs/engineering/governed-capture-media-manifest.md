# Governed Capture media manifest and quarantine lifecycle

**Status:** Implemented in a synthetic-only development branch; not exposed through HTTP and not approved for PHI.

## Scope

This increment connects the encrypted media-object adapter to MEDFLOW Core's PostgreSQL authorization and audit boundary. It does not create an upload/download endpoint.

The new `capture.media_objects` manifest stores metadata only. It does not store original filenames, document text, patient demographics or media bytes. Its composite tenant/facility key references a persisted Capture import, which in turn is protected by patient access-scope RLS.

## Manifest and state model

The manifest stores:
- opaque media object UUID (also the storage adapter's object identifier);
- import reference, institution/facility/purpose scope and synthetic-only flag;
- storage provider and envelope version;
- plaintext SHA-256, byte size, detected media type and encryption key ID;
- scanner engine/version, scan verdict, scan-time hash and timestamp;
- lifecycle, human review and deletion states with optimistic record version.

Lifecycle:
1. `upload_pending`: durable intent is committed before writing external storage.
2. `quarantined`: encrypted object exists; scanner verdict is retained. A scanner error remains quarantined and cannot be approved.
3. `available`: only after a clean scan of the exact SHA-256 and an authorized human approval.
4. `rejected`: malware scanner rejection or human rejection.
5. `delete_pending`: durable deletion tombstone committed before object deletion.
6. `deleted`: storage deletion completed and final state recorded.

The database trigger constrains allowed transitions and keeps custody identity, source import, checksum, size, media type and storage identity immutable. Once a key identifier is bound to the stored object, it cannot be changed.

## Two-phase custody saga

PostgreSQL and local/object storage do not participate in one atomic transaction. MEDFLOW therefore commits an `upload_pending` manifest and idempotency response first, then:
- writes the encrypted bytes using the manifest UUID as an idempotent object key;
- reads the object back and verifies the receipt and bytes;
- sends the exact read-back bytes to the malware-scanner port;
- records the scanner verdict, key identifier and quarantine/rejection transition with audit and outbox in one PostgreSQL transaction.

If the process stops after the manifest commit, retrying the same idempotency key resumes the same object ID. The storage adapter rejects reuse of that ID for different content. If the external write succeeds but the final DB transaction fails, the pending manifest remains the reconciliation anchor.

Deletion reverses the boundary: a `delete_pending` tombstone commits first, then the object store removes the bytes, then the manifest is finalized as `deleted`. A retry resumes a pending deletion; a missing object is treated as an already-completed external delete.

## Authorization

New server-resolved permissions:
- `capture.media.create`
- `capture.media.read`
- `capture.media.review`
- `capture.media.delete`

All are resolved through the existing issuer/principal, tenant membership, facility membership, role binding and purpose-specific grant checks. PostgreSQL RLS is enabled and forced on the manifest. Media access is scoped to the visible import and underlying patient access-scope row. The service writes audit records and transactional outbox events without copying media bytes or patient candidate values into events.

Only `capture.media.read` can retrieve bytes, and only after the record is `available`, scanner-clean and human-approved. Quarantined or rejected objects are not readable through the protected read operation.

## Malware scanner boundary

The scanner port requires `scan({ bytes, sha256, byteSize, mediaType, objectId })` and must return:
- `verdict`: `clean`, `infected` or `error`;
- engine name and version for a conclusive verdict;
- SHA-256 of the exact bytes that were scanned.

Missing scanners fail closed. Scanner exceptions, invalid results or digest mismatches become `error`, never `clean`; the object remains quarantined. No built-in fake or permissive scanner is supplied. PostgreSQL integration tests use an explicitly labeled deterministic test double only.

## Boundaries and remaining gates

- The service accepts only marked synthetic fixtures; the marker is a development fixture guard, not a security proof that content is non-PHI.
- No Core HTTP upload/download routes or browser integration.
- No production antivirus/ICAP adapter, content disarm/reconstruction or sandbox.
- No institution-approved KMS/HSM adapter, key ceremony, revocation, backup/restore or disaster recovery.
- No reconciliation worker for abandoned pending uploads/deletions.
- No retention schedule, legal hold, export/disposition or secure-erasure claim.
- No PHI processing, clinical promotion or external HIS/EHR write-back.

Before any hospital documents can be admitted, the institution must approve identity and purpose policies, the real scanner, key custody, object storage and backups, reconciliation operations, retention/disposition, threat model, security assessment and privacy/legal/clinical governance.

## Verification

The PostgreSQL 17 integration suite covers:
- media permission grants and forced RLS;
- manifest creation linked to an authorized synthetic intake import;
- encrypted storage receipt and scanner hash attestation;
- quarantine-before-approval and approved-only byte retrieval;
- rejected infected verdict path;
- idempotent upload replay and cross-facility read denial;
- tombstone-first deletion and completed deletion state;
- transactionally audited/outboxed lifecycle transitions.

These tests demonstrate only the tested synthetic Core workflow and local adapter behavior, not production antimalware, institutional key management or clinical/legal suitability.
