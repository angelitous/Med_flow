# ADR-020 — Supervised voice-first clinical capture

- **Status:** Proposed engineering baseline; requires institution privacy, clinical safety and workforce approval.
- **Date:** 2026-12-18
- **Related:** ADR-008, ADR-011, ADR-013, ADR-014; Capture evidence and clinical record architecture.

## Context

The hospital requires low-friction, early capture of information from the first patient interaction. Voice can reduce keyboard burden, but transcription, speaker attribution and generated note systems can omit, misrecognize or introduce clinically material content. A transcript or generated note is not a legally or clinically verified record.

The repository contains a supervised synthetic Capture intake, media custody primitives and evidence provenance patterns. It does not yet contain a production audio intake pipeline, local ASR engine, clinically validated extraction, signed note workflow or institutionally approved audio retention policy.

## Decision

1. Make voice a first-class capture method available from the first authorized patient contact, alongside structured forms and manual entry.
2. Start with explicit push-to-talk/dictation sessions. No always-on ambient recording is enabled by default. A session has a visible active indicator, explicit stop/pause and manual fallback.
3. Resolve actor, facility, purpose, assignment and patient/encounter context before capture. The capture client cannot choose or merge patients through voice similarity.
4. Apply an institution-approved notice, legal-basis, purpose and retention policy before microphone use. Patient/staff notice and any consent requirements are use-case-specific; do not hard-code one legal assumption in the engine.
5. Prefer local/on-prem inference. External ASR or LLM processing remains disabled until the institution approves data classification, provider, region, egress, retention, contractual controls and security assessment.
6. Preserve source audio where the institution's policy requires/permits retention; store encrypted objects outside PostgreSQL with hash, key ID, custody manifest and retention metadata. If source audio is not authorized for retention, do not create an unapproved copy.
7. Keep audio, transcript, extracted candidate, reviewed fact and signed document as distinct, versioned objects with explicit lineage. Every candidate references source time/word spans, adapter/model/version, vocabulary mapping and review state.
8. ASR/extraction output is always a candidate. It cannot independently write to a patient record, sign a note, place a prescription/order, verify a result or trigger a high-impact command.
9. Require field-level human review for clinical promotion. Medication, allergy, dose, route, frequency, decimal, unit, laterality, identity association and critical values require explicit confirmation. Ambiguous or unheard data stays unknown/needs clarification.
10. Preserve negation, uncertainty, temporality, patient-reported vs observed status and source attribution. Never infer a normal finding from silence or overwrite a signed note.
11. Evaluate the end-to-end pipeline using clinical concept and harm-oriented metrics in addition to WER. Use role-, service-, accent-, environment- and noise-stratified evaluation with clinician-adjudicated references and prospective shadow mode.
12. Do not select a speech vendor/model until the institution's representative benchmark compares Spanish-Mexico performance, clinical critical errors, latency, local compute, privacy, licensing, offline operation and failure behavior.

## Consequences

### Positive
- Captures data earlier in the encounter and provides a consistent structure for review.
- Allows separate optimization of recording, transcription, extraction and review.
- Retains the source and correction chain for provenance and medico-legal traceability.
- Provides a controlled path from manual capture to dictation, structured extraction and only later ambient research.

### Costs and risks
- Requires local inference capacity and operations, potentially GPU capacity.
- Human review may limit time savings but is essential to prevent unverified data promotion.
- Audio retention, notice, access and deletion policy requires a customer-specific privacy impact assessment and legal approval.
- Speech quality may vary by Mexican Spanish regional accent, terminology, speaker overlap, room acoustics and microphone hardware.
- Audio, transcript and structured candidate require different access and retention policies.

## Rejected alternatives

- Always-on ambient recording by default: rejected because patient/staff notice, privacy, consent/legal basis, accidental capture and speaker attribution are unresolved for each workflow.
- Direct transcript-to-signed-note: rejected because speech recognition and generative summarization have material omissions and hallucinations.
- One confidence threshold as universal authorization: rejected because confidence is not professional authority and does not measure clinical harm.
- External cloud model as a default: rejected because MEDFLOW's deployment is institution-controlled and offline/on-prem capable.
- Destructive transcript normalization: rejected because negation, temporality, laterality, quantities and uncertainty must remain auditable.

## Required evidence before production

- Approved capture policy, notice/consent determination, privacy impact assessment and retention schedule for each location/mode.
- Security threat model, key custody and multimedia backup/restore drill.
- Clinical benchmark with Spanish-Mexico data, role/service/noise stratification and adjudicated reference labels.
- Explicit critical-error criteria and independent clinical safety review.
- Prospective shadow-mode and human-factors results.
- Verified manual fallback, queue failure, worker retry, lost-device and deletion paths.
