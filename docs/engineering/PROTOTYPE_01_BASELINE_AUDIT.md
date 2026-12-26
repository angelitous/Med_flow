# MEDFLOW Prototype 0.1 — Baseline Audit

**Audit date:** 2026-12-23 (America/Mexico_City)  
**Repository:** \`angelitous/Med_flow\`  
**Default branch:** \`main\`  
**Audited integration candidate:** \`integration/medflow-platform-train-20261223\`  
**Candidate PR:** [#99](https://github.com/angelitous/Med_flow/pull/99)  
**Candidate HEAD:** \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`  
**Main baseline:** \`890a4ae118d10ae306ed5b0057cc3a8b0f9c9bf5\`

## 1. Executive finding

The repository has a substantive on-premises modular-monolith foundation and a broad, tested set of institutional modules. PR #99 is the best current integration candidate. Its exact HEAD has a green six-workflow CI snapshot, a PostgreSQL 17 migration/integration run, synthetic network simulations and security automation.

**Prototype 0.1 is not complete.** The decisive blocker is the missing end-to-end operating path across the three synthetic hospitals. The default demo command center and three-hospital network are separate in-memory bounded contexts. They share a Node process and coordinated reset only; patient, bed, encounter and operational events are not one canonical persisted dataset. The institutional Core is a separate OIDC/PostgreSQL runtime and intentionally rejects synthetic-demo traffic. That boundary is appropriate, but the product currently lacks a governed, explicitly synthetic, durable operational plane for the prototype.

The audited demo must remain synthetic-only and must not be used for patient care, real bed allocation, diagnosis, treatment, or real institutional capacity claims.

## 2. Git and PR baseline

| Item | Observed state |
|---|---|
| Default branch | \`main\` |
| Main SHA | \`890a4ae118d10ae306ed5b0057cc3a8b0f9c9bf5\` |
| Candidate PR | #99, open, non-draft, mergeable at audit time |
| Candidate head | \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\` |
| Candidate ancestry | 54 commits ahead of main; 0 behind at audit time |
| Candidate diff | 53 files, +7,826 / -353 |
| Candidate CI | Six associated workflows successful |
| Main migration inventory | 42 SQL migrations; four-digit prefixes unique in CI |
| Node package requirement | \`engines.node >=22\` |
| CI database | Ephemeral PostgreSQL 17 |

The candidate branch was selected instead of creating a competing integration branch. No changes were pushed to \`main\`, and no merge was performed.

### Existing PR dependency snapshot

- **#23** — synthetic hospital environment foundation: closed and merged.
- **#24** — on-prem lifecycle/security: open draft, stacked on the #23 feature branch.
- **#27** — clinical intelligence, census and governed triage: open draft, stacked on #24; previously reported non-mergeable.
- **#39** — PISET aggregate intelligence: open, based on #27's feature branch.
- **#71** — local Goose/Ollama engineering loop: open draft, based directly on main; not a hospital-domain dependency.
- **#72** — migration-prefix validation: closed and merged.
- **#99** — integrated platform train: open; selected as the current consolidation candidate.
- **#76, #77, #78, #79 and #95** — newer staged extensions; not part of the accepted baseline and not safe to merge by title or PR description alone. The integration readiness script explicitly lists these as staged dependencies.
- **#100** — separate Querétaro population-frame proposal based on an older main SHA; it is non-mergeable at the audited snapshot and must be reconciled against the population frame already present in #99 before any integration.
- **#96** — diagnostic evidence proposal marked superseded by later upstream work; do not revive independently.

PR descriptions are not treated as proof of working code. Exact branch heads, tests and manifests govern the status labels in the companion acceptance matrix.

## 3. Architecture discovered

The repository implements a modular monolith with domain-owned persistence and ports/adapters. The institutional Core uses an authenticated OIDC request path, server-side authorization-context resolution, PostgreSQL transactions, tenant/facility/purpose scoping, row-level security, audit records, idempotent commands and outbox events in implemented slices.

The most relevant implemented areas visible in the candidate include:

- patient administration, opaque patient references, encounter records, patient access scopes, care-team assignments, bed inventory and bed assignments;
- workflow instances, tasks, handoffs, escalation and stage transitions;
- institutional profile registry and commissioning preflight;
- workforce assignments and lifecycle/access-block workflows;
- PISET aggregate imports, observations, candidate alerts and human review;
- partner-adapter and interoperability contracts;
- synthetic three-hospital network, population frame, transfer simulation and intervention-validation lab;
- separate clinical evidence-maturity logic that does not assert a diagnosis or permit autonomous action.

The Core API is not the default demo API. The institutional Core requires configured PostgreSQL and OIDC; the demo path is a different runtime mode. This is a deliberate trust boundary, not a defect to remove.

## 4. Three-hospital environment

The current network model exposes three separately identified synthetic profiles:

| Synthetic profile | Modelled censable-bed reference |
|---|---:|
| Querétaro General Hospital / SESEQ | 120 |
| Hospital General Regional No. 1 / IMSS | 291 |
| Querétaro General Hospital / ISSSTE | 90 |
| **Total reference capacity used by the model** | **501** |

The figures are field-level references in the model, not a current independently validated bed census. Service allocation, operational states, staff distribution for profiles without published counts, demand, arrivals, service times and simulation outputs remain synthetic assumptions. The source registry itself warns that it is not a complete directory and that some facilities, catchments and capacities remain unverified.

The network tests verify three identities, bed inventory reconciliation, seed reproducibility, explicit synthetic classification, transfer behavior, idempotent transfer commands, destination-capacity failure and patient/bed conservation. They do not verify an entire clinical encounter lifecycle in each hospital.

## 5. Current UI and runtime boundary

The default workspace at \`public/index.html\` and \`public/app.js\` calls demo endpoints such as \`/api/overview\`, \`/api/tasks\`, \`/api/patients\` and \`/api/demo/manifest\`. The synthetic campus/network workspace is exposed separately at \`/synthetic-hospital.html\` and \`/api/synthetic-hospital/network/*\`.

The integration manifest and demo runbook are explicit:

- both workspaces are served by one local Node process;
- command-center operations and campus/network simulation retain separate datasets;
- there is no shared patient registry or synchronization of patients, beds or tasks;
- reset coordinates the two volatile in-memory services;
- the synthetic workspace does not write to the authenticated PostgreSQL Core or external HIS/EHR/LIS/RIS/PACS systems;
- data are discarded when the Node process stops.

The primary UI also has role-oriented navigation pages whose contents include fixed demonstration data rather than persisted API-backed workflows. The role selector is a presentation control, not institutional identity or authorization.

## 6. Exact CI evidence observed on candidate HEAD

Associated workflows for \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`:

1. MEDFLOW code quality — successful.
2. MEDFLOW security — successful.
3. MEDFLOW secret protection — successful.
4. MEDFLOW supply-chain security — successful.
5. MEDFLOW tests — successful.
6. MEDFLOW isolated adversarial testing — successful.

Test workflow evidence:

- PostgreSQL 17 disposable service used for the database-backed test job.
- Migration registry: 42 SQL migrations, valid unique four-digit prefixes.
- Full Node test suite: 457 passed, 0 failed, 0 skipped.
- Node test duration: approximately 24.06 seconds.
- Global coverage: 88.46% lines, 73.18% branches, 93.40% functions.
- Institutional bootstrap report: 44 passed, 0 failed.
- Core simulation, interoperability simulation, private-market simulation and synthetic-intervention pairwise stress campaign executed.
- Intervention report: pairwise coverage ratio 1.0; this is scenario-factor coverage, not clinical efficacy.

The global line-coverage result exceeds 85%, but it does **not** prove that every critical domain individually has at least 85% line coverage. The 73.18% global branch result is reported separately. Critical-module coverage remains unverified pending a per-domain evidence report.

## 7. Initial technical conclusions

1. Keep the institutional Core and synthetic demonstration trust boundaries separate.
2. Do not merge staged PRs #76–#95 as a batch. Rebase one dependency at a time against the current candidate, resolve semantic conflicts and rerun all relevant gates.
3. Use the candidate's three-hospital profiles and provenance model; do not create a duplicate hospital dataset or claim actual institutional capacity.
4. The missing vertical slice is durable synthetic operations: canonical patient and encounter, facility/service/bed, event history, idempotent transitions, audit and cross-hospital transfer, isolated from clinical PHI/Core.
5. Before changing the schema, inspect existing patient, encounter, bed, workflow, tenant/facility and audit entities. Prefer extending the established Core patterns or a clearly separated simulation schema over a second database.
6. The final demo must prove persistence, concurrency integrity, restart recovery and UI/API consistency; memory-only success is insufficient.

## 8. Scope and evidence limits

This audit was performed against the connected GitHub repository and Actions artifacts. The local Windows workspace at \`C:\\Users\\angel\\source\\Med_flow\` was not mounted in this execution context. Therefore, no claim is made that local commands were run on the user's laptop. The test counts and metrics above are from the exact GitHub Actions run linked to the candidate SHA.

The audit is an engineering baseline, not a legal opinion, regulatory conformity assessment, third-party penetration test, clinical validation or institutional acceptance.
