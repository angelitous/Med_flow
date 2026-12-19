# MEDFLOW — Hospital-wide Manual-to-Automated Process Matrix

**Version:** 0.1.0 · **Status:** proposed; institutional validation required · **Baseline:** PR #27 Core HEAD `4b8f7d0168926342f51309b9c0e6e712f3d73a79`.

## How to read this matrix

- **Auto** means a deterministic system action under an approved rule; not autonomous clinical judgment.
- **Draft** means AI or rules prepare content for accountable human review.
- **Human gate** means the authorized professional/manager must decide or attest.
- **External dependency** means a partner system, device or authority is required.
- **Fallback** means the workflow remains safe and visible when an automation or dependency fails.

Do not implement every row as a separate worker. Reuse MEDFLOW Workflow, policy engine, outbox/inbox, audit, source-authority and domain-owned application interfaces.

## 1. Patient access, reception and ADT

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Repeated demographic capture | Prefill from verified source, validate format, flag mismatch | Auto for exact matching; human identity adjudication for ambiguity | Field provenance, source timestamp; hold unresolved identity |
| Paper admission packet | Digital intake, required-field validation, attachment manifest | Draft / human confirmation | Original source and signed record separated |
| Appointment calls and spreadsheets | Central scheduling, slot proposals, reminders, cancellation and waitlist | Auto within approved slot rules; human for clinical priority exceptions | Delivery state, no-show/cancel reason; phone fallback recorded |
| Manual bed board | Live projection from authoritative bed/ADT events | Auto projection, not allocation authority | Watermark, freshness and reconciliation; stale flag |
| Transfer calls | Structured transfer request, receiving queue, accept/decline/clarify/escalate | Human acceptance | Sender retains ownership until acceptance |
| Discharge checklists | Generate tasks from approved discharge plan, collect completion evidence | Professional discharge authorization | Outstanding tasks, reason-coded exceptions |
| Referral status chasing | Service queues and explicit response SLA | Auto reminders/escalation | No silent referrals; unresolved referrals dashboard |
| Paper archive indexing | Metadata capture, classification, indexing and retrieval | Auto classification candidate; human for ambiguous/legally sensitive record | Chain of custody and retention schedule |

## 2. Medical services and ambulatory/inpatient care

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Repeated history transcription | Voice/text/form capture into source-linked candidate facts | Draft; clinician reviews and attests | Audio/text source hash, timestamps, corrections |
| Manually reconstructing evolutions | Context-aware structured draft with known fields prefilled | Human authorship and attestation | Distinguish observed, reported, inferred, unknown and not assessed |
| Manually searching prior records | Authorized longitudinal timeline and source-linked summary | Read/draft | Source links, effective time, freshness; no unsupported synthesis |
| Missing-data checking | Completeness and contradiction prompts | Auto prompt; clinician resolves | No fabricated normal/negative values |
| Referral note composition | Structured referral package from encounter facts and explicit question | Draft / clinician approval | Referral purpose and receiving service acceptance |
| Manual follow-up reminders | Due-date tasks derived from approved plan | Auto create/remind; clinician determines plan | Missed-follow-up escalation |
| Repetitive handoff writing | Structured SBAR draft from approved facts | Human validates and accepts handoff | Sending and receiving responsibility states separate |
| Clinical pathways checklist | Versioned prompts and evidence collection | Clinical decision remains human | Protocol version, reasoned override, audit |
| Specialty-specific administrative templates | Specialty-aware forms, order sets and routing | Only approved institutional template | Change-control and clinical owner approval |

## 3. Emergency, critical care and rapid response

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Queue/triage board updates | Time-stamped arrival, waiting, room and disposition projection | Auto status from events | Local approved triage policy; staff can correct with audit |
| Escalation phone tree | Alerting and role/coverage-aware escalation | Auto delivery; clinical response is human | Delivery/acknowledgement, retries and failover |
| Repeated critical-result calls | Critical-result routing and closed-loop acknowledgement | Human reads/acts; system verifies acknowledgement | No clinical completion by mere message delivery |
| ICU device/bed availability board | Resource telemetry/import projection and stale-state alert | Read/coordinate only | Device and bed source, last update, manual verification |
| Rapid-response documentation | Event-triggered form and timeline draft | Human activation/clinical record | Explicit event time and participants |
| Manual audit of time-sensitive bundle | Due timers and missing-evidence alerts | Human completes clinical actions | Never auto attest that intervention occurred |

## 4. Nursing and allied-health services

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Re-enter observations | Device interface or structured bedside capture | Auto import only from validated device/feed; nurse validates exceptions | Device, patient, time, units, QC status |
| Shift handover | Patient/task/risks summary draft and accountable checklist | Sending/receiving nurses attest | Unresolved items remain open |
| Care plan duplication | Reuse current approved goals/interventions and update deltas | Nurse authors/approves | Plan version and responsible nurse |
| Medication administration documentation | Barcode-supported patient/product/route/time match and record draft | Nurse performs and attests administration | Wrong-patient/product mismatch blocks and escalates |
| Intake/output totals | Validated calculation from observations | Auto calculate; nurse confirms source entries | Units, time window, missing values |
| Wound/line/device surveillance | Due assessments and structured documentation | Professional assessment | No AI-only diagnosis or staging |
| Rehab scheduling | Queue and resource scheduling proposals | Therapist determines goals and treatment | Appointment and completion provenance |
| Diet/nutrition referral | Rule-based workflow trigger from approved criteria | Dietitian evaluates and signs plan | Explicit criteria and exceptions |

## 5. Surgery, anesthesia and sterile processing

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Operating list compilation | Capacity-aware schedule proposal, conflict detection | Authorized scheduler/surgeon approves changes | Versioned list and constraints |
| Preoperative paper checklist | Structured readiness, missing tests/consent/assessment tasks | Human clinical completion and attestation | Never mark physical checks complete automatically |
| Patient/site/procedure verification | Display verified identifiers, schedule, consent and laterality discrepancy alerts | Human time-out remains required | Independent check evidence |
| Equipment/implant/consumable search | Availability/expiry/lot/serial reservation proposal | Human confirms critical stock | Traceability and substitution approval |
| Instrument tray paper logs | Scan/track set lifecycle, cycle records and release status | Qualified sterile-processing release | Cycle and biological/chemical indicator evidence |
| PACU handover | Structured handoff draft and acceptance | Receiving professional accepts | Responsibility transfer separate from transport |
| OR utilization reports | Automatic timestamps and denominator-defined analytics | Manager validates metrics | No simplistic incentives or gaming |

## 6. Diagnostics: laboratory, imaging, pathology and other tests

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Duplicate order entry | ServiceRequest/order exchange with partner mapping | Authorized order source | Idempotency and source ID mapping |
| Specimen label creation | Accession/barcode and container requirements | Staff verifies patient and specimen at collection | Positive ID and collection chain of custody |
| Sample tracking | State transitions: ordered, collected, received, rejected, processing, validated, reported | Technical rules auto; rejection/critical exceptions handled by staff | Time, location, operator and rejection reason |
| Manual QC completeness | Instrument QC capture and rule alerts | Qualified lab personnel release results | QC lot, method, calibration and reviewer |
| Result transcription | Structured result return with units/reference intervals and provenance | Authorized technical/clinical validation | Result version and corrected-result lineage |
| Critical-result calls | Escalation and acknowledgement workflow | Human interprets and acts | Sender, recipient, readback/ack policy |
| Imaging worklist transcription | Scheduled worklist integration and DICOM identifiers | Tech verifies patient/procedure | DICOM accession/study consistency |
| Image/report delivery | PACS/VNA/DICOMweb references and report workflow | Radiologist validates report | Study availability, report status, amendment lineage |
| Pathology grossing/report tracking | Specimen/cassette/block/slide chain-of-custody and task queues | Pathologist authorizes interpretation | Specimen identity and immutable report revision |
| Manual diagnostic TAT reporting | Event-based timestamps and cohort metrics | Service owner validates definitions | Exclusions and source watermarks |

## 7. Pharmacy, medication and transfusion

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Medication history re-entry | Reconcile sources into discrepancy queue | Pharmacist/clinician adjudicates | Source, time, status and confidence |
| Formulary lookup | Versioned formulary and restriction checks | Authorized prescriber/pharmacist | Approved local formulary version |
| Prescription transcription | Structured draft and interaction/allergy/duplicate checks using validated content | Authorized professional signs/places order | No AI prescribing; hard alerts clinically governed |
| Dispensing labels and picks | Barcode, lot/expiry and patient/medication matching | Pharmacist final verification where required | Lot/serial/quantity and verifier |
| Stock expiry checks | FEFO proposals, recall quarantine and replenishment tasks | Human approves disposition and purchasing | Recall and waste audit |
| Compounding worksheets | Batch/worklist, calculation support, environmental checks | Qualified staff verify preparation and release | Recipe/version, independent check, batch traceability |
| Transfusion paperwork | Digitally link request, sample, compatibility result, component, issue, bedside verification, administration and reaction | Required qualified checks and clinical authorization are human | Full traceability and stop/escalation on mismatch |
| Adverse drug event reports | Structured pharmacovigilance intake, duplicate detection and due tracking | Pharmacovigilance responsible person validates/submits | Case narrative, seriousness, causality assessment remains accountable |
| Antimicrobial review | Identify cases meeting locally approved review criteria and queue to stewardship team | Stewardship clinician decides | Decision, rationale, microbiology and review timeline |

## 8. Workforce, scheduling and interdisciplinary coordination

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Shift spreadsheet | Roster, availability, coverage and role assignment projection | Supervisor approves schedule and changes | Version, source, actual vs planned |
| Credential checking | Expiry alerts and credential-source reconciliation | HR/credentialing office validates and suspends role as policy dictates | Verified source and effective dates |
| On-call lookup | Current approved on-call routing | Auto route to assigned role | No routing solely by stale directory |
| Manual task chasing | Role/queue task inbox, due timer and escalation | Task assignee accepts/declines | Delivery and task state |
| Secure messaging fragmentation | Patient/context-linked messages with authorization and retention | Human communication | Delivery and acknowledgement separate |
| Staff training records | Competency/renewal assignments and evidence tracking | Instructor/manager attests completion | Course/version and assessment evidence |

## 9. Procurement, supply, finance and administration

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Requisition forms | Structured requisitions, budget/stock check and routing | Budget owner approves | Approval chain and cost centre |
| Repeated quote comparison | Normalize supplier quotes and flag deviations | Procurement committee/user decides award | Vendor source documents and conflict policy |
| Purchase order follow-up | Delivery, partial shipment, discrepancy and invoice matching | Authorized buyer approves commitments/changes | Three-way match where institution policy requires |
| Stock count | Barcode/UDI/lot/serial scanning and cycle-count tasks | Supervisor reviews variance | Stock ledger and adjustment evidence |
| Invoice processing | Extraction, matching and exception queue | Finance approves payment | Source invoice, purchase order, receipt, tax/account coding |
| Budget reports | Governed ledger projections and variance alerts | Finance controller signs report | Reproducible method and period close |
| HR document handling | Employee lifecycle task flows, access provisioning/deprovisioning requests | HR/IT authorized approval | Separation of HR and clinical records |
| Payroll preparation | Attendance/roster variance and payroll draft | Payroll professional approves release | Audit, correction and dispute path |
| Repetitive institutional reports | Scheduled reporting pipeline | Owner validates and authorizes submission | Versioned definition and submitted-file hash |

## 10. Infrastructure, facilities, biomedical, cleaning and logistics

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Paper maintenance requests | Asset-linked work orders, severity and dispatch | Supervisor prioritizes safety-critical work | Reporter, asset and downtime state |
| Preventive maintenance diary | Due schedules, parts, service history and inspection evidence | Qualified technician closes work | Technician identity, procedure and test |
| Equipment status calls | Live/periodic status projection and outage notice | Biomedical engineering validates availability | Source timestamp and fallback checks |
| Cleaning checklists | Area-risk-based schedule, scan/confirm completion and inspection queue | Cleaner performs, supervisor verifies risk-based checks | Product, dilution/batch where required, area and time |
| Linen and laundry counts | Barcode/bag route, clean/soiled separation, stock forecast | Staff controls contamination and release | Chain of custody and infection-control policy |
| Food-service orders | Diet-order integration, allergy/diet cross-check and tray reconciliation | Dietitian/clinical team owns therapeutic diet order | Patient identity and current diet version |
| Transport dispatch | Task routing, porter/vehicle capacity and status | Qualified team accepts; clinical escort needs determined by staff | Request, pickup, destination and handoff |
| Waste/RPBI manifests | Container, pickup, route and vendor receipt tracking | Authorized personnel certify classification/disposition | Chain-of-custody evidence |
| Gases/HVAC/water alerts | Sensor/maintenance event ingestion and service incident routing | Engineering assesses risk and returns to service | Sensor calibration, alarm acknowledgement, work order |

## 11. Quality, safety, epidemiology, governance and patient support

| Manual activity | Automated target | Authority / gate | Evidence and fallback |
|---|---|---|---|
| Incident paper reports | Confidential intake, risk classification candidate and accountable review workflow | Safety officer/committee investigates | Just-culture access, reporter privacy and case confidentiality |
| Manual chart audits | Risk-based sampling, structured checklist and recurring findings | Clinical auditor judges evidence | Sampling methodology and reviewer |
| Infection surveillance spreadsheets | Candidate case triggers from microbiology, device and encounter events | UVEH validates case/criteria and reporting | Protocol version, source data and reporting acknowledgement |
| Statutory reporting | Deadline/calendar, completeness checks and export draft | Authorized institutional submitter sends | Versioned law/definition and filing receipt |
| Committee minutes/action lists | Agenda, evidence pack, decisions, owners and overdue actions | Committee chair approves minutes/resolutions | Quorum, attendance, conflicts and signed minutes |
| Complaints and grievances | Omnichannel case, routing, response deadline and trend analysis | Human resolution and legal review when needed | Restricted records and response evidence |
| Social-work referrals | Structured referral and multi-agency task coordination | Social worker assesses and records | Consent/legal basis and minimum necessary data |
| Research protocol tracking | Submission, ethics/committee review, amendments, deviations and reporting deadlines | Committee and principal investigator approvals | Protocol version, consent, authorization and audit |
| Staff education | Training needs, enrolment, completion and competency evidence | Instructor/manager attests competency | Assessment, retraining and expiration |
| Legal case/document tracking | Deadline, custody and evidence chronology | Counsel decides legal position | Privileged access and immutable record |

## 12. Universal exception queues

Every service must expose at least these queues where applicable:

- identity or source mismatch;
- missing or inconsistent information;
- stale or unavailable source;
- authorization/credential failure;
- waiting for human approval or attestation;
- unaccepted handoff;
- service capacity unavailable;
- critical result/action awaiting acknowledgement;
- resource/stock shortage or recall;
- policy conflict or expired policy;
- event delivery failure, retry exhausted or dead-letter;
- discrepancy requiring reconciliation;
- overdue task/SLA;
- privacy/security incident or inappropriate access;
- manual fallback requiring reconciliation after recovery.

## 13. Required automation reporting

For each process record:
- manual baseline steps and current cycle time;
- automated steps and action class;
- exception and override rates;
- false-positive/false-negative rates for extraction or alerting;
- time saved and time shifted to review;
- unresolved queue age and failure recovery;
- safety balancing metrics and user/patient impact;
- subgroup/equity analysis where appropriate.

Do not report "100% automated" where human verification, physical checks, professional judgement or statutory approval is still required.