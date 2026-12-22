# MEDFLOW — Integrated Intelligence Platform Strategy

**Baseline:** 17 December 2026  
**Status:** Integrated target strategy; delivery remains dependency- and evidence-gated  
**Primary market:** Public healthcare institutions and health networks in Mexico  
**Deployment invariant:** Institution-controlled on-premises runtime  
**Product thesis:** Hospital Operating & Intelligence System  
**Architecture invariant:** Domain-oriented modular monolith, Ports & Adapters, durable workflows, governed automation

## 1. Executive direction

MEDFLOW is an institution-controlled operating and intelligence platform that coordinates hospital work across patient access, administration, clinical documentation, diagnostics, beds, people, resources, governance and institutional performance.

The strategic move is not to add an AI chatbot to a hospital dashboard. It is to connect **institutional data -> contextual intelligence -> authorized action -> evidence and feedback** inside the hospital's own governance boundary.

MEDFLOW must:
- coexist with incumbent HIS/EHR/LIS/RIS/PACS/ERP systems before attempting replacement;
- run core workflows on the hospital LAN without mandatory public SaaS or internet egress;
- preserve institutional ownership and custody of data, keys, backups and policies;
- make every consequential workflow attributable, auditable, recoverable and testable;
- use AI to reduce administrative and documentation burden, not to bypass professional responsibility;
- expand from one measurable patient journey into a reusable hospital-wide operating layer.

This strategy extends—not replaces—the accepted product blueprint, hospital operating model, on-prem architecture, domain catalogue, engineering execution plan and Mexico market positioning documents.

## 2. Market and product positioning

**Positioning:** The institution-controlled operating and orchestration layer that helps each hospital run its work, connect its systems and produce reliable operational intelligence.

MEDFLOW is not initially:
- a national patient-record database;
- a big-bang replacement for every incumbent hospital system;
- a generic chatbot or standalone AI scribe;
- an autonomous clinician;
- a cloud service that requires identifiable hospital data to leave the institution.

The initial economic buyer group is hospital/network leadership, medical direction, nursing leadership, operations, medical records, IT/security, quality and finance. The first deployment should be one bounded workflow at one institution/facility with named executive, operational, clinical-governance and IT owners.

Public hospitals and networks remain the primary product and commercial design center. Private hospitals and clinics are a compatible secondary market, not a reason to fork the product.

## 3. Trend-to-product integration

| Market/technology trend | MEDFLOW translation | Delivery position | Explicit boundary |
|---|---|---|---|
| Vertical AI | Hospital-specific workflows, terminology, policies, role-aware workspaces and institutional knowledge | Core product direction | Do not sell a generic chat interface as the product |
| Agentic AI | Bounded agents that prepare, route and execute approved operational tasks through domain commands | Progressive, after durable Core and policy gates | No unrestricted agent access, raw SQL or autonomous clinical decisions |
| Multimodal AI | Document, image, text and later audio ingestion into evidence-linked candidate fields | Immediate product capability to design; model extraction is not yet implemented | Current ADT auto-fill is deterministic demo prepopulation, not OCR/AI |
| Sovereign / private AI | Local-first inference, institution-owned model configuration, policies, evaluation artefacts and data | Target runtime architecture | Do not claim ownership of a foundation model or regulatory compliance |
| Autonomous operations | End-to-end workflow orchestration, task ownership, SLAs, escalation and recovery | Core workflow engine and later bounded automation | Automation authority is action-specific, policy-bound and revocable |
| Healthcare interoperability | Source-of-truth registry, versioned FHIR/HL7/DICOM and legacy adapters | Progressive integration | A standard name does not prove an incumbent connector is compatible |
| Digital twins | Discrete-event capacity simulation, then operational state model and scenario analysis | Later, after reliable operational events and baseline data | No patient-specific physiological twin in the MVP |
| Computational medicine | Separately governed research workspace for imaging, pathology, laboratory and molecular datasets | Research/partner track | Not a diagnostic product without intended-use, clinical and regulatory validation |
| Physical AI / robotics | Governed adapters for devices, automated laboratories, pharmacy and logistics systems | Long-term integration capability | MEDFLOW does not directly control safety-critical devices by default |
| Resilient/edge infrastructure | On-prem deployment, offline-capable core workflows, local queues, recovery and local inference | Foundational requirement | External connectivity is optional and explicitly approved |

The trends are not nine independent products. They converge on the same platform primitives: identity, data contracts, provenance, policy, workflows, event handling, model governance and operational measurement.

## 4. Unified product architecture

MEDFLOW is organized as one institution-controlled platform with progressively activated capabilities.

### 4.1 Institutional data foundation

- Identity, organization, facility, service and contextual authorization.
- Patient identity and encounter references, with governed identity resolution.
- Domain-owned clinical and administrative records.
- Resource registry for beds, rooms, equipment and service capacity.
- Evidence/provenance ledger and amendment history.
- Source-of-truth registry and versioned interoperability adapters.
- Durable commands/events, outbox/inbox, idempotency and reconciliation.
- Governed analytical snapshots and metric definitions.

PostgreSQL remains the transactional system of record. Original documents/media belong in institution-controlled encrypted object storage under explicit retention and access policy. Queue messages should carry opaque references and minimum necessary metadata, not bulk PHI.

### 4.2 Capture and evidence pipeline

All intake channels use a common pipeline:

1. Receive a document, structured package, text, image, audio or approved system message.
2. Authenticate the source and enforce size, type, malware and tenant/facility/purpose controls.
3. Preserve the source artifact under institution policy; calculate integrity hashes and record custody metadata.
4. Extract candidate fields with source spans and extractor/model/version metadata.
5. Normalize terminology, units, dates and formats without erasing the original value.
6. Compare against authoritative sources and identify missing, stale, conflicting or ambiguous fields.
7. Present a review workspace with per-field provenance and explicit user decisions.
8. Commit only through an authorized domain command with concurrency, idempotency, audit and transactional outbox.
9. Preserve corrections and amendments; never silently overwrite an approved record.

Confidence must be calibrated for a defined task and evaluation set. A high model score does not establish patient identity, clinical correctness, source authority or permission to commit.

### 4.3 Hospital workflow and agent layer

A versioned workflow runtime coordinates events, tasks, dependencies, owners, SLAs, exception queues, approvals, cancellations and recovery. AI agents are optional participants in those workflows; they are not the workflow source of truth.

Initial agent families may include:
- Admission/document intake assistant.
- Clinical documentation drafting assistant.
- Patient-flow coordination assistant.
- Laboratory and imaging follow-up assistant.
- Medication/pharmacy workflow assistant.
- Administrative case and authorization assistant.
- Quality and operational analytics assistant.

Each agent receives a narrow tool set mapped to existing application use cases. Every command is re-authorized server-side against institutional identity, facility, purpose, object scope and current policy.

### 4.4 Institutional intelligence

The intelligence plane provides:
- operational dashboards and command-center projections;
- search and retrieval over content the user is authorized to access;
- descriptive analytics and data-quality monitoring;
- model and agent evaluation;
- validated forecasting and scenario analysis;
- research datasets only under separate purpose, approval and governance.

The command center is a read model, never a competing source of truth. It must show source, last-updated time, freshness and owner for each operational indicator.

### 4.5 Physical/edge integration

A later device-integration boundary may connect approved sensors, automated laboratories, pharmacy systems, transport robots and equipment registries. Device commands require their own protocols, authentication, hazard analysis, safety interlocks and vendor acceptance. The initial product only observes or coordinates through approved interfaces.

## 5. Product portfolio

Modules are commercial capabilities and domain boundaries, not an instruction to create one microservice per name.

| Product capability | Main scope | Commercial role |
|---|---|---|
| MEDFLOW Core | Institutional identity, patient/encounter references, resources, audit, events and policy | Mandatory platform foundation |
| MEDFLOW Flow | Admission, ADT, bed/resource state, tasks, handoffs and discharge barriers | Initial operational wedge |
| MEDFLOW Capture | Forms, document ingestion, structured extraction, provenance and review | Early productivity differentiator |
| MEDFLOW Clinical | Clinical documentation drafts, observations and continuity workflows | Progressive clinical workflow expansion |
| MEDFLOW Safety | Pathways, safety hooks, policy and governed escalation | Cross-cutting control capability |
| MEDFLOW Connect | HIS/EHR/LIS/RIS/PACS/ERP and legacy adapters | Integration and expansion |
| MEDFLOW Intelligence | Metrics, analytics, model governance and authorized research | Advanced institutional intelligence |
| MEDFLOW Command | Operational read models, capacity view and later digital-twin scenarios | Leadership/operations workspace |
| MEDFLOW Edge | On-prem installation, local inference, offline and device adapters | Deployment and infrastructure capability |

## 6. Initial wedge and demonstrable outcome

The first product increment must complete one bounded, end-to-end hospital journey:

**approved patient reference -> admission intake -> evidence-linked prefill -> human review -> encounter -> bed/resource command -> task/handoff -> audit and operational projection.**

The current repository contains important but bounded engineering slices:
- PostgreSQL-backed Core/ADT work on development branches;
- OIDC token verification and server-resolved institutional authorization in the Core slice;
- facility-scoped bed assignment with concurrency and transactional controls;
- an ADT auto-fill demonstration using synthetic in-memory data;
- a structured JSON source-preview adapter that is synthetic-only and transient.

The current UI prefill reads values already present in the demo registry. The structured source adapter compares synthetic candidate values and does not persist them. Neither is OCR, ASR, LLM extraction, a production HIS/EHR connector, or a production patient-data workflow.

The next integration must not bypass these boundaries. It must first define governed patient identity, source contracts, protected media custody, purpose/facility authorization, field-level provenance, retention, transactional write-back and institutional approvals.

## 7. Delivery sequence and dependency gates

This strategy crosswalk complements `docs/roadmap/implementation-roadmap.md` and `docs/roadmap/master-engineering-execution-plan.md`; those dependency-ordered plans remain the execution authority.

### P0 — Persisted hospital workflow foundation
- Reconcile and land the current Core, ADT, bed-management and intake PR stack.
- Complete institutional provisioning and identity/authorization lifecycle.
- Move the first end-to-end ADT journey onto authenticated PostgreSQL Core commands.
- Preserve transaction, RLS, idempotency, audit and outbox invariants.
- Establish object-storage, key-management, backup/restore and deployment contracts.
- Keep all test data synthetic until formal institutional gates are satisfied.

**Exit evidence:** reproducible PostgreSQL integration tests; no cross-tenant/facility access; concurrent bed-allocation safety; idempotent replay; audit/outbox atomicity; tested install, export and restore.

### P1 — Capture and supervised auto-fill
- Replace the transient JSON preview with a governed ingestion service, starting with structured input and deterministic document extraction.
- Add document custody, hashes, source spans, parser/extractor versions and field-level review state.
- Introduce OCR/ASR adapters only behind replaceable interfaces and task-specific evaluation.
- Keep candidate, reviewed, attested and approved facts distinct.
- Persist through domain commands only after identity and authorization gates.

**Exit evidence:** extraction benchmark on synthetic/authorized data; per-field provenance; ambiguity/conflict handling; human review; no silent overwrite; secure retention and deletion tests.

### P2 — Durable workflow and bounded agents
- Formalize workflow definitions, tasks, retries, deadlines, cancellation and replay.
- Introduce the agent runtime through typed tools that call domain use cases.
- Start with low-risk administrative drafting, classification, summarization and routing.
- Add action policy decisions: deny, defer, recommend, draft, execute or require human approval.
- Test prompt injection, tool authorization, duplicate requests and interrupted jobs.

**Exit evidence:** agents cannot escape granted scopes; all tool actions are authorized and auditable; no duplicate side effects; human approvals are attributable; operational metrics improve against baseline.

### P3 — Interoperability and institution-controlled AI runtime
- Build the source-of-truth registry and partner-specific FHIR/HL7/legacy contracts.
- Introduce a provider-neutral model gateway and local inference adapter.
- Keep external models disabled by default for identifiable or sensitive data.
- Implement role-filtered retrieval, model registry, evaluation sets and model/prompt/configuration versioning.
- Package deployment and upgrades for isolated hospital networks.

**Exit evidence:** approved connector contract tests; local operation with internet egress disabled; model fallback and failure behavior; no PHI leakage; software bill of materials, key custody and recovery evidence.

### P4 — Operational intelligence
- Establish governed metric catalogue, operational data quality and dashboards.
- Add descriptive and forecast analytics only after source freshness and metric definitions are trustworthy.
- Validate models on representative temporal and facility-held-out data.
- Monitor calibration, drift, bias and operational impact.

**Exit evidence:** reproducible metrics with denominator/source/freshness; external or temporal validation where appropriate; monitored model limitations; no predictive output silently becoming a clinical order.

### P5 — Hospital digital twin
- Begin with discrete-event simulation using measured institutional arrival/service distributions.
- Reconcile simulation outputs with real operational data and quantify uncertainty.
- Progress to a live operational state model and scenario analysis for capacity, beds, staffing, diagnostics and discharge.
- Keep optimization outputs advisory until institution-approved.

**Exit evidence:** calibrated against observed data; scenario assumptions visible; uncertainty reported; decisions reviewed by accountable operations owners.

### P6 — Research, computational medicine and ecosystem
- Establish separately authorized research workspaces and dataset lineage.
- Add imaging, pathology, laboratory and molecular data only under specific research/clinical governance.
- Build validation partnerships before clinical intended-use claims.
- Add device/robotics adapters only after vendor protocol and safety review.

**Exit evidence:** approved protocol/purpose, minimized dataset, reproducible cohort, model card, validation and regulatory review appropriate to intended use.

No phase receives a calendar commitment until dependencies, institutional owners, budget and acceptance conditions are known.

## 8. Automation and clinical authority model

| Action class | MEDFLOW default | Required control |
|---|---|---|
| Read and summarize authorized records | Automated response | Contextual access, source and freshness |
| Classify documents or extract candidate fields | Draft/candidate | Provenance, uncertainty, task-specific evaluation |
| Prepare forms or notes | Draft only | Human review/attestation before approval |
| Route a task or send an approved reminder | Conditional execution | Policy, permission, idempotency, audit and recovery |
| Change patient identity or merge records | Human adjudication | Separate identity authority and dual review where policy requires |
| Allocate beds or other consequential resources | Recommendation/approval | Authorized operational owner and institution policy |
| Commit procurement or finance actions | Approval required | Delegated authority and transaction controls |
| Predict clinical risk or stratify patients | Validated decision support only | Intended-use, clinical governance, validation, monitoring and regulatory assessment |
| Diagnose, prescribe, treat, override triage or clinically sign | Not autonomously executable | Authorized professional remains accountable |

Missing, stale, conflicting or low-quality data must reduce automation authority. Confidence alone never authorizes action. Institutional configuration may be more restrictive than product defaults, never less restrictive than hard safety boundaries.

## 9. Business model and commercial packaging

Commercial model should match institutional procurement and operational deployment:
- institutional software license or subscription with explicit on-prem scope;
- implementation, installation and workflow configuration;
- interoperability adapter implementation and recurring maintenance;
- annual maintenance, security updates and supported-version commitments;
- training, enterprise support and service-level agreements;
- advanced analytics/research workspace licensing under separate governance.

Do not base revenue on sale of identifiable patient data or unapproved secondary use. Model total cost of ownership: infrastructure, installation, integration, training, operations, support, upgrades and exit/export.

The first sales motion is a bounded pilot with baseline measurement, named sponsor, operational owner, IT/security counterpart, clinical-governance counterpart, approved data scope, acceptance metrics and an exit plan. Expansion follows measured value and supportability, not the number of modules shown in a demo.

## 10. Product metrics

Every pilot should capture a baseline and post-deployment measurement for:
- staff minutes per admission and per document;
- duplicate-entry and correction rates;
- identity discrepancies and unresolved matches;
- time from operational event to census projection;
- percentage of tasks with owner and due time;
- transfer, bed-turnover and discharge-barrier duration;
- diagnostic turnaround and critical-result acknowledgement;
- integration lag, error, replay and reconciliation rates;
- workflow completion and abandonment;
- agent acceptance, correction, override and escalation rates;
- model task-level accuracy, calibration and subgroup performance;
- deployment time, support burden, uptime and recovery time.

Do not infer improved clinical outcomes from administrative throughput metrics. Do not claim savings, TAM, clinical effectiveness or competitive superiority without primary evidence.

## 11. Funding and partnership readiness

MEDFLOW should approach accelerators and strategic partners with evidence, not a list of technology trends. The strongest future case will include:
- a working, governed end-to-end workflow;
- a hospital/department pilot with baseline and measured improvement;
- repeatable on-prem installation and support;
- documented interoperability and security controls;
- a clear data-custody model;
- a scalable expansion path from facility to network;
- a focused explanation of why domain workflows and institutional integration create defensibility.

YC and generalist accelerators may fit the software and workflow platform; health-focused accelerators, hospital innovation programmes and research partners may fit clinical validation; NVIDIA-style programmes may support eligible compute/AI workloads. Programme eligibility, current calls, funding terms and availability must be rechecked at application time. Credits, mentorship and accelerator investment are different forms of support.

## 12. Explicit non-goals and unresolved decisions

Not in the initial release:
- foundation-model training from scratch;
- a vector database selected before retrieval requirements and benchmarks;
- mandatory Kubernetes, microservices or an external event broker;
- a public-cloud runtime or hosted identity/database dependency;
- unrestricted agent autonomy;
- patient-specific physiological digital twins;
- autonomous clinical decision-making;
- direct device actuation without device-specific safety engineering.

Defer vendor/model/database/robotics choices to separate ADRs after threat modelling, workload measurements, institution constraints and comparative evaluation.

## 13. Source-of-truth documents

- Product and business blueprint: `docs/product/medflow-product-blueprint.md`
- Hospital operating system strategy: `docs/strategy/hospital-operating-system.md`
- Mexico market and positioning: `docs/strategy/mexico-market-and-positioning.md`
- Core reference architecture: `docs/architecture/core-reference-architecture.md`
- Domain boundaries: `docs/architecture/core-domain-boundaries.md`
- Definitive on-prem architecture: `docs/architecture/definitive-onprem-architecture.md`
- AI agent runtime and governance: `docs/architecture/ai-agent-runtime-and-governance.md`
- ADR-014: `docs/adr/ADR-014-governed-agentic-and-institution-controlled-ai.md`
- Implementation roadmap: `docs/roadmap/implementation-roadmap.md`
- Master engineering execution plan: `docs/roadmap/master-engineering-execution-plan.md`

If documents disagree, accepted product decisions and the master protocol's safety, evidence, data-custody and delivery invariants prevail. Amend conflicts through an ADR; do not silently bypass them.
