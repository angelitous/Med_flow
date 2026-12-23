# MEDFLOW Global Healthcare Infrastructure — Enterprise Reference Architecture

**Version:** 1.0  
**Status:** Proposed target architecture. Implementation status remains governed by the existing engineering, commissioning and quality records.  
**Baseline:** On-premises / institution-controlled; integrated hospital operating platform; adaptive, risk-bounded automation; public-sector beachhead; private-sector compatibility.

> This document composes the existing MEDFLOW core, institutional bootstrap, hospital network operator, interoperability, workflow, security and company operating designs. It does not replace their detailed contracts or imply that every target capability is implemented, validated, certified or production-ready.

## 1. Executive architecture decision

MEDFLOW is a **federated healthcare infrastructure platform** composed of institution-controlled execution nodes, an explicitly authorized network-coordination layer and a separate MEDFLOW operator control plane.

The platform is delivered through independently activatable product lines:

1. **MEDFLOW OS** — hospital operations and clinical workflow execution.
2. **MEDFLOW Network** — authorized exchange and coordination across facilities and organizations.
3. **MEDFLOW Intelligence** — operational analytics, clinical decision support and governed predictive systems.
4. **MEDFLOW Access** — patient, community and remote-care workflows.
5. **MEDFLOW Research** — controlled cohorts, evidence and model-evaluation infrastructure.
6. **MEDFLOW Infrastructure Operations** — installation, integration, commissioning, lifecycle, support and release operations.

The platform is not a replacement-first EHR, generic chatbot, central patient-data lake or collection of customer-specific code forks. It is an integration and execution layer that can become the system of record for explicitly selected workflows while coexisting with incumbent HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, HR, finance and medical devices.

### Non-negotiable architecture properties

- Institution-controlled custody of identifiable clinical data by default.
- Authorization scope resolved by the server: tenant, facility, purpose and actor.
- One authoritative write owner per aggregate or resource.
- Modular monolith for the initial transactional core; separately supervised workers for durable and resource-intensive work.
- Versioned domain contracts and explicit partner adapters.
- Local operation and safe degraded modes without mandatory cloud connectivity.
- Network coordination without a central shadow EHR.
- Separation of source evidence, extracted candidates, approved clinical facts and model predictions.
- Human authority for consequential clinical decisions and controlled autonomy for administrative processes.
- Repeatable commissioning, upgrade, rollback, backup and exit.
- No sale, resale or default secondary use of patient data.

## 2. Business architecture: products and value streams

### 2.1 Product lines

| Product line | Buyer / accountable owner | Primary user | Core value | Initial boundary |
|---|---|---|---|---|
| MEDFLOW OS | Hospital / health authority | Clinical, nursing, admissions, administration | Connect and execute a patient journey across services | ADT, encounters, beds, tasks, documentation and handoffs |
| MEDFLOW Network | Network / health authority / hospital group | Network operations and participating facilities | Coordinate authorized referrals, capacity and continuity | Facility/service registry, referral and transfer coordination |
| MEDFLOW Intelligence | Institution / network | Clinicians, operations, quality and research | Convert governed data into actionable evidence | Descriptive analytics first; predictive clinical functions gated |
| MEDFLOW Access | Provider network / program sponsor | Patients, community teams and remote clinicians | Extend access and maintain follow-up | Patient communication, appointment and follow-up workflows |
| MEDFLOW Research | Institution / research sponsor | Researchers, data stewards and reviewers | Reproducible cohorts, evaluation and evidence | Synthetic and specifically authorized research datasets |
| Infrastructure Operations | Contracting institution | IT, biomedical engineering and MEDFLOW delivery | Reduce installation and lifecycle cost | Discovery, adapters, commissioning, support and upgrades |

A product line is a commercial packaging boundary, not permission to create a separate patient database or duplicate domain logic. Product lines share identity, policy, event, audit and integration foundations.

### 2.2 Value streams

1. **Access-to-disposition:** identify → register → triage → assess → order → treat → admit/transfer/discharge → follow up.
2. **Diagnostic-to-decision:** order → schedule/acquire → validate source and quality → interpret → review/sign → distribute result → reconcile.
3. **Workforce-to-care delivery:** credential → assign scope → allocate team → task/handoff → document completion → close/review.
4. **Request-to-resolution:** receive request → classify → authorize → route → gather evidence → approve → execute → reconcile → close.
5. **Resource-to-service availability:** inventory/asset state → demand → reservation/requisition → fulfillment/maintenance → availability confirmation.
6. **Facility-to-network continuity:** identify receiving capability → authorize referral → transmit minimum necessary context → acknowledge → deliver care → return outcome.
7. **Evidence-to-improvement:** capture → quality assessment → governed transformation → evaluation → approval → controlled release → monitoring.

Every value stream defines its entry event, accountable owner, completion condition, cancellation path, service-level clock, manual fallback and measurable outcome.

## 3. Enterprise logical architecture

~~~mermaid
flowchart TB
  subgraph CHANNELS["Experience and access"]
    CLIN["Clinical workspace"]
    OPS["Operations / administration workspace"]
    PAT["Patient and community access"]
    NETUI["Network command workspace"]
    API["Institution and partner APIs"]
  end

  subgraph EXEC["Institution execution plane"]
    IAM["Identity, scope and trust"]
    CORE["Domain core and workflows"]
    INTEROP["Interoperability gateway and adapters"]
    DATA["Institutional data and evidence custody"]
    WORKERS["Durable workers and schedulers"]
    LOCALAI["Local AI gateway and approved inference"]
  end

  subgraph FED["Federated coordination plane"]
    REG["Facility / service / workforce registries"]
    REF["Referral and transfer coordination"]
    CAP["Permitted capacity coordination"]
    EXCHANGE["Authorized health information exchange"]
    AGG["Disclosure-controlled aggregate intelligence"]
  end

  subgraph OP["MEDFLOW operator control plane"]
    RELEASE["Signed releases and configuration catalogue"]
    FLEET["Node inventory and service health"]
    SUPPORT["Support, incident and entitlement operations"]
    MODEL["Approved model and evaluation artifacts"]
  end

  CHANNELS --> EXEC
  CORE <--> DATA
  CORE <--> WORKERS
  INTEROP <--> CORE
  LOCALAI <--> DATA
  EXEC <--> FED
  OP --> EXEC
  OP --> FED
  OP -. "No default PHI replication" .-> DATA
~~~

The diagram is a logical architecture, not a required microservice deployment. The first institution runtime is a domain-oriented modular monolith with bounded workers. Network and operator capabilities are separate trust and data-governance planes; they may be deployed on institution-controlled or separately contracted infrastructure.

## 4. Runtime topology and trust boundaries

### 4.1 Plane A — Institution Execution Plane

Each participating institution operates a locally governed MEDFLOW node inside its approved network and data-custody boundary.

**Logical components**

- Web workspaces and local API gateway.
- MEDFLOW Core application runtime.
- Institutional identity-provider integration.
- PostgreSQL transactional database and module-owned schemas.
- Encrypted object storage for source documents, diagnostic media and evidence.
- Durable workflow runtime, transactional outbox/inbox and bounded workers.
- Interoperability adapters and partner-connection supervisors.
- Local AI gateway and institution-approved inference targets.
- Audit, security telemetry, local observability and backup agents.
- Local release verification and commissioning agent.

One node may serve one hospital or a group of facilities, depending on governance, capacity, network segmentation and data ownership. A facility is not automatically a tenant. The institutional profile must define the legal organization, tenant boundary, facilities, service units, permitted sharing and administrative authority.

**Required behavior**

- Critical local registration and documentation workflows remain available during loss of regional or external connectivity, subject to the institution's approved downtime policy.
- External acknowledgement must never be fabricated when a partner system is unavailable.
- Queues, retries, object storage and local caches are bounded.
- Local audit and source evidence remain under institution custody.
- A remote control-plane outage must not stop approved local clinical operations.
- The institution can revoke remote coordination without losing local records or workflows.

### 4.2 Plane B — Federated Network Coordination

This plane coordinates participating nodes only for explicit, authorized purposes.

Permitted capabilities include:
- Facility, service and capability directories.
- Referral and transfer state coordination.
- Cross-facility task handoff using opaque case references.
- Approved patient-identity resolution workflows.
- Capacity queries with defined freshness and disclosure rules.
- Terminology and partner-directory services.
- Reconciliation of delayed, duplicated and conflicting messages.
- Approved aggregate operational and population indicators.

It is **not** a central HIS/EHR and must not become a shadow patient database. Default network payloads exclude direct identifiers, clinical note content, raw images, audio, ECG waveform bytes and unrestricted event streams. Query-time access to a source institution is preferred where lawful and operationally feasible. Any replicated data set needs a documented purpose, data controller/processor roles, legal basis, minimum necessary fields, retention, access policy and exit procedure.

### 4.3 Plane C — MEDFLOW Operator Control Plane

This plane enables MEDFLOW to operate the contracted software service without routine access to clinical content.

It may hold:
- Customer, contract, entitlement and deployment inventory.
- Node identity and software-version inventory.
- Signed release and configuration metadata.
- Compatibility, vulnerability and patch status.
- Service health, queue age, resource saturation and connector status, minimized to avoid patient data.
- Support cases and approved, time-bounded remote-session records.
- Model artifact signatures, version metadata and evaluation summaries.
- Aggregated service metering and invoice evidence.

It must not provide unrestricted remote shell, arbitrary database access, unrestricted clinical-record access or a global administrator with implicit authority across hospitals. Remote support is customer-approved, time-bounded, recorded, least-privilege and revocable.

### 4.4 Plane D — MEDFLOW Engineering and Governance

The company operates separate systems for source control, CI/CD, artifact signing, SBOM, vulnerability management, model registry, quality management, incident/CAPA, customer delivery, finance and contract management.

Engineering environments use synthetic or specifically approved data. PHI must not enter developer logs, public issue trackers, general analytics or test fixtures. Customer data is not used to train general or MEDFLOW models by default.

## 5. Domain architecture and ownership

The existing domain catalogue remains the starting catalogue of MEDFLOW Core contexts. The enterprise capability map groups these and future contexts into business products without collapsing their ownership.

| Domain / bounded context | Owns | Does not own |
|---|---|---|
| Organization & tenancy | Tenant, organization, facility, service-unit and institutional profile | Clinical records |
| Identity & authorization | Actor, membership, role, scope, credential binding and authorization decision | Patient identity |
| Patient identity | Local patient reference, identifiers, identity-match cases and adjudication | Clinical facts or encounters |
| Patient administration / ADT | Encounters, admission, transfer, discharge and location history | Clinical interpretation |
| Workforce & care teams | Staff profile linkage, assignment, credentials, service scope and team lifecycle | Clinical note content |
| Clinical record & evidence | Documents, facts, revisions, attestations and evidence lineage | External source records |
| Capture & intake | Original capture manifests, extraction runs, candidate facts and review decisions | Automatic acceptance into the clinical record |
| Workflow & task execution | Workflow definitions, instances, tasks, deadlines, handoffs and retries | Owning domains' business state |
| Patient safety & pathways | Safety policy, pathway stage, findings, escalation and review | Autonomous treatment authority |
| Diagnostic and device integration | Device endpoints, acquisition metadata, diagnostic media links and result interfaces | Final physician interpretation |
| Medication and pharmacy | Medication orders, reconciliation, dispensing/administration interfaces and inventory mappings | Clinical authority outside its defined medication workflow |
| Resource and facility operations | Beds, rooms, equipment, maintenance and service availability | Financial ledger |
| Supply and logistics | Catalogues, stock movements, requisitions, fulfillment and traceability | Supplier's external system of record |
| Finance and administration | Financial cases, budgets, cost allocation and administrative evidence | Clinical source of truth |
| Interoperability | Partner profiles, endpoint configuration, mappings, inbound/outbound transactions and reconciliation | The partner's authoritative data |
| Network coordination | Cross-facility workflow state and authorized registry references | A universal shared patient record |
| Operational intelligence / PISET | Versioned measures, snapshots, aggregate projections and analytical lineage | Command authority over source records |
| Clinical intelligence | Feature/measurement lineage, model predictions, uncertainty and clinician feedback | Physician diagnosis, order or signature |
| Research workspace | Protocol, cohort, dataset manifest, analysis run and disclosure decision | Unapproved secondary use of care data |
| Access and communications | Patient-facing requests, messaging and follow-up workflow | Identity adjudication or clinical decision authority |

### 5.1 Ownership invariants

1. One bounded context owns each authoritative write model.
2. Cross-context mutations are commands to the owning context, never direct SQL writes to another context's tables.
3. Read models may combine contexts but cannot authorize commands.
4. Patient, encounter, facility, actor and external identifiers remain separate concepts.
5. Fuzzy identity matches create review cases; no automatic patient merge.
6. An approved clinical correction creates a new revision with reason, actor and provenance.
7. Missing, negative, unknown, not assessed, conflicting and not applicable are distinct states.
8. Administrative evidence does not automatically become a clinical fact.
9. Research derivatives are separate assets with protocol, release and lineage.
10. Every institution-facing action is scoped to tenant, facility, purpose, actor and current authorization.

## 6. Application composition and service extraction policy

### 6.1 Initial composition

Use a **domain-oriented modular monolith with Ports and Adapters** for the transactional core.

- One versioned application release for the first integrated workflows.
- Module-owned application services, domain model, repository interfaces and migrations.
- PostgreSQL schemas may share a cluster, but table ownership is enforced.
- HTTP/API, database, identity provider, object storage, device protocols, partner systems and inference engines are adapters behind explicit ports.
- Workers run as separately restartable processes and use the same contracts and authorization model.
- A lightweight, institution-managed reverse proxy provides ingress; Kubernetes, Kafka and database-per-service are not prerequisites.

This preserves atomic local workflows and keeps operational overhead manageable for hospitals with limited IT capacity.

### 6.2 When to extract a bounded context or worker

Extraction is permitted only with measured evidence of at least one of:

- Sustained resource contention and distinct scaling requirements.
- Required fault isolation to protect patient registration, clinical documentation or other critical functions.
- A separate security, key-custody or data-residency boundary.
- Independent release cadence imposed by a partner or regulatory boundary.
- A high-volume or hardware-bound process such as media processing, signal ingestion or inference.
- An independently staffed operational owner and support/on-call capability.

Every extraction requires an ADR, stable API/event contracts, explicit data ownership, migration and rollback plan, observability, backup/restore, failure-injection tests and institutional approval.

## 7. Data architecture and source-of-truth policy

### 7.1 Data zones

| Zone | Contents | Authority and controls |
|---|---|---|
| Transactional domain stores | Patient references, encounters, tasks, clinical documents and institution configuration | Authoritative only for records explicitly owned by MEDFLOW |
| Source evidence/object custody | Original media, documents, device files and partner payloads | Immutable source object; hash, provenance, retention and legal hold |
| Integration ledger | Partner transaction, external ID mapping, status, retry and reconciliation | Operational evidence of exchange; partner remains authoritative for its source records |
| Time-series / signal store | Telemetry and high-frequency samples | Source samples plus acquisition context; derived features remain separate |
| Operational read models | Census, bed views, dashboards and queue projections | Rebuildable; never a write authority |
| Analytics / research zone | Approved de-identified or otherwise authorized derivatives | Protocol-, purpose- and disclosure-controlled |
| Audit and provenance | Actor, action, source, time, policy, correlation and integrity evidence | Append-only, separately authorized and retained |

### 7.2 Resource authority register

For every exchanged resource, the institutional profile must declare:
- Resource type and local identifier.
- Authoritative source system.
- Read/write direction and allowed operations.
- Mapping and terminology version.
- Freshness and staleness behavior.
- Conflict owner and reconciliation procedure.
- Retention and legal-hold policy.
- Data classification and purpose.
- Downtime behavior.

MEDFLOW must not assume it is authoritative for an existing institution's patient demographics, medication, laboratory result or financial ledger merely because it can receive them.

### 7.3 Patient longitudinal view

A longitudinal patient view is a governed projection over records that remain owned by their source domains. Each item carries source, author, timestamps, status, version, encounter link, confidence/quality metadata and access basis. Conflicting values remain visible as conflicts until an authorized resolution occurs; the platform does not silently select a winner.

## 8. API, event and workflow contracts

### 8.1 API boundaries

- /core/v1/*: persisted institutional core commands and queries.
- Partner endpoints: adapter-specific ingress/egress with explicit version and partner identity.
- Network coordination APIs: separate scope and authorization from local Core APIs.
- Administrative commissioning APIs: require dedicated setup permissions and signed profile revisions.
- Clinical intelligence APIs: return candidate findings/predictions with intended use, model version, data watermark, uncertainty and review state.

The path names above are logical namespaces. Existing routes and contracts remain authoritative until changed through reviewed migrations and versioned compatibility tests.

### 8.2 Event envelope

All cross-context events use a versioned envelope consistent with the existing CloudEvents-oriented contracts:

- event ID and type;
- schema version;
- source and occurred-at time;
- tenant and aggregate reference;
- actor/service identity;
- correlation and causation IDs;
- policy/purpose reference where relevant;
- minimal payload with opaque resource references.

Do not include full clinical narratives, direct identifiers, waveform bytes, images, audio, credentials or secrets in generic event payloads, headers, logs, metrics or trace attributes.

### 8.3 Delivery semantics

- Domain mutation + outbox row + idempotency result + audit reference commit atomically in one local transaction.
- Dispatch is at-least-once. A publisher may deliver twice after losing an acknowledgement.
- A consumer persists its inbox/dedup record and business effect atomically.
- Ordering is guaranteed only within an explicitly defined aggregate or partition; global ordering is not assumed.
- Retries are bounded with exponential backoff, jitter, deadline, maximum attempt count and dead-letter/quarantine handling.
- Reconciliation is a first-class workflow, not an operator script that silently rewrites state.

### 8.4 Cross-domain workflows

A multi-domain process is a durable workflow/saga. Each step calls the owning context and records command outcome. Long-running external operations have explicit pending, acknowledged, rejected, timed-out, compensation-required and terminal states as appropriate. Compensation is a new auditable action, not erasure of the original operation.

Human approvals are separate tasks with actor authority, expiry, evidence and expected-version checks. Workflow definitions are versioned; an active patient episode retains the version under which it started unless a controlled migration is approved.

## 9. Interoperability architecture

MEDFLOW uses an anti-corruption layer: external standards and vendor payloads are mapped into versioned internal contracts; vendor-specific fields do not leak into the domain model.

### 9.1 Protocol and standard families

| Boundary | Preferred mechanisms |
|---|---|
| Hospital ADT/order/result messaging | HL7 v2 and negotiated IHE profiles |
| Clinical REST exchange | HL7 FHIR R4/R5 according to partner CapabilityStatement and implementation guide |
| Diagnostic images and structured imaging workflow | DICOM and applicable IHE profiles |
| ECG and device waveform exchange | DICOM Waveform where supported; documented manufacturer formats otherwise |
| Terminology | LOINC, SNOMED CT, ICD-10/ICD-11 as applicable, UCUM and institution catalogues |
| Identity | OIDC/OAuth2, institution IdP, scoped service credentials and mTLS |
| External APIs | Versioned REST/JSON with JSON Schema/OpenAPI contracts |

FHIR R5 is the current published HL7 FHIR specification, while R4 remains an available published release. MEDFLOW must negotiate and test the partner's version rather than force a universal upgrade. See the [FHIR version directory](https://hl7.org/fhir/directory.html), [FHIR R5](https://hl7.org/fhir/R5/) and [FHIR R4](https://hl7.org/fhir/R4/).

OpenHIE is the reference pattern for registries, business-domain services and an interoperability layer that authenticates, routes, transforms, monitors and reconciles exchanges. MEDFLOW should reuse these architectural patterns rather than present itself as an alternative standard. See [OpenHIE Framework](https://ohie.org/framework/) and the [Interoperability Layer design](https://openhim.org/docs/dev-guide/design-overview/).

### 9.2 Adapter lifecycle

Every partner adapter must have:
1. Partner owner, source-system identity and approved connection purpose.
2. Declared protocol, version, endpoint, identity and egress allowlist.
3. Mapping specification and source authority for each resource.
4. Contract fixtures and positive/negative conformance tests.
5. Synthetic sandbox and shadow-read phase.
6. mTLS or equivalent approved service authentication.
7. Timeout, rate limit, retry, circuit-breaker and quarantine policies.
8. Reconciliation and duplicate-delivery behavior.
9. Audit and operational dashboard.
10. Signed configuration, controlled promotion and revocation procedure.

A connector is not production-ready because a TCP connection succeeds. It must prove identity, authorization, protocol conformance, data mapping, failure handling and reconciliation.

## 10. Institutional discovery, commissioning and adaptation

The Institutional Bootstrap & Adaptation Plane is a product capability, not a hidden one-time implementation script.

### 10.1 Adaptation lifecycle

~~~text
Signed release + pinned dependencies + SBOM
    -> host preflight
    -> institution profile discovery (read-only)
    -> authorized capability inventory
    -> source-of-truth and interface mapping
    -> proposed institution profile
    -> human/institution review and approval
    -> synthetic contract and security tests
    -> staging / shadow operation
    -> controlled activation by workflow
    -> monitored commissioning
    -> periodic revalidation
~~~

### 10.2 Discovery boundaries

Discovery may inspect only authorized systems and interfaces. It must not scan arbitrary networks, change production configuration, retrieve clinical records or create accounts without explicit institutional authority.

The engine discovers and records:
- Organization, facilities, units, roles and service catalogues.
- Existing HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, HR and CMMS capabilities.
- OIDC issuer/claims and approved service identity.
- HL7/FHIR/DICOM versions and supported profiles.
- Network zones, DNS, certificates, outbound routes and host resources.
- Backup, restore, object storage and observability capabilities.
- Local workflow definitions, approval points and manual fallbacks.

The output is a versioned profile proposal with unknowns, confidence, test evidence and approval requirements. "Automatic adaptation" means reducing discovery and configuration labor; it does not mean automatic authority to modify a hospital.

### 10.3 Commissioning gates

A production node must pass: host and dependency verification; identity and scope negative tests; RLS and cross-tenant tests; interface conformance; idempotency/outbox/inbox; outage and queue-saturation tests; backup restore and data export; certificate rotation and revocation; monitoring and incident playbooks; user acceptance; clinical safety and intended-use approval where applicable; and institution sign-off.

## 11. Intelligence architecture

### 11.1 Shared intelligence platform

The intelligence platform provides common governance services:
- Dataset and feature lineage.
- Feature computation with source watermark and quality state.
- Model registry and intended-use record.
- Local inference gateway and resource limits.
- Versioned evaluation and calibration reports.
- Explainability and uncertainty metadata.
- Clinical review and feedback capture.
- Drift, latency, failure and performance monitoring.
- Release approval, canary, rollback and retirement.

A shared runtime does not imply a shared model or shared training data. Models remain task-, population-, device- and institution-specific where necessary.

### 11.2 Separate intelligence families

| Family | Typical methods | Initial authority |
|---|---|---|
| Administrative automation | Rules, workflow engine, constrained LLM extraction | Draft/route/prepare; execute only under granted policy |
| Operational intelligence | Queueing, forecasting, optimization and rules | Recommend or execute reversible low-risk actions |
| Diagnostic intelligence | Signal/image processing and validated ML | Candidate finding for qualified professional review |
| Longitudinal patient intelligence | Time-series, survival, risk and multimodal models | Risk estimate with event and horizon defined |
| Population intelligence | Aggregation, epidemiology and resource models | Approved aggregate reporting |
| Research intelligence | Cohort, statistical and ML pipelines | Research-only until separately validated and released |

### 11.3 Patient digital twin maturity

The phrase "digital twin" is restricted to a defined model and evidence level:

- **Level 0 — Longitudinal record:** linked observations and events with provenance; no claim of a simulated physiological twin.
- **Level 1 — Estimated state:** a time-indexed estimate of selected physiological variables, with quality and uncertainty.
- **Level 2 — Predictive state:** a validated event-specific risk estimate with population, time horizon, calibration and intended-use boundaries.
- **Level 3 — Mechanistic simulation:** a patient-parameterized mechanistic model validated against independent measurements for a specified use.

A unified dashboard does not make a validated digital twin. A predictive score does not prove a causal or mechanistic representation. Each organ-system model must declare signals, missingness, device compatibility, population, time horizon, outcomes, confounders and prospective validation plan.

### 11.4 Clinical feedback and model learning

Clinical feedback is captured as an immutable, attributable event:
- original model output and version;
- available-data watermark at prediction time;
- reviewer identity and scope;
- confirm / reject / modify / uncertain decision;
- evidence reference and rationale;
- final adjudicated diagnosis/outcome;
- treatment and follow-up where authorized.

Feedback enters a governed evaluation dataset. It does not directly update a production model. Training, recalibration and deployment require a separate protocol, data permission, leakage-safe patient/time splits, external or prospective validation, model-risk review and release approval.

## 12. Automation authority and safety policy

Automation is governed by **impact, reversibility, data quality, freshness, confidence, authority and operational context**—not by a single global autonomy setting.

| Class | Examples | Permitted behavior |
|---|---|---|
| A0 — Observe | Census projection, queue visibility, missing-data detection | Read and report |
| A1 — Prepare | Draft note, prefill, classify a request, prepare a referral | Create a reviewable candidate |
| A2 — Reversible administrative execution | Route a non-clinical task, send an approved reminder, create a maintenance work order | Execute under institution policy with audit and rollback path |
| A3 — Consequential operational action | Bed assignment, transfer coordination, supply allocation | Execute only with explicit constraints, accountable owner and required approval |
| A4 — Clinical decision support | Diagnostic/risk alert or treatment recommendation | Recommend; clinician retains clinical decision authority |
| A5 — Reserved clinical act | Diagnosis attestation, prescription, treatment, triage override, clinical signature | No autonomous execution under this architecture |

For every automated command record: policy version, actor/service principal, authorizing scope, inputs and data freshness, rule/model version, expected state, idempotency key, outcome, reversibility and escalation. Emergency break-glass is separate, time-limited and fully audited.

## 13. Security, privacy and trust architecture

### 13.1 Zero-trust assumptions

No user, device, worker, node or network location is trusted implicitly. Authentication and authorization are evaluated for each resource and action. This is aligned with [NIST SP 800-207 Zero Trust Architecture](https://csrc.nist.gov/pubs/sp/800/207/final).

### 13.2 Required controls

- OIDC/OAuth2 for users; separate workload identities for services.
- mTLS between institution nodes, partner adapters and approved network services.
- Institution-approved CA roots, certificate lifecycle, egress allowlists and revocation.
- Server-derived tenant, facility, department, purpose and actor scope; UI headers never grant access.
- PostgreSQL RLS as defense in depth, with non-owner runtime roles and transaction-local context.
- Encryption in transit and at rest; institution-held or institution-controlled key custody.
- Secrets isolation, key rotation, least privilege and privileged-access review.
- Append-only audit and provenance, separate permissions for audit review/export.
- Minimized telemetry and event payloads; no PHI in generic traces, logs, metrics or exception messages.
- Data-flow inventory, retention, legal hold, export and verified disposition.
- Signed configuration and artifacts; SBOM, dependency pinning, vulnerability response and rollback.
- Threat modeling, adversarial tests, restore drills and incident exercises.

Use [ISO 27799:2025](https://www.iso.org/standard/84647.html) as a health-sector security-control reference alongside the institution's applicable legal and regulatory obligations. Referencing a standard does not assert certification or compliance.

### 13.3 Network data minimization

The operator plane receives only the minimum telemetry needed to operate the contracted service. Any exception for clinical or identifiable data requires documented institution instructions, lawful basis, data-protection assessment, security design, access approval, retention and an exit path. Pseudonymization alone does not make data anonymous.

## 14. Resilience, offline operation and disaster recovery

Every capability declares a service class and downtime behavior.

| Service class | Examples | Required degraded behavior |
|---|---|---|
| Critical local workflow | Registration, encounter documentation, local task visibility | Continue approved local operations; queue outbound integration |
| High-priority local service | Diagnostic result ingestion, medication interfaces | Preserve source payload; show stale/unavailable state; reconcile later |
| Network-dependent coordination | Cross-facility referral, shared capacity | Mark pending; do not imply receiver acceptance |
| Analytical / research | Population aggregates, model evaluation | Pause or use last approved snapshot with timestamp |
| Operator management | Release catalogue, fleet health, entitlement | Local clinical execution unaffected by control-plane outage |

The institution sets RPO/RTO by service class and clinical/business impact. MEDFLOW must measure those targets with restore and recovery drills; it must not publish generic uptime or recovery promises without evidence.

Offline synchronization must address duplicate, delayed, reordered, conflicting and revoked events. Conflicts are quarantined for reconciliation; silent last-write-wins is not permitted for patient identity, clinical facts, signatures, medication or other consequential records.

## 15. Observability and service operations

Telemetry is partitioned into technical, integration, workflow and clinical-safety domains. Dashboards must not turn patient-level details into general operations telemetry.

Minimum operational measures:
- API error and latency by route class.
- Database saturation and transaction failures.
- Queue depth, oldest-message age, retry and dead-letter counts.
- Adapter success, conformance, latency, stale-source and reconciliation state.
- Certificate expiry, revocation and node identity health.
- Backup age, restore evidence and storage headroom.
- Workflow age, SLA breach, blocked task and escalation counts.
- Model version, inference latency, rejection, uncertainty, drift and performance by approved cohort.
- Security incidents, privileged actions and access-review exceptions.

SLOs are established per contract after capacity characterization. Do not invent a platform-wide 99.9% promise before measuring target hardware, local staffing, maintenance windows, dependencies and recovery evidence.

## 16. Quality, clinical safety and regulatory lifecycle

Every capability has:
- Intended use and non-intended use.
- Buyer, user and accountable institutional owner.
- Source-of-truth and data classification.
- Risk/hazard analysis and human-authority boundary.
- Requirements with verification traceability.
- Interface and contract tests.
- Representative synthetic and integration simulation.
- Security, privacy and usability evidence.
- Clinical validation where the intended use requires it.
- Release, rollback, complaint, incident, CAPA and retirement controls.

Clinical diagnostic, monitoring, prognostic or treatment-support software receives a separate intended-use and regulatory assessment before clinical claims or production activation. Operational software is not automatically a medical device, but a product label does not exempt a function whose intended purpose is medical.

No pilot or CI result alone establishes regulatory conformity, clinical utility or production readiness.

## 17. Company operating architecture

The company must operate the same discipline it sells.

| Company function | Accountability | Required operating system |
|---|---|---|
| Executive / governance | Strategy, capital, risk appetite and reserved decisions | Board/decision register, cash controls and authority matrix |
| Product & portfolio | Customer problem, product boundaries and sequencing | Discovery, roadmap, intended-use register and product scorecard |
| Platform engineering | Architecture, delivery and reliability | Secure SDLC, CI/CD, architecture review and release evidence |
| Clinical safety & quality | Clinical workflow intent and patient-safety assurance | Hazard register, QMS controls, validation and CAPA |
| Security / privacy / regulatory | Trust boundaries and legal obligations | ISMS, data-flow inventory, privacy review and regulatory register |
| Interoperability & deployment | Repeatable node commissioning | Discovery, partner certification, deployment and restore playbooks |
| Delivery & customer success | Adoption, implementation and service | RACI, acceptance, training, support, renewal and value measurement |
| Commercial / institutional partnerships | Qualification, procurement and contracts | Public-sector and private-sector playbooks, bid/no-bid and contract control |
| Research & evidence | Evaluation and scientific validity | Protocols, data governance, cohort lineage and independent review |
| Finance, people & IP | Financial sustainability and chain of title | Budget, unit economics, hiring, access and IP assignment |

Small early teams may combine functions, but high-risk release approval, clinical safety, security and institutional acceptance require independent review. The existing company operating system, first-90-day founder plan, legal/IP readiness, quality/security operating model and infrastructure-operator economics remain the detailed operating documents.

## 18. Commercial and deployment architecture

The commercial unit is a repeatable institution or network node, not a bespoke codebase.

**Contract components**
- Platform / network license.
- Per-facility or capacity-tier execution node.
- Implementation and commissioning.
- Partner adapters and mapping.
- Support and managed operations tier.
- Optional local inference/model lifecycle services.
- Optional research and robotics capabilities after separate validation.

Keep license, implementation labor, third-party costs, hardware, travel, support and customer-specific configuration transparent. Do not hide recurring integration maintenance inside software margin. Do not monetize patient data.

**Land-and-expand sequence**
1. Contract one measurable, bounded workflow and establish a baseline.
2. Commission one institution with synthetic and shadow-mode evidence.
3. Activate the first workflow with manual fallback and acceptance criteria.
4. Expand to adjacent services within the same institution.
5. Connect additional facilities under explicit sharing and governance.
6. Add intelligence only after data quality and validation gates.
7. Localize through country packs while preserving the global core.

Public and private institutions use the same software architecture. Contract, regulation, procurement, service levels and local configuration differ.

## 19. Implementation and release sequence

| Wave | Product outcome | Minimum exit gate |
|---|---|---|
| 0 — Core foundation | Identity, tenancy, patient reference, ADT, audit, data contracts, workflow runtime | Security and PostgreSQL durability tests; synthetic journey |
| 1 — Integrated hospital slice | Admission → encounter → bed/task → documentation → discharge | End-to-end acceptance, manual fallback and reconciled source authority |
| 2 — Diagnostic integration | HL7/FHIR/DICOM adapters, device metadata, ECG and lab workflow | Partner conformance and provenance; no unreviewed clinical write-back |
| 3 — Institutional operations | Workforce, supplies, assets, maintenance and administrative cases | Authorized ownership, bounded execution and operational reconciliation |
| 4 — Network coordination | Facility/service registry, referral, transfer and capacity coordination | Multi-node partition, identity, consent/purpose and reconciliation tests |
| 5 — Governed intelligence | PISET, descriptive analytics, model evaluation and clinician feedback | Data lineage, privacy, subgroup and performance validation |
| 6 — Clinical prediction / digital twins | Event-specific predictive systems and selected mechanistic models | Intended-use/regulatory review, external/prospective validation and release approval |
| 7 — Multi-country platform | Country profiles, terminology, legal, procurement and partner packs | Country-specific legal and operational commissioning |

The order is a dependency sequence, not a calendar promise. A later wave may be researched or prototyped in parallel, but it cannot be represented as an activated production capability before its gates pass.

## 20. Outcome and company scorecard

Measure the system as an infrastructure operator, not by feature count.

**Customer outcomes**
- Administrative minutes per completed episode.
- Duplicate capture and rework rate.
- Time from order to available result.
- Referral acknowledgement and completion time.
- Bed/asset/service availability accuracy.
- Queue age and workflow SLA compliance.
- Staff time released, separately from cash payroll savings.
- Patient follow-up completion and continuity measures.
- Safety incidents and near misses attributable to workflow/system changes.

**Platform outcomes**
- Commissioning effort and time by facility.
- Percentage of deployments using standard profiles/adapters.
- Adapter conformance and reconciliation rate.
- Upgrade success and rollback frequency.
- Verified backup/restore and recovery performance.
- Security patch latency and unresolved critical findings.
- Cost to support each facility and each product line.

**Business outcomes**
- Qualified pipeline by buyer, budget and procurement route.
- Paid pilot conversion and expansion.
- Recurring revenue and contribution margin by facility.
- Implementation hours and integration rework.
- Renewal, expansion and customer concentration.
- Cash runway and support obligations.

A proposed north-star measure is **verified clinical capacity released per 1,000 completed episodes**, constrained by non-worsening patient safety, care quality and equity. Time saved is not automatically cash saved or improved outcomes; each claim needs an auditable baseline and evaluation method.

## 21. Architecture governance and change control

Any cross-domain, security, clinical or deployment-boundary change requires an ADR or equivalent controlled decision. The review identifies:
- Problem and evidence.
- Options and rejected alternatives.
- Domain owner and data authority.
- API/event/schema effects and compatibility.
- Threat model and privacy/data-flow effects.
- Clinical hazard and intended-use effects.
- Migration, rollback and support impact.
- Synthetic, contract, integration and failure tests.
- Release and institutional approval requirements.

The architecture council is cross-functional: product, engineering, clinical safety, security/privacy, quality/regulatory and delivery. The institution remains the authority for its clinical policy, local configuration and production activation.

## 22. Reference foundations

- [OpenHIE Framework](https://ohie.org/framework/) — modular health information exchange architecture, registries, business-domain services and interoperability layer.
- [OpenHIE Architecture Specification](https://guides.ohie.org/arch-spec/architecture-specification/overview-of-the-architecture) — reference components and exchange patterns.
- [OpenHIM design overview](https://openhim.org/docs/dev-guide/design-overview/) — interoperability gateway, mediators, routing, audit and error management.
- [HL7 FHIR published versions](https://hl7.org/fhir/directory.html) — version selection and partner capability negotiation.
- [NIST SP 800-207](https://csrc.nist.gov/pubs/sp/800/207/final) — zero-trust architecture.
- [ISO 27799:2025](https://www.iso.org/standard/84647.html) — health-sector information-security controls.
- [WHO Digital Implementation Investment Guide](https://iris.who.int/bitstream/handle/10665/334306/9789240010567-eng.pdf?sequence=1) — enterprise digital-health architecture and interoperability planning.

## 23. Related MEDFLOW documents

- docs/architecture/core-reference-architecture.md
- docs/architecture/definitive-onprem-architecture.md
- docs/architecture/core-domain-boundaries.md
- docs/architecture/core-data-ownership.md
- docs/architecture/institutional-bootstrap-adaptation-plane.md
- docs/architecture/hospital-network-operator-control-plane.md
- docs/architecture/clinical-interoperability-adapter-platform.md
- docs/architecture/ai-agent-runtime-and-governance.md
- docs/architecture/piset-economic-epidemiological-territorial-intelligence.md
- docs/company/company-operating-system.md
- docs/company/medflow-infrastructure-operator-economics.md

## 24. Explicit non-claims

This reference architecture is a target design, not evidence that all modules are implemented or production-ready. It does not establish clinical effectiveness, regulatory authorization, security certification, procurement eligibility, service availability, data-sharing permission or a live multi-hospital network. Those require capability-specific implementation, institutional authorization and retained verification/validation evidence.
