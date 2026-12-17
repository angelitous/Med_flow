# MEDFLOW
**On-premises Hospital Operating & Intelligence System**

MEDFLOW is an integrated hospital operating and orchestration platform for public healthcare institutions in Mexico. It connects patient access, clinical work, diagnostics, beds, workforce, resources, governance and institutional intelligence through shared contracts and workflows.

## Accepted decisions (2026-12-16)
- Deployment: **on-premises** inside an institution-controlled boundary.
- Initial product: **integrated** hospital workflow over a shared core.
- Automation: **adaptive**, bounded by risk, policy, authority, freshness and human approval.
- Commercial priority: **public** institutions and health networks.

## Current demonstrable prototype
The current branch includes a visual hospital command center with role-specific workspaces for hospital leadership, physicians, nursing, admissions, medical records, quality/safety, pharmacy and IT administration. It includes synthetic patient-flow records, bed state, task queues, operational indicators, governance/integration status and demonstrable task-state changes.

### Run locally
Requirements: Node.js 20+.

    npm test
    npm start

Open http://localhost:4173.

**Demo boundary:** role switching is a presentation feature, not institutional authentication. Data is synthetic and stored in process memory; it resets when the server stops. No real patient data, clinical decisions, external write-back or production integrations are supported.

## Architecture and contracts
- [Definitive on-prem architecture](docs/architecture/definitive-onprem-architecture.md)
- [Development contracts v1](docs/architecture/development-contracts.md)
- [JSON Schemas](contracts/v1/)
- [Hospital operating model](docs/architecture/hospital-operating-model.md)
- [Core domain model](docs/architecture/core-domain-model.md)
- [Capture, clinical record and situational intelligence](docs/architecture/capture-clinical-record-situational-intelligence.md)
- [Patient safety and medico-legal pathway](docs/architecture/patient-safety-medico-legal-pathway.md)
- [Prototype implementation roadmap](docs/roadmap/prototype-demo.md)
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