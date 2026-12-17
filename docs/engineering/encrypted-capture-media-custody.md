# Encrypted Capture media custody adapter

**Status:** Implemented as an infrastructure foundation in a stacked development branch; not wired to the Core HTTP API and not approved for PHI.

## Purpose

The accepted MEDFLOW architecture places original evidence bytes in institution-controlled object storage and keeps hashes, provenance, revisions and authorized references in PostgreSQL. This increment implements the first storage boundary without selecting a cloud provider or enabling document ingestion.

The adapter is deliberately separate from the legacy in-memory demo and the persisted Capture repository.

## Implemented contract

The provider-neutral port is defined in `src/capture-media/media-object-store-port.js`:

- `put({ bytes, mediaType, expectedSha256? })` stores a bounded object and returns an opaque receipt.
- `get(objectId)` returns bytes only to its trusted caller after authenticated decryption and integrity verification.
- `delete(objectId)` removes the stored object logically; it does not claim forensic secure erasure.

The receipt contains only:
- opaque UUID object identifier;
- provider and storage-format version;
- SHA-256 of plaintext bytes;
- byte size and detected media type;
- encryption key identifier.

It intentionally excludes original filenames, patient identifiers, storage paths and public URLs.

## Filesystem adapter behavior

`createEncryptedFilesystemMediaObjectStore({ rootDirectory, keyProvider, maxBytes })` provides an on-premises filesystem adapter using Node.js built-in cryptography and filesystem APIs.

- AES-256-GCM authenticated encryption is applied before bytes are written.
- Each object gets a cryptographically random 96-bit nonce and opaque UUID.
- The authenticated envelope binds the object ID, key ID, nonce, SHA-256, size and media type as additional authenticated data.
- SHA-256 is checked after decryption; altered ciphertext or metadata fails closed.
- The adapter accepts only PDF, JPEG and PNG signatures and requires the declared media type to match the detected signature.
- Upload size is bounded (10 MiB by default; configurable up to 50 MiB).
- Files are created with restrictive permissions and exclusive creation; directory and file symlinks are rejected where the host supports `O_NOFOLLOW`.
- The adapter returns metadata, never the filesystem path.

The key-provider boundary is injected and must implement:

```js
{
  async getActiveKey() {
    return { keyId: "institution-key-version", key: Buffer /* exactly 32 bytes */ };
  },
  async getKey(keyId) {
    return Buffer /* exactly 32 bytes for that version */;
  }
}
```

The adapter does not generate, persist, log or rotate encryption keys. A production key provider must be institution-controlled (for example, backed by an approved local KMS/HSM or managed secret facility), support key-version lookup for decryption, and define rotation, revocation, backup and recovery. Test keys in the unit suite are synthetic fixtures and must never be reused.

## Security and lifecycle boundary

This increment is a storage primitive, not a complete evidence-custody workflow.

Not implemented:
- HTTP upload/download routes or browser integration;
- PostgreSQL media manifest, transaction/outbox linkage or object-to-import association;
- malware scanning, content disarm/reconstruction, sandboxing or full format validation;
- quarantine approval and authorized media-read permissions;
- retention schedules, legal hold, export, disposition or secure-erasure guarantees;
- production KMS/HSM adapter, key rotation operations, backup/restore verification or disaster recovery;
- PHI ingestion or institutional approval.

The signature checks are file-type identification only. They are not malware detection, PDF sanitization or a guarantee that a file is synthetic. Therefore the adapter is not exposed through the Core API and must not be used to ingest patient documents.

## Verification

Run:

```bash
npm test
```

The unit suite uses temporary directories, synthetic PDF bytes and disposable test keys. It verifies encryption at rest, decrypt/readback, receipt validation, media-type and size restrictions, client-checksum mismatch rejection, ciphertext tamper detection, key-version lookup, opaque object identifiers and logical deletion.

A passing test demonstrates only the tested local adapter behavior. It does not establish operating-system hardening, filesystem encryption, KMS assurance, antimalware efficacy, production backup/restore or clinical/legal suitability.
