# ADR-059 — Allowlisted stacked pull-request readiness

- **Status:** accepted for feature-branch integration only
- **Date:** 2026-12-24
- **Scope:** integration readiness validation when a child PR targets the exact head branch of a parent PR
- **Related:** ADR-057 integration readiness; ADR-058 critical-care physiologic monitoring

## Context

MEDFLOW's integration readiness checker originally recognized feature PRs targeting the integration train and the promotion PR from the integration train to `main`. A child PR stacked on an in-flight parent PR therefore failed with `merge_plan_base_branch_mismatch`, even when it was intentionally based on the parent's exact head. Broadly accepting arbitrary target branches would weaken the current-base gate.

## Decision

1. Add `stackedBases` to the versioned merge plan as an explicit allowlist. Each entry pins the parent PR number, branch, parent base branch, parent base SHA and parent head SHA.
2. A child PR may target a non-integration branch only when its `GITHUB_BASE_REF` matches one allowlisted branch and the checked-out base SHA exactly matches that entry's pinned parent head SHA.
3. The validator requires the actual parent base SHA to be an ancestor of the pinned parent head; it requires the parent head and the integration snapshot to be ancestors of the child candidate head.
4. A stale parent head, missing ancestry, unlisted branch, or missing allowlist fails closed. Updating a parent PR head requires a deliberate merge-plan refresh.
5. This rule does not authorize merging either PR. Parent/child ordering, review, CI, conflicts, domain approval and all existing release gates remain mandatory.

## Consequences

- Stacked feature PRs can run the same readiness gate without treating arbitrary branches as trusted bases.
- The merge plan becomes the source of truth for the exact stacked dependency SHA.
- The integration-train promotion checks and existing staged-branch SHA checks remain unchanged.

## Verification

The regression suite covers a valid pinned parent, a stale parent SHA, an unlisted branch and missing parent ancestry. The full CI run must pass on the exact child PR head before any merge decision.
