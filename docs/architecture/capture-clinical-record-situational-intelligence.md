# MEDFLOW — Capture, Clinical Record & Situational Intelligence

**Status:** target architecture / engineering specification  
**Scope:** hospital-wide capture and documentation capability; not a validated clinical decision-support device.

## 1. Product intent

MEDFLOW must turn every authorized patient interaction into a reliable, attributable and reusable information flow. The system captures information once, structures it, checks completeness and consistency, routes unresolved items to accountable people, and updates operational and clinical work queues.

This is not a mandate to replace the hospital's EHR on day one. MEDFLOW must coexist with authoritative HIS/EHR/LIS/RIS/PACS and departmental systems, declare the source of truth for each data element, and reconcile rather than silently shadow-write.

## 2. End-to-end flow

1. **Pre-arrival / check-in:** appointment or referral lookup, identity matching, demographics confirmation, contact preferences, reason for visit, accessibility/language needs and pre-visit forms.
2. **Arrival / admission:** verify identity with institution-approved factors; detect duplicate or uncertain matches; register encounter; record arrival time, service, responsible team and admission status.
3. **Capture:** accept structured form input, typed text, voice/dictation, scanned documents and photographs. Every asset receives a source, author/uploader, timestamp, encounter association, consent/purpose context, checksum and processing status.
4. **Extraction:** OCR, speech-to-text and document classification produce *candidate facts*, not approved chart entries. Each candidate retains source span/time, confidence, model/version and extraction timestamp.
5. **Clinical structuring:** map candidate facts to versioned clinical templates and terminology. Preserve units, reference ranges, negation, temporality, laterality, uncertainty and subject attribution (patient vs family history).
6. **Completeness and consistency:** compare required fields with the encounter type, care setting, age group and institution policy. Detect missing, conflicting, stale, implausible or unverified information.
7. **Human validation:** route candidates and exceptions to the correct licensed/authorized role. Review, correction, rejection and approval are explicit, attributable and versioned.
8. **Situational assessment:** run deterministic rules and validated risk models on approved/eligible data. Produce explainable signals, severity, urgency, rationale, missing inputs, owner and recommended next workflow—not autonomous diagnosis or treatment.
9. **Workflow orchestration:** create/assign tasks, reminders, escalation and handoff actions. Critical alerts require acknowledgement and closure evidence.
10. **Longitudinal update:** publish approved facts and versioned summaries to the patient/encounter timeline and authorized downstream systems. Preserve original source material and prior versions.

## 3. Check-in and capture services

### 3.1 Patient Access & Check-in
- Configurable pre-registration, kiosk, staff-assisted, mobile and call-center journeys.
- Patient identity resolution with deterministic matching first; uncertain matches enter a reconciliation queue.
- Encounter creation is idempotent and records the source-system identifier.
- Configurable mandatory questions by service/encounter; skip logic avoids irrelevant questions.
- Accessibility and assisted completion; proxy/guardian flows with authority verification.
- Downtime mode with later reconciliation and duplicate detection.

### 3.2 Multimodal Capture Gateway
Supported input classes:
- structured forms and validated picklists;
- free text and clinician dictation;
- patient-reported voice questionnaires;
- photographs of documents or relevant clinical material;
- PDF/image scans and imported clinical documents;
- device observations and external system messages where authorized.

Capture pipeline: upload -> malware/type validation -> encrypted object storage -> checksum -> metadata/provenance -> OCR/ASR/classification -> candidate extraction -> human review -> approved fact/document -> event publication.

Original media is immutable by default. Redaction, image enhancement, compression or derivative generation creates a new derivative with a parent hash and transformation record. Do not discard the source merely because extraction succeeded.

### 3.3 Dynamic Clinical Documentation
- Template registry by encounter type, specialty, role, age group and institutional protocol.
- Required/conditional/optional fields with rationale and policy version.
- Section completion state: not started, in progress, needs clarification, ready for review, approved, amended.
- Clinical semantic checks: contradictions, missing units, temporal inconsistency, duplicate medications/allergies, unsupported diagnosis text and stale data.
- Explicit unknown / not asked / not applicable / patient declined / unable to obtain states; never coerce these to negative.
- Save drafts and allow emergency exception with reason, author and later completion task.
- Signed/approved records are append-only through amendments; never silently overwrite.

## 4. Clinical record quality and completeness engine

The engine evaluates a document against a versioned template and context policy. Output:
- required fields present / missing / not applicable;
- unresolved contradictions and duplicate candidates;
- data freshness and source quality;
- validation errors vs warnings;
- completion score by section, with transparent denominator;
- exception reason and accountable owner;
- next best documentation task.

A completion score is a workflow-quality indicator, not a measure of clinical correctness. A record can be complete and still be clinically wrong. A high-risk patient must never be deprioritized because documentation is incomplete.

### Hard and soft requirements
- Hard stop only for institution-approved administrative/document integrity constraints where a safe exception path exists.
- Never block emergency assessment, stabilization or other urgent care solely because a form is incomplete.
- Clinical actions requiring professional judgement remain with authorized clinicians.
- Every override is logged with actor, time, reason, policy version and follow-up obligation.

## 5. Longitudinal record compression and clinical synthesis

"Compression" means cognitive and information-density reduction, not lossy deletion of the source record.

Maintain three layers:
1. **Source layer:** original notes, observations, results, images, documents and provenance; immutable/versioned.
2. **Normalized fact layer:** atomic facts with patient/encounter, code, value, unit, effective time, recorded time, source, author, status and confidence/review state.
3. **Derived summary layer:** problem-oriented and time-bounded summaries, generated from eligible facts with explicit links back to source evidence.

Summary types:
- encounter snapshot;
- active problem list;
- medication and allergy reconciliation view;
- relevant history;
- trend summary for labs/vitals;
- recent events and care transitions;
- unresolved questions, pending results and follow-up tasks.

Summary generation rules:
- Preserve positive and negative findings only when explicitly documented.
- Preserve negation, uncertainty, temporality, units, reference ranges and source attribution.
- Distinguish active, historical, resolved and suspected conditions.
- Show conflicts rather than silently selecting one value.
- Include "as of" timestamp, coverage window, source coverage and missing-data warning.
- Link each material statement to source records; allow drill-down to original.
- Version summaries and regenerate when source facts change; do not treat a summary as the legal source record.
- Never invent a value to fill a gap. LLM-generated prose is a draft requiring review where it enters the clinical record.

## 6. Situational understanding and stratification

Use a layered decision architecture:

### Layer A — Deterministic safety rules
Validated thresholds, contraindication checks, missing critical data, abnormal-result routing, overdue follow-up and policy-defined escalation. Rules are versioned, testable and institution-approved.

### Layer B — Clinical scores
Implement only scores with a defined population, intended use, input requirements, exclusions, calculation specification and validation evidence. Display component values and missing inputs. Do not extrapolate a score outside its validated population.

### Layer C — Predictive models
Only after retrospective and prospective validation, calibration, subgroup evaluation, drift monitoring and clinical governance. Record model version, intended use, threshold, performance evidence and known limitations. Silent model updates are prohibited.

### Layer D — Workflow recommendation
Translate signals into proposed tasks: reassess, verify a missing datum, review a result, contact a responsible team or escalate under approved policy. A human owner accepts, rejects or reassigns; high-priority alerts have acknowledgement SLAs and escalation.

Each signal contains:
- patient/encounter and context;
- signal type and severity;
- trigger/rationale and contributing inputs;
- missing, stale or conflicting data;
- rule/model and version;
- generated/expiry time;
- intended recipient and SLA;
- acknowledgement, disposition and closure evidence.

MEDFLOW does not independently diagnose, prescribe, initiate treatment, discharge, or replace clinician triage. Alert fatigue is controlled through tiering, deduplication, suppression rules, ownership and outcome monitoring.

## 7. Core entities

- CaptureSession, CaptureAsset, CaptureDerivative, CaptureConsent, ExtractionJob
- ExtractedCandidate, SourceSpan, ProvenanceRecord, TerminologyMapping
- ClinicalTemplate, TemplateVersion, FieldDefinition, CompletionEvaluation
- ClinicalDocument, DocumentSection, DocumentVersion, Attestation, Amendment
- ClinicalFact, FactAssertion, FactConflict, FactReview
- PatientSummary, SummaryVersion, SummaryEvidenceLink
- RiskSignal, RuleDefinition, RuleVersion, ModelArtifact, ModelEvaluation
- AlertDelivery, AlertAcknowledgement, ClinicalTask, Escalation
- CheckInSession, IdentityMatch, IdentityReconciliation, EncounterRegistration

Every entity is tenant-scoped where applicable and carries actor, source, timestamps, version and lifecycle state. PHI must not be placed in queue payloads or telemetry; use opaque identifiers and authorized reads.

## 8. Service boundaries

Start as modules inside the modular monolith:
- patient-access-service;
- identity-resolution-service;
- capture-orchestrator;
- media-processing-adapters (OCR/ASR/classification);
- clinical-template-service;
- documentation-quality-engine;
- terminology-and-normalization-service;
- longitudinal-record-service;
- clinical-summarization-service;
- rules-and-stratification-engine;
- alert-and-escalation-service;
- evidence-and-provenance-service;
- integration-adapters.

Use asynchronous jobs for media processing and event-driven downstream updates. Keep interfaces stable so high-volume OCR/ASR/model inference can later be isolated as workers/services. Do not split into microservices before operational evidence justifies it.

## 9. Events and state transitions

Canonical events include:
- checkin.started / identity.match_pending / identity.reconciled
- encounter.registered / encounter.updated
- capture.asset_received / capture.processing_completed / capture.review_required
- clinical.candidate_extracted / clinical.fact_approved / clinical.fact_rejected
- documentation.completeness_evaluated / documentation.exception_recorded
- summary.generated / summary.superseded
- risk.signal_created / risk.signal_acknowledged / risk.signal_dispositioned
- task.created / task.escalated / task.closed

Events are versioned, idempotent, correlated and published via transactional outbox. Event consumers must tolerate retries and out-of-order delivery. Every critical alert and task has an owner and closure state.

## 10. Security, privacy and clinical safety

- Role- and attribute-based access scoped by tenant, facility, care relationship and purpose.
- Minimum-necessary access, consent/authority checks and break-glass with retrospective review.
- Encryption in transit and at rest; malware scanning; signed URL expiry; access logging.
- Separate operational telemetry from clinical content; redact PHI from logs.
- Configurable retention, legal hold, export and deletion/disposition workflows.
- Data processing agreements, institutional governance and privacy impact assessment before real deployment.
- Model governance: dataset lineage, intended use, versioning, validation, bias/subgroup analysis, monitoring and rollback.
- No production patient use until clinical safety case, security testing, privacy/legal review, usability validation and institutional approval are complete.

## 11. Acceptance criteria

### Check-in
1. A patient can complete pre-registration and staff-assisted check-in with the same idempotent encounter result.
2. Ambiguous identity matches are queued for human reconciliation; the system never silently merges patients.
3. Duplicate submissions, retries and network recovery do not create duplicate encounters.
4. Emergency/downtime exception paths remain available and auditable.

### Capture and extraction
5. Text, PDF, image and audio inputs produce traceable capture assets and processing states.
6. Every extracted candidate links to the exact source asset/span and extractor/model version.
7. Low-confidence, conflicting or clinically consequential extraction requires human review.
8. Originals remain retrievable and derivatives preserve parent hash and transformation metadata.

### Documentation
9. Templates enforce configured required fields and conditional logic with explicit unknown/not-applicable states.
10. The engine reports missing fields, contradictions and stale values with policy version and owner.
11. Emergency exception never silently converts missing data into a completed field.
12. Approved records cannot be overwritten; amendments preserve prior versions and attribution.

### Summarization and stratification
13. Every summary statement can be traced to source facts; conflicts and missing coverage are visible.
14. Summary changes when source data changes and records its generation version/time.
15. Every risk signal shows inputs, rule/model version, rationale, severity, recipient and disposition.
16. Unvalidated models cannot emit operational clinical alerts; deterministic test vectors pass.
17. Alert acknowledgement and escalation are measured; duplicate alerts are deduplicated without suppressing distinct events.

### Platform and governance
18. Tenant/facility/role isolation tests cover APIs, object storage, background jobs and analytics.
19. PHI is absent from queue payloads and application telemetry except explicitly approved secure channels.
20. Retry, DLQ, replay, outage and reconciliation tests pass without silent loss or duplicate side effects.
21. Export, retention and audit workflows are tested with synthetic data.
22. No unresolved critical security, privacy or clinical safety defect exists before pilot authorization.

## 12. Delivery sequence

- **Capture foundation:** check-in, encounter idempotency, capture asset/provenance, encrypted storage and manual review queue.
- **Documentation quality:** versioned templates, required/conditional fields, completion and exception engine.
- **Clinical normalization:** terminology, units, temporal context, fact review and contradiction queue.
- **Longitudinal synthesis:** source-linked summaries, trend views and pending-work synthesis.
- **Safety signals:** deterministic rules and escalation with synthetic test vectors.
- **Validated stratification:** only after intended-use specification, clinical governance, dataset quality and external validation.
- **Scale:** isolate high-volume processing workers, add institution-specific templates and integrations, and monitor cost/latency/reliability.

The first demonstrable vertical slice should be: check-in -> encounter -> voice/photo/document capture -> extracted draft -> required-field validation -> clinician review -> source-linked summary -> deterministic, explainable task/alert -> audit trail. Use synthetic data until institutional authorization and validation are complete.
