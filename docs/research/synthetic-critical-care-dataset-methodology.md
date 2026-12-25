# MEDFLOW — Synthetic critical-care datasets: MIMIC-IV and eICU-CRD

**Status:** deterministic structural test fixtures; not copies, extracts, reconstructions, or validated replicas of the restricted source databases.

## Purpose

Credentialed access to MIMIC-IV and full eICU-CRD is pending. MEDFLOW can meanwhile develop and test source-specific ingestion contracts against synthetic relational packages using the published schema, identifier hierarchy, timestamp conventions, table semantics, and a clearly separated set of paper-reported cohort anchors.

The generator emits CSV.GZ packages in a local ignored directory. It never downloads, reads, uploads, or derives values from restricted records. It does not write to PostgreSQL, PISET, or the institutional clinical Core.

## Evidence base and structural choices

### MIMIC-IV 3.1

References:
- Johnson et al. (2023), *MIMIC-IV, a freely accessible electronic health record dataset*, Scientific Data. DOI: https://doi.org/10.1038/s41597-022-01899-x
- Official MIMIC-IV v3.1 release and release notes: https://physionet.org/content/mimiciv/3.1/
- Official schema overview: https://mimic.mit.edu/docs/iv/about/schema-overview.html
- Official PostgreSQL loader/schema: https://github.com/MIT-LCP/mimic-code/tree/main/mimic-iv/buildmimic/postgres

The fixture preserves these structural constraints:

- \`subject_id\` identifies the person; \`hadm_id\` identifies a hospitalization; \`stay_id\` identifies an ICU stay.
- The hospital-wide \`hosp\` module and ICU \`icu\` module remain separate.
- Hospital rows include patients, admissions, transfers, diagnoses, laboratory dictionary/results, and prescriptions.
- ICU rows include ICU stays, caregiver and item dictionaries, chart events, input events, output events, and procedure events.
- ICU event tables carry \`stay_id\` and \`itemid\`; \`d_items\` resolves the event concept. This is a small structural subset, not all MIMIC-IV tables.

The release notes describe 364,627 unique individuals, 223,452 people with at least one hospitalization, 546,028 hospitalizations, and 94,458 ICU stays in the v3.0 cohort. MEDFLOW uses the derived ratios only to set a synthetic *administrative hierarchy* (probability of a person having an admission, repeat admissions, and ICU stays per admission). They are not exact targets, and the generated count will not be forced to equal the original cohort.

### eICU-CRD 2.0

References:
- Pollard et al. (2018), *The eICU Collaborative Research Database, a freely available multi-center database for critical care research*, Scientific Data. DOI: https://doi.org/10.1038/sdata.2018.178
- Official PhysioNet eICU-CRD 2.0 release: https://physionet.org/content/eicu-crd/2.0/
- Official schema and table descriptions: https://eicu.mit.edu/gettingstarted/overview/
- Official PostgreSQL DDL: https://github.com/MIT-LCP/eicu-code/blob/main/build-db/postgres/postgres_create_tables.sql
- Periodic-vital table description: https://github.com/MIT-LCP/eicu-code/blob/main/website/content/eicutables/vitalPeriodic.md
- eICU patient/hospital/data-quality characterization: https://pubmed.ncbi.nlm.nih.gov/33044284/
- Patient cohort description: https://medinform.jmir.org/2019/1/e13006/
- ICU length-of-stay quantiles cross-dataset summary: https://academic.oup.com/gigascience/article/doi/10.1093/gigascience/giad041/7198370

The fixture preserves these source distinctions:

- \`patientUnitStayID\` is the unit-stay key; \`patientHealthSystemStayID\` groups a hospital-system stay; \`uniquePid\` links repeat stays for a synthetic person.
- \`hospitalID\` and \`wardID\` preserve the multi-hospital/multi-unit relationship.
- Clinical event times use minute offsets from the unit admission time.
- \`medication\` represents orders. It is not evidence that the medication was administered. \`infusionDrug\` is generated separately for continuous infusions.
- \`vitalPeriodic\` is emitted on the five-minute grid. The eICU documentation describes one-minute averages archived as five-minute medians, and warns that monitor values may be unvalidated. \`saO2\` is treated as monitor SpO2, not arterial blood-gas oxygen saturation.
- Hospital-level interface availability is modelled explicitly. A missing lab/vital/medication table row can represent an unavailable source interface; it must not be translated into proof that an event did not happen.

## Parameter provenance

| Parameter | Value or rule | Provenance |
|---|---|---|
| MIMIC person/admission/ICU hierarchy | source release counts above; ratios derived from those counts | MIMIC-IV release notes |
| eICU unique patients, unit encounters, hospitals, units | 139,367; 200,859; 208; 335 | eICU-CRD paper |
| eICU age | mean 62.1 years, SD 16.7; truncated to an adult synthetic range with a \`>89\` top-code | published eICU cohort description |
| eICU male/female/other shares | 53.96% / 45.95% / 0.09% | published eICU cohort description |
| eICU ICU LOS | median 1.57 days, IQR 0.82–2.97; approximated with a log-normal generator whose parameters are derived from these three quantiles | cross-dataset ICU summary |
| Ventilation / intubation / dialysis | generator uses midpoints of published reported ranges 20–33%, 15–24%, and 3–5% | eICU data-quality characterization; authors report query-method variation |\n| Observed hospital mortality | 5.4% synthetic discharge-status parameter | eICU data-quality characterization; used only as an outcome-field stress parameter, not to generate clinical truth or model labels |
| eICU monitor interval | 5 minutes | eICU table documentation |
| Per-hospital interface coverage | 88% lab, 92% periodic vitals, 78% medication, 80% intake/output by default | **MEDFLOW engineering stress knobs, not measured source prevalence** |
| Repeat synthetic eICU unit stay | 10% by default | **MEDFLOW engineering assumption** |
| Lab frequency, event density, medication names, physiologic noise and synthetic diagnosis mix | deterministic seeded distributions | **MEDFLOW test assumptions, not paper estimates** |
| MIMIC age mix, LOS, event density and ventilation rate | seeded values/assumptions | **MEDFLOW test assumptions unless explicitly named as a release-scale ratio above** |

The 5.4% observed-hospital-mortality figure is a source-cohort characterization anchor only. It is not used to label disease phenotypes, establish a validated outcome model, or estimate mortality for an actual hospital. The eICU cohort age and ICU length-of-stay parameters are distribution anchors, not a claim that a normal/log-normal random generator reproduces the real source distribution. Intervention ranges vary with query definitions in the source paper; the midpoint only creates repeatable software test cases.

## Output

Default invocation:

\`\`\`powershell
npm run medflow:data-synthetic-critical-care
\`\`\`

Equivalent direct invocation:

\`\`\`powershell
node scripts/generate-synthetic-critical-care.js --profile=both --patients=500 --seed=20261225 --hospitals=208 --units=335 --periodic-minutes=5 --output=.local/medflow-data-sources/synthetic-critical-care
\`\`\`

Profile-specific runs:

\`\`\`powershell
node scripts/generate-synthetic-critical-care.js --profile=mimic --patients=1000
node scripts/generate-synthetic-critical-care.js --profile=eicu --patients=1000 --hospitals=208 --units=335 --periodic-minutes=5
\`\`\`

The default output is ignored by Git:

- \`.local/medflow-data-sources/synthetic-critical-care/mimic-iv-3.1-synthetic/hosp/*.csv.gz\`
- \`.local/medflow-data-sources/synthetic-critical-care/mimic-iv-3.1-synthetic/icu/*.csv.gz\`
- \`.local/medflow-data-sources/synthetic-critical-care/eicu-crd-2.0-synthetic/eicu/*.csv.gz\`
- Per-profile \`synthetic-manifest.json\`, plus \`generation-report.json\`.

The MIMIC and eICU profiles intentionally use synthetic ID ranges, synthetic diagnostic code strings (\`SYN000x\`), and conspicuous synthetic labels. The CSV column names and selected table relationships are source-shaped; the clinical content is not.

## Validation included

The generator rejects invalid parameters and validates before writing:

- foreign-key scope across patients, admissions, transfers, ICU stays and event tables;
- \`stay_id\` and \`itemid\` dictionary links in the MIMIC profile;
- unit-stay and hospital IDs in the eICU profile;
- offset/time bounds and medication order/start/stop chronology;
- exact configured five-minute periodic sampling intervals;
- manifest classification and per-file SHA-256 hashes.

The automated tests additionally verify determinism for a fixed seed, interface-driven missingness, gzip CSV headers and output-manifest flags.

## Explicit limits and acceptance boundary

1. **Structural subset:** neither generated profile contains all tables/columns in the full source release. Use the source-specific DDL and official versioned package once credentials arrive to close mapping gaps.
2. **No clinical distribution validation:** generated vital signs, labs, interventions, diagnoses and outcomes are software fixtures. They are not a reference standard, treatment recommendation, or clinically representative cohort.
3. **No model-training permission:** do not use them to report model performance, clinical accuracy, generalization or benefit.
4. **No Mexican population inference:** neither source represents Querétaro or the Mexican hospital network. The multi-hospital shape is a schema/ETL test scaffold only.
5. **No source connection claim:** generator output is local synthetic staging, not an upstream MIMIC/eICU connection.
6. **No clinical Core write:** generated files are not imported into production/institutional patient tables.

When PhysioNet access is granted, run a release-specific schema comparison against MIMIC-IV 3.1 and eICU-CRD 2.0, then execute the same referential-integrity and temporal QA suite on the authorized local data without copying raw restricted rows to GitHub, CI, this chat, or external services.
