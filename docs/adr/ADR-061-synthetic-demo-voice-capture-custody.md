# ADR-061 — Synthetic HPSIE voice capture and local audio custody for institutional demo

- **Status:** Accepted for isolated DEMO implementation only
- **Date:** 2027-01-02
- **Scope:** MEDFLOW Hospital Core synthetic demonstration runtime
- **Clinical Capture ADR:** ADR-060 remains Proposed and is not implemented by this decision

## Context

The first institutional prototype must demonstrate that a voice source can be captured deliberately, preserved as an original, integrity-checked, traced to a synthetic encounter, and transformed into a reviewable text candidate without confusing source audio, speech recognition, professional interpretation and signed clinical documentation.

The existing clinical Capture media repository is an import/custody boundary for its approved media types. It is not a clinical voice-session runtime. The future clinical audio migration and any clinical ASR pathway require a separate security/privacy/clinical architecture review. This ADR does not expand that boundary.

## Decision

Implement a dedicated synthetic_demo voice lane, separate from the clinical Core and clinical Capture schemas.

The prototype exposes /synthetic-voice.html and /api/synthetic-voice/* only in DEMO. It requires a previously persisted, active synthetic encounter and an explicit user-initiated push-to-talk action with both the DEMO notice and fictional-content acknowledgements.

### Accepted capture profile

- Browser microphone access is requested only after the user activates the capture control and acknowledges both notices.
- The browser captures a single channel, resamples locally to 16 kHz, and encodes PCM signed 16-bit little-endian WAV.
- The accepted WAV profile is exact: RIFF/WAVE, 16 kHz, mono, 16 bits, 32,000 bytes/second, 0.1–45 seconds and at most 1,500,000 bytes.
- No browser SpeechRecognition, cloud ASR, network transcription service or automatic extraction model is invoked.
- The original is uploaded to the local MEDFLOW process over the local same-origin connection only.

### Custody and integrity

- Original media objects are encrypted with AES-256-GCM before storage.
- The GCM additional authenticated data binds the immutable session/object identifier, format version, key ID, SHA-256, byte size and media metadata.
- The original plaintext SHA-256 is recorded in PostgreSQL and rechecked after decrypting the stored object.
- File publication uses a private directory, non-following file opens, a private temporary file, atomic hard-link publication and file/directory sync attempts.
- The storage root is a dedicated Docker volume synthetic-demo-media, not a public/static path and not the clinical Capture object store.
- The encryption key is supplied from a local deployment secret (MEDFLOW_DEMO_AUDIO_KEY_HEX, 32 bytes in hex). No hard-coded key, generated runtime fallback, database-stored key or clinical KMS fallback is allowed. A new key is generated for each demo installation and is not committed to the repository.
- Missing/invalid keys fail closed. Missing/corrupt/tampered source objects are not returned.

### Transcript candidate and review

- The first prototype deliberately uses manual transcript entry. It records a candidate string, SHA-256, revision and candidate status only after the original is successfully custodied.
- A role-limited DEMO reviewer may accept or return the candidate. The resulting event and status are explicitly SIMULATED_DEMO_REVIEW.
- clinical_attestation=false is enforced by the database.
- The user interface and exports must retain the source hash, encryption key ID, capture profile, session ID and review state.

### Persistence and event provenance

- synthetic_demo.voice_capture_sessions stores the session and source manifest.
- synthetic_demo.voice_capture_events is append-only and records authorization, custody, transcript-candidate and simulated-review transitions.
- A deferred database constraint trigger requires a matching event for each session mutation and exact version advancement.
- Source audio never becomes a clinical document automatically. A manually entered transcript candidate remains a candidate; it is not an approved professional interpretation, diagnosis, order, prescription or signed record.

## Security, privacy and clinical boundaries

- **Synthetic content only.** No real patients, staff, identifiers, phone numbers, addresses, record numbers, credentials or PHI may be recorded or transcribed.
- The service only creates sessions linked to synthetic_demo encounters whose patient row is marked synthetic.
- No external media upload, telemetry, cloud storage, cloud speech API, ASR inference, diagnosis, treatment suggestion, clinical note generation, signature or write-back is enabled.
- The local browser microphone is explicitly permitted only in the DEMO security policy (microphone=(self)). Institutional runtime retains microphone=().
- The API is bounded by method, raw-body byte limit, strict WAV parser, session UUID, role allowlist and state transitions.
- Audio playback is through a same-origin, no-store, authenticated-decryption route; no public object URL is exposed.
- The lab is not suitable for clinical use, real patient audio, production retention schedules or clinical legal-record custody.

## Migration and compatibility

This feature adds only db/synthetic-demo-migrations/0004_synthetic_voice_custody.sql. It does not edit db/migrations/0008_capture_media_custody.sql, 0009_capture_media_operations.sql or any clinical schema.

ADR-060 continues to govern any future clinical Capture voice-session/audio-custody design. Its proposed clinical migration 0056_capture_voice_session_and_audio_source_custody.sql remains uncreated and requires independent review, including key management, threat model, malware handling, retention, deletion/legal hold, offline synchronization, audio provenance, privacy impact and clinical governance.

## Consequences

Positive:
- The institutional presentation can demonstrate a real local capture-to-custody-to-manual-candidate lifecycle with durable identifiers, hash provenance and cryptographic integrity.
- The source audio is not conflated with a transcript or professional review.
- The prototype remains isolated from the clinical Capture schema and external services.

Limitations:
- There is no automatic transcription or recognition accuracy claim.
- The key is local deployment configuration, not enterprise KMS/HSM rotation or multi-site key escrow.
- The current retention model is volume-bound DEMO retention and requires deliberate destruction of the synthetic media volume for a full fixture reset. It is not a production retention schedule.
- The simulated reviewer state is not an institutional credential or clinical signature.

## Acceptance tests

The DEMO voice feature may be shown only when tests verify:

1. Strict WAV parsing accepts the one declared PCM profile and rejects unsupported formats, sizes and durations.
2. AES-256-GCM round-trip preserves the exact bytes and SHA-256; tampering, missing key and key mismatch fail closed.
3. Database migrations create the voice session and append-only event tables in synthetic_demo, with the transition/version trigger active.
4. An active synthetic encounter can create a consented voice session; non-synthetic, discharged or missing encounters are rejected.
5. The API stores and retrieves the encrypted original, verifies its hash, saves a manual candidate and records simulated review with clinical_attestation=false.
6. The E2E test restarts the application and verifies both the session metadata in PostgreSQL and encrypted audio recovery from the dedicated media volume.
7. The clinical Capture migrations and institutional microphone permission remain unchanged.

This ADR authorizes only the synthetic demonstration implementation; it is not an approval of clinical voice capture.
