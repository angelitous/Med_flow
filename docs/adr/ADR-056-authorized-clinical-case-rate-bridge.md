# ADR-056: Authorized aggregate clinical case-rate bridge for PISET

- **Status:** Proposed
- **Date:** 2026-12-23
- **Owner:** PISET / Population Health Intelligence
- **Depends on:** PR #77 population signals and PR #79 provenance fingerprinting.

## Context

Population-level disease counts can be distorted by population growth, changing denominators, reporting coverage and incompatible case definitions. PISET already screens aggregate incident-case counts using source-, dataset-, geography-, period-, denominator- and definition-specific historical series. It needs a controlled bridge for case rates without making individual records or unadjudicated suggestions available to the population-health engine.

## Decision

Add a pure transformation component `projectAuthorizedClinicalCaseRates`. It accepts only a strict allowlist of aggregate row fields. Each row must declare:

- approved and versioned case definition, including approver and approval time;
- source code, dataset/version, geography, period and watermark;
- incident case numerator and positive population denominator with source;
- active authorization for `quality` or `research` purpose;
- active privacy assessment;
- validated source quality;
- reference-confirmed numerator using an accepted clinical reference standard.

The component calculates `incident_case_count / population_denominator × 100000`, suppresses counts below the approved privacy floor (five by default), and returns only aggregate observations with source and definition provenance. Any extra input field, including patient identifiers, encounter references or free-text payloads, is rejected.

Extend PISET's existing median/MAD candidate screen to accept `incidence_rate_per_100k`. Rate observations must have a valid numerator, denominator, source version, denominator-source and case-definition version. The engine verifies the declared rate against numerator and denominator and never pools across different definitions or source versions.

## Safety and interpretation

- A candidate signal is not a confirmed outbreak, diagnosis, causal estimate or public-health directive.
- Population signals do not feed the individual clinical-learning dataset or create patient-level labels.
- Small numerator cells are suppressed before rate calculation/output.
- The rate corrects for the supplied population denominator but does not correct seasonality, reporting completeness, delayed notification or ascertainment bias.
- The rate screen remains shadow/review-only and requires epidemiologist/public-health review.
- No patient-level connector, database migration, clinical record writeback, automatic notification or automatic resource allocation is introduced.

## Consequences

PISET can compare aggregate disease incidence more meaningfully over time when population denominators change. The architecture maintains auditable source, definition, denominator and authorization provenance without introducing a second cohort or patient database.

Before institutional use, each source requires a data contract, approved purpose, definition review, privacy/disclosure review, freshness objective, and epidemiological validation. No live Querétaro public-health feed is implied by this implementation.
