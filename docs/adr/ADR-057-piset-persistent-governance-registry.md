# ADR-057: Persistent institutional governance registry for PISET case-rate projection

- **Status:** Proposed
- **Date:** 2026-12-23
- **Owner:** PISET / Institutional Governance
- **Depends on:** PR #98 (authorized aggregate clinical case-rate bridge), PR #77 (population-health signals), PR #79 (alert provenance).

## Context

PR #98 added a review-only, aggregate case-rate projection. Its first iteration validated authorization, privacy, case-definition and evidence-policy claims supplied to the application adapter. That was not a sufficient production trust boundary: caller-provided status and approval metadata are not authoritative institutional records.

The next increment must make the persistence boundary fail closed unless the tenant/facility has approved the exact source versions, case definition, secondary-use purpose, privacy assessment and evidence policy used by the projection.

## Decision

Add five versioned governance registries to the existing PISET bounded context:

1. **Source-version registry:** source/dataset/version, license, methodology, quality status, validity period and approval provenance.
2. **Case-definition registry:** case-definition reference/version, condition code, accepted reference standard, validity and approval provenance.
3. **Secondary-use authorization registry:** purpose, exact numerator and denominator sources/versions, condition, geographic level/scope, validity and approval provenance.
4. **Privacy-assessment registry:** purpose/source/condition scope, aggregate-only restriction, patient-level processing prohibition, minimum cell count (never below five), validity and approval provenance.
5. **Evidence-policy registry:** purpose, minimum cell count, maximum source age, validity and approval provenance.

The runtime `medflow_app` role receives SELECT-only access with tenant/facility/purpose/permission RLS and no INSERT/UPDATE/DELETE grants. Transaction-scoped advisory locks serialize imports with database triggers on every governance-table insert/update/delete. The role has no mutation path for approval records. A trusted institutional commissioning/governance process provisions the approval rows and can suspend/revoke them. The application cannot approve its own source, privacy or secondary-use scope.

Before a rate import, the adapter resolves all five records, checks their status and validity, checks exact scope and metadata alignment, and constructs the case-rate projection from registry-derived values. Caller-supplied approver names, approval timestamps, authorization/privacy statuses, expiry timestamps, source quality and policy thresholds are ignored/replaced by the authoritative registry values. The check and PISET insert execute on the same PostgreSQL transaction/client. The adapter takes a tenant/facility-scoped transaction advisory lock; triggers on every registry mutation acquire the same lock, so concurrent status/validity changes cannot pass between verification and persistence. Any failed check aborts the entire operation. The registry-read access event is written in that transaction.

## Explicit trust boundaries

- Registry rows are institutional attestations stored in MEDFLOW; they are not a substitute for a legal opinion or a signed institutional approval workflow.
- The v1 provisioning path is the trusted commissioning/governance plane, not a public HTTP endpoint. No app-runtime create/update/approve permission is granted.
- Approval references must resolve to the institution's signed documentation or policy records during commissioning. A text identifier alone does not establish lawful authority.
- A registry record may authorize a scope only after the institution verifies source ownership, license, legal basis, purpose compatibility, data minimization, retention, disclosure risk and accountable owners.
- The integration tests create synthetic approvals solely to verify enforcement. They do not constitute a real Querétaro institutional authorization.

## Consequences

Clinical case-rate imports now fail closed when any required source, case definition, secondary-use authorization, privacy assessment or evidence policy is absent, suspended, revoked, expired or out of scope. Provenance metadata is derived from the records rather than caller-controlled claims. Existing PISET aggregate observations and import ledger remain the sole persistence path; no parallel cohort or patient-level store is added.

The registry is an incremental foundation. A production commissioning workflow must still support two-person approval, signature/evidence attachment, revocation, renewal, periodic review, and independent audit before hospital onboarding.

