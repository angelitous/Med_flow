# MEDFLOW
**On-premises Hospital Operating & Intelligence System**

MEDFLOW is an integrated hospital operating and orchestration platform for public healthcare institutions in Mexico. It connects patient access, clinical work, diagnostics, beds, workforce, resources, governance and institutional intelligence through shared contracts and workflows.

## Accepted decisions (2026-12-16)
- Deployment: **on-premises** inside an institution-controlled boundary.
- Initial product: **integrated** hospital workflow over a shared core.
- Automation: **adaptive**, bounded by risk, policy, authority, freshness and human approval.
- Commercial priority: **public** institutions and health networks.

## Enterprise reference architecture (proposed)

The enterprise target architecture is documented separately from implementation status:
- [Global Healthcare Infrastructure Reference Architecture](docs/architecture/medflow-global-healthcare-infrastructure-reference-architecture.md) — product lines, runtime planes, domain ownership, data authority, interoperability, governed intelligence, security, resilience, delivery and company operations.
- [Enterprise Capability Map](docs/architecture/enterprise-capability-map.yaml) — machine-readable target capability and bounded-context catalogue.
- [ADR-032 — Enterprise Reference Architecture](docs/adr/ADR-032-enterprise-reference-architecture.md) — decision rationale, alternatives, consequences and validation gates.

These are target architecture documents, not a claim that every capability is implemented, validated or production-ready.

## Current demonstrable prototype

For the institutional evaluation objective, see the [Querétaro functional-prototype delivery and presentation plan](docs/roadmap/queretaro-institutional-prototype-delivery-plan.md). It defines the three demonstrable journeys, the distinction between synthetic/public evidence and uncalibrated assumptions, the audit disposition, the local presentation runbook and the gates before any institutional pilot.
The development branch includes a visual hospital command center with role-specific workspaces for hospital leadership, physicians, nursing, admissions, medical records, quality/safety, pharmacy and IT administration. It includes synthetic patient-flow records, bed state, task queues, operational indicators, governance/integration status and demonstrable task-state changes.

### Run locally
Requirements: Node.js 22 LTS+ for local development. The institutional container runs Node.js 26 LTS on Distroless Debian 13.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Open http://localhost:4173.

**Demo boundary:** role switching is a presentation feature, not institutional authentication. Data is synthetic and stored in process memory; it resets when the server stops. No real patient data, clinical decisions, external write-back or production integrations are supported.

### Recommended hospital-presentation environment

For a repeatable presentation, use the isolated Docker Compose environment rather than `npm start` alone. It starts MEDFLOW in explicit DEMO mode with a dedicated PostgreSQL database for synthetic encounters, beds, transfers, Workforce records and the task queue with append-only task history.

**Windows (PowerShell):**

```powershell
powershell -ExecutionPolicy Bypass -File .\deployment\start-demo.ps1
```

**Stop without deleting synthetic records:**

```powershell
powershell -ExecutionPolicy Bypass -File .\deployment\stop-demo.ps1
```

The launcher creates `deployment/demo.env` with local-only random credentials when it does not exist, starts the isolated stack, checks the main pages and APIs, and opens `http://127.0.0.1:4173/`. The stop script preserves the PostgreSQL volume. Do not expose this loopback-only DEMO stack to a hospital network or enter patient information.

Presentation workspaces:
- [Hospital command center](http://127.0.0.1:4173/)
- [Persisted synthetic operations](http://127.0.0.1:4173/synthetic-operations.html)
- [Synthetic hospital and scenario laboratory](http://127.0.0.1:4173/synthetic-hospital.html)
- [Querétaro strategic planning laboratory](http://127.0.0.1:4173/strategic-planning.html)

The command center task board reads the PostgreSQL-backed synthetic queue. Nine stable seed tasks load across the three modeled hospitals, and a requested consultation automatically creates a specialist follow-up task, while synthetic encounter discharge creates a quality follow-up task; both are linked to the encounter in their originating database transaction. DEMO users can advance tasks assigned to their selected role; Direction / IT can reassign or supervise. Each state change uses optimistic versioning, idempotency and append-only task events. For a read-only runtime check run `npm run medflow:demo:smoke` while the stack is running. CI creates and completes a task, runs a synthetic encounter through transfer and discharge, restarts the application container and verifies that both histories remain queryable from PostgreSQL.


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
- [Assumptions and evidence status](docs/research/core-assumptions-register.md)

## Product strategy and roadmap
- [Integrated intelligence platform strategy](docs/strategy/integrated-intelligence-platform-strategy.md)
- [Hospital operating system strategy](docs/strategy/hospital-operating-system.md)
- [Mexico market and positioning](docs/strategy/mexico-market-and-positioning.md)
- [Product and business blueprint](docs/product/medflow-product-blueprint.md)
- [Implementation roadmap](docs/roadmap/implementation-roadmap.md)
- [Public hospital deployment plan](docs/roadmap/hospital-first-deployment.md)

## Existing product/engineering documents
- [Hospital Service Architecture Registry](docs/architecture/hospital-service-architecture-registry.md) — proposed institution-scoped service/capability graph; references existing organization, facility, workflow and source-authority records rather than duplicating them.
- [Hospital Service Definition v1](contracts/v1/hospital-service-definition.schema.json) — structural contract for a versioned institutional service catalogue entry.
- [ADR-026 — Hospital Service Architecture Registry](docs/adr/ADR-026-hospital-service-architecture-registry.md) — lifecycle, ownership, authority and activation boundaries.

- [Engineering contract standard](docs/architecture/contracts-and-pathway-engineering-standard.md)
- [Definitive on-prem architecture](docs/architecture/definitive-onprem-architecture.md)
- [Development contracts v1](docs/architecture/development-contracts.md)
- [JSON Schemas v1](contracts/v1/)
- [JSON Schemas v2 — proposed, not active for external production exchange](contracts/v2/)
- [Hospital operating model](docs/architecture/hospital-operating-model.md)
- [Core domain model](docs/architecture/core-domain-model.md)
- [Capture, clinical record and situational intelligence](docs/architecture/capture-clinical-record-situational-intelligence.md)
- [Patient safety and medico-legal pathway](docs/architecture/patient-safety-medico-legal-pathway.md)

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


## PISET — Economic, epidemiological and territorial intelligence

The PISET workspace at `/core/piset.html` extends the governed census and institutional Core with aggregate epidemiological, economic and territorial intelligence.

Implemented:
- Synthetic PISET workspace linked from the command center; demo values are fictional and in-memory.
- Institutional Core routes for overview, source/import batch summaries, aggregate JSON ingestion and human alert review.
- PostgreSQL `intelligence` schema and migrations 0019–0022 plus migrations 0023–0025 for operational bed-capacity, expanded resource small-cell suppression and explicit epidemiological denominator provenance: forced RLS, tenant/facility/purpose partitioning, idempotency, provenance, audit, small-cell suppression and identifier screening.
- Separate incident/prevalent disease counts and population denominators; disease observations explicitly declare `denominator_source_code`, and crude rates require exact source, geography and reporting-period matching.
- Separate cost, budget, expenditure, tariff and compensation measures.
- Candidate alert generation, explicit limitations, versioned human review and audit.
- Read-only internal `MEDFLOW_BED_LEDGER` projection for facility-wide bed totals under operations purpose, implemented in migration 0023. It uses a dedicated NOLOGIN aggregate function owner, FORCE RLS, no direct PISET access to assignment rows, reconciliation status and minimum-cell suppression.
- Workforce, pharmacy, diagnostics-equipment and finance can display curated aggregate observations with geography/dimension/source/period preserved; resource preview is bounded at 200 rows with explicit total/truncation metadata. Live HR/payroll, pharmacy lot/expiry, biomedical CMMS and ERP/ledger connectors are not implemented. The UI never converts missing integrations into numeric zero.
- PISET commissioning runbook, source register, indicator registry, alert catalogue, ADR-023, ADR-024 and architecture specification.

Open locally:
- `http://localhost:4173/core/piset.html`

For institutional commissioning and exact permissions, environment configuration, API contracts and data boundaries, see [PISET commissioning runbook](docs/runbooks/piset-institutional-commissioning.md).

**Delivery boundary:** no live external INEGI/SINBA/SINAVE/CLUES/IMSS/ISSSTE connector is activated. The internal bed adapter is usable only when the institution has provisioned MEDFLOW's bed ledger and formally designated it as the assignment system of record; it is not an external HIS/ADT feed. Aggregate public/institutional packages are uploaded by an authorized data steward. Official GIS polygons, travel-time accessibility models, governed case-definition approval registry, direct INEGI/SINBA/SINAVE refresh, full TDABC cost capture and intervention-effect evaluation remain future work. The current workspace is suitable for controlled engineering demonstration and synthetic/public aggregate validation; it is not a live surveillance service or a clinical production release. Do not import PHI or use the prototype to direct clinical care.

## First institutional demo integration

The command-center and synthetic-campus browser workspaces are coordinated through a shared local demo manifest and a single reset operation. Their synthetic datasets remain deliberately separate: no patient, bed or task synchronization is implied, and neither workspace writes to the authenticated clinical Core or external hospital systems. See the [First Institutional Demo Runbook](docs/engineering/first-institutional-demo-runbook.md) for the presentation sequence, reset behavior and evidence boundaries.

## Supervised engineering control loop

MEDFLOW includes a deterministic local backlog validator and execution planner. It checks dependency closure, required evidence and approval gates, then reports queued work by priority:

```bash
npm run medflow:engineering:loop
npm run medflow:engineering:loop -- --json
npm run medflow:engineering:loop -- --check
npm run medflow:engineering:loop -- --limit=1
```

The planner does not write source code, merge pull requests, approve clinical/legal/institutional work or deploy systems. A separate supervised engineering process performs implementation, records stable evidence and requests the relevant independent approvals. See the [closed-loop engineering operating model](docs/engineering/closed-loop-development-system.md), [machine-readable backlog](docs/roadmap/closed-loop-engineering-backlog.json), [research basis](docs/research/closed-loop-engineering-evidence.md) and [current mainline integration snapshot](docs/architecture/integration-train-snapshot-20261223-mainline.json). The 2026-12-22 PR graph files are retained as historical snapshots, not current repository state.

## Three-hospital Querétaro network simulation

The synthetic-hospital bounded context now exposes a second, network-level model with three independently scoped public-hospital profiles: Hospital General de Querétaro (SESEQ), Hospital General Regional No. 1 (IMSS) and Hospital General Querétaro (ISSSTE). The reference capacity totals 501 censable bed slots, 117 consultorios and 22 operating rooms. Published figures retain field-level provenance; unreported staffing, department allocation, occupancy and throughput are marked as synthetic assumptions.

The API is mounted in the existing demo process:

- `GET /api/synthetic-hospital/network/manifest` — model versions, source provenance, limits and scenarios.
- `GET /api/synthetic-hospital/network/overview` — consolidated network capacity and activity.
- `GET /api/synthetic-hospital/network/hospitals` — institution-separated summaries.
- `GET /api/synthetic-hospital/network/hospitals/{hospitalId}/state` — hospital-specific operational projection.
- `GET /api/synthetic-hospital/network/hospitals/{hospitalId}/beds`, `/patients`, `/staff`, `/departments`, `/events` — synthetic resource inventories and projections.
- `POST /api/synthetic-hospital/network/run` — execute the same scenario over all three hospitals with a deterministic seed, 1–50 replications and a 1–168 hour horizon.
- `POST /api/synthetic-hospital/network/reset` — restore the initial synthetic baseline.

Example:

```bash
curl -s http://localhost:4173/api/synthetic-hospital/network/overview
curl -s -X POST http://localhost:4173/api/synthetic-hospital/network/run \
  -H "content-type: application/json" \
  -d '{"scenarioId":"demand-surge","seed":20261223,"replications":10,"horizonHours":24}'
```

All generated patients, encounters, staff and events are synthetic. The network is in-memory, does not write to the authenticated clinical Core or external hospital systems, and is not a calibrated digital twin or operational forecast. The three institutions are representative profiles, not an exhaustive list of all public hospitals in the state. See [Querétaro three-hospital simulation](docs/engineering/queretaro-three-hospital-simulation.md) for source lineage, assumption boundaries and calibration gates.

## State resident population frame — Querétaro (EIC 2025)

The synthetic environment now includes a statewide aggregate population frame anchored to INEGI's 2025 Encuesta Intercensal: 2,599,947 residents in private dwellings and approximately 6,900 in collective dwellings (approximately 2,606,847 residents total). The frame preserves the 18 age bands and sex margins as 36 weighted demographic cells. The 6.9-thousand collective-dwelling component remains an approximate, unstratified bucket.

The hospital's operational demo cohort is 144 synthetic patient/encounter references, three times the previous 48-record sample. These records are not the statewide population and are not clinical records. Population totals do not imply hospital occupancy, demand or utilization. See [Querétaro state population-frame methodology](docs/engineering/hospital-population-frame.md) and [evidence E-020](docs/research/evidence-register.md).

## Querétaro statewide health-system registry

The demo now exposes a read-only, source-backed registry for the 18 municipalities, four SESEQ sanitary jurisdictions, CLUES establishment identities, service/schedule metadata, census localities, documented referral edges, facility-specific capacity evidence and institutional resource scopes.

- `GET /api/health-system/overview` — registry coverage and evidence completeness.
- `GET /api/health-system/municipalities` and `/jurisdictions` — official geographic summaries.
- `GET /api/health-system/facilities` and `/facilities/{CLUES}` — provider-separated establishment records.
- `GET /api/health-system/localities` and `/catchments` — census geography and explicitly sourced service-area assignments.
- `GET /api/health-system/infrastructure-observations`, `/referrals` and `/resources` — dated evidence, directed referral relationships and institution-level aggregates.
- `node scripts/health-system-import.js --help` — offline import of CLUES, SESEQ, ITER, capacity and referral exports with SHA-256 input manifests.

**Evidence boundary:** the current seed contains 17 selected facility records, not the complete statewide CLUES catalogue. No full CLUES or ITER export has yet been imported; no official facility catchments are asserted; unverified facility capacity remains `null`. Institutional populations are not summed as unique people, service flags are not converted into capacity, and SESEQ jurisdiction is not treated as an exclusive catchment. See [Querétaro health-system registry](docs/engineering/queretaro-health-system-registry.md) and [source manifest](data/health-system/source-manifest.json).

## Governed diagnostic evidence maturation

The Clinical Intelligence bounded context includes a deterministic, pure evidence-maturation component. It distinguishes source-linked observations from clinician-owned diagnostic hypotheses and clinician-adjudicated outcomes. It evaluates provenance, verification state, chronology, corrections, evidence recency, independent source groups, required domains and institution-defined thresholds.

The only outputs are review states: `not_assessable`, `evidence_gathering`, `discordant` and `review_ready`. The component does not produce a diagnosis or disease probability, mutate a patient diagnosis, issue an order, trigger treatment, or authorize model-training eligibility. It has no HTTP route, database migration, external connector, model-inference endpoint or clinical activation.

Any future workflow must obtain an authenticated, versioned institutional policy and undergo separate authorization, RLS, audit, clinical-safety and local validation review. A clinician's acceptance of a suggestion is not an independent reference standard. See [ADR-054](docs/adr/ADR-054-governed-diagnostic-evidence-maturation.md) and [Diagnostic Evidence Maturation](docs/architecture/diagnostic-evidence-maturation.md).

## Integration validation for contributors

Run `npm test` for the unit, API and PostgreSQL integration suites, and `npm run integration:check` to validate the module catalog, dependency order, cross-domain ownership, merge-plan baseline and staged branch references. The health-system importer is an offline operation: `npm run health-system:import -- --help` shows accepted source-file inputs and output options. Do not treat a passing synthetic simulation or a partial public-source registry as an operational hospital capacity assessment.


## Synthetic intervention and hospital stress laboratory

MEDFLOW includes a reproducible intervention and stress-testing harness for the synthetic hospital prototype. It covers demand surges, workforce shortage/reinforcement, bed saturation, diagnostic delays/outage, centre shifts and data-quality faults. Scenario design combines baseline, one-factor-at-a-time, pairwise covering arrays and a compound extreme case.

- Run a fast check: `npm run simulation:interventions:smoke`
- Run the stress campaign: `npm run simulation:interventions:stress`
- Read the protocol: [Synthetic Intervention Validation Protocol](docs/research/synthetic-intervention-validation-protocol.md)
- Read the simulation model: [Synthetic Hospital Simulation Methodology](docs/research/synthetic-hospital-simulation-methodology.md)
- Demo API: `GET /api/synthetic-hospital/intervention-lab/scenarios` and `POST /api/synthetic-hospital/intervention-lab/run`.

The current laboratory generates only synthetic operational/workflow cases and data-quality perturbations. It does **not** simulate treatment effects, diagnoses or independent clinical outcomes. Its cases are evaluation-only (`trainingEligible=false`, `clinicalUseEligible=false`); passing the stress suite is not clinical validation or authorization for patient-care use.

## External data-source onboarding

The branch includes a governed, read-only registry for nine external research/simulation sources and a local metadata-staging CLI. The registry is available in DEMO at GET /api/data-sources; it does not imply an upstream connection.

See docs/runbooks/data-source-access-and-staging.md for Synthea, DGIS/SINBA, ENSANUT, MIMIC-IV, eICU-CRD, eICU Demo, CMS SynPUFs and OHDSI Eunomia access boundaries and staging instructions.

Commands:

    npm run medflow:data-sources -- list
    npm run medflow:data-sources -- check --source=eicu_demo
    npm run medflow:data-sources -- stage --source=synthea --path=/absolute/path/to/package --version=<pinned-release>

Restricted PhysioNet packages additionally require a local operator attestation after the individual user has completed credentialing, CITI training and the DUA. Staging creates only a SHA-256 manifest; it does not parse or import raw rows, grant clinical Core write access, or authorize model training.



## Automated research data-source acquisition (local staging)

The Windows acquisition runner downloads supported public source packages, calculates local SHA-256 digests, and creates local source-versioned staging manifests. Raw files remain outside Git and are not uploaded to GitHub or external services.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\data-source-download.ps1 -Root "C:\MEDFLOW\data\raw" -SyntheticPatients 500
```

The same PowerShell run also generates and audits synthetic MIMIC-IV/eICU packages (500 persons by default). Change the count with `-SyntheticPatients 1000`; use `-SkipSyntheticCriticalCare` only when you explicitly do not need the synthetic stand-in. After individual PhysioNet credentialing, CITI training and acceptance of the relevant DUA, add `-IncludeRestricted` to acquire MIMIC-IV 3.1 and full eICU-CRD 2.0 using the official resumable/checksum-verifying client. This runner does not load rows into PostgreSQL, PISET or the clinical Core; source-specific parsers, QA and governance approval remain separate gates. See [Automated Acquisition Runbook](docs/runbooks/data-source-automated-acquisition.md).


## Synthetic MIMIC-IV and eICU critical-care packages (credentialing pending)

While individual PhysioNet access is pending, MEDFLOW can generate deterministic, source-shaped synthetic packages for the selected MIMIC-IV 3.1 and eICU-CRD 2.0 table subsets. This exercises file layouts, identifier relationships, offsets, interface missingness, data-quality checks and ETL/load tooling; it does not create clinical ground truth or reproduce restricted records.

```powershell
npm run medflow:data-synthetic-critical-care -- --profile=both --patients=500 --seed=20261225 --hospitals=208 --units=335 --periodic-minutes=5 --interface-profile=source-default
```

The generator supports `--interface-profile=complete|sparse|offline` for controlled missing-interface stress. Each generation performs a streaming post-write package audit. Recheck an existing package without regenerating it:

```powershell
npm run medflow:data-synthetic-critical-care -- --audit-only
```

Output is written to the ignored local path `.local/medflow-data-sources/synthetic-critical-care/`. The methodology and parameter provenance are recorded in [Synthetic Critical-Care Dataset Methodology](docs/research/synthetic-critical-care-dataset-methodology.md). Synthetic packages are not imported into the institutional clinical Core and must not be used to claim clinical model performance. APACHE result/prediction tables are emitted as headers only, without fabricated scores or predictions.


## Data acquisition and ingestion resilience

The resumable downloader, archive-integrity gates, idempotent batch contract, late-arrival handling, PostgreSQL rollback/restart test and SHA-256 provenance chain are documented in [`docs/runbooks/data-acquisition-ingestion-resilience.md`](docs/runbooks/data-acquisition-ingestion-resilience.md). Run the local synthetic campaign with `npm run medflow:data-acquisition-resilience`.

## PISET workforce assignment aggregate

PISET now reads a tenant/facility/service-scoped aggregate of active workforce assignment records through a dedicated read-only SQL projection. Only service code, role code and count are returned; assignment groups below five are suppressed. The count is not unique-person headcount, FTE, scheduled-shift coverage or a staffing adequacy metric. See [ADR-034](docs/adr/ADR-034-piset-workforce-aggregate.md) and the [PISET operational census adapter design](docs/architecture/piset-operational-census-adapters.md).
