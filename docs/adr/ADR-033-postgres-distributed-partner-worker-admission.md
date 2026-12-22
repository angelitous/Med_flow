# ADR-033: PostgreSQL-backed distributed partner-worker admission

- **Status:** Accepted for the synthetic partner sandbox runtime
- **Date:** 2026-12-22
- **Decision owners:** MEDFLOW architecture

## Context

The worker supervisor's batch size and concurrency settings are local to each process. With multiple replicas, each process could independently claim work and exceed an intended institution-level resource budget. The existing per-job leases already provide unique ownership, expiry and fencing, but they did not serialize admission against a shared concurrency or request-rate ceiling.

MEDFLOW is deployed on-premises and already depends on PostgreSQL as its durable authorization, job and audit store. Adding Redis or another coordination service would add an operational dependency without improving the correctness boundary needed here.

## Decision

Use PostgreSQL as the distributed admission coordinator.

1. Add one `partner_worker_capacity_policies` row per tenant and service. The first service is `partner_fhir_poll`. This policy is shared by all facilities and worker replicas under the institution.
2. Represent every admitted job with a `partner_worker_capacity_leases` reservation keyed by tenant, service, facility/job foreign key, opaque lease token/generation, owner and expiry. The reservation contains no patient or clinical data. Column-level SELECT grants hide facility, job and owner fields from `medflow_app`; workers can inspect only the tenant/service, opaque token/generation and expiry needed for institution-wide accounting. Do not widen job-table RLS to count another facility's jobs.
3. Every call to `claimDuePartnerPollJobs` inserts the safe default policy if absent, then locks the policy row with `SELECT ... FOR UPDATE` in the same authorized transaction that claims jobs.
4. While holding the row lock, expire stale reservations, compute the number of unexpired tenant-wide capacity reservations and calculate the replenished token-bucket balance using PostgreSQL time.
5. Claim no more than the caller's batch limit, remaining global concurrency or available whole request tokens. Insert each capacity reservation in the same transaction as its job lease. The reservation INSERT trigger independently locks the policy row, checks the matching facility-scoped job/owner and global active count, calculates the token balance with PostgreSQL wall-clock time, and consumes one token. This is the final database-level admission check, even if repository-level checks are bypassed.
6. Preserve the existing per-job lease token and generation as the operation fencing mechanism. Remove its capacity reservation atomically after a fenced job transition leaves the leased state. The reservation delete trigger permits cross-facility cleanup only after expiry; a live reservation can be removed only by its facility/owner after its job lease is no longer active. Expired reservations do not consume capacity and may be reclaimed with a higher generation.
7. Keep policy configuration separate from worker execution. Only a server-resolved `integration.partner.worker.capacity.manage` context can change limits. A database trigger independently rejects configuration edits under the process permission and binds the editor to the authenticated actor.
8. Fail closed when the shared policy or expected capacity reservation cannot be read, locked or updated. No local-only quota fallback is allowed.

Safe defaults are 2 concurrent jobs and 60 job admissions per minute. The institutional capacity manager holding the separate `integration.partner.worker.capacity.manage` grant may configure 1–32 concurrent jobs and 1–3600 admissions/minute. A downsize below the number of active reservations is rejected. This permission is independently checked through the usual MEDFLOW authorization transaction, RLS and a database trigger.

## Database enforcement details

- A `BEFORE INSERT` guard requires poll jobs to enter as `pending`; a lease can only be acquired by transitioning an existing pending/expired row.
- A `BEFORE UPDATE` guard requires every new lease to use exactly the next generation, a fresh token, the current actor as owner and a future expiry. Only the current owner may transition an unexpired lease.
- An `AFTER UPDATE` trigger on `partner_poll_jobs` creates the capacity reservation whenever the job becomes `leased` or is reclaimed with a new token/generation. Repository code does not create a second reservation.
- The reservation's own INSERT trigger is the final quota gate. If capacity or rate is exhausted, the trigger raises and PostgreSQL rolls back the job UPDATE with it. This also covers an accidental direct SQL lease update that bypasses the repository.
- The reservation DELETE trigger permits global cleanup only after expiry; a live reservation can be removed only by its owning facility/actor after its job has left the leased state.
- Policy SELECT is limited by column-level grants and tenant RLS to the worker process and explicit capacity manager; ordinary connector readers do not see policy metadata.

## Consequences

- Worker replicas can claim work concurrently while respecting one institution-wide capacity budget across multiple facilities.
- A single policy-row lock provides a serializable admission point. The lock is held only for the short claim transaction, never during network I/O.
- Token-bucket accounting is smooth rather than fixed-window. It is based on database time and is not affected by host clock skew.
- A job claimed and then abandoned before its outbound request still consumes a rate token. This conservative accounting avoids over-admission during shutdown or process failure.
- A worker crash leaves its jobs leased until expiry. Once expired, they stop counting against active capacity and can be reclaimed by another replica. The existing fencing generation rejects stale completion/release attempts.
- PostgreSQL is the coordination dependency and a per-tenant serialization point. The lock path should remain short and indexed; if future service volume requires partitioned admission, the global ceiling must still be preserved by a higher-level allocator.
- The process-local circuit breaker remains a local pressure valve, not a distributed source of truth.
- This controls MEDFLOW job admissions, not the behavior of an external HIS. If a process is suspended beyond lease expiry while a partner GET remains outstanding, a duplicate remote read is possible. Fencing prevents stale MEDFLOW mutations, but cannot revoke a request already accepted by the partner. Exactly-once remote reads are not claimed.

## Validation requirements

- Two concurrent claim transactions under one tenant and a concurrency ceiling of one must admit exactly one job.
- Workers authorized for different facilities of the same tenant must contend on the same reservation set without reading each other's job rows.
- Releasing the job lease must free concurrency but must not refund its consumed rate token.
- A one-request-per-minute token bucket must reject another admission until enough tokens refill.
- An unauthorized process context must not reconfigure policy limits.
- Existing RLS, audit, lease-expiry, generation-fencing and shutdown-recovery tests must remain green.
- Core and interoperability simulations, PostgreSQL migrations, static quality and security scans must pass before the branch is considered reviewable.
