# MEDFLOW architecture evidence matrix

Evidence classes: **E1** direct experimental research; **E2** systematic/scoping literature review; **E3** standard/specification; **E4** reproducible engineering implementation documentation; **E5** MEDFLOW hypothesis requiring experiments.

| Decision / claim | Evidence class | Basis | Decision for MEDFLOW | Validation still required |
|---|---|---|---|---|
| Health information systems need modular/domain boundaries | E2 | Casanova et al. 2025; Bathelt et al. 2025 | Adopt bounded contexts and explicit ownership | Verify boundaries against all repository modules and institution workflows |
| Microservices are not mandatory solely because they are common in publications | E2/E5 | Architecture reviews document diversity and operational trade-offs | Do not begin with one deployable service per domain | Compare on equivalent measured workloads and local staffing constraints |
| Modular monolith + Ports and Adapters is the initial Core topology | E5 informed by E2/E4 | Modular architecture literature; existing MEDFLOW repo contracts; deployment context | Select as least-complex starting hypothesis | Build boundary tests; measure contention and independent scaling needs |
| PostgreSQL as initial structured transaction store | E3/E4/E5 | PostgreSQL transaction, RLS and isolation specifications; institution-controlled operations | One institution-managed cluster with module-owned schemas and strict roles | Real PostgreSQL transaction, RLS, concurrency, restore and pool-reuse tests |
| Tenant isolation must be enforced outside UI | E3/E4 | PostgreSQL RLS semantics and application security design | Defense in depth: server scope, constraints, repository predicates and tested RLS | Threat model and live DB negative tests with application role |
| Source evidence is immutable and derivations versioned | E3/E4/E5 | W3C PROV model; clinical-record provenance requirements; engineering lineage | Hash source; record extraction/model version; approve candidate; append amendments | Object-store immutability, audit/key custody and institutional legal retention |
| Outbox/inbox for committed asynchronous effects | E4/E5 | AWS transactional outbox guidance; common outbox pattern documentation; CloudEvents identity | Domain mutation+outbox transaction; consumer inbox+effect transaction | PostgreSQL crash/recovery and actual broker/worker integration |
| At-least-once plus idempotent effect, not exactly-once | E3/E4 | CloudEvents source+id identity semantics; outbox relay duplicate-publication behavior | Stable event IDs; dedup; version checks; bounded retry | Partner adapters and crash injection under real network/broker behavior |
| Selective CQRS for read projections | E4/E5 | Existing read-model requirements and domain ownership | Read projections cannot write authoritative state | Projection lag, rebuild and data freshness tests |
| Global event sourcing | E5 | No present evidence that every MEDFLOW aggregate requires replayable event source | Not adopted by default | Reconsider per aggregate only where retention/audit/replay requirements justify it |
| Local bounded workers and explicit backpressure | E4/E5 | Capacity and reliability engineering pattern | Bounded queues, retry budget, concurrency, age and dead-letter controls | Load/stress/soak on target hardware and queue recovery drills |
| Synthetic EHR generation for software tests | E1/E2 | Walonoski et al. 2018; Chen et al. 2019 | Use synthetic fixtures only; do not infer clinical validity | Validate each dimension before any research claim; real patient data prohibited in this lab |
| DES for workflow/capacity exploration | E2/E5 | Zhang et al. 2018; Vázquez-Serrano et al. 2021; STRESS | Use seeded finite-horizon queue experiments | Face validity, calibrated local data, uncertainty and sensitivity analysis |
| Bounded formal/state exploration | E4/E5 | TLA+/TLC documentation and executable JS state explorer | Specify invariants; explore finite transition system | Expand state space; run TLC separately; no claim of universal proof |
| FHIR/HL7/DICOM as integration adapter contracts | E3/E4/E5 | HL7 FHIR, HL7 v2 and DICOM specifications | Partner-specific versions/profiles via adapters; no generic conformance claim | Partner conformance tests, source-of-truth and writeback approval |

## Evidence gaps that block production claims

- No real PostgreSQL integration test in this simulation cycle.
- No institutional identity provider integration, cryptographic signature verification or key custody.
- No production object store, durable append-only evidence store or restore drill.
- No real broker, multi-process worker or network partition test.
- No institution HIS/EHR/LIS/RIS/PACS partner profile selected or verified.
- No representative Mexican hospital workload data; all DES inputs are synthetic.
- No clinical hazard analysis, human-factors study, clinical outcome assessment or institutional acceptance.

## References

DOIs and search/eligibility limits are recorded in [`core-architecture-systematic-review.md`](core-architecture-systematic-review.md). Normative interface references are HL7 FHIR, CloudEvents, JSON Schema Draft 2020-12, W3C PROV and PostgreSQL official documentation; their presence does not imply MEDFLOW compliance or partner conformance.
