# MEDFLOW — Diagnostic, Pharmacy, Blood and Therapeutic Service Playbooks

**Status:** proposed enterprise process architecture. Local technical and clinical procedures must be approved by qualified service owners.

## 1. Diagnostic order-to-result domain

All diagnostic services should implement a common state model while retaining method-specific controls:

`requested → authorized/accepted → scheduled/accessioned → collected/acquired → received → quality_checked → processing → technically_validated → clinically_validated (when required) → reported → acknowledged → closed`

Additional states: `clarification_required`, `rejected`, `cancelled`, `corrected`, `superseded`, `unavailable`.

The exact state transitions and validation roles are service- and institution-specific. Do not assume all tests require identical technical/clinical validation.

### Automation shared across diagnostics

- Order receipt, schema/terminology validation and duplicate detection.
- Accession identifier and barcode generation.
- Worklist population and capacity-aware scheduling proposals.
- Patient/specimen/study identity matching and mismatch quarantine.
- Equipment/method/QC/calibration metadata capture.
- Status notification and turnaround-time computation.
- Structured results, report versions, units, reference intervals and method provenance.
- Critical-result acknowledgement/escalation workflow.
- Reproducible service-level reporting and exception management.

### Human gates shared across diagnostics

- Specimen suitability/rejection exceptions and clinical collection problems.
- Technical release where required by method/service policy.
- Interpretation, diagnosis and final report attestation.
- Critical-result readback/acknowledgement and clinical action.
- Corrected report release and amendment approval.
- Quality non-conformity and incident investigation.

## 2. Clinical laboratory

### Service scope
Clinical chemistry, hematology, coagulation, immunology/serology, microbiology, parasitology, molecular testing, blood gas/POCT interfaces and other locally licensed/authorized laboratory sections.

### Detailed process
1. Receive authorized order and patient/encounter context.
2. Validate test catalogue, priority, collection requirements and required preparation.
3. Create accession and container/barcode labels.
4. Collect/receive and positively identify specimen; record collector, collection time, container, source/site and transport conditions.
5. Receive specimen and perform identity/volume/condition checks; reject or request recollection with reason.
6. Route to section/worklist based on method, capacity and required conditions.
7. Record instrument/method/reagent/calibration/QC lot and processing state.
8. Apply analytical QC and flags; quarantine results when QC fails.
9. Technical verification by authorized personnel; clinical/pathologist interpretation where required.
10. Release results with units, reference intervals, flags, provenance and report version.
11. Route critical results to accountable clinical recipient and track acknowledgement/action.
12. Correct/amend reports without overwriting prior versions.
13. Archive specimen/result retention evidence and perform quality review.

### Automate
- Accession and barcode creation.
- Specimen lifecycle and location tracking.
- Analyzer/LIS interfaces, QC data capture and non-conforming run lockout where safely validated.
- Method-specific reference intervals with version/date/sex/age/context requirements approved by lab.
- Delta-check or plausibility candidates as advisory rules requiring lab validation.
- Critical-result notification and escalation.
- Reagent/consumable expiry, reorder proposal and instrument maintenance due tasks.
- ISO 15189 quality evidence, nonconformity and CAPA task routing.

### Do not automate autonomously
- Sample identification correction when patient identity is uncertain.
- Result release when method/QC/clinical validation is required.
- Diagnosis, treatment, or interpretation of ambiguous values.
- Result suppression, dilution, retest or specimen rejection without method-specific rules and authorized staff.

### Required integrations
LIS, analyzer middleware, POCT devices, barcode printers, specimen transport systems, EHR/HIS, terminology service and, for public-health tests, approved reference-laboratory and surveillance routes.

**Evidence anchor:** ISO 15189:2022; WHO laboratory quality handbook; IHE Laboratory Testing Workflow. Exact accreditation and national requirements require institution/laboratory assessment.

## 3. Microbiology and antimicrobial stewardship interface

### Microbiology process
Order → collection → accession → culture/molecular method → preliminary findings → organism identification/susceptibility → authorized result validation → clinical notification → isolate retention/reference referral as applicable.

### MEDFLOW automation
- Link microbiology results to infection episodes and relevant device/procedure/ward exposures using governed references.
- Flag resistant organisms and locally defined surveillance candidates for UVEH review.
- Notify PROA review queues when institution-approved criteria are met.
- Link antimicrobial order, microbiology evidence, review timestamp and stewardship disposition.
- Generate aggregate antibiogram/source reports only from validated and appropriately deduplicated data.

**Human gate:** microbiologist validates results; infectious-disease/stewardship clinician determines clinical action, antimicrobial selection and duration.

## 4. Imaging and radiology

### Service scope
Radiology conventional/digital, ultrasound, CT, MRI, mammography, densitometry, nuclear medicine/PET-CT, interventional radiology, cardiology imaging and PACS/RIS/VNA coordination.

### Detailed process
1. Receive authorized imaging request with clinical question, priority and requested procedure.
2. Validate patient/encounter identity, modality, body region/laterality and required screening data.
3. Schedule resource, modality, room and qualified staff.
4. Perform preparation/safety screening according to modality and locally approved policy.
5. Create and reconcile order/accession/worklist identifiers.
6. Acquire study; record modality, protocol, operator, acquisition date/time and relevant technical metadata.
7. Run technical image-quality checks; route incomplete/failed studies for correction or repeat decision.
8. Store images and structured metadata in PACS/VNA using DICOM.
9. Assign report worklist to authorized radiologist/reader.
10. Draft/report, validate and release final interpretation.
11. Route critical findings and track direct acknowledgement/action.
12. Link report and study to encounter; manage addenda/corrections with version lineage.
13. Monitor dose, utilization, turnaround, equipment QC and downtime where applicable.

### Automate
- DICOM worklist and order matching where partner profile supports it.
- DICOM/DICOMweb object transfer and availability monitoring.
- Modality scheduling proposals and worklist prioritization under approved rules.
- Image completeness/technical QC flags, duplicate-study detection and report distribution.
- Critical-result acknowledgement and escalation.
- Structured report drafts or AI candidate findings only within a clinically validated, modality-specific intended use and human review.
- Recall/follow-up worklists for screening programs according to approved criteria.

### Human gates
- Patient/procedure/site verification and modality safety screening.
- Acquisition decisions and need to repeat study.
- Radiologist interpretation and final report.
- Critical-finding clinical action.
- Contrast/medication decisions and procedural consent.
- Mammography classification/recall decisions unless a separately approved and validated decision-support intended use has been established.

### Standards anchor
IHE Radiology Scheduled Workflow supports continuity from registration/order through scheduling, acquisition, storage and viewing. DICOM 2026 PS3.3/PS3.4/PS3.18 define information objects, service classes and web services. DICOMweb alone does not supply authorization/audit.

## 5. Pathology, cytology and molecular diagnostics

### Detailed process
Referral/order → specimen identity and collection → accession → grossing/partitioning → cassette/block/slide or assay preparation → stain/assay and QC → pathologist review → report/ancillary test → final validated report → result communication and material retention.

### Automation
- Barcode traceability at specimen, container, block, slide and aliquot level.
- Worklists for grossing, processing, staining, scanning, review and ancillary assays.
- Link pathology to surgery, imaging, lab and encounter references.
- Detect missing specimen/site/laterality, pending stains and unlinked reports.
- Draft synoptic report fields from validated data; pathologist signs.
- Archive slide/image/assay version and report amendment lineage.
- Manage block/slide inventory, storage location and retention/return tasks.

### Human gates
- Specimen adequacy, gross description, microscopic interpretation, diagnosis, margin/stage interpretation, molecular interpretation and report attestation.

## 6. Pharmacy and medication management

### Service boundary
Pharmacy operations may own formulary governance, inventory, receiving, dispensing, compounding and medication review. Clinical prescribing authority may remain in an EHR/HIS or an institution-defined prescribing domain. MEDFLOW must declare ownership per transaction and avoid dual-write.

### Medication lifecycle
1. Capture medication history from allowed sources.
2. Reconcile active/home/inpatient/held/discontinued medication discrepancies.
3. Receive an authorized medication order.
4. Validate required attributes, allergy/interaction/formulary restrictions and source context.
5. Route to pharmacist verification or clarification.
6. Allocate stock/lot and create pick/dispense/compounding tasks.
7. Perform required independent checks, preparation and release.
8. Match patient and product at handoff/administration.
9. Record administration or explicit omission/refusal/hold with responsible actor.
10. Monitor and capture adverse events and medication-related problems.
11. Reconcile again on transfer and discharge.
12. Track recalls, returns, expired/shortage stock and disposition.

### Automation
- Medication reconciliation candidate list and discrepancies.
- Unit/concentration normalization with controlled catalogues.
- Duplicate/allergy/interaction/high-risk alerts from validated, versioned knowledge bases.
- Stock availability, lot/expiry, FEFO, recall quarantine and replenishment proposal.
- Barcode verification and dispense/administration documentation.
- Pharmacist task routing and discharge reconciliation queues.
- Pharmacovigilance case draft, completeness and deadline tracking.

### Human gates
- Prescribing, dose/route/frequency selection, therapy change, high-risk medication verification, compounding release, controlled-drug accountability and clinical response to adverse events.
- System may not automatically discontinue, substitute or modify therapy solely from a model suggestion.

### Mexico regulation anchor
NOM-220-SSA1-2016 is listed as vigente in the official registry for pharmacovigilance. The registry and full text should be checked for current requirements before enabling reporting/submission. WHO medication safety in transitions supports structured reconciliation at admission, transfer and discharge.

## 7. Blood bank and transfusion medicine

### Chain-of-custody process
Request → requester authorization → patient/specimen identity → sample collection/label → pre-transfusion testing/compatibility → component selection/issue → storage and transport → bedside identity/component verification → administration and observation → reaction/incident capture → return/disposition → complete donor-to-recipient or component traceability.

### Automation
- Barcode and identifier association across sample, donor/unit/component, compatibility result, issue, administration and recipient.
- Temperature/storage monitoring, expiry and quarantine alerts.
- Compatibility and eligibility worklist support based on validated source information and lab-approved rules.
- Component inventory/reservation proposals and shortage alerts.
- Delivery/return and disposition documentation.
- Reaction report intake and haemovigilance task routing.
- Recall/trace-back queries and report export with provenance.

### Human gates
- Patient identity check and bedside verification.
- Compatibility testing validation and issue authorization.
- Transfusion decision/order, administration, reaction assessment and final clinical response.
- Component disposition and release by authorized personnel.

### Regulatory transition
- Until 2027-04-09, maintain the currently effective NOM-253-SSA1-2012 requirements.
- From 2027-04-10, apply NOM-253-SSA1-2025 as published 2026-10-12, subject to full text, transitory provisions and institutional legal review.
- Build effective-dated configuration; retain historical rule version for retrospective audit.

## 8. Sterile processing (CEyE)

**Lifecycle:** point-of-use identification/containment → transport → decontamination → inspection/assembly → packaging → sterilization cycle → physical/chemical/biological indicator evidence → qualified release → sterile storage → distribution → use → return/traceability.

Automation:
- Instrument/set, tray and device identifiers.
- Cycle records, sterilizer parameters, indicator results, load composition, operator and release state.
- Block release when required cycle/QC evidence is missing or failed.
- Recall all sets and procedures linked to a failed load.
- Track expiry/storage conditions and equipment maintenance.

Human gates: physical inspection, assembly judgement, load review, release decision and response to failed cycle. The system must not auto-release a load based solely on cycle completion if required indicator review is not evidenced.

## 9. Dialysis, respiratory and therapeutic procedure coordination

For hemodialysis, respiratory therapy and other equipment-intensive services:
- Schedule session/resource and verify device/water/room readiness.
- Capture pre/post session records and device data with unit, patient and timestamp provenance.
- Track maintenance, calibration, water quality where relevant, supplies and consumables.
- Escalate missed session, equipment downtime or abnormal device quality data to responsible staff.
- Clinical prescription, settings, adequacy interpretation and treatment changes remain with authorized clinicians.

## 10. Diagnostic/therapeutic domain acceptance

Before activation:
- validated test/procedure catalogue and codes;
- partner interface profile and source-authority map;
- patient/specimen/study positive identification;
- complete lifecycle states and corrected-result lineage;
- role-based technical/clinical validation;
- critical-result closed-loop communication;
- quality-control and equipment records;
- inventory/lot/expiry/recall support;
- downtime and reconciliation procedures;
- service-specific regulatory and accreditation review;
- integration, security, load and failure-injection evidence.
