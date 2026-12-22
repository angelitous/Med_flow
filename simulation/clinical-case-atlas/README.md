# MEDFLOW Synthetic Clinical Case Atlas

Synthetic-only longitudinal clinical cases with source-linked evidence, professional-review draft notes, a versioned manifest and a deterministic validator.

## Scope and safety boundary

- All records are authored synthetic scenarios, not real patient records. They must never be imported into a real patient's chart.
- All clinical notes remain `draft_for_clinical_review`. No generator approves, attests to, prescribes, diagnoses, or signs for a clinician.
- The current twenty-seven seed cases are engineering examples, not clinically adjudicated gold standards. They require independent specialty review before educational release or use in model evaluation.
- No raw DICOM/pixels, ECG waveform, instrument binary, complete medication administration record (MAR), or minute-level flowsheet is bundled. Some cases include explicitly synthetic medication-administration events for testing provenance; those are not real regimens or care recommendations.
- Twenty-seven cases are not one million cases. Scaling is gated by specialty adjudication, lineage-aware splits, independent quality measures and release manifests.

## Validate

Requires the repository's declared root dependencies Ajv and ajv-formats.

    node --test simulation/clinical-case-atlas/test/clinical-case-atlas.test.js
    node --test simulation/clinical-case-atlas/test/clinical-case-governance.test.js
    node simulation/clinical-case-atlas/scripts/validate-clinical-case-corpus.js
    node --input-type=module -e "import { validateGovernanceRepository } from './simulation/clinical-case-atlas/scripts/validate-clinical-case-governance.js'; console.log(JSON.stringify(validateGovernanceRepository(), null, 2));"

To validate another directory containing .json or .json.gz files:

    node simulation/clinical-case-atlas/scripts/validate-clinical-case-corpus.js path/to/json-files

The validator performs JSON Schema 2020-12 validation, note/source chronology, result-event chronology, problem-list first-recorded/source-result chronology for cases explicitly marked reviewed, evidence-reference resolution, lab/imaging/microbiology metadata checks, missingness checks, draft-only constraints, duplicate-ID checks and direct-identifier-key screening. Timeline event time is the time of the clinical event; source collection/result time may follow it when the source is documented later. A note, unlike a clinical event, cannot cite evidence that had not resulted by the note's authored time. The validator does not establish physiologic plausibility, guideline concordance, linguistic quality, absence of free-text identifiers, or clinical safety.

## Seed cases

| Case | Tier | Clinical trajectory | Lifecycle |
|---|---:|---|---|
| case-0001-cap.json.gz | 1 | Community-acquired pneumonia and outpatient follow-up | Draft / clinical review pending |
| case-0002-hf-af-ckd.json.gz | 2 | Acute decompensated HFrEF, atrial fibrillation and reported CKD/anemia | Draft / clinical review pending |
| case-0003-dka-pyelonephritis-sepsis.json.gz | 3 | DKA, complicated pyelonephritis, bacteremia, AKI and ICU trajectory | Draft / clinical review pending |
| case-stroke-lvo-0004.json | 4 | Acute ischemic stroke, left M1 occlusion, thrombectomy and 90-day recovery | Draft / clinical review pending |
| case-acs-inferior-0005.json | 4 | Inferior STEMI, primary PCI, residual coronary disease and renal uncertainty | Draft / clinical review pending |
| case-appendicitis-perforated-0006.json | 4 | Perforated appendicitis, source control, pathology and follow-up | Draft / clinical review pending |
| case-copd-hypercapnic-0007.json | 4 | COPD exacerbation, hypercapnic respiratory failure and NIV | Draft / clinical review pending |
| case-preeclampsia-severe-0008.json | 4 | Preeclampsia with severe features, delivery and postpartum follow-up | Draft / clinical review pending |
| case-rsv-bronchiolitis-0009.json | 3 | Infant RSV bronchiolitis, hypoxemia and feeding support | Draft / clinical review pending |
| case-mcrc-00010.json | 5 | Metastatic colorectal cancer, molecular profile and longitudinal restaging | Draft / clinical review pending |
| case-biliary-pancreatitis-cholangitis-0011.json | 4 | Biliary pancreatitis, cholangitis, ERCP, cholecystectomy and follow-up | Draft / clinical review pending |
| case-variceal-bleed-cirrhosis-0012.json | 5 | Variceal hemorrhage in decompensated cirrhosis with encephalopathy and AKI | Draft / clinical review pending |
| case-postpartum-hemorrhage-atony-0013.json | 5 | Primary postpartum hemorrhage by uterine atony, quantified blood loss, balloon tamponade, transfusion and follow-up | Draft / clinical review pending |
| case-neonatal-sepsis-meningitis-0014.json | 5 | Late-onset neonatal sepsis, bacterial meningitis, electroclinical seizures and auditory/neurodevelopmental follow-up | Draft / clinical review pending |
| case-tb-mdr-pulmonary-0015.json | 5 | Cavitary pulmonary TB with rifampicin/isoniazid resistance, molecular/culture confirmation and serial conversion monitoring | Draft / clinical review pending |
| case-polytrauma-splenic-pelvic-tbi-0016.json | 5 | Hemorrhagic polytrauma with splenic, pelvic, femoral and intracranial injuries, source control and rehabilitation | Draft / clinical review pending |
| case-aml-older-adult-neutropenic-bacteremia-0017.json | 5 | Older-adult AML, molecular diagnosis, febrile neutropenia, E. coli bacteremia and residual-disease assessment | Draft / clinical review pending |
| case-lupus-nephritis-class-iv-v-0018.json | 5 | Proliferative class IV-G plus membranous class V lupus nephritis, biopsy and renal trajectory | Draft / clinical review pending |
| case-geriatric-hip-fracture-delirium-0019.json | 5 | Displaced femoral-neck fracture, anticoagulation, postoperative delirium and rehabilitation | Draft / clinical review pending |
| case-nonvariceal-peptic-ulcer-bleed-0020.json | 5 | Nonvariceal gastric-ulcer hemorrhage, anticoagulant exposure, endoscopic hemostasis and H. pylori | Draft / clinical review pending |
| case-immune-ttp-adamts13-0021.json | 5 | Immune TTP, pre-TPE ADAMTS13 sampling, neurologic/cardiac involvement and platelet recovery | Draft / clinical review pending |
| case-native-aortic-endocarditis-abscess-0022.json | 5 | Native aortic MSSA endocarditis, periannular abscess, splenic embolus, valve surgery and tissue microbiology | Draft / clinical review pending |
| case-anti-gbm-pulmonary-renal-dah-0026.json | 5 | Anti-GBM pulmonary-renal syndrome, diffuse alveolar hemorrhage, crescentic GN, dialysis and respiratory follow-up | Draft / clinical review pending |
| case-caps-multiorgan-thrombosis-0027.json | 5 | Catastrophic APS with influenza trigger, pulmonary/renal/cerebral/skin thromboses, TMA, TPE and 12-week aPL follow-up | Draft / clinical review pending |

Current volume: **26 cases; 99 clinical notes; 300 evidence records; 42 follow-up records.** See `corpus-manifest.json` for per-case counts and Git object references.

The tier is a design-complexity label, not a measure of patient worth, prognosis or clinician performance.

## Important design decisions

- Missing/not-assessed domains are explicit and have reasons; they are not converted into negative findings.
- Serial lab values are separate evidence events with their own collection and result times.
- A note cannot cite evidence that resulted after its authored time. A presentation or clinical-event timestamp can precede later source registration; a result event cannot precede its reported result.
- Imaging reports are not DICOM image data; ECG interpretations are not raw ECG waveforms.
- Medication orders are not administration records. Do not invent dose, route, frequency, start/stop time or response when no MAR/order evidence exists.
- A single low eGFR does not establish chronic kidney disease without longitudinal criteria.
- A single lesion-size change does not establish a RECIST response without the complete target/non-target assessment.
- A suspected mechanism (for example, cardioembolism) remains distinct from a confirmed observation (for example, atrial fibrillation on telemetry).
- The stroke seed does not claim IV thrombolysis because the primary medication-order/MAR evidence is absent.
- The obstetric hypertensive-disorder seed does not claim complete HELLP syndrome without documented hemolysis assessment.
- The postpartum hemorrhage seed records quantified loss and distinguishes transfusion initiation from completion.

## Adjudication and source completeness

Every case has a pending adjudication record and a source-inventory record in `adjudication-register.json` and `source-completeness-register.json`. All current records remain `not_started`; no reviewer identities, credential verifications or clinical decisions have been fabricated. Tier 1–2 requires specialty plus independent documentation review; tier 3–5 requires two distinct independent specialty reviewers. Disagreements require a third-party adjudicator. Critical/major open findings block educational release.

The inventory distinguishes synthetic fixture payloads from actual source artifacts. Raw DICOM/pixels, original ECG waveforms, complete medication administration records, and minute-level nursing flowsheets are declared not retained in the atlas. Other sources remain individually unassessed until a source audit is recorded. `present_in_fixture` requires evidence refs; external source artifacts require a SHA-256 reference. The release gate blocks educational release while source domains remain unassessed/pending or required sources are missing. `clinical_use_authorized` remains false for all synthetic records.

See `docs/research/clinical-case-atlas/07-clinical-adjudication-and-source-inventory.md` for the workflow and interoperability boundaries.

## Limits

The validator cannot prove clinical correctness or detect every implausible narrative. Independent clinical adjudication remains a release requirement. The current corpus does not demonstrate model safety, local prevalence, practice patterns in Mexican hospitals, or readiness for clinical deployment.

## Evidencia y guía de referencia

La matriz por especialidad y la auditoría de fundamentos clínicos están en `docs/research/clinical-case-atlas/05-specialty-guideline-matrix.md` y `docs/research/clinical-case-atlas/08-clinical-guideline-and-foundation-audit.md`. Cada fuente debe identificar si estaba disponible en la fecha simulada del episodio, si se incorporó solo como auditoría retrospectiva o si es contexto normativo mexicano. La cita de una guía no valida por sí sola los valores sintéticos ni sustituye adjudicación clínica independiente.

## Problem-list evidence chronology

For cases marked `problem_reference_temporal_audit: reviewed`, every evidence item referenced by a problem row must have a `resulted_at` no later than that problem's `first_recorded_at`. Later pathology, cultures, procedures and follow-up findings belong in later problem rows, notes or timeline events; they must not be back-projected into the initial diagnosis. Cases 0001–0003 are compressed legacy seeds and remain explicitly `pending` for this audit until their full payloads are manually reviewed.
