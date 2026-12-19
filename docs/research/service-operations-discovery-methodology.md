# MEDFLOW — Research Methodology for Service-by-Service Work Discovery

**Cut-off:** 2026-12-18 · **Status:** research protocol for institutional validation · **Applies to:** all 155 registered service codes.

## 1. Research question

For each service, what work is actually performed by people, software, devices and partner organizations; what work is required by law, standards and approved institutional policy; what records and formats are created or consumed; and which tasks can safely be removed, standardized, digitized or automated?

This is not answered by a software feature list, an organization chart, a generic hospital workflow, a vendor requirements document or an SOP alone.

## 2. Evidence-based method

### 2.1 Workflow as a socio-technical work system

AHRQ defines workflow as physical and mental tasks performed by different people across work environments and organizations. The unit of analysis therefore includes cognition, physical work, handoffs, coordination, communication and the activity before/after a patient encounter—not only clicks in an EHR.

AHRQ's health IT workflow toolkit recommends using multiple methods, including interviews, checklists, flowcharts, observation and usability evaluation, and assessing workflows before selecting/implementing technology and after deployment. Its examples include job-task diaries, role/task checklists, workflow diagrams, interviews, observation, workload-profile techniques, verbal-protocol analysis and time-and-motion studies. It warns that workflows vary even within one clinic and that those variations can affect data quality and interventions.

The SEIPS work-system and patient-safety model is a relevant human-factors lens: people, tasks, tools/technology, organization and environment interact to shape processes and outcomes. MEDFLOW therefore records people/roles, task demand, technologies, physical environment, service organization and safety outcomes together.

Sources:
- AHRQ, Workflow Assessment for Health IT Toolkit — https://digital.ahrq.gov/health-it-tools-and-resources/evaluation-resources/workflow-assessment-health-it-toolkit
- AHRQ, What is workflow? — https://digital.ahrq.gov/health-it-tools-and-resources/evaluation-resources/workflow-assessment-health-it-toolkit/workflow
- AHRQ, All workflow tools — https://digital.ahrq.gov/health-it-tools-and-resources/evaluation-resources/workflow-assessment-health-it-toolkit/all-workflow-tools
- AHRQ, Checklists — https://digital.ahrq.gov/health-it-tools-and-resources/evaluation-resources/workflow-assessment-health-it-toolkit/examples/checklists
- AHRQ, Data collection tools — https://digital.ahrq.gov/health-it-tools-and-resources/evaluation-resources/workflow-assessment-health-it-toolkit/all-workflow-tools/data?page=1
- AHRQ, Health IT Advisor Handbook, workflow analysis — https://www.ahrq.gov/sites/default/files/wysiwyg/ncepcr/tools/healthit-advisor-handbook.pdf
- Carayon et al., SEIPS 2.0: a human factors framework for studying and improving the work of healthcare professionals and patients — https://pubmed.ncbi.nlm.nih.gov/24088063/

### 2.2 Digital health is evaluated, not assumed beneficial

The WHO 2019 guideline evaluates digital interventions against benefits, harms, acceptability, feasibility, resource requirements and equity. It explicitly notes that digital health is not a substitute for a functioning health system. The MEDFLOW discovery dossier must therefore document available staff, skills, physical capacity, equipment, local connectivity, patient accessibility and manual fallback—not assume that automation creates missing capacity.

Source: WHO, *Recommendations on digital interventions for health system strengthening* (2019) — https://www.who.int/publications/i/item/9789241550505

### 2.3 Quality and documented information

ISO 7101:2023 provides an organization-wide healthcare quality-management anchor, including leadership, people-centred care, risk, patient/workforce safety, documented processes/information, performance measurement and continual improvement. MEDFLOW uses controlled document identifiers, format, media, review/approval, change control and protected retrieval as design requirements. This does not claim certification or conformity.

Source: ISO 7101:2023 — https://www.iso.org/standard/81647.html

### 2.5 Organizational risk analysis

ISO 31000:2018 provides general principles and guidelines for identifying, analyzing, evaluating, treating, monitoring and communicating organizational risk. It is a risk-management framework, not a clinical hazard analysis method by itself. MEDFLOW's service dossier should link a service-level risk register to clinical safety/human factors analysis where applicable, and use the institution's approved risk scoring and acceptance authority.

Source: ISO 31000:2018 — https://www.iso.org/standard/31000

### 2.4 Process and decision representation

BPMN 2.0.2 is used as the common notation for process discovery and stakeholder review where it fits. It distinguishes manual tasks, user/service tasks, business-rule tasks, events, gateways, pools/lanes and message flows. BPMN diagrams are a communication/modeling layer; MEDFLOW's versioned JSON process contracts are the implementation contract. A picture is not executable workflow code by itself. Use Decision Model and Notation (DMN) 1.5 alongside BPMN when the process contains a non-trivial decision: BPMN locates the decision task in the workflow, while DMN defines the inputs, decision requirements, decision table, hit policy and outputs. This avoids burying policy logic in code or duplicating rules across user interfaces and workers.

Sources:
- OMG DMN overview — https://www.omg.org/dmn/index.htm
- OMG DMN 1.5 specification — https://www.omg.org/spec/DMN/1.5/

Sources:
- OMG BPMN overview — https://www.omg.org/bpmn/
- OMG BPMN 2.0.2 specification — https://www.omg.org/spec/BPMN/2.0.2/

## 3. Research package for each service

Each of the 155 service work packages must produce the following artifacts:

1. Service charter and boundary.
2. Current-state process inventory (all process entry/exit routes).
3. Atomic activity/task inventory with work modes.
4. Work-as-done observation and interview evidence.
5. Manual/digital/physical artefact inventory.
6. Form/document/record field specifications.
7. Data dictionary and source-authority map.
8. Role, credential, delegation and separation-of-duty matrix.
9. Resource/capacity and physical environment inventory.
10. Rules/decision tables with source and effective date.
11. Exception, downtime, surge and recovery runbooks.
12. Partner/system/device interface inventory.
13. Risk/hazard and privacy/security assessment.
14. Manual baseline, workload and KPI definitions.
15. Target-state process and automation assessment.
16. Test cases and institutional acceptance evidence.

The service package schema prevents a service from being activated before these areas are approved or evidenced as not applicable.

## 4. Field discovery protocol

### Step 1 — Establish scope and ownership
- Interview the institutional service owner and process owners.
- Verify organizational boundaries, locations, hours, population/resources served and services upstream/downstream.
- Identify professional/technical/administrative roles, credential authority, contractors and external partners.
- Agree what is in scope, out of scope and potentially outsourced.

### Step 2 — Enumerate processes
- Obtain SOPs, checklists, blank forms, reports, system manuals, training material, job aids, public service catalogues and relevant contracts.
- Review the relevant service/workflow catalogues already in MEDFLOW.
- Start with trigger and terminal outcomes; include cancelled, rejected, redirected, incomplete and emergency paths.
- Use BPMN swimlanes or state machines to make ownership and cross-service handoffs explicit.

### Step 3 — Observe tasks and microtasks
Use risk-based observation:
- routine and high-volume work;
- day/evening/night shifts where service operates;
- weekday/weekend/holiday where meaningful;
- high-acuity/surge and low-volume conditions;
- normal operations and downtime/fallback/recovery;
- each location or modality that changes the workflow;
- every role that performs, checks, approves or receives work.

Observe the activity in context rather than asking only what the SOP says. Capture the exact task sequence, information source, system/paper tool, physical movement, cognitive judgement, communication, wait, interruption, rework and output. Record variation rather than averaging it away.

Do not use one fixed sample count for all services. A low-volume, high-risk transfusion step and a high-volume appointment reminder require different evidence strategies. The service owner and safety/quality reviewer agree an observation plan with enough coverage to understand variability and exceptions. Record the sampling rationale and unobserved conditions.

### Step 4 — Interview and triangulate
Interview performer, reviewer, supervisor, receiving service and, where appropriate, patient/family representatives. Compare stated work with direct observation, blank artefacts, system logs and incident evidence.

For higher-risk decisions, require multiple independent evidence sources before approving a future-state rule. A single interview or an unverified screenshot is not enough to establish a normative rule.

### Step 5 — Inventory every format and channel
Capture blank/synthetic versions of paper and digital forms, spreadsheets, printed lists, logs, labels, messages, phone scripts, reports and external submission templates. Identify hidden systems and manual transfer between systems. Record owner, purpose, version, data fields, source authority, retention, signature, approval and downstream use.

Never copy identifiable patient data into the discovery repository. AHRQ advises that workflow field notes and materials can be used while protecting PHI; MEDFLOW defaults to no raw PHI, audio, video, screenshots or recordings in the general operations dossier.

### Step 6 — Measure baseline
For each activity or workflow measure, where safe and useful:
- volume and denominator;
- elapsed time and active human time separately;
- waiting/queue time;
- frequency and seasonality;
- rework, corrections and duplicate entry;
- incomplete/missing data;
- exception and escalation rate;
- handoff acceptance and overdue tasks;
- interruptions and workload distribution.

Use event timestamps where trustworthy, direct time sampling where necessary, and staff estimates only when clearly labeled as estimates. Do not treat software timestamps as proof of human labor or clinical completion.

### Step 7 — Reconcile work as done and work as prescribed
Map each material difference to one of:
- approved variation;
- policy gap;
- unsafe workaround;
- obsolete or duplicate task;
- missing capacity/resource;
- missing training/credential;
- technology limitation;
- partner dependency;
- regulatory/clinical interpretation pending.

Assign an accountable owner and status. Do not turn a workaround into an official rule solely because it is common.

### Step 8 — Design and test the target state
For every activity identify:
- remove, simplify, standardize, digitize, automate, assist/draft, or retain human/physical performance;
- automation authority class and exact allowed command;
- required human gate and separation-of-duty;
- source authority/freshness;
- failure, rollback, exception and manual fallback;
- benefit hypothesis and balancing measure;
- positive, negative, boundary, exception, downtime, security and adversarial tests.

## 5. Sampling and evidence sufficiency

Evidence sufficiency is risk-based, not a count of documents.

| Risk/variability | Discovery expectation |
|---|---|
| Routine, low-risk, stable administrative activity | Direct/remote observation plus role interview and artefact/log cross-check as applicable |
| Multiple shifts, locations or handoffs | Sample each material variation and capture its process difference |
| Clinical decision, safety interlock or physical release | Include accountable professional, relevant guideline/NOM, hazards, exception cases and independent verification |
| High-risk/low-frequency event | Tabletop/simulation, incident/near-miss review and expert validation in addition to routine observation |
| External partner dependency | Both sides of the handoff, partner conformance docs, acknowledgement, outage and reconciliation |
| Service not currently offered | Record unavailable/not provided with owner evidence; do not fabricate a current workflow |

## 6. Document and rule research method

### 6.1 Primary sources first
For Mexico, start with Diario Oficial de la Federación and PLATIICA/official standards register. For technical standards use official ISO, HL7, DICOM, IHE and terminology-authority sources. For clinical evidence, use authoritative professional bodies, WHO and peer-reviewed systematic reviews/guidelines. Capture exact edition, publication/effective date, jurisdiction and version.

### 6.2 Source strength and applicability
- Legal/NOM status is not inferred from a paper or a vendor.
- A NOM is mapped to service scope only after the full text, current official status, institution type and actual activities are reviewed.
- A standard's existence does not prove applicability, conformance or certification.
- A guideline is not automatically law.
- A draft/proposed standard is only a watch item until final publication/effective date.
- A source provision may support several controls; each control still needs a local owner, implementation, evidence and test.

### 6.3 Rule extraction
For every candidate rule:
1. Capture exact source, version, clause and quotation/reference.
2. Classify authority level and applicability (institution, facility, service, date, event).
3. Obtain clinical/professional/legal/quality interpretation as needed.
4. Translate to a bounded condition/decision/action in the rule schema.
5. Declare all referenced data fields and source authority.
6. Define fail-safe and emergency route.
7. Generate positive/negative/boundary/exception/downtime/security tests.
8. Obtain independent approvals.
9. Activate only from the approved effective date and retain the prior version.

## 7. Mexico regulatory and interoperability anchors for discovery

These are starting anchors, not a complete legal applicability assessment.

| Service / topic | Official instrument / source | Discovery questions |
|---|---|---|
| Clinical record/documentation | NOM-004-SSA3-2012 | Which records, entries, corrections, signatures, retention and access rules apply? |
| Health information systems/interchange | NOM-024-SSA3-2012 | Which electronic records, exchange, identity and confidentiality controls apply? |
| Health information/statistics | NOM-035-SSA3-2012 | Which data definitions, reporting outputs and responsible roles apply? |
| Emergency service | NOM-027-SSA3-2013 | Which service scope, staffing, triage, operating and evidence requirements apply? |
| Nursing | NOM-019-SSA3-2013 | Which nursing activities, levels of responsibility and professional scopes apply? |
| ICU | NOM-025-SSA3-2013 | Which physical, equipment, staffing, organization and operating requirements apply? |
| Clinical laboratory | NOM-007-SSA3-2011 | Which staffing, quality, methods, records, validation and reporting requirements apply? |
| Laboratory competence | ISO 15189:2022 | Which quality and competence processes are relevant, including POCT? |
| Prehospital care | NOM-034-SSA3-2013 | Which dispatch, vehicle, crew, handoff and record activities apply? |
| Ambulance/prehospital workflows | NOM-034-SSA3-2013 | How do scene, transport, receiving service and transfer responsibility connect? |
| Anesthesiology | NOM-006-SSA3-2011 | Which preanesthetic, equipment, record, monitoring and recovery controls apply? |
| Maternal/newborn | NOM-007-SSA2-2016 | Which maternity/newborn processes, records and follow-up controls apply? |
| Hemodialysis | NOM-003-SSA3-2010, listed vigente at research cut-off | Verify current text/status and monitor PROY-NOM-018-SSA-2026 before implementing a future ruleset. |
| Dialysis therapies | PROY-NOM-018-SSA-2026 | The proposal covers peritoneal dialysis, hemodialysis and continuous renal replacement therapy; consultation is not final law. |
| Blood and components | NOM-253-SSA1-2012 until the replacement takes effect; NOM-253-SSA1-2025 published with future effective date | Map donor/unit/component, testing, storage, issue, bedside verification, reaction and traceability against both effective periods. |
| Pharmacovigilance | NOM-220-SSA1-2016 | Which intake, assessment, reporting, follow-up and evidence steps apply? |
| Epidemiological surveillance | NOM-017-SSA2-2012 | Which case definitions, notifications, roles and time requirements apply? |
| Healthcare-associated infections | NOM-045-SSA-2026 | New standard published 2026-12-18; effective 2027-06-16. Map by effective date and institution scope. |
| Hospital infrastructure/equipment | NOM-016-SSA3-2012 | Which facility, room, equipment and commissioning records apply? |
| RPBI | NOM-087-SEMARNAT-SSA1-2002 | Which separation, storage, transport, manifest and custody activities apply? |
| Food processing/hospital kitchens | NOM-251-SSA1-2009 | Which receiving, storage, preparation, temperature, hygiene and traceability controls apply? |
| Technovigilance | NOM-240-SSA1-2012 | Which device-event intake, evaluation, notification and corrective action activities apply? |
| Radiotherapy | NOM-002-SSA3-2017 | Which service, radiation-safety, physics, equipment QA and treatment records apply? |
| Psychiatric hospital services | NOM-025-SSA2-2014 | Which patient-rights, confidentiality, admission, care and discharge controls apply? |
| Human research | NOM-012-SSA3-2012 | Which protocol, ethics, consent, amendment, deviation and safety processes apply? |
| Public-sector data protection | LGPDPPSO, DOF decree 2025-03-20 | Identify obligated entity, purpose, lawful basis, notices, transfers, rights and security/incident workflow. |
| Private-sector data protection | LFPDPPP, DOF decree 2025-03-20 | Determine private controller/processor roles and obligations separately from public-sector logic. |

### 7.1 Exact official references
- NOM-004-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/
- NOM-024-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
- NOM-035-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-035-ssa3-2012/
- NOM-027-SSA3-2013 — https://platiica.economia.gob.mx/normalizacion/nom-027-ssa3-2013/
- NOM-019-SSA3-2013 — https://platiica.economia.gob.mx/normalizacion/nom-019-ssa3-2013/
- NOM-025-SSA3-2013 (ICU) — https://platiica.economia.gob.mx/normalizacion/nom-025-ssa3-2013/
- NOM-007-SSA3-2011 (laboratory) — https://platiica.economia.gob.mx/normalizacion/nom-007-ssa3-2011/
- NOM-034-SSA3-2013 — https://platiica.economia.gob.mx/normalizacion/nom-034-ssa3-2013/
- NOM-006-SSA3-2011 — https://platiica.economia.gob.mx/normalizacion/nom-006-ssa3-2011/
- NOM-007-SSA2-2016 — https://platiica.economia.gob.mx/normalizacion/nom-007-ssa2-2016/
- NOM-003-SSA3-2010 — https://platiica.economia.gob.mx/normalizacion/nom-003-ssa3-2010/
- PROY-NOM-018-SSA-2026 — https://dof.gob.mx/website/normasOficiales/9585/salud/salud.html
- NOM-253-SSA1-2012 — https://platiica.economia.gob.mx/normalizacion/nom-253-ssa1-2012/
- NOM-253-SSA1-2025 — https://platiica.economia.gob.mx/normalizacion/nom-253-ssa1-2025/
- NOM-220-SSA1-2016 — https://platiica.economia.gob.mx/normalizacion/nom-220-ssa1-2016/
- NOM-017-SSA2-2012 — https://platiica.economia.gob.mx/normalizacion/nom-017-ssa2-2012/
- NOM-045-SSA-2026 — https://sidof.segob.gob.mx/notas/5808136
- NOM-016-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-016-ssa3-2012/
- NOM-087-SEMARNAT-SSA1-2002 — https://platiica.economia.gob.mx/normalizacion/NOM-087-SEMARNAT-SSA1-2002/
- NOM-251-SSA1-2009 — https://platiica.economia.gob.mx/normalizacion/nom-251-ssa1-2009/
- NOM-240-SSA1-2012 — https://platiica.economia.gob.mx/normalizacion/nom-240-ssa1-2012/
- NOM-002-SSA3-2017 — https://platiica.economia.gob.mx/normalizacion/nom-002-ssa3-2017/
- NOM-025-SSA2-2014 (psychiatric hospital care; distinct from NOM-025-SSA3-2013 ICU) — https://platiica.economia.gob.mx/normalizacion/nom-025-ssa2-2014/
- NOM-012-SSA3-2012 — https://platiica.economia.gob.mx/normalizacion/nom-012-ssa3-2012/
- DOF public-sector/private-sector data laws (2025-03-20) — https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025

## 8. Important future-effective rules

- **NOM-045-SSA-2026:** DOF publication 2026-12-18; the standard's transitory provision sets entry into force 180 days after publication, calculated as 2027-06-16. Keep the prior version for historical records and use an effective-dated control package.
- **NOM-253-SSA1-2025:** PLATIICA lists publication 2026-10-12 and entry into force 2027-04-10. Continue the previous effective ruleset until the future effective date; confirm full transitory text and any updates before deployment.
- **PROY-NOM-018-SSA-2026:** public consultation notice published in DOF on 2026-10-30. PLATIICA lists consultation closing 2026-12-29. It is a project, not a final NOM. Its proposed scope covers peritoneal dialysis, hemodialysis and continuous renal replacement therapy; it proposes that a future final standard replace NOM-003-SSA3-2010 after its own effective date. Do not treat its draft provisions as binding until final publication and applicability review.

Sources:
- NOM-045 DOF — https://sidof.segob.gob.mx/notas/5808136
- NOM-253-SSA1-2025 official register — https://platiica.economia.gob.mx/normalizacion/nom-253-ssa1-2025/
- PROY-NOM-018 notice — https://sidof.segob.gob.mx/notas/5802610
- PROY-NOM-018 project and deadline — https://platiica.economia.gob.mx/proyectos-de-nom/

## 9. Implementation and acceptance

The discovery deliverable is a versioned service dossier, not a slide deck. Each artifact is validated against JSON Schema and cross-reference rules. The package cannot be activated if:
- an activity belongs to another service;
- a form/rule/workflow/source/role reference is missing;
- a rule uses a field not in the declared data dictionary;
- process transitions reference undeclared states;
- a form or rule contains undeclared fields/actions;
- a role approval or separation-of-duty requirement is missing;
- work-as-done evidence is absent;
- a required discovery domain remains open;
- high/critical risks remain unmitigated/unaccepted;
- tests, policy approvals or institutional activation sign-offs are missing.

Contract validation is necessary but not sufficient. Independent service-owner review, clinical/professional sign-off, legal applicability review and institutional commissioning remain mandatory.

## 10. Limitations

This is a research method and coverage plan, not proof that all activities in any real hospital have already been observed. The 155 registered services are a product discovery backlog. The exact activity count, forms, local systems, operational rules, staffing and exceptions must be collected at each institution. The methodology makes unobserved work visible as an explicit gap instead of filling it with invented detail.


## 11. Formal modeling formats

- **BPMN 2.0.2** for process flow and role/service handoffs.
- **DMN 1.5** for decision requirements and constrained decision tables.
- **JSON Schema 2020-12** for service, activity, forms, observations, role matrices, rules, evidence, dossiers and discovery packages.
- **FHIR resources/profiles** only for supported external clinical/administrative data exchange, not to replace local process ownership.
- **Institution-approved form/PDF/print templates** for paper fallback and legally required records; each printout carries a document ID/version/effective date where required.

The corresponding decision-table contract is `contracts/service-operations/v1/decision-table.schema.json`; a synthetic, unapproved example is attached to the PAT.REG dossier. The contract is deliberately not an executable rule engine.
