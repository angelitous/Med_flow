# MEDFLOW — Research experiment contract and governance preflight v0.1

## Scope

This increment defines a version-pinned contract for a research experiment and a preflight gate. It does **not** implement a clinical cohort joiner, feature encoder, model trainer, clinical validator, or deployment pathway. It does not infer targets from diagnoses, mortality, discharge fields, APACHE scores, or any other column.

The gate has two mutually exclusive purposes:

- `SYNTHETIC_SOFTWARE_VALIDATION`: permits software-mechanics tests only when the dataset manifest is explicitly `SYNTHETIC_ONLY` and carries the synthetic generator's non-clinical training eligibility marker.
- `CLINICAL_PREDICTION_RESEARCH`: requires the dataset itself to be institutionally approved for model training, plus protocol, ethics, data-use, label-mapping, temporal-leakage, fairness, and statistical-analysis-plan references. The currently integrated dataset pipeline sets `clinicalPredictionTrainingAllowed=false` and `modelTrainingStatus=NOT_ASSESSED`; therefore this mode remains blocked.

Both modes enforce `clinicalClaimsAllowed=false` and `clinicalDeploymentAllowed=false`. A passing synthetic experiment is not clinical evidence and must never be described as a validated clinical model.

## Contract

An experiment JSON file must pin:

- `schemaVersion`, `experimentId`, `purpose`, exact `datasetVersion`, source ID and source DDL snapshot hashes;
- clinical question, target population, setting and intended use;
- target definition, source table/field, ascertainment method, outcome type and follow-up horizon;
- prediction index table/field, source temporal basis and feature lookback window;
- every predictor's source table/field, data type, evidence of availability at or before index time, and rationale;
- the exact grouped-patient split algorithm, seed, grouping key and ratios already present in the dataset manifest;
- a missing-data strategy whose learned parameters are fitted on the training split only;
- prespecified evaluation metrics, validation-only threshold selection, and an untouched test set;
- non-deployment / no-clinical-claims declarations.

The gate rejects post-outcome fields and obvious source outcome fields as predictors, duplicated predictors, missing availability evidence, split drift, temporal-basis drift, unresolved table quality gates and DDL snapshot mismatches. The field denylist is a conservative first guard, not a substitute for domain review. The implementer must still verify each field against the pinned DDL and source documentation.

## Temporal and split rules

MIMIC-IV event timestamps remain source timestamps without a timezone. They must not be rewritten as UTC. eICU event offsets remain relative minutes from the applicable `patientUnitStayID` admission and cannot be compared across different unit-stay origins.

The immutable dataset partition is `SHA256_GROUPED_PATIENT_V1`. MIMIC-IV grouping uses `subject_id`; eICU grouping uses `uniquePid` after unit-stay resolution. An experiment cannot override these partitions or re-split rows. This keeps one person's rows out of multiple partitions.

Every predictor must be justified as available at or before the prediction index. Outcome ascertainment must be source-defined and occur inside a prespecified follow-up horizon. Fields recorded after the index or created by the outcome process must not enter the feature set. The contract makes the reviewer supply an evidence reference for each predictor; the preflight cannot infer temporal validity from a column name.

## Missingness and evaluation

Imputation, scaling, feature selection and any other learned preprocessing must be fitted on train only, then applied unchanged to validation and test. The test split is not for model selection or threshold tuning.

For binary research outcomes, the initial evaluation plan requires AUROC, AUPRC, Brier score, calibration slope and calibration intercept. Discrimination alone is insufficient. Threshold selection is restricted to validation and must be prespecified. A later trainer should add confidence intervals, subgroup analysis, missingness reporting, decision-curve/net-benefit analysis when clinically justified, and external validation before any clinical interpretation.

## Use

Create an experiment JSON file and run:

    npm run medflow:experiment -- --manifest=.local/medflow-datasets/<dataset-version>/dataset-manifest.json --experiment=research/experiments/<experiment>.json

The command prints only gate status, identifiers, digest and issue codes. It never prints patient rows. A blocked preflight exits with status 2; malformed input or file errors exit with status 1.

## Evidence standards

The design follows reporting and appraisal principles from:

1. Collins GS, et al. **TRIPOD+AI**. BMJ. 2024;385:e078378. doi:10.1136/bmj-2023-078378. It requires transparent specification of the population, outcome, time horizon, predictors, model development, validation and performance reporting. It is a reporting guideline, not a quality appraisal tool.
2. Moons KGM, et al. **PROBAST+AI**. BMJ. 2025;388:e082505. doi:10.1136/bmj-2024-082505. It provides risk-of-bias and applicability assessment for development and evaluation of prediction models.
3. Vasey B, et al. **DECIDE-AI**. Nat Med. 2022;28:924–933. doi:10.1038/s41591-022-01772-9. It addresses early-stage clinical evaluation of AI decision-support systems; it is not replaced by a model-development benchmark.

These frameworks do not certify MEDFLOW or grant permission to process restricted data. Ethics approval, provider terms, institutional governance, clinical label adjudication and independent evaluation remain separate requirements.

## Explicit limitations

- The preflight verifies table membership in the selected dataset and pins the exact schema snapshot hash; it does not independently parse every feature field against the DDL or perform cross-table joins.
- It does not establish that a variable was available at index time; that remains a cited review obligation.
- It does not resolve competing risks, censoring, repeated encounters, site clustering, transportability, label noise or causal effects.
- The current module does not fit models. A separate trainer must consume only a passing contract, consume the immutable DataLoader to EOF for source-hash verification, and persist training-only preprocessing parameters with the model artifact.
- Synthetic-only experiments validate software mechanics; they cannot estimate clinical discrimination, calibration, treatment effect or population performance.
