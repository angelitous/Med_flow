# MEDFLOW — Public Health Evidence Ingestion for Querétaro

**Status:** local evidence-import prototype; tested with synthetic CSV, XLSX and nested ZIP fixtures only. No real CLUES, DGIS resource or CONAPO source file is committed to this repository.  
**Data plane:** RESEARCH_STAGING.  
**Outputs:** source-geography research aggregates (state or municipality, as published) and municipal cohort/facility summaries. No institutional import, clinical Core writeback or automated model-training permission is granted.

## 1. Purpose

This increment registers official government datasets that can support a future health-system demand and capacity model, and provides offline local import paths for five pinned releases across CSV, XLSX and ZIP:

- CONAPO municipal age/sex reconstruction and projections, 1990–2040.
- The annual 2025 CLUES CSV and monthly November 2026 CLUES XLSX establishment snapshots.
- DGIS Resources in Health Sectorial 2025 and SSA/IMSS-Bienestar 2025 ZIP packages, kept as separate institutional universes.

The importers are deliberately offline. They do not call government APIs, download files, submit credentials or publish raw records. CLUES monthly XLSX parsing and DGIS resource ZIP inspection/import are implemented locally with bounded OOXML/ZIP handling and operator-supplied mappings; no real monthly workbook or DGIS ZIP has been ingested in this branch. Operators acquire and pin the official files separately, provide a header mapping reviewed against the actual data dictionary, and execute a local transformation.

The new import command is:

```bash
npm run simulation:government:evidence -- \
  --source=conapo_municipal_projections_2020_2040 \
  --path=./private-source/CONAPO-municipal-1990-2040.csv \
  --version=2024.05.09 \
  --mapping=./private-source/conapo-mapping.json \
  --out=./artifacts/public-health/conapo
```

For the monthly November 2026 workbook, select the exact worksheet and header row from the downloaded workbook before running the local import. The following mapping is a semantic template only; verify every source header and the worksheet name against the actual workbook:

```json
{
  "entityCode": "ENTIDAD",
  "municipalityCode": "MUNICIPIO",
  "facilityId": "CLUES",
  "institution": "INSTITUCION",
  "facilityType": "TIPO",
  "operationStatus": "ESTATUS",
  "operationalValues": ["[exact operational status value]"],
  "sheetName": "[exact visible worksheet name]",
  "headerRow": 2
}
```

```bash
npm run simulation:government:evidence -- \\
  --source=clues_monthly_2026_11 \\
  --path=./private-source/ESTABLECIMIENTO_SALUD_202611.xlsx \\
  --version=2026-11 \\
  --mapping=./private-source/clues-monthly-mapping.json \\
  --out=./artifacts/public-health/clues-2026-11
```

`headerRow` is mandatory; `sheetName` is mandatory when the workbook has more than one visible worksheet. Formula cells, external relationships, encrypted entries, ZIP64 archives, unsafe paths, duplicate ZIP paths and oversized/high-ratio archive entries are rejected. The parser checks ZIP entry CRC and expanded size before using workbook XML. Only ordinary OOXML `.xlsx` is supported; legacy `.xls` is not.

Or:

```bash
npm run simulation:government:evidence -- \
  --source=clues_annual_2025 \
  --path=./private-source/CLUES_2025.csv \
  --version=2025-annual-close-v2026.05.12 \
  --mapping=./private-source/clues-mapping.json \
  --out=./artifacts/public-health/clues
```

Every mapped source-column header must match the downloaded CSV/XLSX exactly. The examples are semantic templates, not assertions about the actual source header spelling.

## 2. Pinned public-source catalogue

| Source ID | Latest known source release registered | Format | Intended analytical role | Import state |
|---|---|---|---|---|
| `clues_monthly_2026_11` | Monthly CLUES cut November 2026 | XLSX | Facility-registry reconciliation and change detection | Local XLSX parser and aggregate importer implemented; source bytes not yet ingested |
| `clues_annual_2025` | Annual 2025 closing, file revision 2026-05-12 | CSV | Municipal establishment baseline by institution, type and operating status | CSV importer implemented; source bytes not yet ingested |
| `dgis_resources_sectorial_2025` | Sector resource release 2025, revision 2026-09-23 | ZIP | Physical, human, material and financial resource reference | ZIP inspector and explicit XLSX/CSV aggregate importer implemented; source bytes not yet ingested |
| `dgis_resources_ssa_imb_2025` | SSA and IMSS-Bienestar 2025 resource release, revision 2026-09-29 | ZIP | Resources for that institutional universe only | ZIP inspector and explicit XLSX/CSV aggregate importer implemented; source bytes not yet ingested |
| `conapo_municipal_projections_2020_2040` | CONAPO municipal reconstruction/projection vintage published 2024-05-09 | CSV | Municipal age-sex cohorts and demographic sensitivity through 2040 | CSV importer implemented; source bytes not yet ingested |

### 2.1 CLUES source distinction

DGIS publishes a historical index of monthly CLUES workbooks. The index currently exposes monthly cuts through November 2026. The DGIS CLUES description says the catalogue records geographic location, establishment type/typology, institution and responsible-person contact fields; it is nominal and updated through state/institutional submitters. A registered CLUES facility does not by itself prove that a bed is staffed, a service is open or equipment is functional.

The annual CLUES 2025 CSV and monthly November 2026 XLSX are separate pinned snapshots. Both have local import paths; no source bytes have yet been ingested, and the importer does not silently claim that either source has been loaded.

For the annual CSV, the importer requires explicit mappings for entity code, municipality code, facility identifier, institution, facility type and operating status. It counts unique facility identifiers and groups them by municipality/institution/type/status. The operator must explicitly supply the list of exact status values considered operational. Every other status remains a separate category.

The loader discards CLUES identifiers, names, addresses and contact fields. They are never included in the aggregate CSV or manifest.

### 2.2 DGIS resource package ingestion

The DGIS open-data index lists separate 2025 resource packages: **Recursos en Salud Sectorial 2025 (1.52 MB, release revision 2026-09-23)** and **Recursos en Salud de la Secretaría de Salud y Servicios de Salud OPD IMSS-BIENESTAR 2025 (621 KB, revision 2026-09-29)**. It also publishes separate resource catalogues and descriptors. The package identities are intentionally separate in the MEDFLOW source catalogue. The DGIS page also notes 10,417 CLUES generated for transferred IMSS-Bienestar establishments and the same number of state-service CLUES deactivated; this is a material warning against naive longitudinal joins.

Official index and descriptor references:
- DGIS open-data resource index: https://www.dgis.salud.gob.mx/contenidos/basesdedatos/da_recursos_gobmx.html
- Resource catalog ZIP (revision 2025-06-12): https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Catalogos_Recursos.zip?V=2025.06.12
- Resource descriptors XLSX (revision 2025-09-08): https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Descriptores_Recursos.xlsx?V=2025.09.08

First inspect the locally downloaded archive. Example for the sectorial package:

```bash
npm run simulation:government:resources:inspect -- \
  --source=dgis_resources_sectorial_2025 \
  --path=./private-source/Recursos_Salud_Sectorial_2025.zip \
  --version=2026-09-23 \
  --out=./artifacts/dgis-sectorial-inspection
```

For the SSA/IMSS-Bienestar package, use source ID `dgis_resources_ssa_imb_2025`, the corresponding local ZIP and version `2026-09-29`. The inspection manifest records ZIP entry names, sizes, compression, checksums for inspected entries, XLSX visible sheet names/dimensions/row counts and CSV headers. It does not import resource values or assign meaning to workbook names.

After reviewing the inspection output and the official DGIS descriptors, prepare an explicit mapping. The following is a semantic template, **not a claim about the actual workbook headers or sheet layout**:

```json
{
  "selections": [
    {
      "entry": "[exact archive entry path from inspection]",
      "sheetName": "[exact visible worksheet name]",
      "headerRow": 1,
      "entityCode": "[exact entity-code header]",
      "municipalityCode": "[exact municipality-code header, omit for state-only data]",
      "fixedYear": 2025,
      "institution": "[exact institution header]",
      "fixedResourceFamily": "physical_resources",
      "resourceName": "[exact resource-label header]",
      "quantity": "[exact numeric-measure header]",
      "unit": "[exact unit header]",
      "status": "[exact status header, when present]",
      "facilityId": "[exact CLUES header, when present]"
    }
  ]
}
```

The mapping requires exactly one of `year` or `fixedYear`, one of `institution` or `fixedInstitution`, one of `resourceFamily` or `fixedResourceFamily`, and one of `unit` or `fixedUnit`. Resource-family values must map to one of `physical_resources`, `human_resources`, `material_resources`, `medical_equipment` or `financial_resources`. Each selected table must have exact headers and, for XLSX, an exact sheet/header-row selection. CSV uses `headerRow: 1`.

Run the mapped import:

```bash
npm run simulation:government:resources:import -- \
  --source=dgis_resources_sectorial_2025 \
  --path=./private-source/Recursos_Salud_Sectorial_2025.zip \
  --version=2026-09-23 \
  --mapping=./private-source/dgis-sectorial-mapping.json \
  --out=./artifacts/dgis-sectorial-queretaro
```

A separate mapping and output directory are required for the SSA/IMSS-Bienestar package. Outputs aggregate by geography, year, institution, resource family/name, unit and status. CLUES is used only transiently when explicitly mapped for duplicate checks and unique-establishment counting; identifiers are not exported. State-level rows remain state-level and are never allocated to municipalities.

The adapter does not infer full-time equivalents, available beds, equipment operability, staffing by shift, financial deflators, denominators or service availability. It does not reconcile the institutional transfer crosswalk, combine the two 2025 package universes, calibrate the strategic model or write to PISET/clinical Core. Review the DGIS descriptors, reference year, geography, units, institutional scope and source-specific definitions before using the aggregates.

## 3. CONAPO municipal demographic source

The registered dataset provides municipal population reconstruction for 1990–2020 and projections for 2021–2040, by sex and quinquennial age groups through 85+. The retrieved datos.gob.mx record reports a 34.9 MiB CSV resource, Creative Commons Attribution 4.0 and metadata updated 2025-10-27. CONAPO describes the 1990–2020 historical series as a demographic reconstruction and the 2021–2040 period as projections.

The data are wide rather than long: one source row represents a municipality, year and sex, with 18 quinquennial age-group columns and a reported total population. The importer expands those 18 columns into one row per cohort and validates that their sum reconciles to the reported total within a small numeric tolerance.

The importer preserves the distinction in every output cohort row:

- years 1990–2020: `historical_demographic_reconstruction`;
- years 2021–2040: `official_demographic_projection`.

The source vintage and checksum must be pinned for any analytic run. The importer does not treat reconstructed history as a series of raw observed counts.

### 3.1 Example column-mapping template

The CONAPO file descriptor and public schema documentation identify a wide layout with fields equivalent to `cvegeo`, `ano`, `sexo`, `pob_00_04` through `pob_85_mm`, and `pob_total`. Verify the actual downloaded header and dictionary before using the template; exact headers are operator-supplied:

```json
{
  "municipalityCode": "cvegeo",
  "year": "ano",
  "sex": "sexo",
  "totalPopulation": "pob_total",
  "populationUnit": "persons",
  "ageColumns": {
    "00-04": "pob_00_04",
    "05-09": "pob_05_09",
    "10-14": "pob_10_14",
    "15-19": "pob_15_19",
    "20-24": "pob_20_24",
    "25-29": "pob_25_29",
    "30-34": "pob_30_34",
    "35-39": "pob_35_39",
    "40-44": "pob_40_44",
    "45-49": "pob_45_49",
    "50-54": "pob_50_54",
    "55-59": "pob_55_59",
    "60-64": "pob_60_64",
    "65-69": "pob_65_69",
    "70-74": "pob_70_74",
    "75-79": "pob_75_79",
    "80-84": "pob_80_84",
    "85+": "pob_85_mm"
  }
}
```

The five-digit `cvegeo` field contains both state and municipality keys; when it is available and verified in the file, a separate `entityCode` mapping is not needed. If the source extract instead contains only a three-digit municipality key, supply its separate entity-code column. The loader rejects mismatching entity/municipality prefixes.

Set `populationUnit` to `persons` or `thousands` according to the source descriptor. All 18 age columns and the total-population column are mandatory; missing cohorts are not silently treated as zero. The importer rejects an unspecified unit and rejects rows whose cohort sum does not reconcile to the reported total.

### 3.2 EIC 2025 is not automatically replaced or rescaled

The Government Simulation Lab currently uses INEGI EIC 2025 municipal estimates for residents in occupied private dwellings as one baseline. CONAPO's 2024 municipal reconstruction/projection is a separate demographic product, with its own methodology, reference dates and population universe.

The loader exports CONAPO municipal age-sex cohorts to a separate evidence file. It uses the wide municipality-year-sex source row, expands 18 age columns and verifies the reported total. It does **not** rescale those cohorts to the EIC municipal totals, replace EIC 2025 values, or combine both sources in the strategic engine. Such reconciliation requires a documented method for reference-date differences, total population versus private-dwelling universe, municipality-code equivalence and cohort definitions.

## 4. Mapping template for CLUES annual 2025

The CLUES mapping must be created from the real source headers and corresponding data dictionary:

```json
{
  "entityCode": "REPLACE_WITH_EXACT_ENTITY_HEADER",
  "municipalityCode": "REPLACE_WITH_EXACT_MUNICIPALITY_HEADER",
  "facilityId": "REPLACE_WITH_EXACT_CLUES_HEADER",
  "institution": "REPLACE_WITH_EXACT_INSTITUTION_HEADER",
  "facilityType": "REPLACE_WITH_EXACT_TYPE_HEADER",
  "operationStatus": "REPLACE_WITH_EXACT_STATUS_HEADER",
  "operationalValues": [
    "REPLACE_WITH_EXACT_OPERATIONAL_STATUS_VALUE"
  ]
}
```

The exact status literal must be reviewed in the file. The importer never assumes that `1`, `ACTIVE`, `OPEN` or any other text means operational unless that value is supplied in `operationalValues`.

## 5. Output and evidence manifest

Each run writes:

- `conapo-municipal-age-sex-projections.csv` or `clues-municipal-establishment-counts.csv`;
- `public-health-evidence-manifest.json`.

The manifest records the source version, source URL, extraction timestamp, raw input SHA-256, mapping SHA-256, rows included/excluded, municipal coverage, evidence classification, output checksum and governance status.

The importer filters to Querétaro state code 22 and validates that each municipal key maps to the pinned 18-municipality reference. It reports incomplete municipal coverage instead of fabricating zeroes or claiming a complete state dataset.

The output rows are aggregates only. The raw source path and raw CSV rows are not written to the output package. This command does not write to PostgreSQL, PISET, the clinical Core or the existing strategic simulation configuration.

## 6. DGIS resource and discharge series: keep universes separate

The open-data DGIS page currently lists sector-wide resources for 2012–2025 and an SSA/IMSS-Bienestar-specific resource series through 2025, with separate downloadable packages. These sources are registered as different catalogue entries. The 2025 resource files are not yet parsed by this importer.

The dynamic resource cube documentation is a different historical product: it describes SSA/SESA resources for 2001–2017/2018 and a sector-wide resource cube for 2012–2017. Do not call that historical cube a current 2025 inventory.

SINBA currently describes hospital-discharge series with distinct institutional and statistical statuses: SSA discharges are definitive through 2023; OPD IMSS-Bienestar discharges are definitive for 2024–2025 and preliminary for 2026; sector-wide morbidity is definitive through 2024 and preliminary for 2025–2026. Each extraction must preserve these boundaries and not merge SSA, IMSS-Bienestar and sector-wide universes without a documented institutional crosswalk.

## 7. Validation gates before model use

A successful CSV import only validates structural and aggregation rules. It does not mean the data are approved for an institutional forecast.

Before feeding the results into demand/capacity simulation:

1. Verify the actual source version, data dictionary, licence/attribution and file checksum.
2. Review column mappings and geographic identifiers against the official descriptor.
3. Reconcile all 18 municipal codes, duplicates, missing records and excluded rows.
4. Compare CONAPO 2025 totals with EIC 2025 without silently forcing them to match.
5. Validate CLUES operating-status semantics, institution transfers and stale records.
6. For DGIS resources, validate the metric units, institution coverage, reporting year and whether the metric indicates installed, functional or staffed capacity.
7. Perform historical back-testing and sensitivity analysis before interpreting a projected gap as a policy finding.

No live government source bytes have been imported by this change. Automated tests use only synthetic rows with invented facility identifiers and labels. A real import is established only by the local output manifest generated from a pinned source file.

## 3. SINBA 2025 demand cubes — source registration and evidence status

Two product-level sources are now registered separately in the data-source catalogue:

| Source ID | Official cube | Publication/cut date | Evidence status |
|---|---|---:|---|
| `sinba_egresos_2025` | [Egresos hospitalarios 2025](https://sinba.salud.gob.mx/cuboEGRESOS/egresos2025) | 2026-04-01 | Preliminary pending entity validation |
| `sinba_urgencias_2025` | [Urgencias médicas 2025](https://sinba.salud.gob.mx/cuboURGENCIAS/urgencias2025) | 2026-04-01 | Preliminary pending entity validation |

**Important release contradiction:** each product page displays `VERSIÓN: DEFINITIVA`, but also states: the data are under validation and must be considered preliminary until validation by the federative entities. MEDFLOW records both the page label and the caveat; the explicit per-product caveat controls the evidence status. Do not label these two 2025 cubes as final observations until the validation status is independently updated by an official release.

The top-level SINBA landing page describes the institutional/time coverage at a broader level: SSA discharges through 2023, OPD IMSS-Bienestar data from 2024 onward, and a separate sector-wide morbidity series with its own final/preliminary timeline. Urgencies are described as SSA historical series with OPD IMSS-Bienestar records included from 2024. The individual export's institution fields and the precise product universe must still be inspected before longitudinal pooling or cross-cube joins.

The 2025 products are currently **registered, not connected and not imported**. Their dynamic cube pages indicate a Microsoft Office Web Components interface. No unattended network export, source parser, CSV/XLSX schema or successful import is claimed. The next acquisition step is an operator-supplied, exact cube export plus the matching official variable dictionary. After that file exists, build a source-specific mapping and validate:
- exact headers, data types, geography and period;
- the institutional universe and source-specific publication state;
- additive measures versus subtotal/total rows, to prevent double counting;
- year-of-event versus year-of-reporting definitions;
- diagnosis, age and service dimensions before aggregation;
- whether row-level dimensions could create small-cell disclosure risk.

Hospital discharges, emergency visits, bed-days and unique persons are separate measures. Do not use one as a direct substitute for another. No public demand measure should automatically rescale synthetic staffed capacity or staffing requirements until a documented conversion model and calibration gate are approved.

