# MEDFLOW — Clinical Service Playbooks (Enterprise Operating Architecture)

**Status:** proposed process architecture; clinical content and local policies require institutional approval.

## 1. Shared clinical service runtime

Every outpatient, inpatient, emergency and specialty service uses the following configurable lifecycle:

1. Demand/referral arrives with requester, reason, patient/encounter reference, urgency source and provenance.
2. Service eligibility and routing are checked against approved scope, availability, coverage and required documentation.
3. Patient and encounter identity are reconciled; uncertain identity remains explicit.
4. Clinician receives a prioritized worklist with history, allergies, medications, results and source-linked context permitted by purpose/access.
5. Data can be captured through structured form, free text, voice or imported data. Extraction creates reviewable candidate facts; it never silently mutates the attested record.
6. The clinician performs assessment and decision-making, records findings, plan, uncertainty and alternatives, and attests using institutional identity.
7. Orders/referrals/procedures are issued through the owning domain and source system; status is tracked to completion/acknowledgement.
8. Care-team tasks and handoffs are assigned and accepted; overdue or declined work is escalated.
9. Disposition is recorded (continue, transfer, admit, discharge, follow-up, refer) by an authorized professional.
10. Follow-up and outcome tasks are created from the approved plan; unresolved actions remain visible.

### Shared automation

- Auto-populate verified demographics, encounter facts, vitals, current medication data and previous results with explicit source/time.
- Auto-generate draft notes, referral summaries, discharge instructions and handoff packets from cited source facts.
- Detect missing fields, contradictory entries, stale results, duplicate orders and unacknowledged critical results.
- Route operational work based on approved service directory, coverage and capacity.
- Trigger follow-up tasks, reminders, escalations and workload dashboards.
- Generate service census and quality projections from versioned definitions.
- Maintain source-to-document lineage, correction history and audit.

### Shared human gates

- Clinical assessment, diagnosis, treatment selection, prescribing, triage decisions and exceptions.
- Professional sign-off of the clinical record and legally consequential certificates.
- Critical-result interpretation and treatment action.
- Consent/assent, capacity, goals-of-care and sensitive disclosures.
- Emergency activation, transfer-of-responsibility acceptance and physical safety checks.
- Determination that a clinical condition has resolved or a patient is safe for discharge.

## 2. Emergency medicine (adult and pediatric)

**Core process:** arrival → identity/minimum intake → triage by authorized staff → immediate stabilization when indicated → diagnostics/treatment orders → reassessment → observation/consult/admit/discharge/transfer → follow-up.

**Automation**
- Arrival time, location and triage queue timestamps.
- Minimum-data registration without delaying necessary emergency care.
- Display of allergies, high-risk flags, prior encounters and current medications with source/freshness.
- Protocol-specific checklist prompts only after institutional approval.
- Queue visibility, turnaround and capacity projections.
- Critical result escalation and team dispatch.
- Structured reassessment reminders and documentation drafts.

**Human gates**
- Acuity assessment and triage category; diagnosis; resuscitation decisions; treatment; disposition; transfer acceptance.
- Any algorithmic suggestion must remain advisory and be evaluated for false negatives, bias and workflow impact.

**Exception routes:** unknown/unidentified patient, downtime, surge, violence/security event, pediatric safeguarding concern, capacity refusal and transfer delay. A patient cannot be silently dropped from the queue because an administrative field is missing.

## 3. Inpatient medical and surgical wards

**Core process:** admission order/acceptance → bed/location assignment → admission reconciliation → daily rounds → orders and diagnostics → nursing/rehabilitation/dietary coordination → discharge planning → authorized discharge → follow-up and bed turnover.

**Automation**
- Admission data and transfer summaries prefilled from authorized records.
- Census projection by ward/service, with explicit as-of time and source watermark.
- Daily worklist of pending labs, imaging, consults, procedures, medications and discharge barriers.
- Multidisciplinary round task creation and owner assignment.
- Medication-reconciliation prompts at admission, transfer and discharge.
- Anticipated discharge planning and non-clinical dependency tracking.
- Bed-cleaning/turnover request after valid disposition and physical release.

**Human gates:** attending/team assessment, orders, diagnosis, medication changes, discharge readiness, transfer of care and sign-off.

**Exceptions:** bed mismatch, wrong patient/encounter, delayed consult, pending critical result, medication discrepancy, patient/family refusal, unavailable equipment, isolation requirement and transfer dispute.

## 4. Critical care (adult, pediatric, neonatal, coronary and intermediate care)

**Core process:** ICU referral/acceptance → bed/equipment readiness → handoff → continuous monitoring and multidisciplinary rounds → diagnostics/procedures → goals/plan review → step-down/transfer/discharge.

**Automation**
- Device/monitor data ingestion only from validated connectors and patient/device association.
- Time-series provenance, unit/range validation and data-quality flags.
- Worklists for line/device review, nursing care evidence, labs, imaging, consults and equipment checks.
- Critical laboratory/microbiology result escalation with receipt and action states.
- Resource/capacity projection and equipment downtime alerts.
- Daily multidisciplinary action list and structured transfer summary draft.

**Human gates:** clinical alarm interpretation, diagnosis, treatment changes, ventilator settings, sedation/vasoactive orders, resuscitation, escalation/de-escalation and transfer decisions. Do not equate a device threshold with an autonomous clinical diagnosis.

**Exceptions:** device disconnect, sensor artifact, wrong patient association, network outage, critical resource shortage, power/gas failure and alarm fatigue.

## 5. Medicine specialties

Each specialty is a ServiceDefinition using shared clinical record, workflow, orders and diagnostics, with local templates and service-specific capability extensions.

| Specialty | Distinct operational work to support | Safe automation focus |
|---|---|---|
| Internal Medicine | Complex multimorbidity review, consults, inpatient rounds, discharge coordination | Longitudinal problem/medication/result summary; pending-action reconciliation |
| Cardiology | ECG/echo/Holter/stress/cath referrals, longitudinal follow-up | Device/report scheduling, result availability, structured follow-up queue |
| Pulmonology | PFT, respiratory investigations, inpatient consultation | Test scheduling, report linking, oxygen/respiratory equipment coordination |
| Gastroenterology | Endoscopy referrals, preparation, procedure follow-up | Prep/consent checklist, scope traceability and report routing |
| Endocrinology | Chronic metabolic/endocrine care and monitoring | Due-result reminders, trend display with units and date, education/follow-up tasks |
| Nephrology | Dialysis coordination, access procedures, renal labs and fluid data | Dialysis session/resource schedule, lab trend provenance, access maintenance queue |
| Neurology | Urgent consults, EEG/neuroimaging, longitudinal follow-up | Imaging/EEG coordination, result/consult queues, timeline draft |
| Rheumatology | Longitudinal disease monitoring, infusion/testing coordination | Appointment/lab/infusion orchestration and missing-monitoring reminders |
| Hematology | Complex diagnostic workup, transfusion/therapy coordination | Specimen, blood product, treatment visit and result traceability |
| Infectious Disease | Infection consult, isolation and antimicrobial stewardship | Microbiology links, resistant organism alerts, PROA review queue |
| Medical Oncology | Tumor-board coordination, regimen planning, infusion, toxicity/follow-up capture | Multidisciplinary case pack, regimen schedule and adverse-event workflow; clinician approves treatment |
| Geriatrics | Comprehensive geriatric assessment, function, falls, polypharmacy, transitions | Medication discrepancy queue, functional assessment and social support workflow |
| Dermatology | Lesion assessment, imaging, biopsy/procedure, follow-up | Image/source linking, biopsy chain-of-custody and follow-up schedule |
| Allergy/Immunology | Allergy history, testing and reaction documentation | Allergy record reconciliation, test scheduling and controlled alerts |
| Palliative care | Symptom assessment, goals-of-care, family coordination | Patient-preference/communication workflow and follow-up tasks; clinician conducts conversations |
| Pain clinic | Pain assessment, intervention/procedure and monitoring | Appointment/procedure coordination and outcome questionnaire capture |
| Psychiatry | Assessment, crisis/safety planning, therapy/medication follow-up | Confidential worklists, safety-plan reminders and referral closure; clinical decisions human |
| Clinical Psychology | Assessment, therapy sessions, outcome instruments | Session scheduling, instrument scoring where validated and therapist-reviewed summaries |
| Preventive Medicine | Screening, immunization and prevention programs | Recall lists, eligibility candidates, registry completeness and campaign reporting |
| Occupational Health | Exposure, work-related illness, fitness/return-to-work administration | Exposure workflow, due testing and restricted employer reports; medical determination human |

## 6. Surgery and perioperative care

**Core process:** case request → indication/priority review → preoperative workup → anesthesia assessment → schedule/resource reservation → day-of-surgery identity/site/procedure verification → time-out and checklist → procedure and device/implant traceability → PACU handoff → recovery/disposition → postoperative follow-up.

**Automation**
- Case request and schedule; room/equipment/implant/staff availability proposals.
- Pre-op requirements and missing test/consent/assessment worklists.
- Patient/procedure/site discrepancy alerts.
- Implant/UDI/lot/serial capture and recall traceability.
- Operating-room timestamps and utilization analytics.
- Anesthesia record device-data integration where validated.
- PACU handoff draft and post-op task generation.
- Sterile instrument set tracking, sterilization cycle and release records.

**Human gates**
- Indication, consent/capacity, surgical priority, anesthesia assessment, identity/site time-out, physical counts, procedure decisions, complications, release of sterile loads and recovery/disposition.

**Subservices**
- General surgery, oncology surgery, neurosurgery, cardiovascular, thoracic, vascular, urology, orthopedics/traumatology, ENT, ophthalmology, plastic/reconstructive, anesthesia, endoscopy, catheterization/hemodynamics and interventional radiology.

## 7. Maternal, neonatal and pediatric services

**Core process:** prenatal/referral registration → pregnancy/newborn episode → risk assessment by professionals → antenatal visit/tests → labor/delivery or procedure → maternal postpartum care → newborn assessment/screening → feeding/lactation/rooming-in → discharge/follow-up.

**Automation**
- Link maternal and newborn episodes without confusing identities.
- Due-visit, test and screening schedules per institution-approved guideline.
- Maternal/newborn documentation drafts and structured checklists.
- Escalation of missing critical results and follow-up tasks.
- Lactation collection/storage/recipient traceability where a milk bank service exists.
- Pediatric growth/development and immunization data display from authorized sources.

**Human gates:** obstetric assessment, fetal/maternal clinical decisions, labor management, neonatal stabilization, consent/assent, newborn discharge and safeguarding.

**Mexico regulatory anchor:** NOM-007-SSA2-2016 is listed as current in the official standards registry. Its full provisions and current supplementary lineamientos must be mapped by maternity/newborn institutional owners before activation.

## 8. Nursing and allied health

### Nursing
- Shift/assignment view, patient census and task list.
- Structured assessment, observations, care plans, medication administration, fluid balance, wound/line/device care and shift handoff.
- Device data capture only after patient-device-time/unit validation.
- Medication barcode checks can support the nurse but do not replace bedside identity and professional administration checks.
- AI may draft documentation; only the nurse validates and attests what was observed/performed.

### Rehabilitation, respiratory therapy, occupational therapy, speech-language therapy, physiotherapy and nutrition
- Referral intake, schedule/resource assignment, baseline assessment, plan, session, outcome and discharge/continuation.
- Automatic session scheduling, authorization/coverage checks, due questionnaires, progress draft and missed-session follow-up.
- Therapy goals, eligibility, clinical progression and discharge recommendations remain with the responsible professional.

## 9. Mental health and social/functional care

Psychiatry, psychology, social work, palliative care, pain service, spiritual support and bereavement services require stronger confidentiality controls and purpose-specific access.

Automation can coordinate referrals, protected worklists, appointments, authorized screening instruments, follow-up and resource handoffs. It must not expose sensitive narrative to general operational dashboards or infer a diagnosis from a screening score.

## 10. Specialty service acceptance checklist

Every clinical service must demonstrate:
- service owner and approved scope;
- practitioner role/credential/privilege mapping;
- patient identity and encounter lifecycle;
- source-linked clinical record and professional attestation;
- approved workflow and local clinical protocol references;
- orders/results/referrals with acknowledgement;
- nursing/multidisciplinary handoff where applicable;
- exception, downtime and urgent escalation route;
- automation action-class and override policy;
- clinical safety hazard analysis and usability review;
- audit, metric and data-retention definitions;
- simulated end-to-end scenarios and prospective institutional validation before clinical production use.
