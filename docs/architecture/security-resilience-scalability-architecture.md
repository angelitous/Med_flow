# MEDFLOW — Architecture Blueprint for Resilience, Scalability & Cybersecurity

**Status:** proposed target architecture; design decision baseline, not implementation evidence.  
**Date:** 2026-12-21  
**Target deployment:** hospital-controlled, on-premises, offline-capable where required.  
**System context:** integrated hospital operating system with clinical, administrative, operational, integration, and data-processing workflows.  
**Companion documents:**
- [Healthcare Cybersecurity & Resilience Architecture](../security/healthcare-cyber-resilience-architecture.md)
- [Threat Register and Control Matrix](../security/threat-register-and-control-matrix.md)
- [Cybersecurity Incident Response](../runbooks/cybersecurity-incident-response.md)
- [Service Continuity and Disaster Recovery](../runbooks/service-continuity-and-disaster-recovery.md)
- [Research: Why Web Platforms Fail, Do Not Scale, or Are Compromised](../research/why-web-platforms-fail-scalability-security-literature-review.md)

---

## 1. Executive architecture decision

MEDFLOW should be developed as a **modular monolith with isolated durable worker processes, explicit workload classes, institution-controlled identity and keys, domain-owned data, and independently testable recovery paths**.

Do not begin with a large microservice estate, Kubernetes, Kafka, a service mesh, or a cloud control plane. None of those technologies by itself solves capacity limits, cascading failure, incomplete authorization, poor data recovery, or weak hospital operations. They introduce operational responsibilities that must be justified by measured requirements and the institution's ability to operate them.

The target is not a monolith without boundaries. It is one deployable core with strict internal module contracts and separately deployable execution pools for workloads whose resource profile, recovery behavior, or security exposure differs materially from interactive hospital transactions.

### 1.1 Decisions

| Concern | Recommended baseline | Reason |
|---|---|---|
| Application decomposition | Modular monolith, domain-owned modules | Keeps transactional workflows local while enforcing boundaries and avoiding premature distributed-system complexity |
| Background execution | Separate, durable worker processes by workload class | Prevents OCR, ASR, imports, reports and model inference from consuming interactive capacity |
| Synchronous vs asynchronous | Synchronous only for actions whose result is required to complete the current user transaction; durable asynchronous execution for long/retryable work | Bounds latency and separates failure domains |
| Data authority | PostgreSQL as transactional system of record; object storage for binary/media payloads | Keeps transactional state and large files under different resource and lifecycle policies |
| Event delivery | Transactional outbox + idempotent consumers; begin with the simplest durable queue that meets tested throughput | Avoids lost events between database commit and message publication |
| Authorization | Institution identity federation + server-side contextual authorization; database row-level security as defense in depth | Authentication alone does not authorize access to a specific patient, facility, purpose or action |
| Tenant boundary | Separate institution deployment and key boundary by default; logical tenant isolation only where the institution explicitly accepts and tests it | Limits cross-institution blast radius and simplifies institutional custody |
| Availability | Workload-specific SLOs, bounded degradation, tested failover and clinical downtime procedures | A single global uptime percentage hides unsafe workflow failures |
| Security lifecycle | Threat modeling, secure development gates, signed artifacts, SBOM, incident response and tested restoration | Scanners and policies are useful only when connected to an evidence-based release and recovery process |
| Evolution | Extract a service only when measurements demonstrate an independent scaling, isolation, availability, regulatory or ownership need | Avoids distributing the same complexity without a corresponding benefit |

### 1.2 Why not microservices first?

The evidence does not justify a blanket claim that modular monoliths always outperform microservices. It supports a conditional decision.

- Faustino et al. (2024) measured the effort and performance impact of stepwise monolith-to-microservice migration and reported that modularization itself can introduce non-trivial migration and performance costs; further decomposition adds inter-service communication and consistency concerns.
- Waseem et al. (2026) analyzed 2,641 issues from 15 open-source microservice projects, plus interviews and a survey. Their most frequent issue categories included technical debt, CI/CD and exception handling; reported causes included programming errors, missing artifacts/features, and invalid configuration or communication. This is not a global failure-rate estimate, but it demonstrates real operational complexity.
- SEDA (Welsh et al., SOSP 2001) supports explicit stages, bounded queues and resource controllers as mechanisms for load conditioning. Those principles can be adopted without decomposing every domain into a network service.
- The Tail at Scale (Dean and Barroso, 2013) explains why rare component slowdowns become important at scale and why fan-out, shared resources and latency variability matter.

**Decision rule:** retain a capability inside the modular core until it needs a genuinely independent lifecycle or failure domain. Separate processes are appropriate earlier for resource isolation; separate network services and independent databases require stronger evidence.

---

## 2. Quality attributes and non-negotiable invariants

The architecture must optimize these properties together:

1. **Clinical safety:** software failure or stale data must not be misrepresented as a valid current clinical state.
2. **Integrity:** a successful mutation has one authoritative outcome, actor, timestamp, target and version; retries must not duplicate a clinical action.
3. **Confidentiality:** data access follows identity, facility, care relationship, purpose, role, resource, and action.
4. **Availability:** essential workflows retain an institution-approved operating path during partial failures.
5. **Recoverability:** the hospital can restore a known-good service and all necessary data, object files, configuration, audit evidence and cryptographic material.
6. **Accountability:** access, approval, amendment, export, emergency access, privileged action and recovery are attributable.
7. **Operability:** hospital IT can understand, patch, monitor, restore and support the installation without depending on the vendor's cloud.
8. **Interoperability:** integrations fail independently and do not silently corrupt or duplicate data.

### 2.1 Hard invariants

The following must not be sacrificed by overload management, a circuit breaker, maintenance mode or a security incident:

- Authentication and authorization for protected data and privileged operations.
- Patient and encounter identity checks.
- Clinical record integrity, attribution, versioning and audit.
- Medication/order safety controls and any institution-approved clinical authorization.
- Data provenance and timestamps where freshness affects interpretation.
- Encryption and custody controls for sensitive data and keys.
- Isolation between institutions, facilities, roles and medical-device networks.
- The ability to enter and operate the institution's approved downtime process.

If a control or dependency required for a safe action is unavailable, the system must either deny/defer the action or invoke a formally approved downtime path. It must not silently bypass the control.

---

## 3. Target logical architecture

The logical architecture is divided into planes and bounded execution domains. These are logical boundaries first; they do not require a separate product, VM, container or network service for every box.

```mermaid
flowchart TB
    U[Managed clinical and administrative workstations] --> EDGE[Hospital edge / reverse proxy / WAF where justified]
    EDGE --> IAM[Institution identity and session validation]
    IAM --> API[MEDFLOW API and modular application core]

    subgraph CORE[Domain modules in one modular core]
      PAT[Patient identity and encounter]
      CLIN[Clinical documentation and orders]
      OPS[Hospital operations and census]
      ADMIN[Administrative and financial workflows]
      INT[Integration adapters]
      POL[Authorization policy enforcement]
      AUD[Audit and provenance]
    end
    API --> CORE

    CORE --> PG[(PostgreSQL system of record)]
    CORE --> OUTBOX[Transactional outbox]
    CORE --> OBJ[(On-prem object / media storage)]
    OUTBOX --> DISP[Durable dispatcher]

    subgraph WORKERS[Isolated worker pools]
      W1[Urgent workflow workers]
      W2[Integration and ingestion workers]
      W3[Voice / OCR / DICOM / media workers]
      W4[Analytics and reporting workers]
    end
    DISP --> W1
    DISP --> W2
    DISP --> W3
    DISP --> W4
    W1 --> PG
    W2 --> PG
    W3 --> OBJ
    W3 --> PG
    W4 --> READ[(Read models / analytics store)]

    CORE --> OBS[Metrics, traces, structured logs and security events]
    WORKERS --> OBS
    PG --> BACKUP[Backup and recovery domain]
    OBJ --> BACKUP
    AUD --> AUDSTORE[Restricted tamper-evident audit archive]
```

### 3.1 Edge and ingress

The hospital controls the network edge. The application must not be directly reachable from public networks or user VLANs without an approved ingress control.

Responsibilities:
- TLS termination or TLS pass-through according to institutional PKI design.
- Request size and connection limits.
- Header normalization, host allowlists and rejection of malformed requests.
- Rate limits by identity, source, route and workload class.
- Basic denial-of-service protection and security logging.
- Routing only to approved application instances.

A WAF can add useful defense in depth, but it does not replace application authorization, input validation, secure session handling or resource limits. Database, backup and management ports must never be exposed through this edge.

### 3.2 Identity and policy enforcement

Human identity should be federated to an institution-controlled identity provider through standard protocols such as OIDC or SAML where supported. MEDFLOW must not become the authoritative employer directory.

Use separate controls for:
- **Authentication:** who or what is requesting access?
- **Authorization:** may that principal perform this action on this resource, at this facility, for this purpose, under the current workflow state?
- **Session assurance:** is the authentication strength, device posture, session age and revocation state acceptable for the operation?

The authorization decision must use trusted server-side context. Never trust a browser-supplied patient ID, facility ID, role, purpose or approval flag as proof of permission.

Recommended model: RBAC for coarse job functions plus ABAC/contextual rules for facility, department, care relationship, purpose of use, patient relationship, record sensitivity, delegation, time and workflow state. Apply policy enforcement at the API and again in the owning domain module. Background workers must revalidate authorization and workflow preconditions at execution time; a job queued earlier is not permanent permission.

Database RLS is defense in depth, not the only authorization layer. Test connection-pool context reset, transaction-local context and every query path. Runtime database identities must not own protected tables or have superuser/BYPASSRLS privileges.

### 3.3 Modular application core

The core remains a single deployable application at first, but module boundaries must be enforceable.

Each domain module owns:
- Its business rules and state transitions.
- Its write operations and authoritative tables.
- Its validation and authorization rules.
- Its application services and public internal contracts.
- Its domain events and audit semantics.
- Its test suite and migration ownership.

Other modules interact through an explicitly defined application interface or published event contract. Do not allow arbitrary cross-module writes, direct repository access into another domain, circular dependencies or shared "utility" modules that become hidden business owners.

Likely bounded contexts include patient identity/ADT, encounters and clinical documentation, orders and tasks, hospital census/bed management, scheduling, workforce/authorization, administrative/financial workflows, integrations, document/media management, audit/provenance, and analytics. These are candidate boundaries, not a final schema: validate them against workflow discovery and ownership in each institution.

The API should be versioned and contract-tested. External systems never call internal repositories or databases directly.

### 3.4 Durable asynchronous execution

Use synchronous requests for bounded, interactive operations that need a definitive result. Move work to a durable execution path when it is long-running, CPU-intensive, retryable, batch-oriented or dependent on an external system.

Examples:
- Voice transcription and normalization.
- OCR and document extraction.
- DICOM/media ingestion and indexing.
- Bulk import/export.
- Notification fan-out.
- Large report generation.
- Analytics aggregation and model inference.
- Integration reconciliation.

**Required execution semantics:**
1. The domain transaction writes its authoritative state and an outbox event in the same database transaction.
2. A dispatcher publishes or claims the outbox event durably.
3. A worker claims a job with a lease and an explicit state transition.
4. The worker checks idempotency, current authorization where relevant, and workflow preconditions.
5. It records result, failure class, attempt, source/version and timestamps.
6. Retryable failures use bounded retry with exponential backoff and jitter.
7. Exhausted or non-retryable jobs enter a controlled dead-letter/quarantine state.
8. Replay is a privileged, audited operation with deduplication and a bounded scope.

Do not promise "exactly-once" delivery across a database, broker and external systems. Design for at-least-once delivery with idempotent consumers, deduplication keys and explicit state machines.

**Queue technology decision:** retain a queue adapter. For the first controlled deployment, a PostgreSQL-backed durable queue/outbox may be sufficient if benchmarks show that it stays within a dedicated connection and resource budget. Introduce a dedicated broker only when queue throughput, lock contention, delivery isolation, retention or independent availability requirements justify another production service. Do not add Kafka solely because the architecture contains events; event streaming, task queueing and transactional state are different concerns.

### 3.5 Data plane

**Transactional system of record**
- PostgreSQL owns authoritative operational and clinical transactions.
- Module ownership is logical and enforced through schemas, migrations, code boundaries, database roles and review gates.
- Use constraints, transactions, explicit state machines, optimistic concurrency/version checks and idempotency keys for mutations.
- Keep the number of database connections bounded. Use separate pools and per-workload budgets for interactive API traffic, workers, reporting and migrations.
- Use read replicas or materialized read models only for measured read-heavy workloads and never treat a lagging replica as authoritative for a safety-critical write.

**Object and media storage**
- Store large documents, audio, images and DICOM payloads outside the relational transaction tables; store metadata, content hash, access policy, lifecycle state and object reference in PostgreSQL.
- Use institution-controlled storage with encryption, checksums, retention and access logging.
- Quarantine untrusted inbound files until type, size, content and malware checks are complete.
- Never make an object public merely because a user knows its URL. Use short-lived authorized retrieval or an authenticated proxy path.
- Define deletion, archival and legal-hold workflows with the institution. Clinical record retention and correction rules must be enforced by the owning workflow.

**Audit and provenance**
- Create audit evidence as part of the authoritative transaction or through a transactional outbox that cannot be lost independently of the transaction.
- Separate audit evidence from routine application logs.
- Restrict write/delete permissions; export audit events to a separately controlled, tamper-evident archive.
- Record actor/service identity, institution/facility, purpose, action, target, result, timestamp, request/correlation ID, record version and reason where required.
- Keep clinical payloads, access tokens, secrets and full PHI out of routine logs, traces and metrics.
- Correct clinical content through attributed amendments or versioned changes according to institutional policy; do not silently overwrite historical evidence.

**Analytics**
- Do not let dashboards and exploratory analytics issue unbounded queries against the OLTP database.
- Use bounded read models, scheduled extracts or a separately governed analytical store.
- Apply data minimization, pseudonymization or de-identification where possible; secondary research and model training require separately approved purpose, access and retention controls.

---

## 4. Workload isolation and overload architecture

A hospital application cannot treat every request as equally important. However, workload priority must be approved through a business-impact analysis and clinical safety review for each institution. The following classes are a starting model, not a universal clinical ranking.

| Class | Illustrative workload | Default behavior under overload |
|---|---|---|
| C0 — essential transaction path | Patient/encounter identity, critical clinical reads/writes, validated orders, required audit | Reserve capacity; reject safely rather than bypass authorization or integrity |
| C1 — time-sensitive operations | Census, bed/department workflows, task routing, approved administrative steps | Preserve where required by the site's BIA; bounded queue and visible delay |
| C2 — intensive processing | ASR, OCR, image/document ingestion, large integrations, model inference | Throttle, defer or pause first; show pending/failed status |
| C3 — deferrable workloads | Analytics refresh, bulk exports, non-urgent reports, retrospective aggregations | Shed or postpone before C0/C1 |

A workflow may be C0 in one hospital and C1 in another. The final classification must be explicit, versioned and approved, not inferred solely from a software module name.

### 4.1 Resource budgets

Define independent budgets for:
- API request concurrency and request body size.
- Database connections and query time.
- Worker concurrency by class and integration.
- CPU, memory, disk, I/O and process count.
- Queue depth and oldest-job age.
- External system calls and rate limits.
- File size, decompression ratio, image dimensions and processing time.

Use bounded queues. An unbounded queue is not extra capacity: it is deferred overload that consumes storage, increases latency and can create an eventual outage.

### 4.2 Overload controls

Implement as a coordinated policy, not isolated middleware:
- Admission control before expensive work begins.
- End-to-end deadlines and explicit timeouts.
- Backpressure from workers to dispatchers and ingress.
- Per-class and per-dependency concurrency limits.
- Bulkheads between API, urgent workflows, media and analytics.
- Circuit breakers for failing dependencies, with bounded half-open probes.
- Exponential backoff with random jitter and per-request plus global retry budgets.
- Adaptive load shedding of C3, then C2, then only those C1 functions approved as deferrable.
- Explicit overload responses and user-visible job state.
- Per-integration quotas to prevent one unhealthy PACS/LIS/ERP/identity dependency from exhausting shared capacity.

Never retry a permanent validation, authorization or business-rule error. Never allow retries at multiple layers to multiply without a shared budget. A retry must not repeat a non-idempotent mutation.

### 4.3 Stale data policy

Every cached or replicated clinical/operational value that can influence a decision must retain:
- Source system and source record/version.
- Source timestamp and ingestion timestamp.
- Last successful synchronization.
- Freshness state and configured maximum age.
- Whether the value is authoritative, replicated, cached or unavailable.

The UI must not label stale information as current. If freshness is outside the approved safety bound, block or qualify the relevant workflow and direct the user to the institution's downtime procedure. Never silently substitute stale allergies, medications, orders, bed status or patient identity.

---

## 5. Security architecture and blast-radius control

### 5.1 Trust boundaries

Model at least these distinct security zones:
1. Managed user devices.
2. Hospital edge/DMZ.
3. Application runtime.
4. Database and object/media storage.
5. Identity, secrets and privileged management.
6. Medical devices and operational technology.
7. External integrations and vendor connections.
8. Backup/recovery environment.
9. Guest, BYOD and unmanaged devices.
10. Software build and release environment.

Default-deny network policy applies between zones. Network segmentation is necessary but insufficient: application identity and authorization must still be checked at each resource boundary. The HHS healthcare guidance identifies segmentation, asset inventory, tested backup/restore and incident-response procedures as important safeguards for healthcare environments; this guidance is a useful technical reference, not Mexican law.

### 5.2 Institution boundary

Default to one independently operated deployment per institution or independently governed hospital group:
- Separate database and object storage.
- Separate institution-controlled encryption root/keys.
- Separate identity federation and administrative plane.
- Separate backup/recovery credentials and retention.
- Explicit, approved integration paths between institutions.

A shared multi-institution deployment should be a later architecture decision requiring a documented tenant-isolation threat model, independent security assessment, negative authorization tests, restore isolation and a clear legal/contractual data-controller arrangement.

### 5.3 Authorization requirements

For every request path, evaluate:
- Authenticated user or workload identity.
- Organization/tenant and facility.
- Role and permitted scope.
- Department/service and care or operational relationship.
- Purpose of use.
- Target resource and requested action.
- Workflow state and record version.
- Delegation, emergency status and expiration.
- Session/device assurance and credential revocation.

Enforce the same boundary for API routes, search, exports, attachments, media URLs, background jobs, events, integration callbacks, administration, replay and support tooling. Test negative cases across facilities, patients, departments, roles and purposes. A valid UUID, signed-in user or hidden UI element is not access control.

Break-glass must be an explicit, short-lived, attributable exception with a reason, minimum scope, visible audit event and retrospective review. It must not become a general bypass role.

### 5.4 Medical devices and integration boundary

- Maintain a device and integration inventory with clinical owner, vendor, support status, firmware/software, network location, protocol, data direction, criticality and approved communication paths.
- Segment PACS/RIS, DICOM, LIS, monitoring, infusion, biomedical, building-management and other OT networks from user and application networks.
- Do not actively scan, patch, reboot or isolate a medical device without biomedical engineering, vendor and clinical approval.
- Use dedicated integration adapters with protocol allowlists, schema validation, message-size limits, replay controls, idempotency and per-system circuit breakers.
- A PACS or LIS outage must not consume the core API's global connection or worker pool.
- Treat vendor remote access as disabled by default; allow named, MFA-protected, time-limited access through a managed jump path and audit the session.

### 5.5 Secrets and cryptographic keys

- Use institution-owned KMS/HSM or an equivalently controlled key custody service.
- Separate keys from encrypted data and backups; define rotation, revocation, recovery escrow, access policy and dual control for high-impact actions.
- Prefer workload identities and short-lived credentials over static shared secrets.
- Separate app runtime, migration, backup, restore, monitoring and operator identities.
- The production application must not have permission to delete immutable/offline recovery copies or alter its own key custody policy.
- Prove key recovery as part of the restore exercise; an encrypted backup without recoverable keys is not a usable backup.

---

## 6. Availability, observability and recovery

### 6.1 Measure workflows, not only servers

Define service-level indicators (SLIs) for complete user journeys, such as:
- Successful patient/encounter lookup with correct authorization.
- Successful save and read-back of an attributed clinical record.
- Successful approved order submission and acknowledgement.
- Successful census/bed-state update.
- Successful handoff to an integration with durable acknowledgement.

For each SLI, measure success rate, p50/p95/p99 latency, timeout/error rate, duplicate rate and correctness/freshness. Define service-level objectives (SLOs) only after the BIA, baseline load tests, clinical hazard analysis and institution approval. Do not select a generic 99.9% uptime target without understanding the clinical workflow and its fallback.

### 6.2 Technical telemetry

Collect metrics, structured logs, traces and security events across:
- API throughput, latency, errors, saturation and event-loop/worker delay.
- Database pool use, slow queries, lock waits, deadlocks, WAL/replication lag and storage.
- Queue depth, oldest-job age, retries, leases, dead letters and outbox publication lag.
- Object store latency, capacity, errors, checksum failures and quarantine backlog.
- Identity-provider availability, authentication failure, session revocation and privileged activity.
- Integration availability, rejection, lag, duplicate/replay and circuit-breaker state.
- Backup age, verification result, key recovery test and restore drill outcome.
- Host/container health, capacity, disk, network, clock synchronization and security alerts.

Use RED (Rate, Errors, Duration) for services and USE (Utilization, Saturation, Errors) for resources. Correlation IDs must not expose patient identifiers or PHI. Monitor data freshness as a first-class signal.

### 6.3 Failure-mode model

| Failure | Expected containment | User/system behavior | Required proof |
|---|---|---|---|
| ASR/OCR/model worker saturation | C2 pool and queue only | Processing delayed; clinical core remains available | Load test with worker saturation |
| Analytics or export overload | C3 pool/read model | Reports delayed or rejected with status | Query and resource-isolation test |
| One external integration fails | Per-integration bulkhead/circuit breaker | Local workflows continue where safe; reconciliation queue visible | Dependency outage simulation |
| Identity provider unavailable | No silent authorization bypass | New/high-risk access is denied or handled by approved institutional continuity procedure | IdP outage exercise |
| Database primary fails | Tested database failover and integrity check | Approved recovery behavior; writes resume only after consistency gate | Failover and transaction-integrity test |
| Object store unavailable | Object operations isolated | Metadata may be visible only with clear file-unavailable state; no fabricated file success | Object-store fault test |
| Network partition | Defined consistency and fencing behavior | No split-brain writes; queued integrations reconcile safely | Network partition/fencing test |
| Ransomware or host compromise | Isolate affected zone/host and revoke credentials | Clinical downtime process; clean recovery environment | Incident and restore drill |
| Backup target compromised | Separate credentials, immutable/offline copy | Restore from independently protected recovery point | Backup isolation and clean-room restore |
| Disk/CPU exhaustion | Quotas, admission control and alerts | Shed noncritical work before protected capacity is consumed | Soak/saturation test |

### 6.4 Full-stack recovery

A valid recovery set includes more than a PostgreSQL dump:
- Database data, schema/migration history and transaction consistency metadata.
- Object/media data, manifests, content hashes and lifecycle metadata.
- Audit archive and relevant security evidence.
- Application configuration and approved policy versions.
- Certificates, trust anchors and the procedure to recover required keys.
- Integration configurations and reconciliation checkpoints.
- Deployment artifacts, SBOM, provenance, release metadata and compatible restore tooling.

Maintain immutable or offline copies with credentials separate from production. Restore into an isolated clean environment, validate integrity and authorization, then conduct clinical/operational verification before cutover. The hospital owns the decision to return to service.

### 6.5 RTO/RPO and downtime

Do not assign universal recovery time objective (RTO) or recovery point objective (RPO) values to the whole platform. Determine them per workflow and data class through:
1. Business-impact analysis.
2. Clinical hazard/safety review.
3. Service and dependency mapping.
4. Data-loss and reconciliation analysis.
5. Hardware, staffing, procurement and support capability.
6. An approved clinical downtime and manual fallback procedure.

The restore test must measure achieved RTO/RPO against the approved target, not merely confirm that a backup command completed.

---

## 7. On-premises deployment patterns

### 7.1 Development and synthetic test environment

- Isolated environment with synthetic data only.
- Same application image and deployment configuration model as the target environment.
- Separate test identity provider, credentials, database and object store.
- Security tests, negative authorization tests, load/soak tests, dependency failure tests and restore exercises.
- No route to production hospital networks or live medical devices.

### 7.2 Controlled pilot

A pilot can start with a small number of hosts only if the limitation is explicit and the institution approves the downtime risk. Minimum logical separation:
- Edge/ingress.
- API runtime.
- Worker runtime with separate resource limits.
- PostgreSQL.
- Object/media storage.
- Monitoring and security log collection.
- Protected backup target.

A single-host pilot is not high availability. It is a functional and operational validation environment with an approved manual fallback. Do not describe it as hospital-grade HA.

### 7.3 Institutional production

A production design should consider:
- Redundant edge and network paths where the BIA requires them.
- At least two application instances if they materially reduce the application failure domain.
- Worker pools isolated by workload and capacity class.
- Database HA with quorum/fencing, tested failover and documented split-brain prevention.
- Object storage with tested redundancy and independent backup.
- Separate backup/recovery network and administrator credentials.
- Institution-operated identity, secrets and key custody.
- Monitoring, time synchronization, endpoint detection and centralized security events.
- Capacity headroom based on measured peak and failover load, not just normal average load.

Redundancy must not create a shared failure domain. Two app nodes on the same host, power circuit, storage array or switch do not provide the failure independence assumed by the architecture.

### 7.4 Offline operation and updates

On-premises does not mean permanently disconnected, but the installation must not require the vendor's SaaS control plane for routine clinical operation. Provide:
- Signed, versioned update bundles.
- Offline verification of artifact signature and provenance.
- Migration prechecks and compatibility checks.
- Explicit rollback or forward-fix plan per migration.
- Documented vulnerability notification and patch process.
- Local operation during loss of external connectivity.
- Controlled outbound access and update windows approved by the institution.

---

## 8. Capacity engineering and validation

### 8.1 Build a workload model before selecting infrastructure

For each workflow, collect:
- Arrival rate by hour/shift and seasonal peak.
- Concurrent users and session behavior.
- Read/write ratio and transaction size.
- File sizes and media-processing distribution.
- External dependency latency and failure rate.
- Expected queueing and maximum acceptable age.
- Growth in patients, encounters, records, attachments and audit data.
- Failover mode and degraded capacity when one replica is lost.

Use these measurements to estimate service demand and apply queueing analysis. Little's Law (λ = L/W) is useful for relating throughput, work in system and time; it does not replace load testing or a model of bottlenecks.

### 8.2 Required test profiles

1. **Baseline:** representative normal clinical and administrative traffic.
2. **Peak:** observed or institution-approved busy-hour demand.
3. **Burst:** registration/shift change, simultaneous census updates or mass imports.
4. **Soak:** sustained traffic long enough to detect memory leaks, pool exhaustion, log growth and storage exhaustion.
5. **Failover load:** peak traffic while one approved redundant component is unavailable.
6. **Dependency degradation:** slow or unavailable IdP, database replica, PACS/LIS, object store, DNS and network.
7. **Hotspot:** a high-contention patient, facility, schedule, bed or queue key.
8. **Security/resource abuse:** excessive request sizes, abusive pagination, large exports, malformed file uploads and per-principal rate-limit tests, all in synthetic environments.

Test p50/p95/p99, error rates, correctness, queue age and resource saturation. Throughput alone is not an acceptable pass criterion.

### 8.3 Architecture fitness functions

Automate checks for:
- No forbidden cross-module database writes or dependency cycles.
- No unbounded queue, retry loop or worker concurrency.
- Every protected API/resource path has negative authorization tests.
- Every tenant/facility boundary is tested at API, database, media, worker and export layers.
- Mutations have idempotency and audit evidence.
- No secrets or PHI in logs, traces, metrics, test fixtures or build outputs.
- Every integration has timeout, retry budget, rate limit, circuit-breaker behavior and reconciliation.
- Backups include all defined data classes and the restore drill verifies them.
- Images and releases have SBOM, digest, signature and provenance evidence.
- Clinical downtime behavior is documented for each critical workflow.

---

## 9. Secure software delivery architecture

The software supply chain is part of the hospital's attack surface. Treat a release as a verifiable artifact, not merely a successful CI run.

Minimum release pipeline:
1. Protected pull request with independent review and required status checks.
2. Unit, integration, contract, migration, architecture-boundary and negative authorization tests.
3. Static analysis, secret scanning, dependency and license review, container/OS scanning, and targeted DAST against an isolated synthetic deployment.
4. Generate SBOM for application and runtime/OS layers.
5. Build from a clean commit with minimal runner permissions and pinned third-party actions.
6. Generate build provenance and sign the artifact.
7. Verify digest, signature and provenance before promotion.
8. Deploy the same immutable artifact that passed tests; do not rebuild for production.
9. Record commit, artifact digest, SBOM, provenance, migrations, config version, approval and rollback artifact.
10. Monitor deployment health and provide an authorized rollback/forward-fix route.

NIST SSDF provides the secure-development practice framework; SLSA Build levels describe increasingly trustworthy artifact provenance; OWASP ASVS 5.0 provides testable web-application security requirements. These are complementary controls, not a security certificate.

---

## 10. Threat modeling and safety engineering method

For each module, integration and major deployment change, maintain:
- Context and data-flow diagram.
- Trust boundaries and privileged identities.
- STRIDE threats or an equivalent structured threat taxonomy.
- Abuse cases for patient lookup, record access, export, emergency access, admin, integration and worker replay.
- Security control and verification mapping.
- Clinical hazard analysis for unsafe behavior caused by stale, missing, duplicated or unauthorized data.
- Residual risk, mitigation owner, acceptance authority and review date.

Security risk and clinical safety risk must be linked but not collapsed into one score. A low-probability cyber event may have high clinical consequence; a technically available system can still be unsafe if it presents incorrect or stale information.

Relevant standards are not automatically legal requirements in every deployment. Determine applicability according to the software's intended purpose, integration with medical devices, hospital contracts, procurement and regulatory assessment.

---

## 11. Mexico and healthcare standards applicability

The architecture should be reviewed against the institution's actual legal status and intended use. At the time of this design baseline, relevant references include:

- **NOM-024-SSA3-2012:** current Mexican standard listing for health electronic-record information systems and health-information exchange.
- **NOM-004-SSA3-2012:** clinical-record requirements for healthcare providers.
- **LGPDPPSO:** General Law on Protection of Personal Data Held by Obligated Subjects, newly issued in the DOF on 20 March 2025; relevant to public institutions that qualify as obligated subjects.
- **LFPDPPP:** Federal Law on Protection of Personal Data Held by Private Parties, also newly issued on 20 March 2025; relevant to private-sector controllers/processors according to their role.
- **ISO 27799:2025:** healthcare information-security controls based on ISO/IEC 27002:2022.
- **IEC 81001-5-1:2021:** secure lifecycle activities for health software.
- **IEC 80001-1:2021:** organizational risk management for IT networks incorporating medical devices or connected health software.
- **NIST CSF 2.0 and SP 800-61 Rev. 3:** cybersecurity risk governance and incident response.
- **NIST SP 800-207:** zero-trust architecture principles.
- **OWASP ASVS 5.0 and OWASP API Security Top 10:** application and API verification.
- **HHS HICP and Healthcare Cybersecurity Performance Goals:** healthcare-specific technical practices that can inform design, but are U.S. guidance, not Mexican law.

A legal applicability matrix must identify the hospital type, controller/processor roles, data categories, permitted purposes, retention, data-subject rights, access disclosure, security incident response and contractual obligations. Do not assume a rule applicable to a private hospital automatically applies identically to a public institution, or vice versa.

---

## 12. Implementation sequence

Do not implement this as one large security sprint. Build it as a sequence of independently verifiable architecture increments.

### Phase A — Institution and workflow risk baseline

Deliver:
- Asset, data, integration and dependency inventory.
- Workflow criticality classification approved by clinical and hospital operations owners.
- BIA, clinical downtime map, initial RTO/RPO proposals per workflow.
- Threat model and data-flow diagrams.
- Legal applicability matrix for the target institution.
- Architecture decision records (ADRs) for runtime, identity, data, queue and recovery.

Exit condition: no critical workflow remains without an owner, data classification, threat model, dependency map and approved failure behavior.

### Phase B — Secure application foundation

Deliver:
- Institutional identity adapter and session model.
- Server-side authorization contract and policy enforcement.
- Tenant/facility/purpose context propagation.
- Audit/provenance contract.
- API gateway/edge policy and security headers.
- Secret and key custody design.
- Architecture tests for module boundaries.

Exit condition: negative authorization tests pass across representative user roles, facilities, resource types and purposes; audit evidence is attributable and cannot be silently omitted.

### Phase C — Domain core and durable work

Deliver:
- Bounded-context module structure and ownership.
- Domain-owned writes and migration boundaries.
- Transactional outbox and idempotent job contract.
- Worker lease/state machine and dead-letter/replay rules.
- Separate process/resource budgets for interactive API and heavy processing.
- Queue adapter selected from measured capacity and operator burden.

Exit condition: worker crash/restart, duplicate delivery and dependency outage do not duplicate or silently lose an authoritative transaction.

### Phase D — Resilience controls

Deliver:
- Admission control, deadlines, limits and backpressure.
- Per-integration circuit breakers and quotas.
- Retry policy with jitter and global budgets.
- Workload classes and safe degradation policy.
- Explicit stale-data state and UI contract.
- Dependency failure and saturation dashboards.

Exit condition: synthetic overload and partial dependency failure tests show noncritical workloads are shed before protected transaction capacity; no protected security or integrity control is bypassed.

### Phase E — Observability and recovery

Deliver:
- Workflow SLIs and technical telemetry.
- Redacted security logs and restricted audit archive.
- Full-stack backup manifest and recovery runbook.
- Separate recovery credentials and immutable/offline copy.
- Restore test including database, files, manifests, config and key recovery.
- Incident response and clinical downtime exercises.

Exit condition: the institution demonstrates a clean restore and verifies data integrity, authorization, audit continuity and clinical workflow readiness.

### Phase F — Production hardening and commissioning

Deliver:
- Segmented institutional network and tested firewall/egress rules.
- Host, container, database, object-store and identity hardening.
- SBOM, signed artifacts, provenance and release approvals.
- Authorized penetration test and remediation closure.
- Peak, burst, soak, failover and disaster-recovery evidence.
- Sign-off by hospital IT/security, clinical safety, privacy/legal, biomedical engineering and operations.

Exit condition: no unresolved critical/high risk without a formally authorized, time-bounded risk acceptance and compensating controls; no live patient data until the institution approves commissioning.

### Phase G — Evidence-based service extraction

Only extract a domain into its own network service if one or more conditions is demonstrated:
- It needs a different scaling curve or hardware profile.
- It creates an unacceptable failure or security blast radius inside the core.
- It requires an independent release cadence or owner.
- It has a distinct regulatory, key-custody or availability boundary.
- Shared-process isolation cannot meet a verified SLO.

Before extraction, produce a cost model for service discovery, network policy, observability, deployment, secrets, incident response, data migration, consistency and staffing. Prefer a strangler-style migration with explicit API contracts and reversible traffic routing. Do not split the database merely to claim microservice purity.

---

## 13. Metrics that decide whether the architecture is working

| Domain | Evidence / metric | Failure signal |
|---|---|---|
| Clinical transaction | Success rate, p95/p99, duplicate/incorrect outcome rate | High latency, ambiguous commits or incorrect data |
| Capacity | Per-class utilization, queue age, admission rejection | C0 saturation caused by C2/C3 work |
| Database | Pool saturation, lock wait, slow queries, replica lag | Interactive requests blocked by reports/workers |
| Async work | Outbox lag, oldest job, retry ratio, dead-letter count | Growing backlog or repeated poison jobs |
| Integration | Per-system availability, lag, rejection, reconciliation count | A single integration degrades unrelated workflows |
| Security | Auth failures, authorization denials, export anomaly, privilege change | Cross-context access or suspicious mass reads |
| Data integrity | Version conflicts, idempotency deduplication, hash/checksum verification | Duplicate or mismatched records/files |
| Recovery | Backup age, clean restore result, achieved RTO/RPO | Backup cannot be restored with keys and files |
| Delivery | SBOM coverage, signature/provenance verification, vulnerability SLA | Artifact deployed without traceable evidence |
| Clinical continuity | Downtime drill result, manual reconciliation backlog | Unsafe or undocumented fallback |

Set numerical SLOs only after baseline tests and institutional approval. Report both platform availability and the success of complete clinical/administrative journeys.

---

## 14. Explicit non-goals and anti-patterns

Do not:
- Equate more containers or microservices with scalability.
- Introduce Kubernetes, Kafka or a service mesh without an operator and a measurable requirement.
- Use a single unbounded queue for all hospital work.
- Allow voice, OCR, imports, analytics or report jobs to share unrestricted resources with interactive clinical requests.
- Assume a private LAN is a trusted zone.
- Treat login success, UUID secrecy or hidden UI buttons as authorization.
- Depend on the browser to enforce patient, facility or role restrictions.
- Use a production database as an unrestricted analytics warehouse.
- Retry every error or retry the same mutation at multiple layers.
- Claim exactly-once delivery without an end-to-end transactional guarantee.
- Treat a successful database backup as a complete hospital recovery.
- Claim high availability from two application containers on one host.
- Serve stale clinical data as current.
- Promote a release because scanners passed while authorization, restore, downtime and failover tests remain unverified.
- Add blockchain or immutable storage branding when a simpler protected, append-only and independently administered audit archive provides the required evidence.
- Put actual patient data in CI, synthetic tests, public issue trackers or third-party scanning services without an approved legal and security basis.

---

## 15. References and evidence base

### Peer-reviewed and research literature

1. Welsh, M., Culler, D., & Brewer, E. (2001). **SEDA: An Architecture for Well-Conditioned, Scalable Internet Services.** Proceedings of SOSP. DOI: [10.1145/502034.502057](https://doi.org/10.1145/502034.502057). Supports staged processing, explicit queues, resource controllers and load conditioning.
2. Dean, J., & Barroso, L. A. (2013). **The Tail at Scale.** Communications of the ACM, 56(2). DOI: [10.1145/2408776.2408794](https://doi.org/10.1145/2408776.2408794). Explains tail latency and variability in large-scale services.
3. Gunawi, H. S., et al. (2016). **Why Does the Cloud Stop Computing? Lessons from Hundreds of Service Outages.** ACM SoCC. DOI: [10.1145/2987550.2987583](https://doi.org/10.1145/2987550.2987583). Empirical analysis of service outages and limits of redundancy; public-report sample limitations apply.
4. Faustino, D., Gonçalves, N., Portela, M., & Rito Silva, A. (2024). **Stepwise Migration of a Monolith to a Microservice Architecture: Performance and Migration Effort Evaluation.** Performance Evaluation. DOI: [10.1016/j.peva.2024.102411](https://doi.org/10.1016/j.peva.2024.102411). Supports evaluating migration cost and performance before decomposition.
5. Waseem, M., et al. (2026). **Understanding the Issues, Their Causes and Solutions in Microservices Systems: An Empirical Study.** Journal of Systems and Software, 237, 112828. DOI: [10.1016/j.jss.2026.112828](https://doi.org/10.1016/j.jss.2026.112828). Mixed-methods study of issues across open-source microservice systems and practitioner reports.

### Standards and technical frameworks

6. ISO. **ISO 27799:2025 — Health informatics: Information security controls in health based on ISO/IEC 27002.** [Official standard page](https://www.iso.org/standard/84647.html).
7. IEC. **IEC 81001-5-1:2021 — Health software security activities in the product life cycle.** [Official IEC page](https://webstore.iec.ch/en/publication/63293).
8. IEC. **IEC 80001-1:2021 — Risk management for IT networks incorporating medical devices or connected health software.** [Official IEC page](https://webstore.iec.ch/en/publication/34263).
9. NIST. **Cybersecurity Framework 2.0.** [Official framework](https://www.nist.gov/cyberframework).
10. NIST. **SP 800-207 — Zero Trust Architecture.** [Official publication](https://csrc.nist.gov/pubs/sp/800/207/final).
11. NIST. **SP 800-61 Rev. 3 (2025) — Incident Response Recommendations and Considerations for Cybersecurity Risk Management.** [Official publication](https://csrc.nist.gov/pubs/sp/800/61/r3/final).
12. NIST. **SP 800-218 — Secure Software Development Framework (SSDF) v1.1.** [Official publication](https://csrc.nist.gov/pubs/sp/800/218/final). NIST lists SP 800-218 Rev. 1 / SSDF 1.2 as a draft in its publications catalog at the time of this baseline; re-check status before making it a normative project requirement.
13. OWASP. **Application Security Verification Standard 5.0.0 (2025).** [Official project](https://asvs.owasp.org/).
14. OWASP. **API Security Top 10 (2023).** [Official project](https://owasp.org/API-Security/).
15. SLSA. **Build Track v1.1.** [Security levels](https://slsa.dev/spec/v1.1/levels).
16. HHS 405(d). **Health Industry Cybersecurity Practices (HICP)** and **Healthcare Cybersecurity Performance Goals.** [HHS Cyber Gateway](https://hhscyber.hhs.gov/cornerstone.html). U.S. healthcare guidance; use as a technical reference, not as Mexican law.

### Mexican references

17. **NOM-024-SSA3-2012**, Sistemas de información de registro electrónico para la salud. Intercambio de información en salud. [Current status listing](https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/).
18. **NOM-004-SSA3-2012**, Del expediente clínico. [DOF publication](https://sidof.segob.gob.mx/notas/docFuente/5272787).
19. **Decree of 20 March 2025** issuing the LGPDPPSO and LFPDPPP among other laws. [Diario Oficial de la Federación](https://dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025).

---

## 16. Status and limits

This document defines a proposed target architecture and an evidence-based implementation sequence. It does **not** demonstrate that MEDFLOW has implemented, passed or been certified against these controls. It is not a penetration test, clinical safety case, legal opinion, capacity benchmark or deployment approval.

The architecture becomes an accepted institutional design only after the target hospital's workflows, network, identity provider, medical-device inventory, data governance, staff capability, hardware, procurement constraints and clinical downtime procedures have been assessed and approved.

**Next engineering artifact:** convert Phases A–F into traceable architecture work packages, each with an owner, repository path, design decision, threat/control mapping, tests, evidence artifact and acceptance gate.