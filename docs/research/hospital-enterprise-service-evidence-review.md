# MEDFLOW — Hospital Service Architecture Evidence Review and Mexico Regulatory Register

- **Research cut-off:** 2026-12-18
- **Status:** engineering evidence register; not legal opinion, clinical guideline or conformity assessment.
- **Scope:** enterprise hospital operations, automation, information systems, quality, patient safety and service integration.
- **Review requirement:** re-check official sources before each institutional deployment and on every regulation/standard change.

## 1. Architecture conclusions from evidence

### 1.1 Digital health is an enabler, not a substitute for a functioning institution

WHO's 2019 guideline evaluates digital interventions using benefits, harms, acceptability, feasibility, resource use and equity. It explicitly warns that digital health is not a substitute for a functioning health system. MEDFLOW must therefore model accountable people, roles, resources, referral capacity, exception pathways and offline operations—not merely digitize forms or introduce AI.  
Source: WHO, *Recommendations on digital interventions for health system strengthening*, 2019 — https://www.who.int/publications/i/item/9789241550505

### 1.2 The service model needs organization-wide quality governance

ISO 7101:2023 is a healthcare-organization quality-management standard. Its official ISO description highlights leadership, people-centred care, risk management, workforce/patient safety, documented processes and information, performance monitoring and continual improvement. This supports a shared institutional process/quality architecture across clinical and non-clinical services, rather than siloed department applications.  
Source: ISO 7101:2023 — https://www.iso.org/standard/81647.html

### 1.3 Patient safety must be embedded in workflows

WHO's Global Patient Safety Action Plan 2021–2030 provides a strategic framework for policy and point-of-care safety. MEDFLOW therefore needs safety event reporting, risk controls, feedback loops, explicit escalation, accountable action owners and learning systems. Automation cannot close a safety incident merely because a form was completed.  
Source: WHO, *Global Patient Safety Action Plan 2021–2030* — https://www.who.int/publications/i/item/9789240032705

### 1.4 Interoperability must be workflow-specific

- **HL7 FHIR R5 (5.0.0)** is the current published FHIR release listed in HL7's version directory at the research cut-off. HL7's directory identifies R6 as a development/ballot sequence, not a published normative release. Use the exact partner implementation guide and version; do not assume R6 ballot resources are production-stable.
- Candidate resources include Organization, Location, HealthcareService, PractitionerRole, Patient, Encounter, Appointment, Slot, ServiceRequest, Task, DiagnosticReport, Observation, MedicationRequest, MedicationAdministration, MedicationDispense, Provenance and AuditEvent.
- FHIR resources are exchange representations, not a complete internal hospital service registry or a substitute for local workflow definitions.
- IHE Laboratory Testing Workflow (LTW) covers orders, scheduling, processing, technical/clinical validation, result reporting and use by care providers.
- IHE Radiology Scheduled Workflow (SWF) connects registration, order, scheduling, acquisition, storage and viewing; it aims to keep patient and order data consistent and prevent missing studies and re-entry.
- DICOM 2026 publications define information objects, service classes and web services such as DICOMweb. DICOM PS3.18 explicitly leaves access control, authorization and auditing outside its scope; MEDFLOW must implement those controls separately using the applicable DICOM security and institutional design.

Sources:
- HL7 FHIR version directory — https://hl7.org/fhir/directory.html
- HL7 PractitionerRole — https://www.hl7.org/fhir/practitionerrole.html
- HL7 ServiceRequest — https://hl7.org/fhir/R5/servicerequest.html
- HL7 Provenance — https://hl7.org/fhir/R5/provenance.html
- IHE Laboratory Testing Workflow — https://wiki.ihe.net/index.php/Laboratory_Testing_Workflow
- IHE Scheduled Workflow — https://wiki.ihe.net/index.php/Scheduled_Workflow_Profile
- DICOM PS3.18 2026e — https://dicom.nema.org/Medical/dicom/current/output/html/part18.html
- DICOM PS3.4 2026d — https://dicom.nema.org/MEDICAL/DICOM/current/output/html/part04.html

### 1.5 Laboratory and terminology governance

- ISO 15189:2022 specifies quality and competence requirements for medical laboratories and is also applicable to point-of-care testing.
- WHO's Laboratory Quality Management System handbook provides a comprehensive management-to-bench-work reference based on ISO 15189 and CLSI GP26-A3.
- LOINC identifies laboratory/clinical observations and measurements; versioning and licence terms must be respected.
- SNOMED CT is a clinical terminology maintained by SNOMED International. It is not interchangeable with a billing or reporting classification.
- For Mexico, locally mandated catalogues, code sets and national information reporting requirements must be checked in current Secretaría de Salud/sector guidance. MEDFLOW must not hard-code US-only vocabularies as the Mexican institutional default.

Sources:
- ISO 15189:2022 — https://www.iso.org/standard/76677.html
- WHO Laboratory Quality Management System handbook — https://www.who.int/publications/i/item/9789241548274
- LOINC overview — https://docs.snomed.org/implementation-guides/loinc-implementation-guide/about-loinc/2.-what-is-loinc
- SNOMED CT glossary — https://docs.snomed.org/snomed-international-documents/snomed-ct-glossary/s/snomed-ct

### 1.6 Medication transitions and continuity

WHO identifies medication safety in transitions of care, polypharmacy and high-risk situations as priority areas. MEDFLOW should support medication reconciliation and discrepancy resolution at admission, transfer and discharge, with accountable pharmacist/clinician review. A medication list imported from a source is not automatically a reconciled or current medication list.  
Source: WHO, *Medication safety in transitions of care*, 2019 — https://www.who.int/publications/i/item/WHO-UHC-SDS-2019.9

### 1.7 Security and continuity are management systems

- ISO/IEC 27001:2022 is a requirements standard for establishing, implementing, maintaining and continually improving an information security management system.
- ISO 22301:2019 is a business-continuity management system standard for preparing for, responding to and recovering from disruptive incidents.
- These standards support governance and assurance programs; simply citing them does not establish conformity or certification.

Sources:
- ISO/IEC 27001:2022 — https://www.iso.org/standard/27001
- ISO 22301:2019 — https://www.iso.org/standard/75106.html

## 2. Mexico regulatory applicability register

**Important:** applicability depends on the institution type, legal entity, service offered, data purpose, facility and current law. The table is an engineering planning map, not a definitive applicability determination.

| Instrument | Verified status / effective date at 2026-12-18 | MEDFLOW domains affected | Engineering implications |
|---|---|---|---|
| NOM-004-SSA3-2012, expediente clínico | Official standards registry lists Vigente; published 2012-10-15 | Clinical record, documentation, signatures/attestations, archive, corrections, access | Versioned clinical documents, attributable authorship, revision/amendment history, controlled retrieval, confidentiality and retention workflow; institution/legal owner must validate each detail |
| NOM-024-SSA3-2012, health-record information systems and exchange | Registry lists Vigente; published 2012-11-30 | EHR/HIS, interoperability, data catalogues, exchanges | Versioned exchange mappings, confidentiality/security, source identity and implementation conformance; do not equate a FHIR endpoint with legal compliance |
| NOM-016-SSA3-2012, hospital infrastructure/equipment | Registry lists Vigente; published 2013-01-08 | Facilities, biomedical engineering, hospital commissioning | Institutional asset/facility requirements register, inspection and maintenance evidence, location/equipment commissioning |
| NOM-035-SSA3-2012, health information | Registry lists Vigente; published 2012-11-30 | Statistics, census, institutional reporting, data governance | Reproducible metric definitions, reporting periods, data quality and submission traceability |
| NOM-007-SSA2-2016, maternal, childbirth, puerperium and newborn care | Registry lists Vigente; published 2016-04-07 | Obstetrics, maternity, neonatal and newborn services | Institutional maternity/newborn workflow and evidence requirements must be configured against the complete official text and local protocols |
| NOM-006-SSA3-2011, anesthesiology | Registry lists Vigente; published 2012-03-23 | Anesthesia, perioperative, recovery | Preanesthetic, procedure, monitoring and recovery documentation workflows require clinical owner approval; no automated clinical attestation |
| NOM-220-SSA1-2016, pharmacovigilance | Registry lists Vigente; published 2017-07-19 | Pharmacy, medication safety, patient safety | Adverse-reaction intake, case workflow, follow-up, signal and reporting evidence; causality/clinical assessment remains accountable |
| NOM-017-SSA2-2012, epidemiological surveillance | Registry lists Vigente; published 2013-02-19 | UVEH, public health, epidemiology | Versioned case definitions and deadlines, provenance, notification and submission evidence |
| NOM-045-SSA-2026, infection-associated healthcare surveillance/prevention/control | Published in DOF on 2026-12-18; enters into force 180 days after publication, **2027-06-16**; supersedes NOM-045-SSA2-2005 when it enters into force | UVEH, infection prevention, microbiology, nursing, environmental cleaning, sterilization, laundry, facilities, food services, PROA | Build a versioned rule pack with future effective date. Preserve prior rule pack for periods before 2027-06-16. Model UVEH, RHOVE, SUIVE, SEVEIAAS, COVEPCIAAS and COA roles/workflows as applicable. New requirements include coordinated surveillance, prevention and control, environmental cleaning, device reprocessing, linen/laundry and antimicrobial optimization. |
| NOM-253-SSA1-2025, disposition of human blood and components for therapeutic purposes | Published in DOF on **2026-10-12**; official standards registry lists status Pendiente and entry into force **2027-04-10** | Blood bank, transfusion medicine, laboratory, surgery, emergency, ICU, pharmacy/logistics | Implement a future effective-dated rule pack and dual-regime transition: NOM-253-SSA1-2012 governs until new rule effective; NOM-253-SSA1-2025 applies from 2027-04-10. Model donor/component/specimen/product identity, testing, processing, issue, administration, adverse reaction and traceability. Review exact final text and transitory clauses before commissioning. |
| NOM-012-SSA3-2012, health research in humans | Registry lists Vigente; published 2013-01-04 | Research office, ethics committees, clinical trials, data/research | Protocol version, ethical approval, consent, amendments, deviations, safety reporting, study access and data-purpose segregation |
| LGPDPPSO (public-sector personal data law) | New law issued in DOF 2025-03-20; applies to obligated public-sector entities, subject to its current amendments/transitory provisions | Public hospital data controllers/processors, EHR, HR, analytics, research, security | Identify controller/processor roles, purposes/legal basis, data-subject rights, transfers, access logs, incident handling, retention and public-sector authority; counsel must confirm the operative text and jurisdiction |
| LFPDPPP (private-party personal data law) | New law issued in DOF 2025-03-20; applies to private parties, subject to its current amendments/transitory provisions | Private hospitals/providers and suppliers in applicable roles | Separate public/private compliance configuration; do not reuse public-sector legal workflow blindly |

### 2.1 NOM-045-SSA-2026: material update on the research date

The final standard was published on 18 December 2026. Its text references:
- UVEH: Hospital Epidemiological Surveillance Unit;
- RHOVE: Hospital Network for Epidemiological Surveillance;
- SUIVE: Unified Epidemiological Information System;
- SEVEIAAS: special surveillance system for healthcare-associated infections;
- COVEPCIAAS: committee for surveillance, prevention and control of IAAS;
- COA: committee for antimicrobial-use optimization / PROA.

It calls for surveillance, detection, notification, case follow-up and outbreak work, and cross-service coordination with clinical, nursing, laboratory, cleaning/disinfection, sterile processing, laundry, food, facilities and antimicrobial stewardship roles. It defines different surveillance modes, including active, passive, conventional and sentinel. It specifies immediate outbreak notification and, for sentinel units, update/report timelines. MEDFLOW must implement the effective official requirements from the full standard and complementary lineamientos—not extrapolate incomplete search snippets into clinical rules.

The standard enters into force 180 days after DOF publication. The official publication date is 2026-12-18; 180 days yields 2027-06-16. Confirm the date and any subsequent corrigenda before release.

Sources:
- DOF/SIDOF publication, 2026-12-18 — https://sidof.segob.gob.mx/notas/5808136
- Full NOM text — https://dof.gob.mx/website/normasOficiales/9599/SALUD/SALUD.html

### 2.2 NOM-253-SSA1-2025: upcoming blood-service rule

The official standards catalogue lists NOM-253-SSA1-2025 as published on 2026-10-12, currently pending entry into force until 2027-04-10. Therefore, at this research cut-off the existing NOM-253-SSA1-2012 remains relevant until the new standard's effective date. MEDFLOW must not implement a single timeless ruleset: each blood/transfusion workflow and report must resolve the applicable policy by service date and institutional transition plan.

Sources:
- Official standards entry — https://platiica.economia.gob.mx/normalizacion/nom-253-ssa1-2025/
- DOF final standard link from the official register — https://dof.gob.mx/nota_detalle.php?codigo=5800942&fecha=12/10/2026

## 3. Design requirements derived from the evidence

### 3.1 Effective-dated compliance engine

Create a compliance obligation registry with:
- instrument and exact edition/version;
- official source URL and captured document hash;
- jurisdiction, institution type, service and facility scope;
- publication date, effective-from and effective-to dates;
- transition, supersession and grandfathering rules;
- responsible institutional owner and legal reviewer;
- obligations, evidence types, workflow references and reporting deadlines;
- interpretation status (unreviewed, counsel-reviewed, institution-approved);
- source text/section reference and internal implementation mapping;
- next review date, change event and prior-version retention.

The registry may generate tasks, evidence requests and alerts. It must not automatically declare an institution compliant or replace legal interpretation.

### 3.2 Evidence-to-control traceability

For every regulatory requirement:
`official provision → interpreted obligation → institutional policy → capability → workflow step → evidence record → audit/metric → human owner`

A requirement without a control owner or evidence path is an open gap. A software control is not proof that the institution performed the physical/clinical activity.

### 3.3 Evidence levels

- **Level 1 — Normative/legal:** official DOF or regulator; effective date and applicable scope.
- **Level 2 — Standard/specification:** official ISO, HL7, DICOM, IHE, terminology authority.
- **Level 3 — Clinical/operational guideline:** WHO or recognized professional body, with population and date.
- **Level 4 — Empirical evaluation:** systematic review, pragmatic study, validation or benchmark.
- **Level 5 — Institutional policy:** locally approved rule, scope and accountable owner.

Do not promote a proposal, ballot, draft standard, abstract, vendor feature or generic best practice to binding legal obligation.

## 4. Research gaps requiring service-specific evidence reviews

The present review is a cross-enterprise foundation, not a complete systematic review for every specialty. These require dedicated follow-on reviews before clinical or regulated functions are implemented:

- emergency triage and resuscitation protocols;
- ICU/critical-care bundles and device safety;
- nursing observation, medication administration and handover;
- anesthesia, surgery, implant/device traceability and sterile processing;
- maternal/newborn and pediatric care;
- oncology, hemodialysis, infectious disease and other specialty workflows;
- diagnostic laboratory method validation, critical-result policy and POCT governance;
- radiology worklist/reporting, image quality and dose management;
- medication management, compounding, hazardous drugs and controlled medicines;
- transfusion medicine, compatibility and haemovigilance;
- infection prevention, antimicrobial stewardship and environmental cleaning;
- research ethics, clinical trial GCP, consent and secondary data use;
- public-sector procurement, finance, HR, archives and records retention;
- medical device software/AI intended-use classification and post-market monitoring where applicable.

## 5. Research limitations

This evidence review uses public official sources and standards summaries, not full paid standard texts. The public summaries support architecture direction but do not permit reproduction of normative requirements. Exact clauses, institution-specific applicability, clinical criteria and legal obligations must be verified from the licensed/full official text by qualified institutional owners and counsel. No compliance certificate, clinical guideline or deployment approval is inferred.


## 2.3 Additional Mexican service-specific instruments verified

The following entries broaden the regulatory applicability map. Status labels below reflect the official standards register/publication inspected on 2026-12-18; verify again before institutional commissioning.

| Instrument | Official status on 2026-12-18 | Service families | MEDFLOW design implication / limit |
|---|---|---|---|
| NOM-019-SSA3-2013 — nursing practice in the National Health System | Registry lists Vigente | Nursing and multidisciplinary care | Role/scope and nursing workflow design must be checked against the complete standard and institutional policies; the system cannot assign a professional scope merely from a job title. |
| NOM-027-SSA3-2013 — emergency services | Registry lists Vigente | Emergency medicine, urgent care and emergency service operations | Emergency intake, service operation, prioritization, evidence and continuity flows require emergency-owner review; do not encode clinical triage thresholds from a secondary summary. |
| NOM-025-SSA3-2013 — organization and operation of ICUs | Registry lists Vigente | Adult/pediatric/neonatal ICU, intermediate and critical care | ICU service/role/equipment and operating workflows require a local compliance map; automation may track readiness and evidence but not determine ICU admission/discharge or treatment. |
| NOM-003-SSA3-2010 — hemodialysis practice | Registry lists Vigente at the cut-off | Hemodialysis/dialysis services | Use as the current effective reference until superseded by a final instrument with an effective date; capture dialysis session, water/equipment maintenance and qualified staff evidence as required by institution policy. |
| PROY-NOM-018-SSA-2026 — practice of dialysis therapies | Public consultation project; PLATIICA lists consultation close **2026-12-29** | Peritoneal dialysis, hemodialysis and continuous renal replacement therapy | **Not a final NOM and not binding as a final standard at this cut-off.** Maintain a regulatory watch item. If finalized, re-map requirements and effective date. The published project describes minimum infrastructure, equipment, safety and personnel requirements. |
| NOM-087-SEMARNAT-SSA1-2002 — RPBI classification and handling | Registry lists Vigente | Waste/RPBI, laboratories, surgery, nursing, facilities | Add regulated waste classification, segregation/container, storage, collection, transport and disposition evidence; classification and physical segregation remain operational responsibilities. |
| NOM-251-SSA1-2009 — hygiene practices in food processing | Registry lists Vigente | Food service, kitchen, dietetics and supply | Link food production, receiving, storage, temperature/cleaning and traceability controls to approved food-safety procedures. Do not use dietary clinical orders as a substitute for food-production controls. |
| NOM-240-SSA1-2012 — technovigilance | Registry lists Vigente | Biomedical engineering, procurement, clinical services, patient safety | Support medical-device incident intake, device/product/lot linkage, corrective actions and reporting workflow. Do not infer that an equipment work order is a completed technovigilance case. |
| NOM-241-SSA1-2025 — good manufacturing practices for medical devices | Registry lists Vigente; effective **2025-11-30** | Device manufacturer/supplier qualification and regulated supply chain | This is a manufacturing-GMP instrument. Do not misapply it as a general hospital maintenance standard; use it as a supplier/device regulatory evidence input where applicable. |
| NOM-002-SSA3-2017 — organization and operation of radiotherapy services | Registry lists Vigente | Radiotherapy, oncology and medical physics | Radiotherapy service commissioning, equipment and workflow require dedicated radiation-safety/medical-physics policy mapping; no generic oncology pathway substitutes for radiotherapy requirements. |
| NOM-025-SSA2-2014 — comprehensive hospital psychiatric care services | Registry lists Vigente | Psychiatric inpatient services | Service governance, patient rights, record privacy and care workflows require specialist and legal review; restrict sensitive records and avoid automated diagnosis/containment decisions. |

Official register links:
- NOM-019-SSA3-2013 — https://platiica.economia.gob.mx/normalizacion/nom-019-ssa3-2013/
- NOM-027-SSA3-2013 — https://platiica.economia.gob.mx/normalizacion/NOM-027-SSA3-2013/
- NOM-025-SSA3-2013 — https://platiica.economia.gob.mx/normalizacion/nom-025-ssa3-2013/
- NOM-003-SSA3-2010 — https://platiica.economia.gob.mx/normalizacion/nom-003-ssa3-2010/
- PROY-NOM-018-SSA-2026 — https://dof.gob.mx/website/normasOficiales/9585/salud/salud.html and https://platiica.economia.gob.mx/proyectos-de-nom/
- NOM-087-SEMARNAT-SSA1-2002 — https://platiica.economia.gob.mx/normalizacion/NOM-087-SEMARNAT-SSA1-2002/
- NOM-251-SSA1-2009 — https://platiica.economia.gob.mx/normalizacion/nom-251-ssa1-2009/
- NOM-240-SSA1-2012 — https://platiica.economia.gob.mx/normalizacion/nom-240-ssa1-2012/
- NOM-241-SSA1-2025 — https://platiica.economia.gob.mx/normalizacion/nom-241-ssa1-2025/
- NOM-002-SSA3-2017 — https://platiica.economia.gob.mx/normalizacion/nom-002-ssa3-2017/
- NOM-025-SSA2-2014 — https://platiica.economia.gob.mx/normalizacion/nom-025-ssa2-2014/

### 2.4 Regulatory watch items and temporal logic

1. **NOM-045-SSA-2026**: publication 2026-12-18; effective 180 days after publication (2027-06-16). NOM-045-SSA2-2005 is superseded when the new NOM enters into force. Keep both temporal versions for historical audit and activate the 2026 version by effective date only after full institutional implementation review.
2. **NOM-253-SSA1-2025**: publication 2026-10-12; effective 2027-04-10. Maintain the prior effective ruleset through 2027-04-09 and the 2025 ruleset from 2027-04-10, subject to transitory provisions and counsel review.
3. **PROY-NOM-018-SSA-2026**: consultation project, not a final rule at the research cut-off; consultation close listed as 2026-12-29. Track comments, final publication, amendments and effective date before changing dialysis-service production workflows.
4. **NOM-241-SSA1-2025**: effective since 2025-11-30. Its scope is medical-device manufacturing good practices. Do not conflate manufacturer obligations with hospital biomedical maintenance/technovigilance responsibilities.

The compliance engine must use `valid_from`, `valid_to`, `published_at`, `supersedes`, `transition_rule_ref`, institution/facility scope and the service date. Never retroactively apply a future rule to a past clinical event without an explicit legal basis. Every release must preserve the exact rule version used for a workflow decision.
