# Operational load validation — three-hospital synthetic network

**Scope:** software/API stress validation only. **Classification:** `SYNTHETIC_ONLY`.  
**Runtime:** isolated loopback HTTP server, in-memory state, no external integrations.

## Reproduce

    npm run simulation:operational-load

Optional bounded profile controls:

- `MEDFLOW_LOAD_LANES` (default 30; maximum 120)
- `MEDFLOW_LOAD_DURATION_SECONDS` (default 90; maximum 900)
- `MEDFLOW_LOAD_INTERVAL_MS` (default 1000; maximum 60000)
- `MEDFLOW_LOAD_REQUEST_TIMEOUT_MS` (default 10000; maximum 120000)

The default assigns 10 persistent lanes to each of the three synthetic hospitals. Each lane attempts one workflow cycle per second. A cycle reads, in sequence, the hospital's `state`, `beds`, `patients`, `staff`, `events`, and the network `overview`. After every 30 successfully completed cycles in a lane, it posts one one-replication 24-hour `compound-saturation` run.

## Workload arithmetic

At the default 30 lanes × 90 seconds × 1 target cycle/second:

- Target: 2,700 complete workflow cycles.
- GET target: 2,700 × 6 = 16,200.
- POST target: 30 lanes × 3 runs per lane = 90.
- Total target HTTP requests: 16,290, plus the separate preflight DES comparison request.

The runner performs a paired 24-hour discrete-event comparison with 30 common-random-number replications for the baseline and each of five candidate scenarios. There are six scenario arms × 30 replications × three hospitals = 540 hospital-scenario replication outputs. Candidates are `demand-surge`, `staff-shortage`, `bed-saturation`, `diagnostics-delay`, and `compound-saturation`.

The compound vector is deliberately extreme: demand 2.0×, staff availability 0.55×, admission requests 1.6×, diagnostic delay factor 2.0×, and accessible-bed availability 0.10×. It is a controlled stress input, not a clinically plausible prediction.

## Metrics and acceptance

The generated report records actual cycle counts, skipped cadence slots, per-hospital lane allocation, HTTP method/status counts, failed requests, response bytes, throughput, p50/p95/p99/max latency, event-loop delay, process CPU time and memory before/after. It then checks the patient-bed bijection for all three hospitals.

The initial CI guardrails are explicitly provisional engineering thresholds: at least 70% of target flow cycles completed, p95 request latency ≤3 seconds, p99 ≤10 seconds, no unexpected HTTP failures, every lane completing at least one flow, successful 30-replication paired comparison, and post-load bed/patient conservation. These thresholds are intended to catch severe regressions on the GitHub runner. They are not a production SLO, a validated hospital workload, or a clinical safety threshold. Retune only from documented hardware baselines and institution-approved aggregate workload evidence.

Report path: `simulation/operational-load/output/report.json`; CI uploads it as a workflow artifact.

## Interpretation and exclusions

A passing run establishes only that the current in-memory implementation handled this specific synthetic workload on the CI runner under the recorded profile. It does not establish production scalability, database throughput, multi-process consistency, network or storage resilience, actual hospital capacity, clinical validity, prediction accuracy, or safety. The test does not ingest PHI and does not connect to PostgreSQL, HIS/EHR, ADT, LIS, RIS/PACS, pharmacy, or government systems.

Before a real institutional performance claim, obtain an authorized aggregate workload profile and repeat baseline, stress, spike, breakpoint and soak tests on specified hospital-equivalent hardware. Preserve data provenance, model version, seed schedule and raw reports.
