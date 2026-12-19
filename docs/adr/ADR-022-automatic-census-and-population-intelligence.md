# ADR-022 — Governed automatic hospital census and population intelligence

- **Status:** Proposed engineering baseline; requires institution-owned source-of-truth map, data governance and operational approval.
- **Date:** 2026-12-18
- **Related:** ADR-008, ADR-011, ADR-012, ADR-013, ADR-019; automatic census and population intelligence architecture.

## Context

MEDFLOW must automatically generate operational, service, workforce/capacity and disease-cohort censuses. A single generic counter would mix incompatible units and create false information. Hospital location/bed occupancy is an operational state; active service responsibility is a care-team state; a disease census is a cohort defined by a clinical case definition; a quality report uses a measure and denominator. Each requires different authority, validation and privacy controls.

FHIR Encounter models inpatient journey and locations; Group can represent a population cohort; Measure/MeasureReport represent computable measures and results. Partner-specific ADT, FHIR and local workflow versions must be mapped explicitly. Source data can be delayed, corrected, duplicated or incomplete.

## Decision

1. Implement four distinct census families: operational occupancy, service/care-team, disease/epidemiological cohort, and capacity/workforce.
2. Use ADT/Encounter/location/bed assignment as source for occupancy. Never calculate occupancy from narrative mentions or clinical notes.
3. Use a service/role-filtered projection for care-team census; patient-level access remains subject to relationship, purpose, facility, service and field-level authorization.
4. A disease census requires a versioned, approved case definition with terminology, period, inclusion/exclusion criteria, source authority, confirmation state and deduplication policy. Text/NLP extraction can create a candidate but cannot confirm a disease.
5. Generate projections from validated, idempotent domain events and typed source commands. Use periodic reconciliation against the source system; duplicate and out-of-order delivery must not corrupt counts.
6. Every census snapshot carries definition version/hash, unit of count, as-of time, computation time, source watermarks, freshness/coverage state, exclusions and audit metadata.
7. Preserve historical snapshots. A late correction creates a linked corrected snapshot; it does not erase the prior decision-time view.
8. Expose a visible stale/incomplete/disputed state and an unresolved bucket. Never render a partial feed as a verified real-time census.
9. Use FHIR Group, Measure and MeasureReport when appropriate for exchange; maintain a rebuildable internal read model for operational latency.
10. Aggregate analytics obey purpose, role, minimum-cell suppression, export restrictions and re-identification safeguards.
11. Metrics declare numerator, denominator, units, scope, time zone, inclusion/exclusion, missingness and data freshness.
12. Do not attribute causation or individual blame from operational correlations. Use balanced, case-mix aware indicators and multidisciplinary review.

## Consequences

### Positive
- One consistent, reproducible method to generate shift/unit/institution reports.
- Operational dashboards and population measures share governed provenance.
- Supports hospital capacity decisions and clinical/epidemiological learning without duplicating source systems.
- Makes data-quality gaps and stale feeds visible rather than silently hiding them.

### Costs and risks
- Requires partner-specific ADT authority and location mapping.
- Reconciliation and event recovery are operationally material.
- Disease cohorts need clinical case-definition owners and local validation.
- Aggregated patient-level datasets still carry re-identification risk.
- Real-time freshness targets must be established with the institution, not invented globally.

## Rejected alternatives

- A census from free-text/LLM disease mentions: rejected because mentions, historical diagnoses and confirmed active disease are not equivalent.
- Counting notes to determine occupancy: rejected because note frequency is unrelated to physical bed occupancy.
- One universal denominator: rejected because patient, encounter, bed, bed-day, order and task are different units.
- Deleting prior snapshots after source corrections: rejected because operational decisions need historical reproducibility.
- Using dashboards as an authoritative write model: rejected because projections must remain rebuildable and source-aligned.

## Acceptance evidence before production

- Partner system-of-record and data direction register.
- ADT/bed/location conformance and reconciliation tests.
- Duplicate, late, replay, correction, downtime and wrong-patient tests.
- Disease cohort precision/recall against adjudicated cases.
- Snapshot reproducibility and data freshness acceptance.
- Role-level security, small-cell suppression and export tests.
- Capacity and clinical governance approval of definitions.
