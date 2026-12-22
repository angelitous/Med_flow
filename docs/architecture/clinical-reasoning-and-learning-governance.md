# MEDFLOW — Physician-controlled clinical learning loop

**Status:** architecture/contract baseline plus CL-01 persistence and CL-02/CL-03 draft implementation; not production-enabled.  
**Date:** 2026-12-21.  
**Deployment:** institution-controlled, on-premises.

## Decision

Implement an append-only learning loop controlled by the treating professional. The clinical intelligence engine may generate a versioned, source-linked proposal. An authorized physician may accept, reject, modify, add, defer, prioritize, confirm or rule out an individual hypothesis. The physician remains responsible for clinical interpretation and attestation.

At episode closure, the responsible physician reconciles the structured outcome against the existing signed discharge or closure document. The outcome may remain partially resolved or undetermined. Pending results and follow-up responsibilities remain open after discharge.

Diagnostic adjudication and learning eligibility are separate processes. Only curated, authorized and appropriately protected datasets may enter model development, calibration or validation. No diagnosis, note signature, dataset inclusion or model release is performed automatically because a model suggested it or a physician clicked that a hypothesis was relevant.

## Non-negotiable invariants

1. Clinical interpretation remains under physician authority. Actor identity, authorization context and professional privilege are established server-side.
2. Predictions are immutable and preserve context snapshot, model version, evidence-package version, calibration profile and generation time.
3. Feedback is append-only and never rewrites the original prediction or probability.
4. Accepted as relevant is not a confirmed diagnosis. A treating physician may separately record that a specific hypothesis was clinically established or ruled out, with rationale and evidence, as part of the care record. That treating-physician conclusion is not an independent reference-standard adjudication and does not itself make the record eligible as a research/training label.
5. The existing signed discharge document remains the attested clinical record; reconciliation references it and does not create a second signature system.
6. Signed documents are never silently overwritten. Corrections create linked amendments/addenda with author, time, reason and lineage.
7. Discharge is independent from adjudication, learning eligibility and model training.
8. Diagnostic labels retain evidence quality: confirmed against reference, supported without definitive reference, provisional, indeterminate, refuted or not verifiable.
9. Learning eligibility is use-specific. A record may be suitable for quality analysis but unsuitable for supervised model development.
10. There is no live self-training. Production weights and thresholds do not change from individual encounters or feedback events.
11. General events contain opaque references, versions and hashes, not raw PHI or free-text clinical narrative.
12. Clinical and learning data remain under institutional custody unless a separately approved and lawful data-sharing arrangement applies.

## Record separation

Preserve the four clinical-evolution layers already specified in MEDFLOW: source evidence, normalized fact candidates, professional interpretation and attested clinical documents. Add these resources rather than creating a second chart.

### Prediction snapshot

An immutable inference record contains episode/encounter references, patient-context snapshot and as-of time, model identifier/version/artifact digest, prompt/template version where relevant, knowledge package and calibration profile versions, hypotheses, valid numeric estimates, uncertainty and out-of-distribution flags, evidence references, intended use and generation time. A later result creates a new assessment, not an in-place recalculation.

### Physician feedback

Each action applies to one hypothesis in one prediction. Persist decision, reason code, optional rationale, evidence references, expected hypothesis-set version, server-derived actor and server timestamps. Reject client-supplied actor, tenant, facility, privilege and timestamps. Physician-added hypotheses are clinician-originated and never attributed to the model.

### Clinical outcome reconciliation

The closure record references the signed discharge/closure document and evidence used. It records diagnostic resolution (established, partially resolved, undetermined), primary/secondary diagnoses and certainty, disposition, pending result references, unresolved items with durable task references and safety relevance, follow-up plan and encounter/document versions.

An undetermined outcome is valid. Never fabricate a diagnosis to satisfy a dashboard. Every pending result must have accountable follow-up ownership. Outcome reconciliation does not itself sign or replace the discharge document.

### Diagnostic adjudication

A treating physician's `clinically_confirmed` or `clinically_ruled_out` feedback event documents the treating team's clinical conclusion in the treatment context. It must include a substantive rationale and evidence references. It is not a reference-standard claim.

A separate versioned assessment records reference standard, evidence, verdict, rationale, reviewer and disagreements. A discharge diagnosis may remain provisional for research-label purposes. Reference standards are condition-specific. Administrative coding alone is not a reference-confirmed diagnostic label.

### Learning eligibility

Evaluate each episode separately for quality evaluation, safety analysis, model development, model validation or recalibration. Bind the decision to a versioned eligibility policy, data-use authorization, privacy assessment, source manifest and, for predictive model uses, adjudication plus patient-level partition policy. Eligibility does not itself copy data into a training set.

## Independent state machines

- Encounter and document lifecycle remain owned by ADT and Clinical Records. Existing document states include draft, review, signed and linked amendment/supersession/entered-in-error.
- Hypothesis dispositions are append-only events: accepted, rejected, modified, added, deferred, prioritized, confirmed, ruled out or unresolved at closure.
- Outcome: not started -> draft reconciliation -> reconciled to signed document -> amended.
- Adjudication: not requested -> requested -> in review -> adjudicated; exception states include insufficient evidence, disagreement and not applicable.
- Eligibility: not evaluated -> eligible, deferred or ineligible; policy/authorization/outcome changes require reevaluation.
- Model: candidate -> offline evaluated -> shadow -> approved for limited release -> deployed; rejected, blocked, rolled back and retired are explicit states.

## Core API v1 — implemented persistence routes (draft branch)

| Method and route | Permission |
|---|---|
| GET /core/v1/encounters?limit= | encounter.read |
| GET /core/v1/encounters/{encounterId}/clinical-assessments?limit= | clinical.intelligence.assessment.read |
| POST /core/v1/encounters/{encounterId}/clinical-assessments | clinical.intelligence.assessment.create |
| GET /core/v1/clinical-assessments/{assessmentId} | clinical.intelligence.assessment.read |
| POST /core/v1/clinical-assessments/{assessmentId}/hypothesis-feedback | clinical.intelligence.hypothesis.feedback |
| POST /core/v1/encounters/{encounterId}/clinical-outcome-reconciliations | clinical.outcome.reconcile |
| GET /core/v1/encounters/{encounterId}/clinical-outcomes/latest | clinical.outcome.read |
| GET /core/v1/clinical-outcomes/{outcomeId} | clinical.outcome.read |
| POST /core/v1/clinical-outcomes/{outcomeId}/data-use-authorizations | clinical.learning.authorization.manage |
| POST /core/v1/clinical-outcomes/{outcomeId}/diagnostic-adjudications | clinical.outcome.adjudicate |
| POST /core/v1/clinical-outcomes/{outcomeId}/learning-eligibility-evaluations | clinical.learning.eligibility.evaluate |
| GET /core/v1/clinical-outcomes/{outcomeId}/learning-eligibility | clinical.learning.eligibility.read |

Every write derives tenant, facility, purpose, actor and privilege from authenticated server context; verifies patient/facility access; validates a versioned schema; requires idempotency and optimistic concurrency; and appends business record, audit and outbox event transactionally.

The CL-02/CL-03 API implementation exposes these Core v1 operations on the stacked draft branch:
- `GET /core/v1/encounters?limit=100`
- `GET /core/v1/encounters/{encounterId}/clinical-assessments?limit=100`
- `POST /core/v1/encounters/{encounterId}/clinical-assessments`
- `GET /core/v1/clinical-assessments/{assessmentId}`
- `POST /core/v1/clinical-assessments/{assessmentId}/hypothesis-feedback`
- `POST /core/v1/encounters/{encounterId}/clinical-outcome-reconciliations`
- `GET /core/v1/clinical-outcomes/{outcomeId}`
- `POST /core/v1/clinical-outcomes/{outcomeId}/data-use-authorizations`
- `POST /core/v1/clinical-outcomes/{outcomeId}/diagnostic-adjudications`
- `POST /core/v1/clinical-outcomes/{outcomeId}/learning-eligibility-evaluations`
- `GET /core/v1/clinical-outcomes/{outcomeId}/learning-eligibility`

The outcome reconciliation command requires both `expected_encounter_version` and `expected_outcome_version`. Use `expected_outcome_version=0` only for the first reconciliation; amendments must submit the currently visible outcome version. Stale outcome versions return a conflict. Physician feedback has its independent `expected_hypothesis_set_version`.

All request bodies reject unknown properties. Actor, tenant, facility, purpose and privileges are resolved from the verified token and request context; they are never accepted from the JSON body.

**Clinical review interface implemented on the same draft branch:** `/core/clinical-review.html` reuses institutional OIDC Authorization Code + PKCE, has its own PKCE storage namespace and sends all requests to Core v1. It loads the authorized encounter worklist, its assessment list and latest outcome; renders versioned hypotheses and physician feedback; records hypothesis-level decisions with evidence/reason/rationale; and reconciles an outcome against a signed document reference. Encounter versions are taken from the Core worklist response, not from a manually entered version. The interface never accepts client-supplied actor, tenant, facility or privilege fields.

**Current UI limitation:** patient search and an integrated signed-discharge-document picker are not yet implemented; the user must reach the encounter through its authorized UUID worklist. The page does not read from the DEMO SPA and does not use demo roles. The clinical route is available only in institutional runtime through the exact static-asset allowlist.

**Release boundary:** the route, persistence and review UI are draft implementation only. No dataset snapshot builder, model-training worker, model promotion, online learning or production clinical recommendation is enabled. Identical retries replay the original result. Same key with a different digest conflicts. Stale versions conflict. Unknown/client-managed identity and authorization fields are rejected.

## Event vocabulary

Use versioned CloudEvents-style envelopes:
- com.medflow.clinical-intelligence.assessment-generated.v1
- com.medflow.clinical-intelligence.hypothesis-feedback-recorded.v1
- com.medflow.clinical-intelligence.outcome-reconciled.v1
- com.medflow.clinical-intelligence.outcome-amended.v1
- com.medflow.clinical-intelligence.diagnostic-adjudication-submitted.v1
- com.medflow.clinical-intelligence.diagnostic-adjudication-completed.v1
- com.medflow.clinical-intelligence.learning-eligibility-evaluated.v1
- com.medflow.clinical-intelligence.dataset-snapshot-created.v1
- com.medflow.clinical-intelligence.model-candidate-evaluated.v1
- com.medflow.clinical-intelligence.model-release-approved.v1
- com.medflow.clinical-intelligence.model-release-promoted.v1
- com.medflow.clinical-intelligence.model-release-rolled-back.v1

Events carry opaque refs, versions, statuses, timestamps, correlation/causation ids and hashes only. Do not put names, dates of birth, narrative, diagnoses or test values in general event envelopes. Consumers resolve protected references under their own access context. Adding this subsystem requires coordinated updates to outbox allow-lists, permissions, command idempotency, transaction revalidation, audit resource types and RLS.

## Responsibility boundaries

Treating physicians review/dispose hypotheses, document clinical conclusions and reconcile outcome; supervised trainees work within assigned scope and co-sign policy; nurses and other professionals record their own scoped observations; independent adjudicators review evidence but cannot rewrite the treating note; data stewards govern secondary use; model developers use only approved snapshots; governance authorities approve intended use and release; platform operators maintain infrastructure but gain no clinical authority.

The capability matrix must be mapped to actual institutional role, attribute, professional privilege, supervision and patient-access policies.

## Learning-data controls

- Use condition-specific reference standards; preserve provisional, indeterminate, refuted and unverifiable labels.
- Split by patient, not encounter, when repeated episodes could cross partitions.
- Keep temporal and external-site evaluation where feasible.
- Freeze index-time context; exclude later test results, treatment and outcomes from baseline predictors.
- Version cohort definitions, transformations, terminology, source manifests and SHA-256 split manifests.
- Detect duplicates, copied notes and merged identities before partitioning.
- Do not assume treatment access authorizes research/model-development use. Bind each purpose to its approved data-use basis and privacy assessment.
- Keep re-identification keys outside model-development systems; apply minimization, least privilege, encryption, retention and export controls.

## Model update gates

Physician feedback, discharge diagnosis or outcome count never triggers production retraining. Freeze an authorized manifest; apply eligibility; build minimized snapshot; audit quality, labels, leakage, duplicates and subgroup coverage; train/recalibrate an isolated candidate; compare with current model and prespecified baseline; evaluate discrimination, calibration, Brier, uncertainty and decision utility as relevant; conduct temporal/external evaluation; complete hazard and human-factors review; approve under institutional and regulatory governance; shadow deploy; roll out gradually; monitor and rollback on breach. Recalibration, coefficient/feature changes, model-family changes and intended-use changes are distinct change classes.

## Monitoring and failure behavior

Measure feedback dispositions without optimizing raw acceptance as an accuracy proxy. Also measure important omissions, calibration-in-the-large/slope, Brier, discrimination where appropriate, critical false-negative behavior, alert burden, net benefit where appropriate, diagnostic resolution by evidence quality, follow-up closure, review time, workload, subgroup performance and drift. Preregister thresholds per intended use.

Model outage never blocks ordinary care or discharge. Incomplete/stale context suppresses unsupported individual probabilities. Unvalidated population/service means no individualized numeric probability. Critical late results enter the result-ownership/escalation workflow, not only model learning. Amended notes retain lineage. Revoked authorization suspends eligibility. Safety breach disables the model and falls back to the prior approved model or manual process.

## Implementation slices

| Slice | Scope | Exit gate |
|---|---|---|
| CL-00 | ADR, architecture, five contracts and synthetic tests | Strict contracts pass; no client actor/PHI fields |
| CL-01 | Append-only persistence, RLS and least-privilege grants | Migration replay and cross-scope tests pass |
| CL-02 | Permission, idempotency, audit and outbox synchronization | Authorization/event invariants pass |
| CL-03 | Physician feedback API/UI | Prediction immutable; concurrency/replay tests pass |
| CL-04 | Outcome reconciliation and follow-up | Signed-document lineage; unresolved discharge and pending-task tests pass |
| CL-05 | Adjudication and disagreement workflow | Reference-standard policy enforced |
| CL-06 | Purpose-specific eligibility and curated snapshots | Privacy, provenance and no-leakage gates pass |
| CL-07 | Candidate training, evaluation, shadow, controlled deployment and rollback | Independent evaluation and governance pass |
| CL-08 | Prospective clinical/human-factors evaluation | Approved intended use and applicable regulatory clearance |

Acceptance tests must cover: accepted relevance not equal confirmation; prediction immutability; exact prediction/hypothesis-set linkage; client actor/tenant/facility/time rejected; stale version conflict; idempotent replay and key/digest conflict; undetermined discharge; pending result ownership; signed-document linkage; amendment not overwrite; coding-only not gold standard; adjudicator disagreement; use-specific eligibility; missing authorization/privacy blocks; patient-level split; no post-index leakage; no PHI in event/log/telemetry; model developer least privilege; no release without independent evaluation/governance; rollback lineage; and model outage not blocking care/discharge.

Synthetic tests establish schema/software properties only, not diagnostic validity, clinical performance, security certification, regulatory compliance or readiness for patient care.
