# Patient Safety & Medico-Legal Pathway Engine
## Product role
A core MEDFLOW workflow domain coordinating clinical documentation, safety checks, accountable handoffs and evidence lineage across an encounter. It does not diagnose, prescribe, sign, or autonomously decide clinical care.
## Seven-stage journey
1. **Admission and identity** — patient identity, encounter context, admission documentation and consent status.
2. **Clinical assessment** — structured assessment, author/responsible clinician and supervision when performed by a trainee.
3. **Diagnostic decisions** — requested/available studies, critical-result acknowledgement and traceable interpretation.
4. **Treatment plan** — documented plan, medication reconciliation and consent where required.
5. **Evolution and monitoring** — longitudinal notes, monitoring events, deterioration escalation and supervisory review.
6. **Discharge or transfer** — summary, pending items, named responsibility and handoff.
7. **Continuity** — follow-up plan, referrals, pending-result ownership and documented continuity.
Every stage binds four dimensions: clinical requirement, documentation requirement, safety control and accountable role. Actual required fields and transitions must be institution-configured and versioned; this repository does not claim universal clinical rules.
## Safety Hooks
Identity, Allergy, Diagnostic, Deterioration, Medication, Consent, Handoff, Discharge, Follow-up and Supervision. Each supports institution-configured severity: warn, confirm, escalate, block. Defaults are warn. A hard block applies only when an authorized institutional policy explicitly configures it. A finding is a workflow signal for a responsible human, not a clinical decision.
## Integration boundaries
- clinical-pathways: stage definitions, progression, versioned configuration.
- patient-safety: safety hooks and institution policy evaluation.
- clinical-documentation: notes and structured facts with source provenance.
- evidence-ledger: audit lineage for source, author, reviewer, correction and decision.
- governance: tenant isolation, role permissions, policy versions, retention and purpose limitation.
- workflow: events, task assignment, escalation, retries and idempotency.
This commit implements a pure deterministic domain kernel only. Persistence, tenant-enforced authorization, event delivery, UI, FHIR exchange and institutional configuration remain subsequent integration work.
## Evidence semantics
Absence of a fact is not a negative finding. Candidate AI extractions remain separate from human-reviewed/approved clinical facts. Corrections append a traceable revision; they must not silently overwrite source evidence.
## Acceptance criteria
- Seven stages are ordered and transitions validated.
- Ten safety hooks represented.
- Policy levels validated and institution-configurable.
- Configured missing evidence visible before progression.
- Explicit block policies prevent progression; defaults do not silently block.
- Unknown identity/allergy data never becomes a negative.
- Trainee activity can require supervisor review.
- Backward transitions require a separate correction workflow.
- Persisted instances must be tenant- and encounter-scoped.
- Tests use synthetic references only.
## Not yet implemented
Database persistence and RLS, authenticated API, role/tenant authorization, institutional pathway editor, event orchestration, notifications, FHIR adapters, clinical UI, threat modeling, regulatory validation, clinical validation and production deployment.