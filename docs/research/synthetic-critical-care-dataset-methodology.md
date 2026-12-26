# MEDFLOW — Synthetic critical-care datasets: MIMIC-IV and eICU-CRD

**Status:** deterministic, source-shaped software fixtures. These files are not copies, extracts, reconstructions, or validated replicas of the restricted source databases.

## Purpose and isolation

PhysioNet credentialed access to MIMIC-IV and full eICU-CRD is pending. MEDFLOW can develop source-specific ingestion contracts now by generating synthetic relational packages that follow documented table structures, identifier hierarchies, time conventions, and selected cohort-level parameters.

The generator:
- creates CSV.GZ packages locally in `.local/medflow-data-sources/synthetic-critical-care`;
- creates a per-profile provenance manifest and a generation report with SHA-256 hashes;
- reopens each written gzip table and audits checksum, compressed size, CSV column count/header, record count, path containment and synthetic governance flags;
- never downloads, reads, uploads, or derives values from restricted patient records;
- never writes rows to PostgreSQL, PISET, or the institutional clinical Core.

Every package declares `SYNTHETIC_ONLY`, `containsRealPatientData=false`, and `derivedFromRestrictedRows=false`. Generated values must not be presented as actual MIMIC/eICU records.

## Evidence base and structural choices

### MIMIC-IV 3.1

References:
- Johnson et al. (2023), *MIMIC-IV, a freely accessible electronic health record dataset*, Scientific Data. DOI: https://doi.org/10.1038/s41597-022-01899-x
- Official MIMIC-IV v3.1 release and release notes: https://physionet.org/content/mimiciv/3.1/
- Official schema overview: https://mimic.mit.edu/docs/iv/about/schema-overview.html
- Official PostgreSQL schema/loader: https://github.com/MIT-LCP/mimic-code/tree/main/mimic-iv/buildmimic/postgres
- MIMIC-IV-ED paper/data documentation: https://physionet.org/content/mimic-iv-ed/2.2/

The synthetic package keeps three source modules distinct:

- `hosp`: all 22 core MIMIC-IV hospital tables receive CSV.GZ files with source DDL column headers. Synthetic rows are currently generated for `patients`, `admissions`, `transfers`, `diagnoses_icd`, `d_icd_diagnoses`, `d_labitems`, `labevents`, and `prescriptions`; the other 14 tables are header-only.
- `icu`: all 9 core MIMIC-IV ICU tables receive CSV.GZ files with source DDL column headers. Synthetic rows are currently generated for `icustays`, `caregiver`, `d_items`, `chartevents`, `inputevents`, `outputevents`, and `procedureevents`; `datetimeevents` and `ingredientevents` are header-only.
- `ed`: the 4 MIMIC-IV-ED tables `edstays`, `triage`, `vitalsign`, and `diagnosis` are emitted as a separately versioned module and receive synthetic rows.

The generator respects the source identifier hierarchy: `subject_id` identifies a person, `hadm_id` a hospitalization, and `stay_id` an ICU stay or ED stay in the ED module. ICU events link by `stay_id` and `itemid`; `d_items` resolves the ICU item. ED stays link to hospital admissions when admitted; an ED-only encounter has a null `hadm_id`. The ED stay is joined to the corresponding ED transfer event. ICU stay IDs are derived from the transfer ID of the ICU-entry location.

The MIMIC-IV release notes report 364,627 unique individuals, 223,452 people with at least one hospitalization, 546,028 hospital admissions, and 94,458 ICU stays in the published cohort. The ED module's release documentation reports 425,087 ED stays, including 141,175 people seen in the ED without a hospital admission. MEDFLOW uses these counts only as coarse hierarchy/scaling anchors. It does not force the small synthetic sample to match source counts.

ED details retained by the fixture:
- Triage uses ESI-style acuity 1–5 (1 is most acute), without inventing a separate timestamp field; in the source, ED arrival time is the closest approximation for triage time.
- Triage temperature is generated in Fahrenheit, matching the ED field convention.
- ED vital signs use irregular 1–4 hour intervals rather than an artificial continuous monitor stream.
- ED missingness rates are taken as approximate software parameters from MIMIC-IV-ED v2.1 table documentation; these are not asserted as v3.1-specific rates.

### eICU-CRD 2.0

References:
- Pollard et al. (2018), *The eICU Collaborative Research Database, a freely available multi-center database for critical care research*, Scientific Data. DOI: https://doi.org/10.1038/sdata.2018.178
- Official PhysioNet eICU-CRD 2.0 release: https://physionet.org/content/eicu-crd/2.0/
- Official schema and table descriptions: https://eicu.mit.edu/gettingstarted/overview/
- Official PostgreSQL DDL: https://github.com/MIT-LCP/eicu-code/blob/main/build-db/postgres/postgres_create_tables.sql
- `vitalPeriodic` table documentation: https://github.com/MIT-LCP/eicu-code/blob/main/website/content/eicutables/vitalPeriodic.md
- eICU patient/hospital/data-quality characterization: https://pubmed.ncbi.nlm.nih.gov/33044284/
- ICU length-of-stay quantiles: https://academic.oup.com/gigascience/article/doi/10.1093/gigascience/giad041/7198370

The source's multi-centre structure is retained: `hospitalID` identifies a contributing hospital, `wardID` identifies a unit, `patientUnitStayID` identifies a unit stay, `patientHealthSystemStayID` groups a hospital-system stay, and `uniquePid` links repeat encounters for a person. Clinical offsets are minute offsets relative to unit admission.

A single hospital-system stay can contain multiple ICU unit stays. The synthetic generator now represents a transfer as another patient row with the same `patientHealthSystemStayID` and `uniquePid`, a new `patientUnitStayID`, incremented `unitVisitNumber`, and `unitStayType=transfer`. The destination unit is selected from the same synthetic hospital. For the subsequent unit row, `hospitalAdmitOffset` and `hospitalDischargeOffset` are shifted by the elapsed minutes since the prior unit admission, preserving the same hospital-level length of stay while making all offsets relative to the new unit admission. Events at or after the transfer are re-keyed to the destination `patientUnitStayID` and their minute offsets are shifted; medication and ventilation intervals crossing the boundary are split.

The configured transfer probability is 0.15 by default. This is an explicit MEDFLOW engineering stress parameter, not a frequency estimate from Pollard et al. or the eICU source cohort. It is configurable in tests and the generator API so deterministic edge-case suites can force or disable transfer generation.

The selected eICU output tables include:
- episode, admission and diagnosis: `hospital`, `patient`, `admissiondx`, `diagnosis`;
- physiologic and laboratory observations: `lab`, `customlab`, `vitalPeriodic`, `vitalAperiodic`, `apacheApsVar`;
- medication and fluid: `medication`, `infusionDrug`, `admissionDrug`, `intakeOutput`, `allergy`;
- nursing, history and care planning: `note`, `nurseAssessment`, `nurseCare`, `nurseCharting`, `pastHistory`, `physicalExam`, `carePlanCareProvider`, `carePlanEOL`, `carePlanGeneral`, `carePlanGoal`, `carePlanInfectiousDisease`;
- respiratory and treatment: `treatment`, `respiratoryCare`, `respiratoryCharting`, `microLab`.

Two important source semantics are preserved:
- `medication` represents active medication orders; it does not prove administration. Continuous infusions are represented separately in `infusionDrug`. `admissionDrug` is a sparse prior-to-ICU medication-history table.
- `vitalPeriodic` represents monitor-derived five-minute median values (the documentation describes one-minute averages archived as five-minute medians). These values are not necessarily validated by a bedside provider. `saO2` is treated as monitor SpO2, not arterial blood-gas oxygen saturation.

Hospital-level interface coverage is modelled explicitly. When an interface is absent, the corresponding synthetic rows are absent. Missing source rows must not be interpreted as proof that an event did not occur.

`apacheApsVar` contains synthetic physiologic inputs only. `apachePatientResult` and `apachePredVar` headers are emitted, but no rows are generated: MEDFLOW does not fabricate APACHE scores, risk predictions, or outcome probabilities.

Repeated encounters for the same `uniquePid` remain separate hospital-system stays with distinct `patientHealthSystemStayID` values. Within one hospital-system stay, the fixture now supports sequential ICU unit stays with distinct `patientUnitStayID` values and explicit `unitVisitNumber` / `unitStayType=transfer` semantics. The exact frequency and edge cases must still be reconciled against the credentialed eICU release; the configured 0.15 transfer probability is only a software stress parameter.

## Static DDL column-parity audit

A static audit compared the column arrays used by the generator against the official source PostgreSQL DDL checked into the MIT-LCP repositories:

- **MIMIC-IV:** all 22 `hosp` and all 9 `icu` table headers have exact column-name parity with `MIT-LCP/mimic-code/mimic-iv/buildmimic/postgres/create.sql`. Four separately defined MIMIC-IV-ED tables are included from the companion release.
- **eICU-CRD:** all 31 selected `eicu` tables have exact column-name parity with `MIT-LCP/eicu-code/build-db/postgres/postgres_create_tables.sql`, including the source spellings `cplcareprovderid` and `apachepatientresultsid`.
- **MIMIC-IV-ED:** the `edstays`, `triage`, `vitalsign`, and `diagnosis` columns were checked against the official MIMIC-IV-ED 2.2 release descriptions. This companion module is not part of the core MIMIC-IV `hosp`/`icu` DDL file used for the first two comparisons.

This is a **column-name-only static comparison**. It does not yet prove full type/nullability/primary-key/foreign-key parity, CSV-to-PostgreSQL import success, or equivalence to a downloaded release. In particular, the eICU `apachePatientResult` and `apachePredVar` files contain the matching headers but zero generated rows.

## Parameter provenance

| Parameter | Value or rule | Provenance |
|---|---|---|
| MIMIC-IV cohort hierarchy | 364,627 persons; 223,452 with hospitalization; 546,028 hospital admissions; 94,458 ICU stays | MIMIC-IV release notes; published cohort anchors |
| MIMIC-IV-ED | 425,087 ED stays; 141,175 ED-only persons | MIMIC-IV-ED release paper/documentation |
| MIMIC ED triage and vitals missingness | approximate per-field rates derived from documented MIMIC-IV-ED v2.1 missing counts | Official ED table documentation; used as software QA parameters, not asserted as MIMIC-IV 3.1 rates |
| eICU cohort | 139,367 unique patients; 200,859 patient-unit encounters; 208 hospitals; 335 units | eICU-CRD paper |
| eICU age and gender | age mean 62.1 years, SD 16.7; male 53.96%, female 45.95%, other 0.09% | Published eICU cohort description |
| eICU ICU length of stay | median 1.57 days; IQR 0.82–2.97; log-normal `mu` and `sigma` derived from those quantiles | Published cross-dataset ICU summary; generator is an approximation, not a fit to raw records |
| eICU ventilation / intubation / dialysis | midpoint of published reported ranges 20–33%, 15–24%, and 3–5% | eICU data-quality characterization; source authors report query-method variation |
| eICU observed hospital mortality | 5.4%, as a synthetic discharge-status stress parameter independent of generated diagnosis labels | eICU data-quality characterization; not used as clinical truth |
| eICU monitor interval | 5 minutes | Official `vitalPeriodic` table documentation |
| eICU repeat encounter probability | one Bernoulli readmission opportunity; adjusted for the independent 5.4% synthetic mortality parameter to approximate the cohort mean encounters/person | Derived approximation from 200,859 / 139,367; does not reproduce the empirical repeat-count distribution |
| eICU multiple ICU-unit stays within one hospital-system stay | 0.15 transfer probability per eligible synthetic unit stay by default | **MEDFLOW engineering stress parameter; not a published eICU transfer prevalence** |
| eICU interface coverage | source-default: 88% lab, 92% periodic vitals, 78% medication, 80% intake/output | **MEDFLOW engineering stress knobs; not measured paper prevalence** |
| eICU interface stress presets | complete: 100% each; sparse: 25% / 40% / 30% / 35%; offline: 0% each | **MEDFLOW engineering scenarios, not source prevalence estimates** |
| eICU hospital size categories | `<100`, `100 - 249`, `250 - 499`, `>= 500` | Official eICU hospital table/demo value labels; the synthetic profile uses these exact category strings |
| eICU hospital size weights and unit allocation | right-skewed synthetic distribution with minimum one unit per hospital | **MEDFLOW engineering assumption**; paper describes the multicentre cohort, but these exact weights are not published cohort proportions |
| eICU note/nursing/care-plan/respiratory row probabilities | configurable Bernoulli generation probabilities in the method profile | **MEDFLOW engineering assumptions**; not source prevalence estimates |
| MIMIC age range, admission LOS, event density and medication mix | seeded synthetic distributions | **MEDFLOW test assumptions**, not published marginal distributions |
| MIMIC ED-linked admission share | approximate derived ratio `(425087 - 141175) / 546028` | **MEDFLOW hierarchy approximation**, not a published conditional probability |
| MIMIC and eICU diagnosis labels | `SYN000x` software-only categories | **MEDFLOW engineering labels**, not ICD coding or clinical diagnosis |
| APACHE result tables | schema headers only; zero generated result rows | Deliberate no-fabrication control; no synthetic score/prediction ground truth |

The parameter anchors do not imply that a normal or log-normal generator reproduces the real source distributions. Query definitions affect some intervention rates. Synthetic values do not encode causal or diagnostic relationships and are not model labels.

## Output

Default invocation:

```powershell
npm run medflow:data-synthetic-critical-care
```

Equivalent direct invocation:

```powershell
node scripts/generate-synthetic-critical-care.js --profile=both --patients=500 --seed=20261225 --hospitals=208 --units=335 --periodic-minutes=5 --interface-profile=source-default --output=.local/medflow-data-sources/synthetic-critical-care
```

Interface availability stress runs:

```powershell
node scripts/generate-synthetic-critical-care.js --profile=eicu --patients=500 --interface-profile=complete
node scripts/generate-synthetic-critical-care.js --profile=eicu --patients=500 --interface-profile=sparse
node scripts/generate-synthetic-critical-care.js --profile=eicu --patients=500 --interface-profile=offline
```

These presets change only whether simulated source interfaces are present; missing rows remain missing rather than being imputed. They are engineering stress conditions, not empirical eICU rates.

Profile-specific runs:

```powershell
node scripts/generate-synthetic-critical-care.js --profile=mimic --patients=1000
node scripts/generate-synthetic-critical-care.js --profile=eicu --patients=1000 --hospitals=208 --units=335 --periodic-minutes=5
```

Run the independent package audit without regenerating data:

```powershell
npm run medflow:data-synthetic-critical-care -- --audit-only
```

The audit reads only the local synthetic files and manifests. It does not connect to PhysioNet or PostgreSQL.

The local output contains:
- `.local/medflow-data-sources/synthetic-critical-care/mimic-iv-3.1-synthetic/hosp/*.csv.gz`
- `.local/medflow-data-sources/synthetic-critical-care/mimic-iv-3.1-synthetic/icu/*.csv.gz`
- `.local/medflow-data-sources/synthetic-critical-care/mimic-iv-3.1-synthetic/ed/*.csv.gz`
- `.local/medflow-data-sources/synthetic-critical-care/eicu-crd-2.0-synthetic/eicu/*.csv.gz`
- per-profile `synthetic-manifest.json` and top-level `generation-report.json`.

The manifests distinguish schema completeness from row population: MIMIC emits 35 tables total (22 `hosp`, 9 `icu`, 4 ED), while the eICU profile emits all 31 core tables. Header-only tables are explicitly counted and listed; an empty file is not a claim that the actual source release has no records. The MIMIC and eICU profiles intentionally use synthetic ID ranges, synthetic diagnostic code strings (`SYN000x`), and conspicuous synthetic values. CSV column names and selected table relationships are source-shaped; clinical content is not.

## Validation included

The generator validates before writing:
- person/admission/ICU/ED/transfer foreign-key scope and identifier uniqueness;
- MIMIC `stay_id` / `itemid` dictionary relationships, ED-to-transfer mapping, triage range, ED-vitals time bounds and ICU event time bounds;
- eICU hospital/unit/stay scope, multiple unit stays grouped under one hospital-system stay, unitVisitNumber/unitStayType sequence, hospital-level offset consistency, offset bounds, medication order/start/stop chronology and nursing/respiratory entry ordering;
- eICU interface-driven missingness and the exact configured `vitalPeriodic` interval;
- synthetic manifests, gzip CSV headers and per-file SHA-256 digests.

Tests cover deterministic output for fixed seeds, ED-only MIMIC encounters, eICU repeated-patient encounters, interface absence, APACHE no-fabrication controls and local artifact manifests. These are software/schema integrity tests, not clinical validation.

## Explicit limits and acceptance boundary

1. **Structural subset:** neither generated profile contains every table/column in the complete release. Compare against the exact source DDL and versioned package after credentialed access is granted.
2. **No clinical distribution validation:** generated vital signs, labs, interventions, diagnoses, ventilation and outcomes are software fixtures. They are not clinical ground truth, a treatment recommendation, or a clinically representative cohort.
3. **No model-training or evaluation claim:** do not use these fixtures to report clinical accuracy, model generalization, model benefit, or performance against a reference standard.
4. **No Mexican population inference:** neither source represents Querétaro or the Mexican hospital network. The multi-hospital structure is an ETL/schema stress scaffold only.
5. **No source connection claim:** generator output is local synthetic staging, not an upstream MIMIC/eICU connection.
6. **No clinical Core write:** these fixtures are not imported into production or institutional patient tables.

When PhysioNet access is granted, perform a release-specific schema and field-width comparison against MIMIC-IV 3.1 and eICU-CRD 2.0. Then run the same integrity and temporal QA suite against the authorized local data. Do not copy restricted raw rows to GitHub, CI, this chat, or external services.


## SQL nullability reconciliation (DDL v0.1)

The pinned PostgreSQL DDL inventory is now checked at the column and relational level. A generated eICU medication fixture must supply a non-null integer for `GTC`; the synthetic generator uses `0` only as a structural test sentinel so the source table's `NOT NULL` contract can be exercised. This value is not asserted to be a valid Generic Therapeutic Class, is not a medication dictionary mapping, and must never be interpreted as a source-derived clinical class. It is synthetic software-test data only.

The eICU table inventory contains 31 tables and 391 SQL columns. The earlier 417-column estimate double-counted commas inside `NUMERIC(precision, scale)` declarations; the top-level SQL parser now treats these as one type declaration and records the corrected count. MIMIC-IV ED `edstays` is emitted in the exact column order of its pinned DDL (`subject_id, hadm_id, stay_id, ...`). The ED `medrecon` and `pyxis` tables remain source-only and are not claimed as generated.


## eICU PostgreSQL key and foreign-key execution order

The exact eICU source snapshot includes `postgres_create_tables.sql`, `postgres_add_indexes.sql`, and `postgres_add_constraints.sql`. The upstream build sequence adds the index script after loading. It creates primary keys on `hospital` and `patient` needed by the optional FK graph. The staging harness therefore runs indexes before foreign keys. The optional FK script redeclares the patient primary key under a different name; immediately before applying that source script, the harness drops the just-created `patient_pk`, allowing the FK script to recreate the same `patientunitstayid` key as `patient_pk_ptunit_id`. No foreign-key statement is removed or weakened. All original SQL snapshots remain unchanged and their blob hashes are pinned.
