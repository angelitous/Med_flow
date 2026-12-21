# MEDFLOW Synthetic Clinical Case Atlas

This module defines a synthetic-only longitudinal clinical case format, an initial three-case seed corpus stored as deterministic gzip JSON, and a deterministic validator.

## Scope and safety boundary

- All fixtures are synthetic scenarios, not real patient records. They must never be imported into a real patient's chart.
- All clinical notes remain drafts (draft_for_clinical_review). No generator approves, attests to, prescribes, diagnoses, or signs for a clinician.
- The three fixtures are engineering seeds, not a clinically adjudicated gold standard. They require independent specialty review before educational release or model evaluation.
- No raw DICOM/pixels, ECG waveform, instrument binary, complete medication administration record (MAR), or minute-level flowsheet is bundled. Missing source artifacts are explicitly declared rather than fabricated.
- This is not evidence that one million cases have been produced. Scaling is gated by specialty adjudication, lineage-aware splits, independent quality measures and release manifests.

## Validate

Requires the repository's declared root dependencies ajv and ajv-formats.

    node --test simulation/clinical-case-atlas/test/clinical-case-atlas.test.js
    node simulation/clinical-case-atlas/scripts/validate-clinical-case-corpus.js

To validate another directory containing .json or .json.gz files:

    node simulation/clinical-case-atlas/scripts/validate-clinical-case-corpus.js path/to/json-files

The validator performs JSON Schema 2020-12 validation, chronology checks, evidence-reference resolution, lab/imaging/microbiology metadata checks, missingness checks, draft-only constraints, duplicate-ID checks and direct-identifier-key screening. It does not establish physiologic plausibility, guideline concordance, linguistic quality, absence of free-text identifiers, or clinical safety.

## Seed cases

| Case | Complexity | Scenario | Lifecycle |
|---|---:|---|---|
| case-0001-cap.json.gz | 1 | Community-acquired pneumonia, initial assessment and follow-up | Draft / clinical review pending |
| case-0002-hf-af-ckd.json.gz | 2 | Acute decompensated HFrEF with atrial fibrillation and reported CKD/anemia | Draft / clinical review pending |
| case-0003-dka-pyelonephritis-sepsis.json.gz | 3 | DKA with complicated pyelonephritis, bacteremia, acute kidney injury and ICU trajectory | Draft / clinical review pending |

The third scenario does not assert septic shock because the seed does not contain the primary medication-administration and complete hemodynamic records needed to substantiate that classification.