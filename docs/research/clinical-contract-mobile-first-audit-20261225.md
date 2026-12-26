# MEDFLOW — Clinical contract and mobile-first audit

- **Audit date:** 2026-12-25
- **Repository:** `angelitous/Med_flow`
- **Audited integration base:** `integration/medflow-platform-train-20261223`
- **Audited base commit:** `78bcf24ac8c7b0d16e6771f8e531efa29bd0afc4`
- **Main snapshot:** `890a4ae118d10ae306ed5b0057cc3a8b0f9c9bf5`
- **Work branch:** `integration/clinical-contract-mobile-first-20261225` (reconciled with the current integration base; 47 ahead, 0 behind)
- **Status as of 2026-12-26:** audit and ADR completed; synthetic-only clinical-documentation runtime, v1/v2 clinical-evolution adapter, append-only authored-source provenance, and online installable PWA implemented on PR #108; latest GitHub CI passed.

## 1. Executive finding

MEDFLOW does not need a replacement clinical data model. The audited base snapshot did not contain an integrated clinical-documentation runtime or mobile capture client. This PR subsequently adds a synthetic-only document lifecycle and an online installable PWA; it does not add offline clinical storage or native Android/iOS packages.

The first implementation increment now connects the clinical-evolution v1/v2 contracts to a durable document lifecycle and projects the workflow into an online PWA. The next safe increments are governed template/policy resolution, supervised voice-candidate integration, and device-security work before any offline capability. A second, competing EHR persistence model or an ungoverned global template catalogue would create unnecessary duplication.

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

## 8. Completion status — verified 2026-12-26

The initial repository audit was followed by implementation on PR #108 and a forward merge with the current integration base.

### 8.1 Implemented on the branch

| Work item | Status |
|---|---|
| Repository and contract inventory | **VERIFIED** |
| Historical PR #35 migration-order and compatibility defects | **VERIFIED; wholesale merge rejected** |
| FHIR R4 / SDC / SMART / openEHR compatibility research | **RESEARCHED** |
| ADR-058 architecture decision proposal | **DOCUMENTED** |
| Synthetic-only clinical-document create/read/revise/submit/review/sign/amend lifecycle | **IMPLEMENTED** |
| Forward migration 0051; current permission, audit and event registries | **IMPLEMENTED** |
| Append-only authored-source provenance migration 0052 | **IMPLEMENTED** |
| Core API routes and authz/event integration | **IMPLEMENTED** |
| Clinical-evolution contract v1/v2 validation via AJV 2020 | **IMPLEMENTED** |
| Full clinical-evolution snapshot inside content-hashed revisions | **IMPLEMENTED** |
| Patient, encounter and encounter-version binding | **IMPLEMENTED** |
| External evidence resolution kept distinct from authored assertions | **IMPLEMENTED** |
| Responsive installable online PWA shell and capture workflow | **IMPLEMENTED as a proof of concept** |
| OIDC Authorization Code + PKCE callback/configuration surface | **IMPLEMENTED; institution IdP registration still required** |
| Service worker static-only cache; Core clinical APIs network-only | **IMPLEMENTED** |
| Clean PostgreSQL 17 institutional and synthetic-demo migrations | **PASS** |
| Institutional/synthetic Compose validation | **PASS** |
| Distroless container build and synthetic smoke test | **PASS** |
| JavaScript parsing, module integration readiness, npm audit and Nginx/shell checks | **PASS** |
| Full `npm test` suite | **PASS** |
| Core simulation | **PASS** |
| Interoperability simulation | **PASS** |
| Private-market bed-turnover simulation (10,000 synthetic cases) | **PASS** |
| Pairwise synthetic intervention stress campaign | **PASS** |
| Biome lint, Dockerfile static analysis and required quality gate | **PASS** |

Current verified GitHub Actions runs:
- Tests: https://github.com/angelitous/Med_flow/actions/runs/51981352818
- Code quality: https://github.com/angelitous/Med_flow/actions/runs/51981352801
- PR: https://github.com/angelitous/Med_flow/pull/108

The work branch is reconciled with `integration/medflow-platform-train-20261223`: **50 commits ahead, 0 behind**. The merge commit preserves the latest integration base and the feature history as its two parents. PR #108 remains draft and is mergeable; no merge to `main` has been performed.

Current latest-head CI results (commit `61fb7409e90effa287cfc0213812b5bd3b8f9284`):
- MEDFLOW test + migrations + simulations: **PASS**, run https://github.com/angelitous/Med_flow/actions/runs/51981768994
- MEDFLOW quality (actionlint, Biome, shell, Dockerfile, required gate): **PASS**, run https://github.com/angelitous/Med_flow/actions/runs/51981769017
- Data acquisition resilience campaign and PostgreSQL restart/recovery: **PASS**, run https://github.com/angelitous/Med_flow/actions/runs/51981768964

### 8.2 Clinical contract and provenance behavior

`src/clinical-documentation/clinical-evolution-contract.js` validates the repository's actual clinical-evolution v1 and v2 JSON Schemas using AJV 2020 and `ajv-formats`. The full snapshot retains `template_ref`, `template_version`, `policy_ref`, `input_modes`, `source_refs`, section state and exception reason codes. Patient, encounter and `expected_encounter_version` are checked against the server-authorized encounter.

Contract v2 adds `authored_input_mode` for `free_text` and `structured_form`. For an authored section, the runtime creates an immutable `clinical.document_authored_sources` row with the authenticated author, section, mode, server capture time, client ID when available, source reference and assertion digest. The provenance row references the exact document revision; the authored source metadata is also included in the content-hashed revision.

Authored assertions are **not** counted as independently verified evidence. Canonical source evidence still goes through the external evidence resolver. Generic `source_refs` remain provenance references and are never silently promoted to evidence. A section in state `unknown`, `not_assessed`, `not_applicable`, `patient_declined`, `unavailable` or `needs_clarification` is not converted to a normal or negative finding.

The template and policy identifiers are retained, but `template_policy_resolution: "unresolved"` remains explicit until a persisted approved/effective institutional resolver exists. This is deliberate: carrying a template reference does not prove institutional approval or applicability.

Voice input is rejected with a review-required result until a persisted extraction-candidate workflow and explicit human confirmation are implemented.

### 8.3 Mobile PWA scope

The new `public/core/clinical-documentation.html` client uses the existing Core API and OIDC Authorization Code + PKCE library. It supports authorized encounter selection, clinical-evolution v2 entry and online draft persistence. The OIDC configuration endpoint is optional and uses `MEDFLOW_OIDC_CLINICAL_DOCUMENTATION_REDIRECT_URI` and optionally `MEDFLOW_OIDC_CLINICAL_DOCUMENTATION_CLIENT_ID`; the institution must register the exact callback with its identity provider.

The PWA service worker caches only the static shell (HTML, CSS, JS, manifest, icon and PKCE client). Authenticated `/core/v1/` requests and OIDC configuration remain network-only. There is no local clinical-data cache or offline draft queue. CI validates syntax, configuration policy and integration readiness; a real institution IdP and device-level end-to-end acceptance test have not yet been performed.

### 8.4 Remaining gates and explicit non-deliverables

| Work item | Status |
|---|---|
| Persisted approved/effective context-based clinical template and policy resolver | **NOT IMPLEMENTED** |
| Direct voice-extraction candidate persistence and human confirmation | **NOT IMPLEMENTED** |
| Native Android/iOS application packages | **NOT IMPLEMENTED** (PWA only) |
| Encrypted offline clinical drafts, secure key lifecycle, device revocation and conflict reconciliation | **NOT IMPLEMENTED** |
| Institution-specific OIDC client registration and live IdP/browser/device acceptance | **NOT PERFORMED** |
| Production attestation provider | **NOT CONFIGURED; production signing fails closed** |
| Real-patient clinical validation, usability evaluation or clinical effectiveness study | **NOT PERFORMED** |
| Legal/regulatory conformity determination or institutional clinical approval | **NOT PERFORMED** |

The runtime remains **synthetic-only**. It is an engineering and integration proof of concept, not an authorization to document real patients. No real clinical workflow, diagnostic authority, offline PHI storage or production signature has been enabled by this work.
