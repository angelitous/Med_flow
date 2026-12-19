# MEDFLOW — Repository implementation baseline audit

**Audit date:** 2026-12-18 (America/Mexico_City)  
**Repository:** `angelitous/Med_flow`  
**Audited code reference:** `feat/clinical-intelligence-census-governance-current-20261219`  
**Audited HEAD:** `4b8f7d0168926342f51309b9c0e6e712f3d73a79`  
**Related PR:** [#27 — Clinical Intelligence, Automatic Census and Governed Specialist Triage](https://github.com/angelitous/Med_flow/pull/27)  
**Audit type:** remote repository, commit-tree, documentation, migration, test-inventory and GitHub Actions inspection.  
**Important limitation:** this is not a local execution report, independent security assessment, clinical validation, legal opinion, or production readiness assessment.

---

## 1. Executive assessment

MEDFLOW has a meaningful on-premises technical foundation. The audited PR #27 head contains a PostgreSQL-backed Core with institutional OIDC authorization, forced RLS, patient/encounter administration, bed assignment, persisted synthetic intake candidates, identity reconciliation, capture/media custody primitives, a durable workflow/task runtime, audit/outbox/inbox infrastructure, institutional bootstrap and commissioning artifacts.

However, important product capabilities in the PR #27 title are **not yet operational Core domains**. Clinical evolution, automatic census, workforce directory, secure messaging, specialist routing, clinical SBAR handoff, porter dispatch, ASR and live external-system connectors are represented primarily by contracts, ADRs, research and architecture documents.

The most consequential finding is that two parallel branches already contain attempted persistent clinical-document lifecycle implementations. Both are materially diverged from the current PR #27 head, both fail during migration execution in their recorded GitHub Actions test runs, and both use migration numbers already occupied by the current PR #27 line. Rebuilding the document lifecycle from scratch would duplicate existing work; merging either branch directly would be unsafe.

**Recommended immediate engineering priority:** reconcile and repair the existing durable clinical-document lifecycle implementation against the current PR #27 code line, then port it as a new migration after the existing 0018 sequence. Do not create a second document repository or apply either historical migration verbatim.

The persistent census engine remains a separate major implementation gap. The current branch has census contracts and architecture, but no census runtime module or census-specific migration.

---

## 2. Repository and Git governance

### 2.1 Default branch

At audit time:

- Default branch: `main`.
- `main` points to `7f86b3a174c630dcfe5ca63c6b1fcc944051caac`.
- That commit points to Git's empty-tree SHA `4b825dc642cb6eb9a060e54bf8d69288fbee4904`.
- `README.md` cannot be retrieved from `main`.
- GitHub reports `main` as unprotected.

This means the repository's default branch does not currently contain the audited application source. It is a material repository-governance and discoverability risk. It is not evidence that the feature branches are empty.

**Action required:** designate a reviewed, coherent integration line as the future default branch only after the owner has reviewed the PR stack, CI and merge strategy. Do not force-push, reset, delete or replace `main` during this audit.

### 2.2 PR stack

| PR | State at audit | Base / head | Assessment |
|---|---|---|---|
| #24 — on-prem installation and recovery | Open, Draft | `feat/synthetic-hospital-environment-20261218` → `feat/onprem-lifecycle-security-20261218` | Foundational on-prem/security work; current head has CI failures in supply-chain and isolated adversarial workflows. |
| #26 — interdisciplinary coordination and voice contracts | Closed, not merged | `feat/onprem-lifecycle-security-20261218` → `feat/interdisciplinary-care-and-voice-capture-rebased-20261218` | Contains architecture/contracts; current recorded test, code-quality and adversarial workflows failed. Closing it did not merge its work. |
| #27 — clinical intelligence, census and consultation governance | Open, Draft | PR #24 head → `feat/clinical-intelligence-census-governance-current-20261219` | 51 commits ahead, 0 behind its PR #24 base at the inspected comparison; all six recorded PR workflows completed successfully. |

PR #27's current head is `4b8f7d0168926342f51309b9c0e6e712f3d73a79`. Its changed-file scope is 39 files (+5,087 / -21).

### 2.3 CI evidence

For PR #27 HEAD, the inspected GitHub Actions PR runs report success for:

- MEDFLOW code quality;
- MEDFLOW secret protection;
- MEDFLOW tests;
- MEDFLOW security;
- MEDFLOW supply-chain security;
- MEDFLOW isolated adversarial testing.

For PR #24 HEAD `2424c29ce5a7cafd1232e0c4bb77389ecc664b97`, the recorded runs show:

- success: code quality, tests, secret protection, security;
- failure: supply-chain security and isolated adversarial testing.

For PR #26 HEAD `3822a15646309940b854d120cd582bfeb50d33d8`, the recorded runs show:

- success: secret protection, security, supply-chain security;
- failure: code quality, tests and isolated adversarial testing.

These are GitHub Actions results associated with the named commits. They are not a claim that the repository was cloned or tested in this audit environment.

### 2.4 Branch protection

The inspected branch API reports the development branches, including `main`, as unprotected. This is an administrative control gap. Before institutional delivery, configure branch protection/rulesets, required reviews and required status checks through the repository owner/admin workflow.

---

## 3. Verified implementation inventory

Status values are used as defined in the master engineering prompt. “Verified” here means the source tree, migration, code and/or tests establish an implemented development capability; it does not mean production or hospital validation.

| Capability | Status | Evidence in audited reference | Boundary / limitation |
|---|---|---|---|
| Institutional OIDC and authorization context | `VERIFIED_IMPLEMENTED` | `src/infrastructure/identity/oidc-access-token.js`, `resolve-authorization-context.js`, `src/http/core-v1-router.js`, migrations 0001–0003, PostgreSQL integration tests | Institutional identity-provider configuration and commissioning are still required; no real hospital IdP was verified. |
| PostgreSQL Core, RLS, tenant/facility/purpose isolation | `VERIFIED_IMPLEMENTED` | `src/infrastructure/postgres/pool.js`, `transaction.js`, `db/migrations/0001_organization_identity.sql`, `0002_patient_administration.sql`, `0003_row_level_security.sql`, `test/infrastructure/postgres.integration.test.js` | CI evidence is synthetic and does not establish institution-wide security acceptance. |
| Patient and encounter administration | `VERIFIED_IMPLEMENTED` | `src/patient-administration/repository.js`, `src/http/core-v1-router.js`, migrations 0002 and 0005 | Patient references are intentionally opaque in the initial Core. This is not a full demographic master or external MPI integration. |
| Encounter lifecycle and bed management | `VERIFIED_IMPLEMENTED` | `src/patient-administration/bed-management-repository.js`, migrations 0005–0006, `docs/engineering/hospital-core-adt-vertical-slice.md` | Bed assignment and derived occupancy are persistent Core operations with synthetic test data. ADT/HIS source authority and live external feeds are not established. |
| Persisted supervised intake candidates | `VERIFIED_IMPLEMENTED` | `src/intake/persisted-intake-repository.js`, `src/intake/persisted-intake-contract.js`, migration 0007, `docs/engineering/persisted-supervised-intake.md` | The accepted namespace and payload are synthetic-only. Accepted candidate fields do not update patient demographics or signed clinical records. |
| Patient identity reconciliation | `VERIFIED_IMPLEMENTED` | `src/patient-administration/identity-reconciliation-repository.js`, `identifier-tokenization.js`, migration 0010, migration 0011, `docs/engineering/patient-identity-reconciliation.md` | HMAC/tokenized identifiers and human adjudication are present; no automatic patient merge is allowed. External institutional MPI matching remains unintegrated. |
| Transactional outbox/inbox | `VERIFIED_IMPLEMENTED` | `src/integration/domain-events.js`, `outbox-relay.js`, `inbox-consumer.js`, migration 0004, `test/integration/durable-outbox-inbox.integration.test.js` | Design should continue to assume at-least-once delivery and idempotent consumers, not exactly-once transport. |
| Durable task/workflow runtime | `VERIFIED_IMPLEMENTED` | `src/workflow/workflow-repository.js`, `workflow-sla-worker.js`, `evidence-resolver.js`, migrations 0012–0016, `docs/engineering/durable-workflow-task-runtime.md` | Existing task custody handoff is not a clinical SBAR handoff and does not itself prove clinical receipt/acknowledgement. Synthetic-only evidence. |
| Institutional profile registry and commissioning | `IMPLEMENTED_WITH_LIMITATIONS` | `src/institutional-bootstrap/*`, `src/commissioning/*`, migrations 0017–0018, bootstrap and preflight tests | Establishes profile/probe/commissioning infrastructure; does not demonstrate commissioning against a real hospital system or a second hospital. |
| Capture and media metadata/custody | `IMPLEMENTED_WITH_LIMITATIONS` | `src/capture-media/capture-media-repository.js`, migrations 0008–0009, media scanner and storage ports | Encrypted filesystem storage adapter exists, but `docs/engineering/encrypted-capture-media-custody.md` states it is not wired to the Core HTTP API and is not approved for PHI. Backup/restore of media and institutional key recovery remain release gates. |
| Synthetic hospital UI and simulation | `SIMULATED` | `src/synthetic-hospital/*`, `public/synthetic-hospital.*`, `simulation/core/*`, synthetic-hospital tests | The README explicitly describes in-memory synthetic state that resets at server stop. Role switching in the demo is presentation behavior, not authentication or authorization. |
| On-prem installation and recovery lifecycle | `IMPLEMENTED_WITH_LIMITATIONS` | `deployment/compose.onprem.yaml`, `deployment/nginx/*`, build/upgrade/rollback scripts, backup and restore drill scripts, PR #24 | PostgreSQL backup/restore is not complete media+key recovery; RTO/RPO acceptance, external penetration testing and real second-hospital installation remain open. |

### 3.1 Database migration inventory

The audited PR #27 tree contains 18 ordered migrations:

1. `0001_organization_identity.sql`
2. `0002_patient_administration.sql`
3. `0003_row_level_security.sql`
4. `0004_durable_outbox_inbox.sql`
5. `0005_encounter_lifecycle.sql`
6. `0006_bed_management.sql`
7. `0007_persisted_supervised_intake.sql`
8. `0008_capture_media_custody.sql`
9. `0009_capture_media_operations.sql`
10. `0010_patient_identity_reconciliation.sql`
11. `0011_identity_case_audit_resource.sql`
12. `0012_durable_workflow_task_runtime.sql`
13. `0013_persisted_safety_policy_stage_advancement.sql`
14. `0014_verified_workflow_task_evidence.sql`
15. `0015_explicit_workflow_task_handoffs.sql`
16. `0016_durable_workflow_sla_runtime.sql`
17. `0017_institution_profile_registry.sql`
18. `0018_commissioning_preflight_permission.sql`

Any new migration ported to this branch must be sequenced after 0018 and must be reviewed against all permission, command-type, outbox-aggregate and audit-resource allowlists. Do not renumber applied migrations in place.

---

## 4. Missing runtime capabilities

### 4.1 Clinical document repository and evolution lifecycle

**Current audited PR #27 status:** `CONTRACT_ONLY`.

Present:

- `contracts/v1/clinical-document.schema.json`;
- `clinical-evolution-draft-create.schema.json`;
- `clinical-evolution-review.schema.json`;
- `test/contracts/clinical-intelligence-contracts.test.js`;
- ADR-021 and `docs/architecture/clinical-evolution-and-context-intelligence.md`.

Not present in the audited PR #27 source tree:

- a clinical document repository module;
- a clinical document runtime migration;
- persisted draft/revision/review/sign/amend APIs;
- institutional attestation-provider wiring.

**Interpretation:** the lifecycle is specified at contract and architecture level, but the audited branch does not yet provide a persistent clinical document runtime.

### 4.2 Automatic census

**Current audited PR #27 status:** `CONTRACT_ONLY` for definitions and runs; `ARCHITECTURE_ONLY` for the target runtime.

Present:

- `contracts/v1/census-definition-create.schema.json`;
- `contracts/v1/census-run-create.schema.json`;
- contract validation tests;
- ADR-022;
- `docs/architecture/automatic-hospital-census-and-population-intelligence.md`;
- `docs/roadmap/clinical-intelligence-census-execution-plan.md`.

Not present in the audited PR #27 source tree:

- `src/census/*` runtime;
- census definition/snapshot/reconciliation migrations;
- durable census computation workers;
- immutable snapshot persistence;
- source watermarks/freshness/reconciliation API;
- operational, service, disease-cohort and workforce census read models.

**Important reusable base:** the existing bed-management repository already derives active bed allocation from persistent assignment state and has synthetic integration tests. Reuse this as the initial occupancy source adapter, but do not infer institutional ADT authority from the local bed ledger alone.

### 4.3 Workforce, communication, consultation, SBAR and transport

**Current audited PR #27 status:** `CONTRACT_ONLY` / `ARCHITECTURE_ONLY`.

Present:

- workforce assignment, secure-message, consultation, clinical handoff, handoff response and transport schemas;
- ADR-019 and ADR-023;
- `docs/architecture/interdisciplinary-workforce-and-care-coordination.md`;
- contract tests.

Not present as persistent Core runtime:

- workforce credential/role/shift/on-call tables and APIs;
- secure inbox/messaging service;
- specialty/on-call routing runtime;
- clinical SBAR payload and recipient acknowledgement runtime;
- porter dispatch and transport state machine.

Existing workflow task handoffs must remain semantically distinct from clinical transfer-of-care acknowledgements.

### 4.4 ASR, extraction and clinical summarization

**Current audited PR #27 status:** `ARCHITECTURE_ONLY` / `CONTRACT_ONLY`.

Present:

- supervised voice architecture and ADR-020;
- voice capture session and extraction candidate schemas;
- contract tests;
- media custody primitives.

Not present as operational runtime:

- a configured ASR engine;
- model registry/evaluation pipeline;
- clinical entity extraction and temporal/negation normalization;
- adjudicated benchmark;
- source-linked clinical summarization;
- prospective or shadow-mode clinical evaluation.

Do not enable real audio or PHI based on the presence of schemas or an encrypted storage adapter.

### 4.5 External interoperability adapters

**Current audited PR #27 status:** `ARCHITECTURE_ONLY` / `BLOCKED_BY_EXTERNAL_DEPENDENCY`.

Present:

- adapter architecture;
- versioned institution profile and FHIR capability probe;
- source-of-truth and compatibility documentation.

Not demonstrated:

- live HL7 v2 ADT integration;
- live FHIR partner adapter and conformance tests;
- IHE profile transaction implementation against a partner;
- DICOM/DICOMweb integration;
- LIS, RIS/PACS, pharmacy or external workforce connector.

A capability probe or profile definition is not a working hospital connector.

---

## 5. Parallel clinical-document branches — do not merge blindly

Two existing branches contain clinical document lifecycle attempts.

### 5.1 `feat/durable-clinical-documentation-lifecycle`

HEAD: `d852ac736a51d50ef2be14488732d27135b0c06b`.

Contains:

- `db/migrations/0015_durable_clinical_documentation.sql`;
- `src/clinical-documentation/clinical-document-repository.js`;
- `src/clinical-documentation/clinical-document-contract.js`;
- create/review/submit/sign/amend/revision contracts;
- `docs/engineering/clinical-documentation-lifecycle.md`;
- contract and PostgreSQL integration tests.

The design has useful properties: immutable revisions, canonical SHA-256, evidence manifest, revalidation of referenced task evidence, distinct author/reviewer, fail-closed signing port, amendments instead of overwriting signed versions, synthetic-only payloads.

**Recorded CI failure:** GitHub Actions run 50189657751 (run #539), job `test`, fails during `node scripts/migrate.js` before `npm test` or simulation execute. PostgreSQL reports:

`syntax error at or near "object"` in the clinical-document migration, at character 7145.

The migration is numbered 0015, which conflicts with current PR #27 migration 0015 (`explicit_workflow_task_handoffs`) and the later 0016–0018 sequence.

Further static inspection shows this is not an isolated typo. The 1,906-line migration contains duplicate `CREATE TABLE` blocks for `clinical.document_evidence`, `clinical.document_reviews` and `clinical.document_signatures`, duplicate `clinical.guard_document_update()` definitions, and a detached second fragment of the revision-table column list around lines 1061–1077. Fixing only the first parser error would expose further structural SQL errors. Treat this branch as a design/code source to mine, not as a migration that can be applied after a one-line correction.

**Git relationship:** comparison with PR #27 HEAD reports diverged histories, 29 commits ahead / 160 behind, common base `70ec74db05ef9c460adf292a242cd67c18298b28`.

### 5.2 `feat/clinical-document-lifecycle`

HEAD: `dd93a6bd43ea06b82e5258374f1c48d04098c619).

Contains:

- `db/migrations/0013_clinical_document_lifecycle.sql`;
- `src/clinical-record/clinical-document-repository.js`;
- encrypted clinical payload-store adapter;
- attestation provider port;
- corresponding schemas and unit tests.

The design has useful boundaries: payload storage is provider-separated, content is synthetic-only, source evidence is checked, and signing depends on an injected institution-approved verifier. Its documentation does not establish a legally valid digital-signature service or production credential/PKI integration.

**Recorded CI failure:** GitHub Actions run 50184141404 (run #414), job `test`, fails during `node scripts/migrate.js` before `npm test` or simulation execute. PostgreSQL reports:

`syntax error at or near "["` in `clinical_document_lifecycle.sql`, at character 6922.

The migration is numbered 0013, which collides with current PR #27 migration 0013 (`persisted_safety_policy_stage_advancement`) and later migrations.

Further static inspection shows repeated `CREATE TABLE clinical_record.reviews` and `clinical_record.attestations` statements and repeated definitions of `guard_document_update()`, `reject_immutable_record_mutation()` and `guard_review_insert()`. The first parser error is on an incomplete `payload_storage_provider` CHECK expression at approximately line 140; the migration also contains detached closing fragments. This is a second structurally corrupted candidate, not a safe fallback.

**Git relationship:** comparison with PR #27 HEAD reports diverged histories, 17 commits ahead / 224 behind, common base `f9f6107957eb19d73c360426334752828a22fe10`.

### 5.3 Required consolidation strategy

Do not merge either branch directly into PR #27.

1. Compare both document-lifecycle designs at domain, SQL, security and API levels.
2. Select a single canonical domain model; do not retain two competing `clinical.documents` implementations.
3. Rebase/port the selected design onto the current PR #27 head in a separate implementation branch.
4. Create a new migration after 0018 (candidate sequence 0019), preserving historical migration checksums and applied history.
5. Reconcile all allowlists: permission codes, command idempotency types, audit resource types, outbox aggregate types, inbox types, RLS policies and transaction authorization.
6. Correct the migration syntax error from the recorded CI log and add a regression fixture that fails on the malformed SQL construct.
7. Run the full migration chain on PostgreSQL 17 from an empty database and from the supported upgrade baseline.
8. Run integration tests with a non-owner runtime role and forced RLS.
9. Keep the attestation port fail-closed and synthetic-only until an institution selects and validates a real attestation provider.
10. Do not declare the lifecycle complete until create → revise → submit → independent review → authorized attestation → amend → retrieve history is tested end to end.

The older and newer branches contain materially different schemas and state vocabularies. The choice between them requires a deliberate ADR/update, not a line-by-line merge.

---

## 6. Capability status register

| Capability | Current status | Next proof needed |
|---|---|---|
| OIDC Core authorization | `VERIFIED_IMPLEMENTED` | Institutional IdP commissioning and security acceptance |
| PostgreSQL forced RLS | `VERIFIED_IMPLEMENTED` | Institution-specific threat/RLS review |
| Patient/encounter Core | `VERIFIED_IMPLEMENTED` | Source-of-truth / MPI integration |
| Bed management | `VERIFIED_IMPLEMENTED` | ADT/bed source reconciliation |
| Supervised synthetic intake | `VERIFIED_IMPLEMENTED` | Governed promotion workflow; PHI approval remains blocked |
| Identity reconciliation | `VERIFIED_IMPLEMENTED` | Real MPI policy and independent institutional adjudication |
| Outbox/inbox and task workflows | `VERIFIED_IMPLEMENTED` | Operational service owners and real delivery endpoints |
| Capture media custody | `IMPLEMENTED_WITH_LIMITATIONS` | Core wiring, media backup/restore and key recovery |
| On-prem lifecycle | `IMPLEMENTED_WITH_LIMITATIONS` | Full media/key restore, approved RTO/RPO, second-hospital drill |
| Synthetic hospital command center | `SIMULATED` | No claim of production authority |
| Clinical document API/repository on PR #27 | `CONTRACT_ONLY` | Port/reconcile existing branch implementation; DB migration and API integration green |
| Census definitions/runs on PR #27 | `CONTRACT_ONLY` | Persistent registry, run/snapshot schema, worker, reconciliation |
| Workforce roster/credentials | `CONTRACT_ONLY` | Institution-owned model and PostgreSQL APIs |
| Secure messaging/consult runtime | `CONTRACT_ONLY` | Durable message/consult state machines and acknowledgement |
| Clinical SBAR and porter dispatch | `ARCHITECTURE_ONLY` | Separate clinical handoff and transport runtime |
| ASR/clinical extraction | `ARCHITECTURE_ONLY` | Local model evaluation and reviewed candidate pipeline |
| HIS/ADT/LIS/RIS/PACS/pharmacy adapters | `BLOCKED_BY_EXTERNAL_DEPENDENCY` | Partner specifications, sandbox endpoints and conformance evidence |
| Real hospital clinical deployment | `BLOCKED_BY_EXTERNAL_DEPENDENCY` | Institutional authorization, clinical governance, privacy/legal approval and operational acceptance |

---

## 7. Priority dependencies and recommended sequence

### P0 — Repository and migration governance

- Keep PR #27 as the inspected architecture/reference head; do not base work on empty `main`.
- Decide the future integration/default branch only after owner-reviewed branch consolidation.
- Establish protection/rulesets for the eventual integration branch.
- Preserve migration immutability and create a migration manifest/checksum review for each new migration.

### P1 — Clinical document transaction core

- Reconcile the existing two document-lifecycle implementations.
- Port a single design onto the current PR #27 line.
- Add migration 0019 or the next confirmed available migration.
- Implement and verify durable create/revision/submit/review/sign/amend endpoints.
- Keep synthetic-only payload restriction and fail-closed attestation.
- Validate source-evidence lineage and exact revision hash binding.

### P2 — Persistent census engine

- Use bed-management as one known internal source, while explicitly separating local operational state from authoritative institutional ADT.
- Implement versioned definition registry, owner approval, inclusion/exclusion criteria and unit-of-count semantics.
- Implement event-driven projection, immutable snapshots, watermark/freshness metadata and reconciliation.
- Test duplicate, late, corrected and out-of-order events.
- Add role-scoped APIs and minimum-cell/export protections for cohort analytics.
- Keep epidemiological candidate extraction separate from professionally verified disease status.

### P3 — Workforce and closed-loop consultation

- Establish authoritative credential/assignment/shift registry.
- Implement secure message delivery and durable acknowledgement separately from consult acceptance.
- Implement explicit consult responses, requester ownership and escalation.
- Add clinical SBAR and porter transport as distinct bounded workflows.

### P4 — Interoperability and AI

- Build partner-specific adapters only after source authority and mapping agreements exist.
- Add ASR and clinical NLP only after provenance/document workflows and clinician-adjudicated evaluation are available.
- Begin with offline and shadow-mode drafts, never autonomous clinical actuation.

### P5 — Institutional pilot readiness

- Complete privacy/legal applicability mapping and institutional approvals.
- Complete media/key backup and recovery.
- Perform authorized independent security testing.
- Agree and test RTO/RPO.
- Conduct end-to-end workflow evaluation with synthetic data before any separately approved real-data pilot.
- Demonstrate installation/upgrade/recovery in a second environment.

---

## 8. Critical risks

1. **Default branch does not contain the product source.** This weakens repository discoverability and may mislead automated tooling.
2. **Unprotected branches.** An accidental push or direct modification can bypass intended review and release gates.
3. **Conflicting parallel implementations.** Clinical-document branches have different schemas, SQL and route logic; merging directly can produce overlapping tables, duplicate permissions and migration-history corruption.
4. **Migration sequence conflicts.** Existing candidate migrations 0013 and 0015 collide with migrations already in PR #27.
5. **Clinical AI and voice are not operationally validated.** Contracts do not establish safe ASR or generated documentation.
6. **External systems are not connected.** Architecture and capability probes do not constitute live ADT/LIS/RIS/PACS/pharmacy integration.
7. **Media recovery is incomplete.** PostgreSQL restore is not a full recovery solution for encrypted source media and associated keys.
8. **Institutional legal/clinical acceptance is absent.** A synthetic-only codebase cannot be represented as compliant, clinically validated or ready for patient care.
9. **CI history is mixed across the branch stack.** PR #27 is green at its inspected head, but PR #24 and PR #26 have failing workflows and the two parallel clinical-document attempts fail during migration.
10. **No independent security assessment is evidenced.** Active scans and internal regressions are not a substitute for an authorized independent penetration test.

---

## 9. Audit method and limitations

Inspected:

- repository metadata and default branch;
- branch refs and commit trees;
- PR #24, #26 and #27 metadata, descriptions and changed-file scope;
- PR #27 complete recursive file tree;
- selected migrations, domain repositories, integration code and engineering documentation;
- commit comparisons for the two parallel clinical-document branches;
- GitHub Actions workflow summaries, job steps and relevant failure logs.

Not executed in this audit:

- local clone/build;
- local `npm test`;
- local PostgreSQL migration run;
- manual UI/browser verification;
- external hospital connector conformance;
- external penetration test;
- clinical adjudication or usability study.

The repository clone could not be established in the audit execution environment, so local commands were not run. The recorded GitHub Actions results are reported as observed, not extrapolated into unrun tests.

---

## 9.1 Follow-up RLS design refinement for the clinical-document port

During PR #35 implementation, static review identified a potential reciprocal policy dependency: PR #27's workflow-instance SELECT policy references workflow tasks for handoff/SLA conditions. A clinical-document task policy that also queried workflow instances would introduce a reverse policy dependency.

The implementation branch was refined to avoid this pattern:

- Add `patient_id` and `encounter_id` to `workflow.tasks` as a derived security projection.
- Backfill the projection from authoritative `workflow.instances`.
- Derive values on task INSERT and on updates that attempt to change scope.
- Bind the task scope to its authoritative instance with a composite foreign key.
- Use the projection directly in the clinical-document completed-task SELECT policy.
- Preserve PR #27 handoff/SLA policies; do not DROP or replace them.
- Extend the PostgreSQL integration suite to check scope derivation, attempted tampering and clinical-document visibility of completed tasks.

Rationale is supported by PostgreSQL's RLS execution model: policy expressions run with the querying role's privileges; applicable permissive policies combine with OR; and BEFORE-row triggers execute before WITH CHECK validation. See PostgreSQL documentation: https://www.postgresql.org/docs/current/ddl-rowsecurity.html and https://www.postgresql.org/docs/current/sql-createpolicy.html.

This is an implementation refinement, not a verified CI result. The latest branch commit must pass the full migration and PostgreSQL integration suite before the RLS design is accepted.

## 10.1 Execution follow-up — clinical document runtime port

Following the baseline audit, an implementation branch was created from the audited PR #27 HEAD:

- **PR:** [#35 — durable clinical document lifecycle port](https://github.com/angelitous/Med_flow/pull/35)
- **Branch:** `feat/clinical-documentation-runtime-port-20261218`
- **New migration:** `0019_clinical_documentation_runtime.sql`
- **State:** Draft; not merged.
- **Safety:** synthetic-only; production attestation is not configured; no PHI is enabled.

The first CI pass established that the complete migration chain 0001–0019 applies successfully, but `npm test` exposed two issues: the initial revision trigger's SELECT FOR UPDATE was incompatible with the create-only permission, and replacing the workflow task-evidence SELECT policy broke workflow inserts that use RETURNING.

The implementation was corrected to:
- use a non-locking parent lookup for the initial revision inserted in the same transaction, while preserving locking for subsequent revisions;
- preserve the original workflow evidence SELECT policy from migration 0014 and add a distinct clinical-document read policy;
- add source evidence read access only within the existing patient/facility/purpose restrictions;
- test task evidence and source identity-decision reads under `clinical.document.read`.

The new branch head is being re-run through CI. The correction is not considered accepted until the latest commit's tests, security scans and adversarial workflows finish successfully.

This follow-up supersedes the earlier “next executable increment” status: the clinical-document runtime is now under implementation review in PR #35. The census runtime remains the next major product gap after the document lifecycle is validated.

## 10. Next executable engineering increment

**Title:** `feat/clinical-document-lifecycle-port-onto-pr27`

**Starting point:** current PR #27 HEAD `4b8f7d0168926342f51309b9c0e6e712f3d73a79`.

**Scope:** consolidate one existing clinical-document lifecycle design; resolve SQL failure; port as a new migration after 0018; wire routes and RLS; add PostgreSQL end-to-end tests; preserve synthetic-only and fail-closed signing boundaries.

**Acceptance criteria:**

- only one canonical clinical document model exists;
- all 18 existing migrations remain byte-for-byte unchanged;
- new migration applies from an empty PostgreSQL 17 database;
- supported upgrade path passes without renumbering historical migrations;
- routes require server-derived institutional authorization;
- revisions and evidence references are immutable/version-bound;
- reviewer is distinct from author;
- signature requires a trusted attestation provider and cannot be asserted by client input;
- amendments retain prior revision and signature history;
- idempotency, expected-version conflicts, audit and outbox are covered;
- unauthorized tenant/facility/purpose access is denied by database RLS and API checks;
- full CI is green;
- no PHI processing is enabled or claimed.

**Not included in this increment:** census runtime, ASR, live FHIR/HL7 connectors, real institutional signature provider or production activation.

---

**Release assessment:** MEDFLOW has a substantial synthetic/on-prem development Core and a green PR #27 architecture/contracts increment. It is not yet an operational hospital-wide clinical system. The immediate engineering bottleneck is to consolidate and validate the durable clinical document runtime without corrupting the current migration history; the next major functional gap after that is the persistent census engine.


---

## 11. HSAR-0 — Hospital Service Architecture Reconciliation

**Audit date:** 2026-12-18 (America/Mexico_City)  
**Code reference:** PR #27 current development line, `feat/clinical-intelligence-census-governance-current-20261219`, HEAD `4b8f7d0168926342f51309b9c0e6e712f3d73a79`.  
**Purpose:** determine which hospital capabilities have a reusable implementation, which are design-only, and where HSAR must integrate without creating duplicate ownership.

### 11.1 Executive finding

The repository already contains a substantial **institutional Core**, but not a complete service-by-service hospital operating system. The strongest implemented areas are institutional identity/authorization, tenant and facility isolation, patient/encounter administration, bed assignment, supervised intake, identity reconciliation, durable task/workflow execution, event delivery, institution-profile governance and limited media custody.

The service catalogue itself is not yet a persisted domain. HSAR exists as an architecture/contract proposal in PR #31, not as an active runtime. The current implementation has pieces from which to construct it, but it does not yet provide a normalized registry of hospital services, capabilities, accountable owners, workflow relationships and data-element authority.

The correct next step is **reconciliation and reuse**, not starting one new code module for every department.

### 11.2 Existing institutional structures — reuse, do not duplicate

| Existing asset | Verified location | What it already owns | HSAR treatment |
|---|---|---|---|
| Organization and tenancy | `db/migrations/0001_organization_identity.sql` | Tenant, facility, identity principals, memberships, role bindings and grants | Reference existing institution/facility identifiers; do not create a competing institution/facility master |
| Institution profile registry | `db/migrations/0017_institution_profile_registry.sql`; `src/institutional-bootstrap/profile-registry-repository.js` | Versioned facility-scoped JSON configuration, immutable revisions, independent approval, activation and transition history | Reuse for deployment/institution configuration; extend by explicit contract only if needed, but do not equate a profile with a service catalogue |
| Institution profile schema | `contracts/institutional-bootstrap/v1/institution-profile.schema.json`; `src/institutional-bootstrap/profile.js` | Institution metadata, facilities, nested departments, integration declarations, requested product modules and integration policy | Use as an input/configuration source. Its nested departments and requested_modules are not a normalized service/capability graph and do not establish activation or operational authority |
| Identity and authorization | `src/infrastructure/identity/*`; `src/http/core-v1-router.js`; migrations 0001–0003 | OIDC verification and server-resolved actor, tenant, facility, purpose, role and permission context | Reuse; service membership/role relationships must resolve through this domain |
| Patient and encounter | `src/patient-administration/repository.js`; migrations 0002 and 0005 | Opaque patient reference, encounter creation/list/update and encounter lifecycle | Reuse as patient/encounter authority inside MEDFLOW; external MPI/HIS authority remains institution-specific |
| Bed and patient flow foundation | `src/patient-administration/bed-management-repository.js`; migration 0006 | Persisted bed state and versioned assignment operations | Reuse for an initial local occupancy projection; do not assume it is the hospital's authoritative ADT/bed ledger |
| Intake and identity reconciliation | `src/intake/*`, `src/patient-administration/identity-reconciliation-repository.js`; migrations 0007, 0010–0011 | Supervised synthetic candidate intake, provenance, tokenized matching and human adjudication | Reuse capture, provenance and adjudication gates; no automatic identity merge or real-PHI activation |
| Workflow/task orchestration | `src/workflow/workflow-repository.js`, `workflow-sla-worker.js`, `evidence-resolver.js`; migrations 0012–0016 | Durable workflow instances, tasks, claims, transitions, evidence, safety stage gates, handoffs and SLA execution | Reuse as the cross-service orchestration engine; define service-specific workflow contracts instead of a new scheduler per department |
| Event delivery | `src/integration/domain-events.js`, `outbox-relay.js`, `inbox-consumer.js`; migration 0004 | Transactional outbox/inbox and idempotent event processing | Reuse for cross-domain and integration reactions |
| Safety and automation policy | `src/clinical-pathways/*`, `src/automation/policy-engine.js` | Versioned safety hooks, governed pathway transitions and bounded automation decisions | Reuse as policy/evaluation infrastructure; it is not authentication, professional attestation or independent clinical decision authority |
| Capture/media custody | `src/capture-media/*`, `src/infrastructure/storage/*`, migrations 0008–0009 | Media manifest, encryption adapter, scanner port, quarantine/approval and reconciliation primitives | Reuse only within current synthetic/development boundary; Core HTTP wiring, production key custody and full media recovery remain incomplete |
| On-prem commissioning | `deployment/*`, `scripts/*`, `src/commissioning/*`, `docs/runbooks/*` | Compose/install/upgrade/rollback, preflight, backup/restore scripts and configuration checks | Reuse as deployment plane; successful scripts do not prove complete institutional commissioning or second-hospital acceptance |
| Synthetic hospital | `src/synthetic-hospital/*`, `public/synthetic-hospital.*`, `simulation/core/*` | Synthetic operational model, UI, state transitions and scenario simulation | Reuse for deterministic workflow/capacity testing only; it is not a live hospital source of truth |

**Specific modeling constraint:** migration 0001 has `organization.tenants` and `organization.facilities`; it does not establish a full relational service catalogue. The institution profile represents facilities and departments inside versioned JSON. HSAR must therefore reference existing tenant/facility and organization concepts, then add only the missing service/capability graph. It must not duplicate tenant, facility, identity, department or profile ownership.

### 11.3 Capability inventory by implementation state

| Hospital capability family | Current state on PR #27 code line | Reuse / gap |
|---|---|---|
| Institutional IAM, roles, facility/purpose scope | **Implemented with commissioning limits** | Reuse OIDC, authorization context, RLS and permission grants; production IdP onboarding and clinical attestation remain open |
| Patient administration / ADT core | **Implemented as a bounded vertical slice** | Reuse patient/encounter repositories; partner HIS/ADT mapping, real MPI and institution authority are not established |
| Bed management / local occupancy | **Implemented as a bounded vertical slice** | Reuse bed ledger; add partner reconciliation before claiming institutional occupancy truth |
| Workflow, task ownership, handoffs and SLA | **Implemented as a bounded runtime** | Reuse; clinical SBAR transfer-of-care and transport semantics are not the same as generic task handoff |
| Intake and source evidence | **Implemented with synthetic-only limits** | Reuse provenance and review states; promotion to production clinical record is not implemented |
| Clinical document lifecycle/evolution | **Contract and architecture only on PR #27** | Existing separate attempts are structurally broken and migration-conflicted; consolidate one design before implementation |
| Automatic census and population intelligence | **Contract and architecture only** | No `src/census/*`, census migrations, persistent snapshot worker, watermark/reconciliation API or four-family read projections in PR #27 |
| Workforce directory, credentials, shifts and coverage | **Contract/architecture only** | No persistent workforce aggregate/API on PR #27; do not equate a shift assignment with verified credential or presence |
| Secure messaging and consultation routing | **Contract/architecture only** | No persistent message inbox, delivery receipt, acknowledgement or specialist routing runtime |
| Clinical SBAR and patient transport | **Architecture/contract only** | Separate workflows required; generic task handoff cannot stand in for accepted clinical transfer of responsibility |
| Laboratory, imaging, pathology and transfusion | **External integration architecture only** | No live LIS/RIS/PACS/DICOM/partner diagnostic adapter or result-acknowledgement integration |
| Pharmacy and medication workflow | **Requested module/configuration and architecture only** | No production medication reconciliation, dispensing, compounding, stock or prescribing integration runtime |
| Operating room and procedures | **Architecture/product target only** | No persistent surgical schedule, case lifecycle, room/equipment constraints or perioperative handoff runtime |
| Supply chain, finance, procurement, HR/payroll | **Domain-catalog/product target only** | No corresponding persistent operational bounded contexts in the audited PR #27 source tree |
| Facilities and biomedical maintenance | **Domain-catalog/product target only** | No asset/work-order/maintenance runtime in the audited source tree |
| Epidemiology, infection prevention and quality intelligence | **Selected policy/census contracts only** | No complete surveillance, incident, cohort or governed quality-measure runtime |
| Research, teaching and education operations | **Product/domain target only** | No persistent research/ethics/teaching administration runtime |
| Interoperability | **Bootstrap/probe and architecture only** | No verified live partner HL7 v2, FHIR, DICOMweb, LIS, RIS/PACS, pharmacy or ERP connector |
| ASR and clinical language extraction | **Contract/architecture only on PR #27** | No configured ASR inference runtime, clinical extraction service, adjudicated benchmark or clinical evaluation |
| Service/capability registry (HSAR) | **Architecture/contract proposal in PR #31 only** | No registry migration, repository, application API, authorization policy, graph validator or institution setup UI |

The target `docs/architecture/domain-catalog.yaml` lists intended contexts such as `clinical_documentation`, `census_operations`, `finance_resources` and `research_workspace`. That catalogue is a product/architecture declaration, not evidence that those contexts already have migrations, repositories, APIs, workers or runtime behavior.

### 11.4 HSAR proposal status and technical correction

PR #31 (`feat/hospital-service-architecture-registry-20261218`) currently adds:
- HSAR architecture and hospital taxonomy;
- ADR-024;
- a ServiceDefinition JSON Schema;
- positive/negative contract tests;
- README links.

It does **not** add persistent HSAR tables, service/capability repositories, APIs, graph integrity validation, a service registry screen or integration into the existing institution setup workflow. Treat PR #31 as a proposal, not a deployed registry.

PR #31 is based on the older branch `feat/clinical-intelligence-census-governance-20261218`, whereas PR #27's current head is `feat/clinical-intelligence-census-governance-current-20261219`. This stale base is consequential: PR #31's observed test run failed not only its new HSAR tests but also existing strict JSON Schema contract tests from the older base. Its own HSAR test initially compiled one schema ID repeatedly in a shared AJV instance; that defect was corrected in a subsequent PR #31 commit, but the corrected commit still requires fresh CI. The PR's observed code-quality job also failed, and its bounded synthetic load test exceeded the `http_req_failed` threshold (33.33% failed requests in that run). Security and secret-protection workflows passed. **Do not mark PR #31 green or mergeable from the earlier status alone; rerun all checks on the corrected head and re-evaluate the base.**

### 11.5 Integration and branch-stack risks

The active migration sequence on PR #27 ends at **0018**:
`0001` organization/identity; `0002` patient administration; `0003` RLS; `0004` outbox/inbox; `0005` encounter lifecycle; `0006` bed management; `0007` supervised intake; `0008–0009` media custody/operations; `0010–0011` identity reconciliation; `0012–0016` durable workflow, safety, evidence, handoffs and SLA; `0017` institution profile registry; `0018` commissioning permission.

Parallel proposals now compete for the next migration number:
- PR #28 proposes `0019_internal_resolution_case_registry.sql`. Its recorded migration/test workflow fails at PostgreSQL syntax near `medflow` (character 9243), before unit tests run.
- Earlier parallel clinical-document branches use migrations `0013` and `0015`, which collide with already occupied migration numbers and contain additional malformed/duplicated SQL. Neither is safe to merge.
- PR #31 currently has no migration, but any later persistent HSAR implementation must join the same ordered migration plan.

**Required rule:** keep migrations 0001–0018 immutable. Maintain one integration-owned migration ledger. Only assign 0019 after deciding whether PR #28 is accepted and repaired; if it is accepted first, a consolidated clinical-document lifecycle must take the next verified number (for example 0020). If PR #28 is deferred, the number remains unassigned until a reviewed change is selected. Do not let two feature branches independently claim the same migration sequence.

### 11.6 Updated HSAR-0 gap register

| Priority | Finding | Required action | Blocking condition |
|---|---|---|---|
| P0 | Default `main` has no product source and branch governance is weak | Select a reviewed integration branch after PR-stack reconciliation; protect the eventual default branch; retain current history | No production release from an empty/unprotected default branch |
| P0 | Several stacked Draft PRs are not a single integrated product; CI is mixed | Establish dependency/merge order; require a green current-head check matrix; reconcile PR #24/#27/#28/#31/#32/#34 | No integration based only on branch names or stale green results |
| P0 | Migration-number collision risk at 0019 and historic 0013/0015 attempts | Create a single migration ledger and immutable checksum policy; repair or defer PR #28 before allocating the next number | No parallel allocation or renumbering of applied migrations |
| P1 | Institution profiles contain nested facility/department configuration but no normalized service/capability ownership graph | Make HSAR reference organization/facility/profile IDs; define stable service/capability IDs and typed graph edges; do not duplicate organizational authority | No HSAR persistence until ownership and migration model are approved |
| P1 | Clinical document runtime is absent on PR #27, while two broken implementations exist elsewhere | Select one canonical lifecycle; port onto current PR #27 line after migration ledger decision; preserve synthetic-only/fail-closed attestation | No second document repository and no direct merge of malformed candidate migrations |
| P1 | Census runtime is absent despite definitions/contracts | Reuse bed management as one input adapter; implement versioned definitions, four distinct census families, immutable snapshots, source watermarks, reconciliation and privacy controls | No census claim from note mentions or a single generic patient counter |
| P2 | Workforce/consult/messaging/SBAR/transport runtimes absent | Build from existing identity, workforce contracts and Workflow engine; keep receipt, acceptance and transfer-of-care separate | No real routing until role/credential and service ownership are verified |
| P2 | Diagnostics, medication, OR, finance, supply and facilities domains absent | Implement only after each partner/source authority, operational owner and data model are specified | No generic write-back or invented partner authority |
| P2 | HSAR PR currently proposal-only and not green | Fix/verify test suite, retarget/reconcile against current PR #27 base, then implement repository/API/persistence with ownership tests | No service activation from schema presence |
| P3 | External adapters and AI/ASR lack live validation | Partner conformance suites; local/shadow inference; clinician-adjudicated benchmark; documented degraded modes | No PHI or automated clinical action before formal gates |
| P3 | Media/key recovery, production provisioning, independent security and second-site acceptance incomplete | Complete institutional commissioning, restore drills, threat assessment and second-site deployment | No production patient data or claim of production readiness |

### 11.7 Recommended reuse-first implementation sequence

1. **Repository/PR reconciliation:** treat PR #27 current HEAD as the working reference, not `main`; resolve PR #24 and PR #28 dependencies; record PR #31's stale base and corrected-test status; preserve draft state until required checks pass.
2. **Canonical organization and service model:** reuse `organization.tenants`, `organization.facilities`, current institution profiles, OIDC role bindings and workflow references. Add a normalized service/capability registry only for concepts not already owned; version every definition and relationship.
3. **Clinical document transaction core:** consolidate one pre-existing implementation, allocate a migration number from the integration ledger, and complete source-linked revision/review/attestation tests.
4. **Persistent census engine:** consume existing ADT/bed/workflow events; build operational, service/care-team, disease cohort and capacity/workforce projections separately; preserve as-of snapshots, provenance and freshness.
5. **Workforce and closed-loop care coordination:** create institution-owned workforce/credential/assignment state and distinct secure messages, consultation response, SBAR transfer and transport workflows.
6. **Service-by-service domains and partner adapters:** add diagnostics, pharmacy, procedure, supply/finance and facilities only after service owners, external authority and conformance evidence exist.
7. **Institutional commissioning:** complete legal/privacy, clinical safety, security, backup/restore, RTO/RPO and second-site acceptance.

### 11.8 Audit limits and evidence interpretation

This addendum is a remote GitHub tree, source, migration, PR and Actions inspection. It does not claim a fresh local clone or execution of the repository on this audit host. PR #27's green Actions runs and the failures recorded for other PR heads are commit-specific; each changed head needs its own current checks. A passing schema test is not proof of clinical correctness, and a passing synthetic test is not evidence of partner interoperability or live-hospital readiness. No local hospital service catalogue, staffing roster, service-level target or legal authorization is inferred from the generic taxonomy.
