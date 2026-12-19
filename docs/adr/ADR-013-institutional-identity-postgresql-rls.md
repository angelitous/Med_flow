# ADR-013 — Institutional identity, authorization and PostgreSQL row isolation

- **Status:** Accepted for the first persisted core vertical slice; production approval pending.
- **Date:** 2026-12-16
- **Scope:** MEDFLOW on-premises core API, patient-administration foundation and institutional authorization.
- **Supersedes:** None. It does not replace the synthetic demo API or its role model.

## Context

The previous repository baseline had a volatile-memory demo server and pure authorization/pathway kernels. It did not authenticate institutional users, persist patient records or prove database isolation. The next increment must establish a durable and testable trust boundary without selecting an identity vendor or turning the application into a cloud-dependent service.

The requirements are:
1. Authenticate a person or client using an institution-controlled identity provider.
2. Resolve institution, facility, purpose-of-use and permissions from MEDFLOW-controlled records, not from caller-supplied role claims.
3. Reject inactive principals, suspended memberships, inactive facilities, revoked tokens and missing permission grants.
4. Enforce row isolation inside PostgreSQL in addition to application-level authorization.
5. Use transaction-local context so a pooled connection cannot carry the prior request's tenant or facility.
6. Commit the business row, access-scope row, idempotency response and audit record atomically.
7. Preserve the existing demo without treating its x-demo-role header as authentication.

## Decision

### Identity protocol

Implement an OIDC/JWT access-token verifier boundary using jose and the RFC 9068 JWT access-token profile. Accept only configured HTTPS issuer, audience and JWKS URL; allow only RS256 and ES256; require typ=at+jwt or application/at+jwt; require and validate iss, sub, aud, exp, iat, jti and client_id.

The JWKS URL is configured by an operator. The service does not discover a JWKS URL from an untrusted token's iss claim. An ID Token is not an API credential.

No Auth0, Keycloak, Entra ID, LDAP/AD or other vendor is selected in this ADR. Each institution may choose an issuer compatible with the configured OIDC boundary and its security requirements.

### Institutional authorization

The token identifies the issuer, subject, token identifier, client and validity interval. It does not grant a MEDFLOW role.

Every protected core request also selects a tenant, facility and purpose of use. These are untrusted selectors. The server resolves them against active principal, tenant membership, facility membership, role binding and a versioned permission grant. The resulting authorization context is sealed inside the server process and revalidated again inside the transaction that accesses or mutates domain data.

The first permission vocabulary is intentionally narrow:
- patient.read
- patient.create
- encounter.read
- encounter.create

The first purpose vocabulary is:
- treatment
- payment
- operations
- quality
- research

The vocabulary is a technical starting point, not a legal conclusion about permitted data use. Institution-specific role matrices and purpose-of-use policies still require governance and legal review.

### Persistence and isolation

Use one institution-managed PostgreSQL cluster for the initial on-premises deployment hypothesis. Separate schema ownership from runtime access and use a non-superuser runtime login that inherits medflow_app. The application role is NOLOGIN, NOSUPERUSER, and NOBYPASSRLS.

The patient-create command accepts an empty JSON object and generates its opaque PT-UUID reference inside the service. Client-provided names, demographic values, external medical-record numbers and arbitrary display identifiers are not accepted by this first endpoint. External identity linking is deferred to a governed integration/identity-matching adapter.

### Narrow exception for cross-staff assignment eligibility

The ordinary `medflow_app` role remains `NOLOGIN`, `NOSUPERUSER`, and `NOBYPASSRLS`. Identity tables continue to force RLS and expose only the caller's own principal, membership and role-binding rows.

The internal-resolution assignment command has one constrained need: validate that a different recipient is an active principal with an active tenant/facility membership, role binding and permission. The application must not gain general SELECT access to other staff identities to perform that check.

Migration 0024 therefore uses a dedicated `medflow_resolution_target_checker` role with these properties:
- `NOLOGIN`, `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`, and `BYPASSRLS`.
- Column-level SELECT only for tenant/facility active status, principal issuer/subject/status, membership identity/status, role binding identity/role/validity, and role permission/purpose/status.
- It owns one SQL `SECURITY DEFINER` function in the non-exposed `identity_private` schema. The function returns only a boolean; it does not return staff identity data.
- The function binds its query to the transaction's tenant, facility, purpose and assignment permission, pins `search_path` to trusted system schemas, schema-qualifies all table references, and revokes EXECUTE from `PUBLIC`. Only `medflow_app` receives EXECUTE.
- The web/runtime login is never granted membership in this checker role. The migration owner may be granted membership solely to create the function under the checker owner; this must be an explicit DBA operation.

This is a deliberate, bounded RLS-bypass exception, not a change to ordinary identity-table RLS. Its narrow privileges and boolean-only contract are required controls. A separate adversarial test must continue to demonstrate that ordinary `medflow_app` SELECT cannot retrieve another staff principal while the authorized assignment command can validate that recipient.

The first schemas are:
- organization: tenants and facilities.
- identity: principals, memberships, role bindings, permission grants, token revocation and command idempotency.
- patient_administration: minimal patient references, facility/purpose access scopes and encounters.
- audit: append-only access events.

Tenant and facility identifiers are part of row keys and foreign-key relationships. Row-Level Security is enabled and forced on tenant-, identity- and patient-administration tables. The runtime role receives only the SQL privileges required by the current use cases. Mutations not explicitly granted remain denied.

For every authorized data transaction, the service begins a transaction, executes SET LOCAL ROLE medflow_app, sets actor/tenant/facility/purpose/permission settings with transaction-local set_config(..., true), rechecks token and authorization state, performs the command, writes the audit record, then commits. Any error rolls the whole transaction back. No request context is set with session-persistent SET or set_config(..., false).

### Command reliability

Patient creation uses an idempotency key scoped by tenant, actor and command type, plus a SHA-256 digest of the canonical command payload. A retry with the same key and same payload returns the recorded response; a retry with the same key but a different payload returns a conflict.

The patient row (with server-minted opaque reference), facility/purpose access scope, idempotency response and audit event are committed in one PostgreSQL transaction. Patient creation inserts the patient, inserts its access scope, and only then selects it; PostgreSQL requires a new row to satisfy its SELECT RLS policy when an INSERT uses RETURNING. This does not claim exactly-once delivery or implement a distributed outbox. Those remain separate transaction/recovery work.

### API boundary

The new API is isolated at /core/v1/*:
- GET /core/v1/health
- GET /core/v1/patients
- POST /core/v1/patients
- POST /core/v1/encounters

The existing /api/* routes remain a synthetic demo and retain their explicit demo role behavior. A demo role cannot authenticate to the core API.

## Alternatives considered

| Alternative | Decision |
|---|---|
| Trust x-demo-role or caller-supplied role claims | Rejected: caller input is not an institutional authorization decision. |
| Put tenant, facility and role only in signed JWT claims | Rejected as the sole authorization source: membership, suspension and revocation changes must take effect without waiting for token expiry. |
| Select one identity vendor now | Deferred: no institution or identity-provider requirement has been established. |
| Database/schema per tenant immediately | Deferred: adds operational, migration and recovery complexity before measured need. |
| Shared tables without RLS | Rejected: application predicates alone do not provide an independent database enforcement layer. |
| Microservices for identity and patients | Rejected for this first persisted slice: no measured deployment or scaling boundary justifies the distributed failure modes. |
| Put database request context in session-level settings | Rejected: pooled connections can leak context across requests. |

## Consequences

Positive:
- Identity-provider choice is decoupled from domain authorization.
- Token revocation and role/membership state can be rechecked on each data transaction.
- RLS is an additional isolation control, not the only authorization mechanism.
- The demo and the emerging persisted API no longer share an authentication assumption.
- Patient create/retry/audit effects have one durable transaction boundary.

Costs and residual risks:
- The institution must operate issuer/JWKS configuration and a secure role/membership provisioning process.
- RLS context GUCs are set by the trusted application connection. A principal with arbitrary SQL execution under that same role could manipulate custom GUCs; parameterized queries, no direct client database access, least privilege and defense against SQL injection remain mandatory.
- PostgreSQL referential-integrity checks bypass RLS and may reveal existence through constraint behavior. API responses are kept generic where possible, but this needs adversarial testing.
- The current schema does not provide an administration UI, complete personnel lifecycle, break-glass workflow, consent/legal-basis engine, encounter reads, clinical documentation, FHIR exchange, optimistic concurrency commands or production key rotation operations.
- Patient references are opaque synthetic identifiers only; no PHI or clinical content is introduced.
- No clinical, legal, security certification or production-readiness claim follows from this ADR.

## Verification required

The CI workflow provisions a disposable PostgreSQL 17 service and tests:
- role attributes and non-owner runtime access;
- default-deny behavior with no request context;
- cross-tenant and cross-facility isolation;
- connection-pool context reset;
- revoked token rejection at authorization and command time;
- concurrent idempotency key retries and payload conflicts;
- transactionally committed audit entries;
- the HTTP adapter's authentication and request-contract behavior.

A green test run is evidence for those tested paths only. It does not establish deployment, restore, penetration-test, privacy, legal or clinical validation.

## References

- RFC 9068, JSON Web Token (JWT) Profile for OAuth 2.0 Access Tokens: https://www.rfc-editor.org/rfc/rfc9068
- PostgreSQL, Row Security Policies: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- PostgreSQL, CREATE FUNCTION and secure SECURITY DEFINER guidance: https://www.postgresql.org/docs/current/sql-createfunction.html
- PostgreSQL, System Administration Functions (set_config): https://www.postgresql.org/docs/current/functions-admin.html
- node-postgres documentation: https://node-postgres.com/
- jose package documentation: https://github.com/panva/jose
