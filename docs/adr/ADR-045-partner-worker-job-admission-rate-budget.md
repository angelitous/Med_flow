# ADR-045 — Database-enforced partner poll-job admission budget

- **Status:** Proposed; awaiting code and PostgreSQL integration validation.
- **Date:** 2026-12-23
- **Related:** ADR-032 (worker isolation and recovery), ADR-044 (distributed global and per-facility admission capacity).
- **Implementation candidate:** `db/migrations/0045_partner_worker_admission_rate_budget.sql`, `src/integration/partner-sandbox/persistence-repository.js`.

## Context

ADR-044 provides a tenant-wide concurrency ceiling and a per-facility ceiling for partner polling. Those controls limit simultaneous active leases; they do not bound how quickly completed jobs can be admitted over time.

The sibling proposal in PR #66 called its token bucket `max_requests_per_minute`, but the repository consumes one token when a poll job is admitted. A single job can issue more than one outbound FHIR request. Calling this an HTTP request-rate limit would therefore overstate what the implementation measures.

## Decision proposed

1. Keep PostgreSQL as the shared admission authority and retain ADR-044's tenant/service transaction advisory lock, global concurrency cap and facility sublimit.
2. Add a separate token bucket named `max_job_admissions_per_minute` for the `partner_sandbox_poll` service. It measures job lease admissions, not HTTP requests, network requests or downstream partner quota.
3. Store `max_job_admissions_per_minute`, `admission_tokens` and `admission_refilled_at` in the tenant/service policy row. Default to 60 job admissions/minute, with an institutional configuration bound of 1–3600.
4. Refill from PostgreSQL time using a bounded token-bucket formula. A successful new capacity reservation consumes one token in the same transaction as job lease admission. Failed transactions roll back both job and reservation changes.
5. Keep application-side batch limiting for efficiency, but enforce the final rate, tenant cap, facility cap and job/reservation consistency in PostgreSQL triggers. Direct SQL from the runtime role must not be able to bypass them.
6. Give `medflow_app` only column-level UPDATE rights for the token-bucket state to the `integration.partner.sandbox.process` context. A database trigger rejects attempts by that process to change configured ceilings, actor attribution or policy identity, and rejects token minting or time reversal.
7. Permit `integration.partner.sandbox.capacity.manage` to update capacity configuration with actor attribution. A lower rate clamps the existing token balance to the new ceiling; increasing the configured rate does not mint a full new bucket. The policy row is updated in place. Configuration must not delete/recreate the policy row, because its reservation foreign key would otherwise cascade-delete active reservations and undercount live leases.
8. Remove runtime-role policy deletion. Policy configuration is an update/insert operation, not a delete-and-recreate operation. Active leases are not revoked by a capacity or rate change.
9. Keep the control-plane metadata limited to tenant/service, facility, reservation and lease timing; no patient, encounter, FHIR payload or protected resource data is added to the capacity tables.
10. Keep the partner's actual HTTP request-rate and burst limits as a separate connector/egress concern. They must be enforced at the HTTP client or egress boundary if the partner contract requires them; this ADR does not claim to do so.

## Invariants

- Every active leased poll job has exactly one matching capacity reservation.
- A reservation is admitted only within tenant-wide concurrency, per-facility concurrency and job-admission token limits.
- Every new reservation consumes one job-admission token.
- The token count is bounded between zero and the configured rate.
- Token refill uses database time, cannot move backwards or into the future, and cannot create more than the mathematically available tokens.
- A stale or expired worker cannot release or finalize a reservation belonging to a newer fencing generation.
- Completing, retrying, quarantining or shutting down a job changes the job state and releases the reservation atomically in one transaction.
- Updating policy limits never cascades away active reservations.
- An unavailable policy or PostgreSQL write fails closed; no process-local token cache is authoritative.
- The schema and tests do not describe job-admission tokens as HTTP requests.

## Operational behavior

- Lowering global or facility concurrency below current usage does not terminate active jobs; no additional work is admitted until usage falls below the new ceiling.
- Lowering the admission rate clamps available tokens to the new ceiling; any already-admitted jobs continue under their lease.
- The budget is tenant/service scoped, so one facility cannot spend another tenant's admission tokens.
- The advisory lock serializes admission for a tenant/service across replicas. Keep the transaction short and do not hold it across remote partner calls.
- Monitor token exhaustion, database advisory lock wait, lease expiry/reclaim, and repeated worker admission denials.

## Validation required before acceptance

- PostgreSQL 17 clean migration and upgrade tests.
- Two-facility, two-replica tests for tenant cap and facility cap (ADR-044).
- Token-bucket tests for default policy, configured rate, refill, burst limit and exhaustion after capacity release.
- Direct-SQL attempt to manufacture a leased job and reservation after token exhaustion must fail at the database boundary.
- Policy update while live reservations exist must preserve those reservations.
- Tests that unauthorised workers cannot modify policy, cannot mint tokens, cannot alter attribution, and cannot inspect another tenant or facility.
- Tests for completion, retry, quarantine, shutdown, expired lease reclamation and rollback.
- Full unit/integration suite, migration checks, code quality, security scans and isolated adversarial tests.

Synthetic CI is necessary but is not production load qualification, hospital acceptance, clinical validation, or a partner's contractual rate-limit verification.

## References

- PostgreSQL, *Explicit Locking*: https://www.postgresql.org/docs/current/explicit-locking.html
- PostgreSQL, *Row Security Policies*: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- PostgreSQL, *CREATE POLICY*: https://www.postgresql.org/docs/current/sql-createpolicy.html
- PostgreSQL, *CREATE TRIGGER*: https://www.postgresql.org/docs/current/sql-createtrigger.html
