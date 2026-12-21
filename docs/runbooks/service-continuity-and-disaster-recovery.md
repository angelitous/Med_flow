# MEDFLOW — Service Continuity, Disaster Recovery and Collapse Prevention

**Status:** target architecture/runbook template. Each institution must complete a business-impact analysis (BIA), clinical hazard analysis and commissioning exercise before production.

## 1. Design principle

A hospital cannot depend on one application, database process, network switch, identity provider, storage array, administrator or backup copy. MEDFLOW must fail in bounded ways, preserve clinical safety, expose degraded status and recover from verified sources.

Do not assign generic RTO/RPO values to every hospital/workflow. The institution approves targets using patient-safety impact, workflow criticality, transaction-loss tolerance, topology, vendor dependencies and funded recovery capability.

## 2. Service criticality and dependency inventory

For each service/workflow, record owner, safety impact if unavailable/delayed/stale/corrupted, hours and peak concurrency, dependencies, system of record, fallback procedure, tolerable outage/data-loss window, approved RTO/RPO, manual capacity, restore sequence and validation criteria.

Suggested classes (hospital approves final assignment):

| Class | Examples | Continuity requirement |
|---|---|---|
| C0 — patient-safety critical | Patient identity/encounter context, medication administration record access, urgent orders/results, urgent bed/transfer coordination, safety-alert acknowledgement where in scope | Approved manual fallback; strict freshness/integrity; highest recovery priority |
| C1 — essential operations | Admissions, census, pharmacy/stock requests, lab/imaging coordination, clinical documentation support | Controlled fallback, bounded queueing and verified reconciliation |
| C2 — institutional operations | Procurement, HR scheduling, maintenance, finance, contract tracking | May operate in delayed/manual mode under institution rules; preserve evidence |
| C3 — deferrable analytics | Dashboards, BI refresh, model inference, historical exports, nonurgent batch jobs | First workload shed during overload; restart after core capacity recovers |

No C0 workflow is safe merely because a server health check passes. It requires end-to-end workflow and clinical acceptance.

## 3. Availability architecture

Target pattern, subject to institution budget/infrastructure:
- two or more MEDFLOW application instances behind a redundant institution-managed reverse proxy/load balancer;
- stateless app processes; durable tasks/state persisted in PostgreSQL/object storage/queue;
- PostgreSQL primary plus institution-approved standby/failover mechanism, tested for replication lag, split-brain avoidance and recovery;
- redundant network paths/switches and monitored power/UPS/generator for critical infrastructure;
- object/media storage with versioning, replication and integrity verification;
- independent identity/DNS/certificate dependencies with local escalation path;
- independent backup target in a separate administrative and failure domain;
- clean recovery environment not continuously writable by production credentials.

A single host plus one local disk is a prototype topology, not a hospital resilience architecture. High availability does not replace backups; replication can copy deletion, corruption or ransomware.

## 4. Prevent cascading failure and overload

### Admission control and bounded resources
- Set request-body, upload, query, export, DICOM/media and ASR limits.
- Define connection, thread, file-descriptor, memory, CPU, disk-I/O and worker-concurrency budgets.
- Keep independent DB pools for latency-sensitive requests and background processing; reserve capacity for essential requests.
- Enforce per-user, per-facility, per-route and per-integration rate limits; add global overload protection at edge and app layers.
- Bound queue depth and age. Reject/defer new low-priority work when full; never allow unbounded memory queues.
- Use per-dependency bulkheads so a slow LIS, PACS, IdP, ERP, media store or model endpoint cannot consume all core capacity.

### Timeout, retry and circuit-breaker policy
- Every network/DB call has a deadline and cancellation path.
- Retry only transient, safe-to-retry operations. Use exponential backoff with randomized jitter, maximum attempts, elapsed-time limit and retry budget.
- Do not retry at multiple layers without one coordinated budget. Mutations require idempotency keys and deduplication.
- Circuit breakers stop repeated calls to failing dependencies and expose a clear degraded state; half-open probes are bounded.
- Dead-letter queues preserve failure reason/evidence; replay requires authorization and idempotency.

### Graceful degradation / workload shedding
Shed work in this order unless clinical safety analysis approves otherwise:
1. historical analytics refresh, model training/inference and non-urgent exports;
2. bulk imports, media transformations, report generation and non-urgent synchronization;
3. noncritical dashboards and optional convenience features;
4. low-priority administrative interactions.

Preserve essential access to active clinical work wherever possible. Never degrade by removing patient identity checks, authorization, audit logging, medication safety checks or data-integrity controls. If safe processing cannot be guaranteed, stop that function and activate the approved manual workflow.

### Data freshness and integrity
- Every replicated/cached datum carries source, event/version, timestamp, freshness limit and stale/degraded indicator.
- Do not present stale beds, medication/allergy lists, orders, results, patient identity or staff coverage as current.
- No silent fallback to stale data for a clinical decision. Show source and age, then route through institution downtime rules.
- Durable queues use unique event IDs, idempotency, ordering where required, bounded retention and auditable replay.
- Recovery reconciles duplicate, delayed, reordered and partially completed events before normal queue processing resumes.

### Required load and failure tests
Use synthetic data and authorized environments to test normal, peak, burst, soak and dependency-loss behavior:
- expected peak and safety margin derived from measured workload;
- burst and flash-crowd patterns;
- DB latency, failover and connection-pool exhaustion;
- queue backlog, slow consumers and worker restart;
- object-store unavailability and large-upload limits;
- IdP/JWKS/DNS/certificate failures;
- app-instance loss and component loss;
- log/metrics storage pressure;
- retry storm and circuit-breaker activation;
- restore traffic and gradual re-admission after outage.

Success does not mean zero errors at every load. It means excess work is rejected safely, critical functions are protected, positive-feedback/crash loops are avoided and recovery is predictable.

## 5. Backup policy — 3-2-1-1-0 target

The institution must implement and test:
- **3 copies** of recoverable data;
- **2 different media or independent storage systems**;
- **1 copy separated** from primary site/failure domain;
- **1 offline or immutable copy** production credentials cannot alter/delete;
- **0 unverified restore errors** after integrity checks and restore exercises.

All copies must be encrypted. Backup management, encryption keys and recovery identities are separated from production. Retention lock/delete permissions require dual control. Monitor success, size anomalies, encryption, age, replication and deletion attempts.

### Complete backup scope

The inspected scripts implement an encrypted PostgreSQL backup and isolated database restore drill. Their documented scope is PostgreSQL only; they explicitly exclude media objects and institution-controlled KMS/HSM keys. This is not full MEDFLOW disaster recovery.

The production recovery set must cover, as applicable:
- PostgreSQL databases, WAL/PITR materials, schema/migration versions and verified roles/policies;
- encrypted media/object-store content and object manifests/checksums;
- key-management metadata, key identifiers, version/rotation/revocation and institution-controlled recovery escrow (never plaintext keys in Git or ordinary backup);
- release image/digest, SBOM, signature/provenance and migration artifact;
- configuration, certificates, trust stores and reverse-proxy configuration;
- queue/event state, idempotency records, workflow leases and audit logs;
- IdP integration configuration and service-identity recovery procedure;
- host/network/IaC configuration, firewall allowlists, monitoring rules and recovery runbooks.

A backup job is not proven until the institution can restore every required component, validate cross-references and run a clinical/operational workflow.

## 6. Restore and failover procedure

1. Incident Commander declares recovery and authorizes recovery environment.
2. Establish clean-room network, known-good host images and verified release artifact.
3. Verify backup provenance, immutability, checksum, encryption and malware status.
4. Recover key access through institution-approved KMS/HSM escrow.
5. Restore DB to isolated target; validate migration version, referential integrity, RLS/FORCE RLS and tenant/facility controls.
6. Restore object/media content; reconcile manifest hashes/counts against DB references.
7. Restore configuration/certificates/queues and verify identity service connectivity.
8. Run app preflight, security checks, synthetic smoke tests, authorization-negative tests and workflow acceptance.
9. Clinical Safety Lead approves reactivation; service owner confirms reconciliation.
10. Reconnect in stages; monitor latency, errors, queue lag, integrity and suspicious activity.
11. Keep old environment isolated until evidence is preserved and incident command approves disposal/rebuild.

Do not fail over both sides simultaneously or promote an uncertain replica without an approved split-brain/data-loss decision.

## 7. Clinical downtime and manual fallback

Each hospital must own approved downtime packs, paper forms, numbering rules and staffing procedures for patient identity/encounter; triage/arrival and bed census; medication orders and administration; lab/imaging requests, specimens and critical results; transfers, procedures, discharge and pending-result handover; safety event reporting; pharmacy and critical-stock transactions.

Rules:
- Use controlled downtime ID, timestamp, author and service; avoid duplicate identifiers.
- Record source and timezone; use two-person verification for high-risk medication, transfusion, identity merge and other institution-designated actions.
- Keep paper records and offline devices in secured physical custody.
- Do not store patient databases on personal laptops, USB devices or ad-hoc spreadsheets.
- Define who may access cached/read-only information and its maximum age. When freshness/identity cannot be verified, use the approved clinical manual procedure.
- On recovery, reconcile downtime transactions chronologically, preserve original forms, link each digital entry to downtime ID and original author/time, and verify orders, administrations, results and pending tasks.
- Do not backdate/overwrite; document late entry with event time and entry time.

## 8. Recovery objectives and exercises

Conduct BIA by facility/workflow. Approve RTO, RPO, maximum tolerable downtime, manual fallback duration/capacity, failover/failback authority and data reconciliation requirements.

Exercises:
- monthly automated backup integrity and alert review;
- scheduled restore drills covering DB and complete media/key/manifest scope;
- institution-approved tabletop exercises for ransomware, IdP outage, site loss and data disclosure;
- periodic technical failover/failback;
- annual full-site/alternate-site exercise where risk/resources permit;
- after each release, rollback test and migration compatibility check.

Each exercise generates a report, measured RTO/RPO, missed steps, corrective actions, owner and retest date.

## 9. SLO and operations dashboard

Track by facility/service: request latency p50/p95/p99; availability/error rate; DB connection use, query latency, locks, replication lag and storage headroom; queue depth/age, retries, dead-letter count, worker leases and recovery count; CPU, memory, disk I/O, capacity, file descriptors, network saturation; dependency availability/circuit-breaker state; backup age/success, restore-test result, immutable-copy status and key-recovery status; log/alert delay and time sync; freshness of patient, bed, medication, order and result feeds.

Dashboards distinguish real-time, delayed, estimated and unavailable sources.

## 10. Evidence references

- [CISA Ransomware Guide](https://www.cisa.gov/stopransomware/ransomware-guide) — offline, encrypted backups and restore testing.
- [NIST contingency planning](https://csrc.nist.gov/Topics/Security-and-Privacy/security-programs-and-operations/contingency-planning) — alternate systems, manual processing and recovery location.
- [Google SRE: Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) — overload, retries, load shedding, capacity/failure testing.
- [Google SRE: Handling Overload](https://sre.google/sre-book/handling-overload/) — admission control, utilization and retry budgets.
