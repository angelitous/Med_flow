# MEDFLOW Hospital Pathway Catalogue
Version 1.0.0 | Clinical content requires institutional clinical governance approval.

## Execution model
A pathway is a versioned graph: trigger -> eligibility -> state -> tasks -> guards -> evidence -> transition -> terminal state. Use BPMN concepts for process and DMN concepts for decision tables; runtime is a deterministic MEDFLOW workflow engine. Each instance binds tenant, facility, patient/encounter or case, pathway ID/version/hash, timestamps, current state, owner, correlation ID, source watermark and policy version. Each node declares entry condition, inputs, source authority/freshness, accountable role, SLA, transitions, evidence, automation class, timeout, exception route and manual fallback.

States: not_started, ready, in_progress, waiting_external, blocked, needs_human_review, completed, cancelled, failed_recoverable, failed_terminal. Unknown is not false; waiting_external is not failure; completion requires evidence and attestation where specified.

## P0.1 Arrival -> registration -> admission -> bed assignment -> handoff
1. Resolve identity. Ambiguous/duplicate identity enters human adjudication; no automatic merge.
2. Create/update patient administrative identity and encounter under tenant/facility scope.
3. Validate admission request/evidence; missing data creates task, never fabricated values.
4. Read bed availability from authoritative source; display freshness/time.
5. Request allocation. Human approval default; Class C only under explicit institution policy.
6. Confirm assignment from source-of-truth; append movement history.
7. Generate receiving-team and documentation tasks.
8. Sending and receiving accountable roles acknowledge handoff; unresolved items stay visible and owned.
Terminal: admitted with acknowledged handoff, or cancelled/rejected with reason. Never auto-admit from estimated capacity.

## P0.2 Capture -> extraction -> review -> approved documentation
1. Authenticate uploader and purpose; register original asset, hash, type, size, retention, timestamp and storage reference.
2. Validate type/size and scan; quarantine invalid assets.
3. OCR/ASR/model creates immutable ExtractionRun and CandidateFacts with model/version, source spans and uncertainty.
4. Normalize as derived values; retain raw value and source span.
5. Validate patient/encounter association; ambiguity stops publication.
6. Human reviewer accepts/corrects/rejects candidates with identity and rationale.
7. Approved content becomes ClinicalDocument revision or ClinicalFact through owning domain.
8. Publish committed event; update read models/workflow.
Terminal: accepted, corrected, rejected or failed with retry/manual capture. Model never signs or approves.

## P0.3 Diagnostic request -> performed -> result -> acknowledgement
1. Link external/local request with assigning authority, order ID and profile version.
2. Track scheduled/collected/performed/result-available/corrected/cancelled using partner semantics.
3. Ingest result metadata and secure reference; retain source time, status and version.
4. Critical-result acknowledgement creates named task for authorized recipient; escalation follows approved clinical policy and SLA.
5. Corrected result supersedes previous view but preserves lineage and notifies owner.
Terminal: acknowledged by authorized role or remains escalated/open. MEDFLOW does not independently interpret or act on results.

## P0.4 Discharge readiness -> authorization -> handoff -> closure
1. Build checklist from institution-approved pathway; distinguish not applicable, unknown, pending and complete.
2. Aggregate pending diagnostics, medication reconciliation, equipment, transport, social work, administrative and follow-up tasks.
3. Assign each barrier one owner and SLA; stale integration cannot satisfy prerequisite.
4. Authorized clinician records clinical discharge decision/attestation in authoritative record.
5. Authorized administrative actor completes release steps.
6. Confirm actual discharge and bed turnover from source; append encounter/location events.
7. Create continuity tasks with named owner/due date.
Terminal: discharged and continuity assigned, or deferred with reason. MEDFLOW never makes discharge decision.

## P1 department pathways
Medication reconciliation/dispensing: compare sources, surface discrepancies, pharmacist/clinician review; no prescribing or dose change.
Bed turnover: discharge/movement -> cleaning request -> cleaning confirmation -> bed-ready confirmation -> availability; never infer clean state.
Workforce: roster import -> credential/scope check -> gap detection -> supervisor approval -> published coverage; schedule is not proof of competence.
Supply: stock event -> threshold -> requisition draft -> approval -> purchase/receiving reconciliation; no autonomous purchase.
Equipment: fault -> classification -> biomedical assignment -> downtime -> repair verification -> authorized return to service.
Finance: encounter/coding/charge references -> validation -> reconciliation -> authorized posting in source financial system; no shadow ledger.

## P2 quality and intelligence
Incident -> triage -> owner -> investigation -> corrective action -> verification -> closure.
Complaint/legal request -> authority validation -> preservation/legal hold -> coordination -> authorized response -> retention disposition.
KPI: source snapshot -> watermark -> quality checks -> metric version -> calculation -> review -> publish. Dashboard displays as-of, source, completeness and quality.
Research cohort: approved purpose/protocol -> minimum-necessary extraction -> privacy review -> immutable manifest -> access approval -> expiry/revocation.

## Safety and failure semantics
Unknown patient, stale bed state, unavailable result, conflicting medication list or unacknowledged handoff cannot satisfy prerequisites silently. External outage enters waiting_external or blocked; retain local intent, retry boundedly and offer manual fallback. Timeout escalates, never silently completes. Backward transition is correction/reopen with reason, actor and evidence. Every release tests normal, exception, outage, duplicate, replay, stale-data and unauthorized-actor cases.
## Relationship to existing clinical kernel
src/clinical-pathways/catalog.js and engine.js remain the deterministic clinical safety kernel: seven ordered stages and ten safety hooks with institution-configurable warn/confirm/escalate/block policies. This catalogue does not replace or mutate those stages. It defines cross-department orchestration around admission, capture/review, diagnostics and discharge. Orchestration calls the clinical kernel through a versioned application interface. The kernel is policy evaluation, not scheduler or autonomous clinical decision-maker.
