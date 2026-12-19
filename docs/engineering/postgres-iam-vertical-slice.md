# MEDFLOW — PostgreSQL and institutional IAM vertical slice

- **Branch:** feat/patient-safety-pathway-engine
- **Implementation checkpoint:** 2026-12-16
- **Status:** Code added; PostgreSQL CI verification pending until this commit completes its Actions run.
- **Data classification:** synthetic test fixtures only. Do not use PHI.

## What this increment adds

### Request-to-database path

Institution OIDC Provider
  -> RFC 9068 JWT Access Token
  -> /core/v1/* HTTP adapter
  -> jose verifier (configured HTTPS issuer/audience/JWKS; RS256/ES256; at+jwt type and mandatory claims)
  -> institutional authorization resolver
     - active principal and token
     - token revocation
     - active tenant and facility
     - tenant and facility memberships
     - role binding
     - purpose-specific permission grant
  -> sealed in-process authorization context
  -> BEGIN
     - SET LOCAL ROLE medflow_app
     - set_config(..., true) transaction-local context
     - revalidate principal, token, membership, facility and permission
     - execute repository command/query under RLS
     - write audit and idempotency in same transaction
  -> COMMIT
  -> PostgreSQL

The tenant, facility and purpose request headers are selectors only. A caller cannot grant itself access by choosing these values; the database-backed institutional authorization resolver must match an active membership, role binding and purpose-specific permission.

### Repository files

| Path | Responsibility |
|---|---|
| src/infrastructure/identity/oidc-access-token.js | RFC 9068 access-token validation and bearer parsing. |
| src/infrastructure/identity/resolve-authorization-context.js | Resolves institution/facility/purpose/permission and rejects inactive or revoked actors. |
| src/infrastructure/identity/errors.js | Stable authentication, authorization, context and idempotency errors. |
| src/infrastructure/postgres/pool.js | Bounded pg connection pool with bounded timeouts and safe error logging. |
| src/infrastructure/postgres/transaction.js | Transaction boundary, sealed context, transaction-local settings and in-transaction reauthorization. |
| src/patient-administration/repository.js | Read patients, create patient and create encounter operations. |
| src/http/core-v1-router.js | HTTP adapter for the isolated core API. |
| db/migrations/0001_organization_identity.sql | Tenants, facilities, principals, memberships, roles and revocations. |
| db/migrations/0002_patient_administration.sql | Minimal patient identity, facility/purpose access scopes, encounters, idempotency and access audit. |
| db/migrations/0003_row_level_security.sql | Forced RLS policies and runtime grants. |
| db/roles/001_medflow_app_role.sql | Safe creation/check of the non-login application role. |
| scripts/migrate.js | Ordered, advisory-locked, checksum-verified SQL migration runner. |

### Core contracts

Patient creation body:
    { }

The service generates an opaque PT-<UUID> reference server-side. The client cannot submit a patient name, demographic field, external medical-record number or display identifier in this initial slice. External-system identity mapping remains a separately governed adapter.

Encounter creation body:
    { "patient_id": "b3a3e7b4-9f44-45de-85f3-0b9c4b5d7a10" }

Both are Draft 2020-12 schemas with additionalProperties false. No patient name, date of birth, address, medical record content or diagnosis is accepted by these first commands.

### First persisted records

- Patient begins with identity_state = unresolved and a server-generated opaque reference; the system does not guess identity or silently match people.
- An access-scope row binds the patient to a facility and purpose of use.
- Encounter creation requires that same active patient access scope.
- record_version starts at 1. A complete optimistic-concurrency update API is not implemented in this increment.
- Audit captures actor issuer/subject, facility, purpose, permission, policy version, action, resource and correlation id.
- Idempotency stores a request hash and response in the same transaction as the business write.

## Runtime configuration

Required for the persisted API:

- MEDFLOW_DATABASE_URL: application login that inherits medflow_app; never point it at the migration owner or a superuser.
- MEDFLOW_OIDC_ISSUER: exact HTTPS issuer from the selected institution's OIDC provider.
- MEDFLOW_OIDC_AUDIENCE: audience of the MEDFLOW resource server.
- MEDFLOW_OIDC_JWKS_URL: operator-configured HTTPS JWKS endpoint.
- Optional pool controls: MEDFLOW_DB_POOL_MAX (1–20), MEDFLOW_DB_CONNECT_TIMEOUT_MS, MEDFLOW_DB_IDLE_TIMEOUT_MS, MEDFLOW_DB_STATEMENT_TIMEOUT_MS.

The migration runner uses a separate MEDFLOW_MIGRATION_DATABASE_URL. The identity resolver does not accept a role, tenant or facility claim as an authorization grant.

### Initial database setup

1. Select an institution-managed PostgreSQL 17 cluster and establish backup, restore, encryption-at-rest, monitoring and operator access controls.
2. As a database administrator, run psql -f db/roles/001_medflow_app_role.sql and psql -f db/roles/003_resolution_target_checker.sql.
3. Create a separate non-superuser migration owner. Grant membership so the migration transaction can SET LOCAL ROLE while creating the narrow target-checker function:
   `GRANT medflow_resolution_target_checker TO medflow_migration_owner;`
   Replace the example role with the actual principal used by MEDFLOW_MIGRATION_DATABASE_URL. Do not grant this role to medflow_runtime or another application login. Then run migrations using MEDFLOW_MIGRATION_DATABASE_URL for that owner.
4. Create a distinct login role for the service and grant it membership in medflow_app. Do not make the service login a schema/table owner or BYPASSRLS role.
5. Set MEDFLOW_DATABASE_URL to the service login and configure the institutional OIDC values.
6. Provision principal, tenant, facility, membership, role binding and approved permission-grant records through a governed administrative process. This repository increment does not yet include the administration UI or institutional bootstrap workflow.
7. Confirm GET /core/v1/health returns the PostgreSQL readiness result before enabling the persisted API.

scripts/bootstrap-test-db.js is for disposable CI/test PostgreSQL only. It creates a fixed-password runtime login in that throwaway database. Never run it against a production database.

## CI integration evidence

The workflow now provisions a disposable PostgreSQL 17 service, creates the restricted runtime role, applies checksum-verified migrations, then runs the full Node suite and simulation. The integration test is designed to verify:

- no visibility without a transaction context;
- facility and tenant separation;
- no ability to update patient rows through the current runtime grants;
- transaction-local GUC reset after a one-connection pool is reused;
- active identity/membership/role/permission requirements;
- token revocation;
- same-key concurrent command replay and conflicting-payload rejection;
- creation of patient, access scope, encounter, idempotency response and audit entries;
- core HTTP endpoints and rejection of demo-role authentication.

Do not mark these claims as tested until the matching GitHub Actions run for the resulting commit is complete and its logs have been inspected.

## Explicitly not delivered

- A production OIDC provider registration or institution SSO deployment.
- Role/membership administration UI, approval workflow, MFA policy or break-glass access.
- Patient matching, duplicate merge, identity proofing or demographic PHI.
- Clinical record, diagnosis, medication, orders, triage or treatment functionality.
- FHIR/HL7 adapters or connections to HIS/EHR/LIS/RIS/PACS.
- Transactional outbox/inbox, distributed workflow, recovery orchestration or external event broker.
- Backup/restore, disaster-recovery or high-availability proof.
- External penetration testing, privacy impact assessment, legal approval, clinical validation or production installation.

The /api/* demo endpoints remain a synthetic volatile-memory demonstration. Only the separate /core/v1/* routes use this persisted backend boundary.
