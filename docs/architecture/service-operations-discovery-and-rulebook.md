# MEDFLOW — Service Operations Discovery, Documentation and Strict Rulebook

- **Document ID:** MEDFLOW-SODR-001
- **Version:** 1.0.0-draft
- **Research cut-off:** 2026-12-18
- **Scope:** every registered hospital service, clinical and non-clinical.
- **Status:** engineering methodology and governance contract; not an institutional policy until adopted.
- **Related contracts:** `contracts/service-operations/v1/`
- **Registry:** `config/service-operations/service-register.v1.json`
- **Validator:** `src/service-operations/validator.js`
- **Evidence:** `docs/research/service-operations-discovery-methodology.md`, `docs/research/service-by-service-research-coverage.v1.yaml`

## 1. Why this system exists

MEDFLOW must not automate a department based on an assumed workflow, a generic hospital checklist, a vendor demo, or a process diagram created without observing work.

Each service must be studied at activity level. A valid activity inventory includes work that is:
- digital and paper-based;
- performed in an application, EHR/HIS, ERP, LIS/RIS/PACS, spreadsheet, shared file, local database or external portal;
- communicated by phone, radio, email, secure messaging, face-to-face exchange or paper routing;
- physical, including moving people, samples, equipment, documents, stock, linen, food and waste;
- cognitive, including review, interpretation, prioritization, reconciliation, judgement, exception handling and deciding that information is insufficient;
- administrative, including registration, scheduling, permissions, reporting, procurement, payroll, approvals, filing, archiving and follow-up;
- hidden in waiting, re-entry, interruptions, workarounds, duplicated logs, shift handover and unrecorded coordination.

A digital system does not make a process automated. A spreadsheet is digital but often manually operated. A physical intervention is not replaced by an electronic checkbox. A worker does not inherit the authority of the staff member it supports.

## 2. Fundamental distinction: work as done vs work as prescribed

Every service maintains two related but separate representations:

### 2.1 Work as done (observed current state)
What actually happens in the institution:
- who initiates, performs, reviews, approves, receives and closes each activity;
- the sequence of microtasks and decisions;
- every source and artefact used;
- all systems, paper forms, spreadsheets, communication channels and physical tools;
- where information is re-entered, copied, corrected, checked, interpreted or reconciled;
- waiting, queues, interruptions, delays, rework and workarounds;
- variation by shift, weekday/weekend, volume, acuity, staffing, location, downtime and partner availability;
- exceptions, near misses and informal escalation routes.

Evidence may come from direct observation, shadowing, interviews, focus groups, record/form sampling, system logs, incident review, time-motion sampling and workflow workshops. A statement from an SOP is not proof that staff use that process.

### 2.2 Work as prescribed (normative / approved state)
What should happen:
- laws and Mexican NOMs applicable to the institution, service, location and event date;
- technical standards and interoperability profiles;
- official clinical/professional guidelines;
- institution-approved policies and procedures;
- manufacturer instructions and validated device procedures;
- partner contracts and service-level commitments;
- approved internal delegation, credential and authority matrices.

The two maps are reconciled in a gap register. A gap may represent safe local adaptation, obsolete paperwork, noncompliance, missing capacity, undocumented practice, policy conflict or a proposed improvement. It must not be silently normalized as a product rule.

## 3. Scope model and levels of decomposition

Use the following hierarchy:

`Institution → Facility → Organizational unit → Service offering → Capability → Process → Subprocess → Activity → Atomic task → Data/record/evidence`

A process may span many services. A service may execute many processes. Neither is necessarily a microservice or a software deployable.

### 3.1 Atomic activity rule
An activity is sufficiently decomposed when it has one identifiable actor or execution identity, one trigger, a coherent action, explicit inputs, one or more outputs, and a measurable completion condition. Split a task when:
- actor or authority changes;
- a new approval or attestation is required;
- ownership or source authority changes;
- there is a meaningful state transition;
- a physical action or cognitive decision differs;
- failure/exception handling differs;
- data is recorded in a distinct form or system.

Do not split keystrokes into noise. Do not bundle several approvals, physical procedures or cognitive decisions into one opaque task. Record the granularity decision and rationale.

## 4. Required discovery dimensions for every service

The service cannot be considered discovered until each dimension is approved or explicitly marked not applicable with evidence.

1. Service mandate, scope and exclusions.
2. All roles, responsibilities, credentials, privileges and delegations.
3. End-to-end process inventory from intake through closure and follow-up.
4. Work-as-done observations and representative variation.
5. Manual and digital work artefacts: forms, logs, notebooks, spreadsheets, email/messaging patterns, printouts, labels, tickets, checklists and unofficial workarounds.
6. Data dictionary, identifiers, terminology, units, source authority, freshness and data classification.
7. Forms, documents, records, report and signature requirements.
8. Rules, policy sources, legal applicability, effective dates, approval and test cases.
9. Exception, downtime, surge, fallback, recovery and post-outage reconciliation.
10. Automation eligibility, human gates, hazards, equity and usability.
11. Workload baseline and service KPIs, including balancing measures.
12. Security, privacy, confidentiality, consent/purpose, retention, archive and legal hold.
13. External systems, devices, suppliers, public authorities and integration dependencies.
14. Contract, workflow, integration, security, failure-injection and institutional acceptance evidence.

A status of `unknown`, `not observed` or `not measured` is legitimate. It is never equivalent to zero, false, not applicable or completed.

## 5. Work-mode taxonomy

Every activity must record one or more actual work modes:

| Code | Meaning | Examples to investigate |
|---|---|---|
| `manual_paper` | Human work using paper | Forms, notes, signatures, labels, registers, logs, printed lists |
| `manual_digital_entry` | Human transcription into digital fields | EHR screens, portal forms, ERP, LIS/RIS, spreadsheets |
| `manual_physical` | Human physical action | Move patient/specimen/stock/equipment, cleaning, checking, positioning |
| `manual_cognitive` | Human thinking or judgement | Review, prioritization, interpretation, reconciliation, exception decision |
| `manual_communication` | Human-to-human coordination | Phone, radio, verbal request, email, secure messaging, handover |
| `digital_system` | Human-operated software workflow | Queues, data entry, review, approvals, reports |
| `automated_system` | Software-initiated deterministic action | Timers, routing, validation, report generation, projections |
| `device_generated` | Measurement or status produced by device | Analyzer, monitor, modality, sensor, sterilizer, equipment telemetry |
| `hybrid` | Multiple modes inseparable in the activity | Bedside measurement plus software capture and handoff |

A service-level inventory must inspect, at minimum, the following *possible* channels: paper, phone/radio, email, messaging, spreadsheet/shared file, departmental application, hospital application, external portal, device interface, physical log/board, shared drive and manual interdepartmental transfer. A channel is marked not applicable only after discovery.

## 6. Universal activity catalogue: minimum things to look for

The list below is an observation prompt, not an assertion that every service performs every task.

### 6.1 Opening, readiness and shift work
- login, identity/session checks, shift start and assignment;
- roster/coverage confirmation, on-call lookup and credential/privilege check;
- opening/closing room, station, equipment, instrument, cash/stock or archive;
- printer, scanner, label, device, network, temperature, power, gas and supply readiness;
- review pending work from prior shift; handover, acknowledgment and task reassignment;
- service suspension, surge readiness and after-hours coverage.

### 6.2 Intake, demand and registration
- receive walk-in, referral, call, order, request, specimen, delivery, incident or alert;
- identify requester, patient, encounter, object, resource, location, urgency and purpose;
- validate identity, eligibility, authority, completeness and duplicate request;
- create a ticket, case, accession, encounter, requisition, work order or paper register;
- request missing data, obtain clarification, record refusal or exception;
- tell requester/patient/family what happens next.

### 6.3 Search, retrieve and reconcile
- query current and historical records;
- compare multiple sources and versions;
- verify identifiers, units, timestamps, laterality, location, status, validity and source;
- detect duplicate or conflicting data;
- locate paper record, image, report, sample, equipment, contract or stock;
- call another department or external organization to verify;
- record why a conflict was accepted, rejected or left unresolved.

### 6.4 Planning, queueing and scheduling
- classify request, set priority from an approved policy, and route;
- check workforce, room, bed, equipment, stock, vehicle, modality and opening hours;
- allocate slot, queue place, resource, person or batch;
- rebook, cancel, waitlist, substitute, defer or escalate;
- communicate delays and monitor overdue work;
- update visible boards and downstream departments.

### 6.5 Execute the service
- prepare room/equipment/materials;
- check identity, consent, safety, equipment, environment and readiness;
- perform professional, technical, administrative or physical activity;
- capture observation, measurement, product, quantity, time, operator and result;
- consult, review, interpret, approve, reject, release or hold;
- record the actual intervention/action, not merely an intention or order;
- collect, process, label, transport, store, dispense, issue, deliver or dispose;
- clean, decontaminate, inspect, repair, calibrate or return equipment to service.

### 6.6 Documentation and artefacts
- fill a form, note, checklist, report, log, register, label or certificate;
- dictate, transcribe, copy-forward, summarize or reconstruct content;
- print, scan, sign, stamp, attach, index, file, archive or retrieve;
- correct an entry, addendum, amendment, void, version or reconcile a discrepancy;
- chase an unsigned, incomplete, illegible, missing or delayed document;
- ensure a form is linked to the correct patient, encounter, request, sample, device, batch or asset.

### 6.7 Communication and handoff
- phone/email/message to requester, patient/family, supervisor or partner;
- receive/acknowledge a result or request;
- transfer patient, specimen, medication, product, document, equipment or responsibility;
- obtain accept, decline, clarification, redirection or escalation;
- confirm pickup, receipt, readback, bedside check or delivery;
- maintain task ownership until acceptance/defined closure.

### 6.8 Exceptions, safety and recovery
- missing or conflicting data, failed identification, rejected sample/product, unavailable person/resource;
- clinical deterioration, critical result, alarm, incident, near miss or adverse event;
- device/network/power/storage/partner outage;
- incorrect, duplicate, late, incomplete or misrouted work;
- escalation, quarantine, stop, manual fallback, reroute, retry and reconciliation;
- document the reason, owner, timeline, evidence and residual risk.

### 6.9 Closing and follow-up
- verify all required outputs and evidence;
- notify patient/requester/receiving service;
- reconcile queues, registers, inventory, cash, results or outstanding work;
- release room/bed/equipment and initiate cleaning/maintenance;
- schedule follow-up, repeat test, referral, renewal or review;
- archive record and retain legal traceability;
- close shift, reconcile exceptions and hand over unfinished work.

### 6.10 Management and governance work
- review indicators and quality/risk signals;
- plan staffing, budget, procurement, training and preventive maintenance;
- committee agendas, quorum, declarations, minutes, decisions and actions;
- audits, inspections, nonconformities, CAPA and regulatory submissions;
- policy review, document control, version rollout and staff acknowledgement.

## 7. Service-specific discovery modules

Each service family receives an additional discovery module. The exact service code, not only its family, must be named in the dossier.

- **GOV:** strategy, objectives, delegations, budgets, committee decisions, policy lifecycle, audit, legal obligations, conflicts and risk acceptance.
- **PAT:** access, demographics, identity, eligibility, referrals, appointment, admission, ADT, bed, discharge, archive, complaints and social work.
- **ACUTE:** arrival, pre-alert, triage performed by authorized personnel, resuscitation coordination, observation, diagnostics, consults, disposition, transfer and surge.
- **MED:** referral, chart review, assessment, orders, consults, longitudinal follow-up, multidisciplinary plan, documentation and handoff.
- **SURG:** case request, consent, pre-op, anesthesia, scheduling, identity/site verification, time-out, counts, implants, recovery and sterile processing.
- **WC:** maternal/newborn identity relationship, antenatal care, labor/delivery, postpartum, newborn screening, feeding, lactation, pediatric and guardian/assent workflow.
- **NA:** assignment, observations, care plan, medication administration, intake/output, wound/line/device checks, shift handover and escalation.
- **DIAG:** order, accession, preparation, collection/acquisition, sample/study identity, QC, method, validation, report, critical notification, correction and retention.
- **RX:** formulary, medication history, prescription receipt, pharmacist review, stock, lot/expiry, dispensing, compounding, administration link, recall and pharmacovigilance.
- **BLOOD:** request, sample identification, testing, compatibility, component inventory, storage, issue, transport, bedside verification, administration, reaction and trace-back.
- **WF:** employee lifecycle, contract, credential/license verification, privileges, roster, attendance, coverage, training, competency, payroll input and access revocation.
- **LOG:** requisition, sourcing, purchase, receipt, stock/lot/expiry, issue, cleaning, laundry, food, transport, RPBI, asset, maintenance, biomedical, utility and security.
- **FIN:** budget, authorization, requisition/commitment, invoice, receipt match, accounting, payment, cost allocation, close and reporting.
- **QPS:** incident, audit, patient safety, surveillance, UVEH, infection prevention, antimicrobial stewardship, CAPA, occupational exposure and statutory notification.
- **RE:** protocol, ethics/research review, authorization, consent, participant visit, adverse event, deviation, amendment, data access, closeout, teaching and assessment.
- **IT:** service desk, access lifecycle, infrastructure, security incident, interoperability, data governance, release, backup, recovery and downtime.
- **SUPPORT:** patient/family communication, grievances, interpreter/accessibility, social support, bereavement, spiritual care and death administration.

## 8. Required document and form formats

Every service maintains a controlled register of forms and records. The first version may be paper, digital or hybrid; it must still have an owner, purpose, version, fields, source, signature and retention requirements.

| Format ID | Required format | Minimum content |
|---|---|---|
| SVC-01 | Service operating charter | Mandate, scope, exclusions, owner, coverage, locations, upstream/downstream services |
| PRC-01 | Process inventory | Process ID, trigger, start/end, roles, systems, volume, owner and status |
| ACT-01 | Atomic activity record | Task, actor, modes, trigger, inputs, output, tool, evidence, duration/frequency, exceptions |
| OBS-01 | Work observation record | Method, shift/context, role participants, task sequence, wait/rework/interruption/workaround; no PHI |
| DOC-01 | Form/document register | Document ID, name, type, owner, version, channel, approval and retention |
| FMT-01 | Form/record field specification | Field code, label, type, source authority, value set, requiredness, validation, sensitivity, unknown/not-applicable behavior |
| DAT-01 | Data dictionary and source authority map | Data element, owner, source, authority, freshness, terminology, units, classification and consumers |
| ROL-01 | Role/authority/credential matrix | Role, responsibility, credential, scope, allowed/prohibited actions, independent checks and delegation |
| RUL-01 | Rule specification / decision table | Rule ID, source, applicability, condition, decision, action, authority class, approvals, tests and effective dates |
| WFM-01 | Process/workflow model | States, tasks, transitions, preconditions, role, guard, timeout, handoff, exception, output; BPMN reference where used |
| DEC-01 | Decision requirements and decision table | Decision question, inputs, data authority, hit policy, decision rows, output action, default/unknown behavior, tests, source, approvals, effective dates |
| RES-01 | Resource and capacity inventory | Bed/room/device/asset/stock/workforce/skill/vehicle, owner, availability and constraints |
| INT-01 | Interface/system inventory | System owner, protocol/version, data direction, data authority, mapping, credentials reference, downtime and conformance |
| EXC-01 | Exception/downtime/runbook | Detection, stop/continue decision, owner, fallback, notification, evidence, recovery and reconciliation |
| EVD-01 | Evidence and regulatory applicability register | Instrument, exact version, source, clause, jurisdiction, service, effective dates and reviewer |
| KPI-01 | Baseline and indicator dictionary | Definition, unit, numerator/denominator, clock, exclusions, source, owner, balancing measures |
| AUT-01 | Automation assessment / safety case | Current task, candidate action, expected benefit, hazards, human gate, failure mode, fallback and monitoring |
| APR-01 | Approval and change record | Owner approvals, legal/clinical/security review, version, effective date, rollout and post-change review |

### 8.1 Form field invariants
- Every field has a stable machine code distinct from its display label.
- Every field identifies its source authority or declares a human assertion/observation.
- Units, reference ranges, code systems and value sets are versioned where applicable.
- `unknown`, `not assessed`, `not applicable`, `not collected`, `pending` and `negative` are not interchangeable.
- No system silently converts missing data into a normal/negative value.
- Every required field has a documented validation rule and exception disposition.
- Sensitive fields declare data classification, purpose, access and retention.
- A finalized record preserves author, reviewer/attester, time, version and amendment lineage.
- Print/PDF exports show form code/version and preserve page/attachment relationships where required.

## 9. Rule specification: strict structure and hierarchy

### 9.1 Process and decision notation

- **BPMN 2.0.2** documents who performs each task, process events, gateways, manual/user/service/business-rule tasks, pools/lanes and message handoffs. Each BPMN process must map to a versioned MEDFLOW ProcessModel and a named owner. BPMN is the process communication/modeling layer; it is not automatically executable MEDFLOW workflow code.
- **DMN 1.5** documents the decision requirements and decision logic inside processes, including controlled decision tables. The MEDFLOW decision-table contract is a constrained DMN-aligned profile: declared input fields, source authority, hit policy, output actions, a safe unknown/default branch, test fixtures and approvals. It deliberately excludes arbitrary JavaScript, SQL and free-form executable expressions.
- **JSON Schema 2020-12** validates the data contracts and their allowed structure. A schema validates shape, not the clinical or legal correctness of the content.
- **FHIR R5 / partner implementation guides** represent exchange data and workflow resources where the receiving partner supports that exact version/profile; they do not replace local service rules or decision authority.

### 9.2 Rule classes
- service scope and eligibility;
- authority, role, credential and separation of duties;
- identity and matching;
- input validation and completeness;
- data quality, provenance and freshness;
- routing and assignment;
- resource/capacity constraints;
- sequence and state transition;
- time, SLA, reminder and escalation;
- documentation/evidence requirements;
- clinical safety and physical safety;
- privacy, security and purpose limitation;
- regulatory obligation and effective date;
- automation authority and human gate;
- exception, downtime and fallback;
- retention, archive and legal hold;
- interoperability and partner acknowledgement;
- financial and workforce controls.

### 9.3 Source hierarchy
The rule dossier distinguishes:
1. binding law and applicable NOM;
2. binding institutional policy and approved delegation;
3. official guidance and professional/clinical guidance;
4. technical standards and interoperability profiles;
5. manufacturer instructions and validated procedures;
6. empirical research;
7. observed local work evidence.

Do not represent an empirical paper, vendor feature, draft NOM, ballot or unapproved SOP as binding law. A source must have its edition, exact URI, provision reference, jurisdiction, publication date, effective dates and applicability review.

If authoritative sources conflict, the rule is not activated: create a legal/professional review task. Do not let arbitrary rule priority override a higher authority.

### 9.4 Rule syntax
Rules are declarative, versioned and restricted to a safe condition vocabulary:
- leaf condition: `field_ref + operator + typed value`;
- logical condition: `all_of`, `any_of`, `not`;
- decision: allow, block software mutation, require human review, route, require evidence, warn, escalate, quarantine, prevent release, create draft or record exception;
- action: a bounded allow-listed domain action;
- declared field registry: every field used by a rule must exist and have an owner/source authority;
- test cases: positive, negative, boundary, exception, downtime, security, adversarial, regression and effective-date.

Arbitrary JavaScript, SQL, shell commands, templated expressions and hidden scripts are prohibited in the rule payload.

### 9.5 Rule lifecycle
`draft → in_review → approved → active → suspended / retired / superseded`

An active rule requires:
- verified and applicable evidence;
- service and facility scope;
- legal/clinical/professional owner where relevant;
- institution-approved effective date;
- named approvers and separation-of-duty;
- test cases, expected results and retained execution evidence;
- exception and rollback route;
- review date and change reason.

A new rule version does not overwrite the prior version. Existing transactions retain the exact version evaluated at the time.

### 9.6 Fail-safe behavior
- Fail closed for unauthorized software mutation, privileged access and release/commit actions when mandatory authorization/evidence is missing.
- Do not automatically deny, delay or abandon necessary emergency care because routine administrative data is incomplete.
- Every safety interlock has an explicit emergency path and accountable human owner.
- A manual fallback is a governed workflow with the same minimum identity, evidence, authority and audit controls—not an undocumented bypass.

## 10. Automation authority decision

For each atomic task, classify the *action* rather than assigning a single automation percentage to the whole service.

| Class | Permitted | Not permitted |
|---|---|---|
| Read-only | Retrieve, display, calculate safe projections, detect missing/stale values | Mutate source records |
| Candidate generation | Match candidates, extract, summarize, suggest, flag | Commit a professional/clinical fact without review |
| Reversible administrative | Pre-authorized routing, reminders, queue assignment, duplicate-safe drafts | Irreversible financial, legal or clinical action |
| Human-approval-required | Prepare and validate action; wait for authenticated approval | Treat model confidence or button click as professional authority |
| Prohibited autonomous action | Stop, explain and route to human | Diagnosis, prescribing, treatment change, triage override, clinical attestation, consent/capacity determination, unverified device release or unauthorized financial commitment |

Automation selection requires evidence of task regularity, data quality, reversibility, hazard severity, detectability, professional scope, failure recovery, equity and measured workload. Not all repetitive tasks are appropriate for automation.

## 11. Evidence collection and observation controls

- Use synthetic or minimized examples in the discovery platform.
- Do not store patient names, identifiers, clinical narratives, raw images, audio or screen recordings in observation records by default.
- Do not use observation data for covert staff performance scoring or discipline.
- Obtain institution approval for observation, system-log review and staff interviews.
- Record role references rather than staff names in the general workflow catalogue.
- Where a lawful and approved study needs identifiable data, keep it in the institution's protected research/data-governance process, not the product's general discovery catalogue.
- Separate observation facts, analyst interpretation, policy requirements and proposed future-state design.

## 12. Activation gates

The application validator enforces the following gate:

A service may not be active until all 14 discovery dimensions are approved or explicitly not applicable with evidence; all atomic activities are observed and approved; forms and record formats are approved; all required role matrices are approved; all process models are approved; all active rules cite approved sources and pass tests; high/critical gaps are resolved or explicitly accepted by authorized institutional governance; and activation sign-offs are retained.

A dossier can exist in `discovery`, `design` or `validation` while containing unknowns. This is expected. It cannot silently promote itself to `active`.

## 13. Change management

A rule, form, process or service definition change must include:
- reason and evidence;
- affected service/facility/role/process/data elements;
- safety/privacy/legal/interoperability impact;
- old/new versions and migration plan;
- test cases and regression results;
- approver roles and effective date;
- training/communication required;
- rollback/deactivation plan;
- post-deployment monitoring and review.

## 14. What this system proves — and what it does not

The contracts and validator prove that documentation is structurally consistent, required fields/references exist, unknown properties fail and activation gates are not bypassed by incomplete packages.

They do **not** prove that an institution's task inventory is factually complete, that staff were observed, that a NOM applies, that a process is clinically safe, or that software is compliant. Those claims require independently reviewed institutional evidence.

The current 155-service register is a discovery backlog with owner/workflow/worker design references. Its entries are deliberately `not_started` and `disabled` until actual service discovery is completed.


## 15. Decision table requirements (DEC-01)

Every decision with more than a single deterministic guard should be separately modeled in a governed decision table instead of being hidden in prose or duplicated across screens/workers. The table must declare:
- the decision question and accountable decision owner;
- all required input fields, data types, terminology/value sets, source authority, freshness and unknown-data behavior;
- all permitted output decisions/actions, their action class, reversible status, human gate and required authority role;
- the hit policy (UNIQUE, FIRST, PRIORITY, ANY or COLLECT) and an explicit default-output branch;
- rule rows with stable IDs, input clauses, output references and priority;
- source provisions and effective dates;
- positive, negative, boundary, unknown, stale, exception, downtime, security/adversarial and effective-date tests;
- independent approval and change-control history.

The current contract is `contracts/service-operations/v1/decision-table.schema.json`. It is a modeling/validation contract, not a deployed decision engine. A future evaluator must implement the declared hit-policy semantics deterministically, reject ambiguous UNIQUE overlaps, preserve the evaluated table version and source versions, and route unknown/stale inputs according to the declared safe branch.
