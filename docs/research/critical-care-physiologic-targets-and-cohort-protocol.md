# Critical-care physiological targets and ED cohort protocol

**Status:** protocol design only; execution, label generation and model training are disabled.  
**Owner:** `clinical-intelligence`  
**Registry:** `data/datasets/targets/physiologic-derangement.v1.json`  
**Validator:** `src/clinical-learning/physiologic-target-registry.js`

## Methodological template

The protocol borrows the task structure from VitalML (npj Digital Medicine, 2023; DOI [10.1038/s41746-023-00803-0](https://doi.org/10.1038/s41746-023-00803-0)): assess an initially stable adult emergency-department patient over 15 minutes and study separate new physiologic abnormalities in the subsequent 90 minutes. The published thresholds are HR >110 beats/min, SpO2 <90%, and MAP <65 mmHg. A modified MEWS threshold was also explored in that study, but it omitted neurologic status because documentation was inconsistent; MEDFLOW therefore marks it blocked and does not call it full MEWS.

This is a methodological template, **not external validation** of MC-MED, MEDFLOW, a Mexican emergency department or any clinical workflow. The thresholds are endpoint definitions used in a research study, not universal treatment thresholds or diagnoses. The three primary outcomes remain separate targets; no composite deterioration label is created.

## Cohort contract

The proposed cohort is adults aged 18 years or older treated in monitored ED beds. The 15-minute assessment must remain within the prespecified stability criteria and the prediction index is the assessment end.

- Feature interval: `[assessmentStartAt, indexAt)`.
- Prediction interval: `(indexAt, horizonEndAt]`, exactly 90 minutes after the index.
- Initial stability is assessed using Monitor-derived HR ≤110, SpO2 ≥90% and MAP ≥65, plus mapped triage information.
- Monitor and Chart observations remain separate. Primary outcome observations use Monitor data only.
- A source mapping must establish the ED roomed-at time, triage values, measurement source and actual temporal semantics before the cohort can be executed.

## Temporal leakage and MC-MED minute means

MC-MED timestamps alone do not establish when an averaged value was physiologically measured. Some numeric values sampled more frequently than once per minute may be represented as a mean over the preceding minute. A timestamp after the index may therefore summarize pre-index signal, and a timestamp before the index may represent a measurement window that extends beyond it.

The time-envelope validator requires both timestamp lineage and explicit effective measurement intervals:

- Feature observation: `observedAt < indexAt`, `recordedAt ≤ indexAt` and `effectiveWindowEndAt ≤ indexAt`.
- Outcome observation: `observedAt > indexAt`, `effectiveWindowStartAt > indexAt` and `effectiveWindowEndAt ≤ horizonEndAt`.
- Effective intervals must be non-empty and source mapping must define their meaning. If the acquisition adapter cannot establish them, the row is not eligible for primary temporal analysis.

The current MC-MED normalizer does **not yet populate** these effective-window fields. The protocol therefore remains blocked until its source-specific averaging semantics are confirmed and the adapter is upgraded. No timestamp-only workaround is permitted.

## Missingness, follow-up and censoring

- A patient without complete follow-up through the horizon is not a negative case.
- Early ED discharge, transfer out of the monitored setting, device disconnection and unverified signal gaps are censoring or indeterminate states.
- Death before an endpoint crossing is a competing event, not a negative control.
- Outcome coverage and minimum feature coverage must be pre-registered after the data dictionary and missingness process have been reviewed.
- Primary cohort feature imputation is disabled. Any future imputation is fit on training data only and documented as part of the model pipeline.

## Dataset, split and governance requirements

The target registry binds to MC-MED v1.0.1, but that dataset is still `not_acquired`. Acquisition requires the PhysioNet credentialed access path, the required research training and signed DUA, plus acceptance of the Nightingale terms. Current terms constrain use to scientific research/non-commercial purposes; this target protocol does not authorize product use.

The unit of splitting is the patient HMAC partition key. All visits and waveform/numeric windows for a patient remain in one split. Row-level splitting is forbidden. MC-MED shifts dates independently per patient, so the published chronological split is not treated as a common-calendar prospective holdout until its generation semantics are verified.

## Validation plan (not yet executed)

Before labels or training can be enabled, require:
1. clinical and biostatistical sign-off of cohort criteria, endpoint interpretation, measurement windows, missingness and competing events;
2. verified MC-MED access, acquisition inventory checksums, exact-version source manifest and dataset source selection;
3. independently reviewed mapping of ED roomed-at, triage and Monitor/Chart provenance;
4. source-specific one-minute averaging semantics and explicit effective time intervals for every used numeric feature;
5. a signed analysis plan, patient-level split manifest and leakage tests;
6. only then, independent label adjudication/coverage checks, transparent baselines and evaluation under TRIPOD+AI / PROBAST+AI reporting and bias-assessment practices.

References: VitalML (2023), DOI 10.1038/s41746-023-00803-0; TRIPOD+AI (BMJ, 2024), DOI 10.1136/bmj-2023-078378; PROBAST+AI (BMJ, 2025), DOI 10.1136/bmj-2024-082505.

## Current safety boundary

This increment only validates protocol structure and temporal provenance. It does not parse patient outcomes, assign positive/negative labels, estimate deterioration risk, train a model, issue alarms, recommend care, write to an EHR or enable clinical use. The registry hard-codes label generation, model training, clinical use and release to false.
