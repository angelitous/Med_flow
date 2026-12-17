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

    npm install
    npm test
    npm start

Open http://localhost:4173.

**Demo boundary:** role switching is a presentation feature, not institutional authentication. Data is synthetic and stored in process memory; it resets when the server stops. No real patient data, clinical decisions, external write-back or production integrations are supported.

## Engineering baseline and governance
- [Master engineering execution plan](docs/roadmap/master-engineering-execution-plan.md)
- [Accepted architecture ADR-008](docs/adr/ADR-008-onprem-integrated-hospital-operating-system.md)
- [Event interoperability ADR-009](docs/adr/ADR-009-cloudevents-wire-envelope.md)
- [JSON Schema validation ADR-010](docs/adr/ADR-010-json-schema-conformance-ci.md)
- [Primary evidence register](docs/research/evidence-register.md)
- [Preliminary risk register](docs/governance/risk-register.md)
- [Engineering contract standard](docs/architecture/contracts-and-pathway-engineering-standard.md)
- [Mexico data governance assessment](docs/governance/data-governance-and-mexico.md)

## Architecture and product
- [Definitive on-prem architecture](docs/architecture/definitive-onprem-architecture.md)
- [Development contracts v1](docs/architecture/development-contracts.md)
- [JSON Schemas v1](contracts/v1/)
- [JSON Schemas v2 — proposed, not active for external production exchange](contracts/v2/)
- [Hospital operating model](docs/architecture/hospital-operating-model.md)
- [Core domain model](docs/architecture/core-domain-model.md)
- [Capture, clinical record and situational intelligence](docs/architecture/capture-clinical-record-situational-intelligence.md)
- [Patient safety and medico-legal pathway](docs/architecture/patient-safety-medico-legal-pathway.md)
- [Implementation roadmap](docs/roadmap/implementation-roadmap.md)
- [Public hospital deployment plan](docs/roadmap/hospital-first-deployment.md)

## Architecture rules
- Domain-oriented modular monolith first; workers can scale independently when evidence supports it.
- Every institution-owned record is tenant-scoped; facility scope and authorization are explicit.
- Domains own their write models; cross-domain communication uses commands and versioned events.
- Clinical source material is preserved; extracted content remains candidate/draft until reviewed.
- Event consumers and commands must be idempotent and recoverable.
- Missing, stale or unavailable data is explicit; it never increases automation authority.
- Command center is a read model, not a competing system of record.
- Core workflows must run inside the hospital LAN without mandatory public SaaS dependencies.

## Safety and deployment status
Engineering demonstration only. Not validated for patient care, not a medical device, and not certified compliant. No autonomous diagnosis, prescribing, treatment, triage override or clinical signing. An on-prem deployment, institutional identity provider, durable database, real integrations, security acceptance and clinical validation are not implied by this repository.

The GitHub Actions schema tests are an engineering gate for JSON Schema structure and fixtures, not a safety case, security certification or proof of institutional readiness.
