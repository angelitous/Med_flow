# MEDFLOW Prototype 0.1 — Test Evidence (Baseline Snapshot)

**Evidence subject:** PR #99, candidate HEAD \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`  
**Workflow run:** \`51502309672\` (test job)  
**Database service:** PostgreSQL 17 disposable CI service  
**Evidence classification:** exact-head GitHub Actions output; not a local laptop test.

## 1. Executed test layers

The successful CI job executed:

1. Dependency install and \`npm audit\`.
2. JavaScript syntax checks on selected critical files.
3. Integration-module catalog, event schema and merge-readiness validation.
4. Shell / Nginx / Docker configuration validation.
5. Docker build and hardened Distroless smoke.
6. Institutional Compose validation.
7. Test database bootstrap and ordered migrations.
8. Full \`npm test\` suite with Node test coverage.
9. \`npm run simulation:core\`.
10. \`npm run simulation:interop\`.
11. 10,000-case synthetic private-market simulation.
12. \`npm run simulation:interventions:stress\` with 400 cases per scenario and 10 replications.
13. Report-artifact upload and container cleanup.

## 2. Exact result summary

| Measure | Result |
|---|---:|
| SQL migration prefixes | 42 valid and unique |
| Node test pass | 457 |
| Node test fail | 0 |
| Node test skipped | 0 |
| Test duration | 24,062 ms |
| Global line coverage | 88.46% |
| Global branch coverage | 73.18% |
| Global function coverage | 93.40% |
| Institutional bootstrap checks | 44 passed, 0 failed |
| Intervention pairwise coverage ratio | 1.0 |

The pairwise figure refers to the synthetic scenario design covering combinations of selected scenario factors. It is not a clinical outcome, clinical-effectiveness or external-validity measure.

## 3. Selected network tests verified

The synthetic hospital network test suite includes assertions for:

- three separately identified hospital profiles and aggregate model reference capacity;
- per-hospital bed, patient and staff inventory reconciliation;
- seeded scenario reproducibility;
- demand-surge directionality against baseline;
- strict request and route validation;
- field-level provenance and synthetic assumptions;
- transfer of one inpatient between hospitals with patient/bed conservation;
- duplicate transfer command replay and payload-conflict rejection;
- destination-bed unavailability;
- aggregate admission boarding calculations and operational metric consistency;
- finite diagnostic technician capacity;
- paired scenario comparisons using common random numbers.

These are useful software and model-integrity tests, not a full clinical workflow or external calibration.

## 4. Security workflow snapshots

All six workflows associated with the candidate HEAD reported success. Specific results and limitations are in \`PROTOTYPE_01_SECURITY_ASSESSMENT.md\`.

## 5. Performance artifact

The adversarial workflow executed a k6 bounded synthetic burst at 20 peak virtual users for 45 seconds. The test makes three requests in each iteration:

- \`GET /healthz\`;
- \`GET /core/v1/patients\`, expected to be 404 in demo mode;
- \`GET /api/synthetic-hospital/overview\`, expected to be labelled \`SYNTHETIC_ONLY\`.

Exported metrics: 16,971 HTTP requests, 5,657 iterations, 376.99 requests/second, 0% HTTP request failures, 0 failed checks, p50 0.21392 ms, p95 0.539537 ms, maximum 1.969695 ms. A p99 value is not present in the exported summary fields.

**Important unresolved artifact discrepancy:** the k6 JSON summary marks the \`http_req_failed\`, \`checks\` and \`http_req_duration\` thresholds as false, even though the GitHub Actions job completed successfully and the printed console summary shows 0% failed requests and 0 failed checks. This result is not accepted as a final performance gate until the exact artifact is reproduced and the threshold interpretation is corrected.

The burst makes no patient/encounter writes and does not measure PostgreSQL transaction latency, worker queue delay or clinical workflow throughput.

## 6. Skips and unexecuted layers

- Full prototype E2E path in each of the three hospitals: not implemented.
- Three-hospital persisted PostgreSQL lifecycle: not implemented.
- Critical-domain-specific coverage confirmation: not established by the global summary.
- 20 VU sustained 10 minutes: not executed.
- Progressive 40 and 60 VU stress: not executed.
- 10 VU, 30-minute soak: not executed.
- 100 / 1,000 / 10,000 patient-volume integration: not established.
- Database/API/worker process interruption during a persisted end-to-end patient workflow: not executed.
- Clean Windows 11 setup on the user's laptop: not executed in this environment.

## 7. Artifact references

- Test workflow run: https://github.com/angelitous/Med_flow/actions/runs/51502309672
- Adversarial workflow run: https://github.com/angelitous/Med_flow/actions/runs/51502309619
- Integration PR: https://github.com/angelitous/Med_flow/pull/99

All results are from the exact candidate SHA above. Any new commit invalidates this exact-head attribution until CI is rerun.
