# ADR-032 — MEDFLOW Enterprise Reference Architecture and Product Composition

- **Status:** Proposed for architecture review
- **Date:** 2026-12-22
- **Decision owners:** Product, Engineering, Clinical Safety, Security/Privacy, Quality/Regulatory and Delivery
- **Related decisions:** ADR-008 through ADR-031; see the architecture and company documents.

## Context

MEDFLOW is evolving from a hospital-centered prototype into a product platform intended to serve public and private institutions, hospital groups and health networks. Existing repository work establishes an on-premises modular core, institutional identity and scope, durable workflows, evidence custody, partner integration, institutional bootstrap, operational intelligence and network-operator patterns.

The enterprise design must connect these capabilities without creating a central shadow EHR, a customer-specific source fork or a premature microservice estate. It must support local institutional operation, authorized federation and a vendor-operated product lifecycle as separate trust boundaries.

## Decision

Adopt the enterprise composition defined in docs/architecture/medflow-global-healthcare-infrastructure-reference-architecture.md.

1. **One platform, independently activatable product lines.** MEDFLOW OS, Network, Intelligence, Access, Research and Infrastructure Operations share contracts and governance foundations. Product packaging does not create duplicate data ownership.
2. **Three runtime trust planes.** Institution Execution Plane owns local operations and clinical custody; Federated Network Coordination handles explicitly permitted cross-site processes; MEDFLOW Operator Control Plane manages signed software/configuration and minimized service telemetry. Engineering/Governance remains a separate company environment.
3. **On-premises-first local authority.** Local critical workflows cannot depend on vendor cloud or network control-plane availability. Institution-owned keys, backup, restore and data export are commissioning requirements.
4. **Modular monolith first.** Keep transactional domain operations in the existing Ports-and-Adapters modular core. Separate workers for durable/asynchronous or resource-intensive work. Extract services only with measured scaling, fault, security or release-boundary evidence and a supported operations model.
5. **Domain-owned data and contract-first integration.** One bounded context owns each write model. Partner standards are adapted at explicit ports. Outbox/inbox, idempotency, schema versioning and reconciliation are mandatory across asynchronous boundaries.
6. **No default central PHI replication.** Network and operator services receive the minimum permitted data. Cross-site coordination uses opaque references, explicit authorization, acknowledgement and local receiving-institution policy.
7. **Governed intelligence.** Predictive clinical functions and digital-twin maturity are individually defined, intended-use controlled and validated. Clinical feedback is immutable evidence for offline evaluation; it never hot-updates production models.
8. **Configuration, not forks.** Institution and country variation is represented through versioned profiles, mappings, policies and adapter contracts. Production activation requires institutional approval and commissioning evidence.

## Consequences

### Positive

- Keeps the initial runtime supportable for institutions with constrained IT capacity.
- Makes the product portfolio commercially extensible without fragmenting the platform.
- Protects institutional data authority and allows network-level coordination.
- Creates consistent deployment, upgrade, security and validation gates.
- Lets specialized capabilities scale independently when real evidence justifies extraction.

### Costs and trade-offs

- Requires disciplined domain ownership and architecture review.
- Cross-domain workflows need durable saga/reconciliation logic.
- Institution-specific mapping and terminology remain real implementation work; discovery can reduce, not eliminate, it.
- Federated coordination is more complex than copying all data into one central database.
- Multi-product commercial packaging requires clear entitlements, support boundaries and cost attribution.

### Rejected alternatives

- **Central cloud EHR/data lake:** conflicts with on-premises-first and institutional custody requirements and creates a high-value central failure/exfiltration domain.
- **Premature microservices:** adds distributed transactions, deployment, observability and on-call complexity before scale evidence exists.
- **One monolithic all-domain schema with shared writes:** hides ownership and creates coupling.
- **Customer-specific code forks:** increase upgrade, security and validation costs.
- **Unrestricted autonomous clinical AI:** crosses clinical authority and safety boundaries without adequate evidence or approval.

## Implementation rules

- The reference architecture is a target; existing capability status remains governed by the relevant implementation and commissioning records.
- No new domain may bypass the ownership matrix in core-domain-boundaries.md.
- No partner connector is activated without the lifecycle in clinical-interoperability-adapter-platform.md and the partner conformance harness.
- No network-plane feature may add PHI to the control plane by default.
- Any service extraction requires a separate ADR and operational readiness review.
- Any clinical predictive feature requires a separate intended-use, hazard, regulatory and validation record.

## Validation required

- Synthetic multi-node partition and reconciliation simulation.
- Tenant/facility/purpose isolation and authorization-negative tests.
- Outbox/inbox duplicate, delayed and reordered delivery tests.
- Partner adapter conformance, mTLS, egress and certificate-rotation tests.
- On-prem backup/restore and vendor-control-plane outage drills.
- Network-plane data-minimization and telemetry disclosure review.
- Product-line unit-economics and support-cost measurement during pilots.
