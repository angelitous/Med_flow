# MEDFLOW — 10,000-session read-path remediation

**Scope:** isolated synthetic_demo runtime; no clinical Core reads/writes, no institutional data and no production capacity claim.

## Findings

The first mixed-role profile queried full collections on every loop: active patient census (up to 10,000 rows), beds (up to 20,000 rows) and an unbounded task queue. With thousands of doctors, nurses and pharmacy users, the same complete result sets were repeatedly read, serialized and transmitted. This mixes concurrent-session capacity with bulk-export behavior and amplifies database, Node.js heap, JSON serialization and network work.

## Changes in this stage

- Add opt-in keyset pagination (limit, cursor) to patient census, bed inventory and task queue reads. Existing calls without pagination keep their legacy response shape and behavior.
- Bound a page to 100 rows; default page size is 50.
- Preserve stable ordering and opaque cursors. Timestamp cursor values retain PostgreSQL text precision (including microseconds); do not round-trip them through JavaScript Date. A cursor is query data, not an authorization token; route-level DEMO authorization remains enforced.
- Add isolated partial/ordering indexes for the active census, bed inventory and priority-ordered task queue.
- Make the 10,000-session k6 profile request the first 50 visible records from paginated worklists instead of downloading entire collections.
- Expose MEDFLOW_DB_POOL_MAX (default 10; validated 1–20 by the existing pool factory) in the synthetic Compose runtime. This permits controlled comparisons without changing the default or blindly enlarging the pool.
- Sample the pool diagnostic endpoint at 500 ms instead of 2 seconds to reduce the chance of missing short queue bursts.

## Pool-tuning protocol

Do not raise the pool until a corrected baseline records waitingCount, app CPU/heap, database CPU/memory, active DB connections and per-role status counts. Compare pool sizes 10, 15 and 20 on the same machine, database seed, k6 script and ramp profile. Change one variable per run. Reject a larger pool if database CPU/latency or error rates worsen, even when application waitingCount falls.

The pool is per Node process. For multiple application replicas, estimate the total connection ceiling as:

replicas × pool_max + relay/consumer/worker pools + migration/admin reserve

Keep that total within a deliberately reserved fraction of PostgreSQL's connection budget; do not treat max_connections=100 as 100 connections available to the API pool.

## Acceptance

The remediation is not a capacity pass by itself. Re-run the same ramp and hold with corrected expected-403 handling and require:

- target reached: 10,000 simultaneous VUs;
- real HTTP failures below 1%;
- functional checks above 99%;
- p95 below 1,500 ms and p99 below 3,000 ms;
- stable DB/Node resource use, no connection acquisition timeouts and no loss of data-integrity/security invariants.

Retain raw k6 summary, console output, pool JSONL/summary, PostgreSQL telemetry, container telemetry and host telemetry. Report any role/status concentration rather than averaging away a failing module.

The k6 verifier compares console values within one unit of their displayed precision, but computes threshold pass/fail from the exact JSON metric.
