# MEDFLOW — Implementation plan: clinical evolution, automatic census and contextual request governance

**Version:** 1.0.0 · **Review baseline:** 2026-12-18
**Parent:** current secure on-prem lifecycle branch (PR #24), plus interdisciplinary architecture contracts (PR #26 lineage).
**Status:** dependency-ordered execution plan. No hospital owner, schedule, partner or quality target is invented.

## 1. Purpose

Extend MEDFLOW from clinical and operational workflow orchestration into a longitudinal clinical intelligence and automated hospital census platform. The target includes daily progress documentation, voice/text/form reconstruction, contextual patient summaries, source-linked reasoning support, automatic operational and disease censuses, and safe specialist request handling.

The plan does not make MEDFLOW an autonomous diagnostician or replace an institution's EHR, LIS, RIS, PACS, ADT or clinical governance.

## 2. Current evidence and limits

Existing parent/development work includes:
- on-premise modular monolith, installation/bootstrap, PostgreSQL Core, OIDC and forced RLS;
- patient/encounter lifecycle, bed assignment/release and audit/outbox/idempotency primitives;
- supervised synthetic Capture, encrypted-media custody foundations and provenance;
- durable workflow/task runtime, explicit operational task-custody handoff, Safety Hooks and SLA/deadline event processing;
- synthetic hospital environment and event simulation;
- interdisciplinary target architecture, role/scoping model, interoperability adapter design, voice capture safety, versioned contracts and schema tests.

Still not demonstrated as operational Core capabilities:
- institutional clinical-document repository, draft/review/sign/amend lifecycle;
- voice capture/ASR processing and clinically evaluated structured extraction;
- workforce/credential/shift/on-call roster as an authoritative directory;
- secure messaging and live specialty consultation routing;
- clinical SBAR handoff and porter dispatch;
- real HIS/ADT, LIS, RIS/PACS, pharmacy and device connectors;
- automated clinical/service/disease census snapshots with verified institutional source mapping;
- validated clinical reasoning support or a locally validated longitudinal disease representation.

All current synthetic outputs remain synthetic. No live PHI or clinical care is authorized by this plan.

## 3. Workstreams

### W10 — Clinical document and evolution Core

**Purpose:** create an authoritative, versioned clinical document lifecycle before using AI to draft or reconstruct notes.

Deliverables:
- clinical document aggregate, note template registry and policy versions;
- draft, needs-review, reviewed, signed, amended, superseded and entered-in-error states;
- verified professional identity/privilege and explicit attestation;
- expected-version, idempotency, transactional audit/outbox and source-evidence references;
- source facts and human interpretations kept separate;
- NOM-004 note-type mapping, including inpatient daily evolution requirements;
- correction and amendment lifecycle preserving prior versions.

Acceptance:
- no direct model/ASR database writes;
- draft cannot be interpreted as signed;
- signatures bind the actor, privilege, encounter and exact version;
- corrections do not destructively overwrite signed content;
- source and time provenance are retrievable for every accepted clinical fact;
- note templates pass specialty and legal/clinical governance review.

Dependency: workforce authority, patient/encounter Core, evidence custody/key recovery, institution legal policy.

### W11 — Adaptive capture and clinical evolution workspace

**Purpose:** capture the patient's state at the point of care using voice, writing, forms or hybrid reconstruction.

Deliverables:
- role-/note-type-/specialty-/setting-aware evolution UI;
- explicit push-to-talk capture and transcript drafts;
- free-text entry and manual-only fallback;
- section/fact-level source links and visible differences between original and reconstructed text;
- "what changed since last signed note" comparison;
- adaptive completion classifications (hard, contextual, suggested, conditional, exception);
- unknown/not-assessed/not-applicable/patient-declined/unavailable states;
- patient-specific history and current context bundle.

Acceptance:
- no always-on recording;
- reconstruction does not invent a finding, diagnosis, treatment, dose or negative statement;
- no generic field-count or word-count score;
- emergency bypass is tested;
- clinicians can inspect and edit source-linked output before sign-off;
- review time, error, note quality and user burden are measured together.

Dependency: W10, W1 workforce directory, W7 voice stage V1 from interdisciplinary plan and institution-approved privacy/audio policy.

### W12 — Longitudinal clinical timeline and disease knowledge layer

**Purpose:** convert distributed records into a temporally correct, source-linked clinical journey.

Deliverables:
- time-aware fact/event index over Encounter, Condition, Observation, medication, procedures, imaging, results, consultation, tasks and documents;
- status history for active/suspected/confirmed/resolved/ruled-out facts;
- effective/observed/recorded/received times;
- contradiction/staleness detection and a reconciliation work queue;
- knowledge registry for guidelines, disease definitions, terminology and pathways with version/evidence strength;
- patient-specific summary that distinguishes known, provisional, uncertain, missing and conflicting data;
- research phenotypes separate from clinical diagnoses.

Acceptance:
- temporal test suite includes late, corrected, historical and contradictory data;
- a disease mention cannot promote a confirmed diagnosis by itself;
- every summary fact opens its evidence and date;
- stale/unavailable source feed is visible;
- no autonomous diagnostic or therapeutic decision.

Dependency: W10, clinical source integrations and terminology governance.

### W13 — Governed automatic census engine

**Purpose:** produce reproducible operational, service, disease-cohort and capacity censuses.

Deliverables:
- immutable census definition registry with owner, version, purpose, unit and criteria;
- partner authority mapping for ADT, Encounter, Location and bed ledger;
- event-driven projections, reconciliation and snapshot history;
- four census families with different membership/aggregation semantics;
- FHIR Group/Measure/MeasureReport adapters where partner-compatible;
- freshness, coverage, unmatched and disputed-source indicators;
- role-based census views and minimum-cell aggregation/export controls.

Acceptance:
- patient, encounter, bed, bed-day, admission and task units tested independently;
- duplicate, delayed, out-of-order, correction and replay tests pass;
- source/projection reconciliation can be reproduced;
- historical census snapshot is immutable and explainable;
- disease cohort sensitivity/precision is compared with locally adjudicated cases;
- no census is rendered "current" when the authoritative source is stale;
- targets are calibrated to institution baseline rather than invented.

Dependency: W0 partner source-of-truth register, W1 institutional identity, ADT/bed authority, W12 temporal data model and institutional privacy/governance.

### W14 — Specialist request triage and clinical sufficiency

**Purpose:** ensure consult requests are specific, relevant and closed-loop while giving specialists explicit control to accept, clarify, redirect or decline.

Deliverables:
- typed consultation request and specialty-specific completeness policy;
- explicit clinical question, reason, priority and context bundle;
- return-for-clarification with exact missing elements and due time;
- separate out-of-scope, not-indicated, redirect, capacity-unavailable and immediate-escalation decisions;
- on-call service/provider routing from authoritative directory;
- request SLA, acknowledgement, re-submission and unresolved escalation;
- requester responsibility until accepted transfer-of-care policy is satisfied.

Acceptance:
- emergency requests cannot be blocked by ordinary completeness policy;
- AI cannot decline or deny clinical care;
- return, decline and capacity failure are not conflated;
- all responses are notified, acknowledged and have an owner;
- consult requests and specialist notes are separately preserved;
- service/shift-level metrics include both delay and inappropriate/duplicate request rate.

Dependency: W1 workforce/on-call, W2 internal messaging, W3 clinical handoff and institutional specialty governance.

### W15 — Cross-role integrated clinical census slice

**Purpose:** demonstrate the new architecture in one complete patient journey at a partner-approved hospital.

Candidate journey:
Admission/ADT -> nursing initial assessment -> resident evolution -> attending review -> laboratory/imaging orders -> results and critical-result follow-up -> specialist consult -> porter transfer -> next daily evolution -> service census/bed census -> handoff -> discharge/closure.

Acceptance:
- all role views enforce least privilege;
- census count reconciles with source ADT and bed/location ledger;
- evolution has source-linked changes and a human attestation;
- specialist request can be returned/clarified without losing responsibility;
- every result/consult/task has an accountable owner;
- clinical, operational, privacy, security and legal leads approve the pilot;
- one installation profile can be configured in a second hospital without a product fork.

## 4. Required implementation bundle per workstream

Every vertical slice must include:
1. Evidence statement and ADR.
2. Domain owner and source-of-truth register.
3. State machine and typed command/query contracts.
4. Versioned JSON Schema, positive and negative test fixtures.
5. Database migration with tenant/facility/purpose RLS and least-privilege grants.
6. Domain repository/service with expected-version, idempotency and transaction semantics.
7. Authenticated APIs, role-specific UI and permission-filtered projections.
8. Audit, provenance, outbox/inbox and reconciliation.
9. Failure tests: duplicate delivery, late event, retry, dead letter, offline, recovery and restore.
10. Security, privacy, usability and clinical-safety review.
11. Observability without PHI leakage, operator runbook and measurable SLO.
12. Evidence artifact and explicit prototype/pilot/production readiness statement.

## 5. Governance and incentive model

The initial implementation is a supportive safety/quality system, not a financial incentive system.

Phase 1: provide contextual prompts, missing-information explanation, faster retrieval, note reconstruction and automated census.
Phase 2: measure workflow effect and user burden with pre/post baseline and case-mix context.
Phase 3: use confidential service/team feedback and improvement cycles.
Phase 4: only consider a formal incentive after prospective independent evaluation demonstrates net patient benefit, no material access disparity, no gaming/risk selection and no unsafe care delay.

Do not attach bonuses or penalties to raw documentation completeness, number of referrals, note length, number of diagnoses, or AI confidence.

## 6. Pilot measurement set

Predefine the baseline and denominator with the institution:
- percentage of notes with applicable required elements;
- clinically material omission, contradiction and copied-forward correction rate;
- clinician review time and editing burden;
- percentage of accepted facts with source/time/actor provenance;
- consult return-for-clarification rate and reason mix;
- consult response/acceptance and closed-loop follow-up time;
- emergency request delay attributable to the software;
- ADT census and bed occupancy discrepancy rate;
- census freshness, late-event backlog and reconciliation time;
- disease cohort precision/recall and unresolved/unknown share;
- access-denial, inappropriate access and audit findings;
- workload, alert fatigue, patient outcome and safety-event balancing measures.

No target percentage is set before baseline measurement and case-mix review.

## 7. Release gates

- No PHI before identity proofing, legal basis, RLS, encryption/key recovery, media backup/restore, audit, retention and institution authorization.
- No production voice before consent/notice/legal basis, local benchmark, clinically significant error evaluation and manual fallback.
- No live census before partner ADT/bed source authority, reconciliation and historical reproducibility.
- No clinical AI actuation, diagnosis, prescribing, triage override or signing.
- No financial incentives or individual provider ranking without independent evaluation and governance.
