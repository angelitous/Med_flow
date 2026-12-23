> **Historical snapshot:** this document records the repository/PR graph as observed on 2026-12-22. Statements below that main was empty or PR #75 had not been integrated describe that historical point only. Current canonical state is recorded in [the 2026-12-23 mainline snapshot](../architecture/integration-train-snapshot-20261223-mainline.json).

# MEDFLOW integration train — repository snapshot

**Snapshot date:** 2026-12-22. **Purpose:** integration control, not a production-readiness declaration.

## Repository state

- 66 pull requests in the repository snapshot: 59 open and 7 closed.
- 56 of 59 open PRs are drafts; non-draft open PRs: #45, #42, #39.
- Open-PR dependency edges: 57.
- Default branch `main` points to `7f86b3a174c630dcfe5ca63c6b1fcc944051caac`; the earlier tree inspection showed an empty Git tree.

An open PR is not evidence of an integrated feature. A draft or green CI does not constitute acceptance of downstream integration.

## Main integration chain

PR #1 is the root branch currently targeting `main`. Its descendants are stacked through multiple parent/head relationships. The graph has siblings, not one linear chain, so branches sharing a base must be explicitly reconciled before their children are considered integrated.

```text
#1 -> #3 -> #4 -> #6
                   ├── #8 -> #10 -> #12 -> #13 -> #14 -> #15 -> #18 -> #19 -> #20 -> #21 -> #22 -> #23 -> #24
                   │                                                                                     ├── #27 -> #39 -> #42 -> #44 -> #45
                   │                                                                                     │                         └── #47 -> #56 -> #57 -> #59 -> #61
                   │                                                                                     │                         └── #49 -> #51 -> #53 -> #58
                   │                                                                                     └── #28
                   └── #9 -> #11
```

The text above is a navigational summary only; the complete exact graph, refs, SHAs and all PR states are recorded in `integration-train-snapshot-20261222.json`. The graph includes more branches than this abbreviated path.

## Detached and competing branches

### PR #31 — detached base

PR #31 targets `feat/clinical-intelligence-census-governance-20261218`, which does not map to an open PR head in this snapshot. Inspect its unique commits and compare against the current clinical-intelligence lineage before rebasing, porting or closing it.

### PRs #66 and #67 — conflicting migration train

Both target PR #63 and both add a different migration numbered `0028`. They also make overlapping changes to the partner worker repository and PostgreSQL integration tests. They cannot both be integrated unchanged.

Preliminary design direction:
- Use PR #67 as the starting point for institution-wide and per-facility concurrency budgets, because its transaction-level advisory lock avoids granting the worker update access to policy configuration and it models per-facility sublimits.
- Do not discard the rate-limiting idea from PR #66; evaluate it as a separate per-partner/connector rate-budget feature, with external quotas and vendor response semantics. A global token bucket is not automatically equivalent to per-partner quotas.
- PR #69 fixes a concrete lifecycle defect in the PR #67 design: release and successful completion must delete the capacity reservation in the same transaction that ends the job lease.
- Do not select the final design until PR #69 CI and the combined PostgreSQL concurrency/fault tests pass.

## Integration sequence

1. Establish the root commit and verify the actual tree, lockfile, workflow, and release contract for PR #1. Do not rebase downstream branches onto an empty mainline without preserving their exact parent ancestry.
2. Integrate the Core and data foundation in dependency order: contracts/architecture, OIDC and authorization, PostgreSQL/RLS, identity/ADT, Capture custody, then durable workflows and safety gates.
3. Reconcile siblings at each shared base before advancing the train. Explicitly record whether each sibling is merged, ported, superseded, or rejected.
4. Add downstream product slices only after parent contracts and migrations are stable: clinical documentation, workforce/care teams, PISET/operations, interoperability adapters, partner sandbox, clinical learning, research and robotics.
5. After each train, run migrations from empty and previous supported versions; PostgreSQL integration; negative tenant/facility/purpose tests; replay/recovery; contract conformance; security scans; and synthetic end-to-end scenarios.
6. Promote a PR from draft only when its parent is accepted, checks are green, review findings are resolved, rollback/runbook exist, and there is no duplicate migration or ownership violation.

## Evidence basis

- Sittig & Singh's eight-dimensional sociotechnical model treats infrastructure, content, interface, people, workflow/communication, organization, external rules, and monitoring as interdependent rather than isolated modules. MEDFLOW's integration train must validate cross-domain interactions, not merely merge individually passing components. [Paper](https://pubmed.ncbi.nlm.nih.gov/20959322/).
- SEIPS 2.0 adds configuration, engagement, and adaptation to model how teams and work systems interact and change. [Paper](https://pmc.ncbi.nlm.nih.gov/articles/PMC3835697/).
- PostgreSQL 17 documents that UPDATE RLS policies also apply to SELECT FOR UPDATE; PR #67's transaction-level advisory lock avoids requiring a worker UPDATE policy on capacity configuration. [PostgreSQL 17 CREATE POLICY](https://www.postgresql.org/docs/17/sql-createpolicy.html).
- PostgreSQL transaction-level advisory locks are released at transaction completion, unlike session-level locks, which is preferable for pooled connections when used correctly. [PostgreSQL locking functions](https://www.postgresql.org/docs/current/functions-admin.html).
- FHIR is a resource and API framework; the actual partner ImplementationGuide, profiles, CapabilityStatement, version and source authority must be discovered per institution. [FHIR R4 architecture](https://hl7.org/fhir/R4/overview-arch.html).
- Clinical AI validation and usability are a separate later gate; DECIDE-AI explicitly distinguishes in-silico promise from early live clinical evaluation and human-factors evidence. [DECIDE-AI](https://www.nature.com/articles/s41591-022-01772-9).

## Limitations

This is a point-in-time GitHub metadata graph. It records declared PR base/head relationships, not whether a branch's content was cherry-picked, merged manually, copied, or superseded elsewhere. Commit-level comparisons and file-level integration review remain mandatory.

## Snapshot r2 — 2026-12-22

The refreshed machine-readable graph is stored in [integration-train-snapshot-20261222-r2.json](../architecture/integration-train-snapshot-20261222-r2.json).

- Repository snapshot: **67 PRs total**, 60 open, 7 closed; 57 of the open PRs are drafts. The open graph has 58 declared parent-child edges.
- Roots: PR #1 on main, and detached PR #31 on feat/clinical-intelligence-census-governance-20261218.
- main remains at 7f86b3a174c630dcfe5ca63c6b1fcc944051caac; prior tree inspection found it empty. Re-check the exact tree immediately before any root integration.

### Historical PR reconciliation

| Closed PR | Reconciliation result | Canonical current lineage |
|---|---|---|
| #2 | Same head as #1; CI/verification wrapper, no unique code | #1 |
| #5 | Same head as #4; CI/verification wrapper, no unique code | #4 |
| #7 | Same head as #6; CI/verification wrapper, no unique code | #6 |
| #16 | Same head as #18; replaced verification lineage | #18 |
| #25 / #26 | Interdisciplinary contracts and architecture carried forward into #27. Representative schema, architecture and roadmap blobs have identical SHA; the strict Ajv test config and package/workflow/documentation are newer in #27. Full file-by-file audit remains required for any uninspected path. | #27 |
| #43 | Superseded by #44. Mission schema, robotics architecture and runtime implementation blobs match; #44 expands the tests. | #44 -> #45 |

PR #31 is detached: its base is 59 commits ahead and 36 behind the current PR #27 line (merge base 0e900718). The HSAR source content is unique and worth retaining, but its original ADR-024 conflicts with the later PISET ADR-024. PR #70 is the clean port on the #27 line; it renumbers HSAR to ADR-026. Do not merge #31 from its old ancestry.

### Worker capacity conflict and correction

PRs #66 and #67 are sibling alternatives over the same migration number 0028 and overlapping tables/repository paths. They cannot both be integrated unchanged.

Preferred direction: use #67 as the base for tenant-wide and per-facility admission because transaction-level advisory locking avoids granting the worker UPDATE privilege on policy configuration. Preserve #66's token-bucket idea for a separately scoped partner/connector outbound quota, where partner-specific rate limits and Retry-After behavior can be represented.

PR #69 fixes #67's reservation lifecycle defect: successful completion and shutdown release now delete the exact capacity reservation in the same transaction as the lease-ending transition. CI for the correction passed 292 tests with 0 failures, PostgreSQL integration, both simulations, CodeQL, ZAP, dependency/SBOM and secret checks. This does not make #67 integrated; the migration cutover requires stopping/draining legacy workers and a documented rollback/recovery sequence.

### Container finding and scoped resolution

PR #70's first supply-chain scan found CVE-2026-146838 in Debian libc6 2.41-12+deb13u6. The Debian tracker marks Trixie vulnerable/no DSA at the review time; the upstream advisory says CP1255 is only used by locale yi_US. PR #70 now adds a runtime-derived locale probe, exact CycloneDX PURL binding and local OpenVEX. The HIGH/CRITICAL gate remains enabled. This is in_progress, not closed, until the locale probe, SBOM/VEX binding and Trivy gate pass in CI.

### Integration order from this snapshot

1. Restore and validate the root/mainline under PR #1 with exact commit/tree review; do not assume an empty main has the code present.
2. Integrate the foundation stack in declared dependency order: safety/pathway and contract baseline, institutional IAM and tenant scope, PostgreSQL ownership/RLS, identity/ADT, Capture evidence custody, durable workflow/Safety Hooks/SLA.
3. Reconcile siblings before each parent advances: #66 vs #67; #27 product siblings; #39 intelligence and census; #44/#45 robotics; #63+ worker capacity; #65 architecture conformance; PRs #68-#70 children.
4. Keep each child PR on its actual parent branch until that parent is accepted. No child is considered integrated merely because its own CI is green.
5. After each vertical slice, run empty/upgraded migrations, PostgreSQL negative authorization, concurrency, crash/replay, contract compatibility, fault recovery, security scans, and synthetic end-to-end journeys.
6. Only after the technical train is stable should institutional identity, partner connectors, legal/privacy, clinical safety and commissioning gates be accepted by their independent owners.

### Evidence and systems engineering interpretation

A hospital IT integration train must validate the work system, not just software components. Sittig & Singh's sociotechnical model treats infrastructure, clinical content, interface, people, workflow/communication, organization, external rules and monitoring as interdependent. SEIPS 2.0 similarly models interactions between people, tasks, tools, organization and environment. The WHO digital-health guidance frames feasibility, resource use, equity, acceptability and harms as system-level considerations. DECIDE-AI distinguishes in-silico performance from early live evaluation and requires attention to safety and human factors. These are reasons for the integration gates; they are not proof that MEDFLOW is clinically effective or legally compliant.

### Known uncertainty

The PR graph is based on declared GitHub base/head references at a point in time. It does not prove all code was merged, cherry-picked or superseded. A commit/file-level comparison is still required before each merge, especially for shared package.json, lockfiles, CI, migrations and source ownership.

## Current status update — 2026-12-23

- The canonical `main` branch is restored. PR #75 merged the on-prem platform train, workforce/care-team RLS, PISET, maintenance/supply workflows and append-only clinical-learning persistence. Squash merge: `f9363f68ebd845bdb8a9248f582e7e8477b456ef`.
- PR #75 passed PostgreSQL-backed tests, quality, security, secret protection, supply-chain and isolated adversarial checks on its exact head; the post-merge mainline checks also passed.
- PR #65 (architecture-conformance engine) and PR #68 (closed-loop engineering supervisor) are historical stacked branches based on each other, not children of current main. Their own changes are being ported/reconciled as separate increments.
- The current supervisor addition is a deterministic planner/validator only. It does not execute work, merge PRs, grant approvals or activate clinical systems.
- The competing partner-worker capacity changes (#66/#67) were not included in PR #75; their schema/ownership and concurrency design remain a separate integration item.
- Institutional IdP/KMS provisioning, legal/privacy review, clinical safety acceptance, real partner conformance and site commissioning remain external gates.
