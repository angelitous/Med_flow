# ADR-026 — Physician-Controlled Clinical Learning Loop

- Status: accepted target architecture; runtime implementation pending
- Date: 2026-12-21
- Decision owners: MEDFLOW clinical, engineering, privacy and model-governance authorities
- Related: ADR-014, ADR-021 and clinical evolution/contextual intelligence

## Context

The Clinical Suspicion Pathway presents evidence-linked hypotheses and navigation proposals, not autonomous diagnoses. A safe improvement loop must preserve physician feedback, final clinical outcome, later evidence and diagnostic adjudication.

Naive learning from clicks or discharge labels is unsafe: accepting a suggestion is not proof of disease; discharge diagnoses vary in certainty; and model-influenced decisions can reinforce the model's own recommendations.

The existing clinical-evolution architecture separates source evidence, normalized fact candidates, professional interpretation and attested documents. This decision extends those boundaries without creating a second chart or signing system.

## Decision

1. Record each physician disposition as an append-only event tied to the exact prediction and hypothesis.
2. Preserve original prediction, context snapshot, model version, evidence package and calibration profile.
3. Distinguish relevance acceptance, clinical confirmation, clinical ruling-out and unresolved status.
4. Reconcile outcome against the existing signed discharge/closure document.
5. Permit partially resolved and undetermined outcomes.
6. Preserve signed-document history through linked amendments/addenda.
7. Adjudicate evidence quality separately from treating-clinician documentation.
8. Determine eligibility by use type, authorization, privacy, provenance and label quality.
9. Separate quality/safety analytics, model development, validation and recalibration.
10. Prohibit online production self-training from individual encounters or clicks.
11. Use patient-level partitions and prevent post-index leakage.
12. Require independent evaluation, clinical hazard review, governance approval, shadow deployment and rollback before production promotion.
13. Keep event/telemetry payloads free of raw PHI and preserve institutional custody by default.
14. Keep discharge independent from adjudication, eligibility and model training.

## Consequences

Positive: physician authority remains explicit; the reasoning timeline is auditable; outcomes improve evaluation without treating every discharge label as truth; secondary use is reviewable; model changes are reproducible/reversible; multi-hospital learning can be considered without pooling identifiable records by default.

Costs: separate records/contracts/permissions/RLS/audit; adjudication and governance workload; smaller curated datasets; slower updates by design; prospective clinical evaluation before recommendations influence care.

## Rejected alternatives

- Train on every accepted hypothesis: relevance is not diagnostic truth.
- Train directly on discharge coding: labels may be provisional or lack a reference standard.
- Overwrite predictions with feedback: destroys the time-indexed audit record.
- Let an LLM fill missing discharge facts: missing facts remain missing until supplied by an authoritative source/professional.
- Automatically update production weights: bypasses validation and creates feedback loops.
- Block discharge until learning fields complete: governance must not delay care.
- Centrally pool identifiable records by default: conflicts with institutional custody and purpose limitation.

## Implementation implications

See:
- docs/architecture/clinical-reasoning-and-learning-governance.md
- docs/roadmap/clinical-learning-loop-execution-plan.md
- contracts/v1/clinical-hypothesis-feedback.schema.json
- contracts/v1/clinical-outcome-reconcile.schema.json
- contracts/v1/clinical-diagnostic-adjudication.schema.json
- contracts/v1/clinical-learning-eligibility-evaluate.schema.json
- contracts/v1/clinical-learning-eligibility-decision.schema.json

This ADR does not authorize clinical use, secondary data use, research, training or model release. Those require institution-specific legal, privacy, clinical and regulatory approvals.
