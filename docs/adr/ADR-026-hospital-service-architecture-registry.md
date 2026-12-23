# ADR-026 — Hospital Service Architecture Registry

- **Status:** Proposed; implementation and institutional validation pending.
- **Date:** 2026-12-22
- **Related:** ADR-008, ADR-011, ADR-013, ADR-014, ADR-018, ADR-019–025; Hospital Service Architecture Registry (HSAR).

## Context

MEDFLOW must represent a hospital's service catalogue, capabilities, workflows, organizational units, resources and integrations. Existing architecture already includes an institution-profile registry, organization/facility concepts, ADT, workflow, workforce and interoperability boundaries. Creating another independent organization registry would duplicate authority and create inconsistent configuration.

Hospital service, organizational unit, capability, workflow, software bounded context, product module and external system are different concepts. A service may span units; a capability may be shared by services; a software context may support multiple services. A department tree alone cannot express these relationships or the authority of external systems.

## Decision

1. Establish HSAR as the versioned institutional catalogue for service definitions, capabilities and typed relationships.
2. Keep institution, facility, organizational unit, identity, patient, encounter and workflow records owned by their existing bounded contexts. HSAR references these records; it does not duplicate them.
3. Model the registry as a typed graph with stable codes, immutable approved revisions, explicit institution/facility scope and auditable lifecycle.
4. Separate hospital service definitions from MEDFLOW bounded contexts and product modules. Do not create one microservice per hospital department.
5. Require each data element/transaction to declare an authoritative source, direction, mapping version, freshness and reconciliation owner. Do not infer a single source of truth for an entire vendor system.
6. Service approval and activation are separate from software deployment, permission grants, integration activation and write-back authorization.
7. Implement the registry inside the existing modular monolith and institution-controlled PostgreSQL boundary unless measured isolation/scaling needs justify extraction.
8. Require optimistic concurrency, idempotency, server-resolved tenant/facility/purpose authorization, forced RLS, append-only audit and transactional outbox for mutations.
9. Treat the JSON Schema as structural validation only. Referential integrity, authority uniqueness, graph consistency, authorization and approval separation require application/database tests.
10. Use the starter catalogue as a taxonomy, not as a claim that every hospital has every service or that local staffing, hours, targets or legal scope are known.

## Consequences

### Positive
- One governed catalogue links hospital operations to MEDFLOW software capabilities.
- Institution-specific variation can be represented by configuration rather than product forks.
- Data authority and integration responsibilities become explicit and reviewable.
- Registry revisions can be compared, exported and reproduced.

### Costs and risks
- Existing institution-profile and organization records must be reconciled before implementation.
- Graph validation and inherited configuration add complexity.
- Each institution must supply owners, approved service scope, data authority and policy evidence.
- A generic taxonomy cannot replace local legal, clinical and operational review.

## Rejected alternatives

- **One service per microservice:** rejected because organizational boundaries do not imply deployable boundaries and no measured operational need exists.
- **One generic department tree:** rejected because it cannot represent cross-unit capabilities, workflow ownership or source authority.
- **Duplicate institution/facility registry:** rejected because it would create competing identity and configuration sources.
- **Auto-activation from catalogue presence:** rejected because a catalogue entry is not authorization, commissioning or production readiness.
- **Vendor-level source-of-truth declaration:** rejected because authority differs by data element and transaction.

## Validation required before acceptance

- Repository inventory and ownership reconciliation for institution profiles, organization/facility, ADT, workflow and workforce.
- Schema conformance tests plus semantic graph and reference-integrity tests.
- Real PostgreSQL RLS, concurrency, audit, idempotency and recovery tests.
- Institutional review by service owners, privacy/security, quality/safety, legal and interoperability teams.
- Demonstrated import/export compatibility and rollback.
- No production activation until institution-specific commissioning gates pass.
