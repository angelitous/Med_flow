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

## Active synthetic census fixture

The mixed-role concurrency profile now seeds a deterministic, idempotent active census immediately before the read-only user ramp, after the transaction and 50-VU journey tests have completed. It uses only the isolated `synthetic_demo` database and the published/modelled Querétaro reference capacities already recorded in the synthetic hospital catalog:

- SESEQ: 120 beds × 88% modeled occupancy = 106 active synthetic encounters.
- IMSS HGR No. 1: 291 beds × 91% modeled occupancy = 265 active synthetic encounters.
- ISSSTE: 90 beds × 84% modeled occupancy = 76 active synthetic encounters.
- Total: 447 active encounters with 447 active bed assignments; the seed must reconcile occupied beds and active assignments with zero mismatches.

The occupancy ratios are scenario assumptions, not observed hospital occupancy. The fixture uses deterministic UUIDs and patient references, distributes occupied beds proportionally across modeled services, writes append-only synthetic admission events, and fails closed on identifier, encounter, assignment or census discrepancies. It is safe to rerun against the same synthetic database. It does not change the normal demo seed, clinical Core, institutional records or production data.

The 10,000-session k6 setup refuses to start the read ramp unless the 447 active encounters and bed assignments reconcile. It traverses all nine patient-census pages (50 rows per page, with 47 on the final page), asserting 447 unique encounter references, non-repeating cursors and a terminal page without a continuation cursor. This corrects the earlier profile's empty-active-census blind spot; it still measures only DEMO role headers, not authenticated OIDC identities or 10,000 real people.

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

## Telemetry isolation boundary

The load-diagnostics endpoint and sampler are restricted to the MEDFLOW synthetic-demo runtime. The sampler accepts only the exact internal URL `http://medflow-demo:4173/_internal/medflow/load-diagnostics`, requires a per-run 256-bit token, and writes to a fixed path under the CI report mount. It does not accept arbitrary hosts, URLs, output paths, OTLP endpoints, SaaS exporters or credentials from another project.

Only an explicit allowlist of synthetic PostgreSQL pool counts and MEDFLOW process resource counters is persisted. Unknown fields, patient identifiers, encounters, clinical payloads and fields belonging to another project are discarded before writing the JSONL report. The application route additionally requires DEMO runtime, the MEDFLOW synthetic pool, the exact internal Host header and the ephemeral token. The endpoint returns 404 outside this boundary.

The telemetry artifact remains a local MEDFLOW CI artifact with the workflow's existing retention policy; it is not sent to a central telemetry service or another repository/project.
