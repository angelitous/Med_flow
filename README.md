# MEDFLOW
**On-premises Hospital Operating & Intelligence System**

MEDFLOW is an integrated hospital operating and orchestration platform for healthcare institutions in Mexico. Its primary commercial design center is the public health sector; private institutions remain supported through governed configuration.

## Accepted product decisions (2026-12-16)
- Deployment: **on-premises**, inside an institution-controlled infrastructure boundary.
- Initial product: **integrated**, with a shared hospital core and connected patient journey.
- Automation: **adaptive**, bounded by action risk, institutional policy, authority, data freshness and human approval.
- Commercial priority: **public** institutions and health networks.

## Strategic thesis
MEDFLOW coordinates patient care, hospital operations, workforce, diagnostics, pharmacy, supply chain, finance, facilities, governance and institutional intelligence. It integrates with incumbent HIS/EHR/LIS/RIS/PACS/ERP/HR systems rather than requiring a big-bang replacement.

## Product domains
- Access, identity, admission, encounters and patient flow.
- Clinical workspace, documentation, care continuity and patient safety.
- Hospital command center, beds, transfers and discharge.
- Diagnostics, laboratory, imaging, procedures and operating rooms.
- Medication, pharmacy, supply chain, inventory and procurement.
- Workforce, scheduling, credentialing and supervision.
- Finance, revenue cycle, facilities and biomedical engineering.
- Quality, legal/governance, evidence and audit.
- Analytics, institutional intelligence and governed research.

## Product and architecture references
- [Definitive Architecture Baseline](docs/architecture/definitive-onprem-architecture.md)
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
Domain-oriented modular monolith first; institution-managed PostgreSQL and object storage; local outbox/workers; contextual authorization; source-of-truth registry; versioned integration adapters; local observability; governed analytical read models. No mandatory public SaaS control plane or internet dependency for core hospital workflows.

## Development
Requires Node.js 20 or newer. Run `npm test`.

## Safety and deployment status
Engineering prototype, not a validated medical device or production clinical system. Do not use for real patient care. No autonomous diagnosis, prescribing, treatment, triage override or clinical signing. Architecture documents describe target design; they do not imply that an on-prem installation, production database, identity federation, hospital integrations or clinical validation are provisioned.
