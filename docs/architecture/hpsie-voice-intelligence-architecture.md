# MEDFLOW HPSIE — Voice Intelligence architecture

- **Status:** proposed engineering specification; synthetic-only
- **Parent architecture:** MEDFLOW modular monolith, Ports and Adapters
- **Governing ADR:** ADR-024 (proposed), ADR-014, ADR-015 and ADR-020
- **Primary owners:** Capture, AI Gateway, Clinical Documentation, Workflow, Audit/Governance
- **Out of scope:** independent HPSIE service/database, ambient recording, autonomous clinical action

## 1. Architectural placement

HPSIE is a capability spanning existing MEDFLOW domains. It is not a new bounded context with independent authority.

| Capability | Owning boundary | HPSIE responsibility | Forbidden ownership |
|---|---|---|---|
| Actor, institution, assignment, patient and encounter context | Core / institutional identity | consume server-resolved references and authorization decisions | infer identity from voice or client-supplied role |
| Capture session, recording intent, policy and notice | Capture | request/track explicit authorized capture | bypass policy, notice or manual fallback |
| Audio source bytes, encryption, manifest, quarantine and retention | Capture media custody (ADR-015) | pass opaque media references to processing | new media store, database audio blobs or key custody |
| Durable job, retry, lease, cancellation and recovery | existing Workflow runtime | submit idempotent ASR/extraction jobs and consume outcomes | independent queue/broker/worker control plane |
| Model selection, provider isolation, task metadata and local inference | AI Gateway / model adapters | call approved local adapter through typed port | unrestricted provider calls or raw credentials |
| Transcript revision and provenance | Capture/Evidence + Clinical Documentation | create immutable transcript/evidence revisions | overwrite source audio or approved documents |
| Clinical templates, terminology and domain candidates | Clinical Documentation / terminology | return typed, source-linked pending candidates | write clinical facts directly |
| Review, approval and clinical record lifecycle | Clinical Documentation + professional identity | present exact field evidence for human decision | self-approval, signature or autonomous command |
| Audit and longitudinal provenance | Audit/Governance + owning domain | preserve lineage, actor, revision and event references | general logs containing raw PHI |

The module may execute in a separately scaled process only after performance/fault-isolation evidence and an ADR. The first implementation is an adapter invoked by the existing durable workflow system.

## 2. End-to-end state machine

AUTHORIZED -> CAPTURING -> SOURCE_CUSTODY_PENDING -> SOURCE_AVAILABLE -> QUALITY_ASSESSED -> SEGMENTED -> ASR_RUNNING -> HYPOTHESES_AVAILABLE -> ALIGNMENT_AVAILABLE -> ACOUSTIC_REVIEWED -> TRANSCRIPT_REVISION_CREATED -> CANDIDATES_EXTRACTED -> DETERMINISTICALLY_VALIDATED -> HUMAN_REVIEW_PENDING -> HUMAN_APPROVED -> DOMAIN_COMMAND_ACCEPTED -> AUDITED.

The state machine is not a single success-only linear path. Each state may transition to explicit failure/review states such as POLICY_DENIED, NOTICE_REQUIRED, MANUAL_FALLBACK, CAPTURE_INTERRUPTED, CUSTODY_FAILED, QUARANTINED, QUALITY_UNUSABLE, NO_SPEECH, VAD_UNCERTAIN, ASR_UNAVAILABLE, ASR_TIMEOUT, ENGINE_DISAGREEMENT, ALIGNMENT_FAILED, LOW_CONFIDENCE, EXTRACTION_UNSUPPORTED, VALIDATION_REJECTED, HUMAN_REJECTED, NEEDS_CLARIFICATION, RETRY_SCHEDULED, CANCELLED and DEAD_LETTER.

No failure state may silently transition into an approved clinical fact. The manual workflow remains available where required.

## 3. Pipeline stages and contracts

| Stage | Input | Output contract/artifact | Principal failure states | Provenance and acceptance |
|---|---|---|---|---|
| 01 Authorization/context | authenticated actor + server context | capture authorization decision | denied, missing assignment, unresolved patient/encounter | tenant/facility/purpose/actor/policy refs are server-derived |
| 02 Capture | authorized session + approved device | immutable capture event and source metadata | permission denied, device loss, interrupted, storage exhausted | explicit push-to-talk, visible active indicator, pause/stop, manual fallback |
| 03 Audio custody | approved source bytes | Capture-owned encrypted object + manifest | custody pending/failed, hash mismatch, scanner error/quarantine | SHA-256, opaque object ref, byte size, codec, sample rate, channels, duration, device ref, key ID, retention class |
| 04 Audio quality | object ref + decode metadata | quality report | corrupt/unsupported codec, clipping, excessive noise, short/empty input | exact source hash, feature algorithm/version, duration, clipping/noise/silence indicators; thresholds remain experimental |
| 05 VAD/segmentation | decoded audio + quality report | ordered segment map with offsets | no speech, overlap, VAD uncertainty, segment truncation | algorithm/version/config, source offsets; VAD is not a clinical semantic decision |
| 06 Multi-ASR | immutable segment refs + approved model registry entries | one hypothesis per engine/segment | model unavailable, timeout, OOM, invalid output | model/checkpoint hash, adapter/runtime version, decoder config, locale, preprocessing, timestamps, latency, warnings |
| 07 Hypothesis alignment | individual engine hypotheses | word/segment alignments and cross-engine alignment | alignment unavailable, low alignment score, token mismatch | aligner/model/version/config; alignment never proves correctness |
| 08 Acoustic verification | audio evidence + hypotheses + optional posterior/lattice features | acoustic evidence and disagreement report | unsupported evidence, correlated engines, low signal | feature extractor/version and evidence refs; no direct text overwrite |
| 09 Error/hallucination analysis | source, VAD map, hypotheses and disagreement | uncertainty flags, unsupported insertion/omission candidates | non-speech hallucination suspicion, no independent acoustic signal | rules/model/version; flags route review and remain non-authoritative |
| 10 Confidence calibration | raw engine features + calibration artifact | calibrated scores and risk/coverage result | calibration unavailable, drift, out-of-distribution | model-specific calibration revision, dataset/split hash, metric definitions and confidence intervals |
| 11 Transcript revision | selected/retained hypotheses plus evidence | immutable transcript revision | unresolved conflict, no acceptable hypothesis | parent revision, engine outputs, exact source spans, correction history; never mutate a previous revision |
| 12 Clinical extraction | reviewed/selected transcript + terminology version | typed candidate objects | unsupported concept, ambiguity, missing context | model/prompt/schema/terminology versions, transcript span, audio time span, uncertainty |
| 13 Deterministic validation | candidates + Core/domain read context | per-field validation outcomes | invalid code/unit/range, stale/conflicting context, wrong encounter | deterministic rule version, read refs, validation error codes; never invent a correction |
| 14 Human review | candidate + source audio/transcript + review authority | field-level approve/reject/correct/clarify decision | reviewer unavailable, insufficient source, unauthorized reviewer | actor, authority, timestamp, reason, reviewed revision, source hash; high-risk fields explicit |
| 15 Domain command | approved candidate + expected domain version + idempotency key | owning-domain result and outbox event | stale version, duplicate, authorization denied, domain rejection | typed command executed by owning domain; model worker cannot invoke raw DB writes |
| 16 Audit/longitudinal provenance | domain event + review evidence | append-only provenance record and approved timeline link | audit/outbox failure, reconciliation required | source-session, revision, field span, hashes, versions, reviewer and command outcome |

Each stage must have a separately versioned input/output schema, failure taxonomy, retryability and acceptance tests before it is implemented.

## 4. Existing v1 contract invariants

The following v1 files are inherited and must not be changed by HPSIE Stage 1/2:

- contracts/v1/voice-capture-session-create.schema.json
- contracts/v1/voice-extraction-candidate.schema.json

The extraction candidate contract requires source/session/transcript lineage, audio reference/hash, ASR/extraction/terminology version, source span, uncertainty, review state = pending_human_review and human_approval_required = true. A null audio reference may be permitted where the institution policy does not retain audio; it must not be filled with a fabricated reference.

Any new result schema (e.g. audio-quality report, ASR hypothesis, transcript revision, review decision) must be additive and versioned. If a contract change is unavoidable, create an ADR with backward-compatibility analysis and a migration/consumer plan before implementation.

## 5. Adapter boundaries

Define interfaces in the existing codebase; avoid provider-specific types in domain contracts:

- AudioDecoderAdapter
- AudioQualityAdapter
- VoiceActivityAdapter
- SpeechSegmenter
- ASRAdapter
- ASRModelRegistry
- TranscriptAligner
- AcousticEvidenceAdapter
- ConfidenceCalibrator
- ClinicalExtractionAdapter
- TerminologyResolver

All adapters accept immutable references and a bounded, explicit configuration. Every model result contains adapter/model/version/checkpoint digest, preprocessing/decoder configuration digest, locale, duration and timing. The registry records license provenance and permitted local use.

The first benchmark shortlist is Whisper multilingual and Qwen3-ASR; neither is selected. A Conformer-CTC/RNN-T model can be a later architecture-diversity comparator if local benchmark evidence justifies it.

## 6. Audio custody and worker payloads

- Audio bytes remain in the ADR-015 Capture object store outside PostgreSQL.
- PostgreSQL stores only allowed metadata, opaque object references, hashes, custody state and provenance.
- Worker messages contain opaque IDs, bounded parameters and versioned config; not PHI-rich payloads, access tokens, raw audio bytes or SQL.
- A worker resolves the object through an authenticated application port that checks its service identity and scoped job authorization.
- A worker must not obtain an unrestricted filesystem path. Streaming access is mediated by a narrowly scoped object-read adapter.
- The source object is immutable. Derivative files, if any, are new objects with a parent hash and transformation record.
- Retention policy controls whether original audio is kept. No audio copy is created merely because an ASR engine expects a file.
- Media backup/restore and key-recovery are inherited production blockers from ADR-015 and PR #24.

## 7. Clinical semantics and review

Every material candidate must retain:
- capture session and transcript revision;
- exact source text and character offsets;
- exact audio time span and segment reference where policy permits;
- ASR engine/checkpoint/version and extraction model/prompt version;
- terminology and deterministic validation version;
- uncertainty codes and calibrated confidence (if available);
- review state and reviewer decision lineage.

Preserve:
- negation and uncertainty;
- patient-reported vs clinician-observed status;
- temporality and effective time;
- anatomical site and laterality;
- speaker attribution or explicit unknown speaker;
- medication name, dose, route, frequency, quantity, decimal and units;
- source wording and correction history.

An unheard value stays unknown/needs clarification. Silence is not a negative finding. No text reconstruction may add normality, diagnosis, medication, dose, plan or examination findings that were not present in an approved source.

## 8. Evaluation architecture

Evaluate separately by workflow, speaker, environment and model version. At minimum record WER, CER, PER where phonetic references exist, concept precision/recall/F1, critical omission, unsupported insertion, negation, medication, quantity/unit, temporality, laterality, diarization, confidence calibration, risk-coverage, review correction, reviewer time, latency, throughput and memory/compute.

Use speaker-level splits and a locked final test set. Report confidence intervals and paired comparisons. Keep model selection and threshold tuning outside the final test set. An experiment must freeze dataset manifest, split, preprocessing, model checkpoint, decoding, prompt, terminology and metric version.

## 9. Runtime and failure design

Use the existing durable MEDFLOW workflow runtime for:
- idempotent job creation;
- worker lease and ownership;
- bounded retries and backoff;
- cancellation and timeouts;
- interrupted-job recovery;
- dead-letter handling and operator-visible reasons;
- replay without duplicate business effects.

A workflow may repeat model inference, but it must not duplicate a domain write. Candidate creation, review and final domain command use distinct state transitions and idempotency keys. External model providers are disabled by default.

## 10. Production gates

Synthetic-only or disabled until all of the following are institutionally accepted:
- capture policy, notices and legal basis by workflow;
- professional identity/assignment and patient/encounter authorization;
- retention, encrypted audio object backup and KMS/HSM key recovery;
- authorized datasets and adjudicated Spanish-Mexico benchmark;
- approved clinical error thresholds and clinical safety case;
- usability, human-factors and automation-bias assessment;
- on-prem inference, capacity, recovery and disaster-recovery tests;
- independent penetration/security/privacy review;
- institutional pilot acceptance and named clinical governance owner.

Passing software CI or a model benchmark does not satisfy these gates.
