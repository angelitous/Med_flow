# ADR-058 — Contract-driven clinical capture and mobile client boundary

- **Status:** proposed; a synthetic-only backend document lifecycle, v1/v2 clinical-evolution adapter, append-only authored-source provenance, and online installable PWA have been implemented on PR #108. Latest integrated GitHub CI passes. Approved/effective template resolution, voice and offline/native clients remain open gates.
- **Date:** 2026-12-25
- **Related:** ADR-002 modular monolith; ADR-010 schema validation; ADR-020 supervised voice-first capture; ADR-021 clinical evolution and contextual intelligence; ADR-035 module integration governance; ADR-057 integration readiness.
- **Evidence:** `docs/research/clinical-contract-mobile-first-audit-20261225.md`.

## Context

MEDFLOW already contains versioned JSON Schema contracts for clinical evolution, voice extraction and clinical documents; supervised capture/evidence custody; context-sensitive workflow safety policies; OIDC/RBAC and patient-access-scoped PostgreSQL RLS; durable outbox/inbox integration; and FHIR R4/HL7 v2 partner adapters.

The audited base snapshot did not contain a durable clinical-documentation runtime connected to those capture contracts or a mobile client. PR #108 now contains a synthetic-only lifecycle, an AJV adapter for clinical-evolution v1/v2, authored-source provenance and an online PWA proof of concept. It still does not provide native Android/iOS packages or offline synchronization. A historical PR contains a document-lifecycle prototype, but it cannot be merged directly: it is based on a divergent branch, its migration prefix collides with the current platform's migration 0019, its migration references workflow task patient scope before that column is added, and its shared permission/audit/event allowlists predate current platform domains.

MEDFLOW must capture clinical information at the point of care, permit clinically meaningful data not represented by a fixed field, select applicable institutional contracts, validate continuously, preserve source and change lineage, and route review/signature according to role. It must not turn every international recommendation into a mandatory local rule, infer a negative from absent data, or use AI output as an attested clinical fact.

## Decision 1 — Keep MEDFLOW domain persistence as the internal source of truth

- Preserve the existing modular monolith and domain-owned PostgreSQL persistence.
- Keep the existing MEDFLOW JSON Schema and domain contracts as the internal command/query boundaries.
- Do not replace current patient, encounter, observation, capture, workflow or clinical-intelligence domains with a second FHIR or openEHR persistence system.
- Any new document runtime must be owned by the clinical-documentation bounded context and use explicit adapters to read authoritative patient/encounter/access context from existing owners.
- Cross-domain writes are forbidden except through the owning domain's explicit command/event interface.

**Rationale:** this extends current MEDFLOW boundaries without introducing two competing clinical records or a premature distributed architecture.

## Decision 2 — Treat contract governance as layered, not as one universal gold standard

A rule must carry a typed authority class:

1. **Legal/regulatory obligation:** jurisdiction, instrument, official publication, effective date and legal review.
2. **Institution-approved policy:** facility/service scope, approving authority, version, effective interval and operational owner.
3. **Clinical guideline/consensus:** issuing organization, version/date, population, setting, recommendation strength, evidence certainty and applicability limitations.
4. **Quality recommendation:** purpose, metric/denominator, review owner and non-punitive use conditions.
5. **AI suggestion:** model/version, uncertainty, source evidence and an explicit human disposition; never an authority to block, diagnose, prescribe, sign or alter patient facts.

A published guideline does not become an institutional mandate without authorized adoption. A local documentation minimum does not prevent capture of additional relevant facts. Requirements must distinguish hard transaction-integrity constraints from context-specific documentation prompts and advisory recommendations.

Any registry extension must first demonstrate that no existing owner provides the required persisted contract function. The current workflow safety-policy registry is not a clinical-template catalogue and must not be repurposed as one.

## Decision 3 — Contract resolution must be explicit and fail closed

The future resolver must take a trusted context containing:
- tenant, facility and jurisdiction;
- patient and encounter references;
- service/department and clinical setting;
- document type;
- authenticated practitioner and role/assignment;
- relevant patient/context attributes permitted for this purpose.

It must return:
- selected contract/template identifier and immutable version;
- authority class and approval state;
- effective dates and source evidence;
- applicable, required, recommended and optional fields/rules;
- explicit no-match, ambiguity, expired, superseded or unauthorized states.

It must not silently fall back to the latest template, silently apply a proposed pathway, or use an unapproved consensus. Contract snapshots applied to a draft must remain attached to the resulting document revision so later policy updates cannot retroactively change the meaning of an existing record.

The resolver must distinguish:
- present;
- unknown;
- not assessed;
- not asked/not documented;
- not available;
- patient declined;
- unable to obtain;
- not applicable;
- not performed;
- pending;
- conflicting;
- explicitly absent/negative.

Do not merge these states. Missing data is never automatically a normal finding or a negative.

## Decision 4 — Continuous validation is dual-layered

### Deterministic validation

Use the applicable MEDFLOW contract and versioned institution policy for:
- schema/type/cardinality checks;
- required and conditional sections;
- units and terminology bindings;
- patient/encounter/facility association;
- temporal consistency and source freshness;
- author/role/reviewer/signature permissions;
- revision/version and idempotency checks;
- hard safety/identity constraints.

Every result must expose rule ID, source contract/version, severity, evidence and resolution state.

### AI-assisted review

AI may:
- structure free text/dictation into candidate fields;
- identify possible omissions, ambiguity and internal contradictions;
- propose wording and terminology mappings;
- retrieve context with source/freshness indication.

AI must not:
- create a clinical fact without source evidence;
- convert unknown into negative;
- silently rewrite the original source;
- independently decide clinical correctness, diagnosis, treatment, orders, triage, approval or signature;
- promote a generated candidate directly into the authoritative record.

AI output remains a candidate requiring field-level human confirmation. Preserve source text/audio only under the applicable institutional privacy, purpose and retention policy.

## Decision 5 — Interoperability: FHIR R4 at the boundary; openEHR as an optional governed adapter

- Continue MEDFLOW's existing **FHIR R4** adapter as the initial exchange boundary where the partner profile supports it.
- Evaluate **FHIR Questionnaire / QuestionnaireResponse with Structured Data Capture (SDC) 4.0.0** for portable representation of structured forms, conditional questions and extraction. SDC 4.0.0 is a Trial Use implementation guide based on FHIR R4; it is not the MEDFLOW persistence model and does not by itself implement the document lifecycle.
- Use **SMART App Launch 2.2.0** only for a real workflow requiring OAuth2-based launch/access to a FHIR app/server. The native MEDFLOW client remains governed by MEDFLOW's OIDC authorization, assignment and patient-access policies.
- Keep **openEHR Archetype Model 2.3.0** as an optional import/export or institutional authoring adapter where a hospital already uses governed archetypes/templates. Do not introduce a second operational database in this increment.
- Evaluate CQL/FHIRPath only for a concrete computable guideline or interoperability requirement. The existing deterministic policy executor remains authoritative for current workflows until a standards engine is justified and tested.
- Terminology services must use versioned value sets and preserve source coding, language, mapping equivalence and provenance. No fuzzy text match may silently replace a clinical code.

## Decision 6 — Mobile architecture is an incremental client, not a second product

The mobile client must call the same MEDFLOW API, use the same domain contracts and respect server-side authorization. It must not connect directly to PostgreSQL or bypass the API to write patient records.

A time-boxed proof-of-concept must compare:
1. responsive existing web client / PWA;
2. Capacitor/native shell reusing the existing web client;
3. React Native or Flutter only if reuse/performance/device API needs justify a separate UI runtime.

The selection criteria are clinical workflow usability, existing UI reuse, Android/iOS support, secure key storage, device attestation/management, accessibility, camera/microphone integrations, lifecycle behavior, maintainability and testability. Do not select a framework by fashion or assume the current frontend is already a PWA.

### Offline gate

Online mobile capture is the first vertical slice. Do not cache authenticated clinical responses or PHI with a generic service worker.

Encrypted offline clinical drafts may be enabled only after a device-specific design and tests prove:
- keys are anchored in iOS Keychain / Android Keystore or an equivalent native secure-store boundary;
- data-at-rest encryption and key lifecycle are documented;
- session expiry, logout, device revocation/lost device and remote-wipe/expiry behavior are defined;
- backups, screenshots, app-switcher previews, clipboard and notifications are controlled;
- synchronization is idempotent and retry-safe;
- each client draft has source/recorded/clinical-effective timestamps and actor/device identity;
- optimistic concurrency rejects stale revisions and preserves both sides for explicit reconciliation;
- a server acknowledgement is required before a draft is considered synchronized;
- unresolved conflicts cannot be signed.

Never use last-write-wins for clinical documents. Offline mode must not authorize a new user to access patient data simply because a prior session cached it.

## Decision 7 — Review, approval and signature remain explicit human workflow

The document lifecycle must integrate current workflow/assignment and institutional role models; it must not create conflicting parallel user roles.

The author cannot self-review where institutional policy requires independent review. A signature must bind to the exact approved document revision and evidence manifest and fail closed without a configured, verified attestation provider. A signed document is corrected only by an append-only, reasoned amendment.

Emergency care must not be delayed by noncritical completeness checks. Missing context may produce an appropriately owned follow-up task rather than a blocking form gate.

## Consequences

### Positive
- Preserves MEDFLOW's current domain model and contract-first design.
- Allows extensible capture without making every field mandatory.
- Separates legal requirements, institution-approved policies, international guidance, quality recommendations and AI suggestions.
- Keeps FHIR/openEHR as interoperable adapters rather than parallel sources of truth.
- Gives mobile and desktop the same server-side rules and clinical semantics.
- Makes offline capability conditional on verified security and reconciliation behavior.

### Costs and limitations
- A real contract resolver and persisted versioned template catalogue still need to be implemented and tested.
- The synthetic-only clinical-document lifecycle has been ported selectively and reconciled against the current migrations, RLS and permission registries; production clinical governance remains open.
- An online installable PWA proof of concept is present; native Android/iOS packaging and offline storage are not implemented.
- Institutional approval of clinical templates, guideline adoption, retention, signatures, SaMD classification and real clinical use cannot be inferred by engineering.
- This ADR does not declare clinical effectiveness or regulatory conformity.

## Implementation gates

1. Port a minimal durable document lifecycle onto the current base using a **new forward migration after 0050**; preserve all current shared allowlists and RLS scope.
2. Prove a clean PostgreSQL 17 migration from zero, document create/revise/submit/review/sign/amend integration tests, self-review prevention, patient/facility isolation and fail-closed attestation.
3. Connect the existing `clinical-evolution-draft-create` and `voice-extraction-candidate` contracts to the durable document revision with template/policy version references and evidence manifest hashes.
4. Implement and test the approved/effective contract resolver, including no-match/ambiguous/expired/unapproved cases and missing-information semantics.
5. Deliver a mobile online capture vertical slice against the existing API.
6. Select native/PWA strategy based on reproducible POC, then implement secure offline queue only after the security gate.
7. Run synthetic multi-user, interruption, concurrency, version-change and access-control testing; report exact PASS/FAIL/BLOCKED.
8. Obtain independent clinical, institutional, privacy/security and regulatory review before any real-patient activation.


## Implementation status update — 2026-12-25

A first synthetic-only clinical-documentation backend slice is now present on PR #108:
- Durable create/read/revise/submit/review/sign/amend repository operations were ported selectively from the historical PR.
- API routes use the current authorization-context and transaction permission registries.
- A forward migration `0051` extends current permission/action/resource/aggregate allowlists and adds a dedicated permissive outbox policy instead of replacing shared domain policies.
- Workflow task patient/encounter scope projection is performed before the new document RLS policies consume it.
- The runtime is registered in the integration module catalog and has contract unit plus PostgreSQL integration tests.

**Not yet delivered:** direct binding to `clinical-evolution-draft-create` and `voice-extraction-candidate`, approved/effective template and policy resolution, Android/iOS client, encrypted offline persistence/synchronization, and real clinical activation. The inherited document validator still rejects non-synthetic content. The attestation provider remains unconfigured and therefore signature requests fail closed. PR #108 CI is pending; no database migration or integration test is claimed as passing until its jobs complete.


## Implementation status — 2026-12-26

PR #108 now includes:
- Synthetic-only clinical-document create/read/revise/submit/review/sign/amend API and persistence.
- Forward migrations `0051` and `0052`, including current allowlist extensions and append-only authored-source provenance.
- AJV v1/v2 clinical-evolution validation, full snapshot/content hashing, patient/encounter/version binding and explicit authored-versus-verified evidence distinction.
- An online installable PWA using OIDC Authorization Code + PKCE, the current Core API and static-only service-worker caching. Authenticated clinical requests remain network-only.

The latest integrated head `61fb7409e90effa287cfc0213812b5bd3b8f9284` passed the clean PostgreSQL 17 institutional and synthetic-demo migration paths, npm test, container build/smoke, quality checks, core/interop simulations, 10,000-case bed-turnover simulation and pairwise synthetic intervention stress. The separate data-acquisition resilience campaign and PostgreSQL restart/recovery test also passed. The branch is reconciled with the current integration base (50 ahead, 0 behind); PR #108 remains draft and mergeable.

Still not delivered: approved/effective clinical template/policy resolver; voice extraction persistence and human confirmation; native Android/iOS packages; encrypted offline drafts and device-key/conflict management; institution IdP and device-level end-to-end validation; production attestation provider; real-patient validation or activation. The runtime remains synthetic-only. No clinical/legal/regulatory approval is inferred.

## Primary references

- HL7 SDC 4.0.0 publication history: https://hl7.org/fhir/uv/sdc/history.html
- HL7 SDC 4.0.0 introduction and FHIR R4 basis: https://www.hl7.org/fhir/uv/sdc/en/intro.html
- SMART App Launch 2.2.0: https://hl7.org/fhir/smart-app-launch/
- openEHR specification releases: https://specifications.openehr.org/releases/
- openEHR Archetype Model overview: https://specifications.openehr.org/releases/AM/latest/Overview.html
- OWASP MASVS: https://mas.owasp.org/MASVS/
- NIST SP 800-124 Rev. 2: https://csrc.nist.gov/pubs/sp/800/124/r2/final
- NOM-004-SSA3-2012 status: https://platiica.economia.gob.mx/normalizacion/NOM-004-SSA3-2012/
- NOM-024-SSA3-2012 status: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/

This ADR is an engineering decision proposal. It does not replace legal advice, clinical governance, institution approval or a regulatory determination.
