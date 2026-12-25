# MEDFLOW — Clinical contract and mobile-first audit

- **Audit date:** 2026-12-25
- **Repository:** `angelitous/Med_flow`
- **Audited integration base:** `integration/medflow-platform-train-20261223`
- **Audited base commit:** `78bcf24ac8c7b0d16e6771f8e531efa29bd0afc4`
- **Main snapshot:** `890a4ae118d10ae306ed5b0057cc3a8b0f9c9bf5`
- **New isolated branch:** `integration/clinical-contract-mobile-first-20261225`
- **Status:** repository audit completed; architecture direction proposed; runtime/mobile implementation not yet complete.

## 1. Executive finding

MEDFLOW does not need a replacement clinical data model. The current integration branch already contains a substantial contract-first modular platform, but it does **not** yet contain an integrated mobile clinical-documentation runtime or an implemented offline mobile client.

The next safe increment is to connect the existing capture/evidence/clinical-evolution contracts to a durable clinical-document lifecycle and then project that workflow into mobile clients. A second, competing EHR persistence model or an ungoverned global template catalogue would create unnecessary duplication.

Do not merge the historical clinical-documentation runtime PR as-is. It is a useful source of design and code, but the PR's CI has a reproducible SQL migration failure and its migration history conflicts with the current platform train.

## 2. Repository evidence

### 2.1 Existing components found on the integration base

| Area | Existing evidence | Interpretation |
|---|---|---|
| Contract validation | `contracts/v1/`, `contracts/v2/`, `src/contracts/v1.js` | Versioned JSON schemas exist; the UI is a projection of domain/API contracts. |
| Clinical evolution capture | `contracts/v1/clinical-evolution-draft-create.schema.json` | Draft context already carries `template_ref`, `template_version`, `policy_ref`, capture mode, sections and source references. |
| Voice extraction | `contracts/v1/voice-extraction-candidate.schema.json` | Extraction candidates explicitly require human approval and preserve model/source metadata. |
| Clinical document shape | `contracts/v1/clinical-document.schema.json` | A document contract exists, but this alone does not provide durable create/revise/review/sign endpoints. |
| Capture provenance | `src/capture-media/`, `src/intake/` and capture schemas | Capture and evidence custody are established domains; retain source evidence rather than overwrite it with AI text. |
| Pathway/safety checks | `src/clinical-pathways/catalog.js`, `src/clinical-pathways/engine.js`, migration `0013` | Versioned, institution-approved safety policies and stage checks exist. Default hook policies are templates, not institutional approvals. |
| Institutional pathway example | `pathways/v1/patient-journey-core.yaml` | Its status is `proposed` and it requires clinical governance; it is not a production gold standard. |
| Interoperability | `src/integration/partner-adapters/fhir-r4-encounter.js`, HL7 v2 ADT adapter and partner sandbox | FHIR R4 is already represented as an adapter, not the internal source of truth. |
| Identity and authorization | `src/infrastructure/identity/resolve-authorization-context.js`, transaction-scoped RLS | Server-resolved tenant, facility, purpose, role and permission scopes are established. |
| Durable integration | `src/integration/domain-events.js`, `src/integration/inbox-consumer.js`, outbox/inbox migrations | Domain events are versioned, scoped, idempotent and designed for at-least-once delivery. |
| Clinical learning/outcomes | `src/clinical-intelligence/`, migration `0046` | Clinical intelligence has separate evidence and governance persistence; it must not be reused as a note-template registry. |

### 2.2 Existing contract semantics to preserve

The clinical-evolution draft schema already distinguishes sections such as `present`, `unknown`, `not_assessed`, `not_applicable`, `patient_declined`, `unavailable` and `needs_clarification`. A present fact requires evidence references; missing/unknown states require an exception reason. Preserve these distinctions.

The architecture standard also distinguishes absent, unknown, not assessed, not documented, not applicable, uncertain and conflicting information. It prohibits silent overwrites, stale writes and AI-created clinical facts. These are binding design constraints for the new client and API.

### 2.3 Gaps confirmed on the audited branch

- No `src/clinical-documentation/` runtime module was present.
- No installed Android/iOS application project was present.
- No `manifest.json`, service worker, offline cache, mobile secure-store adapter or mobile synchronization queue was present in the audited tree.
- No complete, persisted clinical-document template/contract registry was identified. The existing `template_ref` and `policy_ref` fields are references in a draft schema, not proof that a governed resolver and versioned template catalogue exist.
- `workflow.safety_policy_versions` governs workflow safety hooks and stage transitions. It must not be repurposed as a clinical-note template registry.
- The current clinical-pathway catalogue is not a substitute for context-specific documentation contracts.
- A mobile client cannot be treated as complete merely by making desktop pages responsive; durable note APIs, device authorization, offline custody, and conflict handling are separate requirements.

## 3. Historical clinical-documentation PR assessment

PR #35 (`feat/clinical-documentation-runtime-port-20261218`) is a useful reference implementation for document revisions, evidence manifests, independent review, signatures and amendments. It must **not** be merged into the current platform branch without a selective port.

Verified issues:

1. Its branch is based on a different historical line and is diverged from the current integration branch.
2. Its migration is named `0019_clinical_documentation_runtime.sql`, while the current platform branch already uses migration `0019_piset_aggregate_intelligence.sql` and has migrations through `0050_consumer_facility_scoping.sql`. A direct merge creates a duplicate migration prefix and is rejected by the migration registry.
3. The PR's PostgreSQL integration tests failed in CI on 2026-12-19 during migration application with `ERROR: column t.patient_id does not exist`. The migration's task-evidence RLS policies reference `workflow.tasks.patient_id` before the later section adds/backfills that column. This is an ordering defect in the migration, not a harmless test fixture failure.
4. Its permission, command, audit-resource and aggregate allowlists predate the current platform migrations. Copying them verbatim would remove later workforce, PISET and clinical-intelligence entries from shared constraints.
5. Its runtime accepts a deliberately narrow, synthetic-only document shape. It does not yet connect the complete clinical-evolution capture contract, context-selected versioned templates, AI candidate provenance and mobile synchronization into one workflow.

**Decision:** port the document lifecycle only after migration ordering, current allowlists, event catalog, RLS, workflow-task patient scope, and the current authorization/router interfaces have been reconciled. Do not cherry-pick/merge PR #35 wholesale.

## 4. Architecture decision proposed

### 4.1 Preserve the internal MEDFLOW domain model

Keep the current MEDFLOW modular monolith and its PostgreSQL domain schemas as the internal source of truth. Retain the existing JSON Schema contracts, domain repositories, provenance and audit model.

Do not migrate all internal persistence to FHIR or openEHR as part of the mobile increment.

### 4.2 Use standards at the boundaries where they add concrete value

- **FHIR R4 4.0.1:** continue from the existing FHIR R4 adapter surface for exchange and partner integration. Keep profile/version negotiation explicit.
- **FHIR Questionnaire / QuestionnaireResponse and SDC 4.0.0:** evaluate for the interoperable representation of structured and adaptive forms. SDC 4.0.0 is an HL7 Trial-use implementation guide based on FHIR R4; it is a useful adapter contract, not a substitute for MEDFLOW's full clinical-document lifecycle or institutional approval.
- **SMART App Launch 2.2.0:** use its OAuth 2.0 authorization patterns only where MEDFLOW must launch or authorize a separate FHIR-based app. MEDFLOW's existing OIDC/RBAC/session model remains authoritative for its own native client.
- **openEHR Archetype Model:** keep under evaluation as a formal archetype/template authoring and validation option. The released AM baseline is 2.3.0; newer component versions shown as development must not be treated as stable. A future adapter may consume archetypes/templates from institutions that already govern them, but MEDFLOW should not create a second clinical source of truth in this increment.
- **CQL / FHIRPath:** evaluate only for rules that have a concrete computable guideline or FHIR profile use case. Existing institutional deterministic policies remain the rule executor for the current workflows; do not embed all rules in prompts or add a second rules engine without a tested need.
- **Provenance / AuditEvent:** preserve the separation between clinical data lineage and security/audit events. They solve related but different requirements.

### 4.3 Clinical contract governance

Before any clinical rule can block documentation or alter a workflow, classify its source as one of:

1. Mexican law/regulation.
2. Institution-approved policy.
3. Specialty guideline or consensus recommendation.
4. Local quality recommendation.
5. AI-generated suggestion.

Each rule must state its jurisdiction, issuing authority, target population, clinical setting, source/version, effective/review dates, recommendation strength/certainty where applicable, approval status, applicability predicate, severity and override/acknowledgement policy.

A global guideline is not automatically a hospital mandate. A hospital's approved minimum is not necessarily the full scope of clinically useful documentation. The interface must allow additional relevant information without silently converting optional recommendations into mandatory fields.

### 4.4 Mobile decision

The first mobile increment must reuse the existing MEDFLOW APIs and contract semantics; it must not fork the domain model.

The mobile implementation is **not yet selected**. Run a bounded proof-of-concept comparing:
- Responsive web/PWA projection for the existing public client.
- Capacitor-style native shell reusing the current web UI and native secure-storage/device APIs.
- React Native or Flutter only if reuse or performance requirements cannot be met by the first two options.

No offline PHI storage should be enabled until the mobile threat model, key lifecycle, device revocation, remote wipe/expiry, backup behavior, local cache, concurrency and synchronization behavior are tested. A service worker may cache static application assets, but must not cache authenticated clinical responses or patient content. Any offline clinical draft must be encrypted with keys anchored in the platform secure store and must reconcile via idempotent, version-checked server commands; never use last-write-wins for clinical records.

## 5. Target integration flow

`Mobile/Desktop capture → existing MEDFLOW API → source evidence custody → clinical-evolution candidate → contract/context resolver → deterministic validation → AI candidate review → clinician review → durable clinical document revision → Provenance/audit/outbox → optional FHIR R4 projection`

Rules:
- The original dictated/typed/imported source remains preserved according to retention and consent policy.
- AI output remains a candidate until an authorized professional accepts/corrects it.
- A missing value is never auto-converted to a negative.
- Context selection uses patient, encounter, institution/facility, service, document type, practitioner role and applicable clinical context.
- The contract resolver must return an approved, effective version or an explicit no-match/block/review result; it must never silently fall back to the newest unapproved template.
- Every validation result records the contract/policy version and evidence used.
- Signed documents are amended append-only; never overwrite a signed revision.

## 6. Implementation sequence and gates

### Increment 1 — safe clinical document lifecycle port
- Port the historical lifecycle module selectively to the current integration base.
- Allocate the next migration prefix after `0050`; do not edit applied migrations.
- Fix the workflow-task patient/encounter materialization order before any policy references those fields.
- Preserve every current permission, command, audit and aggregate allowlist entry.
- Reconcile the event catalog and outbox/inbox/consumer RLS as additive changes.
- Extend the document revision to retain clinical-evolution contract references, template/policy version references and source-evidence manifest hashes.
- Run migration + PostgreSQL integration tests on the current base before expanding scope.

### Increment 2 — real contract resolver and adaptive capture
- Define the versioned document-policy registry only after confirming no existing persisted owner exists.
- Resolve existing `template_ref`/`template_version`/`policy_ref` against approved and effective records.
- Implement context-based selection and field applicability.
- Test unknown/not assessed/not applicable/declined/unavailable semantics and free-text extension capture.
- Use FHIR SDC Questionnaire/QuestionnaireResponse as an adapter, not as a second clinical truth.

### Increment 3 — mobile-first capture
- Add responsive mobile capture surface against the same API.
- Add voice/text/structured capture modes and preserve source media provenance.
- Prove authentication, session expiry, least privilege and supervisor review on phones.
- Introduce offline draft persistence only after the secure key-store and synchronization threat model passes on both Android and iOS.

### Increment 4 — interoperability and clinical evidence
- Add profile-specific FHIR R4 mapping and conformance fixtures.
- Add optional openEHR archetype/template import/export only if an institution requires it.
- Add terminology service versions and evidence source governance.
- Do not publish a clinical rule as institutional gold standard without authorized review.

### Release gates
- Full migration chain from an empty PostgreSQL 17 database passes.
- Existing regression tests and integration checks pass.
- Multi-tenant/facility RLS and patient access-scope tests pass.
- Document review cannot be self-approved where policy forbids it.
- Signatures fail closed without a configured attestation provider.
- Offline interruption/concurrent-edit tests preserve every revision.
- AI cannot persist facts as established clinical data without human review.
- No real-patient workflow is enabled until institutional, legal, safety and security approvals are complete.

## 7. External primary sources checked

- HL7 SDC 4.0.0 publication history: https://hl7.org/fhir/uv/sdc/history.html
- HL7 SDC 4.0.0 introduction: https://www.hl7.org/fhir/uv/sdc/en/intro.html
- HL7 SMART App Launch 2.2.0: https://hl7.org/fhir/smart-app-launch/
- openEHR specification releases: https://specifications.openehr.org/releases/
- openEHR Archetype Model overview: https://specifications.openehr.org/releases/AM/latest/Overview.html
- OWASP MASVS: https://mas.owasp.org/MASVS/
- NIST SP 800-124 Rev. 2: https://csrc.nist.gov/pubs/sp/800/124/r2/final
- NOM-004-SSA3-2012 current status: https://platiica.economia.gob.mx/normalizacion/NOM-004-SSA3-2012/
- NOM-024-SSA3-2012 current status: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/

The two NOM pages report the standards as vigente at audit time. This report is an engineering assessment, not a legal conformity opinion.

## 8. Completion status — implementation update 2026-12-25

The initial read-only audit was followed by a synthetic-only backend integration on PR #108.

| Work item | Status |
|---|---|
| Repository and contract inventory | **VERIFIED** |
| Existing flow and architectural gaps | **VERIFIED** |
| Historical PR #35 migration-order and compatibility defects | **VERIFIED from source/CI logs** |
| FHIR R4 / SDC / SMART / openEHR compatibility research | **RESEARCHED** |
| ADR-058 architecture direction | **PROPOSED** |
| Synthetic clinical-document create/read/revise/submit/review/sign/amend lifecycle | **IMPLEMENTED on branch** |
| Forward migration 0051 and current permission/event registries | **IMPLEMENTED on branch** |
| Core API routes, authz and domain event integration | **IMPLEMENTED on branch** |
| Clinical-evolution v1 schema validation via AJV | **IMPLEMENTED on branch** |
| Full clinical-evolution snapshot, template/policy references and section states retained inside content-hashed revision | **IMPLEMENTED on branch** |
| Patient, encounter and encounter-version binding | **IMPLEMENTED on branch** |
| Canonical external evidence validation and manifest revalidation | **IMPLEMENTED on branch** |
| PostgreSQL 17 clean migration for institutional and synthetic-demo databases | **PASS in current GitHub CI run** |
| Container build/smoke test and static quality checks | **PASS in current GitHub CI run** |
| Full `npm test` suite | **IN PROGRESS at audit update** |
| Remaining full simulation/stress steps | **PENDING current CI** |
| First-class clinician-authored manual text provenance source | **NOT IMPLEMENTED** |
| Direct integration of voice-extraction-candidate runtime | **NOT IMPLEMENTED** |
| Approved/effective context-based template and policy resolver | **NOT IMPLEMENTED** |
| Installed Android/iOS client | **NOT IMPLEMENTED** |
| Encrypted offline drafts, key lifecycle, device revocation and conflict reconciliation | **NOT IMPLEMENTED** |
| Verified institutional attestation provider | **NOT CONFIGURED; signing fails closed** |
| Real-patient clinical validation or production activation | **NOT PERFORMED / NOT AUTHORIZED** |

### What the implemented adapter does

`src/clinical-documentation/clinical-evolution-contract.js` validates incoming data against the repository's actual `contracts/v1/clinical-evolution-draft-create.schema.json` using AJV 2020 and `ajv-formats`. It preserves the complete snapshot, including `template_ref`, `template_version`, `policy_ref`, `input_modes`, `source_refs`, section states and exception reason codes. It checks patient, encounter and `expected_encounter_version` against the server-authorized encounter.

The snapshot is stored inside `clinical.document_revisions.content`, which is protected by the revision content hash. The system explicitly sets `template_policy_resolution: "unresolved"`: retaining template/policy identifiers is not proof that they correspond to an institution-approved and currently effective contract.

The current validator still requires canonical evidence references for a section in state `present`. Generic `source_refs` are retained as provenance and are not upgraded to verified clinical evidence. Existing resolver types include reviewed capture media, human-reviewed intake candidates and independently reviewed identity decisions. A plain typed sentence cannot yet mint a valid evidence reference. This is a real product gap and must be solved by a dedicated clinician-authored capture-provenance source, separately classified as an authored assertion rather than independently verified clinical evidence.

### Current scope and safety limitations

The document lifecycle remains synthetic-only. This branch does not enable real-patient documentation. It does not yet deliver mobile UI, voice candidate persistence, an approved/effective template registry, or offline synchronization. The current signature path requires a configured attestation verifier and fails closed otherwise.

The latest successful CI steps include clean PostgreSQL 17 migration for institutional and synthetic demo databases, container build/smoke checks, npm audit, JS parsing, module-integration readiness and static code-quality checks. The full npm test and subsequent simulation/stress steps must be checked on the current PR head before declaring the implementation fully green.

