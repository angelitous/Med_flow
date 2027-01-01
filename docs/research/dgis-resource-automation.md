# DGIS resource-package refresh automation

## Purpose

The `.github/workflows/dgis-resource-package-refresh.yml` workflow automates retrieval and structural inspection of the two pinned DGIS 2025 resource packages:

- `dgis_resources_sectorial_2025`
- `dgis_resources_ssa_imb_2025`

The official DGIS index is the source of truth for publication links:
https://www.dgis.salud.gob.mx/contenidos/basesdedatos/da_recursos_gobmx.html

## Execution

- Scheduled on the first day of each month at 07:23 in `America/Mexico_City` (UTC-6).
- Also exposes `workflow_dispatch` for a controlled manual run.
- Uses GitHub-hosted Ubuntu runners, Node.js 22 and the repository lockfile.
- The schedule runs only when this workflow exists on the repository's default branch. This pull request targets the integration branch, so scheduling is not active until the workflow is promoted through the normal integration path to the default branch.

## Pipeline

1. Read the exact URLs, release revisions, institutional universes and byte limits from `src/data-sources/catalog.js`; do not maintain a second version registry in the workflow.
2. Fetch the official DGIS index and compare the published links with the pinned source URLs.
3. If either link is missing, duplicated, redirected outside the approved host, or has a different URL/revision, stop before downloading. The run summary records release drift for deliberate review.
4. Download the two pinned ZIP packages from `www.dgis.salud.gob.mx` over HTTPS using the runner's default certificate and hostname verification. Enforce the catalog size limit and calculate SHA-256. The workflow does not lower the TLS security level or disable verification.
5. Run the existing hardened `simulation:government:resources:inspect` CLI against each package.
6. Upload only the JSON inspection reports and checksum manifest as a 14-day GitHub Actions artifact.
7. Delete the downloaded ZIPs from the ephemeral runner.

## Governance boundaries

- The workflow does not commit ZIP files, source rows, or derived aggregates to Git.
- The original ZIPs are not uploaded as Actions artifacts.
- No credentials, PHI, facility names, addresses or contact data are requested.
- A release change never updates the pinned registry automatically.
- This workflow performs acquisition and structural inspection only. It does not import resource measures, update institutional records, write to MEDFLOW Clinical Core, or train models.
- A separate reviewed mapping is still required for each selected workbook/sheet. Exact source headers, sheet names, geography keys, institutional universe and units must be confirmed from an actual downloaded package and its official descriptors before the import CLI is enabled in an automated run.
- Reuse/redistribution terms must be reviewed for the exact DGIS files before publishing derived outputs beyond the restricted research workflow.

## Operator procedure

1. Open the repository's **Actions** tab.
2. Select **dgis-resource-package-refresh** and start a manual run after the workflow is present on the default branch.
3. Review the job summary for release drift and source checksums.
4. Download the `dgis-resource-inspection-<run-id>` artifact and review worksheet names, dimensions, CSV headers and the provenance manifest.
5. Update an import mapping only after verifying the corresponding DGIS descriptor/catalog entry. Keep sector-wide and SSA/IMSS-Bienestar universes distinct.

## Current transport blocker

The first automated acquisition run on 2027-01-01 failed during the official DGIS index TLS handshake. The runner reported `EE certificate key too weak`; a scoped compatibility attempt then reported `self-signed certificate`. That compatibility change was reverted. Current workflow behavior is deliberately strict: the runner must validate the certificate chain and hostname using its normal trust store. No package is downloaded when that verification fails.

Resolution requires DGIS to provide a publicly trusted TLS certificate chain, or DGIS to publish an officially documented alternate download/API endpoint with a verifiable certificate. Do not use `curl -k`, `verify=False`, `CERT_NONE`, an unverified proxy or an unverified self-signed certificate. After the transport is corrected, rerun the workflow and validate the actual workbook descriptors before writing import mappings.

A failed link check or ZIP inspection is a stop condition, not a reason to infer a new schema.

## Independent Cloudflare monitor

An isolated monitor subproject now lives at `ops/dgis-public-data-monitor/` and is deployed as the Cloudflare Worker `medflow-dgis-source-monitor`.

- Cron: `23 13 1 * *` (07:23 on the first day of each month in `America/Mexico_City`; Cloudflare cron uses UTC).
- First scheduled execution after deployment: 2027-02-01 at 07:23 Mexico City time.
- Persisted Worker invocation logs are enabled.
- GitHub tests: `node --test ops/dgis-public-data-monitor/worker.test.js`; the push-triggered test workflow completed successfully.
- The monitor checks the DGIS index for exact pinned names, URLs and revisions for both 2025 resource ZIPs, Catalogos_Recursos.zip, Descriptores_Recursos.xlsx and CLUES_2025.csv. It separately checks the SINAISCAP dashboard and records its displayed estimate cutoff; SINAISCAP is not treated as a replacement package. The official DGIS page lists all five resources, but actual package retrieval and schema inspection remain unverified until the TLS issue is resolved.
- It never downloads ZIPs, stores source rows, changes release pins, imports aggregates, or writes to institutional/clinical Core.

This is a scheduled availability/release monitor only. Worker source is tracked in the MEDFLOW feature branch, but GitHub does not automatically deploy it; code changes require an explicit Worker redeployment. A separate GitHub repository was not created because the connected GitHub interface in this session does not expose repository-creation operations. The isolated subproject and deployed Worker provide the auxiliary scheduler without changing `main`.

The existing GitHub Actions acquisition/inspection workflow still requires the DGIS TLS issue to be resolved before ZIP acquisition. The Worker does not bypass that trust check or trigger the importer. A temporary per-minute execution test did not produce a verifiable telemetry invocation; the monthly Cron schedule was restored and a live source check is still unconfirmed.


## Additional official 2025 references verified from the DGIS index (2027-01-01)

The official DGIS open-data index (https://www.dgis.salud.gob.mx/contenidos/basesdedatos/da_recursos_gobmx.html) lists:

- Sector-wide resources 2025: Recursos_Salud_Sectorial_2025.zip?V=2026.09.23.
- SSA and IMSS-Bienestar resources 2025: Recursos_Secretaria_Salud_2025.zip?V=2026.09.29.
- Resource catalogue: Catalogos_Recursos.zip?V=2025.06.12.
- Resource descriptors: Descriptores_Recursos.xlsx?V=2025.09.08.
- Annual CLUES 2025: CLUES_2025.csv?V=2026.05.12.

The DGIS page states that the transfer process across 23 states generated 10,417 CLUES using the IMB acronym and deactivated the same number of CLUES previously associated with state health services. This is a high-impact institutional crosswalk issue for longitudinal analysis: MEDFLOW must distinguish identifier migration from actual establishment openings/closures and avoid counting both old and new identifiers as separate facilities. This published note is context only; it does not substitute for inspecting the CSV and its official descriptors. The 2024 SNIEG technical-session minutes further document the creation of an equivalence table between the 10,417 SSA CLUES deactivated and 10,417 IMB CLUES activated, with monthly updates during the transfer process. MEDFLOW should seek and version that official equivalence table as a first-class crosswalk before any longitudinal facility trend or capacity baseline is calculated. A CLUES change must be classified as an institutional reassignment, true opening/closure, correction, or unresolved identity—not automatically as a new/removed facility. See https://www.snieg.mx/Documentos/Demografico/minutas/2024/ctess_20092024.pdf#page=5. 
