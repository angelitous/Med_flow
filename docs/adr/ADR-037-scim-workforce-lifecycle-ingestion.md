# ADR-037 — SCIM workforce lifecycle ingestion and human reconciliation

- **Status:** Proposed implementation increment; institution commissioning pending.
- **Date:** 2026-12-21
- **Depends on:** ADR-027 workforce identity/service access and ADR-028 workforce administration UI.

## Context

The institution needs a reliable joiner/mover/leaver channel from HR. Job titles and department attributes are not authorization facts, and automatic permission provisioning from HR would cross the institution's IAM separation-of-duties boundary.

## Decision

1. Expose a restricted SCIM 2.0 User resource subset under `/scim/v2`.
2. Authenticate inbound SCIM with a high-entropy bearer secret selected by a connector ID and stored only as a SHA-256 digest in a protected registry.
3. Bind each connector to exactly one tenant and facility. The connector cannot choose tenant/facility through request payload or headers.
4. Store current HR observations and version/hash-only ingest events in separate identity lifecycle tables under forced RLS.
5. Treat HR `externalId` as a source identifier. A human reviewer must link it to an already-existing OIDC `issuer + subject` and active facility membership.
6. Never create OIDC accounts, principals, memberships, role bindings, permission grants or MEDFLOW service assignments from an HR event.
7. Apply a facility-scoped access block immediately when an already-linked identity receives an inactive employment event. Check that block both while resolving authorization context and again inside the protected transaction.
8. Do not clear a block when HR later reports `active=true`. Require review of the latest active source version by a different reviewer and a separately authorized reinstatement action.
9. Reject reinstatement while any old role binding or workforce assignment remains active. Clearing the block does not restore roles or assignments.
10. Use ETag/If-Match, idempotency keys, bounded payloads, explicit SCIM attribute allowlists, a separate Nginx rate limit and protected connector secret files.
11. Serialize SCIM profile mutation, human source review and reinstatement with the same transaction-scoped PostgreSQL advisory lock keyed by tenant, facility and workforce profile. The reinstatement actor locks the block row for update but does not require UPDATE privilege on the HR profile.

## Consequences and residual risks

The first implementation covers a constrained SCIM User subset. It does not support Groups, Bulk, advanced filters, sort, cursor pagination (RFC 9865) or the SCIM Security Event Token profile (RFC 9967). The HR-to-OIDC identity link is a governed human decision. If an inactive HR record arrives before the identity is linked, MEDFLOW cannot safely infer which account to block; the subsequent review must create the link and block.

Department/title changes update HR observations only. They do not automatically change service assignments, care teams or authorization roles. The facility access block complements, but does not replace, timely account suspension at the institution's identity provider, facility membership revocation or credential lifecycle operations.

## Acceptance gates

- Connector digest authentication, fixed tenant/facility scope and rotation.
- RLS isolation across connector, tenant and facility boundaries.
- SCIM create/read/filter/patch/delete semantics and exact supported schema.
- Idempotent replay and payload conflict behaviour.
- ETag conflict rejection and source-version review.
- Human-only identity link, unique identity mapping per facility and separation of duties.
- Immediate block for linked inactive employment in both authorization-context and transaction checks.
- Rehire does not clear a block or restore permissions; reinstatement requires independent review and deactivation of old role bindings/assignments.
- Disposable PostgreSQL migration/integration tests, synthetic adversarial testing and formal institution commissioning.


## Standards evidence

The wire protocol is based on [RFC 7643](https://www.rfc-editor.org/rfc/rfc7643) and [RFC 7644](https://www.rfc-editor.org/rfc/rfc7644). It deliberately does not claim support for [RFC 9865](https://www.rfc-editor.org/rfc/rfc9865) cursor-based pagination or [RFC 9967](https://www.rfc-editor.org/rfc/rfc9967) SCIM Security Event Tokens.
