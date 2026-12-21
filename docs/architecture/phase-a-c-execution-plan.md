# MEDFLOW — Phase A–C Engineering Execution Plan

**Status:** repository-aligned implementation plan; assessment template and architecture gates only.  
**Target branch:** `security/hospital-cyber-resilience-20261221`  
**Scope:** Phase A (institutional risk baseline), Phase B (identity/isolation), Phase C (module and data contracts).  
**Non-claim:** this package does not establish production readiness, legal conformity, clinical safety, or commissioning approval.

## 1. Repository baseline verified

This plan was written against commit `0f1697d6f02dbf54a1a6d09e58f22b08d2020cfe` and the repository tree at that commit.

| Existing asset | Verified role | Engineering implication |
|---|---|---|
| ADR-011 | Modular monolith and Ports and Adapters | Extend this decision; do not create a competing topology |
| ADR-013 | Institutional JWT identity, server-resolved authorization and PostgreSQL RLS | Preserve the existing trust boundary; add measurable catalog coverage |
| ADR-009 | CloudEvents profile, source+id deduplication, aggregate version semantics | Do not redefine event identity or claim exactly-once delivery |
| ADR-010 | Ajv Draft 2020-12 conformance in CI | Use the existing validator stack for new contracts |
| `db/migrations/0001–0019` | Organization, identity, patient administration, capture, integration, workflow, commissioning and PISET persistence | Keep additive schema ownership and verify actual database policy state |
| `src/integration/*` and migration 0004 | Durable outbox/inbox, leases, deduplication and per-aggregate ordering | Test existing semantics instead of inventing a second queue model |
| `test/infrastructure/postgres.integration.test.js` | PostgreSQL integration and RLS/IAM tests | Extend test coverage; do not mistake in-memory simulation for PostgreSQL proof |
| `.github/workflows/test.yml` | Disposable PostgreSQL service, migrations, `npm test` | New integration tests can run in the existing CI job |

A careful migration review found that migration 0019 enables and forces RLS for the PISET tables dynamically in a PL/pgSQL `DO` block, then defines table-specific policies. A simple grep for literal `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` would miss this valid implementation. The new test therefore queries `pg_catalog` and `pg_policies` after all migrations have run.

## 2. Phase A — Institution-specific workflow, asset and risk assessment

### Why this is a separate phase

MEDFLOW cannot responsibly preassign hospital-wide criticality, tolerated downtime, RTO, RPO, staff roles, device connectivity, legal purpose or recovery ownership without an actual institution's workflow inventory and approval. Generic values would create false operational requirements.

### Deliverables added

- `contracts/architecture/v1/institution-assessment.schema.json`: strict Draft 2020-12 contract for metadata-only institutional discovery.
- `docs/architecture/institution-assessment.template.json`: intentionally incomplete template; no hospital facts are fabricated and no patient-level data is permitted.

### Required institutional inputs

1. Institution type, legal/control context, deployment boundary and included facilities.
2. Named institutional owner roles for each workflow and asset class.
3. Workflow inventory across clinical, administrative, finance, supply, workforce and technical operations.
4. Asset/dependency inventory including IdP, DNS/time, database, object store, PACS/RIS, LIS, ERP, medical devices, backup and network.
5. Data-flow direction, protocol, data classification, authentication and encryption state.
6. Threat scenarios, accountable risk owner, control evidence and residual-risk treatment.
7. Clinical downtime procedure and approved RTO/RPO per workflow.
8. Approval evidence from clinical safety, IT security, privacy/legal, biomedical engineering, operations and information governance.

### Phase A exit gate

Phase A is **not complete** until every in-scope critical workflow has:
- a named accountable institutional role;
- source-of-truth and dependency mapping;
- data classification and approved purpose;
- patient-safety and operational impact assessment;
- tested/manual downtime behavior;
- institution-approved RTO/RPO or an explicit documented reason why the metric is not applicable;
- recorded approval and evidence references.

The template remains `incomplete` until populated and reviewed. C0–C3 labels are candidate workload classes only; institutional risk and clinical-safety owners assign the final class.

## 3. Phase B — Identity, authorization and data isolation

### Existing implementation retained

ADR-013 defines an institution-controlled JWT access-token verification boundary, server-side membership/role/permission resolution, transaction-local context, revocation checks, restricted roles and RLS. The first implementation intentionally uses tenant, facility, purpose and permission. It does not yet prove the complete local workforce model or every care-relationship/department rule.

The target authorization context may later require department/service, patient-care relationship, delegated authority, break-glass, device assurance or additional legal purpose constraints. Those dimensions must be derived from workflow discovery and institutional policy, not added as claims merely because the architecture diagram lists them.

### Controls to preserve

- Do not accept a browser-submitted role or permission as authority.
- Revalidate principal status, token revocation and policy grants at the mutation boundary.
- Use transaction-local PostgreSQL context; never session-persistent tenant/facility settings on pooled connections.
- Runtime, relay, consumer and migration identities remain distinct and least-privileged.
- Sensitive schemas are RLS-enabled and RLS-forced with table-specific policies.
- RLS remains defense in depth; application authorization is still required.
- Event consumers revalidate producer/scope authority and write inbox identity plus effect atomically.

### Deliverable added

- `contracts/architecture/v1/rls-coverage.schema.json` and `docs/architecture/rls-coverage.v1.json`: table-level RLS inventory with owning module and introducing migration.
- `test/infrastructure/postgres.rls-coverage.integration.test.js`: live catalog test against the disposable CI PostgreSQL instance.

The test checks that all registered tables exist, every table in the protected schemas is registered, every registered table has RLS enabled and forced, every table has at least one policy, and the non-login runtime group roles do not have superuser/BYPASSRLS privileges.

**Limit:** a policy count does not prove that the policy expression is correct. Existing cross-tenant/facility negative tests remain mandatory; new domain tables must add negative read/write tests for each operation and scope.

## 4. Phase C — Module boundaries, ownership and contracts

### Single source-of-truth distinction

- `docs/architecture/domain-catalog.yaml` remains the strategic catalogue of target hospital bounded contexts and core entities.
- `docs/architecture/module-boundary-registry.v1.json` records the code and database boundaries that actually exist in the repository at this point.
- JSON Schema contracts in `contracts/v1` and `contracts/v2` remain the external payload contract registry.
- SQL migrations remain the executable data model.

This avoids falsely marking every target domain as implemented. In the new registry, partial slices are explicitly marked `partial`, and domains without dedicated code/data ownership remain `planned`.

### Ownership rules

1. One module owns each authoritative write model and its schema boundary.
2. No cross-context direct SQL mutation; use the owning module's application port.
3. Cross-context facts are delivered by versioned events after the producer transaction commits.
4. Read projections are rebuildable and never accepted as authoritative command state.
5. Module APIs validate identity, tenant, facility, purpose, permission, record version and idempotency at the owning boundary.
6. Shared cross-cutting infrastructure does not become a hidden owner of clinical business rules.
7. Demo/synthetic data and behavior cannot be promoted into institutional authorization or clinical evidence.
8. A module is not `implemented` merely because a JSON Schema, UI tab or migration exists.

### Existing async transaction contract

The current baseline already separates:
- command idempotency from event identity;
- producer atomicity (domain mutation + outbox row);
- at-least-once outbox delivery;
- consumer atomicity (inbox deduplication + consumer effect);
- per-aggregate version ordering from global order;
- dead-letter/quarantine from automatic replay.

These semantics remain governed by ADR-009 and `core-transaction-model.md`. Do not add a second broker or duplicate job schema until a workload benchmark and operations model justify it.

## 5. Automated verification introduced

| Test / contract | Failure it prevents | Evidence produced |
|---|---|---|
| Institution assessment JSON Schema | Unstructured or non-reviewable risk discovery | Contract compilation and template validation |
| Module registry JSON Schema + test | Duplicate schema owner, missing source path, planned domain mislabeled as implemented | Registry validity and repository-path consistency |
| RLS coverage registry + catalog test | New sensitive table omitted from the security inventory, RLS disabled/not forced, no policy, privileged runtime role | Live PostgreSQL catalog assertion |
| Existing PostgreSQL integration suite | Cross-tenant/facility access, transaction-context leakage, idempotency and audit regressions | Real disposable PostgreSQL test result |
| Existing outbox/inbox test | Lost/duplicate/reordered integration effects | Durable integration semantics under PostgreSQL |

The registry test is an ownership/catalogue fitness function. It does not yet enforce every JavaScript import edge. Before enforcing import restrictions, the current dependency graph must be measured and explicit approved edges written; a naive blanket ban would break existing intended adapters and event-port imports.

### Phase C API operation contracts added

- `contracts/architecture/v1/module-operation-contracts.schema.json` and `docs/architecture/module-operation-contracts.v1.json` register the 38 currently exposed authenticated Core API operations.
- `docs/architecture/core-api-operation-contracts.md` documents ownership, actual validators, transaction/audit/idempotency semantics and explicit exclusions.
- `docs/adr/ADR-027-executable-core-api-operation-registry.md` governs the registry.
- `test/architecture/module-operation-contracts.test.js` compiles the registry and checks route/permission anchors, module owners, repository transaction and audit boundaries, idempotency, version fields and event producers.
- The registry records 17 event types from current producers. It does not infer events for domains that do not currently publish them.
- Media-object repository functions remain unexposed through the Core API and are not represented as HTTP operations.
- The registry is a CI fitness contract; runtime dispatch remains in the existing router until a separately tested migration justifies route generation.

## 6. Implementation sequence after this package

1. Populate Phase A from an actual hospital's approved workflow/service inventory; do not use fabricated hospital data.
2. Map each workflow to module owner, actors, data, dependencies and downtime behavior.
3. Review the identity permission vocabulary and authorization dimensions against those real workflows.
4. Add any newly discovered patient-bearing or tenant-scoped tables to the RLS registry and PostgreSQL negative tests in the same change as the migration.
5. Implement the next domain vertical slice through the owner module, JSON Schema/API contract, migration, audit/outbox, integration test and UI.
6. Add explicit import-graph fitness tests after reviewing current dependency edges.
7. Only then benchmark workload isolation and decide whether a separate worker process, broker or independently deployed service is needed.

## 7. Standards and technical references

- PostgreSQL 17, Row Security Policies: https://www.postgresql.org/docs/17/ddl-rowsecurity.html — default-deny when RLS is enabled without a policy; table owners normally bypass RLS unless `FORCE ROW LEVEL SECURITY` is applied; superusers and `BYPASSRLS` roles still bypass it.
- RFC 9700, OAuth 2.0 Security Best Current Practice (January 2025): https://www.rfc-editor.org/rfc/rfc9700 — complements the existing JWT access-token profile and OIDC adapter; protocol configuration and client flows still need institution-specific validation.
- OWASP ASVS 5.0.0 (30 May 2025): https://asvs.owasp.org/ — testable application-security requirements; select a documented verification level and map individual requirements rather than claiming blanket compliance.
- IEC 81001-5-1:2021, corrected version 2025-12: https://webstore.iec.ch/en/publication/63293 — secure health-software lifecycle and the need to balance safety, effectiveness and security.
- NIST SP 800-61 Rev. 3 (April 2025): https://csrc.nist.gov/pubs/sp/800/61/r3/final — incident response within cybersecurity risk management.
- CloudEvents 1.0: https://github.com/cloudevents/spec — wire envelope standard already recorded by ADR-009.

These are technical references, not an assertion that each standard is legally mandatory for every Mexican institution. Legal applicability and contractual obligations require institution-specific review.

## 8. Acceptance state

- Phase A: **template and contract provided; institutional assessment not performed**.
- Phase B: **existing identity/RLS foundation retained; catalog enforcement added; institution IdP and production security commissioning remain pending**.
- Phase C: **current module/data ownership registry added; complete import-graph enforcement and all target domains remain pending**.
- Production: **blocked pending institutional evidence, full recovery validation, authorized penetration testing and commissioning approvals**.
