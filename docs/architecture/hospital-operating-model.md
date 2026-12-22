# MEDFLOW Hospital Operating Model & Service Boundaries
This document maps the hospital-wide capability model to deployable software boundaries.

## 1. Architecture pattern
Use a domain-oriented modular monolith as the initial deployment unit, with strict module contracts and independently testable domain packages. Use asynchronous events for cross-domain reactions and a transactional outbox for reliable publication. Split a domain into a separately deployed service only when a measurable scaling, isolation, availability, regulatory, integration or team-ownership requirement justifies it.

Do not create a microservice per module. Do not let UI components or integration adapters write directly into another domain's tables.

## 2. Domains and service responsibilities
| Domain | Owns | Publishes / consumes |
|---|---|---|
| Identity & Access | users, memberships, role/attribute grants, service identities | membership and access-policy events |
| Organization & Facility | organizations, facilities, units, rooms, beds, assets' location hierarchy | facility/resource changes |
| Patient & Encounter | patient identity, identifiers, encounter, movement, admission/discharge | patient/encounter/location events |
| Clinical Workspace | notes, observations, diagnoses and care-plan records under approved policy | clinical document/fact events |
| Orders & Diagnostics | service requests, accession/status, results, acknowledgement | request/result/critical-result events |
| Medication & Pharmacy | medication workflow status, catalogue, stock and dispense integration | medication and stock events |
| Patient Flow | bed requests, queues, transfer/discharge barriers, flow state | flow and capacity events |
| Operating Room & Procedures | schedule, case status, room/equipment requirements, recovery handoff | procedure lifecycle events |
| Workforce | staff profiles, credentials, assignments, shifts and supervision | coverage and assignment events |
| Supply Chain | item catalogue, lots, stock ledger, requisitions, procurement workflow | inventory and purchase events |
| Finance & Revenue Cycle | accounts, charges, authorizations, claims and reconciliation references | financial workflow events |
| Facilities & Biomedical | assets, maintenance plans, work orders, downtime | asset availability events |
| Quality, Safety & Governance | incidents, safety hooks, consent, policies, evidence and audit | findings, policy and evidence events |
| Administrative Workflow | forms, requests, approvals, deadlines, cases and task orchestration | task and case events |
| Interoperability | endpoints, mappings, inbound/outbound messages, reconciliation | normalized external events |
| Intelligence & Research | metric definitions, analytical snapshots, cohorts, lineage, model registry | derived, governed datasets |

## 3. Cross-domain invariants
- A domain owns its write model. Other domains request changes through application commands or consume published events.
- Patient, encounter, staff and resource references are tenant- and facility-scoped.
- A bed is a resource with a lifecycle and constraints, not an occupancy counter.
- An encounter location is temporal; transfer closes one location interval and opens another.
- A task has a responsible owner, queue, deadline/SLA, state and escalation policy.
- A clinical result is not "closed" merely because it was imported; acknowledgement and follow-up are separate states.
- A discharge is a coordinated process with clinical, nursing, pharmacy, billing, transport and destination dependencies; each institution configures which are required.
- Inventory quantity changes through immutable stock movements; current balance is a projection.
- Staff scheduling is not equivalent to credential verification or scope-of-practice authorization.
- External messages are idempotent, versioned and reconciled against source identifiers.
- Every analytical metric records definition, source, timestamp, denominator and transformation version.

## 4. Canonical event envelope
Required: event_id, event_type, schema_version, tenant_id, facility_id where applicable, aggregate_type, aggregate_id, occurred_at, recorded_at, actor/service identity, correlation_id, causation_id, source_system and payload reference.

Events should contain the minimum necessary data. Avoid PHI in queue payloads; use opaque identifiers and authorized reads. Consumers must be idempotent and tolerate retries, delayed delivery and out-of-order events.

## 5. Workflow engine contract
A workflow definition is versioned and scoped to institution/facility/service. A workflow instance contains:
- trigger and source event;
- patient/encounter/resource/case references as applicable;
- current state and state history;
- task graph/dependencies;
- responsible role and assigned person/team;
- SLA, due time and escalation rules;
- required evidence and approval policy;
- exception, cancellation and recovery paths.
Workflow execution must be observable and replay-safe. Human approvals are explicit, attributable and non-repudiable to the extent supported by the identity/evidence design.

## 6. Command-center read model
The command center is a read model, not the system of record. It combines authorized projections:
- current census and bed state with source freshness;
- ED queue and admission/transfer requests;
- OR/procedure schedule and status;
- diagnostic turnaround and acknowledgement;
- discharge barriers and pending tasks;
- staffing/coverage indicators;
- critical inventory and equipment downtime;
- integration health and stale-source warnings.
Every tile or alert must show timestamp, source and owner/action. Do not display stale data as live.

## 7. Integration contract
Create adapters for EHR/HIS, LIS, RIS/PACS, pharmacy, ERP/finance, HR/payroll, identity, devices and government reporting. Each adapter has:
- source-of-truth declaration per data element;
- supported protocol/version/profile;
- mapping and terminology version;
- authentication/secrets rotation;
- retry, DLQ and reconciliation behavior;
- data minimization and retention policy;
- contract tests and operational owner.
Use FHIR where supported, HL7 v2 where required, and controlled APIs/files for legacy systems. Never assume all systems expose standards-compliant interfaces.

## 8. Reliability and operational controls
- Integration health dashboard with lag and last successful reconciliation.
- Backpressure and bounded retries; DLQ and controlled replay.
- Idempotency keys for commands and inbound messages.
- Audit for privileged overrides and manual reconciliation.
- Degraded-mode procedures for network, EHR, queue and identity outages.
- Export and recovery plan per institution.
