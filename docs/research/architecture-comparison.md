# MEDFLOW architecture comparison

Scores below are qualitative relative assessments for the stated MEDFLOW context, not empirically measured benchmarks. `High` means a favorable fit for that criterion. A different institution, workload, staffing model or regulatory boundary may change the ordering.

| Criterion | Modular monolith + ports/adapters | Microservices + async messaging | SOA / integration hub | Global CQRS + event sourcing | Local-first + bounded local workers |
|---|---|---|---|---|---|
| Transaction simplicity | High | Low–medium | Medium | Low–medium | High within one local store |
| Independent deployment | Medium | High | Medium–high | Medium–high | Medium |
| Fault isolation | Medium; process-level | High if boundaries are correct | Medium | Medium | High for bounded workers/dependencies |
| Operational staffing burden | Low–medium | High | Medium–high | High | Medium |
| Tenant/data ownership clarity | High if enforced | High potential; many boundaries to secure | Medium | Medium | High within local authority boundary |
| Offline/disconnected operation | High potential | Low–medium unless carefully localized | Medium | Low–medium | High potential |
| Observability complexity | Medium | High | High | High | Medium |
| Consistency across domains | Strong for local transaction; explicit async boundary | Eventual consistency common | Contract-dependent | Requires careful projection/replay semantics | Strong local; external async |
| Integration flexibility | Medium–high via adapters | High, with contract/network overhead | High | Medium–high | High where partner adapters are locally available |
| Initial total cost/complexity | Lowest defensible fit | Highest | Medium–high | High | Medium |
| Migration from current code | Lowest | Highest | Medium–high | High | Medium |

## Decision

Adopt a **hybrid composition**: modular monolith for domain consistency, ports/adapters for infrastructure substitution, bounded local workers for asynchronous processes, selective CQRS for projections, and transactional outbox/inbox at durable integration boundaries. Add institution-controlled storage and local identity adapters. Do not adopt global event sourcing, distributed sagas, a broker or Kubernetes merely to match a reference architecture diagram.

## Why not microservices first?

Microservices can be appropriate when independent scaling, ownership, deployment or fault containment is proven. At the current stage, the system has a small codebase, one engineering owner, no established hospital SRE team and no real partner connectors. Premature decomposition would move complexity into distributed transactions, service discovery, schema evolution, deployment/monitoring and recovery before there is measured need. The choice is reversible through bounded extraction; the modular interfaces are intended to keep that option open.

## Why not a monolith without boundaries?

A single undifferentiated application risks cross-domain writes, shared mutable state, hidden ownership and change coupling. The target is not “one giant module”: it is one deployment unit with independently governed domain modules, explicit contracts, migration ownership and tests that prevent imports/writes across boundaries.

## Why not global event sourcing?

Auditability and source lineage do not require all business state to be reconstructed from an event log. Full event sourcing creates event-upcasting, replay, projection, deletion/retention, privacy and operator complexity. MEDFLOW should use append-only evidence/audit records and selective domain events where requirements need them. Promote an aggregate to event-sourced only after an ADR explains what cannot be achieved with immutable revisions and an outbox.

## Deployment and infrastructure choices

- One institution-managed PostgreSQL cluster initially, module-owned schemas and application roles; do not create a database per context prematurely.
- Institution-controlled object storage for large original files.
- Local queue/worker implementation with bounded memory/disk and persisted outbox; select a broker only after actual throughput, HA and operations requirements are known.
- Kubernetes is optional, not a baseline requirement. Compare host service/container deployment first, including offline install, patching, backup and restore.
- The hospital UI reads operational projections, not the authoritative write model of another domain.

## Reconsideration triggers

Measured hot spots, hard fault-isolation requirements, independent release cadence, institutional security segmentation, partner-mandated service boundaries or an operations team ready to manage distributed services can justify extraction. Each trigger must be evidenced, not asserted from popularity.
