# Hospital network calibration protocol

## Current state

**SYNTHETIC_ONLY / NOT_CALIBRATED.** No institution-specific patient-flow or operational dataset is included. No parameter is described as calibrated.

## Governance before data intake

Obtain written institutional authorization, purpose limitation, data-sharing terms, permitted fields, aggregation rules, retention period, privacy review, security controls and an accountable data owner. Prefer appropriately aggregated, de-identified operational counts. Do not ingest patient identifiers or clinical records for this exercise.

## Minimum aggregate dataset

- Arrivals and completions by service, hour/shift and weekday.
- Admission requests, accepted admissions, boarding counts and wait-time distributions.
- Beds by status, specialty and time; opening/closing census; cleaning and maintenance time.
- Discharges and length-of-stay distributions by service.
- Transfers requested, accepted/rejected, source/destination, delay and reason category.
- Diagnostic orders/completions/backlog by modality/time and diagnostic staff-on-duty counts.
- Staffing by role, shift, absence and assigned capacity.
- Data dictionary, units, inclusion/exclusion rules, denominators, missingness, timestamp/time zone and source lineage.

## Protocol

1. Freeze variable definitions and denominators before evaluating fit.
2. Select calibration and temporally separate holdout windows; document seasonality and policy changes.
3. Profile missingness, outliers, structural breaks and impossible reconciliations.
4. Estimate arrivals, service times, admission, discharge/LOS and diagnostic capacity distributions using calibration data only.
5. Represent parameter uncertainty; do not tune a single value to a headline target.
6. Freeze code, configuration, data hashes and model version before holdout evaluation.
7. Compare predicted distributions and operational summaries with holdout observations; report residuals, bias, intervals, coverage and subgroup failure cases.
8. Conduct structured face-validity review with hospital operations and clinical stakeholders.
9. Have an independent reviewer reproduce the experiment and inspect data lineage.
10. Recalibrate only through a versioned change request with a new validation set.

## Release gates

No calibrated label without reproducible parameter estimation. No external-validity claim without independent observed data. No predictive-validity claim without prospective observations not used in fitting. No operational routing until safety, legal, institutional, transport and clinical governance requirements are separately satisfied.
