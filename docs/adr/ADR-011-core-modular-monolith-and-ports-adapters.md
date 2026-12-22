# ADR-011 — MEDFLOW Core: modular monolith with Ports and Adapters

- **Status:** Accepted for simulation-first engineering baseline; production suitability not validated
- **Date:** 2026-12-16
- **Context:** Integrated on-premises hospital operating system for public institutions in Mexico; existing repository has a small domain core, versioned contracts and a local operational demo.

## Context and decision drivers

MEDFLOW needs strict domain ownership, institution-controlled data custody, predictable transaction boundaries, operation within a hospital LAN and a topology that local teams can install, recover and support. At this stage there is no measured requirement for independent service scaling, no operational SRE team at a partner hospital, no production event broker and no validated external connector.

Healthcare architecture reviews identify multiple patterns and increasing service-oriented/microservice adoption, but pattern frequency is not evidence that a distributed topology is optimal for this project's deployment constraints. The modular-monolith literature is still emerging and cloud-biased. The selection below is therefore an engineering hypothesis informed by literature and the current requirements, not an empirical claim of superiority.

## Decision

1. Organize the Core as a domain-oriented modular monolith with explicit bounded contexts and Ports and Adapters.
2. Give each context ownership of its write model, migrations and commands; prevent hidden cross-domain writes.
3. Use one institution-managed PostgreSQL cluster initially, with module-owned schemas and restricted roles, subject to real RLS/transaction validation.
4. Keep original evidence bytes in institution-controlled object storage; retain hashes/provenance/revision metadata in the transactional store.
5. Use bounded local worker processes and a transactional outbox/inbox for asynchronous integration and derived work.
6. Use selective CQRS for read projections; do not adopt global event sourcing by default.
7. Do not mandate Kubernetes, microservices, Kafka or database-per-service until an ADR presents measured necessity and a staffing/recovery plan.

## Consequences

**Positive:** local atomic transaction boundaries; reduced deployment and operations overhead; simpler offline/on-prem delivery; easier preservation of current code; migration path to independent workers/services through stable ports.

**Negative:** shared application deployment can couple releases; a monolith remains a larger process failure domain; module boundaries require automated enforcement; a shared database still needs careful schema/role discipline; asynchronous side effects remain eventually consistent.

## Alternatives considered

- **Microservices first:** rejected for current phase due distributed transaction/network/observability/recovery and staffing overhead without demonstrated independent scaling needs.
- **Unbounded classic monolith:** rejected because it provides no explicit domain write ownership or modularity controls.
- **Global event sourcing + CQRS:** rejected as default because immutable evidence/audit plus selective events/projections can meet current lineage needs with less replay/upcasting complexity.
- **Database-per-tenant/domain:** deferred until isolation, institutional tenancy, scale, procurement or operations requirements justify it.
- **Kubernetes:** deferred; on-prem host/container installation and recovery must be compared first.

## Validation and reversal conditions

The architecture remains a hypothesis until boundary tests, real PostgreSQL concurrency/RLS/restore, offline install and measured workload tests pass. Extract a service only when measured contention, fault isolation, independent cadence, security boundary or partner requirement justifies it and an accountable operations owner exists. Reversal requires a new ADR with migration and rollback evidence.

## References

- Casanova et al. (2025), DOI `10.3389/fdgth.2025.1694839`.
- Bathelt et al. (2025), DOI `10.1007/s10916-025-02158-3`.
- Al-Qora'n & Al-Said Ahmad (2025), DOI `10.3390/fi17110496`.
- MEDFLOW review: [`../research/core-architecture-systematic-review.md`](../research/core-architecture-systematic-review.md).
