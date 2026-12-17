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

## Simulation-first Core laboratory

The `simulation/core/` laboratory adds executable experiments for synthetic identity and authorization, transaction/outbox/inbox semantics, evidence provenance and human-attestation gates, the operational admission journey, bounded state exploration and discrete-event capacity sensitivity.

```bash
npm test
npm run simulation:core
npm run simulation:core -- --seed=20261216 --replications=60 --out=simulation/core/output
```

The runner exports `results.json`, `scenarios.json`, `metrics.csv`, `failures.json` and `reproduction-manifest.json`. Defaults use 30 independent replications for each of three synthetic queue scenarios and nine one-factor-at-a-time sensitivity experiments. No arrival rate or service-time value is represented as a Mexican hospital measurement.

See [Simulation laboratory](simulation/core/README.md), [methodology](docs/research/simulation-methodology.md), [initial P0/P1 experiment status](docs/governance/p0-p1-simulation-risk-register.md) and [traceability matrix](docs/governance/p0-p1-requirements-traceability.md).

**Evidence boundary:** in-memory simulations and bounded state exploration do not prove PostgreSQL behavior, institutional identity security, durable evidence, partner interoperability, production capacity, legal compliance or clinical safety. The TLA+ specification is supplied, but TLC has not yet been executed. Synthetic data are not clinical validation. Do not use real patient data with this laboratory.

## Engineering baseline and governance
- [Master engineering execution plan](docs/roadmap/master-engineering-execution-plan.md)
- [ADR-008 — on-prem integrated architecture](docs/adr/ADR-008-onprem-integrated-hospital-operating-system.md)
- [ADR-009 — CloudEvents wire envelope](docs/adr/ADR-009-cloudevents-wire-envelope.md)
- [ADR-010 — JSON Schema conformance CI](docs/adr/ADR-010-json-schema-conformance-ci.md)
- [ADR-011 — modular monolith and ports/adapters](docs/adr/ADR-011-core-modular-monolith-and-ports-adapters.md)
- [ADR-012 — simulation-first validation boundary](docs/adr/ADR-012-simulation-first-validation-boundary.md)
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
- [Structured scoping review](docs/research/core-architecture-systematic-review.md)
- [Architecture comparison](docs/research/architecture-comparison.md)
- [Simulation methodology](docs/research/simulation-methodology.md)
- [Requirements-to-tests traceability](docs/governance/p0-p1-requirements-traceability.md)
- [Assumptions and evidence status](docs/research/core-assumptions-register.md)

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

The GitHub Actions schema tests compile the registered Draft 2020-12 contracts with Ajv and run positive/negative fixtures; the Core simulation runner is also a CI gate. These checks are engineering evidence, not a safety case, security certification or proof of institutional readiness.
