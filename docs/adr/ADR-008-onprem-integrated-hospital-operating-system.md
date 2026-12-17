# ADR-008 — On-premises integrated hospital operating system

- **ADR ID:** ADR-008
- **Date:** 2026-12-16
- **Status:** Accepted as product and architecture baseline; implementation is incremental
- **Decision owner:** MEDFLOW product/engineering owner
- **Supersedes:** None
- **Related baseline:** [Definitive on-prem architecture](../architecture/definitive-onprem-architecture.md)

## Context

MEDFLOW is intended for public healthcare institutions and hospital networks in Mexico. A hospital installation must coexist with incumbent HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, workforce, identity and government-reporting systems. These systems have different authorities, lifecycle states, formats, uptime characteristics and procurement constraints. A replacement-first EHR strategy or a mandatory public cloud control plane would create migration, connectivity, data-custody and institutional-governance risks before MEDFLOW has demonstrated a safe end-to-end workflow.

The initial product decision is integrated: a shared patient journey and common operational core, activated through bounded vertical slices. Integrated does not mean that every domain is implemented at once or that one database becomes authoritative for all hospital data.

## Problem statement

Select an architecture and delivery model that can support institution-controlled operation, safe coexistence with legacy systems, explicit authority over data, adaptive automation and progressive expansion without premature distributed-system complexity.

## Requirements

### Functional
1. Support a shared patient/encounter/resource/workflow/evidence context.
2. Integrate with institution-owned systems through versioned adapters and explicit source-of-truth declarations.
3. Support workflow tasks, handoffs, acknowledgements, deadlines, exceptions and recovery.
4. Preserve source material and provenance; keep extracted clinical facts as candidates until authorized review.
5. Support institutional configuration without institution-specific product forks.

### Non-functional
1. Ordinary core workflows must not require public internet access.
2. Production data, encryption keys, backups and access policy remain institution-controlled.
3. Domain write ownership and cross-domain interfaces must be explicit.
4. External failures must not exhaust core application resources.
5. Data mutations and event publication must be consistent, idempotent and recoverable.
6. Clinical-impacting automation must be constrained by intended use, risk, policy and professional authority.
7. Capacity, RPO, RTO and SLO commitments require workload declarations and reproducible measurements.

## Evidence and applicability

- ISO/IEC/IEEE 15288:2023 establishes system life-cycle process descriptions across conception, development, operation, support and retirement. It does not prescribe a specific architecture, life-cycle model or method.
- ISO/IEC/IEEE 42010:2022 specifies requirements for architecture descriptions and stakeholder concerns/viewpoints; it does not prescribe the architecture itself.
- IEC 80001-1:2021 provides organizational risk-management requirements for IT networks incorporating medical devices. Its applicability must be assessed against each institution's actual connected-system boundary.
- NOM-004-SSA3-2012 governs the clinical record and applies to healthcare personnel and providers in public, social and private sectors. NOM-024-SSA3-2012 covers electronic health information registration systems and health-information exchange; the official Mexican standard registry displayed both as vigente when checked on 2026-12-16.
- The federal public-sector and private-sector personal-data regimes were re-issued in the 2025 DOF decree. Public institutions and private suppliers must not assume the same controller/processor duties or supervisory route. Applicability is customer- and jurisdiction-specific.
- Published HL7 FHIR R5 is the current published core release shown in the HL7 publication directory; the R6 sequence is work in progress. Partner implementation guides may remain based on FHIR R4 or other profiles. Select the version per partner contract, not by global preference.
- These standards and laws inform the design; this ADR does not declare MEDFLOW certified, legally compliant or clinically validated.

Detailed source classification and limitations are recorded in [the evidence register](../research/evidence-register.md).

## Alternatives considered

### A. Public-cloud-first microservices
Rejected for the initial target. It assumes network, identity and control-plane availability that a disconnected hospital environment may not provide. It introduces distributed transactions, service discovery, observability, deployment and incident-response overhead before measured isolation or scaling needs exist.

### B. On-premises microservices with Kubernetes by default
Rejected as the default. On-premises is compatible with microservices, but does not prove that each domain needs an independent deployment or orchestrator. It would shift complexity to infrastructure operations and increase the number of failure boundaries for an initial team and pilot.

### C. Integrated modular monolith with separately bounded workers
Selected. It keeps domain boundaries and contracts explicit while retaining one primary application deployment unit. High-volume, asynchronous or resource-isolated workloads can move to independently scalable workers when measurements justify that separation.

### D. Monolithic shared database with unrestricted cross-module writes
Rejected. It simplifies initial code but undermines domain ownership, auditability, independent migration and source-of-truth governance.

## Decision

1. **Deployment:** on-premises, within an institution-controlled infrastructure boundary. No mandatory Vercel, hosted Supabase, externally managed authentication, external model API or public SaaS control plane at runtime.
2. **Product:** integrated hospital operating system built around a bounded shared core and progressive vertical slices.
3. **Initial system shape:** domain-oriented modular monolith. A module is an ownership boundary, not automatically a network service.
4. **Persistence target:** institution-managed PostgreSQL for transactional records; institution-controlled encrypted object storage for large media and artifacts.
5. **Asynchronous work:** transactional outbox and bounded local workers first; broker abstraction only when an institution and workload require it.
6. **Interoperability:** adapters, canonical mappings, source-of-truth registry, freshness contracts and reconciliation. No shadow-write or dual-write without an approved consistency/reconciliation design.
7. **Security:** deny-by-default identity and contextual authorization. Network location alone does not establish trust.
8. **Automation:** adaptive and action-specific. A confidence score never confers execution authority. Clinical decisions, prescribing, treatment, triage override and clinical signing are not autonomous.
9. **Clinical content:** original material and provenance retained; extraction outputs remain candidates until authorized review.
10. **Degraded operation:** hospital-LAN workflows must continue through internet/provider interruption where local infrastructure remains available. Local downtime and reconciliation behavior must be explicitly tested.
11. **Analytics and AI:** non-authoritative projections and models are separately governed; analytics and inference cannot consume unbounded core resources.

## Scientific and technical justification

Systems engineering favors explicit stakeholders, requirements, interfaces, verification and lifecycle control over a technology-led component count. A modular monolith permits strong internal boundaries without incurring network partition, distributed transaction and fleet-operations costs prematurely. This is a starting hypothesis, not a universal claim that monoliths outperform services.

Transactional outbox addresses the dual-write gap between a database transaction and asynchronous publication: the domain mutation and outbox record commit atomically, while publication remains at-least-once and consumers remain idempotent. It does not create global ordering or end-to-end exactly-once delivery.

The on-premises boundary supports institutional custody and LAN continuity but does not itself provide security, high availability or disaster recovery. Those require identity, segmentation, encryption, backup, restore drills, monitoring, patching and trained operators.

## Quantitative assumptions and limits

No hospital capacity is asserted by this ADR. The following are measurement inputs, not committed production thresholds:

- Peak and sustained concurrent users by role and facility.
- Reads/writes per second, transaction mix and lock contention.
- Event rates, queue depth, oldest-message age, retry rate and DLQ rate.
- Database size, object/media ingestion, retention and backup growth.
- CPU, memory, disk IOPS, network throughput and power redundancy.
- p50/p95/p99 latency under a declared workload.
- Recovery duration measured in a restore exercise.

Existing capacity documentation contains pilot proposals for availability and latency; these are not guarantees and must not enter contracts until validated on declared hardware and workload.

## Failure modes

- Hospital LAN, power, storage or database outage.
- Partial failure of an external LIS/RIS/PACS/HIS endpoint.
- Duplicate, delayed, reordered or poison integration messages.
- Stale/ambiguous identity or conflicting source values.
- Loss of outbox publication or worker capacity.
- Resource exhaustion from analytics, OCR/ASR or exports.
- Unauthorized access, compromised service credentials or PHI leakage.
- Incorrect policy/configuration, unsafe workflow transition or human-factors failure.
- Failed upgrade, migration, backup or restore.

Controls include bounded queues, per-integration bulkheads, retries with finite budgets, DLQs, reconciliation, explicit stale states, version-checked mutations, least privilege, immutable source records, rollback/forward-fix procedures and institution-run recovery drills.

## Security implications

On-premises does not imply trusted. Enforce server-verified identity, role and attribute scope, facility/care relationship and purpose of use. Keep PHI out of generic logs, metric labels and event payloads; use opaque references and authorized reads. Separate service identities from human users. Privileged actions require attributable audit. A break-glass path requires retrospective review.

The demo's header-based role selection is a presentation feature only and must never be promoted into production authentication.

## Clinical safety implications

The software is not a substitute for professional judgement or institution governance. Any clinical-impacting function requires a defined intended use, hazard analysis, human-factors review, clinical governance and validation appropriate to its scope. Functions that qualify as medical-device software require a separate regulatory assessment; this ADR does not determine that classification.

## Operational implications

One integrated release artifact reduces fleet complexity but creates a shared failure domain; module-level tests, resource isolation and graceful degradation are therefore mandatory. Independently scalable workers are allowed for bounded media, integration or analytics tasks, with explicit backpressure and failure isolation.

Institutional deployment requires release signing, pinned dependencies, SBOM, health checks, migration sequencing, backup verification, operator runbooks, rollback/forward-fix and customer exit/export procedures.

## Cost implications

The initial approach avoids an unnecessary microservice platform and hosted control-plane spend, but shifts responsibilities to the institution: server/storage procurement, redundancy, patching, backup custody, identity integration and local operations. Total cost of ownership must include hardware lifecycle, facility/network constraints, staff training, support, upgrades and disaster recovery. A low-cost demo profile is not evidence of medium/large hospital production sizing.

## Validation plan

1. Clean installation in a controlled isolated-network environment.
2. Synthetic patient journey across identity, encounter, resource, capture, task and closure state.
3. Database isolation and tenant/facility authorization tests.
4. Outbox, duplicate delivery, replay, poison event and reconciliation tests.
5. Internet/provider interruption and local degraded-operation test.
6. Backup restore and institution-controlled export exercise.
7. Load, stress, spike and soak tests on declared hardware and workload.
8. Security threat model, vulnerability and supply-chain review.
9. Representative staff usability/human-factors evaluation.
10. Clinical safety review and institutional acceptance before real patient use.

## Acceptance criteria

- Core workflow works with public internet egress disabled.
- No mandatory runtime dependency on public SaaS or third-party model APIs.
- Domain write ownership and cross-domain contracts are tested.
- Tenant/facility isolation is tested across APIs, storage, jobs and analytics.
- External integration interruption cannot silently lose or duplicate domain effects.
- A restore drill demonstrates the institution-approved recovery objectives.
- No clinical draft becomes an approved record without verified authorized attestation.
- No high-impact clinical action is autonomously executed.
- The institution accepts deployment, privacy, security, workflow and support documentation.

## Reversal conditions

Reconsider the deployment unit or worker separation only when measured load, availability, security isolation, regulatory boundary, independent release cadence or operational ownership makes the current modular-monolith deployment inadequate. Any reversal requires a new ADR, migration and rollback plan, failure analysis, cost model and acceptance tests. Do not split services solely because a domain exists.

## References

- [ISO/IEC/IEEE 15288:2023 — Systems life cycle processes](https://www.iso.org/standard/81702.html)
- [ISO/IEC/IEEE 42010:2022 — Architecture description](https://www.iso.org/standard/74393.html)
- [IEC 80001-1:2021 — Risk management of health IT networks](https://www.iso.org/standard/720ಿಜೆ.html)
- [NOM-004-SSA3-2012 — Expediente clínico](https://sidof.segob.gob.mx/notas/docFuente/5272787)
- [NOM-024-SSA3-2012 — PLATIICA official registry](https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/)
- [DOF 2025 personal-data laws decree](https://dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025)
- [HL7 FHIR publication directory](https://www.hl7.org/fhir/directory.html)
- [NIST Cybersecurity Framework 2.0](https://www.nist.gov/cyberframework)
- [NIST SP 800-207 — Zero Trust Architecture](https://csrc.nist.gov/pubs/sp/800/207/final)
