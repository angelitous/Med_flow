# ADR-025 — Runtime PostgreSQL RLS coverage as an executable security inventory

- **Status:** Accepted for CI verification; existing production suitability remains unvalidated.
- **Date:** 2026-12-21
- **Scope:** Institution-owned relational tables in the MEDFLOW PostgreSQL schema set.
- **Related:** ADR-013, ADR-018; migration 0003; migrations 0004, 0006–0008, 0010, 0012–0017 and 0019.

## Context

MEDFLOW uses PostgreSQL row-level security as defense in depth. RLS correctness depends on the state actually applied to the database, not on a text search of migration files.

Migration 0019 is an important example: it enables and forces RLS for five PISET tables through a dynamic PL/pgSQL `DO` block. A static regular expression for literal `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` statements would not detect that valid implementation.

PostgreSQL documents that RLS-enabled tables default-deny when no applicable policy exists; table owners normally bypass RLS unless `FORCE ROW LEVEL SECURITY` is applied, while superusers and `BYPASSRLS` roles always bypass it.

## Decision

1. Maintain `docs/architecture/rls-coverage.v1.json` as the table-level inventory for protected application schemas.
2. Validate the inventory against `contracts/architecture/v1/rls-coverage.schema.json`.
3. In CI, after all migrations, query PostgreSQL catalogs (`pg_class`, `pg_namespace`, `pg_policies`, `pg_roles`) rather than inferring protection from source text.
4. Require every registered table to exist, have `relrowsecurity = true`, `relforcerowsecurity = true`, and at least one policy.
5. Require every ordinary table in the protected schemas to appear in the registry; an unregistered table fails CI.
6. Require `medflow_app`, `medflow_relay` and `medflow_consumer` group roles to remain non-login, non-superuser and `NOBYPASSRLS`.
7. Keep the existing cross-tenant/facility negative access tests. Policy existence is not a substitute for testing each policy expression and operation.
8. Add a new table to the registry and negative authorization tests in the same change as its migration.

## Alternatives considered

- Grep migrations for RLS statements: rejected because dynamic SQL/PLpgSQL is valid and can evade literal pattern matching.
- Check only that selected tables have RLS: rejected because an unregistered new table could bypass the inventory.
- Treat RLS as the only authorization boundary: rejected; server-side identity, purpose, permission and owning-domain checks remain mandatory.

## Consequences

Positive:
- CI verifies effective database policy state after migrations.
- New protected tables cannot be silently omitted from the inventory.
- Privileged group-role drift becomes visible.

Limits:
- A policy count does not prove the policy expression is safe.
- RLS does not protect against superusers, `BYPASSRLS`, unsafe table ownership or compromised privileged operators.
- This check does not assess field-level disclosure, business-purpose correctness or clinical authorization.

## Verification

The new integration test runs with the disposable PostgreSQL database provisioned by `.github/workflows/test.yml`. It compares the live catalog with the machine-readable registry and fails on missing, extra or unprotected tables and unsafe group-role attributes.

## References

- PostgreSQL 17, Row Security Policies: https://www.postgresql.org/docs/17/ddl-rowsecurity.html
- PostgreSQL 17, CREATE POLICY: https://www.postgresql.org/docs/17/sql-createpolicy.html
- PostgreSQL 17, ALTER TABLE / FORCE ROW LEVEL SECURITY: https://www.postgresql.org/docs/17/sql-altertable.html
