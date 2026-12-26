# MEDFLOW — Reproducible versioned research datasets and streaming DataLoader v0.1

## Purpose and boundary

This increment turns locally staged MIMIC-IV 3.1 and eICU-CRD 2.0/2.0.1 CSV/CSV.GZ tables into a deterministic, content-addressed dataset contract and a streaming canonical-row/mini-batch interface. It does not make a clinical model, infer labels, authorize a research protocol, or validate clinical performance.

The original CSV/CSV.GZ files remain in their source-controlled local folder. A dataset build writes only a versioned JSON manifest and a small compressed patient-identity lookup index when source tables need it. It does not write a second 74-GB dataset mirror or materialize normalized copies of every row. The DataLoader reads the original immutable bytes on demand and canonicalizes only the current mini-batch in memory.

## Build a versioned dataset

First stage the local source package through the acquisition workflow from PR #112. For restricted PhysioNet data, the individual researcher must already have completed provider credentialing, CITI and the applicable DUA, then stage with their private operator attestation. MEDFLOW does not verify provider authorization itself.

MIMIC-IV example:

    npm run medflow:data-sources -- stage --source=mimic_iv --path=C:\MEDFLOW\data\raw\mimic_iv --version=3.1 --authorization-attestation=C:\MEDFLOW\private\mimiciv-attestation.json
    npm run medflow:dataset -- build --source=mimic_iv --version=3.1 --path=C:\MEDFLOW\data\raw\mimic_iv --staging-manifest=.local\medflow-data-sources\mimic_iv.manifest.json --tables=hosp.admissions,icu.icustays,icu.chartevents --seed=20261226

eICU-CRD example:

    npm run medflow:data-sources -- stage --source=eicu_crd --path=C:\MEDFLOW\data\raw\eicu_crd --version=2.0 --authorization-attestation=C:\MEDFLOW\private\eicu-attestation.json
    npm run medflow:dataset -- build --source=eicu_crd --version=2.0 --path=C:\MEDFLOW\data\raw\eicu_crd --staging-manifest=.local\medflow-data-sources\eicu_crd.manifest.json --tables=eicu.patient,eicu.vitalperiodic,eicu.lab --seed=20261226

Table selection is explicit. The first adapter supports MIMIC-IV hosp.* and icu.* tables, and eICU eicu.* tables. MIMIC-IV-ED is not silently treated as part of MIMIC-IV v3.1: it is a separately versioned companion schema and needs a dedicated adapter/release contract before it is selected here.

For the synthetic-only integration fixture, generate source-shaped files and set --synthetic-only. This route verifies software mechanics only and cannot be promoted as clinical training data:

    npm run medflow:data-synthetic-critical-care -- --profile=both --patients=32 --seed=20261226 --output=C:\MEDFLOW\data\synthetic-critical-care
    npm run medflow:dataset -- build --source=mimic_iv --version=3.1 --path=C:\MEDFLOW\data\synthetic-critical-care\mimic-iv-3.1-synthetic --synthetic-only --tables=hosp.admissions,icu.icustays,icu.chartevents

## Dataset identity and reproducibility

The dataset version is SHA-256 over canonicalized immutable inputs:
- pipeline/canonical-row schema version;
- source ID and pinned source version;
- staged source-package digest when applicable;
- hashes, sizes and relative paths of selected tables and required patient-identity lookup tables;
- SHA-256 hashes of exact DDL snapshots;
- selected table set;
- split algorithm, seed and ratios.

Acquisition timestamps in the staging manifest do not change the dataset version when the underlying source bytes and pipeline contract remain identical. The manifest retains staging-manifest provenance separately.

Outputs go to .local/medflow-datasets/<datasetVersion>/dataset-manifest.json by default. A second build of the same immutable inputs resolves to the same dataset version. Existing version directories are never overwritten.

## Patient-level partitions and identity resolution

The default split is 80% train, 10% validation and 10% test. The SHA256_GROUPED_PATIENT_V1 algorithm assigns one split to a source-person identifier using the fixed seed. Every row in the selected tables that resolves to that same person uses the same split, avoiding a row-level random split in which one patient's records could appear in both train and validation.

- MIMIC-IV: use subject_id; tables that omit it can resolve hadm_id through hosp.admissions or stay_id through icu.icustays. Tables without a resolvable person key are labelled context, not assigned randomly to train/validation/test.
- eICU-CRD: use uniquePid; tables with only patientUnitStayID are resolved through patient.csv[.gz] to patient.uniquePid. This groups readmissions/unit stays for the same deidentified person. A unit stay is not itself treated as the person identity.

The small compressed identity index is versioned and SHA-256 verified at load time. Index size is bounded by maxIdentityIndexEntries (default 2,000,000). An input table whose person identity cannot be resolved remains context; the loader never guesses a person key.

## Source-faithful canonical rows

The loader returns a common envelope while preserving the original source columns/values and primary-key semantics:
- dataset version, source/release/table, source key and identity method;
- resolved person ID, split, original nullable values;
- original file SHA-256 and row ordinal;
- source-native temporal representation;
- supervision.status=NOT_CONFIGURED and no inferred labels.

Temporal semantics are intentionally not normalized to false UTC:
- MIMIC timestamps are preserved as deidentified source timestamps without timezone. charttime remains the source event time; storetime is retained as a separate source field and is never substituted for it.
- eICU offsets remain relative minutes from the relevant patientUnitStayID admission. The canonical row carries the offset origin. Offsets from different unit stays are never compared or joined as if they were absolute timestamps.

Source values are kept as strings/null in v0.1. A later feature encoder must explicitly define units, categorical vocabularies, missing-value treatment, and type conversions rather than silently coercing original values.

## Streaming mini-batches

The library API is exported from src/data-sources/versioned-dataset.js:

    import { iterateMiniBatches } from "./src/data-sources/versioned-dataset.js";

    for await (const item of iterateMiniBatches({
      manifestPath: ".local/medflow-datasets/<version>/dataset-manifest.json",
      sourceRoot: "C:/MEDFLOW/data/raw/mimic_iv",
      table: "icu.chartevents",
      split: "train",
      batchSize: 128
    })) {
      if (item.kind === "complete") {
        // sourceHashVerified=true means the entire source file was read and matched.
        continue;
      }
      // item.records is bounded by batchSize. Consume it before requesting the next batch.
    }

Command-line audit (prints counts only; it never prints source rows):

    npm run medflow:dataset -- batch --manifest=.local\medflow-datasets\<version>\dataset-manifest.json --path=C:\MEDFLOW\data\raw\mimic_iv --table=icu.chartevents --split=train --batch-size=128

The loader hashes compressed source bytes during the same sequential pass used to parse and emit batches. It verifies the file hash only after the full file has been consumed; a caller that stops the async iterator early has not completed source-integrity verification. Batch size is capped at 4,096 records.

## Data quality and validation scope

Before the dataset manifest is published, every selected source table is checked against its pinned DDL:
- exact header names and column order;
- CSV row width;
- primary-key fields present and non-null;
- basic DDL nullability/type-format checks;
- original selected-file byte count and SHA-256;
- patient grouping/split counts.

The quality gate is deliberately named STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED when those checks pass. A table without a source-declared primary key (for example, MIMIC-IV icu.chartevents in the pinned DDL) is reported as such and uses a stable source-file row ordinal bound to the original file SHA-256; MEDFLOW does not invent a clinical/source PK. V0.1 does not claim a full primary-key duplicate sweep or cross-table foreign-key verification in the streaming build. Use the already integrated Clinical Data Validation Lab / disposable PostgreSQL DDL import before promoting data into any downstream cohort. Clinical correctness, target validity, missingness interpretation, outcome leakage and label definition require separate domain-specific review.

The existing source DDL snapshots are pinned in research/critical-care-schema-snapshots/; their hashes are incorporated into the dataset version. Do not replace those schemas with handwritten approximations.

## Governance and no-copy guarantees

- Restricted source staging manifest required; credentialled MIMIC/eICU access is still individual and DUA-bound.
- The original files remain the loader input. originalSourceFilesCopied=false.
- Clinical Core write-back and institutional import remain false.
- modelTrainingStatus=NOT_ASSESSED; clinical prediction training is blocked in this increment.
- No labels are inferred from mortality, diagnosis, APACHE or other outcome columns.
- Synthetic-only datasets are marked SOFTWARE_PIPELINE_TEST_ONLY_NOT_CLINICAL_TRAINING.

The next increment can define source-specific feature/target contracts and a framework adapter (for example PyTorch) after dataset rights, cohort design, leakage review, outcome windows, missingness policy, and independent clinical/informatics approval are specified.
