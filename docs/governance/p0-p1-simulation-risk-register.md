# MEDFLOW P0/P1 simulation risk register — initial experiment status

**Basis:** synthetic executable laboratory added on the current feature branch. This is an engineering status supplement, not institutional risk acceptance and not a replacement for the master risk register.

| Requirement | Simulated coverage added | Result of encoded cases | Residual blocker before production |
|---|---|---|---|
| P0-1 Identity/authorization | Unknown/forged token, expired/revoked session, suspended identity, cloned principal, tenant scope, permission/purpose gates; server-injected write authorization; consumer service scope | 7 identity + mutation/consumer cases | Real IdP, signing/key validation, revocation propagation, full RBAC/ABAC, human attestation, break-glass and production security review |
| P0-2 Persistence | Pre-commit rollback, post-commit lost ACK, idempotent retry, payload conflict, stale expected version, duplicate command ID, deny-before-mutation and revoked-session recheck | 7 modeled cases | Real PostgreSQL transaction, RLS, concurrent races, constraints, WAL/durability, connection-pool isolation and restore |
| P0-3 Evidence/audit | SHA-256 verification, extraction provenance, injected approval/amendment attestation, one-time attestation identifiers, revision lineage, epistemic-state preservation | 11+ modeled cases | Real encrypted object store, access controls, append-only audit, authorized approval evidence, legal retention and independent tamper controls |
| P0-4 Transactional workflow | Atomic record+outbox model, envelope validation, service-authorized consume, relay duplicate, inbox dedup, aggregate version, finite retry/DLQ and bounded queue | 5 event cases plus transaction tests | Actual DB outbox/inbox, worker process crash/restart, broker/adapter integration and operational replay controls |
| P0-5 Pathway/safety | Admission stage preconditions, ambiguity, stale bed source, missing receipt, handoff ACK and transition version | 6 cases | Semantic reconciliation with clinical seven-stage engine, institutional workflow discovery, complete transition enumeration and clinical safety governance |
| P1-1 Offline recovery | WAN loss/local operation, DB outage, object-store outage, IdP outage, local worker outage, partner outage, LAN outage and queue saturation policy | 7 synthetic degraded-mode cases; no real outage injection | Actual on-prem host/network/DB/object-store restore drills and institution-set RPO/RTO |
| P1-2 Interoperability | CloudEvents-like event shape, schema rejection, scoped consumer identity, partner outage and pending work | Partial; no live partner adapter | Partner-specific FHIR/HL7/DICOM profiles, external IDs, reconciliation and contract tests |
| P1-3 Capacity | 3 synthetic M/M/c scenarios + 9 one-factor-at-a-time parameter sweeps, each × 30 seeded replications; p50/p95/p99 wait, queue, pending, rejection, throughput and utilization | Exploratory only | Calibrate using authorized site workload and target hardware; run load/stress/spike/soak, resource and DB contention tests |
| P1-4 Human factors | Single-owner handoff acknowledgement and explicit pending items modeled | Partial | Representative-user usability, interruptions, alert burden, downtime and clinical workflow evaluation |

## Status vocabulary

- `SIMULATED`: behavior is represented in the model.
- `UNIT_TESTED`: assertion ran on the code under test.
- `BOUNDED_MODEL_CHECKED`: exhaustive within stated finite model bounds.
- `POSTGRES_INTEGRATION_TESTED`: not achieved in this cycle.
- `BENCHMARK_TESTED`: not achieved for real infrastructure.
- `INSTITUTIONALLY_VALIDATED`: not achieved.
- `CLINICALLY_VALIDATED`: not achieved.

## Current verified CI snapshot — 2026-12-16 (America/Mexico_City)

GitHub Actions run [49955793745](https://github.com/angelitous/Med_flow/actions/runs/49955793745), job 153978510647, tested the current PR merge ref `5809757173da9adeeda1aa7f71df0935dac5192d` for feature head `2311cab5826a5e36a873f2b54e5aba157e41ea65`.

- `npm ci --ignore-scripts --no-audit --no-fund`: passed using the committed lockfile.
- `npm test`: **56 passed, 0 failed, 0 skipped**. This includes the Ajv Draft 2020-12 schema compilation and positive/negative instance validation tests.
- `npm run simulation:core`: **44/44 synthetic cases passed**; bounded JavaScript explorer visited **11 states**; 3 capacity scenarios and 9 one-factor sensitivity experiments ran with 30 independent replications per capacity scenario.
- Five simulation output files were uploaded as a CI artifact.

This supersedes the earlier isolated-harness note that one Ajv test was skipped and the current lockfile pipeline was awaiting a run. The earlier result remains historical, not the current status.

The TLA+ specification/configuration exists, but TLC execution is not evidenced. The simulation remains in-memory and synthetic: it does not establish PostgreSQL transaction/isolation guarantees, durable storage, multi-process recovery, actual network behavior, institutional authorization, hospital capacity or clinical safety.

No requirement is closed for real patient use solely because its synthetic case passes.
