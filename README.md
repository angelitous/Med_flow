# MEDFLOW
**Hospital Operating & Intelligence System**

MEDFLOW is a multi-tenant platform in development for public and private healthcare institutions. It is designed as a hospital-wide operating and orchestration layer: connecting patient care, hospital operations, workforce, diagnostics, pharmacy, supply chain, finance, facilities, governance and institutional intelligence.

## Strategic thesis
MEDFLOW is not another standalone EHR. It coordinates the hospital's workflows and integrates with existing HIS/EHR/LIS/RIS/PACS/ERP/HR systems. The architecture covers the full hospital from the outset, while deployments activate capabilities progressively through measurable workflows.

## Product domains
- Access, patient identity, admission and encounter management.
- Clinical workspace, documentation, care continuity and patient safety.
- Hospital command center, bed management and patient flow.
- Diagnostics, laboratory, imaging, procedures and operating rooms.
- Medication, pharmacy, supply chain, inventory and procurement.
- Workforce, scheduling, credentialing, supervision and education.
- Finance, revenue cycle, facilities and biomedical engineering.
- Quality, legal/governance, evidence, audit and compliance workflows.
- Analytics, population health, research and model governance.

## Product and architecture references
- [Hospital Operating System Strategy](docs/strategy/hospital-operating-system.md)
- [Mexico Market Context & Positioning](docs/strategy/mexico-market-and-positioning.md)
- [Foundational Architecture](docs/architecture/foundational-architecture.md)
- [Hospital Operating Model & Service Boundaries](docs/architecture/hospital-operating-model.md)
- [Core Domain Model](docs/architecture/core-domain-model.md)
- [Domain Catalog](docs/architecture/domain-catalog.yaml)
- [First Hospital Deployment Plan](docs/roadmap/hospital-first-deployment.md)
- [Implementation Roadmap](docs/roadmap/implementation-roadmap.md)
- [Data Governance & Mexico](docs/governance/data-governance-and-mexico.md)
- [Patient Safety & Medico-Legal Pathway](docs/architecture/patient-safety-medico-legal-pathway.md)

## Architecture
Domain-oriented modular monolith first; PostgreSQL system of record; mandatory tenant isolation; contextual authorization; transactional outbox and versioned events; object storage for source assets; integration adapters; governed analytical read models. Services are extracted only when scale or isolation justifies it.

## Development
Requires Node.js 20 or newer. Run `npm test`.

## Safety and deployment status
Engineering prototype, not a validated medical device or production clinical system. Do not use for real patient care. No autonomous diagnosis, prescribing, clinical signing or treatment decisions. Institutional security, legal, privacy, clinical governance and validation approvals are required before production. Architecture documents describe target design; they do not imply that production infrastructure or hospital integrations are deployed.
