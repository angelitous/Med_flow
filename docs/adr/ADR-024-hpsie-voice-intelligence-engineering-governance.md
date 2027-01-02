# ADR-024 — HPSIE voice intelligence as a governed MEDFLOW capability

- **Status:** Proposed; requires architecture, clinical safety, privacy and institutional review
- **Date:** 2026-12-18
- **Scope:** Voice Intelligence & Clinical Capture inside MEDFLOW; research codename HPSIE
- **Related:** ADR-014, ADR-015, ADR-020, ADR-021; Core reference architecture; AI Agent Runtime and Governance; Capture/Clinical Record architecture

## Context

MEDFLOW needs voice to become a reliable, attributable input channel across hospital workflows. Existing architecture defines supervised capture, encrypted object custody, source-linked candidate extraction, professional review, typed domain commands and audit/provenance. Existing voice v1 contracts define capture-session creation and a pending-human-review extraction candidate.

The repository does not yet implement production audio capture, audio quality processing, VAD/segmentation, an ASR inference adapter, transcript revision persistence, acoustic verification, confidence calibration, clinical ASR benchmarking or production human-review promotion. HPSIE must therefore extend the current architecture without creating a parallel runtime or competing ownership model.

## Decision

1. **HPSIE is an internal MEDFLOW capability, not a product, repository, hospital service or independent architecture.** It is implemented in the existing modular monolith and its established bounded workers.
2. **Preserve ADR-014 authority boundaries.** Models and agents are untrusted contributors. They cannot establish actor, facility, purpose, patient identity, clinical truth or command authority.
3. **Preserve ADR-015 media custody.** Original audio bytes remain outside PostgreSQL in institution-controlled encrypted object storage. Use the existing Capture media port, manifest, scanner/quarantine and key-provider abstractions. Do not create a second audio store, bucket contract or key service.
4. **Preserve ADR-020 capture semantics.** Push-to-talk is the first mode; no always-on ambient recording by default. Recording state is visible, pause/stop is explicit, manual fallback remains available, and policy/notice/retention are resolved before microphone access.
5. **Use the existing durable MEDFLOW workflow runtime.** ASR work is a durable, idempotent job dispatched through existing orchestration, leases, retry/recovery and audit patterns. A separate worker service or broker is not introduced without measured evidence and a new ADR.
6. **Keep model workers database-blind.** Workers receive opaque object references and scoped job payloads; they call typed application ports/use cases and return versioned results. They hold no patient-table credentials, arbitrary SQL, unrestricted filesystem/network or institution secrets.
7. **Create provider-neutral adapters.** ASR, VAD, aligner, acoustic-confidence, terminology/extraction and model-registry interfaces are replaceable. Local on-prem inference is the default; external egress remains disabled unless institutionally approved under data-classification and processor agreements.
8. **Preserve each evidence layer.** Original audio, audio-quality report, VAD/segment map, each engine hypothesis, aligned transcript revision, consensus/rescoring result, extraction candidate, review decision and approved domain fact are distinct versioned artifacts. Do not overwrite one with another.
9. **Treat ASR and extracted concepts as candidates.** The two existing v1 contracts remain authoritative and backward compatible. The candidate must remain pending human review and human approval required until an approved domain command is executed by an authorized professional.
10. **Use disagreement and confidence for selective review only.** ROVER, acoustic rescoring, phonetic verification, forced alignment and confidence calibration are optional, separately evaluated evidence channels. None can authorize a clinical write.
11. **No silent clinical normalization.** Preserve negation, uncertainty, temporality, laterality, speaker attribution, numbers, decimal values, units and source wording. Deterministic validation may reject or flag a candidate; it may not invent a replacement value.
12. **Evaluate by clinical workflow.** Benchmark dictation, patient interview, nursing assessment, handoff and multi-speaker conversation separately. Clinical safety metrics supplement WER/CER/PER.
13. **Use synthetic-only data until all production gates are satisfied.** Public corpus use is conditional on licensing; institution recordings require formal approval and a documented lawful purpose.
14. **Keep GitHub agents distinct from runtime workers.** W00–W10 profiles are scoped software-development/review roles. They do not run inside the hospital runtime, access patient data or receive production credentials. Runtime ASR workers are deterministic services governed by MEDFLOW Core.
15. **Separate authorship and review.** The agent/person implementing a module cannot be its sole independent reviewer. Independent traceability and security review are mandatory for consequential stages.

## Consequences

### Positive
- Reuses existing Core, Capture, AI Gateway and workflow ownership.
- Prevents duplicated media stores, databases, contracts and worker runtimes.
- Makes each acoustic/model output reproducible and independently reviewable.
- Preserves human authority and institutional custody.
- Allows local ASR and later models to be replaced without altering clinical domain APIs.

### Costs and trade-offs
- Requires model, dataset, terminology and preprocessing version management.
- Local inference needs institution-managed compute, deployment and security operations.
- Review and adjudication add work but are necessary for safety.
- The evidence and validation burden is higher than for a generic dictation application.
- Production availability remains blocked until media object and key recovery, privacy, clinical validation and institution-specific acceptance are complete.

## Rejected alternatives

- Separate HPSIE repository or hospital service: rejected because it duplicates Core and weakens domain ownership.
- ASR-specific independent database or object store: rejected because Capture owns media custody and MEDFLOW Core owns structured state.
- Direct model-worker PostgreSQL access: rejected because it bypasses domain authorization, transactions, audit and version checks.
- Transcript-to-record auto-write: rejected because transcription errors and model omissions/insertion are not clinical approval.
- Ambient recording as initial feature: rejected under ADR-020.
- One engine, one WER score, or one confidence threshold as proof of safety: rejected because errors vary by task and clinical severity.
- Model weights downloaded in pull-request CI: rejected for cost, reproducibility, supply-chain and isolation reasons.

## Required implementation sequence

1. Stage 0 repository/PR reconciliation and immutable architecture inventory.
2. Stage 1 scientific evidence register, claim ledger and traceability checks.
3. Stage 2 W00–W10 agent profiles, instruction hierarchy and least-privilege CI.
4. Stage 3 verify Capture v1 contracts and media-custody integration without changing v1 schemas.
5. Stage 4 implement a local ASR adapter contract and synthetic offline baseline.
6. Stage 5 build speaker-separated benchmark manifests and two-engine evaluation.
7. Stage 6 add VAD, quality gating, alignment and acoustic disagreement analysis.
8. Stage 7 add calibrated confidence and selective review routing.
9. Stage 8 add narrow clinical concept extraction and deterministic field validation.
10. Stage 9 connect candidate review to approved document/domain commands.
11. Stage 10 complete privacy/security/clinical safety, media backup and recovery, usability and institutional pilot gates.

Every vertical slice must include requirements, contract compatibility, tests, provenance, failure/recovery behavior, experiment record and independent review.

## Production gate

This ADR does not authorize production audio capture, PHI processing, clinical documentation automation or external inference. Those remain disabled until the institution approves policy/legal basis, notice/retention, identity/access, encrypted media and key recovery, benchmark data, clinical thresholds, safety case, human factors, on-prem recovery and pilot acceptance.
