# HPSIE — Voice Intelligence requirements baseline

- **Version:** 0.1.0
- **Status:** proposed; synthetic-only
- **Governing ADR:** ADR-024 (proposed), ADR-014, ADR-015, ADR-020
- **Parent:** MEDFLOW existing Core/Capture/Workflow/Clinical Documentation

## 1. Requirement conventions

Each requirement has a stable ID, owner, priority and verification method. A requirement is not implementation-complete merely because a document or model exists. The traceability ledger must link evidence, ADR, contract, implementation, tests, experiment and validation report as they become available.

## 2. Capture and custody

| ID | Requirement | Priority | Owner | Verification |
|---|---|---|---|---|
| HPSIE-CAP-001 | A capture session requires an authenticated actor and server-resolved tenant, facility, purpose, assignment, patient and encounter scope where applicable. | P0 | Core + Capture | authorization/negative scope tests |
| HPSIE-CAP-002 | Initial voice capture uses explicit push-to-talk, visible active state, pause/stop and a manual fallback. | P0 | Capture | UI state and browser permission tests |
| HPSIE-CAP-003 | Microphone access is denied until institution capture policy, notice disposition and retention policy are resolved. | P0 | Capture + Governance | fail-closed policy tests |
| HPSIE-CAP-004 | Original audio, when retention is authorized, is stored only through ADR-015 encrypted media custody outside PostgreSQL. | P0 | Capture Media | exact hash, encryption, manifest, quarantine tests |
| HPSIE-CAP-005 | A worker obtains audio through a scoped application port using an opaque object reference; worker payloads contain no raw PHI, credentials or database access. | P0 | Workflow + Security | service-scope and payload inspection tests |
| HPSIE-CAP-006 | Audio source bytes remain immutable; each derivative records parent hash and transformation metadata. | P0 | Capture Media | tamper and lineage regression tests |

## 3. Processing and ASR

| ID | Requirement | Priority | Owner | Verification |
|---|---|---|---|---|
| HPSIE-ASR-001 | Audio decoding, quality, VAD, segmentation, ASR and alignment expose versioned provider-neutral ports. | P0 | AI Gateway + Voice | contract/adapter conformance tests |
| HPSIE-ASR-002 | Local on-prem inference is the default; external model egress is disabled unless explicitly institution-approved. | P0 | AI Gateway + Security | egress policy tests |
| HPSIE-ASR-003 | Every ASR hypothesis records engine, checkpoint digest, adapter/runtime version, locale, preprocessing, decoding config, timestamps and failure/warning metadata. | P0 | ASR | provenance contract tests |
| HPSIE-ASR-004 | At least two independently developed ASR engines are compared on the same locked, speaker-separated benchmark before a baseline is selected. | P0 | Benchmark | paired benchmark report |
| HPSIE-ASR-005 | Transcript revisions are immutable and preserve original engine outputs, source spans and corrections. | P0 | Capture + Documentation | revision append-only tests |
| HPSIE-ASR-006 | Forced alignment is treated as temporal mapping of supplied text and must never be used as proof that a token was spoken. | P0 | Acoustic | negative/interpretation tests |
| HPSIE-ASR-007 | Multi-engine voting, rescoring, phonetic verification and confidence features remain optional evidence channels and cannot promote a clinical fact. | P0 | Acoustic + Safety | authority boundary tests |
| HPSIE-ASR-008 | Workers are idempotent, bounded, cancellable and recoverable using the existing MEDFLOW Workflow runtime. | P0 | Workflow | retry/replay/crash/dead-letter tests |

## 4. Clinical extraction and review

| ID | Requirement | Priority | Owner | Verification |
|---|---|---|---|---|
| HPSIE-CLN-001 | Clinical extraction emits typed candidates, never direct clinical writes. | P0 | Clinical Language | domain boundary tests |
| HPSIE-CLN-002 | Every clinically material candidate carries source session, transcript revision, exact text/time span, ASR/extraction model versions, terminology version, uncertainty and review state. | P0 | Clinical Language | schema/provenance tests |
| HPSIE-CLN-003 | V1 candidate state remains pending_human_review and human approval remains required until an approved domain command completes. | P0 | Documentation | contract compatibility and command authorization tests |
| HPSIE-CLN-004 | Negation, uncertainty, temporality, laterality, speaker/source status, numeric values, units and medication detail are preserved without silent correction. | P0 | Clinical Language | adversarial clinical test set |
| HPSIE-CLN-005 | High-risk fields (identity linkage, medication, allergy, dose, route, frequency, decimal, unit, laterality and critical values) require explicit field-level professional confirmation. | P0 | Clinical Safety | review workflow negative tests |
| HPSIE-CLN-006 | A human-approved candidate is promoted only through a typed command owned by the target domain, with current-version and idempotency checks. | P0 | Clinical Documentation | transactional integration tests |

## 5. Research and benchmarking

| ID | Requirement | Priority | Owner | Verification |
|---|---|---|---|---|
| HPSIE-RES-001 | Every research-backed decision has a primary source, evidence classification, limitations and transferability assessment for Mexican clinical Spanish. | P0 | Research | traceability check + review |
| HPSIE-RES-002 | Dataset manifests record license, version, source hash, speaker pseudonym, split and preprocessing; unauthorized rehosting is prohibited. | P0 | Benchmark + Security | manifest validation/license audit |
| HPSIE-RES-003 | Split assignment is speaker-disjoint; duplicates and related speakers are prevented from crossing splits. | P0 | Benchmark | leakage tests |
| HPSIE-RES-004 | Dictation, patient interview, nursing assessment, handoff and multi-speaker conversation are separately scored. | P0 | Benchmark | evaluation configuration audit |
| HPSIE-RES-005 | WER/CER/PER are accompanied by clinical concept metrics, omission/insertion, medication, negation, laterality, quantity/unit, calibration, review-burden and latency measures. | P0 | Safety + Benchmark | benchmark output schema |
| HPSIE-RES-006 | Each experiment freezes data/splits, model checkpoint, adapter, prompts, preprocessing, decoder, terminology, metrics and code revision. | P0 | Benchmark | experiment manifest verifier |
| HPSIE-RES-007 | Clinical superiority and deployment readiness cannot be claimed from general speech benchmarks or software CI alone. | P0 | Independent Auditor | release-gate audit |

## 6. Engineering and security governance

| ID | Requirement | Priority | Owner | Verification |
|---|---|---|---|---|
| HPSIE-ENG-001 | W00–W10 are repository-scoped development/review profiles; they are distinct from hospital runtime workers. | P0 | Orchestrator | agent-profile audit |
| HPSIE-ENG-002 | Agent tools are minimized; no agent receives arbitrary database, shell, production patient data or institution-secret access through repository instructions. | P0 | Security | profile and permissions review |
| HPSIE-ENG-003 | An implementation author cannot be its sole independent reviewer. | P0 | Orchestrator + Auditor | PR review policy audit |
| HPSIE-ENG-004 | Normal PR CI runs deterministic schema, code, traceability and security checks only; model inference and weight downloads are excluded. | P0 | CI | workflow policy tests |
| HPSIE-ENG-005 | Workflows use least-privilege token permissions and do not use privileged pull_request_target to execute untrusted code. | P0 | Security | workflow static checks |
| HPSIE-ENG-006 | No worker or workflow may merge its own implementation or weaken repository protection settings. | P0 | Governance | PR/ruleset review |

## 7. Production release blockers

These requirements are release blockers, not optional backlog:

- institutionally approved recording, notice, legal basis and retention;
- workforce/professional identity and role/assignment integration;
- encrypted media backup/restore and key recovery;
- authorized, professionally adjudicated clinical corpus;
- approved task-specific clinical thresholds and independent safety case;
- usability/human-factors evidence and reviewer workflow evaluation;
- on-prem model runtime capacity, offline behavior and disaster recovery;
- institution-specific privacy/legal/security/clinical acceptance.

## 8. Traceability baseline

The research claim ledger lives at docs/research/hpsie/evidence-claims.v1.json. Current Stage 1 links evidence, ADR, requirements and existing contracts. Implementation/test/experiment/validation references remain explicitly pending until their respective stages ship. A record with a pending stage must not be marked validated.
