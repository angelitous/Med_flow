# MEDFLOW Synthetic Clinical Case Atlas

Synthetic-only longitudinal clinical cases with source-linked evidence, professional-review draft notes, a manifest and a deterministic validator.

## Scope and safety boundary

- All records are authored synthetic scenarios, not real patient records. They must never be imported into a real patient's chart.
- All generated clinical notes remain `draft_for_clinical_review`. No generator approves, attests to, prescribes, diagnoses, or signs for a clinician.
- The current ten seed cases are engineering examples, not clinically adjudicated gold standards. They require independent specialty review before educational release or use in model evaluation.
- No raw DICOM/pixels, ECG waveform, instrument binary, complete medication administration record (MAR), or minute-level flowsheet is bundled. Missing source artifacts are explicitly declared rather than fabricated.
- Ten cases are not one million cases. Scaling is gated by specialty adjudication, lineage-aware splits, independent quality measures and release manifests.

## Validate

Requires the repository's declared root dependencies Ajv and ajv-formats.

    node --test simulation/clinical-case-atlas/test/clinical-case-atlas.test.js
    node simulation/clinical-case-atlas/scripts/validate-clinical-case-corpus.js

To validate another directory containing .json or .json.gz files:

    node simulation/clinical-case-atlas/scripts/validate-clinical-case-corpus.js path/to/json-files

The validator performs JSON Schema 2020-12 validation, chronology checks, evidence-reference resolution, lab/imaging/microbiology metadata checks, missingness checks, draft-only constraints, duplicate-ID checks and direct-identifier-key screening. It does not establish physiologic plausibility, guideline concordance, linguistic quality, absence of free-text identifiers, or clinical safety.

## Seed cases

| Case | Tier | Clinical trajectory | Lifecycle |
|---|---:|---|---|
| case-0001-cap.json.gz | 1 | Community-acquired pneumonia and outpatient follow-up | Draft / clinical review pending |
| case-0002-hf-af-ckd.json.gz | 2 | Acute decompensated HFrEF, atrial fibrillation and reported CKD/anemia | Draft / clinical review pending |
| case-0003-dka-pyelonephritis-sepsis.json.gz | 3 | DKA, complicated pyelonephritis, bacteremia, AKI and ICU trajectory | Draft / clinical review pending |
| case-stroke-lvo-0004.json | 4 | Acute ischemic stroke, left M1 occlusion, thrombectomy and 90-day recovery | Draft / clinical review pending |
| case-acs-inferior-0005.json | 4 | Inferior STEMI, primary PCI, residual coronary disease and CKD assessment | Draft / clinical review pending |
| case-appendicitis-perforated-0006.json | 4 | Perforated appendicitis, source control, pathology and follow-up | Draft / clinical review pending |
| case-copd-hypercapnic-0007.json | 4 | COPD exacerbation, hypercapnic respiratory failure and NIV | Draft / clinical review pending |
| case-preeclampsia-severe-0008.json | 4 | Preeclampsia with severe features, delivery and postpartum follow-up | Draft / clinical review pending |
| case-rsv-bronchiolitis-0009.json | 3 | Infant RSV bronchiolitis, hypoxemia and feeding support | Draft / clinical review pending |
| case-mcrc-00010.json | 5 | Metastatic colorectal cancer, molecular profile and longitudinal restaging | Draft / clinical review pending |

Current volume: 10 cases; 35 clinical notes; 88 evidence records; 11 follow-up records. See `corpus-manifest.json` for per-case counts and Git object references.

The tier is a design-complexity label, not a measure of patient worth, prognosis or clinician performance.

## Important design decisions

- Missing/not-assessed domains are explicit and have reasons; they are not converted into negative findings.
- Serial lab values are separate evidence events with their own collection and result times.
- Imaging reports are not DICOM image data; ECG interpretations are not raw ECG waveforms.
- Medication orders are not administration records. Do not invent dose, route, frequency, start/stop time or response when no MAR/order evidence exists.
- A single low eGFR does not establish chronic kidney disease without longitudinal criteria.
- A single lesion-size change does not establish a RECIST response without the complete target/non-target assessment.
- A suspected mechanism (for example, cardioembolism) remains distinct from a confirmed observation (for example, atrial fibrillation on telemetry).
- The stroke seed does not claim IV thrombolysis because the primary medication-order/MAR evidence is absent.
- The obstetric seed does not claim complete HELLP syndrome without documented hemolysis assessment.

## Limits

The validator cannot prove clinical correctness or detect every implausible narrative. Independent clinical adjudication remains a release requirement. The current corpus does not demonstrate model safety, local prevalence, practice patterns in Mexican hospitals, or readiness for clinical deployment.
