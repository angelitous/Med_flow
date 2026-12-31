# MEDFLOW — Data acquisition and ingestion resilience lab v0.1

**Purpose:** exercise interrupted transfers, local artifact integrity, retry/idempotency, late arrivals, PostgreSQL rollback/restart behavior and artifact-to-transformation provenance. This is a bounded engineering reliability laboratory using local synthetic fixtures. It is not clinical validation, a production capacity benchmark or authorization to load a source into the institutional clinical Core.

## 1. Downloads, resume and SHA-256

`npm run medflow:data-download -- --url=<HTTPS_URL> --destination=<LOCAL_PATH>` downloads to `<destination>.partial` and persists `<destination>.partial.json`. It resumes only when a strong ETag or Last-Modified validator and a locally rechecked partial SHA-256 are available. Continuation uses `Range` and `If-Range`, verifies the returned `Content-Range`, and checks total byte count. A stale range rejected with HTTP 416 discards partial bytes and restarts. An HTTP 200 in response to a range request restarts from byte zero. Without a stable validator, MEDFLOW deliberately restarts rather than concatenate potentially different object versions.

Transient failures use bounded exponential backoff with jitter. Retryable partials remain local for a later invocation; authentication, authorization, missing-resource and integrity failures are terminal. Final-path publication occurs only after size, optional publisher checksum, supported archive integrity and local SHA-256 checks. Normal publication uses a same-filesystem atomic hard-link operation and refuses concurrent overwrite. With `--force`, the old known-good file remains at the final path until the fully verified replacement is atomically renamed into place; an interrupted transfer does not erase the old copy.

`--expected-sha256=<digest>` is compared to an independently published provider digest. Without it, a local SHA-256 still provides subsequent byte-integrity and lineage, but the report says `LOCAL_SHA256_ONLY`; this is not proof of publisher authenticity. Credentialled MIMIC-IV/eICU downloads continue to use the official PhysioNet CLI and `physionet verify`. No credentialing, CITI or DUA boundary is bypassed.

## 2. Corrupt, incomplete and duplicate files### Acquisition egress and filesystem boundary

External downloads are restricted to the reviewed host allowlist in `src/data-sources/acquisition-resilience.js` and require HTTPS on the standard port. Redirects are handled manually: every `Location` target is parsed and validated against the same allowlist and protocol policy before another request is made. Credentials, fragments, unapproved hosts, alternate HTTPS ports and external HTTP are rejected. The public CLI does not expose an option to override the allowlist.

The synthetic acquisition campaign is the only caller that explicitly enables HTTP, and it binds that exception to its own loopback fixture (`127.0.0.1`). Unit tests inject a fetch implementation and a test-only hostname allowlist; those overrides are not exposed through the production CLI.

The resumable sidecar stores a SHA-256 `sourceKey` derived from the normalized, policy-validated URL, not the raw URL. Resume acceptance requires that key, a supported validator, the expected partial byte count and a recomputed partial-file digest. A stale sidecar written by an older version is discarded and the download restarts.

Artifact verification opens files without following symbolic links, checks that the opened descriptor and named path identify the same single-link regular file, and then hashes and inspects the archive through that descriptor. Package auditing reuses one descriptor for digest and archive checks. The partial download descriptor stays open through write, verification and publication; path identity is rechecked before and after publication. This is intended to prevent path replacement between a file check and a later reopen.
 


Before a staging manifest is written, MEDFLOW rehashes the inventoried files and checks:
- GZIP/CSV.GZ by streaming the complete decompressed stream, verifying termination and CRC.
- ZIP by checking the ordinary end-of-central-directory record, single-disk layout and central-directory bounds. This does **not** decompress every member or verify member CRCs; ZIP64 is not guaranteed. A format-specific verifier is required before extracting ZIP64 or untrusted archives.
- Other allowed formats as opaque bytes: non-empty size and SHA-256 only; no claim is made about internal database/document validity.

A changed size/hash, symlink, special file or corrupt supported archive blocks manifest publication. Exact-byte duplicates are grouped by SHA-256 in the manifest for review. They are not deleted or collapsed automatically; repeated or empty source tables may be legitimate.

## 3. Retries and idempotency

The event key is SHA-256 of `(sourceId, sourceVersion, sourceEntity, source primary key)`. The entity/table namespace prevents numeric primary keys from different tables colliding. An identical key/content repeated inside a batch is recorded as a duplicate; a repeated key with different timestamp or payload is rejected. Different source keys remain distinct even when values and timestamps match. Across PostgreSQL batches, an existing event key is accepted only when immutable source content is identical; conflicting content is rejected.

The batch content digest excludes the new attempt's `receivedAt`, so retrying an immutable source batch after restart does not create a different digest. The original successful receipt time remains stored. A batch ID reused with different source content fails closed.

`persistIngestionBatchWithRetry({ clientFactory: () => pool.connect(), schema, plan, provenanceChain })` reacquires a PostgreSQL client for each attempt and reuses the exact immutable plan. It retries only transient SQLSTATE/network failures (serialization/deadlock/lock contention, PostgreSQL restart states and connection resets) with bounded exponential backoff and jitter. Constraint, batch-conflict, source-content and integrity errors are terminal and are not retried. A broken pooled client is released as failed before the next attempt.

## 4. Late arrivals and source time semantics

Closed batches are immutable. Late arrivals enter a new correction batch referencing the already CLOSED parent. They are never appended to or silently used to rewrite the original batch. Source event time and MEDFLOW receipt time are separate fields; lateness is checked only against a watermark with the same time basis.

- **MIMIC-IV:** `charttime`/`storetime` stay offset-aware timestamps. Documentation time is not substituted for clinical event time.
- **eICU-CRD:** offsets stay source-relative minutes and retain the clock origin, e.g. `(minutes-from-unit-admission, patientUnitStayID)`. Offsets from different `patientUnitStayID` values are never compared. A watermark for another unit is marked `NOT_COMPARABLE_DIFFERENT_SOURCE_CLOCK_ORIGIN`; MEDFLOW does not fabricate UTC dates. UTC normalization requires a source adapter with a verified unit-admission origin and must retain original offset/origin as provenance.

## 5. PostgreSQL failure, restart and recovery

`persistIngestionBatch` is a transactional research-staging adapter; it never selects a database. It only accepts schemas named `research_*` or `mf_acq_*`, rejecting `public` and clinical schema names. The integration test additionally requires an explicit loopback PostgreSQL database named `/medflow`. It creates a random schema, injects a failure after event writes but before COMMIT, verifies rollback of batch/event/provenance rows, reconnects with a new client, retries the batch, and confirms idempotent recovery, CLOSED parent immutability and correction handling.

This lab does not modify production migrations or any clinical database. Do not point `MEDFLOW_TEST_ADMIN_DATABASE_URL` at production, shared hospital data or a non-loopback host. Before deployment, the staging schema contract needs a separately reviewed migration and an operational restore/PITR drill.

## 6. Provenance, original file to each transformation

`buildProvenanceChain` starts at the original artifact SHA-256 and appends a record for each transformation. The source root binds the file digest to the staging acquisition timestamp; pass that exact value back as `sourceExecutedAt` when extending the chain. Each transformation records output SHA-256, name/version (preferably immutable Git commit or container digest), row count, execution time and a parent node ID/hash. `verifyProvenanceChain` recomputes node IDs, parent links and record hashes, detecting tampering or detached steps. The staging manifest now carries one verifiable source root per original file. Preserve the exact acquisition timestamp and chain input across retries so a restart continues the same immutable lineage.

For multi-file packages, maintain lineage per original file or a membership-verified package manifest, and link each parser, normalizer and derived output to its actual input node(s). A valid chain proves identity and linkage, not clinical correctness.

## Commands

Local-only deterministic campaign:

```bash
npm run medflow:data-acquisition-resilience
```

Metadata staging and archive audit:

```bash
npm run medflow:data-sources -- stage --source=eicu_demo --path=<LOCAL_DIRECTORY> --version=2.0.1
```

PostgreSQL integration (disposable local DB only):

```bash
MEDFLOW_TEST_ADMIN_DATABASE_URL=postgresql://...@127.0.0.1:5432/medflow node --test test/data-sources/acquisition-resilience-postgres.integration.test.js
```

CI uses local synthetic bytes and test events only. The PostgreSQL test is skipped unless a disposable loopback database is configured. No credentialled source rows, local dataset files or secrets are included in CI or PR artifacts.

## Acceptance and limits

The phase accepts only when the retry/resume path, stale HTTP 416 reset, checksum verification, corrupt-archive rejection, duplicate reporting, batch replay, conflict rejection, correction batches, MIMIC/eICU time-basis separation, transactional rollback, reconnect recovery and provenance tamper detection pass.

ZIP validation is structural, not a full member CRC audit. Opaque files need format-specific parsers. The PostgreSQL test does not prove multi-node crash consistency or production disaster recovery. Synthetic engineering tests do not establish clinical truth, source prevalence, model performance or patient safety.