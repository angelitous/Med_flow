# MEDFLOW — Automatic hospital census and population intelligence

**Status:** proposed target architecture and contract baseline. The current synthetic hospital projection is not an authoritative clinical census and is not validated for operations.
**Architecture parents:** ADR-008, ADR-011, ADR-012, ADR-013 and ADR-014; clinical evolution and interoperability architecture.
**Core invariant:** a census is a reproducible, time-bounded projection of authoritative source events and approved definitions. It is not a second system of record and is not a diagnosis engine.

## 1. Objective

Automate hospital census production and make it analytically useful across departments without confusing operational occupancy, patient cohorts, clinical case counts and quality measures.

MEDFLOW should be able to answer:
- How many patients are physically admitted in each facility, service, ward, room and bed at a specific time?
- Which patients arrived, moved, transferred, were discharged, left without being seen or remain in emergency boarding?
- Which patients are currently assigned to a service or care team, and which clinical/operational tasks remain open?
- Which resources, rooms, beds, staff assignments and diagnostic queues are available, occupied, blocked, delayed or stale?
- How many patients meet a specific, versioned disease/case definition during a stated period, and how much of that cohort is confirmed, suspected, unresolved or excluded?
- Which indicators describe throughput, length of stay, delay, follow-up, workload, safety and outcomes?

The platform must generate dashboards, unit census sheets, shift summaries and institutional reports from the same governed data model, with role-appropriate access and an auditable definition for each count.

## 2. Four distinct census families

Do not create one generic patient counter with a different label.

### 2.1 Operational occupancy census

Purpose: establish where patients physically/administratively are and which capacity is occupied.

Primary sources:
- authoritative ADT / Encounter lifecycle;
- bed assignment and release ledger where MEDFLOW is formally the institution-approved authority;
- source-system Location and facility hierarchy;
- timestamped transport/transfer and destination-acceptance events;
- source-specific ED arrival, triage, boarding and departure states.

Metrics may include:
- active admitted encounters by facility, service, unit, ward, room and bed;
- occupied, clean/available, dirty/pending cleaning, blocked, reserved and out-of-service beds;
- ED arrivals, triage, admitted-pending-bed, boarding, observation, departed and left-without-being-seen cohorts;
- admissions, transfers, discharges and occupancy at an explicit as-of time;
- length of stay and time in each location/state;
- destination-ready, transport-pending and transfer-acceptance queues.

Do not calculate bed occupancy by counting clinical notes or patient mentions. The census uses the active encounter/location/bed authority and one occupancy assignment per physical bed according to the institution's bed policy.

### 2.2 Service / care-team census

Purpose: give the responsible service and care team a governed list of patients under their current responsibility.

It may include:
- opaque patient and encounter references;
- identity verification state and source freshness;
- current service, care team, attending/supervisor and location;
- active problems with their certainty and source status;
- current precautions and tasks the role is authorized to see;
- pending lab/imaging results, consultation requests and acknowledged/unacknowledged critical results;
- required reassessments, pending handoffs and discharge blockers;
- last clinically relevant event and last reconciled timestamp.

A service census is not an unrestricted chart. Every column and drill-down is permission-filtered by role, service assignment, facility, purpose and care relationship.

### 2.3 Disease / epidemiological census

Purpose: quantify a population meeting an explicit, versioned case definition for clinical quality, public-health, research or institutional planning.

A disease census must record:
- case-definition ID and immutable version/hash;
- inclusion/exclusion criteria and terminology versions;
- cohort period and date logic;
- index event and permitted look-back window;
- evidence requirements and source authority;
- confirmation state (suspected, probable, confirmed, ruled out, historical, unresolved);
- deduplication and patient/encounter linkage policy;
- missing data and coverage limitations;
- human adjudication requirements;
- numerator, denominator, exclusions and suppression policy for small cells.

A diagnosis code or free-text mention alone is not automatically a confirmed case. An LLM-extracted phrase may propose a candidate; an approved source or authorized reviewer must satisfy the definition. A case definition may be different for clinical care, surveillance, registry, research and reimbursement. Do not reuse one definition across purposes without explicit approval.

### 2.4 Capacity and workforce census

Purpose: understand demand and available operational capacity without exposing unnecessary clinical detail.

Inputs may include:
- rostered professionals by credential, shift, service and location;
- active assignments and on-call coverage;
- role-owned tasks, backlog and workload;
- available/blocked resources, equipment and rooms;
- transport queue, cleaning queue and diagnostic service queues;
- demand and throughput over a defined interval.

A roster record is not proof of physical presence. A declared availability is not a verified professional privilege. Show source and last update and do not infer clinical competence or staffing adequacy from headcount alone.

## 3. Data and event architecture

### 3.1 Authoritative source registry

Every input used in a census must declare:
- owning institution/system/domain;
- partner resource or local aggregate;
- allowed direction and permitted purpose;
- identifier crosswalk and patient/encounter matching policy;
- event type and source version;
- event/effective time and received/recorded time;
- correction, cancellation and late-arrival behavior;
- freshness objective and reconciliation process;
- data classification and authorized roles.

Where an HIS/ADT is the authority, MEDFLOW consumes and projects its admission/discharge/transfer state. Where the institution formally appoints MEDFLOW to own an assignment (e.g. its own bed ledger), the contract must define the single writer and the external publication/reconciliation behavior. Never let both systems independently write the same assignment.

### 3.2 Event-driven projection and scheduled reconciliation

For every accepted source event:
1. authenticate the source adapter and resolve trusted tenant/facility context;
2. validate partner schema, mapping and event identity;
3. match patient/encounter/location/bed under source trust policy;
4. quarantine ambiguous identity, unknown code or conflicting assignment;
5. apply the event to the owning domain through a typed, idempotent command;
6. publish the committed event through the transactional outbox;
7. update one or more rebuildable read projections;
8. update a data-quality/freshness ledger;
9. reconcile against the source system's current state on a defined schedule and after outage recovery.

Consumers must tolerate duplicate, delayed and out-of-order delivery. Use event ID, source message control ID, aggregate version, source version, correlation ID and causation ID. A failed consumer must not create double admission, double bed assignment, duplicate disease case or duplicated discharge.

### 3.3 Census snapshot model

Every snapshot stores:
- snapshot ID, census type, institution, facility and scope;
- definition ID/version/hash;
- cohort/as-of time and computation time;
- source watermarks and last reconciled times;
- source coverage, excluded records and error/quarantine count;
- numerator/denominator and classification breakdown;
- immutable membership or an encrypted, permission-protected cohort reference;
- aggregation code/build version;
- freshness state (fresh, delayed, stale, incomplete, disputed, failed);
- author/system actor and purpose;
- audit and retention metadata.

The system can recompute a snapshot from retained source events/approved source references and the exact versioned definition. A later correction produces a new snapshot version with a link to the previous one; it must not erase what the hospital saw at the earlier decision time.

## 4. Time and definition semantics

A census must answer "as of when?" and "according to which rule?"

Keep separate:
- clinical event time;
- admission/discharge/transfer effective time;
- source-system recorded time;
- MEDFLOW received time;
- projection/snapshot computation time;
- correction/amendment time.

A late-entered discharge can change current occupancy without changing what the prior shift's verified snapshot contained. Preserve both the historic projection and the corrected current view.

Definitions must specify:
- unit of count (unique patient, encounter, bed, order, specimen, task, worker, procedure or episode);
- inclusion/exclusion state;
- event/record type used;
- time zone and cut-off;
- transfer/leave/on-hold treatment;
- duplicate and multi-encounter policy;
- source priority and conflict behavior;
- unknown/missing status handling;
- precision and rounding;
- owner and approval.

A patient, encounter, bed-day and admission are not interchangeable denominators. Report the unit alongside every metric.

## 5. Clinical and administrative analytics

The same data plane can support separate analytic domains:
- patient flow and throughput;
- bed occupancy and capacity;
- ED demand, boarding and access;
- transfers and transport;
- diagnostic turnaround and pending results;
- critical-result acknowledgement;
- specialist consultation volume, response and returned-for-clarification rates;
- documentation timeliness, provenance and correction;
- disease cohorts and clinical quality measures;
- staff coverage and task burden;
- pharmacy and supply workflows;
- discharge completion and follow-up closure.

Each report declares its decision owner, purpose, numerator/denominator, data sources, freshness, uncertainty, risk adjustment, suppression and limitations. Dashboards are read models; they do not change the source-of-truth record.

Do not infer causal performance from operational correlation alone. For example, a long length of stay may reflect acuity, access, social constraints, bed availability, test turnaround or documentation delay. A census should expose potentially contributing factors, not automatically attribute fault to one professional.

## 6. Standards mapping

Use the standards as exchange/representation contracts, not as a claim that one FHIR resource is a complete hospital census:

- **FHIR Encounter:** actual care interaction, admission/stay/discharge and location history. Partner-specific FHIR versions and local ADT policies determine exact mapping.
- **FHIR EncounterHistory (R5):** time-based changes to Encounter state; earlier FHIR versions may rely on their available history structures and event feeds.
- **FHIR Location:** facilities, buildings, wards, rooms and beds with institution-controlled hierarchy and status.
- **FHIR Group:** appropriate when a defined cohort/list of patients or other entities is to be represented as a population.
- **FHIR Measure / MeasureReport:** versioned, computable definitions and results of quality/population measures, including summary counts and subject lists.
- **FHIR Provenance / AuditEvent:** distinguish who created/changed a source fact from who accessed/used a resource.
- **HL7 v2 ADT, FHIR APIs and IHE profiles:** partner-specific event feeds and reconciliation. Do not assume a single standard version or interface across hospital systems.

The internal census database projection may be implemented as a materialized read model, but it must retain exact source/definition lineage and provide a compatible export mapping when required by the partner.

## 7. Census role views and access controls

- Hospital command center: operational totals, capacity, delays, risk indicators and exceptions; patient-level details only with a separate permitted purpose.
- Department/service director: service cohort, staffing, pending consults, queue and workload within approved scope.
- Attending/resident: assigned patient cohort and clinical follow-up list.
- Nursing supervisor: unit-level care coverage, nursing task and handoff status, and minimum necessary clinical precautions.
- Nurse: assigned-patient census and nursing-specific care/observation/tasks.
- Porter: only accepted transport tasks and minimum safe transfer information; never the whole census.
- Laboratory/imaging: their own diagnostic worklists and associated order context.
- Quality/safety: governed, auditable data for review; identifiable records only when the approved role/purpose permits it.
- Research: separately approved and minimized/de-identified dataset or enclave, not operational chart browsing.

Aggregated reports still need re-identification controls. Apply minimum cell sizes, access logging, export limits and institution-approved suppression; small wards/specialty groups can expose an individual even without a name.

## 8. Data quality and reconciliation controls

A dashboard displays, at minimum:
- last successfully received source event;
- last complete source reconciliation;
- delayed feeds and quarantined events;
- unmatched/ambiguous patient and encounter counts;
- duplicate bed assignment conflicts;
- mismatch between source ADT and local projection;
- percentage of population whose identity or diagnosis status remains unresolved;
- estimated completeness and known source coverage gaps.

Do not silently omit unresolved records from a count. Either show an "unreconciled/unknown" bucket or label the metric incomplete. A census with stale source feed must not render as current without a visible stale state.

## 9. Acceptance criteria

Before institutional use, test:
- correct unique-patient, encounter, bed and bed-day denominators;
- admission, transfer, leave, discharge, cancellation and readmission state;
- duplicates, late events, corrections, out-of-order events and replay;
- wrong-patient and cross-facility linkage denial;
- capacity state vs patient location;
- reconciliation after downtime and source re-import;
- historical snapshot immutability and reproducibility;
- disease cohort precision/recall against adjudicated local case definitions;
- small-cell suppression and role-based export restrictions;
- concurrency at shift change and peak arrival;
- data freshness, latency and operational recovery.

A synthetic hospital can validate event logic and invariants, but it cannot calibrate staffing, demand, length-of-stay or safety targets for a real hospital. Establish targets with partner baseline data and institutional owners.

## 10. Standards and evidence references

- HL7 FHIR R5 Encounter and EncounterHistory.
- HL7 FHIR Group, Measure and MeasureReport.
- NOM-024-SSA3-2012 and partner-specific ADT / interoperability profiles.
- Published hospital data-quality and longitudinal clinical extraction literature.
- Current MEDFLOW partner authority registry and interoperability architecture.

A detailed evidence register and limitations are in docs/research/clinical-reasoning-census-and-documentation-governance.md.
