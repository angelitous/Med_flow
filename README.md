# MEDFLOW
**Healthcare Operations & Intelligence Infrastructure**

MEDFLOW is a multi-tenant platform in development for public and private healthcare organizations. Its initial product is an integrated operational, clinical-documentation and governance pilot. Its long-term ambition is governed healthcare intelligence and research.

## Product foundation
- **Operations:** admission, census, capacity, administrative workflows and task ownership.
- **Capture:** structured forms, documents, images and audio-to-draft workflows with provenance and human review.
- **Clinical documentation:** longitudinal encounter records, versioned notes and explicit uncertainty/missingness.
- **Patient safety:** seven-stage pathway and ten configurable Safety Hooks.
- **Governance:** consent/purpose, evidence ledger, audit, correction history and retention controls.
- **Intelligence:** governed operational metrics, population health, cohorts and research lineage.

## Architecture
Modular monolith first, domain-oriented boundaries, PostgreSQL system of record, tenant isolation, transactional outbox, versioned events, object storage for source assets and explicit interoperability adapters. See:
- [Product & Business Blueprint](docs/product/medflow-product-blueprint.md)
- [Foundational Architecture](docs/architecture/foundational-architecture.md)
- [Core Domain Model](docs/architecture/core-domain-model.md)
- [Domain Catalog](docs/architecture/domain-catalog.yaml)
- [Implementation Roadmap](docs/roadmap/implementation-roadmap.md)
- [Data Governance & Mexico](docs/governance/data-governance-and-mexico.md)
- [Patient Safety & Medico-Legal Pathway](docs/architecture/patient-safety-medico-legal-pathway.md)

## Development
Requires Node.js 20 or newer. Run `npm test`.

## Safety and deployment status
Engineering prototype only, not a validated medical device or production clinical system. Do not use for real patient care. No autonomous diagnosis, prescribing, clinical signing or treatment decisions. Institutional security, legal, privacy, clinical governance and validation approvals are required before production. Architecture documents describe target design; they do not imply Supabase, Vercel, external EHRs or production infrastructure are connected or deployed.
