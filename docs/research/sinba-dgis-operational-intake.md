# MEDFLOW — SINBA/DGIS operational intake and calibration gates

## Purpose and status

This runbook defines the controlled local intake path for public SINBA service cubes and the official DGIS CLUES catalogue. It does not assert that a source export has already been acquired, imported or validated.

The current MEDFLOW branch contains:
- a pinned source registry entry for SIS consolidated cubes 2025 and 2026;
- source-slice validation rules for Egresos/Urgencias 2025;
- a pinned DGIS CLUES September 2026 catalogue source;
- a local SINBA intake CLI that verifies the source export, dictionary, descriptors, institutional-universe evidence and CLUES crosswalk by SHA-256;
- a municipality-only output and a quality/provenance manifest.

**No official SINBA cube or CLUES workbook is embedded in this repository.** Automated tests use synthetic fixtures. A real ingestion requires the exact source files exported by an authorized operator.

## Official source register

| Source | Exact pinned release | Intended use | Important boundary |
|---|---|---|---|
| [SINBA SIS consolidated 2025](https://sinba.salud.gob.mx/cuboSIS/Plataforma_Consolidado_2025) | Period 2025; cutoff 2026-12-15; label PRELIMINAR | Monthly service/program measures after exact dictionary and universe mapping | Some measures are snapshots and cannot be summed monthly. |
| [SINBA SIS consolidated 2026](https://sinba.salud.gob.mx/cuboSIS/Plataforma_Consolidado_2026) | 2026 year-to-date; cutoff 2026-12-15; label PRELIMINAR | Provisional within-year monitoring | Not a complete 2026 annual series. Record exactly which months the release contains. |
| [SINBA Egresos 2025](https://sinba.salud.gob.mx/cuboEGRESOS/egresos2025) | Period 2025; page label DEFINITIVA plus an explicit preliminary-validation caveat | Hospital-discharge profiles after product-slice reconciliation | Do not infer definitive status from the page header alone. |
| [SINBA Urgencias 2025](https://sinba.salud.gob.mx/cuboURGENCIAS/urgencias2025) | Period 2025; page label DEFINITIVA plus an explicit preliminary-validation caveat | Emergency-service profiles after product-slice reconciliation | Urgent visits are not unique people, admissions or bed-days. |
| [DGIS CLUES catalogue](https://gobi.salud.gob.mx/gobi/catalogos/catalogosmaestros/ESTABLECIMIENTO_SALUD_202609.xlsx?V=2026.10.27) | September 2026 catalogue; file revision 2026-10-27 | Establishment-key reconciliation to municipality and institution | A catalogue record does not prove that the facility, service, beds or equipment were operational during the SINBA period. |

The [SINBA dynamic-cube documentation](https://sinba.salud.gob.mx/CubosDinamicos) distinguishes institutional products and reporting status, including SSA discharges, OPD IMSS-Bienestar discharges and sector morbidity. The product and institutional slice must be recorded separately. Egresos/Urgencias exports are not allowed to inherit one cube-wide status when the page label and validation note conflict.

SIS descriptors must be reviewed measure by measure. For non-additive monthly program measures (for example, people currently under control), use the declared latest month in the reporting interval; never sum monthly snapshots. For additive service flows, sum only mutually exclusive detail rows after excluding all subtotal/total rows. Rates must be recomputed from their numerator and denominator.

CLUES is used as a nominal establishment crosswalk only. Its first five characters identify an institution family, but the exact observed prefixes and institution labels must be verified against the selected workbook. Do not infer active beds, staffing, functional equipment or deployed services from CLUES.

## Required acquisition bundle

Keep the following files in an access-controlled local work directory. Do not commit them to Git, upload them to the public PR, or place them in CI artifacts:

1. **SINBA cube export** — export the exact versioned cube locally from the official OWC interface, preferably CSV. Preserve the original bytes and filename.
2. **Variable dictionary** — the dictionary/descriptor corresponding to that exact product/version. It must resolve every mapped variable key, unit and measure semantic.
3. **Source descriptor** — preserve the cube's dimensions, institutional scope, geography semantics, reporting period and any notes on subtotal/non-additive variables.
4. **Institutional-universe evidence** — official product documentation or approved institutional confirmation that proves the exact expected institution universe for the export.
5. **CLUES workbook** — the exact official September 2026 XLSX catalogue listed above.
6. **Mapping contract JSON** — the explicit, reviewed field mappings and checksums described below.

Calculate SHA-256 over the original bytes of the five evidence files. Never hash a converted/re-saved workbook in place of the original. Record the extraction timestamp with timezone and the person/team responsible in the controlled evidence register outside Git.

## Step 1 — inspect the actual CLUES workbook

Do not guess worksheet names or row numbers. Inspect the workbook with a trusted spreadsheet viewer and record:
- exact visible worksheet name;
- exact one-based header row;
- exact entity, municipality, CLUES and institution column headers;
- observed five-character CLUES prefixes for the institutions present in Querétaro;
- exact institution strings and canonical institution code they represent.

Create a local mapping JSON:

```json
{
  "sheetName": "<exact-visible-worksheet-name>",
  "headerRow": 1,
  "entityCode": "<exact-entity-column-header>",
  "municipalityCode": "<exact-municipality-column-header>",
  "facilityId": "<exact-CLUES-column-header>",
  "institution": "<exact-institution-column-header>",
  "institutionAliases": {
    "<exact-institution-label-from-workbook>": "SSA",
    "<exact-institution-label-from-workbook>": "OPD_IMSS_BIENESTAR"
  },
  "facilityPrefixAliases": {
    "<exact-first-five-CLUES-characters>": "SSA",
    "<exact-first-five-CLUES-characters>": "OPD_IMSS_BIENESTAR"
  }
}
```

The values in angle brackets are placeholders, not source header names. Replace every placeholder from the actual workbook. A prefix-to-institution conflict, duplicate CLUES key, malformed 11-character CLUES or unmapped Querétaro institution fails closed.

## Step 2 — create the SINBA contract JSON

The contract must record the exact source registry ID, revision, period, publication label, validation caveat, product/institution slice (where required), institutional universe, expected institution codes, expected months, geography, exact field mappings, measure semantics and file evidence hashes. The measure's mutually exclusive row-grain dimensions must exactly match all mapped detail dimensions other than entity and geography.

A monthly SIS additive-flow contract has this shape (column names below are placeholders and must be replaced with the exact headers from the export and dictionary):

```json
{
  "sourceId": "sinba_sis_consolidated_2025",
  "sourceVersion": "2026-12-15",
  "publicationLabel": "PRELIMINAR",
  "dataValidationStatus": "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION",
  "periodYear": 2025,
  "institutionalUniverse": "SSA_AND_OPD_IMSS_BIENESTAR",
  "expectedInstitutionCodes": ["SSA", "OPD_IMSS_BIENESTAR"],
  "expectedMonths": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  "institutionalUniverseEvidenceSha256": "<64-character-sha256>",
  "geography": {
    "stateCode": "22",
    "level": "MEDICAL_UNIT",
    "codeSystem": "CLUES_11_CHARACTER",
    "facilityToMunicipalityCrosswalkSha256": "<sha256-of-original-clues-xlsx>",
    "facilityCrosswalkVersion": "2026-10-27"
  },
  "mapping": {
    "dimensionValueAllowlist": {
      "serviceLine": ["<exact-controlled-label-from-dictionary>"]
    },
    "institutionAliases": {
      "<exact-SINBA-institution-label>": "SSA",
      "<exact-SINBA-institution-label>": "OPD_IMSS_BIENESTAR"
    },
    "dimensions": {
      "entityCode": "<exact-entity-header>",
      "geographyCode": "<exact-municipality-header>",
      "facilityId": "<exact-CLUES-header>",
      "institution": "<exact-institution-header>",
      "year": "<exact-year-header>",
      "month": "<exact-month-header>",
      "serviceLine": "<exact-service-header>"
    },
    "measure": {
      "variableCode": "<exact-variable-key>",
      "unit": "<documented-measurement-unit>",
      "semanticType": "additive_flow",
      "aggregationRule": "sum_mutually_exclusive_detail_rows",
      "valueColumn": "<exact-numeric-value-header>",
      "mutuallyExclusiveDimensions": ["facilityId", "institution", "year", "month", "serviceLine"],
      "excludeSubtotalRows": true,
      "subtotalExclusion": {
        "column": "<exact-row-type-or-level-header>",
        "values": ["<exact-subtotal-or-total-labels>"]
      }
    }
  },
  "variableDictionarySha256": "<64-character-sha256>",
  "sourceDescriptorSha256": "<64-character-sha256>",
  "sourceFileSha256": "<64-character-sha256>",
  "sourceFileBytes": 1,
  "extractedAt": "2027-01-02T12:00:00.000Z"
}
```

Important:
- The example month list is only valid if the exact export and descriptor establish full January–December coverage. For 2026 year-to-date, set only the actual release months, and do not label the period as a full year.
- Do not use a generic institution alias. Every exact source label must map to one canonical expected institution code. Fixed universes such as SSA_ONLY accept only their matching canonical institution code.
- Do not put municipality names, facility names, CLUES values or patient identifiers into the contract. Every mapped category dimension must have an exact value allowlist from the pinned dictionary; free-text values outside the dictionary are rejected before aggregation.
- Do not reuse the SIS contract shape blindly for Egresos/Urgencias: those require a registered `sliceDefinition`, slice publication/validation state, official evidence URL and evidence SHA-256.
- A rate uses `semanticType: "rate_or_ratio"` with separate numerator/denominator variables and exact columns. A snapshot uses `semanticType: "non_additive_snapshot"`, `aggregationRule: "select_latest_month_in_period"` and a `snapshotMonth` that is present in `expectedMonths`.

## Step 3 — validate and aggregate locally

After reviewing every placeholder and source status, run:

```bash
npm run simulation:government:sinba:import -- \
  --contract=./sinba-contract.json \
  --path=./sinba-export.csv \
  --dictionary=./variable-dictionary.xlsx \
  --descriptor=./source-descriptor.pdf \
  --institution-evidence=./institution-universe.pdf \
  --clues-path=./ESTABLECIMIENTO_SALUD_202609.xlsx \
  --clues-mapping=./clues-2026-09-mapping.json \
  --out=./artifacts/sinba-2025
```

The runner verifies source and evidence hashes against the contract, checks regular files and source-size limits, parses the exact CSV/XLSX headers without guessing, reconciles every Querétaro medical-unit key to CLUES, verifies institution-prefix and municipality agreement, and rejects duplicate detail rows, unmapped values, unexpected periods, mismatched totals and unrecognized subtotals.

CSV source rows are streamed into the aggregate process; raw unit-level keys are held only in memory for the CLUES join. The original files are not copied into the output directory.

## Output and acceptance gates

The command writes three local files:
- `sinba-queretaro-<source-id>-aggregates.csv` — municipality × institution × period × mapped service dimensions;
- `sinba-cube-ingestion-manifest.json` — pinned release, source/dictionary/descriptor hashes, CLUES crosswalk provenance and output checksum;
- `sinba-cube-quality-report.json` — temporal, institutional and municipal coverage, excluded rows, suppressed cells and issues.

Rows with positive counts of five or fewer are suppressed after municipal aggregation. Missing municipalities, expected months or expected institutions are reported as missing coverage; they are never converted to zero. A missing expected month, institution or municipal key yields `STAGED_REVIEW_REQUIRED_COVERAGE_GAPS`, not calibration approval. Missing municipality rows are never interpreted as zero demand.

The output is a local research-staging artifact only:
- no database import;
- no write to clinical Core;
- no write to simulation calibration tables;
- no raw facility IDs, names, addresses or contact fields in output;
- no cross-product or cross-institution pooling without a separately approved reconciliation.

Even `STRUCTURE_AND_DECLARED_COVERAGE_VALIDATED` is not equivalent to clinical validation or calibration eligibility. Independent data-owner review, exact unit semantics, denominator reconciliation, historical backtesting and held-out evaluation remain mandatory.

## Historical backtesting protocol

After at least two comparable and status-stable periods have been ingested:
1. freeze institution universe, CLUES crosswalk, variable dictionary and code mappings per release;
2. split by time, not random row, into training and held-out periods;
3. fit demand/capacity conversion parameters on earlier periods only;
4. evaluate held-out months/years without refitting;
5. report bias, absolute error, interval coverage where calibrated, and coverage gaps by municipality/institution;
6. reject comparisons across structural breaks unless the institutional/CLUES crosswalk is independently validated.

Do not treat SINBA service activity as unique patients, clinical need, unmet demand, staffed capacity or available beds without an explicit validated conversion model.

## Current blocker

The repository does not yet contain an authorized SINBA export, its exact variable dictionary/descriptors or the September 2026 CLUES workbook. The official CLUES landing page offers the XLSX but the current execution environment could not retrieve the file; the SINBA dynamic-cube interface may require local export by an authorized operator. Therefore the new tests use synthetic fixtures and the current simulator remains `not_calibrated`. A real import is complete only when the operator-supplied source bundle passes the local runner and its manifest is reviewed.
