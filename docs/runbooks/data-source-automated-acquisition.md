# MEDFLOW — Automated data-source acquisition and local staging

**Status:** first automated acquisition increment. It downloads stable public releases, discovers provider-hosted download links where possible, stages local manifests and keeps restricted research data local. It is not a generic importer and it does not upload raw data to GitHub, CI, external LLMs or cloud services.

## Windows PowerShell entry point

From the MEDFLOW repository root:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\data-source-download.ps1 -Root "C:\MEDFLOW\data\raw" -SyntheticPatients 500
```

The script stores raw packages outside the Git working tree, under the selected root. It creates timestamped SHA-256 staging manifests and a JSON acquisition report in `.local/medflow-data-sources/`. Existing files are retained unless `-Force` is supplied. A repeated run can resume by retaining completed files; PhysioNet's CLI has native resume and published-checksum verification.

## Automated on this increment

- **Synthea:** official 100-record FHIR R4 and CSV sample ZIPs.
- **eICU Demo 2.0.1:** uses the official PhysioNet Python client; the CLI resumes downloads and verifies published checksums.
- **CMS DE-SynPUF Sample 1:** discovers and downloads the eight ZIP links from the CMS Sample 1 page. It stops rather than staging if fewer than eight files are discovered.
- **OHDSI Eunomia:** pinned public GiBleed OMOP CDM 5.3 archive from the official OHDSI/EunomiaDatasets repository.
- **Synthetic critical-care stand-in:** by default, the same PowerShell run calls the local generator for source-shaped MIMIC-IV 3.1 and eICU-CRD 2.0 subsets, then validates the written CSV.GZ package headers, row counts, byte sizes and SHA-256. Default is 500 unique synthetic persons, 208 eICU hospitals and 335 units. Change the sample size with `-SyntheticPatients N`; use `-SkipSyntheticCriticalCare` to omit it.
- **ENSANUT 2024:** attempts to discover direct downloadable files from the INSP download page. If the page exposes only client-side/interactive controls, it reports `PORTAL_ADAPTER_PENDING` and does not claim the survey was downloaded.
- **DGIS/SINBA and RIISP:** attempts to discover direct data-file URLs from the official/INSP portal pages. Interactive cubes or pages without a stable direct file URL are reported as `PORTAL_EXPORT_REQUIRED`; no fabricated download is recorded.

Official sources: [Synthea downloads](https://synthetichealth.github.io/downloads.html), [eICU Demo](https://physionet.org/content/eicu-crd-demo/2.0.1/), [CMS Sample 1](https://www.cms.gov/data-research/statistics-trends-and-reports/medicare-claims-synthetic-public-use-files/cms-2008-2010-data-entrepreneurs-synthetic-public-use-file-de-synpuf/de10-sample-1), [Eunomia datasets](https://github.com/OHDSI/EunomiaDatasets), [ENSANUT 2024](https://ensanut.insp.mx/encuestas/ensanutcontinua2024/descargas.php), [RIISP sector discharges 2004–2024](https://riisp.insp.mx/nada/index.php/catalog/19), and [DGIS/SINBA cubes](https://sinba.salud.gob.mx/cubosdinamicos).

## Restricted downloads

After personally completing PhysioNet credentialing, the required CITI course and the dataset-specific DUA, run:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\data-source-download.ps1 -Root "C:\MEDFLOW\data\raw" -SyntheticPatients 1000 -IncludeRestricted
```

The official PhysioNet client is installed/upgraded with pip when absent. Its sign-in flow uses a browser authorization code; passwords/tokens are not written to script arguments or repository files. The script downloads only the user's individually authorized MIMIC-IV 3.1 and eICU-CRD 2.0 copies and runs `physionet verify` before staging. If approval is missing, the report records a blocked access status and the script does not bypass it.

## Meaning of "upload" in this increment

The script **downloads and registers packages in MEDFLOW's local research staging area** by writing source-versioned manifests and SHA-256 hashes. The binary packages remain in the operator-selected local data root. It deliberately does **not**:
- push raw datasets or manifests containing local metadata to GitHub;
- send restricted data to cloud object storage;
- write rows to PostgreSQL, PISET, the institutional Core or a clinical database;
- mark sources connected, clinically approved or training-eligible.

The current `/api/data-sources` surface is read-only. Actual row-level ingestion requires separate source-specific parsers, schema/data-quality tests against the exact downloaded releases, license/privacy review, source lineage, and institution-controlled approval. This distinction is mandatory for MIMIC-IV/eICU, ENSANUT survey weights, synthetic claims, and historical DGIS series.

## Output and retry behavior

- Raw package folders: `<Root>/<source_id>/`.
- Timestamped manifests and run report: `.local/medflow-data-sources/`.
- Direct downloads use a temporary `.partial` file and are promoted only after a non-empty response.
- PhysioNet uses its official resumable, checksum-verifying client.
- A failed or unavailable portal adapter is listed in the JSON report; it is never marked `DOWNLOADED_AND_STAGED_LOCAL`.

