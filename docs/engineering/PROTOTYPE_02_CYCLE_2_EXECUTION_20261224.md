# Prototype 0.2 — Cycle 2 execution report
**Cutoff:** 2026-12-24 · **Branch:** `integration/medflow-platform-train-20261223` · **PR:** #99 → `main` (open, not merged).  
**Starting HEAD:** `653ee4de82d12b78f390b9b47eeb98005848777f` · **Current code HEAD at report capture:** `f4592022469f21fd4a554048de8f1dc5f58ab0c5`.

## Executive result
Cycle 2 has two separate Workforce integrations:
1. The synthetic demonstration Workforce roster and shift assignments are durable in `synthetic_demo`; the demo dashboard reads its persisted projection.
2. Institutional Workforce create/approve/suspend commands publish versioned, privacy-minimized domain events through the existing Core transactional outbox; the integration test exercises relay and inbox consumption.

The contexts must remain separate. Synthetic roster members are fictitious; they never query/write institutional identity and do not enter the clinical outbox. Institutional event payloads contain a protected opaque reference and hash, not staff display names or credential data.

The PostgreSQL-backed CI test job on code SHA `f4592022469f21fd4a554048de8f1dc5f58ab0c5` passed: **472 tests, 472 pass, 0 fail, 0 skipped** (18.75 s). Core simulation passed **44/44**, interoperability simulation returned `passed`, the deterministic 10,000-case private-market bed-turnover simulation completed, and intervention validation achieved complete pairwise coverage (`coverageRatio=1`, anomaly detection and resource invariants passed). The candidate also passed the 203-file JavaScript parser gate, 43-migration registry check, container build/runtime smoke, institutional and synthetic Compose validation, code quality, CodeQL, Trivy, OSV, Gitleaks and dependency audit. The ZAP/k6 workflow completed all scanner, burst, threshold-verification and artifact-upload steps but GitHub marked the overall run `cancelled` while the branch ref was updated concurrently. Treat the workflow-level gate as pending until it is rerun on a stable HEAD. Its retained artifact reports all five k6 thresholds PASS.

This is **partial implementation, not Prototype 0.2 acceptance**.

## 1. Synthetic Workforce — persisted demonstration context
Migration: `db/synthetic-demo-migrations/0002_synthetic_workforce.sql`.

| Table | Responsibility |
|---|---|
| `synthetic_demo.workforce_shifts` | Versioned DAY, EVENING and overnight NIGHT catalogue. |
| `synthetic_demo.workforce_members` | Fictitious `SYN-WF-*` roster; `SYNTHETIC_ONLY` classification. |
| `synthetic_demo.workforce_planning_targets` | Scenario parameter by hospital, service, shift and role. |
| `synthetic_demo.workforce_assignments` | Dated, versioned shift assignment/status. |
| `synthetic_demo.workforce_events` | Append-only assignment history. |

The illustrative target (one physician and two nurses per service/shift) is not a regulatory staffing ratio, an approved hospital template, a real workforce census, professional credential or evidence of safe coverage.

The projection `GET /api/synthetic-operations/workforce` exposes registered roster members; assigned, planned, absent and unfilled positions; coverage `assignedPositions / plannedPositions * 100`; hospital/service/shift/role breakdown; source tables, period, snapshot time, method, model version, classification and explicit limitations.

Synthetic mutation endpoints:
- `POST /api/synthetic-operations/workforce/assignments`
- `POST /api/synthetic-operations/workforce/assignments/{uuid}/reassign`
- `POST /api/synthetic-operations/workforce/assignments/{uuid}/absence`
- `POST /api/synthetic-operations/workforce/assignments/{uuid}/release`

Mutations require demo role `director` or `it_admin`, use the pre-existing `synthetic_demo.commands` idempotency mechanism and persist assignment, command response and event together. Demo roles are not institutional OIDC/IAM or professional authorization. Runtime grants prohibit UPDATE of roster, planning targets and immutable events. Person/target advisory locks, assignment row locks/version checks, a partial unique index and PostgreSQL date-plus-time overlap checks protect concurrent schedule changes. The static three-row Workforce source was removed; UI reads PostgreSQL and displays unavailable when no DB is configured.

## 2. Institutional Workforce — durable Core outbox
Commit `f4592022469f21fd4a554048de8f1dc5f58ab0c5`:
- Adds `workforce_assignment` to `src/integration/event-catalog.js` and `contracts/v2/event-envelope.schema.json`.
- Adds `db/migrations/0048_workforce_assignment_outbox_events.sql` to extend outbox/inbox/consumer position aggregate checks and scope INSERT RLS to Workforce permissions.
- `src/workforce/repository.js` appends versioned domain events inside the same authorized transaction as institutional assignment create, approve and suspend.
- `test/integration/durable-outbox-inbox.integration.test.js` creates an assignment, verifies idempotent replay returns the same event, checks the envelope/hash and absence of actor subject/display name, relays the event, consumes it, suppresses a duplicate and verifies consumer aggregate position and one effect.

The existing Workflow Engine, event catalogue, outbox relay and inbox are reused. This does not bridge synthetic Workforce into the institutional outbox, nor finish event integration across Patient Administration, Operations, PISET and Evidence/Audit.

## 3. CI evidence and qualifications
**Exact code SHA tested:** `f4592022469f21fd4a554048de8f1dc5f58ab0c5`.

| Gate | Result |
|---|---|
| JavaScript parse | PASS — 203 files |
| SQL migration registry | PASS — 43 unique four-digit migration prefixes |
| PostgreSQL setup and institutional/synthetic migrations | PASS |
| `npm test` | PASS — 472/472, no skips or failures |
| Core simulation | PASS — 44/44 |
| Interoperability simulation | PASS |
| Private-market turnover model | PASS — 10,000 deterministic cases; seed `20261221` |
| Synthetic intervention stress/pairwise | PASS — coverage ratio 1; anomaly and resource invariants passed |
| Institutional container build and hardened runtime smoke | PASS |
| Compose validation | PASS — institutional and synthetic |
| Code quality/security/dependency audit/secret protection/supply chain | PASS |
| Isolated ZAP and bounded k6 | PARTIAL — ZAP and k6 steps completed; aggregate run marked `cancelled`; all five k6 thresholds verified PASS; rerun required for a green workflow conclusion |

Coverage was produced in the exact SHA test run: **88.75% lines, 73.14% branches and 93.69% functions** globally. Critical modules by line coverage: `server.js` 95.30%; `workflow-repository.js` 88.91%; institutional `workforce/repository.js` 93.75%; `domain-events.js` 90.32%; `inbox-consumer.js` 98.52%; `outbox-relay.js` 85.56%; `synthetic-operations/service.js` 89.16%; `piset/demo-service.js` 89.50%; and `synthetic-hospital/network-service.js` 96.19%. The global line target and the listed critical-module line targets are met in this test run. Branch/function coverage is not uniformly above 85%, and this evidence must be refreshed on the final release SHA.

The 10,000-case bed-turnover simulation is not a 10,000-patient PostgreSQL data-volume test. The k6 burst ran for **45 seconds**, reached **20 VU**, completed **1,080 iterations / 7,561 HTTP requests / 7,561 checks**, with zero failed HTTP requests and zero failed checks; throughput was **167.85 requests/s**, HTTP p95 **283.84 ms**, p99 **391.27 ms**, and end-to-end synthetic journey p95 **690 ms**. The five configured thresholds passed. This bounded burst is not the required 20-VU/10-minute sustained benchmark, 40/60-VU stress or 10-VU/30-minute soak, and gives no production scalability claim.

### 3.1 Follow-up verification on the latest PR code HEAD

The follow-up run on code HEAD `d92c1fd1c1e35bfec191c2b3464e68539d42b0ab` completed on 2026-12-24. All six PR workflows passed on this exact SHA: tests, code quality, security/CodeQL, secret protection, supply-chain security and isolated adversarial testing. The PostgreSQL-backed test suite remained **472 passed, 0 failed, 0 skipped**; the 203-file parser, 43-migration registry, Core 44/44 simulation, interoperability simulation, deterministic 10,000-case model and pairwise intervention campaign also passed.

**Final isolated adversarial artifact:** workflow run `51529782983`, artifact ID `17745158362`, SHA `d92c1fd1c1e35bfec191c2b3464e68539d42b0ab`.

The 45-second k6 burst reached **20 VUs**, completed **1,138 iterations**, **7,967 HTTP requests** and **7,967 checks** with zero HTTP failures and zero failed checks. Throughput was **176.54 requests/s**; HTTP p95 **281.15 ms** and p99 **386.71 ms**; end-to-end synthetic journey p95 **603 ms**. All five machine-verifiable thresholds passed (HTTP failures <1%, checks >99%, HTTP p95 <1,500 ms, HTTP p99 <3,000 ms, synthetic journey p95 <1,000 ms). This is still a 45-second burst, not a sustained 10-minute test, progressive 40/60-VU stress or 30-minute soak.

ZAP 2.17.1 reported two instances of plugin 10031, both **Informational (Low), confidence 1**, no attack string and no evidence of successful exploitation. They correspond to the static page's default `ageYears=42` input and `consultationSpecialty=MEDICINA_INTERNA` option values. Source-to-sink review confirmed the server returns the static file using `url.pathname`, the query string is not incorporated into the response, and the client does not read `location.search` or `URLSearchParams`. Dynamic values subsequently inserted into UI HTML are escaped by `escapeHtml`. The expanded isolated regression supplied an attribute-breakout and an element-breakout payload to both flagged parameters and verified the complete response was byte-for-byte identical to the baseline page, with the original safe attributes intact.

**Disposition:** plugin 10031 is **not exploitable in the inspected `/synthetic-operations.html` query-parameter path, based on the reviewed source and passing payload regression**. This disposition is scoped to those two findings and that static route only. It is not a global XSS assessment, an ASVS evaluation or proof that all MEDFLOW HTML sinks are safe; those broader checks remain in C2-08/C2-09's security backlog. The isolated workflow completed scan, k6 threshold verification, artifact upload and environment cleanup successfully.

## 4. Remaining Prototype 0.2 acceptance gates
| ID | Open requirement | Closure evidence |
|---|---|---|
| C2-01 | Complete durable patient journey registration→admission→triage→service/bed→observations/evolution→consult/review→transfer→discharge | Explicit state graph; valid/invalid edges; actor authorization; idempotency; concurrency; reconciliation. |
| C2-02 | Event integration across Patient Administration, Operations, Workforce, Workflow Engine, PISET, Evidence/Audit | Versioned contracts; transactional outbox/inbox; authorized consumers; ordering/version gaps; dedupe; retries/DLQ/replay; end-to-end effect evidence. Institutional Workforce outbox is only a partial slice. |
| C2-03 | Institutional Workforce dashboard projection | Read-only, tenant/facility/purpose-scoped approved/effective assignments and real coverage; no synthetic staffing targets. |
| C2-04 | PISET operational indicators | Governed numerator/denominator, period, geography, source, model/version, method, suppression and reconciliation; no use of bed capacity as incidence denominator. |
| C2-05 | Load matrix | 5-VU smoke; 20-VU/10-minute sustained; progressive 40/60-VU stress; 10-VU/30-minute soak; p50/p95/p99, throughput, errors, SQL/pool/locks, CPU/RAM and abort guards. |
| C2-06 | Persistent data-volume campaigns | DB-backed 100/1,000/10,000 patient datasets with reconciliation and resource reports. |
| C2-07 | Resilience | API/PostgreSQL/worker interruption, transaction crash, replay/retry and backup-restore drills; committed commands survive and uncommitted changes roll back. |
| C2-08 | OWASP ASVS 5.0.0 | Requirement→implementation→test→evidence→result mapping and independent review; no certification claim. |
| C2-09 | ZAP plugin 10031 hotspot | Scoped finding closed as not exploitable for the inspected static `/synthetic-operations.html` query path: two informational instances, confidence 1, no attack/evidence; source-to-sink trace and attribute/element-breakout regression passed with an identical baseline HTML response. No global XSS or ASVS closure is claimed. |
| C2-10 | Trivy suppression/VEX review | Exact package/version/CVE, reachability, rationale, expiry and owner; no blanket exclusions. |
| C2-11 | FHIR R4/HL7 v2/IHE | Validator-backed profiles, terminology/identifiers, ACK/NACK, retry/reconciliation and authorized partner test. |
| C2-12 | Mexico and Querétaro legal mapping | Current legal text, responsible/processor role, local state law, EIPDP, notices, ARCO, retention, transfers and counsel review. |
| C2-13 | Institutional installation | Clean target machine, secrets/restore, OIDC/IdP, observability and authorized institution acceptance. |
| C2-14 | Coverage | Exact final-HEAD repository aggregate and per-critical-module line/branch/function coverage. |

## 5. Release decision
**Cycle 2: PARTIAL IMPLEMENTATION — Prototype 0.2 NOT ACCEPTED.** Synthetic Workforce is durably backed; institutional Workforce now emits events through the existing transactional outbox. On code HEAD `d92c1fd`, all six PR workflows passed, global line coverage was above 85%, and the scoped ZAP 10031 static-page finding was not exploitable with the documented source trace and payload regression. Full hospital workflow and multi-domain event integration, PISET operational measures, long-duration/scale tests, recovery drills, complete ASVS evidence, interoperability conformance and institutional/legal approval remain open.

Keep PR #99 open. Do not merge or deploy with real patient data on this evidence.
