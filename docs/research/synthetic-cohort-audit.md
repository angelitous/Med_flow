# MEDFLOW — Synthetic research cohort and feature-contract audit v0.1

## Why this is an audit, not model training

The source-shaped synthetic package manifests explicitly prohibit training, evaluation or reporting clinical performance from generated rows. Their permitted purposes include schema-contract tests, ETL rehearsal, referential-integrity tests, temporal validation and load/failure testing. This increment follows those restrictions: it audits the cohort and feature contract only. It does not fit models, create model matrices, calculate AUROC/AUPRC/calibration, or produce clinical evidence.

The model-fitting stage must use the exact authorized clinical release, source terms, reviewed outcomes, institutional protocol and clinical approvals. Synthetic source-shaped datasets must not be used to tune or select clinical model architecture or hyperparameters.

## Included behavior

- Creates a pinned source-specific audit contract for MIMIC-IV 3.1 `hosp.admissions` or eICU-CRD 2.0 `eicu.patient`.
- Makes the observational unit explicit: hospital admission grouped by `subject_id`, or patient unit stay grouped by `uniquePid`.
- Requires explicit binary positive/negative source labels and an outcome missingness policy.
- Reads train, validation and test through the existing versioned DataLoader, draining each iterator to EOF.
- Verifies source SHA-256, row counts and structural quality gates for each split.
- Independently checks person-level split isolation and unique source-record keys.
- Verifies that the index, analysis keys, outcome and predictor fields occur in the selected source table.
- Audits feature missingness and validates numeric field encodings without persisting row-level values.
- Preserves source temporal semantics: MIMIC timestamps remain without a timezone; eICU minute offsets remain relative to the patient unit stay origin.
- Writes only an aggregate audit report. It never writes patient rows or raw identifiers.

## Deliberate v0.1 boundary

This implementation supports one source table per cohort. It does not infer or perform joins between admissions, patients, diagnoses, laboratory events, medication events or observations. It does not perform time-window aggregation from event tables. Those require explicit source-specific join keys, index-time rules, repeated-encounter policy and temporal cutoffs before they are safe to implement.

Predictor availability at index time is an explicit reviewed assertion in the contract. This audit checks that the referenced source fields exist, but cannot prove when a real clinician or system knew those values. For a future clinical experiment, each availability reference must resolve to source documentation and a clinical/data review.

## Run

Generate eICU-shaped synthetic data:

    npm run medflow:data-synthetic-critical-care -- --profile=eicu --patients=500 --seed=20261226 --hospitals=4 --units=8 --output=.local/medflow-data-sources/synthetic-critical-care

Build an immutable dataset containing only the eICU patient table:

    npm run medflow:dataset -- build --source=eicu_crd --version=2.0 --path=.local/medflow-data-sources/synthetic-critical-care/eicu-crd-2.0-synthetic --tables=eicu.patient --seed=20261226 --synthetic-only

Run the audit using the manifest path printed by the dataset builder:

    npm run medflow:cohort:audit -- --manifest=.local/medflow-datasets/<dataset-version>/dataset-manifest.json --path=.local/medflow-data-sources/synthetic-critical-care/eicu-crd-2.0-synthetic --output=.local/medflow-experiments/cohort-audit.json

For MIMIC-IV, build the dataset with `--source=mimic_iv --version=3.1 --tables=hosp.admissions`; the audit template uses the admission key, patient grouping key and source-native timestamp semantics.

## Interpretation

A passing report means that the synthetic table's source bytes, DDL structure, split assignments and declared cohort/feature contract were internally consistent for the tested software path. It does not mean the labels are valid, the variables are clinically available, the cohort is representative, the outcome is clinically adjudicated, a model is trained, or performance is established.
