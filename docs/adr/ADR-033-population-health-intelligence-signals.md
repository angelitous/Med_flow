# ADR-033 — Population Health Intelligence Signal Engine

- **Status:** accepted for review-only aggregate screening; institutional commissioning remains gated.
- **Date:** 2026-12-23
- **Related:** ADR-032 Enterprise Reference Architecture; PISET; ADR-031 Adaptive Clinical Learning Runtime.

## Context

MEDFLOW must identify aggregate population-health risks and unmet needs without creating a central shadow EHR, duplicating PISET or converting population associations into patient-level diagnoses. Existing PISET owns aggregate import batches, observations, quality checks, alerts and human review.

## Decision

1. Extend PISET's existing aggregate signal pipeline; do not create a parallel population database.
2. Add a deterministic robust temporal count screen for incident-case series, isolated by source, geography, dimension, case definition and comparable period duration.
3. Require at least eight prior periods and a minimum cell size of five. Use median/MAD screening with a modified robust-score threshold of 3.5 and a conservative zero-MAD floor.
4. Treat every result as a candidate requiring epidemiological review. It is not an outbreak declaration, diagnosis, causal estimate or automatic resource-allocation command.
5. Do not pool duplicate periods, incompatible source series, case definitions or geography levels.
6. Keep aggregate population intelligence separate from the patient-level clinical learning dataset. Population alerts are never clinical labels.
7. Preserve the existing tenant/facility/purpose-scoped repository, audit, idempotency and optimistic human review workflow.
8. Keep the on-prem modular monolith and Ports-and-Adapters architecture. FHIR/HL7 adapters and OMOP mappings are separate, partner-specific integration work.

## Consequences

- PISET can surface unusually high aggregate incidence counts for review using a robust baseline.
- The initial screen is intentionally conservative and has known limitations: no seasonal adjustment, completeness correction, population offset, spatial scan, outbreak probability or prospective validation.
- The signal can increase reviewer workload; thresholds and alert burden require prospective evaluation before operational use.
- No new database migration is required because candidate payloads use the existing PISET alert persistence model.

## Validation

- Unit tests cover minimum baseline, source/case-definition/geography isolation, small-cell suppression, duplicate-period fail-closed behavior and option bounds.
- Existing PISET tests and full repository CI must pass before merge.
- Clinical/public-health commissioning requires independent epidemiological review and a source-specific prospective evaluation.
