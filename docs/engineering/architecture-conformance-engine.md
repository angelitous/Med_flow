# MEDFLOW Architecture Conformance Engine

**Version:** 0.2  
**Status:** Development-time static architecture gate. It is not a runtime authorization system, clinical safety case or production release approval.  
**Command:** `npm run architecture:check`

## Purpose

The Architecture Conformance Engine converts selected MEDFLOW architecture decisions into repeatable CI checks. Version 0.1 validates the domain/capability model, registered JSON Schema contracts and generic event-envelope safeguards. Version 0.2 adds a reviewed source-module/table-ownership registry and checks static imports, SQL write targets and PostgreSQL migration ownership/RLS declarations.

It runs during local development and CI. It does not run inside the hospital application and does not authorize users, clinical actions, partner connections or production releases.

## Checks implemented

### 1. Architecture model and contracts

- Confirms the modular-monolith, tenant-isolation and cross-tenant analytics constraints.
- Validates required runtime planes, product lines, product-to-context mappings and bounded-context metadata.
- Validates dependency references and rejects dependency cycles.
- Checks selected mandatory statements in the reference architecture and domain-boundary standard.
- Validates every registered JSON Schema for JSON syntax, Draft 2020-12, object root, strict root properties, unique schema IDs and resolvable local references.
- Protects v1/v2 event envelopes from direct patient-identifying or clinical-content fields and keeps payload custody opaque.

### 2. Source-module boundaries

`docs/architecture/module-and-table-ownership.json` explicitly assigns first-party JavaScript source paths to bounded contexts or platform roles.

- Every JavaScript file under `src/` must be assigned; a new unclassified source file fails CI.
- Domain-to-domain imports must follow the dependency edges in the enterprise capability map.
- Platform modules cannot import domain modules; inbound adapters and the composition root are explicit exceptions because they are intended to invoke domain application surfaces.
- Domain modules cannot import test-support modules.
- Cross-context imports outside the approved dependency graph require a path-exact transitional exception with a reason. Unused exceptions also fail, preventing stale exemptions from accumulating silently.

The import scanner handles literal ESM imports, re-exports and literal dynamic imports. It is not a TypeScript compiler, bundler resolver or whole-program data-flow analyzer.

### 3. SQL write ownership

The checker scans literal SQL fragments in first-party domain JavaScript for `INSERT`, `UPDATE`, `DELETE` and `MERGE` targets.

- Writes must target a registered schema-qualified table.
- The writing module's bounded context must own the table.
- A table may be marked `platform_shared` only when the registry explicitly declares it a shared write surface (for example, idempotency, audit or transactional event infrastructure).
- Cross-context writes need exact source-path, operation and table exceptions with owner attribution and rationale. Current exceptions are reported as warnings, not hidden as compliant behavior.

This is a conservative static scan of literal SQL. It does not fully parse PostgreSQL, resolve SQL assembled dynamically, inspect stored-procedure execution at runtime or prove that every write path has been detected. Transitional exceptions identify current debt that must be refactored to owner commands/events.

### 4. Migration table ownership and tenant isolation declarations

The checker scans `db/migrations/*.sql` for static `CREATE TABLE`, `ALTER TABLE` and `DROP TABLE` targets.

- Targets must be schema-qualified and present in the ownership registry.
- Every registered table must have one static creation migration.
- Every table has an explicit bounded-context owner (or an explicit platform-shared owner).
- Every declared tenant-scoped table must have verifiable `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` statements. The PISET `intelligence` schema uses a specific dynamic-schema RLS declaration that the checker recognizes.

This validates the presence and traceability of DDL/RLS declarations, not the correctness of each policy expression, the runtime database role, transaction-local scope, bypass privileges, query plans or tenant isolation under adversarial execution. Those require PostgreSQL integration tests and security tests in addition to this static gate.

## Cross-context ownership status

The original v0.2 registry identified three direct imports and five SQL writes that crossed bounded-context ownership. This branch has removed those eight exceptions.

The replacement uses transaction-preserving owner ports:
- Patient Identity creates the patient and its first facility/purpose access scope.
- Patient Administration increments the encounter version after Resource Operations changes a bed assignment.
- Resource Operations links a maintenance request to its newly created workflow instance.
- Workflow closes a maintenance workflow only after Resource Operations has verified the maintenance evidence and separation-of-duties requirements.
- The HTTP composition root binds the patient-safety evaluator and maintenance-pathway validator to Workflow's explicit ports.
- Safety-hook identifiers and policy levels are shared through the versioned `contracts/safety-policy-v1.js` vocabulary contract.

Each internal port receives the caller's active PostgreSQL transaction client and institutional authorization context. It does not open a second transaction. The owning module validates the expected permission and performs only its own write. Missing required ports fail closed with an explicit configuration error.

The ownership registry now has empty `legacy_import_exceptions` and `legacy_sql_write_exceptions` arrays. New undocumented cross-context imports or writes therefore fail the gate rather than being silently allow-listed.

## Commands and CI

Run locally:

```bash
npm run architecture:check
npm test
```

GitHub Actions runs the full conformance command after JavaScript syntax validation and before the application test suite. `npm test` invokes the same command so local and CI checks use the same gate.

## Failure semantics and limitations

A violated rule returns a non-zero exit code and a diagnostic identifying the source path, context, table, migration or schema. The engine never rewrites architecture files or grants permissions automatically.

A PASS means only that the implemented static checks passed for the inspected revision. It does not establish:
- runtime authorization correctness, RLS policy correctness or database isolation;
- absence of all dynamic SQL or cross-context data flows;
- clinical safety, model validity or medical-device suitability;
- real-partner conformance, legal compliance, certification or production readiness;
- multi-node failover, backup/restore acceptability or institutional commissioning.

The YAML reader remains intentionally limited to the conventions used by MEDFLOW's architecture catalogues. If those catalogues become more complex, replace the reader with a pinned standards-compliant YAML parser rather than extending ad hoc parsing.

## Next verification increments

1. PostgreSQL policy semantic checks and negative tenant-isolation tests for each table owner.
2. Contract/API producer-consumer compatibility and breaking-change detection.
3. Traceability from requirements and hazards to implementation, tests and evidence.
4. Deployment-profile and country-pack conformance.
5. Build provenance, SBOM and signed-release verification.
6. Multi-node partition, retry, reconciliation and recovery gates.
