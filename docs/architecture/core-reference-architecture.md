# MEDFLOW Core reference architecture — simulation-first baseline

**Status:** proposed engineering baseline; synthetic laboratory only  
**Target:** institution-controlled on-premises deployment; integrated hospital operating system; adaptive, authority-constrained automation.

## Decision summary

Start with a **domain-oriented modular monolith using Ports and Adapters**, one institution-managed PostgreSQL transactional boundary, institution-controlled object storage, and bounded local workers. Keep domain writes synchronous and atomic in their owning context. Use asynchronous events for durable handoffs, integrations and rebuildable projections. Split workers or bounded contexts into separately deployed processes only when load, fault isolation, release cadence or institutional integration evidence justifies the operational cost.

This is a least-complex starting hypothesis for MEDFLOW's current context, not a claim that modular monoliths are universally superior or that the model has been validated in a live hospital.

## Logical components

```text
Institution trust boundary (hospital LAN / restricted segments)

  Institutional IdP ---- Identity & Access adapter
                            |
  API / UI -------------- Application boundary
                            |
                  MEDFLOW Core (modular monolith)
       +--------------------+-------------------------------+
       | Organization/Tenancy | Patient Administration      |
       | Clinical Record      | Capture & Evidence           |
       | Workflow             | Patient Safety               |
       | Interoperability     | Audit & Governance           |
       | Operational Intelligence (read projections only)   |
       +--------------------+-------------------------------+
                            |
                 Domain-owned application ports
       +--------------------+-------------------------------+
       | PostgreSQL (transactions, outbox, inbox, audit refs)|
       | Object storage (source bytes, immutable versions)  |
       | Local bounded workers / dispatchers                 |
       | Clock, key custody, telemetry and integration ports |
       +--------------------+-------------------------------+
                            |
        Partner adapters: HIS/EHR, LIS, RIS/PACS, pharmacy,
        identity, ERP, devices — each with explicit authority,
        direction, freshness, version and downtime policy.
```

## Composition rules

1. The domain and application layers depend on interfaces, not PostgreSQL, a broker, cloud service, fake simulator or specific institutional IdP.
2. Each bounded context owns its write model and migrations. Shared-cluster schemas are permitted; cross-domain SQL writes are not.
3. All patient-bearing records and object dereferences receive server-derived tenant, facility, purpose and actor scope. The interface never establishes authority.
4. A command validates authorization and expected version, commits its domain mutation, idempotency result, audit reference and outbox record in one database transaction.
5. Outbox dispatch is at-least-once. Consumers validate schema and authority, then atomically persist inbox identity and business effect. Per-aggregate ordering is explicit; global ordering is not assumed.
6. Source evidence is immutable. Extraction output is a candidate. Human approval binds a reviewer, authority, attestation, exact source hash and record revision. Amendments append lineage; they do not rewrite history.
7. Workflow definitions and institution policies are versioned and separately approved. The existing seven-stage clinical pathway and six-stage operational admission journey are different axes; the explicit crosswalk must remain many-to-many.
8. Read projections support the command centre but are never a second system of record.
9. Public cloud identity, model APIs or SaaS are not mandatory dependencies for hospital-runtime functions.
10. No autonomous diagnosis, prescribing, treatment, triage override or clinical signing is introduced by this architecture.

## Persistence, event and media boundaries

- PostgreSQL is the candidate transactional authority for MEDFLOW-owned structured records. Use one cluster initially with module-owned schemas, strict application roles, tenant-aware foreign keys and row-level security where its pooled-connection semantics are proven.
- Object storage holds large original documents and media. PostgreSQL stores identifiers, source system/record references, size, hash, version, retention classification and authorization-protected object references.
- The outbox row and domain change are committed together. A relay may publish twice after losing an acknowledgement. `source + id` deduplication and idempotent consumer behavior absorb duplicate delivery.
- Keep command/event payloads minimal and avoid patient-identifying or clinical text in broker headers, logs, metrics and traces. Prefer opaque references with a separately authorized dereference.
- Queue depth, retry budget, worker concurrency, payload size and age are bounded. Queue saturation becomes an explicit degraded state, not an unbounded memory/disk problem.

## Initial deployment topology

Deploy the API and domain modules as one versioned application process or a small number of identical app instances behind an institution-managed reverse proxy. Run local workers as separately restartable processes using the same domain contracts. Keep PostgreSQL, object storage, identity, keys and telemetry inside the institution's custody boundary. Do not mandate Kubernetes, Kafka or database-per-service before a workload or operational requirement supports them.

## Evolution triggers

Consider extracting a worker or bounded context only after measured evidence shows one or more of:

- sustained resource contention with distinct scaling requirements;
- a failure domain that must be isolated to protect core registration/documentation;
- independent release cadence required by an institutional interface;
- a security or data-custody boundary requiring process/database separation;
- operational ownership and on-call capability for the additional distributed component.

Every extraction requires an ADR, explicit API/event contract, data ownership migration, observability, backup/recovery, rollback and failure-injection evidence.

## Evidence status

The literature review and comparison support this as a defensible starting composition, but no paper proves its suitability for a particular Mexican public hospital. The new laboratory tests selected in-memory model behavior only. PostgreSQL isolation/RLS, actual institutional identity, durable object storage, integration contracts, performance on representative hardware, human factors and clinical safety remain unverified.
