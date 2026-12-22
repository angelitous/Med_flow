# MEDFLOW Capacity, Change and Delivery Guardrails
Version 1.0.0 | Engineering policy

## Sustainable architecture
Keep a modular monolith; extract services only when measured scaling, isolation, availability or security requirements justify it. One deployable application, institution PostgreSQL, object-storage abstraction, durable outbox/queue and observability. A bounded context is an ownership boundary, not a deployment. New infrastructure requires ADR with owner, cost, failure modes, backup, upgrade and exit plan.

## Work-in-progress limits
- One P0 end-to-end pathway and two supporting capabilities active per release train.
- One schema-breaking migration per release train maximum.
- Two active architectural changes touching shared contracts maximum.
- No work starts without domain owner, acceptance criteria, dependencies, test plan and operator.
- Finish, test and document a vertical slice before starting another.

## Release gates
0 Contract: owner, schemas, invariants, state machine, authorization/purpose, source-of-truth and version.
1 Domain: unit/property, negative, transition matrix and cross-tenant isolation tests.
2 Integration: outbox/idempotency, adapter contracts, replay, timeout, DLQ and reconciliation.
3 Operations: load/soak, backup restore, degraded mode, observability, runbook and rollback.
4 Institution: configuration approval, clinical governance, training, baseline and acceptance.
Green unit tests alone are not release certification. Demo may use synthetic data but labels simulated connectors and volatile persistence.

## Pilot SLO proposals, not guarantees
Availability target 99.5% monthly excluding agreed maintenance; measure before commitment. Read API p95 <500 ms and command API p95 <1 s under declared workload. Local event delivery p95 <5 s under normal queue load; alert on age/lag. Institution defines RPO/RTO. Initial proposal RPO <=15 min and RTO <=4 h only if restore drills prove it. No claim without reproducible hardware, dataset, concurrency, profile and artifact.

## Backpressure and isolation
Separate synchronous request budget from extraction/AI/integration workers. Bound worker concurrency, queue length, payload size, DB pool, CPU/memory and per-integration calls. Prioritize patient safety/core workflow over analytics, indexing, exports and model jobs. Per-tenant/facility quotas and fair scheduling prevent noisy neighbors. Circuit breakers/bulkheads prevent external outage exhausting core API. Defer/reject low-priority work explicitly before resource exhaustion. Store media in object storage; queue references/metadata only. AI workloads use bounded workers, timeout, resource limits, model allowlist and cancellation; no unbounded synchronous inference in clinical request path.

## Data pressure
No unlimited event/media/model retention. Define institutional retention classes before ingestion. Partition/archive high-volume tables based on measured growth. Read models/snapshots rebuildable; source records and approved evidence are not. Cache only derived non-authoritative data with TTL. Exports asynchronous, scoped, encrypted, expiring and audited. Monitor storage, backup size/restore duration, queue age, DLQ, DB connections/locks, p95/p99, errors and extraction backlog.

## Change control
ADRs for domain boundary, data authority, new dependency/protocol, security exception and irreversible migration. Contract registry and compatibility CI mandatory. Feature flags institution/facility scoped and default off for clinical-impacting features. Expand by configuration, not institution forks. Deprecation requires usage evidence, replacement, migration window and rollback. No production secrets or patient data in Git, fixtures, issues or CI logs.

## Definition of Done
Code, contracts, migrations, tests, threat/risk notes, observability, runbook, operator training notes, rollback and reproducible build delivered together.
