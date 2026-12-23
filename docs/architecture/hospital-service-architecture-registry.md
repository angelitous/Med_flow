# MEDFLOW Hospital Service Architecture Registry (HSAR)

- **Status:** Proposed architecture baseline; not production-authoritative.
- **Version:** 0.1.0
- **Date:** 2026-12-18
- **Deployment target:** institution-controlled on-premises environment.
- **Architecture:** domain-oriented modular monolith, Ports and Adapters, bounded durable workers, selective CQRS, transactional outbox/inbox.
- **Related:** ADR-008, ADR-009, ADR-011, ADR-013, ADR-014, ADR-018, ADR-019–025, ADR-026; `hospital-operating-model.md`; `core-domain-boundaries.md`; `contracts-and-pathway-engineering-standard.md`.

## 1. Purpose

The Hospital Service Architecture Registry (HSAR) is the versioned institutional catalogue describing what a hospital does, who is accountable for each capability, which workflows implement it, which information it owns or consumes, which external systems are authoritative, and how MEDFLOW supports it.

HSAR is an architectural control plane and configuration registry. It is **not**:
- a substitute for the hospital's legal organization chart, credentialing system or approved policies;
- a patient record, clinical decision engine or source of truth for operational transactions;
- a list of deployable microservices;
- permission to activate a module, grant access, connect an external system or enable write-back;
- proof that a hospital has a particular department, staffing model, service level or regulatory authorization.

The registry must represent both the hospital's real organizational structure and MEDFLOW's product capabilities without conflating them.

## 2. Foundational modeling distinction

The following entities are separate and must have separate identifiers and lifecycles:

| Entity | Meaning | Example |
|---|---|---|
| Institution | Legal/administrative healthcare organization | Public health institution |
| Facility | Physical or operational site | General hospital campus |
| Organizational unit | Formal department, division, ward or team | Internal Medicine Department |
| Hospital service | A patient-facing or institutional service delivered by one or more units | Emergency Medicine |
| Capability | A stable ability the institution must perform | Triage and acuity assessment |
| Process/workflow | Ordered activities, decisions, handoffs and exceptions | ED arrival-to-disposition |
| Role/position | Authority or responsibility assigned to an actor | Triage nurse |
| Resource | Bed, room, device, vehicle, staff slot or inventory item | ED observation bed |
| Software bounded context | Owner of an authoritative software model and commands | Patient Administration |
| Product module | MEDFLOW functionality supporting one or more capabilities | ADT workspace |
| External system | Partner application/device with a declared authority | HIS, LIS, RIS/PACS, ERP |
| Integration adapter | Replaceable protocol/mapping boundary to an external system | HL7 v2 ADT adapter |
| Worker | Bounded asynchronous execution process | Reconciliation worker |
| Policy | Versioned institutional rule governing action | Bed assignment policy |

A hospital service may span several organizational units. A software bounded context may support many services. A product module may provide multiple capabilities. None of these relationships implies a one-to-one mapping.

## 3. Registry hierarchy and graph

Use a graph of versioned entities and typed relationships, not a rigid tree. Suggested logical hierarchy:

`Institution → Facility → OrganizationalUnit → ServiceOffering → Capability → WorkflowDefinition`

Cross-cutting links connect:
- roles and permissions to organizational units, services, workflows and data classes;
- resources to facilities, units, capabilities and workflow constraints;
- data entities to their owning bounded context and authoritative source;
- integrations to external systems, data elements, protocols and reconciliation policies;
- events and commands to producers, consumers and schema versions;
- metrics to definitions, owners, source data, denominators and freshness;
- automation policies to allowed actions, risk class, approver and evidence;
- workers to queues, task types, retry policies and recovery procedures.

Relationships are typed, directional where applicable, versioned and auditable. Do not infer a parent-child relationship from a display name.

## 4. Core registry entities

### 4.1 ServiceDefinition
Describes the hospital service as an institutional offering:
- stable service code and display name;
- service type (clinical, diagnostic, therapeutic, administrative, operational, governance, research, digital);
- purpose, scope, exclusions and operating model;
- owning organizational unit(s), facility applicability and parent service if any;
- accountable clinical/administrative owner role (not a hard-coded individual);
- operating hours, availability model and institution-defined service levels;
- dependencies, referral relationships and escalation destinations;
- applicable policies, approvals, evidence and review dates;
- lifecycle: draft, reviewed, approved, active, suspended, retired.

### 4.2 CapabilityDefinition
Describes a reusable ability independent of a department or UI:
- capability code, description, boundary and outcome;
- required inputs, outputs and preconditions;
- accountable domain and participating services;
- safety/operational criticality and failure consequences;
- supported workflows, commands, events and metrics;
- human decision points and prohibited autonomous actions.

### 4.3 WorkflowDefinition
Describes an executable or documented process:
- immutable definition ID and version/hash;
- trigger, states, transitions, guards and terminal conditions;
- tasks, dependencies, handoffs, owners and escalation;
- required evidence and approval policy;
- timers/SLA definitions and exception paths;
- idempotency, retry, cancellation, compensation and recovery;
- data classification and authorization purpose;
- automation authority level and human review gates.

### 4.4 DataElement and SourceAuthority
Every important data element declares:
- semantic definition, unit, terminology/code system and null/unknown semantics;
- owning bounded context and authoritative source per institution/facility;
- source record identifier namespace and mapping version;
- permitted directions (read, propose, write, reconcile);
- event/effective/recorded/received timestamps;
- freshness target, reconciliation owner and outage behavior;
- classification, retention, legal basis/purpose and allowed roles;
- conflict policy and manual adjudication route.

Authority is declared **per data element and transaction**, not merely per vendor system. An HIS may be authoritative for encounter admission while MEDFLOW is approved to own a separate workflow task. A partner may remain authoritative for a diagnostic result while MEDFLOW owns acknowledgement/follow-up state. No implicit dual-write.

### 4.5 SoftwareModule and BoundedContext
Each module declares:
- unique module/context ID;
- domain responsibility and explicit exclusions;
- authoritative aggregates and write tables/schemas;
- commands, queries, emitted events and consumed events;
- public internal interfaces and integration ports;
- migration owner, data retention and versioning;
- failure/degraded-mode boundary;
- module-level test suite and architecture fitness rules.

### 4.6 IntegrationDefinition
Each adapter declares:
- partner, endpoint/system identity and institutional owner;
- protocol, standard version, partner profile and transport;
- direction and per-data-element authority;
- authentication, key custody and rotation owner;
- mapping/terminology version;
- idempotency, ordering, retry, DLQ and replay policy;
- reconciliation cadence/trigger and operational dashboard;
- data minimization, logging restrictions and retention;
- conformance fixtures, acceptance evidence and rollback procedure.

### 4.7 RoleBinding and ResourceDefinition
Role definitions reference verified institutional identity and credentialing sources. A role binding is not proof of a professional license or scope of practice. Resources declare unique identity, type, location, lifecycle, availability, constraints, maintenance status and owning context. A resource's availability cannot be inferred solely from a UI toggle or stale census projection.

## 5. Initial hospital capability catalogue

This is a **starter taxonomy**, not a claim that every institution has every service. Institutions activate, rename, combine, split or mark a capability unavailable through approved configuration. Keep stable codes while allowing local labels and mappings.

| Domain family | Service/capability families to register | Primary MEDFLOW bounded-context owners |
|---|---|---|
| Governance and leadership | Direction, medical/nursing/administrative leadership, committees, quality governance, legal, audit, risk, planning | Organization & Governance; Identity & Access; Audit |
| Patient access and administration | Registration, identity adjudication, appointments, admission, discharge, transfer, referral, waiting lists, medical records | Patient Administration; Scheduling; Workflow |
| Emergency and acute care | ED, triage, resuscitation, observation, trauma, rapid response, critical care, ICU, step-down | Clinical Record; Patient Flow; Workflow; Patient Safety |
| Inpatient and ambulatory care | Medical/surgical wards, outpatient clinics, specialty clinics, consults, rounds, discharge planning | Clinical Record; Patient Administration; Workforce; Workflow |
| Nursing and allied care | Nursing assessment, care plans, observations, medication administration, handoff, rehabilitation, respiratory therapy, nutrition | Clinical Record; Medication; Workforce; Workflow |
| Surgery and procedures | OR scheduling, pre-op, anesthesia, operating room, recovery, endoscopy, interventional procedures, sterilization coordination | Procedure Management; Patient Flow; Workforce; Supply |
| Diagnostics | Laboratory, pathology, imaging, cardiology diagnostics, microbiology, molecular diagnostics, result acknowledgement | Orders & Diagnostics; Interoperability; Clinical Record |
| Medication and transfusion | Pharmacy, formulary, medication reconciliation, dispensing, compounding, blood bank, transfusion traceability, pharmacovigilance | Medication & Pharmacy; Diagnostics Integration; Safety |
| Maternal, neonatal and pediatric | Obstetrics, labor/delivery, maternal-fetal medicine, newborn, NICU, pediatric wards and ED | Clinical Record; Patient Flow; Workflow; Safety |
| Specialty care | Medicine and surgery specialties, oncology, renal, cardiac, neuro, infectious disease, palliative care and other locally authorized clinics | Clinical Record; Orders & Diagnostics; Workflow |
| Support and logistics | Supply chain, procurement, stores, food, laundry, cleaning, transport, facilities, biomedical engineering, waste/RPBI | Supply Chain; Facilities & Biomedical; Patient Flow |
| Finance and workforce | Budget, accounting, cost, revenue cycle where applicable, HR, payroll, scheduling, credential references and staffing | Finance; Workforce; Organization & Governance |
| Public health and safety | Infection prevention, epidemiology, surveillance, occupational health, adverse events, mortality review, patient safety | Patient Safety; Quality & Intelligence; Clinical Record |
| Research and education | Research office, ethics committees, teaching, residency, clinical trials, training and competency records | Research & Intelligence; Governance; Workforce |
| Digital and information services | IT operations, IAM, cybersecurity, EHR/HIS, LIS, RIS/PACS, interoperability, data platform, service desk, continuity | Identity & Access; Interoperability; Platform Operations; Audit |
| Patient/family support | Social work, patient relations, complaints, family communication, discharge support, palliative and bereavement services | Workflow; Clinical Record; Patient Administration |

The catalogue is intentionally expressed as service/capability families. Detailed specialty names and local unit structures belong in institution-specific registry records, not hard-coded software branches.

## 6. MEDFLOW bounded-context reference map

The current product architecture should map service capabilities to these software ownership areas. This is a reference map to reconcile against actual repository modules; it is not authorization to create all contexts as separate deployables.

1. **Identity & Access** — principals, memberships, service identities, authorization context and role/attribute grants.
2. **Organization & Facility** — institution, facility, unit hierarchy, service catalog, locations and resource registry.
3. **Patient Administration (ADT)** — patient identity, identifiers, encounter lifecycle, admission/discharge/transfer and location history.
4. **Clinical Record & Evidence** — clinical documents, observations, diagnoses, attestations, amendments and provenance.
5. **Capture & Voice Intelligence** — source media custody, ASR/extraction candidates, provenance, human review and structured capture.
6. **Workflow & Task Orchestration** — definitions, instances, tasks, handoffs, deadlines, escalation and durable execution.
7. **Orders & Diagnostics** — order references, accession/status, result references, critical-result acknowledgement and follow-up.
8. **Medication & Pharmacy** — medication reconciliation, medication workflow, formulary/stock/dispense integration; prescribing authority remains governed by institutional policy and source system.
9. **Procedure & Perioperative Management** — scheduling, case lifecycle, room/equipment requirements and recovery handoff.
10. **Patient Flow & Capacity** — bed requests, location/bed ledger where explicitly owned, transfer queues, discharge barriers and transport coordination.
11. **Workforce & Credential References** — roster, assignments, shift coverage, supervision and external credential verification references.
12. **Supply Chain & Finance** — catalogue, stock ledger, requisitions, procurement approvals, financial references and reconciliation.
13. **Facilities & Biomedical** — assets, maintenance, work orders, downtime and facility service status.
14. **Patient Safety & Governance** — safety findings, incident review, policy evaluation, consent/approval evidence and controlled governance.
15. **Interoperability** — partner endpoints, mappings, source authority, message delivery, reconciliation and conformance.
16. **Quality, Intelligence & Research** — governed metrics, snapshots, cohorts, lineage, research datasets and model registry; read/derive only from source domains.
17. **Platform Operations & Audit** — runtime health, deployment/backup evidence, audit records, security monitoring and continuity.

A context may be split only through a new ADR with measured isolation/scaling/security/ownership need, data migration plan, operational owner and rollback evidence.

## 7. Registry lifecycle and governance

Every definition follows:
`draft → validated → reviewed → approved → active → suspended | retired`

Rules:
- Drafts are editable; approved/active versions are immutable.
- Changes create a new revision with author, reason, timestamp, diff, validation results and predecessor hash.
- The author cannot approve their own change where separation of duties is required.
- Activation is a distinct, permission-protected action.
- Activation of a service definition does not activate software, create users, grant permissions, connect systems or enable write-back.
- Retiring a service does not delete historical records or workflow evidence.
- Institution, facility and service scope must be explicit; inherited configuration must show its origin and effective version.
- Emergency overrides require a named policy, expiry, reason, actor and retrospective review.

Suggested governance roles: institutional registry owner; clinical service owner; administrative service owner; domain product owner; privacy/security reviewer; interoperability owner; quality/safety reviewer; independent approver. Actual role assignments are institution-specific.

## 8. Architecture and runtime rules

1. Keep the current domain-oriented modular monolith as the default deployment boundary.
2. Domain-owned commands mutate state; cross-domain requests go through typed application interfaces.
3. Cross-domain events report committed facts; use transactional outbox/inbox and idempotent consumers.
4. Read projections and command-center views are rebuildable and never authoritative write models.
5. Workers are bounded by concurrency, queue age, payload size, memory, retry budget and execution deadline; provide leases, heartbeat, cancellation, dead-letter and controlled replay.
6. Queue payloads contain opaque references and minimum metadata, not patient narrative, national identifiers, audio/image bytes or unnecessary PHI.
7. All records and queries enforce tenant, facility, purpose and relationship/role scope server-side and at persistence boundaries.
8. No UI action or AI output bypasses domain authorization, validation, expected-version checks or audit.
9. External adapters are replaceable; partner-specific standards versions and profiles are explicit.
10. No service is considered integrated until contract tests, source-authority mapping, reconciliation and downtime behavior are evidenced.
11. A stale or disputed source must be visible; missing data must not be silently interpreted as negative or zero.
12. Local operation must not depend on public internet egress for core clinical/administrative workflows.

## 9. Automation authority

Use the existing MEDFLOW A–D automation model:
- **A — Read/normalize/present:** automatic within authorization and data freshness rules.
- **B — Extract/summarize/signal:** creates candidate content or recommendations; human review before clinical use.
- **C — Reversible administrative mutation:** automatic only under institution policy, trusted service identity, fresh source, idempotency, compensation and audit.
- **D — Clinical decision, order, prescribing, triage override, clinical attestation, resource allocation or financial commitment:** no autonomous execution.

Unknown, stale, conflicting or low-quality inputs never increase authority. Model confidence is not authorization. Every automated action records policy version, source lineage, actor/service identity, decision, guards, outcome and review status.

## 10. Minimum registry API and persistence boundary

The registry should expose application-level use cases (route names are illustrative until OpenAPI is approved):
- create/update draft definition;
- validate definition without activation;
- submit for review;
- approve/reject revision;
- activate/suspend/retire version;
- read current approved registry by institution/facility;
- query service-to-capability and capability-to-workflow relationships;
- resolve effective configuration with inherited-source explanation;
- export a signed/checksummed registry snapshot;
- compare two registry versions.

Do not expose generic table CRUD. Every mutation needs authenticated actor, purpose, idempotency key, expected version, authorization, audit and transactional outbox. Read endpoints require facility-scoped authorization and pagination. Registry snapshots must be reproducible and checksum-addressed.

Initial persistence should be a module-owned schema in the existing institution-controlled PostgreSQL cluster, subject to the repository's RLS and migration conventions. Do not introduce a new database or microservice for the registry without measured need.

## 11. Minimum acceptance tests

- Stable service/capability IDs survive local renaming and reorganization.
- One service can map to multiple units; one capability can be supported by multiple services.
- A product module can support multiple service offerings without duplicated source records.
- No service activation implicitly grants permission or enables an integration.
- Cross-tenant and cross-facility reads/writes are denied by server authorization and database controls.
- Draft changes do not alter the active version.
- Approval separation-of-duties and expected-version conflicts are enforced.
- Historical versions and exported checksums remain reproducible.
- Missing, unknown, unavailable, stale and conflicting sources remain distinguishable.
- A data element cannot have ambiguous active write authorities without an explicit adjudication policy.
- Event replay and duplicate delivery do not duplicate registry mutations.
- Workflow references resolve to an exact approved definition version.
- Role, service and facility configuration changes are auditable.
- Configuration export/import validates schema, signature/checksum, compatibility and target-institution scope.
- A suspended/retired service preserves historical workflow and clinical record references.

## 12. Implementation sequence

### HSAR-0 — Specification and repository reconciliation
- Inventory existing organization, institution-profile, ADT, workflow and service-related schemas/modules.
- Map current records to HSAR concepts; identify overlap and avoid parallel registries.
- Produce a gap report and exact owner for every existing field/table.

### HSAR-1 — Contract and canonical catalogue
- Adopt a versioned JSON Schema for ServiceDefinition.
- Add a machine-readable starter taxonomy with stable codes.
- Add positive/negative schema fixtures and contract tests.
- Add ADR defining registry ownership, approval and activation semantics.

### HSAR-2 — Persisted registry vertical slice
- Implement draft, validation, revision, independent approval and activation.
- Enforce RLS, facility/purpose scope, idempotency, optimistic concurrency and audit.
- Add API and UI only after application contracts are stable.

### HSAR-3 — Capability/workflow graph
- Register capability definitions, typed relationships and approved workflow versions.
- Add graph validation: no dangling references, invalid cycles where disallowed, ambiguous owners or unauthorized transitions.

### HSAR-4 — Source authority and integration catalogue
- Register each external system and each data-element authority.
- Add partner adapter conformance fixtures, reconciliation and downtime procedures.

### HSAR-5 — Operational intelligence
- Generate service-specific operational views from governed projections.
- Expose freshness, coverage, unresolved items, queue health and metric definitions.
- Validate with synthetic scenarios first, then institution-approved baseline data.

### HSAR-6 — Institutional commissioning
- Validate service catalogue with department owners and hospital leadership.
- Validate legal/privacy/security, clinical safety, interoperability and continuity.
- No production activation until institution-specific sign-offs and recovery evidence exist.

## 13. Evidence and standards basis

This architecture reuses accepted MEDFLOW engineering decisions rather than inventing a parallel architecture:
- **ADR-011:** modular monolith and Ports and Adapters; extraction of deployables requires measured need.
- **ADR-013 / core-domain-boundaries:** institution/facility scope, domain-owned write models, identity and RLS.
- **ADR-009 / engineering contract standard:** CloudEvents profile, transactional outbox/inbox, idempotent at-least-once consumers.
- **ADR-014:** institution-controlled AI and bounded authority.
- **ADR-026:** the institutional service catalogue references existing organization, facility and domain records rather than becoming a competing source of truth.
- **ADR-018:** institutional governance and commissioning gates.
- **ADR-019–023:** workforce/communications, voice capture, clinical evolution, census and adaptive triage boundaries.
- **HL7 FHIR:** Organization, HealthcareService, Location, PractitionerRole, Encounter, Task, ServiceRequest, Group, Measure and Provenance are candidate exchange representations where partner versions/profiles support them. No FHIR resource alone is the internal registry or complete hospital operating model.
- **HL7 v2:** partner-specific ADT and diagnostic interfaces where used by the institution.
- **DICOM:** imaging study/worklist/result integration through PACS/VNA and partner profiles; the registry stores interface and authority metadata, not image bytes.
- **ISO 9001 / ISO 7101 and applicable Mexican health, privacy, records and interoperability requirements:** evaluate applicability with institutional legal/quality owners; listing a standard is not a conformity claim.

### Evidence limitations

The current repository documents architectural hypotheses and synthetic engineering evidence. They do not establish that this catalogue is complete for a specific hospital, that all workflows comply with Mexican law, that any partner interface is conformant, or that clinical outcomes improve. Service scope, authority, workflow policy, staffing, service levels and regulatory applicability must be validated with each institution. No generic staffing ratio, target time or performance threshold is prescribed here.

## 14. Definition of done for HSAR v0.1

HSAR v0.1 is complete only when:
- the canonical schema and catalogue are versioned and tested;
- the existing institution-profile registry and organizational model have been reconciled (no duplicate source of truth);
- the ownership and lifecycle ADR is accepted;
- the persisted registry vertical slice passes real PostgreSQL authorization/concurrency/audit tests;
- every active service has an institutional owner, facility scope, approved capabilities and explicit source-authority map;
- unresolved integration, governance and evidence gaps are visible and block production activation.

Until these gates pass, HSAR is an architecture specification, not an operationally active hospital registry.
