# ADR-034 — Read-only workforce assignment projection in PISET

- **Status:** accepted for operational aggregate display; staffing adequacy and workforce planning remain out of scope.
- **Date:** 2026-12-23
- **Related:** ADR-032 enterprise architecture; PISET operational intelligence; workforce bounded context.

## Context

PISET already reads a governed bed-capacity aggregate from the bed ledger. Workforce information was only available through manually imported aggregate snapshots, despite an existing institution-owned workforce assignment registry.

## Decision

1. Add a read-only aggregate query over active, currently valid workforce assignment records, joined to the owning hospital-service registry.
2. Restrict the query to tenant, facility and optional service scope, and only execute it under operations purpose.
3. Return only service code, workforce-role code and assignment count. Do not return names, subject identifiers, credentials or individual rows.
4. Record a PISET audit event for the read.
5. Label the result as assignment count, not unique staff headcount, FTE, roster completeness, shift coverage or staffing adequacy.
6. Keep the workforce domain as the write owner; PISET cannot mutate workforce assignments.
7. Do not infer staffing shortages or automate scheduling/resource allocation from this aggregate.

## Consequences

- PISET can display a current aggregate census of valid active assignment records.
- No migration is required; the existing workforce registry is queried through the authorized transaction.
- A future FTE or shift-coverage metric requires explicit authoritative fields and separate validated semantics.
