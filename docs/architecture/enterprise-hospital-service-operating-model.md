# MEDFLOW — Enterprise Hospital Service Operating Model

- **Status:** proposed enterprise reference model; not institutionally approved or production-active.
- **Version:** 0.1.0
- **Research snapshot:** 2026-12-18
- **Repository baseline:** PR #27 audited Core HEAD `4b8f7d0168926342f51309b9c0e6e712f3d73a79`.
- **Deployment target:** institution-controlled on-premises; public-sector hospital priority in Mexico.
- **Architecture:** domain-oriented modular monolith, domain-owned persistence, typed application ports, transactional outbox/inbox, durable workflow runtime and bounded workers.
- **Related:** HSAR reference architecture; ADR-011 modular monolith; ADR-014 governed AI; ADR-018 commissioning; ADR-019–023 clinical/workforce/census/triage boundaries; master engineering execution plan.

## 1. Executive decision

MEDFLOW shall model a hospital as an interconnected service-delivery enterprise, not as a collection of department-specific screens. Every service must have an institutional owner, a capability catalogue, executable process definitions, evidence requirements, data ownership, resource dependencies, exceptions, measurable outcomes and an approved automation policy.

The objective is to eliminate avoidable manual coordination, duplicated data entry, paper routing, spreadsheet reconciliation, repetitive reporting, status chasing and untracked handoffs. Automation must not transfer professional accountability or clinical authority to software.

The implementation target is **straight-through processing for deterministic, low-risk, reversible administrative work**, with human review for ambiguous, consequential, clinical, legal, financial or safety-critical decisions.

This reference model is a product architecture proposal. It does not prescribe treatment, determine legal scope of practice, certify compliance, or claim that every hospital has every department.

## 2. Enterprise operating principles

1. **Capture once, reuse with provenance.** Data is entered or received at the authoritative source once, then reused through governed interfaces. Corrections are versioned; conflicting sources are not silently overwritten.
2. **One accountable owner per process and data element.** Every capability has an accountable institutional role; every write model has one owning bounded context; every exchanged data element has a source-authority declaration.
3. **Workflow before notification.** A phone call, email, chat or dashboard flag is not completion. A handoff is complete only when the receiving workflow records delivery, recipient/queue, acceptance or explicit disposition, and any required acknowledgement.
4. **Events describe facts.** Events are emitted after a committed state transition. They do not bypass target-domain authorization or command validation.
5. **Human work is structured, not hidden.** A professional's review, decision, attestation, refusal, override or exception is captured as an attributable action linked to the evidence and policy version.
6. **No silent failure.** Unavailable sources, missing data, stale data, failed integrations, queue saturation and unconfirmed downstream actions remain explicit states.
7. **Institution-specific configuration.** Staffing, hours, clinical protocols, formularies, referral rules, thresholds, escalation routes, retention and regulatory applicability are approved per institution and versioned. They are not invented as product defaults.
8. **Resilience is a product capability.** Core local workflows must have declared offline/degraded behavior, bounded queues, recovery procedures and tested backups.
9. **Automation must be measurable.** Measure time, rework, omissions, delay, overrides, exception rates, harm signals and equity—not just the number of automated clicks.
10. **Access is contextual.** Tenant, facility, purpose, role, care relationship, data classification and sensitivity are evaluated server-side for every operation and object dereference.

## 3. The hospital service lifecycle

All services use a shared operating lifecycle. Service-specific steps extend this model; they do not invent a new scheduler or task engine.

### 3.1 Intake and demand

- A referral, appointment, walk-in, admission, order, transport request, maintenance request, purchase requisition, incident or regulatory obligation enters through an authenticated channel.
- MEDFLOW resolves institution, facility, service, requester, subject/resource, purpose, urgency class, source system and correlation identifier.
- The intake adapter validates required fields, identity confidence, source authority, provenance, duplicate/idempotency key and schema version.
- Missing or contradictory information creates a structured clarification task; it is never silently fabricated.
- Emergency bypass is explicit, reason-coded and subject to retrospective review. It must not be obstructed by ordinary administrative completeness rules.

### 3.2 Eligibility, authorization and routing

- Deterministic rules validate service availability, scope, required authorization, resource constraints, coverage and required evidence.
- Clinical urgency and clinical appropriateness remain governed by approved professional protocols. A model may surface candidates or warnings but may not silently downgrade, reject or delay care.
- Routing resolves a verified service endpoint, queue, responsible role or on-call assignment using current, authorized workforce/coverage data.
- If the receiving unit is unavailable, the workflow enters an explicit capacity/unavailable state and follows an institution-approved alternative route.

### 3.3 Execution and evidence

- Each workflow instance binds to an exact approved workflow-definition version and policy version.
- Tasks have owner/queue, due time, state, preconditions, data references, evidence references, expected aggregate version and allowed actions.
- Source media, measurements, results and records are retained at their source-of-truth boundary; workflow payloads carry opaque references and minimum metadata.
- The system can prefill forms, reconcile known values, create drafts, schedule deterministic steps and detect missing evidence. The authorized person performs and attests professional acts.
- A task is not complete because it was opened, routed, read or drafted. Completion requires the defined evidence and authorized transition.

### 3.4 Handoff, closure and follow-up

- Handoffs distinguish message delivery, recipient acceptance, clinical transfer of responsibility, transport completion and administrative closure. These are different states.
- An unresolved handoff remains visible in the sending service's queue until explicit acceptance, decline, redirection or escalation.
- Discharge, transfer, appointment completion, result acknowledgement, equipment repair, purchase delivery and incident closure have distinct evidence conditions.
- Follow-up is generated from explicit clinical/administrative plans and due dates, not from free-text reminders alone.
- Corrections append lineage. Signed or finalized records are not overwritten.

## 4. Shared automation authority model

Reuse MEDFLOW's existing governed automation model and action classes. Do not introduce a second contradictory authority taxonomy.

| Authority / action class | Permitted system behavior | Conditions and examples |
|---|---|---|
| Read / normalize / present | Read authorized records, normalize units/codes, populate views and detect stale/missing fields | Server-derived access scope, source provenance and freshness shown |
| Extract / summarize / signal | Generate candidate facts, draft documents, summaries, code suggestions or alerts | Source-linked output, uncertainty, model/version recorded, human review before clinical use |
| Reversible administrative mutation | Execute pre-authorized administrative changes | Only when deterministic, reversible, idempotent, policy-approved, source-fresh and audited; compensation path required |
| Human-approved action | Prepare and validate an action, then execute only after a verified authorized approver commits it | Professional signature, medication/clinical order, referral disposition, resource allocation or financial commitment per institutional policy |
| Prohibited autonomous clinical actuation | No independent diagnosis, prescribing, treatment change, clinical triage override, clinical attestation, denial of care or irreversible high-consequence action | The system may provide evidence and draft recommendations for the accountable professional |

**Non-negotiable controls**

- Model confidence is not authorization.
- A human click is not valid attestation unless the identity, role, credential/authority, purpose, session and record version are independently verified.
- Stale, disputed, incomplete or untrusted source data cannot increase automation authority.
- A workflow cannot use a generic role label as proof of license, credential or current scope of practice.
- Automated actions preserve policy version, source lineage, actor/service identity, idempotency key, expected version, decision/guard results, outcome, timestamp and review state.
- Emergency operations have a distinct controlled path, not a blanket bypass of authorization or audit.

## 5. Enterprise architecture map

### 5.1 Institutional control plane

- Institution, legal entity, facility, location, organizational unit, service offering and resource registry.
- Service definitions, capabilities, process owners, service hours and locally approved policies.
- Identity federation, memberships, role bindings, professional credential references, purpose-based access, break-glass governance.
- Registry revisions, approval evidence, activation state, institutional configuration and compliance applicability.
- Integration endpoint catalogue, source authority, terminology mappings and adapter conformance.

**Reuse in the repository:** `organization.tenants`, `organization.facilities`, institutional profile registry (`0017`), commissioning (`0018`), OIDC authorization and RLS. HSAR must reference them, not duplicate them.

### 5.2 Operational system of record domains

- Patient administration / ADT and encounter lifecycle.
- Clinical record, document revision, attestation, amendment and evidence.
- Nursing and multidisciplinary care delivery.
- Orders, diagnostic procedures, laboratory, imaging and pathology results.
- Medication, pharmacy, blood and transfusion chain of custody.
- Procedure, perioperative, anesthesia and recovery workflows.
- Workforce, roster, shift, assignment and credential references.
- Resource, bed, room, equipment, stock, maintenance and facility state.
- Finance, procurement, billing/cost, HR and administrative cases.
- Quality, safety, infection prevention, epidemiology, research and education records.

A domain owns its mutations and migrations. Other domains consume approved commands or committed events, not direct cross-domain SQL writes.

### 5.3 Shared execution plane

- Workflow definitions, instances, tasks, timers, escalations and handoff semantics.
- Transactional outbox/inbox, idempotent consumers, replay and reconciliation.
- Local workers for bounded work: orchestration, integration delivery, scheduled checks, document generation, projection builds, notification delivery and retry.
- Audit, provenance, evidence manifest, immutable revision history and retention/legal-hold controls.
- Observability, service-level indicators, backlog/age dashboards and degraded-mode controls.

Reuse `src/workflow/*`, `src/integration/*`, `src/automation/policy-engine.js`, `src/clinical-pathways/*` and `src/patient-administration/*` after code-level ownership reconciliation. Do not create a separate orchestration runtime for each specialty.

### 5.4 Intelligence plane

- Voice/text/document capture, extraction candidates and controlled reconstruction.
- Population/census projections and operational command centre.
- Clinical-context and longitudinal summaries, source-linked and uncertainty-aware.
- Demand, capacity, workforce, stock, equipment and queue analytics.
- Quality/risk surveillance, exception prioritization and controlled decision support.

The intelligence plane consumes governed source records and events. It must not become an alternative source of clinical or operational truth.

## 6. Service operating-model template

Every individual ServiceDefinition and CapabilityDefinition must contain:

1. **Mandate:** institutional purpose, patient/population served, service boundary, included/excluded activities and accountable owner role.
2. **Org structure:** parent unit, subordinate teams, locations, hours, coverage and cross-facility relationships.
3. **Service catalogue:** offered activities, appointment/procedure types, eligibility constraints and referral criteria approved by the institution.
4. **Actors:** human roles, service identities, external partners, required credentials and separation-of-duty constraints.
5. **Process inventory:** triggers, preconditions, activities, state machine, handoffs, exceptions, terminal states and cancellation/compensation.
6. **Data contract:** entities, identifiers, coding systems, units, source authority per data element, provenance, timestamps, freshness and retention.
7. **Resource model:** rooms, beds, equipment, inventory, workforce/skills, transport and dependencies.
8. **Automation map:** manual task, target automation, action class, policy guard, human gate, failure route and expected measurable benefit.
9. **Safety and risk:** hazard, severity, detectability, preventive control, recovery, escalation and residual risk owner.
10. **Integration map:** HIS/ADT, EHR, LIS, RIS/PACS, pharmacy, ERP, HR, device and public-health interfaces as applicable.
11. **Performance model:** process time, queue age, first-pass yield, rework, completeness, availability, safety, equity and cost measures.
12. **Governance:** approved policy versions, evidence, review frequency, change history, legal applicability and commissioning status.
13. **Test model:** contract, state-machine, property, integration, security, load, failover and recovery tests.
14. **Operational runbook:** normal, degraded, outage, surge, disaster, manual fallback and reconciliation after recovery.

A service cannot transition to active solely because a screen, schema or workflow definition exists.

## 7. Cross-hospital master workflows

### 7.1 Patient journey

Discovery/referral → appointment or emergency arrival → identity adjudication → registration → triage/assessment → encounter creation → orders/procedures → results → care plan/documentation → admission or discharge → referral/follow-up → closure.

Each phase has accountable source domains. Patient identifiers, encounter identity, clinical findings, result status, and follow-up ownership must never be inferred from an unverified projection.

### 7.2 Diagnostic order-to-result

Authorized order → order validation → scheduling/accession → patient/specimen/study identification → collection/acquisition → quality checks → technical review → authorized result validation → result delivery → acknowledgement/critical-result escalation → clinical follow-up.

A result is not clinically complete merely because it was transmitted. The ordering/service team must have a defined acknowledgement and action path.

### 7.3 Medication lifecycle

Medication history and reconciliation → authorized prescribing → clinical/pharmacy verification → dispensing/compounding → patient/product identity check → administration documentation → monitoring/adverse-event reporting → transfer/discharge reconciliation.

Automation supports discrepancy detection, dose/interaction checks from approved knowledge bases, stock/expiry control, barcode matching and documentation. It does not independently prescribe, change therapy or administer medication.

### 7.4 Procedure/perioperative lifecycle

Request → indication/authorization → preoperative assessment → capacity/equipment/consumable readiness → scheduling → patient/procedure/site verification → anesthesia and consent checks → procedure safety process → recovery → post-procedure documentation → bed/discharge coordination → equipment/instrument traceability.

Clinical checklist completion and time-out remain attributable human attestations; MEDFLOW may enforce completeness and escalate but cannot falsely attest that a physical check occurred.

### 7.5 Institutional demand-to-resource workflow

Demand signal → service capacity and workforce assessment → stock/equipment check → approved requisition or assignment → authorization → delivery/maintenance/coverage → receipt and quality inspection → financial/asset reconciliation → performance evaluation.

Reversible administrative steps may be automated within thresholds approved by the institution. Procurement commitments, staffing decisions and asset write-offs require role-appropriate approval.

## 8. Automation opportunities by work type

| Manual work pattern | MEDFLOW target | Required control |
|---|---|---|
| Re-entering patient/encounter demographics | Prefill from authorized authoritative source; reconcile differences | Identity assurance, field-level provenance, expected-version checks |
| Paper forms and repeated data transcription | Structured capture via form, voice or import; source-linked draft | Human review for clinical facts and attestations |
| Calls/messages for status | Workflow inbox, delivery/acceptance states, escalation and SLA timers | Do not conflate read receipt with acceptance or transfer of responsibility |
| Manually moving tasks between departments | Policy-routed workflow tasks and explicit handoff events | Verified recipient/role, acceptance, timeout and escalation |
| Manually compiling occupancy/service census | Event-driven projections and immutable snapshots | Source watermark, unit-of-count, freshness, deduplication and reconciliation |
| Repeated scheduling and reminders | Rules-based slots, reminders, cancellation/rebooking and waitlist proposals | Capacity and clinical priority rules approved by institution |
| Spreadsheet inventory and expiry checks | Lot/serial ledger, barcode/UDI capture where applicable, threshold alerts and replenishment proposals | Dual control for high-risk stock and purchase approvals |
| Manual audit sampling | Continuous rule checks, evidence completeness and risk-based queues | Human investigation and non-punitive just-culture governance |
| Repeated statutory/management reports | Versioned data mart, reproducible calculations, controlled exports | Report owner validates definitions and submission authority |
| Preventive maintenance logs | Asset lifecycle, due schedules, downtime and work-order execution | Qualified technician closes work with inspection evidence |
| Manual document routing/signature chasing | Versioned document workflow with accountable signer queues | Trusted institutional identity/attestation; no client-side signature boolean |
| Human transcription of voice | On-prem ASR draft with timestamps, diarization/attribution confidence and review | No automatic clinical record commitment |

## 9. Event and integration contracts

Every domain event uses the existing MEDFLOW versioned envelope and transactional outbox model. At minimum:

- event ID, type and schema version;
- tenant/institution and facility scope where applicable;
- aggregate type, aggregate ID and committed aggregate version;
- occurred-at and recorded-at timestamps;
- actor/service identity and purpose;
- correlation and causation references;
- source system and source record reference;
- payload schema and data classification;
- idempotency/deduplication semantics.

Keep sensitive payloads and PHI out of queues, logs, broker headers and telemetry wherever possible. Publish minimal opaque references; consumers dereference through an authorized domain API.

External integrations are partner-specific. A protocol label such as FHIR, HL7 v2, DICOMweb or SFTP is not evidence of conformance. Each connection requires agreed data authority, version/profile, code mapping, security, test fixtures, replay, reconciliation, downtime and rollback.

## 10. Key enterprise performance model

Each service owns a balanced scorecard. Shared indicators should include:

- demand: arrivals/referrals/orders/requests by locally approved unit of count;
- access: wait time, time to first accountable response, no-show/cancellation and access equity;
- flow: queue age, cycle time, transfer delay, discharge barriers and unresolved handoffs;
- quality: completeness, first-pass yield, correction rate, result acknowledgement and documentation provenance;
- safety: near-miss/adverse-event reporting, overdue critical actions, medication discrepancies, infection surveillance and device downtime;
- workforce: approved coverage, skill/credential validity, workload distribution, overtime and training;
- resources: bed/room/equipment availability, inventory stockouts, expiry loss, maintenance backlog and supplier performance;
- finance: cost per service/activity with declared allocation method, budget variance and procurement cycle time;
- automation: straight-through rate, exception rate, human override rate, false alert rate, failure recovery time and measured staff time released.

Do not use note length, number of fields, diagnosis count, prescription volume or consult volume as simplistic individual productivity targets. Every metric needs numerator, denominator, cohort, exclusions, source, freshness, owner, version and balancing measure.

## 11. Failure and degraded-mode behavior

- **Identity provider unavailable:** only institution-approved, bounded and time-limited offline actions; privileged clinical signing and new high-risk grants stop.
- **PostgreSQL unavailable:** no durable mutation, approval, task completion or outbox acknowledgement.
- **Object storage/media unavailable:** do not accept evidence whose original bytes cannot be safely preserved when retention is required.
- **Partner system unavailable:** queue committed intent within hard bounds; do not claim external success or silently create a parallel authority.
- **Worker unavailable:** persisted outbox/task remains pending; alert and recover with bounded concurrency.
- **Census data stale:** show last successful snapshot and age; never display stale occupancy as current.
- **Terminology service unavailable:** use approved cached value sets with version/freshness; block unsupported codes rather than invent mappings.
- **Network/public internet unavailable:** local hospital LAN workflows continue only when local dependencies and authority remain available.
- **Surge/disaster:** institution-approved priority and contingency workflows; audit every override and reconcile afterward.

## 12. Implementation sequence

### EHS-0 — Architecture and service catalogue
- Reconcile HSAR with Organization & Facility and Institution Profile Registry.
- Approve stable service/capability identifiers, ownership and typed relationships.
- Create machine-readable service/process/automation catalogue.
- Establish regulation/evidence applicability register with effective dates.

### EHS-1 — Shared automation foundation
- Make workflow definition/versioning, task, handoff, timer, exception and escalation contracts reusable.
- Add a policy registry with approval and effective dating.
- Add service-level audit and metric definitions.
- Establish common identity, data authority and resource references.

### EHS-2 — First end-to-end institutional service slices
- Patient access / ADT / bed flow.
- Clinical document lifecycle and supervised capture.
- Diagnostic order-to-result (first laboratory or imaging adapter with synthetic partner).
- Medication reconciliation/dispense workflow (no autonomous prescribing).
- Service/care-team census and operational command centre.

### EHS-3 — Cross-service operational expansion
- Nursing, perioperative, workforce, consult, transport and facilities.
- Pharmacy, transfusion, sterile processing and infection prevention.
- Procurement, stores, finance, HR and research/education workflows.

### EHS-4 — Partner interoperability
- Partner-specific HL7/FHIR/DICOM/LIS/RIS/PACS/pharmacy/ERP/HR conformance and reconciliation.

### EHS-5 — Institutional commissioning
- Department-owner validation, clinical safety, privacy/legal, security, business continuity, training, parallel-run and second-site installation/recovery.

## 13. Definition of done

A hospital service is implemented only when it has:
- approved institutional ServiceDefinition and capabilities;
- accountable service owner and verified role/credential constraints;
- process and data contracts with explicit authority;
- persistent state and domain-owned migrations (or verified external source adapters);
- executable APIs/workflows and bounded workers where necessary;
- complete audit/provenance and idempotent events;
- automation policy and human gates;
- exception, outage, recovery and manual fallback procedures;
- balanced service-level indicators;
- contract, integration, security, load and failure-injection test evidence;
- institution-approved commissioning evidence.

A department screen, a chatbot, a JSON Schema or a successful synthetic demo does not satisfy this definition.

## 14. Research and standards anchors

- WHO, *Recommendations on digital interventions for health system strengthening* (2019): evaluate benefits, harms, acceptability, feasibility, resources and equity; digital health does not replace a functioning health system.
- WHO, *Global Patient Safety Action Plan 2021–2030*: governance and point-of-care safety improvement across settings.
- ISO 7101:2023: healthcare quality-management system, leadership, risk, documented processes, workforce/patient safety and clinical/non-clinical performance.
- HL7 FHIR R5: candidate exchange resources such as Organization, Location, HealthcareService, PractitionerRole, Encounter, Task, ServiceRequest, DiagnosticReport, MedicationRequest, MedicationAdministration, Provenance and AuditEvent; actual partner version/profile is authoritative for each connection.
- IHE integration profiles: workflow-specific interoperability specifications for radiology scheduled workflow and laboratory testing workflow, among others.
- DICOM 2026 editions: imaging object, service-class and web-service definitions; security and authorization must be implemented using the applicable security parts and institutional architecture, not assumed from DICOMweb.
- ISO 15189:2022: medical laboratory quality and competence, including POCT applicability.
- ISO/IEC 27001:2022 and ISO 22301:2019: information-security and business-continuity management system anchors.

Full references, Mexican regulatory applicability and effective-date register are maintained in `docs/research/hospital-enterprise-service-evidence-review.md`.

## 15. Limitations

This is an enterprise operating architecture, not a clinical practice guideline or legal opinion. It defines how MEDFLOW should orchestrate and evidence work, not the clinical content of every specialty. Disease-specific protocols, thresholds, staffing ratios, service levels, formulary rules, eligibility criteria and professional scopes must be separately researched, approved by each institution and versioned. The catalogue is extensible: a hospital may combine, split, outsource, suspend or not provide services without changing the core product.
