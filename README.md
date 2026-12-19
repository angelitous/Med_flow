# MEDFLOW
**On-premises Hospital Operating & Intelligence System**

MEDFLOW is an integrated hospital operating and orchestration platform for public healthcare institutions in Mexico. It connects patient access, clinical work, diagnostics, beds, workforce, resources, governance and institutional intelligence through shared contracts and workflows.

## Accepted decisions (2026-12-16)
- Deployment: **on-premises** inside an institution-controlled boundary.
- Initial product: **integrated** hospital workflow over a shared core.
- Automation: **adaptive**, bounded by risk, policy, authority, freshness and human approval.
- Commercial priority: **public** institutions and health networks.

## Current demonstrable prototype
The development branch includes a visual hospital command center with role-specific workspaces for hospital leadership, physicians, nursing, admissions, medical records, quality/safety, pharmacy and IT administration. It includes synthetic patient-flow records, bed state, task queues, operational indicators, governance/integration status and demonstrable task-state changes.

### Run locally
Requirements: Node.js 20+.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Open http://localhost:4173.

**Demo boundary:** role switching is a presentation feature, not institutional authentication. Data is synthetic and stored in process memory; it resets when the server stops. No real patient data, clinical decisions, external write-back or production integrations are supported.

## First persisted core slice — institutional IAM and PostgreSQL

The branch now contains a separate core API boundary at /core/v1/*, distinct from the synthetic /api/* demo. This first persisted vertical slice includes:
- OIDC JWT access-token verification against operator-configured issuer, audience and JWKS using the RFC 9068 profile.
- Server-resolved tenant, facility, purpose and role/permission context; caller-supplied headers select a scope but do not grant it.
- PostgreSQL schemas for organization, identity, patient administration and audit.
- Forced Row-Level Security, non-owner runtime role, transaction-local context and in-transaction authorization revalidation.
- Server-minted opaque patient references that remain unresolved, facility/purpose access scopes, encounter registration, idempotency and transactional audit. The initial API accepts no demographics or external patient identifiers.
- Checksum-verified migrations and PostgreSQL 17 integration tests in CI.

Persisted API routes:
- GET /core/v1/health
- GET /core/v1/patients
- POST /core/v1/patients
- GET /core/v1/encounters
- POST /core/v1/encounters
- PATCH /core/v1/encounters/{encounter_id}

The persisted API is not active in the default local demo configuration. It requires MEDFLOW_DATABASE_URL, MEDFLOW_OIDC_ISSUER, MEDFLOW_OIDC_AUDIENCE and MEDFLOW_OIDC_JWKS_URL, plus governed database provisioning of principals, institutions, facilities, memberships, role bindings and permission grants. See [ADR-013](docs/adr/ADR-013-institutional-identity-postgresql-rls.md) and [PostgreSQL/IAM vertical-slice operations](docs/engineering/postgres-iam-vertical-slice.md).

## Structured intake source adapter (DEMO)

The admissions workspace now includes a structured JSON source-preview adapter. It accepts synthetic-only packages, validates an exact patient-reference match and requires provenance per candidate field (source system, record identifier, source version and observation timestamp). Candidate values are compared against the synthetic registry and presented as matches or discrepancies for human review. The endpoint is transient: it does not persist imports, change patient records or write to the PostgreSQL Core. No production HIS/EHR connector, OCR or AI extraction is active. See [Structured Intake Source Adapter](docs/engineering/structured-intake-source-adapter.md) and download the [synthetic JSON example](public/sample-intake-source.json).

## Persisted supervised intake — Core Capture slice

The Core API now has a separate, authenticated synthetic-only intake path:
- `POST /core/v1/intake-imports` creates a persisted candidate package linked to an opaque Core patient UUID and optional encounter UUID.
- `GET /core/v1/intake-imports/{id}` reads candidate values and per-field provenance under a separate institutional permission.
- `PATCH /core/v1/intake-imports/{id}/fields/{field}` accepts/rejects one candidate with idempotency and optimistic version checks.

Imports and candidates are stored in the `capture` schema under forced tenant/facility/purpose RLS. Create/review actions write audit records and transactional outbox events. Review acceptance does **not** update the patient master, establish identity, approve a clinical document or write back to an EHR. The route rejects non-synthetic values and is not an OCR/LLM or PHI ingestion endpoint. See [Persisted Supervised Intake](docs/engineering/persisted-supervised-intake.md).

## Encrypted Capture media custody — development foundation

The repository contains a provider-neutral media-object port, an AES-256-GCM filesystem adapter and a tenant/facility/purpose-scoped PostgreSQL Capture manifest. It supports idempotent two-phase object custody, exact-SHA quarantine, authorized human approval, approved-only byte retrieval and tombstone-first deletion.

Operational additions include a ClamAV clamd INSTREAM protocol adapter, an institution-managed historical data-key provider contract, a permission-protected reconciliation service, retention dates and actor-attributed legal holds. Retention disposition is blocked while a legal hold is active.

**Important boundary:** these services are synthetic-only and are not exposed through Core HTTP upload/download routes. The ClamAV adapter requires an institution-deployed daemon; the integration suite uses a deterministic scanner double. The key provider is a contract, not a vendor KMS/HSM implementation; the current file adapter consumes 256-bit key material in-process. Scheduler identity, persistent worker leases/backoff/dead-lettering, non-exportable HSM crypto, backup/restore, content disarm and institutional PHI approval remain open. Do not use real patient documents.

See [Governed Capture Media Manifest](docs/engineering/governed-capture-media-manifest.md), [Capture Media Operations](docs/engineering/capture-media-operations.md), [Encrypted Capture Media Custody](docs/engineering/encrypted-capture-media-custody.md) and [ADR-015](docs/adr/ADR-015-capture-media-object-custody-boundary.md).

## Simulation-first Core laboratory

The `simulation/core/` laboratory adds executable experiments for synthetic identity and authorization, transaction/outbox/inbox semantics, evidence provenance and human-attestation gates, the operational admission journey, bounded state exploration and discrete-event capacity sensitivity.

```bash
npm test
npm run simulation:core
npm run simulation:core -- --seed=20261216 --replications=60 --out=simulation/core/output
```

The runner exports `results.json`, `scenarios.json`, `metrics.csv`, `failures.json` and `reproduction-manifest.json`. Defaults use 30 independent replications for each of three synthetic queue scenarios and nine one-factor-at-a-time sensitivity experiments. No arrival rate or service-time value is represented as a Mexican hospital measurement.

See [Simulation laboratory](simulation/core/README.md), [methodology](docs/research/simulation-methodology.md), [initial P0/P1 experiment status](docs/governance/p0-p1-simulation-risk-register.md) and [traceability matrix](docs/governance/p0-p1-requirements-traceability.md).

**Evidence boundary:** simulation results do not prove PostgreSQL behavior. A separate CI integration suite now exercises selected PostgreSQL RLS, identity, idempotency, audit and pool-reuse paths against a disposable PostgreSQL 17 service; this is bounded engineering evidence only, not a complete security assessment or proof of production readiness. Durable clinical evidence, partner interoperability, production capacity, legal compliance and clinical safety remain unvalidated. The TLA+ specification is supplied, but TLC has not yet been executed. Synthetic data are not clinical validation. Do not use real patient data with this laboratory.

## Synthetic Hospital Environment (DEMO)

The branch `feat/synthetic-hospital-environment-20261218` adds a separate synthetic-hospital bounded context for institutional demonstrations:

- One fictional tertiary hospital in a conceptual Querétaro setting, with 7 buildings, 28 floors, 21 departments, 1,240 modeled beds and 5 synthetic network facilities.
- Seeded generation of 48 synthetic patient/encounter references and the modeled bed inventory; no real patient names or PHI.
- A local browser explorer at `/synthetic-hospital.html`, served by the same on-prem Node.js application.
- Reproducible, eight-hour discrete-event scenarios for baseline operation, emergency-demand surge, staff shortage, bed saturation and diagnostic delay.
- Read APIs at `/api/synthetic-hospital/overview`, `/campus`, `/scenarios` and `/runs`; commands at `/run`, `/compare` and `/reset`.
- Dedicated tests for model integrity, seeded data, simulation directionality and API boundaries.

Start the existing application with `npm start` and open `http://localhost:4173/synthetic-hospital.html`.

**Evidence boundary:** all scenario parameters and outputs are hypothetical and not calibrated to a Mexican hospital. The spatial explorer is a semantic 2.5D representation, not surveyed architecture, BIM/IFC or a live digital twin. The context runs in volatile memory and does not write to the clinical Core or external systems. Do not use it for patient care or operational resource allocation. See [Synthetic Hospital Environment](docs/architecture/synthetic-hospital-environment.md), [Demo Runbook](docs/engineering/synthetic-hospital-demo-runbook.md) and [Simulation Methodology](docs/research/synthetic-hospital-simulation-methodology.md).


## Institutional Setup Wizard and persistent Profile Registry

The Core now adds an OIDC-protected administrative setup workspace at `/core/institution-setup.html`. It is separate from the synthetic command-center role switcher and calls only authenticated `/core/v1/institution-profiles/*` endpoints.

The persistent registry stores versioned, checksum-addressed institution profiles in PostgreSQL under forced RLS. It records profile revisions and lifecycle transitions, supports idempotent commands and requires an independent actor to approve a revision created by another actor.

Core routes:
- `POST /core/v1/institution-profiles/validate` — validate a proposed profile without persisting it.
- `GET /core/v1/institution-profiles` and `GET /core/v1/institution-profiles/{id}` — read the authorized facility-scoped registry and revision history.
- `POST /core/v1/institution-profiles` — create version 1 as a draft.
- `POST /core/v1/institution-profiles/{id}/revisions` — create the next immutable draft using `expected_version`.
- `POST /core/v1/institution-profiles/{id}/approve` — independent approval; the author cannot approve their own revision.
- `POST /core/v1/institution-profiles/{id}/activate` — set an approved version as current in the registry.

The permission codes are `organization.profile.read`, `organization.profile.create`, `organization.profile.revise`, `organization.profile.approve` and `organization.profile.activate`; all require the `operations` purpose. Role grants are provisioned by the institution, not by the wizard. The OIDC browser client must register `https://<medflow-origin>/core/institution-setup.html` as an exact redirect URI. Optional variables are `MEDFLOW_OIDC_SETUP_REDIRECT_URI` and `MEDFLOW_OIDC_SETUP_CLIENT_ID`; absent overrides, MEDFLOW derives the setup callback on the same origin as the identity-review callback.

**Activation boundary:** registry activation changes only the profile's lifecycle state. It does not activate product modules, grant permissions, connect external systems, migrate patient records or enable write-back. Production-environment profile activation is deliberately blocked in this increment pending the full institution security, identity, backup and integration commissioning gates.

See [ADR-017](docs/adr/ADR-017-persistent-institution-profile-registry.md) and [Institution Setup OIDC onboarding](docs/runbooks/oidc-institution-setup-onboarding.md).



### Authenticated commissioning preflight

The Setup Wizard exposes `GET /core/v1/commissioning/preflight`. It requires the institution-granted `organization.commissioning.read` permission and `operations` purpose. The Core re-resolves the actor's scope and writes an audit event. It is read-only and reports technical findings only; it does not run migrations, modify the host or prove backup restoration.

## Company Operating System & Enterprise Commissioning

MEDFLOW now has a company-level operating baseline in addition to the hospital product architecture. It defines executive decision rights, product and clinical-safety governance, security/privacy, quality management, public-sector commercial qualification, implementation, support, financial discipline, IP chain-of-title and repeatable-scale gates.

- [Company Operating System](docs/company/company-operating-system.md)
- [Institutional Commercial & Delivery Playbook](docs/company/institutional-commercial-and-delivery-playbook.md)
- [Quality, Security & Regulatory Operating System](docs/company/quality-security-regulatory-operating-system.md)
- [Company Metrics and Stage Gates](docs/company/company-scorecard.yaml)
- [Legal Entity, IP & Commercial Launch Readiness](docs/company/legal-entity-ip-and-commercial-launch-readiness.md)
- [First 90-Day Founder Operating Plan](docs/company/first-90-day-founder-operating-plan.md)
- [ADR-018 — Enterprise Operating Model and Commissioning Gates](docs/adr/ADR-018-enterprise-operating-and-commissioning-gates.md)

### Host Preflight (read-only)

Run a local technical preflight:

    npm run medflow:preflight

For a commissioning attempt with a live PostgreSQL role/RLS probe:

    npm run medflow:preflight:production

The report does not expose credentials. It checks host/runtime facts, required configuration presence, designated data/backup directories and (when requested) verifies that the runtime PostgreSQL login is unprivileged, belongs to medflow_app, and uses forced RLS on critical tables.

**Important:** this is not a production approval, backup/restore test, object-store configuration, TLS trust check, penetration test, regulatory assessment or clinical validation. The synthetic Compose deployment remains demo-only. Read [Host Preflight and Commissioning Runbook](docs/runbooks/host-preflight-and-commissioning.md).

## Engineering baseline and governance
- [Master engineering execution plan](docs/roadmap/master-engineering-execution-plan.md)
- [ADR-008 — on-prem integrated architecture](docs/adr/ADR-008-onprem-integrated-hospital-operating-system.md)
- [ADR-009 — CloudEvents wire envelope](docs/adr/ADR-009-cloudevents-wire-envelope.md)
- [ADR-010 — JSON Schema conformance CI](docs/adr/ADR-010-json-schema-conformance-ci.md)
- [ADR-011 — modular monolith and ports/adapters](docs/adr/ADR-011-core-modular-monolith-and-ports-adapters.md)
- [ADR-012 — simulation-first validation boundary](docs/adr/ADR-012-simulation-first-validation-boundary.md)
- [ADR-013 — institutional identity and PostgreSQL RLS](docs/adr/ADR-013-institutional-identity-postgresql-rls.md)
- [ADR-014 — governed agentic and institution-controlled AI](docs/adr/ADR-014-governed-agentic-and-institution-controlled-ai.md)
- [ADR-015 — Capture media object custody boundary](docs/adr/ADR-015-capture-media-object-custody-boundary.md)
- [PostgreSQL/IAM vertical-slice operations](docs/engineering/postgres-iam-vertical-slice.md)
- [Hospital Core ADT lifecycle vertical slice](docs/engineering/hospital-core-adt-vertical-slice.md)
- [Encrypted Capture media custody](docs/engineering/encrypted-capture-media-custody.md)
- [Primary evidence register](docs/research/evidence-register.md)
- [Core architecture evidence matrix](docs/research/architecture-evidence-matrix.md)
- [P0/P1 risk register and experiment status](docs/governance/p0-p1-simulation-risk-register.md)
- [Mexico data governance assessment](docs/governance/data-governance-and-mexico.md)

## Core architecture
- [Core reference architecture](docs/architecture/core-reference-architecture.md)
- [Domain boundaries and ownership](docs/architecture/core-domain-boundaries.md)
- [Data ownership and persistence](docs/architecture/core-data-ownership.md)
- [Transaction and event model](docs/architecture/core-transaction-model.md)
- [Contract compatibility and migration matrix](docs/architecture/core-contract-compatibility.md)
- [Security and authority model](docs/architecture/core-security-model.md)
- [Recovery and degraded-mode model](docs/architecture/core-recovery-model.md)
- [AI agent runtime and governance](docs/architecture/ai-agent-runtime-and-governance.md)
- [Structured scoping review](docs/research/core-architecture-systematic-review.md)
- [Architecture comparison](docs/research/architecture-comparison.md)
- [Simulation methodology](docs/research/simulation-methodology.md)
- [Requirements-to-tests traceability](docs/governance/p0-p1-requirements-traceability.md)
- [Enterprise hospital service operating model](docs/architecture/enterprise-hospital-service-operating-model.md)
- [Hospital service catalogue v1](docs/architecture/hospital-service-catalog.v1.yaml)
- [Hospital-wide manual-to-automated process matrix](docs/architecture/hospital-service-automation-matrix.md)
- [Per-service enterprise process blueprints](docs/architecture/service-playbooks/per-service-enterprise-process-blueprints.md)
- [Versioned hospital workflow catalogue](docs/architecture/hospital-workflow-catalog.v1.yaml)
- [Service-to-workflow ownership and automation map — 155 services](docs/architecture/service-workflow-ownership-map.v1.yaml)
- [Hospital service KPI dictionary v1](docs/architecture/hospital-service-kpi-dictionary.v1.md)
- [Service-by-service research coverage register — 155 services](docs/research/service-by-service-research-coverage.v1.yaml)
- [Hospital automation runtime and worker architecture](docs/architecture/hospital-automation-runtime.md)
- [Hospital automation worker catalogue](docs/architecture/hospital-automation-worker-catalog.v1.yaml)
- [Service operations discovery and strict rulebook](docs/architecture/service-operations-discovery-and-rulebook.md)
- [Service operations discovery methodology](docs/research/service-operations-discovery-methodology.md)
- [Constrained DMN-aligned decision table contract](contracts/service-operations/v1/decision-table.schema.json)
- [Service discovery work-package registry — 155 services](config/service-operations/service-discovery-work-packages.v1.json)
- [Service-by-service discovery methodology and evidence](docs/research/service-operations-discovery-methodology.md)
- [Service operations contracts](contracts/service-operations/v1/)
- [155 service discovery work packages](config/service-operations/service-discovery-work-packages.v1.json)
- [Service discovery prompt library — 17 families, 102 task hypotheses, 160 candidate formats](config/service-operations/service-discovery-prompt-library.v1.json)
- [Service-specific capability discovery profiles — 155 services, 542 capability hypotheses and 542 candidate formats](config/service-operations/service-specific-discovery-profiles.v1.json)
- [Service-specific discovery profile contract](contracts/service-operations/v1/service-specific-discovery-profile.schema.json)
- [Service-specific discovery profile register contract](contracts/service-operations/v1/service-specific-discovery-profile-register.schema.json)
- [Querétaro institutional reference baseline](docs/research/queretaro-institutional-reference-baseline.md)
- [Querétaro institutional fieldwork execution plan](docs/research/queretaro-institutional-fieldwork-execution-plan.md)
- [Querétaro SUS cross-institutional architecture](docs/research/queretaro-sus-cross-institutional-architecture.md)
- [Universal service activity and clinical documentation standard](docs/research/universal-service-activity-and-clinical-documentation-standard.md)
- [Clinical documentation evidence contract](contracts/service-operations/v1/clinical-documentation-evidence-register.schema.json)
- [Clinical documentation depth contract](contracts/service-operations/v1/clinical-documentation-depth-standard.schema.json)
- [Universal activity protocol contract](contracts/service-operations/v1/universal-service-activity-protocol.schema.json)
- [Discovery work package contract with universal recording policy](contracts/service-operations/v1/discovery-work-package.schema.json)
- [Universal service activity protocol](config/service-operations/universal-service-activity-protocol.v1.json)
- [Clinical documentation depth standard](config/service-operations/clinical-documentation-depth-standard.v1.json)
- [Clinical documentation evidence register](config/service-operations/clinical-documentation-evidence-register.v1.json)
- [Universal service activity record contract](contracts/service-operations/v1/universal-service-activity-record.schema.json)
- [Querétaro SUS framework contract](contracts/service-operations/v1/queretaro-cross-institutional-sus-framework.schema.json)
- [Querétaro SUS framework register](config/service-operations/queretaro-cross-institutional-sus-framework.v1.json)
- [Querétaro fieldwork plan contract](contracts/service-operations/v1/queretaro-fieldwork-plan.schema.json)
- [Querétaro fieldwork plan register](config/service-operations/queretaro-institutional-fieldwork-plan.v1.json)
- [Querétaro reference institution register](config/service-operations/queretaro-reference-institutions.v1.json)
- [Querétaro facility-to-service discovery scope — 775 assignments](config/service-operations/queretaro-facility-service-scope.v1.json)
- [SESEQ Hospital General — 21 official manual/procedure leads](config/service-operations/queretaro-seseq-hgq-document-leads.v1.json)
- [IMSS HGR 1 — 22 official procedure/manual/procurement/activity leads](config/service-operations/queretaro-imss-document-leads.v1.json)
- [ISSSTE Hospital General Querétaro — 6 regionalization/activity leads](config/service-operations/queretaro-issste-document-leads.v1.json)
- [Institution-specific document lead contract](contracts/service-operations/v1/institutional-document-lead-register.schema.json)
- [Page-level procedure evidence extract contract](contracts/service-operations/v1/institutional-procedure-extract-register.schema.json)
- [IMSS HGR 1 — Hospitalization and dialysis page-level activity/form extracts](config/service-operations/queretaro-imss-procedure-evidence-extracts.v1.json)
- [Reference institution register contract](contracts/service-operations/v1/reference-institution-register.schema.json)
- [Facility service scope contract](contracts/service-operations/v1/facility-service-scope-register.schema.json)
- [Service discovery prompt library contract](contracts/service-operations/v1/service-discovery-prompt-library.schema.json)
- [Service operations synthetic example](examples/service-operations/pat-reg-dossier.synthetic.example.json)
- [Clinical service playbooks](docs/architecture/service-playbooks/clinical-services.md)
- [Diagnostic, pharmacy, blood and therapeutic playbooks](docs/architecture/service-playbooks/diagnostics-pharmacy-blood.md)
- [Non-clinical enterprise service playbooks](docs/architecture/service-playbooks/non-clinical-enterprise-services.md)
- [Hospital service evidence and Mexico regulatory register](docs/research/hospital-enterprise-service-evidence-review.md)
- [ADR-025 — Enterprise hospital service operating model](docs/adr/ADR-025-enterprise-hospital-service-operating-model.md)
- [Assumptions and evidence status](docs/research/core-assumptions-register.md)

## Product strategy and roadmap
- [Integrated intelligence platform strategy](docs/strategy/integrated-intelligence-platform-strategy.md)
- [Hospital operating system strategy](docs/strategy/hospital-operating-system.md)
- [Mexico market and positioning](docs/strategy/mexico-market-and-positioning.md)
- [Product and business blueprint](docs/product/medflow-product-blueprint.md)
- [Implementation roadmap](docs/roadmap/implementation-roadmap.md)
- [Public hospital deployment plan](docs/roadmap/hospital-first-deployment.md)

## Existing product/engineering documents
- [Engineering contract standard](docs/architecture/contracts-and-pathway-engineering-standard.md)
- [Definitive on-prem architecture](docs/architecture/definitive-onprem-architecture.md)
- [Development contracts v1](docs/architecture/development-contracts.md)
- [JSON Schemas v1](contracts/v1/)
- [JSON Schemas v2 — proposed, not active for external production exchange](contracts/v2/)
- [Hospital operating model](docs/architecture/hospital-operating-model.md)
- [Core domain model](docs/architecture/core-domain-model.md)
- [Capture, clinical record and situational intelligence](docs/architecture/capture-clinical-record-situational-intelligence.md)
- [Patient safety and medico-legal pathway](docs/architecture/patient-safety-medico-legal-pathway.md)

### Service operations discovery and contract validation

For Querétaro, the research scope keeps SESA/SESEQ, IMSS and ISSSTE as separate institutional authorities. It registers five operational hospital sites (SESA Hospital General de Querétaro; IMSS HGR 1, HGR 2 and HGZ 3; ISSSTE Hospital General Querétaro), plus a separate ISSSTE San Juan del Río non-hospital readiness watchlist item. The 775 site-service assignments (155 services × 5 hospitals) currently include 62 `published_as_offered` mappings supported by facility-specific public claims (40 SESEQ, 13 IMSS HGR 2, 9 ISSSTE); 713 remain `unknown`. All 775 remain `not_started` for institutional discovery and `blocked` for activation. Published portfolio evidence is not confirmation of current staffing, capacity, actual work or automation readiness. The validator requires every published assignment to cite a public claim belonging to that same hospital and prevents a federal subsidy agreement from being interpreted as transfer of hospital operational control.

The enterprise discovery package defines versioned service, activity, form, observation, role, source-evidence, process and rule contracts under `contracts/service-operations/v1/`. The canonical register includes 155 services; each has a discovery work package that explicitly inventories 11 work modes, 14 process domains, 20 artifact classes, 12 operating contexts and 10 discovery methods. All packages currently remain `not_started` and `blocked`; this is intentional until institutional observation and approval are completed.

Run `npm run medflow:service-operations:validate` to validate service-register consistency, cross-service bindings, dossier references, discovery coverage, Querétaro institution/facility scope, and the SESEQ, IMSS and ISSSTE document-evidence registers and page-level IMSS procedure extracts. This validates the contract package only; it does not prove that a real hospital process has been observed, that a NOM is applicable, or that a service is ready for patient-care production.

## Architecture rules
- Domain-oriented modular monolith first; workers can scale independently when evidence supports it.
- Every institution-owned record is tenant-scoped; facility scope and authorization are explicit.
- Domains own their write models; cross-domain communication uses commands and versioned events.
- Clinical source material is preserved; extracted content remains candidate/draft until reviewed.
- AI-generated output is untrusted candidate content; domain commands and deterministic policy govern all effects.
- Agents use typed, allow-listed tools and cannot bypass institutional authorization or domain ownership.
- External model calls are disabled by default for identifiable/sensitive data; local operation does not depend on internet egress.
- Event consumers and commands must be idempotent and recoverable.
- Missing, stale or unavailable data is explicit; it never increases automation authority.
- Command center is a read model, not a competing system of record.
- Core workflows must run inside the hospital LAN without mandatory public SaaS dependencies.

## Safety and deployment status
Engineering demonstration only. Not validated for patient care, not a medical device, and not certified compliant. No autonomous diagnosis, prescribing, treatment, triage override or clinical signing. The repository includes a PostgreSQL-backed core API implementation and disposable CI verification, but no institution has been provisioned or deployed. Real integrations, security acceptance, backup/restore acceptance, privacy/legal approval and clinical validation are not implied by this repository.

The GitHub Actions schema tests compile the registered Draft 2020-12 contracts with Ajv and run positive/negative fixtures; the Core simulation runner is also a CI gate. These checks are engineering evidence, not a safety case, security certification or proof of institutional readiness.


### Hospital ADT and bed management

The core now exposes facility-scoped encounter lifecycle and bed operations:

- `GET /core/v1/encounters`
- `PATCH /core/v1/encounters/{encounter_id}`
- `GET /core/v1/beds`
- `POST /core/v1/encounters/{encounter_id}/bed-assignment` (`assign` / `release`)

Bed occupancy is derived from active assignment records. Unique partial indexes prevent double allocation; transfer/release, audit, idempotency and outbox publication are transactionally coupled. Bed inventory provisioning remains an institution-controlled operation, not a public clinical endpoint.

See [Hospital Core ADT vertical slice](docs/engineering/hospital-core-adt-vertical-slice.md) for API semantics, permissions, RLS boundaries and verification scope.


### Interfaz de admisión con autollenado

La vista **Flujo de pacientes** incorpora un primer formulario de admisión asistida: selecciona un registro pendiente, recupera automáticamente los datos ya presentes en el padrón DEMO, muestra la procedencia de cada campo, permite capturar tipo/procedencia/cama y exige revisión humana antes de confirmar. La disponibilidad de cama se limita al servicio del episodio.

Esta experiencia usa exclusivamente el endpoint de demostración `/api/admissions` y memoria volátil; no es un conector HIS/EHR ni debe recibir información real de pacientes. Los límites y la ruta de integración con el Core PostgreSQL se describen en [ADT Auto-fill Intake Workspace](docs/engineering/adt-autofill-workspace.md).

### Architectural trend integration

The integrated strategy maps vertical AI, bounded agents, multimodal capture, institution-controlled inference, autonomous workflows, operational digital twins, computational medicine and physical-device integration onto the existing modular-monolith and on-premises baseline. This is a target architecture, not a claim that those capabilities are already implemented. See the [integrated intelligence strategy](docs/strategy/integrated-intelligence-platform-strategy.md), [AI agent runtime and governance](docs/architecture/ai-agent-runtime-and-governance.md) and [ADR-014](docs/adr/ADR-014-governed-agentic-and-institution-controlled-ai.md).


### Identidad institucional y adjudicación supervisada

El Core incorpora un flujo de reconciliación de identificadores externos sin persistir el valor original: aplica HMAC con contexto de institución, conserva versiones de clave para rotación y permite que un segundo actor autorizado acepte, rechace o escale un caso. La aceptación vincula ese identificador específico; **no fusiona pacientes ni cambia automáticamente `identity_state` a verificado**.

Rutas Core:
- `POST /core/v1/patients/{patient_id}/identity-cases` — proponer candidato.
- `GET /core/v1/identity-cases` — cola de revisión autorizada.
- `GET /core/v1/identity-cases/{case_id}` — expediente y decisiones.
- `POST /core/v1/identity-cases/{case_id}/decision` — decisión atribuida y versionada.

La interfaz `/core/identity-review.html` usa Authorization Code + PKCE como cliente público; la configuración del IdP y el keyring HMAC son responsabilidad de la institución. Las migraciones integradas son `0010_patient_identity_reconciliation.sql` y `0011_identity_case_audit_resource.sql`, después de la secuencia Capture 0001–0009. El flujo está limitado a fixtures sintéticos y no constituye prueba institucional de identidad ni habilita PHI.

Ver [Patient Identity Reconciliation](docs/engineering/patient-identity-reconciliation.md), [OIDC onboarding](docs/runbooks/oidc-identity-review-onboarding.md) y el [mapa integrado de workflows](docs/architecture/integrated-hospital-workflows-and-domain-contracts.md).


### Runtime durable de workflows y tareas

La migración `0012_durable_workflow_task_runtime.sql` agrega definiciones de recorridos aprobadas por la institución, instancias vinculadas a encuentros, tareas por etapa e historial append-only de transiciones. Las definiciones quedan vinculadas a un SHA-256; la aplicación sólo puede consultar versiones aprobadas. El runtime crea la instancia y la tarea inicial, lista la bandeja por rol, permite reclamar, actualizar y escalar tareas, y registra control de versión, idempotencia, RLS, auditoría y eventos outbox/inbox.

Rutas Core:
- `POST /core/v1/encounters/{encounter_id}/workflows` — iniciar una versión aprobada.
- `GET /core/v1/tasks` — bandeja de tareas del rol/actor.
- `GET /core/v1/workflows/{workflow_id}` — detalle de instancia e historial actual de tareas.
- `POST /core/v1/tasks/{task_id}/claim` — reclamar una tarea del rol autenticado.
- `PATCH /core/v1/tasks/{task_id}` — iniciar, completar, bloquear, esperar, solicitar revisión o cancelar.
- `POST /core/v1/tasks/{task_id}/escalations` — escalar por el titular responsable.

Una tarea que declara requerir evidencia no puede completarse con URN arbitrarias ni enlaces externos. La migración `0014_verified_workflow_task_evidence.sql` agrega referencias tipadas que el Core resuelve contra fuentes reales de Capture e Identity: documentos limpios y aprobados, campos de admisión aceptados y decisiones de identidad adjudicadas por un segundo actor. Se valida el paciente/encuentro, estado, digest, versión y autoría de la revisión; la procedencia se conserva sin copiar bytes ni valores clínicos al workflow. El cierre de tarea y el avance de etapa vuelven a verificar la fuente y fallan de forma cerrada ante cambios, rechazo, cuarentena, infección, eliminación o pérdida de alcance. Esto verifica procedencia y estado, no la corrección clínica o suficiencia legal del documento.

El runtime también incluye la migración `0013_persisted_safety_policy_stage_advancement.sql`: cada instancia fija una versión/hash de política de las diez Safety Hooks; `POST /core/v1/workflows/{workflow_id}/advance` sólo avanza por una arista aprobada, después de completar todas las tareas y revalidar su evidencia, y si la evaluación server-side permite continuar. La evaluación queda persistida. Los dominios sin conectores autoritativos se registran como `unknown`; la política institucional decide warn/confirm/escalate/block. Las decisiones de bloqueo/revisión no avanzan la etapa.

El cierre de tarea no equivale a cierre de etapa clínica. El cierre de instancia tampoco equivale a egreso hospitalario, firma, diagnóstico o prescripción. No hay todavía temporizadores/SLA, resolución de revisión humana, conectores autoritativos para todos los Safety Hooks ni handoff con acuse.

Ver [Durable Workflow & Task Runtime](docs/engineering/durable-workflow-task-runtime.md) y el [mapa de flujos y dominios](docs/architecture/integrated-hospital-workflows-and-domain-contracts.md).


### Evidencia verificada en workflows — migración 0014

Las tareas ya no aceptan URN arbitrarias ni enlaces HTTPS externos como prueba. El Core sólo admite referencias canónicas emitidas por Capture o Identity: medios Capture limpios y aprobados por un humano, campos de intake aceptados, y decisiones de identidad adjudicadas por un segundo actor. El servidor resuelve la referencia contra su tabla fuente, valida paciente/encuentro, estado de revisión, actor y hash, y guarda un registro inmutable de procedencia. Al completar una tarea y al avanzar de etapa vuelve a verificar el estado de la fuente. Una referencia de identidad acredita sólo la decisión sobre ese identificador; no convierte al paciente en globalmente verificado. No se copian valores clínicos, identificadores externos ni bytes al workflow.

La implementación actual y sus pruebas son sintéticas; no admite PHI ni fuentes documentales externas sin un adaptador institucional aprobado.


### Handoffs explícitos de tareas — migración 0015

MEDFLOW permite solicitar una transferencia de responsabilidad entre roles sin mover automáticamente al propietario. La tarea pasa a `waiting_external`, pero conserva al responsable de origen. El rol receptor recibe la solicitud en `GET /core/v1/handoffs` y un actor distinto debe aceptarla o rechazarla. Al aceptar, la propiedad se transfiere en la misma transacción; al rechazar o cancelar, la tarea vuelve al responsable original. Mientras exista una solicitud pendiente, no se puede completar, escalar ni modificar la tarea mediante comandos normales.

Rutas Core:
- `POST /core/v1/tasks/{task_id}/handoffs` — solicitar handoff hacia `target_role_code`.
- `GET /core/v1/handoffs` — bandeja acotada al actor propietario o al rol receptor.
- `POST /core/v1/handoffs/{handoff_id}/respond` — aceptar o rechazar con versión esperada y motivo.
- `POST /core/v1/handoffs/{handoff_id}/cancel` — cancelar por el responsable de origen.

Las transiciones quedan versionadas y auditadas, con idempotencia, RLS y evento outbox transaccional. La función actual registra aceptación de custodia de la tarea, no confirmación clínica de lectura de SBAR ni un acuse del contenido asistencial. El enrutamiento es por rol, no por profesional individual; aún faltan temporizadores/SLA y expiración automática. La rama usa sólo fixtures sintéticos y no habilita PHI.

### Vencimientos durables de tareas — migración 0016

Los tasks que tienen `due_at` crean un evento durable `deadline_exceeded` junto con su transacción de creación. El worker interno reclama eventos vencidos con `FOR UPDATE SKIP LOCKED`, lease limitado y generación de fencing; confirma el evento a través del outbox o programa reintento con backoff exponencial. Tras agotar intentos, el evento pasa a `dead` y publica una señal de dead-letter. La finalización, cancelación o escalación del task cancela el evento pendiente o reclamado y limpia su lease.

El worker no cambia el estado de la tarea, no la reasigna, no completa actos clínicos ni modifica el encuentro: únicamente publica eventos operativos de vencimiento. La ejecución periódica requiere un scheduler institucional y un principal de servicio con `workflow.sla.process`; esta rama implementa el runtime y sus controles, pero no configura el cron de un hospital ni envía notificaciones externas. Ver [Durable Workflow & Task Runtime](docs/engineering/durable-workflow-task-runtime.md).


### Dynamic synthetic hospital operations

The synthetic hospital runtime now projects one complete first-replication event stream into a shared in-memory state model for encounters, beds, staff assignments and task queues. Arrival, assessment, diagnostics, admission, boarding, discharge and bed cleaning transitions produce versioned event records. The multi-replication KPI summary remains separate from this single operational replay; the runtime replay is a demonstrator trace, not an ensemble forecast.

Operational read endpoints:
- `GET /api/synthetic-hospital/state`
- `GET /api/synthetic-hospital/patients`, `/beds`, `/staff`, `/tasks` and `/events`

Synthetic command endpoint:
- `POST /api/synthetic-hospital/commands` — version-checked, idempotent `bed.assign`, `patient.discharge`, `task.update` and `staff.setAvailability` operations.

The commands and actorRole labels are demo controls, not production authorization. The runtime is volatile, synthetic-only and isolated from the PostgreSQL clinical Core and external systems. See [Operational Runtime](docs/architecture/synthetic-hospital-operational-runtime.md).


## Clinical evolution, contextual intelligence and automatic hospital census

This branch adds architecture, proposed ADRs, evidence and versioned contracts for:
- Clinical evolution via push-to-talk voice, writing, structured forms and hybrid reconstruction, with manual-only fallback.
- Separate immutable source evidence, normalized candidates, professional interpretation and attested clinical documents.
- Source-linked longitudinal patient timelines, temporal status, contradictory/stale fact handling and context bundles.
- Four governed census families: operational occupancy, service/care-team, disease cohort and capacity/workforce.
- Specialist request governance distinguishing acceptance, return for clarification, out-of-scope decline, not-indicated decision, redirect, capacity unavailable and immediate escalation.
- Adaptive completeness policies with risk-critical hard requirements, contextual/suggested/conditional fields, explicit exception states and emergency bypass.
- Non-punitive service/team learning measures rather than raw individual scores or incentives tied to note length, field count or referral volume.

Key architecture and evidence:
- [Clinical evolution and contextual intelligence](docs/architecture/clinical-evolution-and-context-intelligence.md)
- [Automatic hospital census and population intelligence](docs/architecture/automatic-hospital-census-and-population-intelligence.md)
- [Clinical request triage and governance](docs/architecture/clinical-request-triage-and-governance.md)
- [Clinical reasoning, census and documentation evidence](docs/research/clinical-reasoning-census-and-documentation-governance.md)
- [ADR-021 clinical evolution](docs/adr/ADR-021-clinical-evolution-and-contextual-intelligence.md)
- [ADR-022 automatic census](docs/adr/ADR-022-automatic-census-and-population-intelligence.md)
- [ADR-023 adaptive specialist triage](docs/adr/ADR-023-adaptive-clinical-request-triage.md)
- [Execution plan](docs/roadmap/clinical-intelligence-census-execution-plan.md)

Versioned contracts and positive/negative tests cover evolution drafts/reviews, census definitions/runs and specialist review responses. The implementation boundary remains explicit: these are architecture and contract artifacts, not production clinical document, census, consult or ASR runtime. No PHI is enabled and no AI output may autonomously diagnose, prescribe, triage, sign or approve.

### Interdisciplinary workforce and voice architecture

Carried forward from the earlier interdisciplinary increment:
- [Workforce and care coordination](docs/architecture/interdisciplinary-workforce-and-care-coordination.md)
- [Clinical interoperability adapters](docs/architecture/clinical-interoperability-adapter-platform.md)
- [Voice-first capture and data quality](docs/architecture/voice-first-clinical-capture-and-data-quality.md)
- [Workforce/interop/voice evidence](docs/research/workforce-interop-voice-evidence.md)
- [Implementation plan](docs/roadmap/interdisciplinary-interop-voice-implementation-plan.md)

The branch also carries the corresponding workforce, messaging, consultation, handoff, transport and voice-capture contract schemas and tests. Production endpoints, migrations, role workspaces, LIS/RIS/PACS connectors and ASR are still follow-on work.
