# ADR-024 — PISET read-only operational bed-capacity bridge

- **Status:** Accepted engineering decision for a controlled prototype; hospital-specific authority designation and validation remain mandatory.
- **Date:** 2026-12-21
- **Related:** ADR-011 modular Core, ADR-013 PostgreSQL RLS, ADR-022 automatic census, ADR-023 PISET; migrations 0006 and 0023.

## Context

PISET requires a resource-capacity view. MEDFLOW already persists a bed inventory hierarchy and bed assignment ledger under `patient_administration`. Duplicating those values as arbitrary PISET imports would create two conflicting counts. Reading patient/encounter assignment rows in the PISET web application would also expand the data exposed to analytical roles.

The existing bed tables are an internal MEDFLOW source. They are not proof that MEDFLOW is the bed-assignment authority in every hospital; an external HIS/ADT may retain that authority.

## Decision

1. Reuse the existing bed ledger as the source only when the institution formally designates MEDFLOW as the single writer/system of record for bed assignments.
2. Expose a facility-level aggregate snapshot through `patient_administration.piset_bed_capacity_snapshot()`; do not copy assignments into `intelligence.piset_observations`.
3. The function returns total, functional, occupied, available, blocked and maintenance counts, a source watermark and observation time. It returns no patient, encounter, room, bed or unit identifiers.
4. Use a dedicated `medflow_piset_aggregator` NOLOGIN/NOSUPERUSER/NOBYPASSRLS role as the SECURITY DEFINER function owner. It receives narrow SELECT grants and role-specific FORCE-RLS policies. `medflow_app` receives function EXECUTE only and must not inherit the aggregate role.
5. The function accepts only the server transaction context for `piset.read` + `operations` and requires tenant and facility scope. It rejects other purposes.
6. Withhold every total when any non-zero count is below five. A blocked/maintenance bed with an active assignment yields `reconciliation_required`; empty topology yields `not_provisioned`. No partial totals are returned.
7. PISET displays the source watermark and observation timestamp, and audits the aggregate read separately from the aggregate-import path.
8. Workforce, pharmacy, diagnostics and finance remain independent source domains. Their unavailable state must not be rendered as numeric zero.

## Consequences

### Positive
- Reuses one bed-assignment authority rather than creating a second census.
- Avoids exposing operational assignment rows to PISET analytical/API roles.
- Makes source freshness, suppression and reconciliation states explicit.
- Keeps the adapter deployable on premises and institution-controlled.

### Costs and risks
- A hospital must provision and validate its unit/room/bed catalogue; the current clinical runtime has no general inventory-administration API.
- Facility-level counts are less actionable than ward/service breakdowns; a more granular projection requires a separate disclosure review.
- The institution must define which system owns ADT/bed state and establish single-writer/reconciliation semantics.
- A query-time watermark is not a real-time feed or an availability guarantee.

## Rejected alternatives

- Import bed counts as user-supplied PISET JSON: rejected for operational capacity because it is a stale, parallel copy of an existing transaction ledger.
- Query patient/encounter/assignment rows directly from the browser/application role: rejected because it broadens analytical access to person-linked operational data.
- Assume MEDFLOW is the authoritative bed system in every hospital: rejected because partner HIS/ADT authority varies by field and deployment.
- Emit zero when no inventory is provisioned: rejected because missing source provisioning is not evidence of zero beds.

## Acceptance tests

- 10-bed synthetic facility with five active treatment assignments yields 10 total, 10 functional, 5 occupied and 5 available.
- A non-zero count below five causes all totals to be suppressed.
- Active assignment on blocked/maintenance bed yields reconciliation-required and no totals.
- Empty tenant/facility scope yields not-provisioned and no totals.
- `medflow_app` cannot directly SELECT bed assignments under `piset.read`; the function returns only aggregate fields.
- API audit records a `piset_operational_capacity` read.
- DEMO explicitly labels its capacity status synthetic-only and never calls the institutional ledger.
