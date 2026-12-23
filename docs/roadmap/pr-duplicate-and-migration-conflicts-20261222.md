# MEDFLOW — Open PR duplicate, overlap and migration conflict report

**Audit date:** 2026-12-22  
**Repository:** `angelitous/Med_flow`  
**Scope:** all 42 open pull requests returned by the GitHub REST API during the PR-GRAPH-001 audit.  
**Evidence:** `open-pr-snapshot-20261222.json`, `integration-dependency-graph-20261222.json`, exact PR file lists, head/base OIDs, GitHub mergeability metadata, review submissions and latest check runs by head SHA.

## Executive result

- 42 open PRs were captured exactly once. 39 are Draft; 3 are non-Draft (#39, #42, #45). Only #71 targets `main` directly.
- No `APPROVED` or `CHANGES_REQUESTED` review submissions were found in the retrieved review records. Green CI is not a substitute for review or institutional approval.
- Three PRs are reported by GitHub as `mergeable=false` / `dirty`: #27, #57 and #61.
- Several branches have red or incomplete latest required checks. A prior green run does not override a newer failed/cancelled run on the same head.
- The branches form multiple dependency trains, not one PR-number sequence. Do not merge by PR number, title or open status.

## P0 — Migration namespace collision

All files below land in the same `db/migrations/` namespace. The numeric prefix is the migration order, so different files with the same prefix cannot safely coexist in one migration directory without renumbering and revalidating the complete chain.

| Prefix | PRs and migration files |
|---|---|
| 0019 | #39 `0019_piset_aggregate_intelligence.sql`; #35 `0019_clinical_documentation_runtime.sql`; #28 `0019_internal_resolution_case_registry.sql` |
| 0020 | #39 `0020_piset_database_privacy_invariants.sql`; #28 `0020_resolution_reporter_identity_scope.sql` |
| 0021 | #39 `0021_piset_additional_privacy_checks.sql`; #28 `0021_resolution_security_case_scope.sql` |
| 0022 | #39 `0022_piset_privacy_regex_correction.sql`; #28 `0022_resolution_transition_integrity.sql` |
| 0023 | #42 `0023_piset_live_bed_capacity_projection.sql`; #38 `0023_audit_action_resource_type_registry.sql`; #28 `0023_resolution_confidential_reporter_columns.sql` |
| 0024 | #42 `0024_piset_resource_small_cell_suppression.sql`; #28 `0024_resolution_triage_and_assignments.sql` |
| 0025 | #42 `0025_piset_explicit_denominator_source.sql`; #28 `0025_resolution_assignment_sla_and_escalation.sql` |
| 0027 | #49 `0027_workforce_service_scoped_access.sql`; #55 `0027_partner_sandbox_runtime.sql`; #47 `0027_nonclinical_supply_requisitions.sql` |
| 0028 | #67 `0028_partner_worker_global_capacity.sql`; #66 `0028_partner_worker_distributed_capacity.sql`; #56/#57 `0028_clinical_learning_persistence.sql`; #53 `0028_workforce_scim_lifecycle.sql` |
| 0029 | #58 `0029_patient_care_team_rls.sql`; #59 `0029_assessment_feedback_read_scope.sql` |

#45 contains migration 0026 and #58 also contains 0030, each currently unique in this snapshot.

**Required action:** create one canonical, globally ordered migration sequence from the exact integration base; update filenames and migration manifests as required; run the complete PostgreSQL 17 migration/integration suite from a clean database and from an upgrade fixture representing the previous supported version. Never renumber a migration already applied in an institution. Once a migration is released/applied, corrections must be forward-only.

## P0 — Competing partner-worker capacity implementations: #66 vs #67

These are sibling branches off #63, not parent/child changes. Both create:

- `integration.partner_worker_capacity_policies`
- `integration.partner_worker_capacity_leases`

But they define different semantics:

- **#67** uses `service_code='partner_sandbox_poll'`, default `max_concurrent=8`, `max_per_facility=4`, reservation IDs and permission `integration.partner.sandbox.capacity.manage`.
- **#66** uses `service_code='partner_fhir_poll'`, a token bucket with `max_requests_per_minute`, `rate_tokens`, lease tokens/generations and permission `integration.partner.worker.capacity.manage`.

The same table names with incompatible service codes, quotas, permission codes, owner fields and reservation models cannot be applied as two independent migrations. #69 is a follow-on test-only PR on #67's branch and must not be assumed to validate #66.

**Required action:** adjudicate the intended bounded context and capacity contract first. Select one implementation or design a single compatible schema/API, then produce one migration and one set of RLS/authorization tests. Re-run all worker tests across acquire, renew, completion, failure, cancellation, shutdown, expiry, concurrent replicas and facility isolation. Keep #66 and #67 unmerged until this decision is recorded.

## P0 — Duplicate ADR number and divergent partner-worker capacity contracts: #66 vs #67

The capacity alternatives also collide in the architecture decision record namespace:

- #66 adds `docs/adr/ADR-033-postgres-distributed-partner-worker-admission.md`.
- #67 adds `docs/adr/ADR-033-distributed-worker-capacity-admission.md`.

They both claim ADR-033 but describe materially different policy contracts:

| Design property | #66 — distributed capacity/rate | #67 — global + facility capacity |
|---|---|---|
| Service code | `partner_fhir_poll` | `partner_sandbox_poll` |
| Defaults | 2 global concurrent / 60 admissions per minute | 8 global / 4 per facility |
| Hard config bounds | 1–32 concurrent; 1–3600 admissions/minute | 1–256 global; 1–50 per facility |
| Per-facility quota | Not in the described policy contract | Explicit per-facility hard limit |
| Rate limiting | PostgreSQL token bucket | No request-rate token bucket |
| Serialization | Policy-row `FOR UPDATE` plus DB triggers/guards | Tenant/service transaction advisory lock |
| Reservation ownership | Opaque lease token/generation and reservation rows | Opaque capacity reservation ID linked to the poll job |
| Database enforcement | Multiple triggers independently guard lease and reservation transitions | Composite FK, RLS and transaction/repository enforcement; migration has no equivalent trigger set |
| Fail-closed model | Refuses local-only admission when the distributed policy is unavailable | PostgreSQL is the shared admission authority; no Redis/local quota fallback |
| Key test evidence | Tests rate-token exhaustion, concurrent claim bound, trigger rejection of direct SQL lease transition and fenced release | Tests per-tenant + per-facility concurrent bounds, policy authorization, lease reservation and release |

**Technical assessment:** neither ADR can be accepted verbatim as the single architecture decision. #67 explicitly solves facility fairness/burst isolation. #66 has stronger independent database guards and adds upstream request-rate protection. A reconciled design should preserve both requirements if supported by the upstream partner contract: one tenant-wide concurrency cap, one per-facility sublimit, a separately configurable partner rate budget, atomic job+reservation transactions, monotonic fencing, RLS/column grants, and database-enforced lease/reservation invariants. Use a transaction-scoped tenant/service lock as the one serialization primitive and avoid mixing two competing lock protocols unless a measured need exists.

**Required action:** write one superseding ADR-033 (or retain one canonical ADR-033 and assign the other ADR a new number only if it records a genuinely separate decision). Define the canonical service code from the actual adapter and connector registry; do not rename it by assumption. Produce one schema and repository API, with tests for (a) global cap, (b) per-facility cap, (c) partner request-rate budget, (d) simultaneous replicas, (e) direct SQL transition attempts, (f) expired lease reclamation, (g) failed transactions and (h) cross-facility isolation. Keep both PRs unmerged until the unified contract has one implementation and one migration.

## Update — Proposed reconciliation branch for #66/#67 capacity conflict: PR #74

As of 2026-12-23, PR #74 (`feat/partner-worker-admission-control-20261223`) is a Draft stacked on #69 → #67. Its current head is `5ec9b02eda302a4df0c3db4f8b6a23fc9aa5d824`.

The proposed implementation takes #67 as the concurrency/reservation foundation and adds a separate PostgreSQL token bucket for **poll-job admissions**. It does not reuse #66's label `max_requests_per_minute`, because a single admitted job can generate more than one outbound HTTP/FHIR request.

Changes captured by #74:
- Retains tenant-wide and facility-specific concurrent lease caps from #67.
- Adds `max_job_admissions_per_minute`, `admission_tokens` and `admission_refilled_at` under a DB-time token bucket.
- Enforces token consumption in the same PostgreSQL transaction as capacity reservation creation, with an insert trigger that checks the current leased job, fencing metadata, global cap, facility cap and token budget.
- Denies runtime-role policy deletion; configuration updates policy rows in place so `ON DELETE CASCADE` cannot erase active capacity reservations.
- Defers the job/reservation FK to transaction commit so job state transition and reservation release are atomic, with deferred consistency validation.
- Adds ADR-034 to state that this rate limit is for *job admissions*, not actual HTTP requests.

This is a **proposed reconciliation**, not an accepted architecture decision yet. Keep #66 and #67 unmerged until ADR-033 is made canonical, the actual upstream partner rate contract is confirmed, and the PR #74 tests/security gates are accepted. If the partner requires a separate network/HTTP request quota, implement it independently in the connector/egress layer and name it precisely.

Validation at this update:
- PR #74 PostgreSQL 17 tests, `npm test`, core and interoperability simulations: PASS.
- Code quality: PASS.
- Secret scan: PASS.
- CodeQL/dependency audit: PASS at last completed checks.
- OWASP ZAP: PASS; bounded 20-VU synthetic burst still running at last check.
- Trivy source/dependency scans: PASS.
- Trivy institutional container scan: FAIL on inherited Debian 13 glibc `CVE-2026-146838`; do not merge until a verified image remediation or documented risk disposition is completed.

## P0 — Same migration path changed by divergent PRs: #56 and #57

Both PRs touch the exact path `db/migrations/0028_clinical_learning_persistence.sql`, but their current branch HEADs are **diverged**, not a fast-forward parent/child pair. Direct compare #56 HEAD `70a98386...` against #57 HEAD `6c603536...` returns 19 commits ahead and 19 behind, with merge base `1467c3ea...`. The two versions of the same-path SQL are materially different: #56's file is 683 lines (blob `535b6e78...`); #57's is 1,152 lines (blob `264eb943...`). The #57 base SHA is an older ancestor of #56, but that does not mean #57 contains current #56 HEAD.

**Required action:** do not choose either file merely because of PR order. Compare schema objects, constraints, permissions, RLS policies, event/idempotency contracts and migration dependencies; produce one canonical migration from the reconciled clinical-learning integration branch. If either migration form has already been applied outside disposable CI, do not edit it in place; author a forward corrective migration instead. The clinical-learning data model also needs an explicit check against the #53/#58 workforce lifecycle and patient-care-team authorization chain.

## P0 — Stale child branches that have diverged from current parent HEADs

A child PR can still name the correct parent branch while having been created from an older base commit. Direct compare of each **current parent HEAD to current child HEAD** found these divergent pairs:

| Child PR | Parent PR | Child-only commits | Parent-only commits | Merge base | Required action |
|---|---:|---:|---:|---|---|
| #38 | #39 | 45 | 113 | `e41d6e8b...` | Reconcile/rebase audit registry and security changes onto current #39. |
| #40 | #39 | 9 | 22 | `dfd653f3...` | Rebase research branch onto current #39 or explicitly retarget it. |
| #41 | #39 | 124 | 19 | `f0fd018d...` | Reconcile PISET UI/fixtures and security policy with current #39 before integration. |
| #57 | #56 | 19 | 19 | `1467c3ea...` | Resolve the different same-path clinical-learning migrations; do not fast-forward merge. |
| #61 | #59 | 10 | 37 | `7fb480d5...` | Rebase the clinical-learning UI on current API/authorization code from #59. |

The base SHAs on those child PRs are ancestors of earlier parent-branch history, but their current heads do not contain the current parent HEAD. PR #31 is an additional legacy divergence from #27 (59 commits ahead, 36 behind, common merge base `0e900718...`) and is treated separately below.

**Required action:** every child branch must be rebased or explicitly three-way reconciled and retested against its current parent HEAD. Do not use a clean GitHub `mergeable` flag as proof that a feature branch contains the current parent implementation.

## P1 — Cross-PR shared-file integration hot spots

Repeated file paths are not automatically duplicate features. They signal that the corresponding changes must be integrated serially against one current branch and re-tested; parallel merges can overwrite a prior PR's changes.

| Shared surface | PRs observed | Integration concern |
|---|---|---|
| `package.json` | #24, #27, #28, #35, #37, #39, #46–#49, #51–#55, #58, #60, #62, #63, #65, #68 | Scripts and dependencies must be combined; lockfile must be regenerated from final package manifest. |
| `src/http/core-v1-router.js` | #28, #35, #38, #39, #45, #47, #49, #53, #58, #59 | Multiple API bounded contexts modify one router; preserve auth middleware order, route ownership and contract tests. |
| `src/infrastructure/identity/resolve-authorization-context.js` and `src/infrastructure/postgres/transaction.js` | #28, #35, #39, #45, #47, #49, #53, #55, #57, #58, #66, #67 | Authorization-context and transaction semantics are shared security boundaries. No blind cherry-picks. |
| `src/server.js` / `runtime-policy.js` | #24, #27, #38, #39, #41, #50, #51, #53, #59 | Entrypoint, route activation, CSP and runtime allowlists must be reconciled. |
| Partner runtime / worker files and tests | #52, #54, #55, #60, #62, #63, #66, #67, #69 | One partner-integration train; capacity variants are a separate unresolved design conflict. |
| Workforce UI, SCIM and IAM contracts | #49, #51, #53, #58 | OIDC PKCE, workforce sync, suspension and care-team revocation need one end-to-end auth lifecycle. |
| Clinical-learning contracts, repository, migration and tests | #56, #57, #59, #61 | Persistence, API, UI and physician adjudication form one chain; #61 is dirty and its latest test failed. |
| PISET UI, contracts, repository and source register | #39, #41, #42 | #42's operational-capacity extension depends on #39; #41 also touches the PISET presentation surface. |
| README / architecture indexes | #27, #31, #37, #39, #42, #64, #65, #68, #70, #71 | Preserve one canonical project description and link to accepted ADRs; do not use README conflicts as a reason to discard subsystem work. |

## P1 — Possible overlap / supersession requiring an explicit decision

- **#31 vs #70:** both define a hospital service architecture registry and change `contracts/v1/hospital-service-definition.schema.json`. #31 is based on the older `feat/clinical-intelligence-census-governance-20261218` line. Git compare against current #27 shows divergence: 59 commits on the PR head, 36 on the current #27 head, common merge base `0e900718...`. #31 also has latest test, Biome and ZAP failures. Treat it as a legacy/supersession candidate; compare the contract and ADR semantics with #70 before closing or porting anything.
- **#68 vs #71:** both concern a supervised/closed-loop engineering system, but use different implementation surfaces (Node supervisor vs PowerShell/Goose/Ollama host controller). Do not run two competing controllers against the same worktree. Decide whether #68 is governance/specification consumed by #71, a separate CI supervisor, or superseded. Retain useful governance evidence either way.
- **#66 vs #67:** true competing implementations; described in the P0 section.

## P1 — Dirty branches, failing or incomplete gates

| PR | Current finding | Required action |
|---|---|---|
| #27 | GitHub `dirty`; latest required quality gate failed and downstream checks cancelled. | Resolve conflict against #24, rerun complete checks, then unblock its descendants. |
| #57 | GitHub `dirty`; latest test/other jobs partly cancelled; same migration path as #56. | Reconcile final child diff and migration handling; rerun PostgreSQL tests. |
| #61 | GitHub `dirty`; latest test failed. | Rebase on #59 head and rerun the clinical workspace/OIDC flow tests. |
| #31 | Legacy branch diverged from #27; tests, Biome and ZAP failed. | Explicit supersede/port decision; don't merge by branch-name similarity. |
| #68, #66, #47, #56, #35, #28 | Latest test failures. | Fetch logs, fix on the owning branch, rerun the full required pipeline. |
| #67, #42, #54, #64 | Latest required gate failed or downstream tests/scans cancelled. | Rerun current full gate after resolving prerequisite/branch state. |
| #24 | Latest test, Trivy image scan and ZAP failed; required quality gate itself is green. | Inspect exact failing logs; don't treat the gate as fully passed. |
| #44, #55 | Latest runs had important jobs cancelled/incomplete. | Re-run tests/security scans on current HEAD. |
| #63, #52 | Tests green but latest ZAP cancelled. | Treat security validation as incomplete pending ZAP rerun. |

The remaining branches with green latest relevant checks are still Draft in most cases and have not been approved in review. Green checks are necessary, not sufficient.

## Integration order (candidate sequence; not merge authorization)

1. Resolve the foundational base (#24) and current clinical line (#27); close the #31 legacy-lineage decision. No descendants of #27 should be merged until #27 is non-dirty and all required gates are green.
2. Integrate #39 and then reconcile dependent PISET work (#42, #41, #40, #38, #46) while resolving migration prefixes 0019–0025 and PISET presentation overlap.
3. Integrate the operations chain (#44 → #45), then children #47–#50 and interoperability #52 → #54 → #55 → #60 → #62 → #63. Resolve duplicate 0027/0028 migration prefixes and worker capacity design before #66/#67/#69.
4. Integrate workforce chain (#49 → #51 → #53 → #58), with OIDC/client/router shared-file verification.
5. Reconcile #56/#57 as divergent alternatives, then rebase #59 and #61 in sequence; do not assume a linear clinical-learning train until direct HEAD comparisons pass.
6. Reconcile #38/#40/#41 onto current #39 before integrating PISET/security descendants.
7. Integrate architecture/governance (#64 → #65 → #68, #70) only after contract/ADR conflict and CI status are settled.
8. Keep #71 as tooling and evidence branch; its successful CI validates the local controller artifact only, not the MEDFLOW product integration train.

This sequence is a dependency proposal backed by recorded base/head relationships. It does not grant merge, institutional security, privacy, legal or clinical approval.

## External gates that remain blocked

The repository backlog still records institutional gates for IdP/MFA and role provisioning, KMS/HSM and key ceremonies, PHI purpose/privacy/retention/legal hold approvals, clinical governance and validation, vendor/institution test endpoints and interoperability credentials, and tested backup/restore/DR with defined RPO/RTO. These are not waived by synthetic tests or a local bootstrap. No production connection, patient data or clinical activation is authorized by this PR audit.
