# ADR-044 — Distributed admission control for partner worker replicas

- **Status:** Accepted for the synthetic partner FHIR polling worker.
- **Date:** 2026-12-22
- **Related:** ADR-028, ADR-029, ADR-030, ADR-031, ADR-032.
- **Implementation:** `db/migrations/0030_partner_worker_global_capacity.sql`, `persistence-repository.js`, `poll-worker.js`, `transaction.js`.

## Context

ADR-032 isolated tenant/facility failures and made worker shutdown lease-safe, but its circuit breaker and execution concurrency were process-local. With multiple worker replicas, each process could independently claim its local batch, so the aggregate number of in-flight jobs could grow with replica count. Per-facility `SKIP LOCKED` prevented duplicate claims of one job, but did not itself impose a shared institution-wide capacity ceiling or a per-facility sublimit across replicas.

MEDFLOW targets on-premises deployments where adding Redis or another always-on coordination service creates an extra operational dependency. PostgreSQL already stores the durable job queue, fencing tokens, RLS context and append-only state transitions.

## Decision

1. Use PostgreSQL as the shared admission authority for the `partner_sandbox_poll` service. Do not add Redis or a separate coordinator for this bounded first implementation.
2. Store a policy row per `(tenant_id, service_code)`. A newly bootstrapped policy defaults to 8 institution-wide active leases and 4 active leases per facility. A separate `integration.partner.sandbox.capacity.manage` permission configures limits within hard bounds (1–256 globally and 1–50 per facility, with the facility limit no greater than the global limit).
3. In the same authorized transaction as job claiming, acquire `pg_advisory_xact_lock(hashtextextended(...))` using an application-owned namespace plus the tenant/service identity. Policy configuration acquires the identical lock. After admission locking, create the default policy if absent and read it normally. This is the admission mutex shared by replicas and policy changes for that tenant/service. Transaction-scoped advisory locks avoid granting the worker UPDATE privileges on the policy row; this matters because PostgreSQL applies UPDATE RLS policies to `SELECT FOR UPDATE`. The lock is released automatically at commit or rollback; no remote call is made while holding it. Policy changes use an atomic delete-and-insert replacement under that same lock, and the application role has no UPDATE grant on the policy table. RLS permits policy deletion and custom insertion only to the capacity-management permission; a failed insert rolls the delete back.
4. Count unexpired reservations across the tenant and the calling facility. Limit the claim query to the minimum of requested batch size, global free slots and facility free slots. Keep `FOR UPDATE SKIP LOCKED` on job rows for efficient queue consumption.
5. Assign every claimed job a random `capacity_reservation_id`, and write the job lease plus the reservation in the same transaction. A composite foreign key binds the reservation to its job. The existing random lease token and monotonic lease generation continue to fence stale workers.
6. Release the precise reservation in the same transaction that transitions a job to pending/completed, retry, quarantine or shutdown release. Reservations expire at the corresponding lease deadline; expired reservations no longer count even before lazy physical cleanup. Reclaiming a job issues a new reservation ID and a new lease generation/token.
7. Keep control-plane visibility separate from clinical data. A process-authorized worker may read tenant-wide opaque reservation IDs, facility IDs and expiry timestamps to calculate aggregate usage. It may insert or delete reservations only for its verified current facility. The table contains no patient, encounter, FHIR payload or protected-resource reference.
8. Lowering capacity does not revoke already active leases. The system stops admitting new work until live usage is below the new ceiling. This avoids interrupting legitimate in-flight requests and avoids invalidating leases merely because an administrator changed a limit.
9. Preserve the process-local breaker from ADR-032 as a local pressure valve. This ADR does not claim to distribute breaker state, process CPU/memory quotas, or concurrency limits for other MEDFLOW services.

## Invariants

- For each tenant and service, the number of unexpired reservations must not exceed `max_concurrent` after each successful admission transaction.
- For each tenant, service and facility, the number of unexpired reservations must not exceed `max_per_facility` after each successful admission transaction.
- Every claimed leased job has exactly one reservation ID; every reservation references exactly one leased job through the composite foreign key.
- A lease-ending transition deletes the matching reservation and clears the job reservation ID atomically.
- A worker can release a reservation only when its job lease token and generation still match and the reservation belongs to its tenant/facility.
- An expired or superseded worker cannot finalize the job, even if its process continues running after the lease deadline.
- A stale reservation cannot consume capacity indefinitely: the database count filters by `lease_until > now()`, and lazy cleanup is safe to perform from the owning facility's context.
- The global policy row is scoped to one tenant and service; no admission decision can consume another tenant's capacity.

## Alternatives considered

### Process-local semaphores only

Rejected as the global authority. Each replica would enforce its own limit, so total concurrency would scale with replica count and no institution-wide invariant would exist.

### Redis/distributed lock service

Not selected for this iteration. PostgreSQL is already required for durable job state and leases. Introducing another quorum, persistence and on-prem operations surface would be unjustified for the current bounded queue. Revisit if PostgreSQL lock contention becomes a measured bottleneck or multiple high-throughput worker families need an independent scheduling plane.

### Row-level `SELECT FOR UPDATE` on the policy row

Rejected after RLS review. PostgreSQL applies UPDATE RLS policies to `SELECT FOR UPDATE`, which would require granting the worker role a policy that also allows actual updates. That is broader than necessary for a worker that should only read policy and account for capacity.

### Session-level advisory lock

Rejected. A session lock would need explicit release and careful handling of pooled connections, since it survives transaction rollback and remains attached to the session. The transaction-level advisory lock is released automatically at the end of the authorized transaction.

### One global lock for all tenants/services

Rejected because it serializes unrelated institutions and worker families. Admission is serialized only on the tenant/service advisory-lock key.

### Strict round-robin scheduling

Deferred. Per-facility limits provide a hard bound against one facility occupying the whole quota, but do not guarantee strict round-robin fairness across all facilities. A future scheduler may add weighted/fair queues with explicit starvation bounds if operational evidence supports it.

## Failure model and operational constraints

- Apply migration `0028` only after stopping legacy partner-worker processes. Pre-migration finalizers do not know about capacity reservation IDs; running mixed old/new versions against the new invariant is unsupported. Backfilled leases remain capacity reservations and can be reclaimed by the new worker after the recorded expiry.
- PostgreSQL transaction failure rolls back both job lease and capacity reservation.
- If a worker process dies, its reservation stops counting at lease expiry. A later claim can reclaim the job and issues a new fencing token and reservation.
- If PostgreSQL is unavailable, no new claims can be admitted. The worker fails closed rather than claiming against a local cache of capacity.
- If a policy is reduced below current active usage, existing work is not killed; admission waits until enough leases expire or finish.
- Capacity reservation rows are control metadata and are lazily cleaned per facility; monitoring should alert on stale rows and repeated reclamation.
- Admission's transaction advisory lock serializes the short claim transaction per tenant/service. Database lock-wait metrics and bounded batch sizes are therefore required.
- The quota measures active leased jobs, not CPU, RAM, sockets, database connections or downstream partner rate limits. Those require separate controls.
- On-prem operations must include PostgreSQL HA/failover, backup/restore, time synchronization and alerting. A database failover still requires normal fenced lease expiry/recovery behavior.

## Validation plan

The PostgreSQL integration test provisions two synthetic facilities under one tenant, gives each a separate worker authorization context and runs claims concurrently. With a configured global limit of 2 and per-facility limit of 1, each facility can claim one job; further claims from either replica are denied while total usage is 2. It also verifies unauthorized policy mutation, invalid limits, shutdown reservation release, node-death expiry, stale fencing rejection, cross-facility capacity availability and reservation cleanup.

CI must run the full unit/integration test suite, database migrations, core and interop simulations, static analysis, and security/supply-chain checks before the PR is reviewable. Synthetic verification is not a production load qualification, hospital acceptance test, clinical validation, or HA certification.

## References

- PostgreSQL, *Explicit Locking* — transaction-level advisory locks and application-defined lock keys: https://www.postgresql.org/docs/current/explicit-locking.html
- PostgreSQL, *CREATE POLICY* — UPDATE policies also apply to `SELECT FOR UPDATE`: https://www.postgresql.org/docs/current/sql-createpolicy.html
- PostgreSQL, *SELECT* — `FOR UPDATE`, `SKIP LOCKED` and locking clauses: https://www.postgresql.org/docs/current/sql-select.html
- PostgreSQL, *Row Security Policies* — policy evaluation and forced row security: https://www.postgresql.org/docs/current/ddl-rowsecurity.html

## 2027-01-02 — Canonical implementation and competing proposal disposition

The current MEDFLOW integration train selects the PostgreSQL advisory-lock and reservation implementation from PR #67, not the alternate PR #66 migration/design. The canonical migration sequence on this branch is:

- `0030_partner_worker_global_capacity.sql`: tenant-wide and per-facility admission limits for `partner_sandbox_poll`, with transaction-scoped advisory locking, opaque reservation IDs, and fenced job leases.
- `0045_partner_worker_admission_rate_budget.sql`: database-time token-bucket control for **job admissions** (default 60 admissions/minute, configurable 1–3600). This is not an outbound HTTP/FHIR request-rate guarantee.
- PR #69's exact-reservation release behavior is represented in the current repository implementation: successful completion, shutdown release, retry and quarantine remove the reservation in the same authorized transaction as the job state transition.

### Superseded alternative

PR #66 (`0028_partner_worker_distributed_capacity.sql`) is **superseded for this integration train**. It reintroduces a conflicting migration number and a separate `partner_fhir_poll` service policy, changes the capacity manager permission and reservation model, and serializes through a policy-row mutex/database triggers. Merging it alongside the selected implementation would create two incompatible policy models and migration collisions.

Its useful rate-budget idea is already retained, with a versioned forward migration, by `0045_partner_worker_admission_rate_budget.sql`. Do not cherry-pick the #66 migration or replace the current repository wholesale.

### Required operational posture

- PR #67 is the selected baseline design; PR #69 is its required lease-release correction; PR #74 is the admission token-bucket extension.
- Treat PR #66 as a superseded proposal, not as another staged unit to merge.
- Preserve tenant/facility RLS, fencing, fail-closed admission, audit attribution, rate-budget semantics and the PostgreSQL-only coordination plane.
- The selected implementation is a partner-sandbox worker control, not a universal scheduler for every MEDFLOW service. It does not guarantee CPU/RAM/socket budgets, fairness or an HTTP request ceiling.
- No institutional worker should be rolled out merely because synthetic CI passes; production rollout still needs a controlled migration and worker-version cutover.

This decision is specific to the versioned MEDFLOW integration candidate and does not alter `main`.