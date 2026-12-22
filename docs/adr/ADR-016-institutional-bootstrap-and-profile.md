# ADR-016 — Institutional bootstrap and configuration profiles

- **Status:** Accepted for v0.1 architecture and implementation slice.
- **Date:** 2026-12-18.
- **Decision owners:** MEDFLOW architecture.
- **Scope:** on-premises installation and institution-specific adaptation.

## Context

MEDFLOW targets public healthcare institutions with heterogeneous facilities, workflows, identity providers and incumbent systems. Customer-specific forks and implicit network discovery would increase installation cost, create configuration drift and risk unauthorized access or unsafe clinical write-back.

## Decision

1. Introduce an Institutional Bootstrap & Adaptation Plane separate from clinical domain write models.
2. Represent institution/facility/system declarations as a strict, versioned, non-secret JSON profile.
3. Separate product defaults, institution profile and facility/workflow overrides with deterministic precedence and immutable configuration revisions.
4. Discover only explicitly registered and allowlisted endpoints. FHIR v0.1 uses the standard CapabilityStatement metadata interaction, bounded to HTTPS GET, no authorization header, no redirects, timeout and size limit.
5. Keep all integrations disabled or discovery-only until institution-owned mapping, authorization, source-of-truth and workflow acceptance gates pass.
6. Prohibit automatic network scanning, credential guessing, patient identity matching and write-back in v0.1.
7. Keep installation topology simple: Node application + institution-managed PostgreSQL, local workers and institution-controlled identity/storage. The demonstration Compose file is loopback-only and not a production deployment.
8. Keep the clinical Core independent from bootstrap configuration. Bootstrap can propose and validate settings; only governed administration commands may persist and promote production configuration in a future increment.

## Consequences

**Positive**
- Repeatable deployments without per-hospital source forks.
- Faster local startup and early compatibility discovery.
- Explicit ownership, provenance and approval gates for institutional configuration.
- Lower attack surface than scanning or credential discovery.
- Path to automated facility import, identity onboarding and integration adapters.

**Trade-offs**
- Initial commissioning still requires institutional input and human acceptance.
- FHIR metadata does not prove transaction-level interoperability.
- Non-FHIR systems require dedicated adapters.
- v0.1 does not yet provide a setup UI or durable profile registry.

## Rejected alternatives

- Scan hospital subnets and infer system roles: rejected due security, reliability and authorization risks.
- Enable integrations automatically after a successful TCP/HTTP response: rejected because availability is not semantic compatibility or approval.
- Store hospital configuration and secrets in one JSON file: rejected due secret exposure and uncontrolled drift.
- Customer-specific code branches: rejected due upgrade and maintenance cost.
- Microservices/Kubernetes as a mandatory installer dependency: deferred until operational evidence justifies the complexity.

## Revisit when

- A hospital provides an approved interface inventory and identity provider.
- The setup UI and durable configuration registry are implemented.
- Production installation/restore testing identifies operational requirements.
- Institutional security, privacy, procurement and clinical owners approve a bounded pilot.
