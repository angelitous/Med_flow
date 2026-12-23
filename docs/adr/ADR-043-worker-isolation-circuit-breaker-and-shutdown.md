# ADR-043 — Tenant/facility worker isolation, circuit breaking and lease-safe shutdown

- **Status:** Accepted for the synthetic partner sandbox worker.
- **Date:** 2026-12-22
- **Related:** ADR-029, ADR-030, ADR-031.
- **Implementation:** `worker-supervisor.js`, `worker-resilience.js`, `poll-worker.js`, `persistence-repository.js`, `runtime.js`.

## Context

The partner poller already has tenant/facility RLS, bounded per-scope concurrency, PostgreSQL `SKIP LOCKED`, fenced leases, durable retries and idempotent shadow observations. Two operational gaps remained. First, a failure while resolving one facility authorization context could abort the rest of the scheduler cycle, coupling otherwise independent facilities. Second, shutdown stopped the supervisor loop but did not propagate cancellation into active remote requests; claimed work not yet started could remain leased until timeout.

## Decision

1. Treat each configured tenant/facility pair as an independent failure domain. A scope-specific context or batch failure is sanitized, recorded and contained; subsequent scopes still run. A global access-token read/signature failure remains global and fails closed.
2. Add a process-local scope circuit breaker. Three consecutive all-failed scoped batches open the circuit; authorization/context denials open immediately. Cooldown begins at 30 seconds, doubles on repeated opens and is capped at 300 seconds. An expired circuit allows one half-open probe. Success closes and resets the breaker. The breaker never changes a connector's durable status or bypasses PostgreSQL retry schedules.
3. Keep durable job retry and lease truth in PostgreSQL. The in-memory breaker only reduces repeated work in one supervisor process; replicas may open at different times. Cluster-wide connector circuit state is a separate future migration requiring a database-backed probe lease.
4. Propagate the supervisor AbortSignal through scoped batches and the FHIR runtime. No new claimed job begins once cancellation is observed. An active network request is aborted; already-durable shadow evidence/cursor work may finish at the application boundary.
5. Add a fenced lease-release operation for shutdown. It verifies job, lease token, lease generation and unexpired lease inside the authorized tenant/facility transaction; transitions `leased -> pending`; clears owner/token/expiry; makes the job due immediately; decrements the attempt counter to avoid charging a retry for an intentional shutdown; and writes an append-only transition plus audit event. A stale or expired worker cannot release the job.
6. Release every job claimed but not started when cancellation occurs. If the transport has already produced and durably committed its shadow observation and cursor, the worker completes the job rather than releasing it. Shadow observation idempotency protects replay if a crash occurs between persistence and final job transition.
7. Require a lease window at least 30 seconds longer than the worst-case request waves: `ceil(batchLimit / concurrency) * 30 seconds + 30 seconds`. This margin is checked before the supervisor binds its health server or starts the scheduler. It remains a bounded-operation assumption, not protection from an unbounded host pause.

## Alternatives rejected

- Let one tenant/facility authorization failure abort every configured scope: rejected because it creates unnecessary cross-facility availability coupling.
- Rely on a process-local breaker as the sole retry/circuit source: rejected because it disappears on restart and is not shared by replicas; PostgreSQL remains authoritative for durable due times, attempts and leases.
- Terminate active network requests without releasing leases: rejected because unstarted or interrupted jobs would remain unavailable until lease expiry.
- Requeue shutdown-interrupted work while incrementing retry attempts: rejected because planned maintenance/redeployment would consume partner retry budgets.
- Extend a lease without a fenced conditional write: rejected because an old worker must never extend or release work after a newer generation owns it.

## Validation

Synthetic tests cover breaker open/cooldown/half-open semantics, independent behavior between two scopes, scope-local authorization failure, AbortSignal propagation, zero-delay shutdown retry classification and no shadow/cursor writes for an interrupted request. The PostgreSQL integration test exercises fenced release and proves that shutdown does not consume an attempt and that the next claim receives a higher lease generation.

These are automated synthetic checks. They do not certify process supervision under arbitrary host suspension, Docker/Kubernetes orchestration behavior, distributed breaker convergence or production hospital availability.

## Deployment boundary

A future cluster-wide connector circuit breaker requires a database-backed probe lease and policy review. Production roll-out also requires stop-grace/lease monitoring, time synchronization, PostgreSQL availability and alerting for repeated scope breaker opens.
