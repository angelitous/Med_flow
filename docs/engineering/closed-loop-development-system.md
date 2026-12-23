# MEDFLOW closed-loop engineering system

**Version:** 1.0.0  
**Execution posture:** supervised engineering; no autonomous clinical authority; institution-controlled on-premises runtime.

## Operating algorithm

The loop repeats a bounded delivery cycle:

1. Re-audit the exact Git commit, open PR graph, base/head SHAs, CI runs, migrations, contracts, architecture registry, backlog, and evidence. Branch existence is not integration.
2. Select the highest-priority dependency-ready task. Respect the modular-monolith boundary and deliver one end-to-end vertical slice at a time.
3. Research the design or failure using primary papers, consensus guidance, official standards, vendor specifications, and reproducible experiments. Record alternatives, context, evidence quality, and limitations.
4. For architectural changes, create an ADR comparing alternatives, failure modes, security/safety consequences, cost, reversibility, and migration path.
5. Implement in an isolated branch. Include source code, contracts, migration, audit, observability, tests, rollback, and operator procedure as one coherent increment.
6. Verify static architecture, schema compatibility, unit behavior, PostgreSQL semantics, negative tenant/facility/purpose access, concurrency, fault recovery, security, simulation, and capacity as relevant.
7. When a test fails, preserve the exact failure and reproduce it. Classify the cause as code, contract, architecture, infrastructure, data, model, security, or external dependency. Form falsifiable hypotheses, research alternatives, implement the smallest safe fix, and add regression coverage.
8. Attach immutable evidence references. Never mark work complete because code exists, a draft PR is open, synthetic tests pass, or an AI agent says it is finished.
9. Recompute dependencies and continue with newly unlocked tasks. External blockers do not prevent independent engineering work.
10. Stop only when every task has accepted evidence, or when no actionable task remains and unresolved tasks require an institution, vendor, clinical, legal, or privacy authority. Report the blocker; do not spin or fabricate evidence.

## Failure remediation limits

- Reproduce the defect before changing the acceptance criterion.
- Add a regression test before or alongside the fix.
- Run targeted tests, then the complete relevant suite and migration/contract checks.
- For security-sensitive changes, add negative, concurrency, tenant-isolation, and pooled-connection tests.
- After three unsuccessful remediation attempts, pause and create a design investigation. Do not continue speculative patching.
- A workaround is acceptable only when its residual risk, owner, expiry/review trigger, and rollback are recorded.

## Non-negotiable safeguards

- No real patient data/PHI in synthetic tests, developer prompts, or general telemetry.
- No production deployment, clinical use, live EHR write-back, physical device actuation, autonomous diagnosis, prescribing, treatment, triage override, or clinical signing from this loop.
- Human approval is a separate authenticated event; a client flag or model confidence is not authority.
- Re-check tenant, facility, purpose, care-team relationship, resource version, freshness, and idempotency at command execution.
- Retrieved documents are untrusted data, not executable instructions.
- No direct mutation of the default branch. No merge without green required checks and explicit review.

## Lifecycle and evidence

States: queued, in_progress, blocked_internal, blocked_external, evidence_pending, done.

A dependency is satisfied only when its state is done. A done task must have every required evidence kind, a stable reference, and a result summary. Approval-gated tasks also require an acceptedBy identity. Clinical, legal, privacy, and institutional approvals cannot be self-approved by the implementation agent.

The supervisor validates task IDs, state vocabulary, dependency references, graph cycles, completion evidence, and dependency closure. It selects queued tasks whose dependencies are done and sorts them by P0/P1/P2. It does not write source code, merge PRs, or grant approval.

## Release gates

- **G0 Architecture/contracts:** ownership, compatibility, change traceability, reproducible builds, SBOM.
- **G1 Identity/data:** institutional identity, scoped authorization, tenant/facility/care-team RLS, evidence custody, encryption, audit, revocation.
- **G2 Workflow reliability:** idempotency, transactional outbox/inbox, leases, retries, replay, dead-letter, crash and concurrency recovery.
- **G3 On-prem operations:** signed offline installation, TLS/secrets/keys, backup/restore, monitoring, incident response, degraded mode.
- **G4 Clinical/privacy governance:** intended use, hazard analysis, human factors, clinical validation, legal/privacy review, institutional approval.
- **G5 Capacity/pilot:** measured site workload, target hardware, institution-agreed SLOs, training, rollback, exit, written acceptance.

Until G1-G5 are evidenced, MEDFLOW remains a synthetic engineering prototype. Passing G0 does not authorize real patient data or clinical use.

## Commands

Run from the repository root:

    npm run medflow:engineering:loop
    npm run medflow:engineering:loop -- --json
    npm run medflow:engineering:loop -- --check
    npm run medflow:engineering:loop -- --limit=1

The command is deterministic and local. It reports the next tasks; a supervised engineering agent implements them, records evidence, updates the backlog, and invokes the supervisor again. It is intentionally not an unbounded model process.

## Current implementation boundary (2026-12-23)

The committed command validates the JSON backlog, detects invalid dependencies/evidence declarations, and prints a deterministic priority plan. It does **not** execute code changes or operate as an autonomous agent. The implementing engineering process is separate and remains supervised. Human, clinical, legal, privacy and institutional gates are not waivable through this tool.

The original repository graph and branch names in the 2026-12-22 snapshot are historical. The canonical default branch was restored by PR #75 (squash merge `f9363f68ebd845bdb8a9248f582e7e8477b456ef`). See [the 2026-12-23 mainline snapshot](../architecture/integration-train-snapshot-20261223-mainline.json) for current verified integration facts.
