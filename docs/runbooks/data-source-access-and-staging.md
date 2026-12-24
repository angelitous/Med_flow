# MEDFLOW — Data-source access and local staging

**Status:** connector preparation and metadata staging only. No external package is currently connected, no row-level package is imported into the clinical Core, and no research dataset is approved for model training or a hospital-facing demonstration.

## 1. Integration boundary

| Source | Access | MEDFLOW purpose | Data plane |
|---|---|---|---|
| Synthea / SyntheticMass | Public synthetic data or local generation | Longitudinal synthetic encounters and FHIR integration tests | SYNTHETIC_SANDBOX |
| DGIS/SINBA hospital discharges | Public official aggregate cubes | Mexican morbidity/discharge distributions and period calibration | RESEARCH_STAGING |
| DGIS resources in health | Public historical aggregate cubes | Historical reference only; not current facility inventories | RESEARCH_STAGING |
| ENSANUT | Public research microdata and documentation | Survey-weighted population-health analysis | RESEARCH_STAGING |
| MIMIC-IV | Restricted PhysioNet credentialled access | Local secondary research / relational pipeline validation | RESTRICTED_LOCAL_RESEARCH |
| eICU-CRD | Restricted PhysioNet credentialled access | Local multi-centre ICU research / relational pipeline validation | RESTRICTED_LOCAL_RESEARCH |
| eICU-CRD Demo | Public research sample under ODbL 1.0 | Immediate schema/importer tests before full eICU access | RESEARCH_STAGING |
| CMS SynPUFs | Public synthetic claims | Administrative claims and payer-workflow tests | RESEARCH_STAGING |
| OHDSI Eunomia | Public OMOP sample database | OMOP schema, vocabulary and SQL adapter smoke tests | RESEARCH_STAGING |

The read-only demo endpoint GET /api/data-sources exposes the registry. It intentionally reports every source as NOT_CONNECTED. A registry entry is not a live connector.

## 2. Access sequence

### Public / open sources

1. **Synthea:** use the official downloads page (https://synthetichealth.github.io/downloads.html) for sample records or generate a pinned cohort locally using the Synthea project (https://github.com/synthetichealth/synthea). Pin generator version, modules, export configuration and random seed. Do not start with the million-patient SyntheticMass archive. Synthea defaults are not a Querétaro demographic model.
2. **DGIS hospital discharges:** export required dimensions from the official cube (https://dgis.salud.gob.mx/contenidos/basesdedatos/bdc_egresoshosp_gobmx.html). Record institution, years, geography, diagnosis grouping and preliminary/definitive release state. The current series include 2000–2023 definitive SSA figures, definitive 2024–2025 OPD IMSS-Bienestar values and 2026 preliminary figures; retain these scopes separately.
3. **DGIS resources:** use the official resources cube (https://dgis.salud.gob.mx/contenidos/basesdedatos/bdc_recursos_gobmx.html) only as a historical benchmark. DGIS describes SSA/SESA resources for 2001–2017/2018 and sector resources for 2012–2017. Do not map these historical series into current beds, staffing or equipment availability.
4. **ENSANUT:** choose a specific survey cycle/component through (https://ensanut.insp.mx/). Download dataset, questionnaire, codebook and sampling/weight documentation together. Preserve strata, clusters/PSUs, weights and survey universe. It is survey data, not an encounter feed.
5. **eICU Demo:** use public eICU-CRD Demo 2.0.1 (https://physionet.org/content/eicu-crd-demo/2.0.1/) for local import/schema tests. Preserve the ODbL 1.0 notice and attribution/share-alike obligations. It is a small sample with hospital/unit identities removed.
6. **CMS SynPUFs:** download the selected synthetic file family from the official CMS product page (https://www.cms.gov/data-research/statistics-trends-and-reports/medicare-claims-synthetic-public-use-files). Retain the user guide and file-family documentation.
7. **OHDSI Eunomia:** pin a release and obtain the sample database through the OHDSI project (https://ohdsi.github.io/Eunomia/). This is a small structural smoke test, not a performance dataset.

Public download does not imply that every use is approved. Review source-specific terms, attribution and database/share-alike obligations before redistribution, institutional import or publication. This runbook is not a legal determination.

### Restricted PhysioNet sources

For **MIMIC-IV** and the full **eICU-CRD**, each individual researcher must complete PhysioNet credentialing, have CITI Data or Specimens Only Research training approved, and accept the applicable PhysioNet Credentialed Health Data Use Agreement. See MIMIC-IV (https://physionet.org/content/mimiciv/3.1/), eICU-CRD (https://physionet.org/content/eicu-crd/2.0/) and the PhysioNet FAQ (https://physionet.org/about/faqs/).

PhysioNet requires individual user access; credentials or restricted data must not be shared with another team member. Keep files within the authorized user's locally approved research environment. Do not put raw files, data excerpts, access tokens, account identifiers, DUA documents or CITI certificates in GitHub, CI artifacts, cloud notebooks, external LLM requests, logs or the hospital-facing demo. Check current PhysioNet data-use and responsible-AI requirements before introducing any computational service.

The attestation file used by MEDFLOW is an **operator declaration only**. It does not contact PhysioNet or independently verify approval, training or DUA acceptance. Complete it only after the account holder confirms each requirement in the provider portal. Never add email, user ID, password, API key or session token to it.

## 3. Local connector commands

Requirements: Node.js 22+, matching the repository engine.

    npm run medflow:data-sources -- list
    npm run medflow:data-sources -- check --source=mimic_iv
    npm run medflow:data-sources -- check --source=eicu_demo

After downloading or generating a package, point to its local extracted directory (or a directory containing the source archive). The inventory streams SHA-256 hashes; it does not extract archives, parse row-level content, upload files or connect to PostgreSQL.

    npm run medflow:data-sources -- stage --source=synthea --path=/absolute/path/to/synthea-export --version=synthea-<pinned-release>

For PhysioNet packages, copy docs/templates/physionet-access-attestation.example.json to a private local file, complete it only after permissions are granted, and pass:

    npm run medflow:data-sources -- stage --source=mimic_iv --path=/absolute/path/to/mimiciv-3.1 --version=3.1 --authorization-attestation=/absolute/path/to/physionet-attestation.json

The default output is a metadata-only manifest in .local/medflow-data-sources/, which is ignored by Git. If a manifest already exists, the command fails rather than overwriting it. Review the package digest and per-file hashes before any downstream adapter is developed.

## 4. Manifest semantics and safeguards

- The inventory refuses symbolic links, special filesystem entries, empty packages, unsupported file types and packages above source-specific size caps.
- Hashes are streamed; source tables are not read into memory. The manifest omits filenames and local absolute paths.
- Source version is mandatory. No connector silently follows an unpinned latest release.
- Restricted-source status is OPERATOR_ATTESTED_NOT_PROVIDER_VERIFIED; this is not a PhysioNet verification result.
- Every manifest explicitly sets institutionalImportAllowed=false and clinicalCoreWritebackAllowed=false.
- modelTrainingStatus remains NOT_ASSESSED until separate research protocol, rights review, data-processing governance and dataset-specific scientific validation.
- Sources are not merged with Mexican public aggregate series. MIMIC/eICU patient rows are not mapped into MEDFLOW patient records.
- This increment does not yet parse or transform source file contents. Future format-specific adapters must add schema checks, data-quality reports, privacy checks, lineage, negative tests and a separate approval gate before data can enter PISET or another bounded context.

## 5. Minimum validation before the hospital demo

The demo may display the source registry and clear connection states. It must not claim that a source is connected until a pinned package has been staged and its schema/data-quality checks pass. Before presenting imported values, require:

1. Versioned source and extraction manifest with hashes, license/DUA status and reporting-period semantics.
2. Format-specific parser tests against the actual downloaded release, plus invalid-file and corrupted-file tests.
3. Documented mapping to a MEDFLOW bounded context; no direct import to clinical Core from a generic adapter.
4. Aggregate privacy review (including small-cell suppression) for public-health or PISET measures.
5. Reconciliation and source-specific QA with reproducible counts, missingness, duplicates and period/geography checks.
6. Explicit technical, legal/privacy, research and institutional sign-off for the intended use.

Only after these gates are satisfied should the hospital evaluate the data-backed demo. A successful connector test is not clinical validation, regulatory approval or authorization for patient care.
