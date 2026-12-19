# MEDFLOW — Hospital Service KPI Dictionary v1

**Status:** proposed metric definitions; not institutional targets or benchmarks.  
**Version:** 1.0.0-draft · **As of:** 2026-12-18

## 1. Measurement governance

Every metric definition must be approved by the institutional service owner and data-governance owner before use in management decisions or external reporting.

- No numeric target is invented here. Targets and acceptable variation are institution- and service-specific.
- Every metric must declare its unit of analysis, numerator, denominator, start/stop clocks, exclusions, source systems, refresh cadence, owner, lineage and balancing measures.
- A metric must show its as-of time, data freshness, coverage, missingness and reconciliation state.
- A dashboard projection is not an authoritative operational record.
- Do not compare facilities with different definitions, patient mix, service scope, exclusions or source completeness.
- Do not use note length, number of filled fields, diagnosis count, order count, patient volume or consultation volume alone as individual productivity measures.
- Never reward faster completion if doing so increases harm, rework, under-triage, premature discharge, missed follow-up or inequitable access.

## 2. Metric definition schema

Each metric record uses:
- `metric_id`: stable identifier.
- `owner_service_codes`: one or more service catalogue codes.
- `unit_of_analysis`: encounter, request, specimen, study, bed, task, asset, person-shift, purchase order, incident or reporting period.
- `numerator` and `denominator`: explicit computable conditions.
- `clock_start` and `clock_stop`: event timestamps; timezone and event-time/source-time policy are explicit.
- `exclusions`: reason-coded, auditable and reported separately.
- `source_authority`: authoritative source per event/data element.
- `refresh`: update cadence and maximum age determined by institution.
- `owner_role`: accountable institutional role, not a hard-coded person.
- `balancing_metrics`: countermeasures against metric gaming or unsafe incentives.

## 3. Access, emergency and patient flow

### HOSP-ACCESS-001 — Time from arrival to triage completion
- Owner service: `ACUTE.ED`, `ACUTE.PED`.
- Unit: eligible emergency attendance.
- Numerator: elapsed time from recorded arrival to triage assessment completion.
- Denominator: emergency attendances with valid arrival and completed triage timestamps.
- Clock: arrival event → triage completion attestation.
- Exclusions: institution-approved categories only; missing timestamps are data-quality exceptions, not silently removed.
- Source: ED arrival event and authorized triage record.
- Balancing: triage reclassification, under-triage review, left-without-being-seen, safety events, missing timestamps.
- Interpretation: descriptive flow indicator; must not become a speed incentive or replace clinical prioritization.

### HOSP-ACCESS-002 — Time from arrival to first accountable clinical assessment
- Owner: `ACUTE.ED`, `ACUTE.PED`.
- Unit: emergency attendance.
- Numerator: elapsed time from arrival to first documented assessment by the locally defined responsible professional.
- Denominator: attendances with valid arrival and assessment events.
- Clock: arrival → assessment attestation.
- Exclusions: institution-defined, transparent and stable.
- Source: ED encounter and clinical document provenance.
- Balancing: triage category mix, high-acuity delay, revisit, adverse event, documentation quality.
- Interpretation: do not treat note-open time or first keystroke as a clinical assessment.

### HOSP-FLOW-003 — Emergency department length of stay
- Owner: `ACUTE.ED`, `ACUTE.PED`.
- Unit: ED attendance.
- Numerator: elapsed time from arrival to physical departure from ED/transfer, stratified by final disposition.
- Denominator: eligible completed ED attendances.
- Clock: arrival → actual departure/transfer timestamp.
- Exclusions: report separately; do not remove prolonged waits without reason.
- Source: ADT location history and disposition event.
- Balancing: 72-hour or institution-defined return, admission after discharge, boarding, transfer refusal, safety outcomes.
- Interpretation: stratify by disposition and acuity; not an isolated performance score.

### HOSP-FLOW-004 — Decision-to-departure delay
- Owner: `ACUTE.ED`, `PAT.ADT`, inpatient receiving services.
- Unit: ED attendance requiring admission, transfer or discharge.
- Numerator: time from authorized disposition decision to actual departure.
- Denominator: attendances with both disposition and departure timestamps.
- Clock: decision attestation → physical departure.
- Exclusions: none without a documented reason; break down by capacity, transport, patient/family, administrative and clinical cause.
- Source: disposition and ADT/transfer/transport events.
- Balancing: premature departure, failed transfer, return to ED and receiving-unit readiness.

### HOSP-FLOW-005 — Bed request to accepted placement
- Owner: `PAT.BED`, receiving inpatient services.
- Unit: bed request.
- Numerator: time from valid bed request to receiving unit's accepted placement.
- Denominator: completed placement requests.
- Clock: request committed → receiving acceptance.
- Exclusions: cancelled requests reported separately.
- Source: bed ledger, ADT and workflow handoff.
- Balancing: wrong-level placement, isolation mismatch, assignment reversal and transfer delay.

### HOSP-FLOW-006 — Bed turnover cycle
- Owner: `PAT.BED`, `LOG.CLEAN`.
- Unit: bed occupancy episode.
- Numerator: time from physical bed vacated/released to verified ready-for-next-occupancy.
- Denominator: bed turnover episodes with valid release and ready timestamps.
- Clock: bed released → cleaning/inspection ready attestation.
- Exclusions: maintenance isolation and planned closures reported separately.
- Source: ADT/location, housekeeping and facility workflow.
- Balancing: cleaning inspection failure, infection-control exceptions, premature bed-ready attestation and subsequent downtime.

### HOSP-FLOW-007 — Closed-loop referral completion
- Owner: `PAT.REF`, referring and receiving services.
- Unit: referral.
- Numerator: referrals with explicit receiving disposition and documented outcome/next responsibility.
- Denominator: referrals due for closure in the reporting period.
- Clock: referral authorization → accepted disposition plus defined closure evidence.
- Exclusions: patient-declined or invalid referrals remain reason-coded.
- Source: referral workflow and receiving service response.
- Balancing: referral denial, redirection, overdue queue, lost-to-follow-up and access equity.

### HOSP-FLOW-008 — Unaccepted handoff rate
- Owner: all sending/receiving services.
- Unit: handoff.
- Numerator: due handoffs not accepted or explicitly dispositioned within institution-approved interval.
- Denominator: handoffs whose response interval has elapsed.
- Clock: handoff sent → recipient acceptance/decline/clarification/redirect.
- Exclusions: cancelled before transmission.
- Source: Workflow task/handoff delivery and response log.
- Balancing: inappropriate auto-acceptance, unresolved urgent handoffs, incorrect recipient and transfer-of-responsibility failures.

## 4. Clinical documentation and nursing

### HOSP-CLIN-009 — Documentation completion latency
- Owner: clinical services.
- Unit: clinical encounter/document.
- Numerator: elapsed time from end of documented activity to authorized record completion.
- Denominator: eligible documents with validated activity-end and attestation timestamps.
- Clock: activity end → signed/attested record commit.
- Exclusions: institution-approved emergency/downtime categories reported separately.
- Source: encounter and clinical document revision/audit.
- Balancing: addenda/corrections, copy-forward, missing source evidence, note quality and clinician workload.
- Interpretation: never reward short notes or discourage clinically necessary documentation.

### HOSP-CLIN-010 — Source-linked candidate disposition
- Owner: `CLINICAL.CAPTURE`.
- Unit: extracted/captured candidate fact.
- Numerator: candidates explicitly accepted, corrected or rejected by an authorized reviewer.
- Denominator: candidates entering review during cohort period.
- Clock: candidate becomes reviewable → final reviewer disposition.
- Exclusions: failed/unreadable capture reported separately.
- Source: capture manifest, extraction run, review decision.
- Balancing: reviewer burden, correction rate, unsupported facts, false omissions and automation bias.
- Interpretation: acceptance is not equivalent to factual accuracy; audit sample adjudication is required.

### HOSP-NURS-011 — Due nursing observation completion
- Owner: `NA.NURSING`.
- Unit: scheduled observation instance.
- Numerator: observations completed within the locally approved window with valid patient, time, unit and source.
- Denominator: observations due during eligible staffed care intervals.
- Exclusions: documented clinical hold or patient refusal reported separately.
- Source: nursing observation record and approved observation schedule.
- Balancing: missing/late high-risk observations, data-quality flags, interruption burden and false completion.

### HOSP-NURS-012 — Medication administration documentation concordance
- Owner: nursing and pharmacy.
- Unit: medication administration opportunity.
- Numerator: opportunities with reconciled order/product/patient/route/time and an attributable administration or omission/refusal/hold state.
- Denominator: medication opportunities due during the period.
- Exclusions: only policy-defined non-applicable orders.
- Source: authorized order, dispensing, barcode and administration records.
- Balancing: wrong-patient/product/route events, override reasons, omitted doses, documentation lag.
- Interpretation: a barcode scan alone is not proof medication was administered.

### HOSP-NURS-013 — Nursing handoff acceptance
- Owner: nursing leadership.
- Unit: shift handoff.
- Numerator: handoffs with sender attestation, receiving review and explicit acceptance of responsibility.
- Denominator: handoffs due for a shift transition.
- Exclusions: none without documented exceptional coverage arrangement.
- Source: handoff workflow and assignment registry.
- Balancing: urgent unresolved items, wrong recipient, task ownership gaps and rework.

## 5. Diagnostics and results

### HOSP-DIAG-014 — Laboratory order-to-validated-result turnaround
- Owner: `DIAG.LAB`.
- Unit: laboratory accession/test, stratified by test/method/priority.
- Numerator: elapsed time from lab-defined start event (collection or specimen receipt) to validated result.
- Denominator: reportable tests with valid start and result timestamps.
- Exclusions: cancelled, recollection and send-out tests reported in separate cohorts.
- Source: LIS/accession/instrument events.
- Balancing: specimen rejection, recollection, QC failure, corrected reports and priority mix.
- Interpretation: define whether clock starts at order, collection or receipt; never mix definitions.

### HOSP-DIAG-015 — Critical-result acknowledgement latency
- Owner: diagnostic service and receiving clinical service.
- Unit: critical-result notification.
- Numerator: time from validated critical result notification to authorized recipient acknowledgement/readback as required by policy.
- Denominator: critical results requiring closed-loop communication.
- Exclusions: none; unable-to-contact cases remain failures/exceptions.
- Source: validated result, notification and acknowledgement audit.
- Balancing: wrong recipient, escalation failures, unacknowledged results and false critical alerts.

### HOSP-DIAG-016 — Imaging order-to-report turnaround
- Owner: `DIAG.RAD` and modality-specific services.
- Unit: imaging study.
- Numerator: elapsed time from institution-defined start (order accepted, acquisition complete, or study available) to final authorized report.
- Denominator: final reports for eligible studies, stratified by modality and priority.
- Exclusions: cancelled and incomplete studies separately reported.
- Source: RIS/PACS, DICOM timestamps and report system.
- Balancing: report amendments, unreadable/incomplete study, critical finding acknowledgement and radiologist workload.

### HOSP-DIAG-017 — Specimen rejection and recollection rate
- Owner: laboratory/pathology.
- Unit: specimen/accession.
- Numerator: specimens rejected or requiring recollection for defined pre-analytical reasons.
- Denominator: specimens received.
- Exclusions: institution-approved categories only.
- Source: LIS and collection workflow.
- Balancing: incorrect acceptance, patient burden, collection service and transport conditions.

## 6. Pharmacy, blood and procedures

### HOSP-RX-018 — Medication reconciliation completion at transitions
- Owner: pharmacy/clinical service.
- Unit: admission, transfer or discharge transition.
- Numerator: transitions with source review, discrepancy disposition and authorized reconciliation record.
- Denominator: eligible transitions under institution policy.
- Exclusions: reason-coded exceptions reported separately.
- Source: ADT, medication sources and reconciliation workflow.
- Balancing: unresolved discrepancies, medication-related harm, review delay and inappropriate auto-resolution.

### HOSP-RX-019 — Medication dispensing turnaround
- Owner: `RX.PHARM`.
- Unit: valid dispensing request.
- Numerator: time from pharmacy acceptance of a complete order to dispense/issue ready state.
- Denominator: completed eligible requests, stratified by location/priority/medication type.
- Exclusions: clinical clarification and stockout time separately stratified, not silently dropped.
- Source: pharmacy order, inventory and dispensing workflow.
- Balancing: dispensing errors, substitutions, near misses and stock discrepancy.

### HOSP-BLOOD-020 — Component traceability completeness
- Owner: `BLOOD.BANK`, `BLOOD.TRANSF`.
- Unit: issued blood component.
- Numerator: components with all institution-required donor/unit, testing, storage, issue, recipient, administration/return and final disposition links.
- Denominator: components issued during period.
- Exclusions: none; missing links are exceptions.
- Source: blood service, laboratory and transfusion record.
- Balancing: trace-back time, identity mismatches, temperature excursions and reaction reporting.
- Interpretation: completeness does not certify clinical appropriateness or safe administration.

### HOSP-SURG-021 — Perioperative schedule reliability
- Owner: `SURG.GEN` and operating room management.
- Unit: scheduled surgical case.
- Numerator: cases starting within the institution-defined tolerance of their planned time or completed as planned, stratified by cause.
- Denominator: eligible scheduled cases.
- Exclusions: patient/clinical cancellations, emergencies and external causes shown separately.
- Source: OR schedule and actual event timestamps.
- Balancing: cancellations, overtime, rushed preparation, time-out completeness and patient safety events.

### HOSP-CEYE-022 — Sterilization load release evidence completeness
- Owner: `SURG.CEYE`.
- Unit: sterilization load.
- Numerator: loads released with all required cycle, indicator, operator and qualified-review evidence.
- Denominator: loads released.
- Exclusions: quarantined/failed loads are separately reported, not removed from safety review.
- Source: sterilizer records and CEyE release workflow.
- Balancing: failed cycles, recall events, premature release and reprocessing burden.

## 7. Workforce, logistics and finance

### HOSP-WF-023 — Qualified coverage gap
- Owner: `WF.ROSTER`, service leadership.
- Unit: service/role/skill/facility/time interval.
- Numerator: hours where approved minimum/required coverage was not met.
- Denominator: scheduled service hours in the reporting period.
- Exclusions: service closure and planned suspension shown separately.
- Source: approved roster, verified credential and attendance source.
- Balancing: overtime, unsafe workload, role substitution, cancelled service and missed task queues.
- Interpretation: a scheduled shift alone does not prove attendance or competence.

### HOSP-WF-024 — Credential verification freshness
- Owner: `WF.CRED`.
- Unit: active person-role-facility binding.
- Numerator: active bindings whose credential status is within institution-defined freshness and effective period.
- Denominator: active bindings requiring credential/privilege verification.
- Exclusions: role types not requiring professional credential.
- Source: trusted official registry and institutional credential office.
- Balancing: false suspension, stale external registry, unverified scope and access mismatches.

### HOSP-SUPPLY-025 — Critical stockout exposure
- Owner: `LOG.STORE`, `LOG.SUPPLY`.
- Unit: critical item-location-day or item-location-hour, explicitly chosen.
- Numerator: time or observations when available stock fell below approved critical requirement.
- Denominator: monitored item-location time/observations.
- Exclusions: approved item discontinuation.
- Source: inventory ledger, issue, receipt and approved criticality catalogue.
- Balancing: overstock, expiry loss, substitutes, service cancellation and emergency purchase.
- Interpretation: don't conflate system stock count with verified physical stock.

### HOSP-FAC-026 — Preventive maintenance compliance
- Owner: `LOG.FAC`, `LOG.BIOMED`.
- Unit: due maintenance work order.
- Numerator: work orders completed and technically verified by due date.
- Denominator: work orders due in period.
- Exclusions: deferred items only with authorized reason and risk review.
- Source: asset register and maintenance workflow.
- Balancing: repeat failures, downtime, calibration failures, unsafe return-to-service and workload.

### HOSP-FIN-027 — Purchase-order-to-receipt cycle
- Owner: `LOG.PROC`.
- Unit: purchase order or line; select one.
- Numerator: elapsed time from authorized PO issuance to accepted receipt.
- Denominator: purchase orders/lines received in cohort, stratified by supplier and procurement class.
- Exclusions: cancelled and partial orders are separately classified.
- Source: procurement, supplier and warehouse receipt.
- Balancing: nonconforming goods, price variance, partial delivery and expedited procurement.

### HOSP-FIN-028 — Invoice exception rate
- Owner: `FIN.ACCOUNT`.
- Unit: invoice.
- Numerator: invoices routed to manual exception for mismatch/duplicate/missing evidence.
- Denominator: invoices processed.
- Exclusions: none; exception categories remain visible.
- Source: invoice, PO, receipt, supplier and accounting systems.
- Balancing: false auto-match, duplicate payment, payment delay and unresolved disputes.

## 8. Quality, epidemiology and operational reliability

### HOSP-QPS-029 — Corrective-action closure with effectiveness evidence
- Owner: `GOV.QUAL`, `QPS.SAFETY`.
- Unit: corrective/preventive action.
- Numerator: actions closed after owner evidence and required effectiveness review.
- Denominator: actions due for effectiveness assessment.
- Exclusions: withdrawn actions require explicit authority and reason.
- Source: quality/incident/CAPA workflow.
- Balancing: repeat finding, superficial closure, overdue high-risk action and staff reporting culture.

### HOSP-QPS-030 — Surveillance candidate-to-reviewed-case latency
- Owner: `QPS.EPI`, `QPS.IPC`.
- Unit: surveillance candidate.
- Numerator: elapsed time from candidate signal to authorized epidemiology disposition.
- Denominator: candidates reviewed in period, plus overdue candidates separately.
- Exclusions: duplicates are retained as linked candidates with disposition.
- Source: clinical/lab/device signal and UVEH review workflow.
- Balancing: missed cases, false alerts, review workload, reporting timeliness and privacy.
- Interpretation: candidate generation is not diagnosis or confirmed case classification.

### HOSP-QPS-031 — Regulatory submission timeliness
- Owner: institutional regulatory/epidemiology/quality owner.
- Unit: required submission/notification.
- Numerator: submissions delivered by due date with valid receipt.
- Denominator: submissions due in period.
- Exclusions: approved non-applicability decisions require evidence.
- Source: effective-dated obligation registry and official acknowledgement.
- Balancing: submission corrections, rejected filings, false applicability and missed updates.
- Interpretation: a completed draft or export is not a submitted filing.

### HOSP-IT-032 — Integration delivery and reconciliation lag
- Owner: `IT.INTEROP`.
- Unit: integration message/transaction.
- Numerator: elapsed time from source commit/outbox to partner acknowledgement or reconciled target state.
- Denominator: messages due for delivery/reconciliation.
- Exclusions: none; dead-letter and outage queues remain visible.
- Source: outbox/inbox, adapter and partner acknowledgement.
- Balancing: duplicate effects, mapping conflicts, silent data loss, stale projections and PHI exposure.

### HOSP-IT-033 — Workflow task overdue rate
- Owner: service owner and workflow operations.
- Unit: task due in period.
- Numerator: tasks not completed or explicitly resolved by due time.
- Denominator: tasks whose due time elapsed in period.
- Exclusions: authorized cancellation/waiver recorded separately.
- Source: durable workflow/task runtime.
- Balancing: unrealistic SLA, premature closure, reassignment loops and staff workload.

### HOSP-IT-034 — Recovery and reconciliation completion time
- Owner: platform operations / service owner.
- Unit: incident or degraded-mode episode.
- Numerator: elapsed time from restored dependency to reconciliation complete/normal mode declared.
- Denominator: recovery episodes with validated start and end.
- Exclusions: none; unresolved reconciliation cases remain open.
- Source: incident, service health, backup/restore, outbox and reconciliation evidence.
- Balancing: data loss, duplicate processing, residual backlog, access-control regression and recurrence.

## 9. Automation performance and safety balancing

### HOSP-AUTO-035 — Straight-through processing rate
- Owner: workflow owner and automation governance.
- Unit: eligible workflow instance.
- Numerator: instances completed without human intervention beyond explicitly permitted review/approval gates for that workflow class.
- Denominator: instances eligible for that automation policy.
- Exclusions: all exclusions versioned and published.
- Source: workflow event log, policy decision and actor identity.
- Balancing: unsafe autonomous action, incorrect completion, rework, harm signal, false-positive/false-negative and subgroup disparity.
- Interpretation: define "straight-through" per workflow. Never hide mandatory human checks inside this metric.

### HOSP-AUTO-036 — Automation exception rate
- Owner: automation product/domain owner.
- Unit: automation execution attempt.
- Numerator: executions routed to exception, rejected by guard or failed.
- Denominator: all execution attempts.
- Exclusions: planned test/simulation runs.
- Source: worker, policy engine and workflow audit.
- Balancing: unsafe bypass attempts, retry storm, exception queue age and recovery time.

### HOSP-AUTO-037 — Human override and correction rate
- Owner: service owner and AI/automation governance.
- Unit: candidate/decision/automation result.
- Numerator: outputs corrected, overridden, rejected or escalated by human reviewer.
- Denominator: outputs presented for human review.
- Exclusions: training/evaluation-only cases separately reported.
- Source: review decisions and model/policy versions.
- Balancing: automation bias, reviewer fatigue, unreviewed acceptance, false omission and inequity.
- Interpretation: override is not necessarily failure; appropriate correction is a safety control.

### HOSP-AUTO-038 — Time released net of review burden
- Owner: service management and workforce.
- Unit: task/encounter/workflow sampled.
- Numerator: baseline manual task time minus post-automation execution + review + correction + exception-handling time.
- Denominator: comparable tasks in matched cohorts.
- Exclusions: non-comparable complexity/acuity cohorts.
- Source: time-motion study, workflow timestamps and representative human-factors study.
- Balancing: documentation quality, cognitive load, overtime, staff satisfaction and safety outcome.
- Interpretation: use a pre/post evaluation design; system timestamps alone cannot prove labor savings.

## 10. Reporting and release rules

- Every KPI must have an immutable metric definition/version.
- Every snapshot records data watermark, source versions, denominator exclusions, missingness and calculation hash.
- Corrections create a new snapshot/version; never silently rewrite an already issued report.
- Report access and exports are purpose-limited, facility-scoped and audited.
- High-risk clinical/safety metrics receive human review before external reporting.
- Compare only like-for-like definitions and cohorts.
- No employee disciplinary or remuneration decision should be driven by an unvalidated automated metric.

## 11. Evidence limitations

This is a proposed measurement dictionary, not a national benchmarking specification. It does not set target times, staffing ratios, acceptable rates or payment metrics. Those require service-owner agreement, institutional baseline measurement, patient-safety review, data-quality verification and applicable normative guidance.
