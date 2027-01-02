# PISET Operational Census Adapters

**Status:** bed capacity and workforce assignment aggregates are implemented as read-only institutional projections; pharmacy, diagnostics, finance and shift coverage remain import-only or not connected.

## 1. Design

PISET is the owner of analytical projections, not of the source ledgers. Each operational domain remains authoritative for its records. PISET reads only a scoped aggregate projection, records the source and observation time, and never mutates the source domain.

The implementation follows the MEDFLOW modular-monolith / Ports-and-Adapters architecture and the Learning Health System separation of source capture, quality/provenance, analysis and governed review. A projection is not a new source of truth.

## 2. Current live read-only adapters

### Bed capacity

The PostgreSQL function patient_administration.piset_bed_capacity_snapshot() provides a facility-level aggregate. It is called only under operations purpose. The database function owns the bed-ledger aggregation and suppresses unsafe small cells or returns a reconciliation state rather than partial totals. PISET records an audit event and does not read or return patient/encounter identifiers.

### Workforce assignment census

The identity.workforce_assignments table joined to organization.hospital_services provides counts of active, currently valid assignment records grouped by service and workforce role. The query is restricted by tenant, facility and optional service scope; it runs only under operations purpose and records an audit event.

The projection returns only:
- service code;
- workforce role code;
- count of active assignment records;
- scope and observation timestamp.

It does not return names, staff identifiers, credential references or individual assignment rows. Assignment count is not unique-person headcount, FTE, roster completeness, scheduled-shift coverage or evidence of staffing adequacy. One person may have multiple assignments. Do not infer shortages or safe staffing ratios from this count without a governed denominator and a validated staffing model.

## 3. Sources that remain import-only

- Workforce FTE and scheduled shift coverage: no authoritative FTE/shift connector is currently claimed.
- Pharmacy: aggregate stock/dispense counts only; no live lot, expiry, dispense or stock ledger adapter is claimed.
- Diagnostics: aggregate equipment-unit imports only; no live CMMS/device functional-state or diagnostic turnaround connector is claimed.
- Finance: aggregate values only; no live ERP/financial-ledger reconciliation is claimed.

A future connector must use a read-only owner-approved port, explicit source authority, version/freshness, mapping, idempotency, RLS, audit and conformance tests. No direct cross-domain writes are permitted.

## 4. Privacy and interpretation

- Tenant/facility/purpose authorization is resolved before the read.
- Service scope is applied when present; caller-provided headers do not grant permission.
- Aggregates contain no staff or patient identifiers.
- UI labels distinguish live assignment counts from FTE and shift coverage.
- Population or workforce indicators do not trigger automatic hiring, scheduling, patient allocation or clinical action.
- A snapshot is stale after its observation timestamp exceeds an institution-configured freshness policy; this increment does not claim a live streaming feed.

## 5. References

- Foley T, Vale L. A framework for understanding, designing, developing and evaluating learning health systems. Learn Health Syst. 2023. DOI: 10.1002/lrh2.10315.
- Architectural frameworks: defining the structures for implementing learning health systems. Implement Sci. 2017. DOI: 10.1186/s13012-017-0607-7.
- HL7 FHIR Bulk Data Access IG: use for governed asynchronous bulk extraction where a partner exposes FHIR; it does not replace local authorization or data-quality checks.
- WHO. Ethics and governance of artificial intelligence for health. 2021.
