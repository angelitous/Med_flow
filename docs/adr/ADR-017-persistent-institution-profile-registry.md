# ADR-017 — Persistent institutional profile registry and setup wizard

- **Status:** Accepted for v0.2 engineering increment.
- **Date:** 2026-12-18.
- **Scope:** institution configuration lifecycle for on-premises MEDFLOW installations.
- **Schema migration:** `0017_institution_profile_registry.sql`.

## Context

ADR-016 introduced a non-secret, versioned institution profile and a read-only FHIR capability probe. A local CLI can validate a profile, but an institution needs a governed way to persist, review, compare and promote configuration without editing deployment files or creating customer-specific code forks.

Configuration is security-sensitive: facility structure, integration endpoints, source-of-truth declarations and requested product modules influence the application's operating boundaries. A successful schema validation or technical capability probe is not institutional authorization.

## Decision

1. Add an OIDC-protected Setup Wizard using Authorization Code + PKCE. The setup UI is separate from demo role switching and never accepts browser-supplied role grants.
2. Persist configuration under the `organization` schema with forced RLS scoped to tenant, facility and `operations` purpose.
3. Store immutable JSON revisions with schema version and canonical SHA-256. A stable profile key cannot change across revisions.
4. Enforce lifecycle transitions: `draft → approved → active`; when a new revision becomes active, the previous active revision becomes `superseded`.
5. Require independent approval: the profile revision author cannot approve the same revision. Activation requires a separately granted permission.
6. Use actor- and operation-scoped idempotency keys, expected-version checks, append-only lifecycle transition history and transactional audit records.
7. Provision the permissions `organization.profile.read/create/revise/approve/activate` through the institution's governed IAM process. All registry operations require purpose `operations`.
8. Treat activation as registry state only. It does not enable modules, connect systems, change patient/encounter records, write back to partner systems or grant user permissions.
9. Block activation of `production` profile versions until production commissioning, backup/restore, security, identity and connector acceptance gates exist.
10. Retain one application and a governed versioned configuration model; do not create per-hospital source forks.

## Consequences

**Positive**
- Institutional setup is authenticated and auditable.
- Configuration history is durable, attributable and recoverable.
- Independent review prevents self-approval of configuration changes.
- RLS and SQL triggers defend tenant/facility scope and revision immutability below the HTTP layer.
- The same profile contract is usable by validation tools, commissioning workflow and future configuration promotion.

**Trade-offs and current limits**
- The profile registry is initially facility-scoped; a multi-facility institution needs an explicit organization-wide administration scope, not a browser workaround.
- The wizard imports one facility through guided fields; additional facilities can be represented in the JSON contract.
- It does not yet support configuration diffs, rejection reasons, signed approvals, rollback/promotion between environments, external policy bundles or automatic module activation.
- Production activation remains blocked in code.
- OIDC client callback registration and role-permission grants remain institution-administered prerequisites.

## Validation

CI must verify PostgreSQL 17 migration application, RLS isolation, author/reviewer separation, optimistic revision checks, idempotent replay and conflicts, profile transition history, audit writes, production activation refusal and the complete existing Core test suite.

## Revisit when

- A hospital supplies actual organization-wide governance and facility-administration boundaries.
- Configuration diffs, signed approval and promotion/rollback are implemented and tested.
- A complete production commissioning package demonstrates backup restore, security, identity, downtime and connector acceptance.
