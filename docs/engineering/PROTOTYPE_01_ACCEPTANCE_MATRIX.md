# MEDFLOW Prototype 0.1 — Acceptance Matrix

**Baseline candidate:** PR #99, HEAD \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`  
**Evaluation date:** 2026-12-23

Status values follow the execution directive:

- **VERIFIED** — exact evidence was executed and passed.
- **IMPLEMENTED** — code exists, but acceptance evidence is incomplete.
- **BLOCKED** — a dependency or missing integration prevents verification.
- **NOT IMPLEMENTED** — functionality is absent.

## Gate 1 — Architecture

| Requirement | Status | Evidence / next action |
|---|---|---|
| Modular-monolith/domain-owned structure preserved | IMPLEMENTED | Existing repositories and module catalog are present. Independent review of the full graph remains required. |
| Integration dependency graph reconciled | BLOCKED | Candidate PR #99 exists; staged PRs #76/#77/#78/#79/#95 still require exact-head rebase and validation. |
| One canonical source of truth per domain | BLOCKED | Demo patient/bed state is split across two memory stores; G-001. |
| No critical integration conflict | BLOCKED | Module readiness validates current snapshot, but future staged branches remain unresolved. |

**Gate result: BLOCKED.**

## Gate 2 — Database

| Requirement | Status | Evidence / next action |
|---|---|---|
| Ordered migration registry | VERIFIED | CI registry check: 42 valid unique four-digit prefixes. |
| PostgreSQL integration | VERIFIED | Candidate CI bootstraps and migrates disposable PostgreSQL 17; full test job passes. |
| Selected RLS / authorization paths | IMPLEMENTED | Database integration tests exist, but this is not a complete three-hospital isolation proof. |
| Durable three-hospital synthetic operations | NOT IMPLEMENTED | Network and command-center data remain volatile and separate. |
| Concurrent bed/transfer constraints on persisted records | NOT IMPLEMENTED | Current network invariants are in-memory. |

**Gate result: BLOCKED.**

## Gate 3 — Functional

| Requirement | Status | Evidence / next action |
|---|---|---|
| Three synthetic hospital profiles | VERIFIED | Network tests verify three separate IDs and 501 model reference beds. |
| Network scenarios and transfer conservation | VERIFIED | Seeded scenarios and transfer/idempotency tests pass. |
| Full patient lifecycle in each facility | NOT IMPLEMENTED | No complete durable registration-to-discharge workflow in the three-hospital data plane. |
| Clinical evidence and professional adjudication | IMPLEMENTED | Evidence-maturity logic and tests exist; not a connected clinical encounter UI path. |
| PISET persisted imports and human review | IMPLEMENTED | Institutional Core repository and endpoints exist; demo network projection is not connected. |
| Every command-center screen API-backed | BLOCKED | Some UI pages use fixed demo arrays; role selector is not IAM. |

**Gate result: BLOCKED.**

## Gate 4 — Security

| Requirement | Status | Evidence / next action |
|---|---|---|
| Automated code quality / CodeQL / dependency scan | VERIFIED | Candidate CI workflows successful; npm audit logs report 0 vulnerabilities. |
| Gitleaks / secret protection | VERIFIED | Candidate workflow successful. |
| Source/container scans | IMPLEMENTED | Trivy workflow is green, but logs note ignored/suppressed findings; review required. |
| ZAP active scan | IMPLEMENTED | ZAP artifact contains 14 endpoints and no alert entries; logs have 23 errors and 8 warnings, requiring triage. |
| Cross-hospital persisted tenant isolation | NOT IMPLEMENTED | Separate synthetic network does not currently use persisted hospital-scoped operations. |
| Full ASVS and independent penetration test | NOT IMPLEMENTED | No evidence of completed requirement-level ASVS or independent pentest. |

**Gate result: BLOCKED.**

## Gate 5 — Automated quality

| Requirement | Status | Evidence / next action |
|---|---|---|
| Existing test suite | VERIFIED | 457 passed, 0 failed, 0 skipped on the candidate HEAD. |
| Integration / migrations | VERIFIED | PostgreSQL 17 CI bootstrap/migration and associated tests passed. |
| Global line coverage >=85% | VERIFIED | 88.46% overall line coverage. |
| Critical-domain line coverage >=85% | BLOCKED | Per-domain coverage was not independently captured in this audit. |
| Branch coverage reported separately | VERIFIED | 73.18% overall branch coverage. |
| No skipped tests | VERIFIED | Exact test output reports 0 skipped. |

**Gate result: BLOCKED** until critical-module coverage is demonstrated.

## Gate 6 — Performance and recovery

| Requirement | Status | Evidence / next action |
|---|---|---|
| Bounded synthetic burst | IMPLEMENTED | 20 VUs over 45 seconds; 16,971 requests, 0 failed HTTP requests, p95 0.5395 ms in exported summary. |
| k6 threshold/report consistency | BLOCKED | Exported summary flags thresholds false despite the successful job; reproduce and correct before using as acceptance evidence. |
| 5 VU smoke / 20 VU 10-minute sustained | NOT IMPLEMENTED | Not present in current k6 profile. |
| Stress 40/60 VU / 30-minute soak | NOT IMPLEMENTED | Not present in current k6 profile. |
| Database-write performance and resource telemetry | NOT IMPLEMENTED | Current burst uses health, expected 404 Core boundary and synthetic overview reads only. |
| Process/database restart recovery | NOT IMPLEMENTED | No integrated operational persistence/replay test. |

**Gate result: BLOCKED.**

## Gate 7 — Reproducible demonstration

| Requirement | Status | Evidence / next action |
|---|---|---|
| Local runbook | IMPLEMENTED | Existing runbook provides npm startup and demo URLs. |
| Correct supported Node version | BLOCKED | Runbook says Node 20, package engine requires Node >=22. |
| One local startup sequence | IMPLEMENTED | \`npm start\` runs the local app; durable demo DB provisioning is not yet documented. |
| Seed / health check / reset | IMPLEMENTED | Synthetic sample and reset exist, but state is volatile. |
| Full three-hospital end-to-end workflow | NOT IMPLEMENTED | No durable journey in each hospital. |
| Reproducible teardown and restart with state recovery | NOT IMPLEMENTED | Current state resets on server restart. |

**Gate result: BLOCKED.**

## Overall acceptance decision

<badge>Not accepted</badge>

**Prototype 0.1 must not be declared complete.** The candidate is a valid integration baseline with useful verified software evidence. The first acceptance-blocking work is G-001 through G-007: one canonical, durable, synthetic three-hospital operational model; a complete lifecycle; explicit isolation from the clinical Core; and a UI that consumes the same persisted state.
