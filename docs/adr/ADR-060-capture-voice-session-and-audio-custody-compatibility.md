# ADR-060 — Capture voice sessions and original-audio custody compatibility

- **Status:** Proposed; implementation is blocked until independent architecture, security/privacy and clinical-governance review.
- **Date:** 2026-12-30
- **Scope:** Additive persistence and source association for supervised Capture voice sessions.
- **Related:** ADR-014, ADR-015, ADR-020, ADR-024, ADR-058, Issue #36 (HPSIE Stage 3).
- **Parent:** MEDFLOW Core / Capture / Workflow / Clinical Documentation. HPSIE is not a separate bounded context.

## 1. Decision summary

The preferred compatibility model is to persist a voice capture session inside the existing Capture domain and extend the existing Capture media manifest with an explicit, mutually exclusive source owner:

- legacy document/image media remains owned by `capture.intake_imports` through `import_id`;
- voice original media is owned by a persisted `capture.voice_capture_sessions` row through `voice_session_id`;
- exactly one of `import_id` and `voice_session_id` is present for every media object;
- all bytes continue through the existing ADR-015 encrypted object-store, key-provider, malware-scanner, quarantine, retention, reconciliation and deletion ports;
- PostgreSQL stores only scoped metadata, custody state, hashes and opaque object/session references.

This proposal does **not** authorize a migration, MIME allowlist change, media adapter change, HTTP endpoint, microphone activation, ASR inference, transcript processing or PHI. No PHI is authorized or processed in this stage. Those require a later implementation PR after this ADR is independently reviewed and explicitly accepted.

## 2. Current repository facts and incompatibilities

The current contracts and implementation are not yet one working voice-custody path:

1. `contracts/v1/voice-capture-session-create.schema.json` defines the request boundary: server-context reference, capture mode, locale, capture policy reference, notice disposition/evidence, record-audio decision, device reference and idempotency key. Patient/encounter references are required for the clinically contextual modes. There is no persisted Capture voice-session table in the current migration set.
2. `contracts/v1/voice-extraction-candidate.schema.json` requires a source-session reference, transcript revision reference, audio reference/hash (nullable only when policy does not retain audio), source spans, model/version lineage and `pending_human_review` with `human_approval_required=true`. It does not authorize an inference or clinical-write path.
3. `contracts/v1/capture-asset.schema.json` lists `audio/wav` and `audio/mpeg`, but this schema is not proof of runtime support.
4. Migration `0008_capture_media_custody.sql` creates `capture.media_objects` with a mandatory `import_id` foreign key to `capture.intake_imports`. Its media-type check is PDF/JPEG/PNG only. The existing forced-RLS select/insert/update policies also prove source visibility through that intake import.
5. `src/capture-media/capture-media-repository.js` creates media objects only for an import-owned path and enforces the synthetic fixture marker. It cannot correctly attach a voice session without fabricating an intake import, which is prohibited.
6. `src/capture-media/media-object-store-port.js` and `src/infrastructure/storage/encrypted-filesystem-media-object-store.js` currently accept and structurally detect PDF/JPEG/PNG. The store uses the injected institution-controlled key provider and AES-256-GCM; it must not be bypassed or duplicated for audio.
7. Migration `0009_capture_media_operations.sql` and ADR-015 establish retention dates, actor-attributed legal holds, quarantine, exact-hash scanner results, tombstone-first deletion and reconciliation semantics. The repository still documents KMS/HSM recovery, backup/restore, scheduled reconciliation and institutional policy as production blockers.
8. ADR-020 requires explicit push-to-talk, visible recording state, pause/stop and manual fallback. Policy, notice, purpose and retention must be resolved before microphone access; always-on recording and default cloud inference are rejected.

**Consequence:** adding `audio/wav` or `audio/mpeg` to the current MIME allowlist alone would create an unsafe, incomplete path. It would not provide a persisted session owner, correct RLS source visibility, audio metadata validation, idempotent custody or lifecycle reconciliation.

## 3. Proposed domain model

### 3.1 Persisted voice session

Add a Capture-owned `capture.voice_capture_sessions` table in a new migration after the current migration registry (currently through `0055_piset_workforce_assignment_snapshot.sql`). The proposed row is a durable authorization and provenance anchor, not an audio blob or ASR job.

The table should carry:

- composite tenant/facility scope and opaque session UUID;
- purpose code and server-resolved capture-context reference;
- resolved patient and encounter UUIDs where the capture mode requires them;
- authenticated actor issuer/subject;
- capture mode and locale;
- resolved capture-policy identifier, version and content digest;
- validated notice disposition and notice-evidence reference where required;
- server-validated device reference;
- `record_audio` decision and, only when recording is retained, the resolved retention-policy code and disposition time;
- lifecycle status, optimistic record version, server timestamps and correlation/idempotency provenance.

The supplied v1 references are request identifiers, not authorization. A `CaptureContextResolver`, `CapturePolicyResolver`, `CaptureNoticeVerifier` and authorized-device resolver must turn them into current server-side facts. A client cannot choose tenant, facility, actor, purpose, patient, encounter, assignment, policy version or retention rule.

Patient-bound sessions must be checked against the existing patient access scope for the same tenant, facility and purpose. Encounter and patient linkage must be validated as one relationship, not as two independently accepted client references. Operational modes without a patient/encounter must still have an explicitly authorized facility/purpose context.

Suggested lifecycle:

`authorized -> capturing -> stopped -> custody_pending -> source_available`

`source_available` is permitted only when the linked `capture.media_objects` row has `storage_state = 'available'`, `scan_status = 'clean'`, `review_status = 'approved'`, and its immutable `sha256` equals both the stored-byte digest and scanner-attested digest. The session status must be advanced in the same version-checked database transaction that verifies this manifest state and appends the corresponding audit/outbox event; it must not become a second, independently writable source of truth. A row in `quarantined`, `rejected`, `delete_pending` or `deleted` can never satisfy `source_available`. When retention later deletes an object, the session must be marked `source_disposed` in the same transaction or current availability must be derived from the deleted manifest row; historical custody events remain append-only.

Alternative terminal/review states are `source_not_retained`, `source_disposed`, `denied`, `interrupted`, `custody_failed` and `cancelled`. `record_audio=false` resolves to `source_not_retained` and creates no media object. No failure state may be interpreted as a successfully retained source.

### 3.2 One existing media manifest, two mutually exclusive source owners

Keep `capture.media_objects` as the sole media-custody manifest. Add `voice_session_id` and make `import_id` nullable in a new additive migration, then add a database check equivalent to:

```sql
CHECK (
  (import_id IS NOT NULL AND voice_session_id IS NULL)
  OR
  (import_id IS NULL AND voice_session_id IS NOT NULL)
)
```

Add the composite foreign key from `(tenant_id, facility_id, voice_session_id)` to the new Capture voice-session table. Under this proposal, each voice session owns exactly one original media object; enforce that invariant with a partial unique index on `(tenant_id, facility_id, voice_session_id)` where `voice_session_id IS NOT NULL`. Upload chunks/retries are transport mechanics, not additional original media objects. Any future multi-object/segmented-source model requires a separate compatibility decision.

This is an extension, not a reinterpretation, of the legacy import path. Existing rows remain `import_id IS NOT NULL AND voice_session_id IS NULL`; their source ownership, immutability, review and retention semantics do not change. Historical migrations `0008` and `0009` must remain untouched. The new migration must not backfill fake imports or reassign any historical media object.

The new manifest association must be enforced by:

- database CHECK/FK constraints and immutable-source triggers;
- forced RLS for tenant/facility/purpose;
- source visibility through either the exact legacy import or the exact authorized voice session;
- patient access-scope verification for patient-bound sessions;
- application-level authorization in addition to RLS;
- audit and transactional outbox events for session and media state transitions.

RLS policies must be reviewed as a full set. A nullable `import_id` without the owner XOR check and a second source-aware visibility branch is expressly rejected.

### 3.3 Audio-specific metadata

Add a metadata-only one-to-one extension (proposed name: `capture.voice_source_metadata`) keyed by `(tenant_id, facility_id, media_object_id)`, with a composite foreign key to `capture.media_objects` and a primary/unique key that permits at most one metadata row per media object. It may exist only for a voice-session-owned media object; it must not become a second custody manifest. The metadata is immutable after parser acceptance and contains fields that do not belong in the generic media manifest:

- parsed container and codec identifier;
- duration in milliseconds;
- sample rate in hertz;
- channel count;
- optional bit depth/encoding fields when structurally present.

The parent media manifest remains authoritative for object UUID, media type, byte size, plaintext SHA-256, encrypted-store receipt, key identifier, scanner hash/verdict and custody lifecycle. The parent session remains authoritative for capture device reference, actor, capture timestamp, policy, notice and retention decision. Do not copy audio bytes, filenames, patient text or raw device details into PostgreSQL.

The parser must derive metadata from bytes, not trust browser MIME declarations or client-supplied duration/sample rate/channel count. Invalid, truncated, unsupported or internally inconsistent audio fails closed before it becomes a usable source. The current `0008_capture_media_custody.sql` schema caps `byte_size` at 52,428,800 bytes (50 MiB); the encrypted filesystem adapter defaults to 10 MiB and refuses a configured maximum above 50 MiB. The initial synthetic WAV path must enforce the effective minimum of the institution policy limit, configured adapter `maxBytes` and the existing 52,428,800-byte schema ceiling. Any future Capture voice-session migration must not raise that ceiling. The current encrypted store accepts byte buffers, so ingestion must enforce the limit before fully buffering content; any streaming upload design needs a separately bounded adapter and review.

The existing v1 Capture Asset schema lists WAV and MPEG, but runtime support is not implied. The first synthetic fixture slice should start with the narrowest format whose parser and tests are deterministic (initial proposal: RIFF/WAVE with uncompressed PCM format tag 1). Reject RIFX, RF64, compressed formats, unsupported WAVE_FORMAT_EXTENSIBLE variants, malformed chunk lengths, integer-overflow/offset inconsistencies, truncation and excessive chunk counts. MPEG support remains blocked until frame/container detection, metadata parsing, limits and adversarial fixtures are implemented and reviewed. Do not claim support for browser MediaRecorder formats that are not represented by the current v1 contract.

## 4. Authorization, notice and retention

Create a dedicated session authorization command boundary, using the existing Core identity, tenant/facility membership, purpose grant, patient-access scope, audit and idempotency infrastructure. The exact permission/command codes must be added to the current allowlists in the new migration; they must not be enabled through broad role grants.

Session creation must fail closed when any of the following is unresolved:

- authenticated actor and active facility/assignment;
- server-derived tenant, facility and purpose;
- applicable patient/encounter/context authorization;
- active capture policy and its version;
- notice disposition and required evidence;
- authorized device reference;
- retention decision when `record_audio=true`.

The submitted `notice_disposition`, `notice_evidence_ref`, `device_ref` and `capture_policy_ref` are untrusted references/claims until verified against the institution's current policy and evidence authorities. A string supplied by the browser is not proof of notice, consent, policy approval or device authorization.

When `record_audio=false`, the session may persist the minimum required metadata and must not create an audio media object. No hidden copy, temporary durable file, transcript cache or unapproved derivative may be retained. Ephemeral streaming transcription is outside this stage.

When `record_audio=true`, the resolved retention policy and disposition must be persisted before recording begins. The current `capture.media_objects` retention/legal-hold lifecycle remains authoritative for the object. Any policy conflict, absent retention rule or unresolved hold fails closed.

## 5. Custody saga and authority boundaries

The original source object follows ADR-015:

1. Authorize and persist the Capture session in its scoped transaction.
2. Validate policy, notice, device, context and retention before microphone access.
3. After explicit stop, parse the audio container and calculate the source SHA-256 from the exact submitted bytes.
4. Commit an `upload_pending` manifest row associated with `voice_session_id` (never a dummy `import_id`) and a durable idempotency response.
5. Use the existing encrypted media object store with an opaque object UUID; verify the receipt and read-back bytes/hash.
6. Use the existing malware-scanner port and bind the verdict to the exact source SHA-256. Scanner exception, unsupported result or hash mismatch never becomes clean.
7. Preserve quarantine, human review, retention/legal-hold and tombstone-first deletion behavior. A voice source is not readable through a new broad worker path.
8. Reconciliation resumes interrupted upload/delete operations using the existing media reconciliation patterns and the session/source linkage.

No second HPSIE object store, filesystem root, key service, malware scanner, database, message broker, worker runtime or queue is introduced. Runtime processing, once separately authorized, must use the existing durable MEDFLOW Workflow and typed application ports. It receives opaque references and bounded authorization, not raw SQL credentials, unrestricted filesystem paths or direct database access.

The existing ADR-015 human-review-before-availability rule remains in force. Whether a later ASR worker needs a separately scoped quarantine-read capability or waits until source media is reviewed is **not decided here**; it must be resolved in the ASR execution ADR and must never be solved by bypassing `readApprovedCaptureMediaObject`.

## 6. Event, audit and migration impact

The implementation migration must add the session aggregate/resource to the current allowlists without dropping any existing values:

- identity permission grants and command-idempotency command-type constraints;
- audit access-event resource types;
- integration outbox, inbox and consumer-position aggregate types;
- outbox domain-command RLS policy;
- application event catalogue and event-envelope JSON Schema;
- source-aware media RLS policies, indexes, FKs and immutable-source triggers;
- the migration registry and contract/integration test fixtures.

Suggested event aggregate: `capture_voice_session`. Media custody continues to use the existing `capture_media_object` aggregate. Session and media commands must be idempotent, optimistic-versioned and transactionally audited/outboxed. Event payloads contain opaque IDs, scope, event/version and non-PHI metadata only; never audio bytes, transcript text, credentials or patient content.

The candidate migration name is `0056_capture_voice_session_and_audio_source_custody.sql`, subject to a fresh migration-registry check at implementation time. This ADR does not create that migration.

## 7. Backward-compatibility proof required before acceptance

The implementation PR must demonstrate all of the following:

1. The bytes and SHA-256 of historical `0008` and `0009` migrations are unchanged.
2. Every legacy media row still satisfies `import_id IS NOT NULL AND voice_session_id IS NULL`.
3. Existing import-owned PDF/JPEG/PNG create, scanner, human-review, read, legal-hold, retention, reconciliation and delete tests pass unchanged.
4. New voice rows satisfy `import_id IS NULL AND voice_session_id IS NOT NULL`; no fake intake import is created.
5. Source association cannot be moved between import and session after insertion.
6. Cross-tenant, cross-facility, cross-purpose, cross-patient, cross-encounter and cross-session access fails at both application and PostgreSQL RLS boundaries.
7. Duplicate idempotency with the same request replays the same session/object; a reused key with different request content conflicts.
8. Interrupted custody can be resumed without duplicate objects or state promotion.
9. Tampered bytes, incorrect source metadata, key unavailability and scanner failure fail closed; scanner failure remains quarantined.
10. Human reviewer denial, retention expiry, legal hold and interrupted deletion preserve current custody semantics.
11. No production HTTP media endpoint, microphone capture route or PHI pathway appears in the implementation.
12. All audio fixtures are deterministic synthetic fixtures, explicitly marked and verified by tests; a marker is a test guard, not proof that arbitrary content is non-PHI.
13. The Stage 3 implementation preserves the existing `synthetic_only = true` database guard and synthetic-only application boundary. A future Capture voice-session migration must not relax that invariant. Any future non-synthetic/production media path requires a separate ADR, institutional authorization and production security/privacy gates.
14. The session cannot report `source_available` unless the linked manifest is hash-matched, scanner-clean and human-approved; retention deletion cannot leave a currently available session state.
15. The partial unique source-owner index and metadata-to-manifest composite foreign key prevent duplicate original objects or orphaned audio metadata.
16. The parser and upload path enforce the minimum of policy limit, configured adapter limit and 52,428,800 bytes; no test or runtime path bypasses the existing 50 MiB database/store ceiling.

Required negative tests include missing/expired policy, missing notice evidence, unregistered device, unauthorized actor/assignment, expired patient-access scope, encounter/patient mismatch, `record_audio=true` without an active retention policy, unsupported media/container, cross-session object substitution, idempotency conflict, malformed metadata, duplicate source ownership and attempts to read quarantined/rejected/deleted media.

## 8. Alternatives considered

- **Create a dummy intake import for each voice session:** rejected. An intake import is a different domain command and would falsify provenance and patient workflow semantics.
- **Add audio MIME strings to the existing allowlist only:** rejected. It does not create session ownership, parser validation, correct RLS or source metadata.
- **Create a second voice/HPSIE media manifest, object store or key provider:** rejected. It duplicates ADR-015 custody authority and invites inconsistent scanner, retention and deletion behavior.
- **Store audio bytes in PostgreSQL:** rejected. Database rows remain metadata/reference only.
- **Make `import_id` nullable without an exclusive source-owner constraint and new RLS branch:** rejected. It would weaken the existing import-scoped security boundary.
- **Expose a general HTTP upload route now:** rejected. Production scanner, KMS/HSM, backup/restore, reconciliation scheduling, retention approval and institution authorization remain incomplete.
- **Begin ASR, transcript or clinical extraction in this stage:** deferred. Stage 3 is session and source custody only.

## 9. Consequences and residual blockers

**Positive:** voice sessions obtain a durable Capture owner; the source object remains under one custody authority; existing document/image imports keep their identity; policy, notice, device and retention are attributable; future audio processing can use opaque, auditable references.

**Costs:** the existing media RLS and repository source-association logic need a carefully reviewed additive extension; audio requires bounded format parsers and metadata checks; session and media lifecycles must reconcile across PostgreSQL and filesystem operations; event catalogue/check constraints must evolve additively.

**Production blockers remain:** institution-approved recording and notice policy, privacy/legal basis, production KMS/HSM or equivalent key custody, historical-key recovery, encrypted backup/restore, production scanner/signature operations, scheduled reconciliation/leases/backoff/dead-lettering, retention/disposition rules, security review, clinically adjudicated Spanish-Mexico evaluation data, human-factors review and explicit institutional pilot acceptance. The current `synthetic_only = true` guard also remains in force; changing it is outside this ADR and cannot be bundled into a future Capture voice-session migration.

Software CI, synthetic fixture tests or acceptance of this ADR cannot satisfy those gates.

## 10. Acceptance and implementation sequence

This ADR may be accepted only after independent review by:

- MEDFLOW Capture/Core architecture owner;
- security/privacy reviewer independent of the author;
- clinical safety/governance reviewer for the intended capture workflows;
- institutional legal/privacy authority for notice, purpose and retention where an actual deployment is proposed.

After acceptance, implementation proceeds as a separate PR:

1. migration and source-owner constraints/RLS;
2. session contract conformance, context/policy/device/notice resolvers and idempotent session repository;
3. WAV metadata parser and synthetic-only encrypted custody path through ADR-015 ports;
4. scanner/quarantine/review/retention/reconciliation regression suite;
5. independent schema/security/privacy review and full PostgreSQL-backed CI.

## 11. Independent review decision register

The following are explicit acceptance questions for reviewers. CI and author-side inspection do not close them. Each reviewer must record a reasoned disposition (accept, reject or request changes) against this exact ADR revision.

### Architecture / database reviewer

1. **RLS policy composition:** prove that session visibility, media visibility and patient-access scope compose without a recursive-policy failure, policy widening or implicit owner bypass. Specify the exact session/media predicates, transaction-local context variables, grants and negative tests. Do not introduce a broad `SECURITY DEFINER` bypass as a shortcut.
2. **Single source of truth:** confirm that `capture.media_objects` remains authoritative for object custody, while `capture.voice_capture_sessions` holds session authorization/provenance and a derived lifecycle projection. Define how the projection is advanced/reconciled and prevent a session row from asserting availability independently of the manifest.
3. **Retention consistency:** resolve how the immutable session snapshot of policy/version/digest/disposition relates to the operational `retention_policy_code` and `retain_until` on the media manifest. Define the equality/derivation rule, authorized changes, audit evidence and legal-hold precedence so the two representations cannot drift silently.
4. **Atomicity and recovery:** verify idempotent session creation, one-original-object uniqueness, concurrent stop/upload/retry behavior, partial object-write recovery, optimistic version checks, and transaction boundaries across manifest, session status, audit and outbox.
5. **Schema evolution:** prove the XOR owner CHECK and composite FKs are valid for all historical rows, that no old import path changes, and that all current migration/permission/resource/aggregate/event allowlists are extended additively without replacing unrelated policies.

### Security / privacy reviewer

6. **Notice and legal basis:** distinguish patient/staff notice, acknowledgement, consent where legally required, and the institution's lawful basis. Verify that a client-provided notice string/reference is not treated as proof and that policy-specific evidence is resolved server-side.
7. **Data exposure:** verify no audio, transcript, patient text, filename, device identifiers or credentials leak into event payloads, logs, SQL metadata, error messages, reports or generic telemetry.
8. **Bounded ingestion / parser:** verify request-body limits are enforced before unbounded buffering; the effective ceiling is the minimum of policy, adapter and schema limits. Review RIFF/WAVE chunk parsing, chunk count/size bounds, integer arithmetic, padding, truncation and CPU/memory exhaustion behavior. The supported PCM bit depths/sample rates/channel counts/duration must be explicit in the implementation contract rather than inferred from the container label.
9. **Key/scanner failures:** verify key unavailability, authentication failure, read-back mismatch, scanner timeout/error and scanner hash mismatch never promote a source; confirm existing quarantine/recovery behavior applies without a permissive fallback.
10. **Synthetic-only boundary:** verify `synthetic_only = true` and the synthetic fixture guard remain enforced in both database and application paths. A fixture marker alone is not proof that arbitrary content contains no PHI.

### Clinical governance reviewer

11. **Capture workflow:** verify explicit push-to-talk, visible recording state, pause/stop, manual fallback and patient/encounter relationship checks are enforceable before microphone access for each proposed capture mode.
12. **Clinical authority:** verify voice output remains source evidence or a pending candidate, never an attested fact; preserve negation, uncertainty, temporality, laterality and speaker attribution; no document/signature/order/clinical write is authorized by this stage.
13. **ASR access boundary:** confirm that Stage 3 itself does not add an ASR quarantine-read path. A later ASR ADR must explicitly decide whether processing may read quarantined-but-scanned bytes through a narrowly scoped application port or must wait for human media approval; it may not bypass `readApprovedCaptureMediaObject`.

### Institutional legal / privacy authority (required before deployment)

14. Determine the lawful basis, notice/consent requirements, purpose limitation, retention schedule, access rights, legal-hold rules, data-subject handling and approved sites/workflows. No engineering proposal or synthetic CI run can substitute for this determination.

Reviewers should also record unresolved items as blockers rather than treating absence of a negative test as evidence of safety.

## 12. Research-only review pathway while in-person reviewers are unavailable

The targeted literature and open-source review is recorded in [HPSIE Stage 3 — literature and open-source landscape review](../research/hpsie-stage3-literature-and-open-source-landscape-20261230.md).

This pathway is explicitly a **desk review by the implementation team**, not an independent clinical, legal, security or institutional approval. Until qualified reviewers become available:

- permitted work is limited to literature updates, source/commit/licence inventory, reproducible non-patient benchmark harnesses, public-data licence verification, synthetic fixtures and offline research on non-patient audio;
- no patient/staff recording, microphone activation, PHI, production audio, model endpoint, clinical transcript promotion or deployment is permitted;
- public Spanish corpora may support engineering comparisons but cannot establish hospital-domain or clinical validity;
- model/repository selection remains provisional until the exact model checkpoint, weights licence, dependencies, telemetry, provenance, resource budget and target-task benchmark have been audited;
- any unresolved review-register question remains open. A paper, an automated check, or an author-written research appendix cannot close an independent-review decision.

The research review recommends beginning with a frozen Whisper multilingual baseline and Qwen3-ASR-0.6B as a second model family, evaluated separately on licensed Mexican-Spanish public resources. Faster-Whisper, whisper.cpp and WhisperX are treated as runtime/segmentation/alignment variants around Whisper, not independent recognizer families. VAD and diarization remain optional components with their own error and licence review.

This research-only lane does not change the Proposed status of this ADR, does not authorize a future Capture voice-session migration, and does not relax the existing synthetic-only guard.


No implementation worker may self-approve or merge its own PR. Until then, session persistence, audio custody, MIME support, HTTP ingestion, microphone access and all production voice behavior remain unimplemented/disabled.
