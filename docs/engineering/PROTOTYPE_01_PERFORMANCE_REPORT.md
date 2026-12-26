# MEDFLOW Prototype 0.1 — Performance Report (Baseline Snapshot)

**Candidate:** PR #99, HEAD \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`  
**k6 run:** https://github.com/angelitous/Med_flow/actions/runs/51502309619  
**Artifact:** \`medflow-synthetic-security-reports-51502309619\`  
**Test type:** isolated synthetic burst, not a hospital workflow benchmark.

## 1. Executed workload

The CI workflow starts the synthetic demonstration on an internal Docker network, then executes Grafana k6 1.8.2 using \`security/k6/medflow-synthetic-load.js\`.

The profile ramps to 20 virtual users over a 45-second scenario. Each iteration reads:

1. \`GET /healthz\`
2. \`GET /core/v1/patients\` with expected HTTP 404 in demo mode
3. \`GET /api/synthetic-hospital/overview\`, requiring \`SYNTHETIC_ONLY\` in the response

It is a bounded read-only availability and trust-boundary test. It does not write patients, create encounters, assign beds, transfer patients, persist events or exercise PostgreSQL.

## 2. Exported measurements

| Metric | Reported value |
|---|---:|
| Peak virtual users | 20 |
| Scenario duration | 45 s |
| HTTP requests | 16,971 |
| Iterations | 5,657 |
| Throughput | 376.99 requests/s |
| HTTP request failures | 0.00% |
| Failed checks | 0 |
| p50 / median response duration | 0.21392 ms |
| p90 response duration | 0.437711 ms |
| p95 response duration | 0.539537 ms |
| Maximum response duration | 1.969695 ms |
| p99 | Not present in exported metric fields |
| CPU / memory / DB / queue telemetry | Not captured |

These figures are specific to a loopback/internal Docker synthetic environment and three GET requests. They are not representative of a production hospital network, database-backed clinical command or multi-user workflow.

## 3. Evidence discrepancy

The exported \`k6-summary.json\` contains threshold entries marked \`false\` for:

- \`http_req_failed\` threshold \`rate<0.01\`;
- \`checks\` threshold \`rate>0.99\`;
- \`http_req_duration\` thresholds \`p(95)<1500\` and \`p(99)<3000\`.

This conflicts with the same artifact's reported values (0% request failures, all checks passing, p95 well below 1,500 ms), the k6 console summary, and the successful GitHub Actions job. This contradiction must be reproduced from the raw artifact and corrected before the test is treated as a performance pass. No p99 number should be invented from the p95 or maximum.

## 4. Provisional engineering targets

The execution directive sets provisional targets of:

- p95 below 500 ms for ordinary reads;
- p95 below 1,000 ms for ordinary writes.

The current synthetic read p95 is numerically below the read target, but the workload and threshold discrepancy mean this does not satisfy the target for the integrated application.

## 5. Required benchmark matrix

| Profile | Required workload | Status |
|---|---|---|
| Smoke | 5 VUs, health + read/write smoke | NOT EXECUTED |
| Sustained | 20 VUs for 10 minutes, API and PostgreSQL operations | NOT EXECUTED |
| Stress | Progressive 40 then 60 VUs, safely bounded | NOT EXECUTED |
| Soak | 10 VUs for 30 minutes | NOT EXECUTED |
| Data volumes | 100, 1,000 and 10,000 persistent synthetic patients across three hospitals | NOT EXECUTED |
| Recovery | database/API/worker interruption during committed synthetic workflows | NOT EXECUTED |

For each profile, collect p50/p95/p99, throughput, HTTP and transaction failures, PostgreSQL query/transaction latency, pool saturation, queue latency, event delay, CPU, memory, container restarts and integrity-oracle results.

The run must stop automatically if resource limits or data-integrity invariants are threatened.

**Performance gate status: BLOCKED.** The current k6 job is useful baseline evidence only.
