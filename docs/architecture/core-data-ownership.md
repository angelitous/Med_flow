# MEDFLOW Core data ownership and persistence model

## Candidate production model

Use one institution-managed PostgreSQL cluster initially, with module-owned schemas/tables, migrations and database roles. Use explicit `tenant_id` on institution-owned rows and `facility_id` where the data is facility-bound. Store large documents/media in institution-controlled encrypted object storage; PostgreSQL holds immutable identifiers, hashes, metadata and authorization-protected references.

This is a target hypothesis; the current prototype remains in-memory. The simulation model cannot prove PostgreSQL behavior.

## Isolation approach

Apply multiple independent controls:

1. Server-derived tenant/facility/purpose context from the institutional identity adapter.
2. Explicit tenant and facility predicates in repository methods.
3. Foreign keys/unique constraints that include tenant scope for cross-row relationships.
4. PostgreSQL RLS `USING` for row visibility/updates/deletes and `WITH CHECK` for inserted/updated row scope.
5. Restricted application roles; separate migration/table-owner/backup roles; no application superuser or `BYPASSRLS`.
6. Tests with pooled connections, transaction-local scope variables and connection reuse to prove scope never leaks between requests.

RLS is defense in depth, not a replacement for application authorization. PostgreSQL documents default-deny when RLS is enabled and no applicable policy exists; table owners and privileged roles require explicit handling. Foreign-key/unique checks can create existence side channels and must be tested.

## Concurrency and idempotency

- Every mutable aggregate has an integer `version`.
- Updates use `WHERE tenant_id = $tenant AND id = $id AND version = $expected` and require exactly one updated row.
- Command idempotency uses unique `(tenant_id, client_or_actor_scope, idempotency_key)` plus canonical request hash and stored response.
- Same key + same request returns original result; same key + different request is a conflict.
- A transaction writes aggregate, idempotency result, audit references and outbox row atomically.
- Do not assume `SERIALIZABLE` is the default or free; document isolation per use case and retry serialization failures with a finite budget.

## Evidence and object storage

Capture original bytes once, compute SHA-256, record source system/reference, captured time, actor, storage version and retention classification. Derived extraction candidates retain source hash, source locator/span, extraction model/version and uncertainty. Approval attaches a trusted attestation to a specific candidate and source version. An amendment is a new revision referencing the superseded candidate; it does not overwrite original evidence.

## Mandatory real PostgreSQL verification before PHI

- RLS enabled and default-deny for every patient-bearing table.
- Cross-tenant and cross-facility SELECT/INSERT/UPDATE/DELETE negative tests.
- Connection-pool reuse with `SET LOCAL` scope; no leaked tenant/session GUC.
- Tests as normal application role, not table owner/superuser.
- Optimistic concurrent update race; exactly one succeeds for the same expected version.
- Idempotency unique constraint race and payload-conflict behavior.
- Crash/rollback proves aggregate+outbox atomicity.
- Backup, restore and retention/legal-hold verification on target storage.
- Test existence leaks through unique/FK constraint errors.
