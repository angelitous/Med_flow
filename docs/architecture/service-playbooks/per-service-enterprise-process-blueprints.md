# MEDFLOW — Per-Service Enterprise Process Blueprints

**Version:** 0.1.0 · **Status:** proposed operating architecture · **As of:** 2026-12-18

This document translates the service catalogue into process-level blueprints. It is an operating-model and workflow-design artifact, not a clinical practice guideline. A service owner must approve exact clinical protocols, eligibility rules, thresholds, staffing, time targets and external reporting rules before execution.

## 1. Standard blueprint contract

Each service process is represented as:

- **Trigger:** event/request that starts work.
- **Preconditions:** identity, authorization, scope, source freshness, resource and policy conditions.
- **Execution:** ordered tasks, decisions, dependencies and handoffs.
- **Outputs:** committed records, events, evidence, resource changes and follow-up.
- **Automation:** deterministic actions, draft generation, routing and reconciliation.
- **Human authority:** decisions, physical checks, attestations, overrides and approvals.
- **Exceptions:** missing data, mismatch, unavailable capacity, downtime, conflict, timeout and escalation.
- **Measures:** numerator/denominator, clock start/stop, cohort, exclusions, source and owner.

All state transitions must be versioned, authorized and auditable. A worker may execute a task; it does not inherit the professional authority of the person or department responsible for the service.

## 2. Direction, medical governance and institutional committees

### 2.1 Dirección General / Dirección de Operaciones
**Trigger:** planning cycle, demand/capacity signal, incident, budget change, service-performance exception or external obligation.

**Process:** define objective → assign accountable sponsor → collect approved service measures → analyze capacity/risk/budget → propose initiative → committee review → approve/reject/defer → assign owner/resources → monitor milestones → evaluate outcomes → close or revise.

**Automate:** scorecard compilation, metric freshness checks, agenda packs, action lists, deadlines, dependency graph, risk flags, and management reporting drafts.

**Human gate:** strategy, institutional prioritization, resource allocation, public commitments, acceptance of residual risk and executive approval.

**Outputs:** approved decision record, initiative, resource authorization, policy version, meeting minutes and action owners.

**Measures:** decision cycle time, overdue commitments, objectives with validated measures, unresolved critical risks, and service outcomes.

### 2.2 Dirección Médica / Dirección de Enfermería
**Trigger:** service review, clinical safety signal, staffing/capacity variance, professional credential issue or clinical-policy change.

**Process:** identify affected service → convene accountable owners → review clinical/service evidence → risk and workforce assessment → approve policy/privilege changes → communicate → confirm training/implementation → monitor safety and outcomes.

**Automate:** credential-expiry and training reminders, policy distribution, evidence pack, unresolved clinical documentation/quality queues and version comparison.

**Human gate:** professional scope, clinical policy, privilege, supervision, staffing competence and safety decisions.

### 2.3 Committees (quality, infection prevention, PROA, research, ethics, transfusion, mortality, pharmacy and therapeutics)
**Trigger:** scheduled session, new case/signal, mandatory review, outbreak, safety incident or policy revision.

**Process:** create agenda → verify membership/quorum/conflicts → assemble authorized evidence → circulate pack → record discussion/decision → define action/owner/due date → independent approval where required → publish approved minutes → track action → verify closure.

**Automate:** scheduling, pre-read completeness, conflict declarations, quorum calculation, minutes draft, decision/action extraction, reminders, escalation and closure evidence.

**Human gate:** deliberation, clinical/ethical judgement, vote/decision, approval of minutes and resolution of conflicts.

## 3. Patient access, admission, records and flow

### 3.1 Reception and patient navigation
**Trigger:** walk-in, scheduled arrival, phone/portal inquiry, referral or family request.

**Process:** identify reason → resolve language/accessibility needs → route to the right service/channel → provide queue/ticket → confirm next step → record unresolved request.

**Automate:** queue ticket, appointment lookup, service directory, interpreter/accessibility request, waiting-time projection and status notification.

**Human gate:** resolve identity ambiguity, safeguarding concerns, urgent escalation and exceptions beyond approved routing.

### 3.2 Registration and identity
**Trigger:** new or returning patient request; duplicate/identity conflict.

**Process:** capture minimum identifiers → search trusted sources → compare identifiers → link candidate matches → adjudication queue when uncertain → authorized decision → preserve old/new identifier lineage → notify downstream domains of committed change.

**Automate:** format validation, duplicate candidate detection, tokenized lookup, evidence bundle, stale identifier flag and downstream task generation.

**Human gate:** identity adjudication, merge/unmerge, correction of sensitive identity data and exception resolution.

**Do not:** automatically merge patients from fuzzy similarity alone or use a service projection as an identity authority.

### 3.3 Appointment and waitlist management
**Trigger:** referral/order, appointment request, clinician follow-up, cancellation or no-show.

**Process:** confirm service/visit type → check eligibility/authorization rules → inspect slots/resources → propose booking → confirm patient → reminder → arrival/check-in → complete/cancel/no-show → follow-up or rebook.

**Automate:** available-slot suggestions, duplicate booking checks, reminders, waitlist candidate selection under approved rules, cancellation propagation and utilization analytics.

**Human gate:** clinical urgency, priority overrides, special scheduling, exceptions and patient communication when adverse consequences are possible.

### 3.4 ADT and bed management
**Trigger:** authorized admission, internal transfer, discharge, bed request or bed-status change.

**Process:** verify encounter → request bed/placement → verify care-level and resource constraints → assign/accept → update encounter location → transfer handoff → discharge authorization → bed release/cleaning → bed-ready attestation.

**Automate:** bed-state projection, constraints display, pending transfer list, housekeeping request after authorized release, occupancy snapshot and stale/duplicate assignment detection.

**Human gate:** clinical placement/transfer priority, accepting team, discharge readiness and exception approval.

**Measures:** request-to-assignment, physical-ready-to-assignment, transfer delay, boarding time, cancelled placement and census reconciliation.

### 3.5 Reference and counter-reference
**Trigger:** referral to/from another institution or internal specialty.

**Process:** requesting professional records question and clinical context → authorizes referral → receiving service validates scope/capacity → accept/clarify/redirect/decline with reason → schedule/transfer → send result/plan → acknowledge → close with responsibility.

**Automate:** referral packet assembly, source links, completeness check, recipient routing, timers and overdue escalation.

**Human gate:** clinical indication, urgency, accept/decline/redirect decision and transfer of responsibility.

## 4. Emergency and critical care service workflows

### 4.1 Emergency department
**Trigger:** arrival, ambulance pre-alert, external referral or emergency escalation.

**Process:** identify patient/minimum data → arrival timestamp → triage by authorized staff → immediate care when required → encounter/orders → diagnostics/procedures → reassessment → consult/observation/admission/discharge/transfer → follow-up.

**Automate:** registration prefill, board timestamps, queue projections, worklists, order/result tracking, consult routing, critical-result acknowledgement and documentation draft.

**Human gate:** triage category, diagnosis, treatment, escalation, resuscitation, referral/transfer and disposition.

**Exceptions:** unknown patient; mass-casualty/surge; unavailable bed; violence; vulnerable patient; system downtime; refused/declined transfer; critical result not acknowledged.

**Measures:** time to triage, time to first accountable assessment (using locally defined clock), time to disposition, left-without-being-seen, boarding, and unacknowledged critical results.

### 4.2 ICU / critical care / step-down / coronary / burn
**Trigger:** ICU referral, deterioration escalation, transfer, bed request or equipment alert.

**Process:** receive referral → validate receiving capacity → bed/equipment/coverage readiness → accountable clinical acceptance → bedside handoff → monitoring/care execution → rounds and task review → step-down/transfer/discharge → reconcile devices and resources.

**Automate:** bed/equipment readiness lists, validated device-data ingestion, outstanding labs/consults/procedures, due-task alerts, daily rounds pack, medication reconciliation and handoff draft.

**Human gate:** admission/discharge, acuity, treatment, escalation/de-escalation, device alarm interpretation and transfer acceptance.

**Measures:** occupancy with freshness, bed turnaround, device downtime, task age and transfer/boarding delay.

## 5. Medical specialty workflows

Each specialty uses a common consult/visit workflow plus the extension below. The extension describes operational work, not clinical care instructions.

| Service | Distinct process blueprint | Automatable support | Required human authority |
|---|---|---|---|
| Internal Medicine | Consult request → record review → assessment → problem-oriented plan → diagnostic/therapeutic coordination → rounds → discharge/follow-up | Longitudinal summary, unresolved-result queue, medication discrepancy queue, task reconciliation | Assessment, diagnosis, treatment, orders, discharge |
| Cardiology | Consult/referral → ECG/echo/Holter/stress or cath request → study scheduling → report → follow-up | Modality/device appointment, study status, result linking, recall queue | Interpretation, intervention and treatment decisions |
| Pulmonology | Referral → pulmonary test/imaging coordination → report → device/oxygen/rehab coordination → follow-up | PFT queue, respiratory device maintenance, report assembly | Diagnosis, oxygen/therapy decisions |
| Gastroenterology | Referral → endoscopy request → prep/readiness → scope allocation → procedure → report/pathology → follow-up | Prep task list, fasting/consent reminder, scope reprocessing traceability | Indication, sedation/procedure decisions, interpretation |
| Endocrinology | Visit → longitudinal measures/results → review → plan → lab/education/follow-up | Trend views with units and provenance, due-lab queue, patient education material versioning | Diagnosis, medication/insulin changes and care plan |
| Nephrology | Consult → renal diagnostics → dialysis/access coordination → session/procedure planning → follow-up | Dialysis schedule, water/equipment due status, lab linkage, access maintenance queue | Dialysis prescription, access decision, treatment changes |
| Neurology | Consult → urgent assessment/referral → imaging/EEG/other diagnostic coordination → report → follow-up | Imaging/EEG worklists, timeline and report links | Diagnosis, treatment and escalation |
| Rheumatology | Consult → longitudinal disease monitoring → labs/imaging/infusion coordination → follow-up | Recurring tests/infusion queues and trend summaries | Clinical activity assessment and therapy changes |
| Hematology | Consult → morphology/pathology/molecular testing → transfusion/therapy coordination → follow-up | Specimen and blood-product traceability, pending-test reconciliation | Diagnosis, transfusion/therapy decisions |
| Infectious Disease | Consult → culture/diagnostic review → isolation/workflow coordination → PROA interaction → follow-up | Microbiology signal linking, organism/AMR candidate alerts, stewardship review queue | Interpretation, isolation exceptions, antimicrobial decisions |
| Medical Oncology | Case intake → staging data collection → multidisciplinary review → authorized regimen → infusion visits → toxicity follow-up | Tumor board pack, protocol/version checks, infusion scheduling, lab due list | Diagnosis, regimen, dose modifications and treatment consent |
| Geriatrics | Referral → functional/cognitive/social/medication review → team plan → care transition → follow-up | Polypharmacy discrepancy queue, falls/functional assessment forms, support referrals | Assessment, care goals and intervention decisions |
| Dermatology | Consult → lesion/source image capture → procedure/biopsy → pathology linkage → follow-up | Image/lesion linking, specimen chain-of-custody, wound follow-up | Clinical interpretation, biopsy and treatment decisions |
| Allergy/Immunology | Referral → allergy history reconciliation → test scheduling → results → updated allergy record → follow-up | Allergy conflict detection, test scheduling and source provenance | Allergy diagnosis, risk and desensitization decisions |
| Palliative care | Referral → symptom/goal/family conversation → plan → interdisciplinary tasks → follow-up | Visit preparation, preference/decision document retrieval, family-support referral queue | Goals-of-care and symptom management decisions |
| Pain clinic | Referral → assessment → intervention/procedure coordination → response measure → follow-up | Procedure schedule, outcome questionnaire and record completeness | Clinical assessment, prescribing and intervention |
| Psychiatry | Referral/crisis → protected assessment → safety/continuity plan → inpatient/outpatient coordination → follow-up | Restricted worklists, due reviews, follow-up routing | Diagnosis, risk assessment, admission/discharge and treatment |
| Psychology | Referral → assessment instruments → sessions → progress review → discharge/referral | Scheduling, validated instrument scoring, attendance and follow-up | Interpretation, therapy and outcome decision |
| Preventive Medicine | Screening/campaign eligibility → invitation → test/vaccine → result → recall → reporting | Registry reconciliation, due cohort lists, campaign metrics | Eligibility exceptions, clinical decision, consent and follow-up |
| Occupational Health | Exposure/incident → confidential assessment → required tests/referral → work restriction/follow-up → closure | Exposure case, due testing and restricted reporting | Diagnosis, fitness-for-duty determination and work restriction |

## 6. Nursing and allied-health service workflows

### 6.1 Nursing
**Trigger:** patient assignment, encounter/shift change, ordered care activity or due observation.

**Process:** verify patient → receive handoff → assess → validate plan/orders → deliver care → record observation/intervention → escalate abnormal/unresolved state → handoff → reconcile end-of-shift tasks.

**Automate:** assignment worklist, verified data prefill, due observations, task reminders, intake/output calculations, handoff draft, missed-action queue and medication barcode support.

**Human gate:** actual observation, medication administration, clinical assessment, care plan, wound/line/device assessment and shift handoff attestation.

### 6.2 Rehabilitation, physiotherapy, occupational therapy, respiratory therapy, speech-language therapy and nutrition
**Trigger:** referral or approved care-plan task.

**Process:** referral accepted → baseline assessment → schedule/resource → session → progress/outcome record → reassessment → continue/modify/discharge/referral.

**Automate:** schedule, resource, reminder, validated questionnaire scoring, session record prefill and no-show follow-up.

**Human gate:** therapist assessment, goals, treatment, safety and discharge decision.

## 7. Surgery, anesthesia, procedures and sterile processing

### 7.1 Operating room
Request → indication/priority review → pre-op readiness → room/equipment/team proposal → schedule → day-of-procedure verification → time-out → operation → counts/implant record → PACU handoff → recovery → post-op plan.

Auto: schedule and capacity proposals, missing-document tasks, equipment and implant traceability, timestamps, post-op action queue and utilization projection.

Human: indication, consent, procedure/site verification, time-out, physical counts, anesthesia/operative decisions and clinical release.

### 7.2 Anesthesia
Preanesthetic assessment → risk/context review → plan and consent → equipment/medication readiness → anesthesia record → recovery transfer → post-anesthesia assessment.

Auto: checklist prefill, device observation ingestion where validated, medication/supply traceability and recovery handoff draft.

Human: preanesthetic assessment, anesthetic plan, intraoperative decisions, airway/physiology management and post-anesthesia evaluation.

### 7.3 Endoscopy, hemodynamics and interventional radiology
Referral/order → eligibility/consent/preparation → room/device/staff schedule → procedure → image/report/device traceability → recovery/transfer → follow-up.

Auto: schedule, preparation tasks, device lot/UDI capture and report routing.

Human: indication, procedural consent, procedure performance, interpretation and recovery/disposition.

### 7.4 CEyE / sterile processing
Point-of-use collection → transport → cleaning/decontamination → inspection/assembly → packaging → sterilizer cycle → indicators/QC → authorized release → storage/distribution → use/return/recall.

Auto: tray/device identification, cycle record capture, due maintenance, quarantine and affected-case trace-back.

Human: physical inspection, cycle/indicator review, release, failed-load decision and reprocessing authorization.

## 8. Maternal, neonatal and pediatric workflows

### Obstetrics / maternity
Pregnancy episode → antenatal visit/referral → tests → labor admission → labor/delivery service → postpartum care → discharge/follow-up.

### Neonatology / newborn
Birth episode link → newborn identification → assessment/screening → NICU or rooming-in → feeding/lactation → screening results → discharge and follow-up.

### Pediatrics / pediatric surgery / genetics
Referral/visit → guardian/assent and identity checks per policy → assessment → test/procedure → result → follow-up/transition.

Automation: linked maternal-newborn episode, age-appropriate appointment/screening schedules from approved protocols, specimen tracking, task routing and parent/guardian communication queues.

Human: clinical assessment and treatment, consent/assent decisions, safeguarding and discharge.

## 9. Diagnostics and therapeutic services

| Service | Process states and key control | Automation focus | Human gate |
|---|---|---|---|
| Clinical laboratory | order → accession → collect → receive → QC → analyze → validate → report → acknowledge | Barcode/sample status, instrument interface, QC alerts, report delivery | Sample exception, technical/clinical validation, interpretation |
| Microbiology | specimen → culture/assay → organism/susceptibility → validate → alert/referral | AMR organism candidate, surveillance links, PROA queue | Result validation, clinical interpretation, antimicrobial decision |
| Pathology/cytology | specimen → accession → grossing → block/slide/assay → review → report | Specimen/slide chain, worklist, synoptic draft, pending stains | Diagnosis and final report |
| Molecular/genetics | order/consent → sample → assay → QC → result interpretation → report/counselling referral | Sample/assay version tracking, QC and result worklist | Interpretation, genetic counselling, consent and disclosure |
| Radiology modalities | order → worklist → screening → acquisition → QC → store → read → report → acknowledge | DICOM worklist, image QC flags, study reconciliation, PACS delivery | Patient/procedure verification, interpretation, critical finding |
| Mammography | screening/diagnostic request → appointment → image acquisition/QC → interpretation → recall/follow-up | Prior-study comparison availability, QC, recall queue and tracking | Interpretation, assessment category, recall/biopsy decision |
| Nuclear medicine/PET | order → patient/preparation → radiopharmaceutical batch/identity → acquisition → report | Product/dose/lot traceability, scheduling and equipment | Clinical eligibility, administration and interpretation |
| Radiotherapy | planning request → simulation → planning/dosimetry → verification → treatment sessions → review/close | Appointment/plan version, machine QA, fraction tracking | Prescriber/radiation oncologist and medical physicist approval; treatment delivery authority |
| POCT | operator/device verification → QC → patient test → result → oversight | Operator/device status, QC flags and result transfer | Operator competency, QC exception, result validation |
| Hemodialysis | order/schedule → patient/device/water readiness → session → observations → post-session record → follow-up | Session scheduling, maintenance and water-quality evidence, consumable tracking | Prescription, access assessment, treatment parameters and clinical review |

## 10. Medication, pharmacy and transfusion services

### Pharmacy
Formulary and supplier catalogue → requisition/receiving → stock/lot/expiry → authorized order → clinical/pharmacist verification → pick/prepare/compound → dispense/issue → administration or patient pickup → reconciliation/adverse event/recall.

### Blood bank/transfusion
Request → patient/sample ID → compatibility testing → component issue → transport/storage → bedside verification → administration/reaction → trace-back/closure.

### Pharmacovigilance / technovigilance
Case/device incident intake → product/lot/device/encounter linkage → seriousness/criteria review → qualified assessment → external reporting where required → corrective action → follow-up/closure.

Automate intake completeness, lot/device linking, reminders, recall quarantine, report drafts and audit trails. Do not automate prescribing, therapy change, transfusion verification or causality assessment.

## 11. Finance, procurement, logistics and workforce

### Procurement
Need signal → requisition → budget/stock check → sourcing/tender → evaluation → authorized award → PO/contract → receipt/inspection → invoice match → payment approval → supplier review.

### Finance
Transaction capture → coding candidate → reconciliations → exception resolution → period close → report draft → authorized certification/submission.

### Warehouse
Receive → inspect → lot/serial/expiry → store → reserve/issue → consume/return → count/adjust → recall/dispose.

### HR/workforce
Requisition/hire → credential validation → contract/onboard → role/assignment → roster/attendance → leave/training → payroll inputs → transfer/exit → access revocation.

### Facilities/biomedical/environmental services
Asset register → preventive schedule → work order → dispatch → maintenance/calibration → verification → return to service; cleaning/linen/food/transport/RPBI tasks use location-, risk- and batch-linked workflow.

Automate routine queues, document routing, reminders, matching, proposals and reconciliations. Human approvals remain for hiring, clinical credentialing, payment, award, stock adjustment, equipment return-to-service and legal certification.

## 12. Quality, safety, epidemiology and infection prevention

### Patient safety / quality
Signal → confidential incident intake → risk triage candidate → investigation assignment → evidence gathering → committee review → corrective/preventive action → effectiveness review → closure.

### UVEH / infection prevention
Surveillance signal → candidate case/event → source review → case confirmation by authorized epidemiology staff → risk/control action → notification as required → follow-up/outbreak closure.

### PROA
Approved trigger/candidate → antimicrobial review queue → microbiology/clinical evidence pack → stewardship assessment → intervention and follow-up → metric.

### Cleaning and sterilization quality
Risk-based task → execution record → inspection/QC → corrective task → trend and committee review.

NOM-045-SSA-2026 future effective requirements and existing infection-control policies must be effective-dated separately. Do not turn candidate alerts into confirmed cases without authorized review.

## 13. Research, teaching, IT, legal and support

- Research office: protocol registry → departmental/ethics review → institutional authorization → consent/participant tasks → deviations/safety events → amendments/continuing review → closeout/archive.
- Education: rotation/schedule → supervisor assignment → attendance/case log → competency assessment → remediation/review.
- IT service desk: incident/request → severity/impact → assignment → change/release → validation → closure/knowledge.
- Cybersecurity: event → triage → evidence custody → containment decision → response → notification/legal review → recovery and lessons learned.
- Interoperability: partner discovery → profile/mapping approval → conformance testing → read-only activation → reconciliation → scoped write-back approval only if separately authorized.
- Legal/records: obligation/case → owner/deadline → document custody → counsel review → authorized response → archive/hold.
- Social work/patient relations: referral/complaint → consent and restricted access → assessment → partner handoff → follow-up/outcome.

## 14. Implementation artifacts required per service

Before development of a particular service begins, produce:
1. ServiceDefinition and CapabilityDefinition.
2. Current-state and target-state swimlane/BPMN or equivalent state-machine model.
3. Human role/credential and segregation-of-duty matrix.
4. Data dictionary and source-authority map.
5. WorkflowDefinition with trigger, task, decision, event, timeout, compensation and terminal states.
6. Automation decision record and prohibited-action list.
7. Event/API and external partner mapping.
8. Threat model, hazard analysis and privacy/data-retention controls.
9. KPI dictionary with formula, owner, source, freshness and balancing measure.
10. Contract tests, workflow tests, failure injection, operational runbook and institutional commissioning evidence.
