# MEDFLOW DGIS resource-data access plan

Status date: 2027-01-01

## Purpose

Establish a provenance-preserving acquisition path for public and institutionally restricted Mexican health-system resource data. This is a source-access plan, not a data import or a claim that hospital-level operational data are available.

## Verified public sources

### 1. DGIS open-data resource packages

Official index: https://www.dgis.salud.gob.mx/contenidos/basesdedatos/da_recursos_gobmx.html

The index currently lists:
- Sector-wide Resources in Health packages for 2012–2025.
- SSA / IMSS-Bienestar resource packages for 2001–2025.
- Resource catalogues and descriptors.
- Annual health-establishment closure files through 2025.

Pinned 2025 resources already present in MEDFLOW:
- `Recursos_Salud_Sectorial_2025.zip`
- `Recursos_Secretaria_Salud_2025.zip`
- `Catalogos_Recursos.zip`
- `Descriptores_Recursos.xlsx`
- `CLUES_2025.csv`

These must remain separate institutional universes. The sector-wide package must not be silently mixed with the SSA/IMSS-Bienestar subset.

### 2. SINBA / SINAISCAP public dashboard

Official entry point: https://sinba.salud.gob.mx/CubosDinamicos

A strict-TLS request to `https://sinaiscap.salud.gob.mx/DGIS/` returned HTTP 200 from GitHub Actions on 2027-01-01. It is a secondary dashboard, not a byte-equivalent mirror of the DGIS 2025 ZIPs.

The public resource cubes described by SINBA list historical coverage:
- SSA/SESA SINERHIAS: 2001–2017 (some platform references extend to 2018).
- Sector-wide SINAIS: 2012–2017.
- Financial accounts: historical annual data through 2016 on the described cube.

Use this for historical context and triangulation only, not as a replacement for the 2025 source packages.

### 3. Public demand and demographic inputs for the simulator

Official SINBA dynamic cubes: https://sinba.salud.gob.mx/CubosDinamicos

The public page reports:
- Hospital discharges (egresos): SSA series through 2023 definitive; OPD IMSS-Bienestar 2024 and 2025 definitive; 2026 preliminary. Sector-wide morbidity series includes definitive years through 2024 and preliminary 2025–2026.
- Emergency visits (urgencias): SSA 2007–2023 definitive; OPD IMSS-Bienestar included from 2024, with 2025 annual figures and 2026 preliminary.
- CONAPO population projections by age/sex/geography, including population projections 1970–2050 and municipal projections by entitlement status 2018–2028.

These series can seed the demand side of the capacity model before access to internal hospital transactions is granted. Preserve institution, year, definitive/preliminary status and reporting coverage; do not treat preliminary and final series as equivalent.

### 4. SINERHIAS operational data access

Official subsystem page: https://sinba.salud.gob.mx/SSASINERHIAS

The page exposes authenticated login areas for SINERHIAS documents, quality index and database reports. It identifies the responsible DGIS officials and contact channels:
- Director de Información de Recursos para la Salud: carlos.sosa@salud.gob.mx; +52 55 6392 2300 ext. 52593.
- Subdirector de Información de Personal y Recursos Físicos en Salud: alejandro.rendon@salud.gob.mx; +52 55 6392 2300 ext. 52535.

This is not evidence that MEDFLOW has access. Credentials or an institutional data-sharing agreement are required for protected reports.

### 5. CLUES identity discontinuity

The DGIS 2025 closure page documents the transfer of 10,417 establishments to IMSS-Bienestar, creation of new CLUES with the `IMB` acronym and retirement of the same number of state-service CLUES.

Therefore, longitudinal models must not treat CLUES as a timeless stable key without an explicit crosswalk. Store:
- source CLUES,
- institution,
- validity period / annual snapshot,
- successor/predecessor mapping where officially documented,
- source revision and provenance.

Do not infer one-to-one equivalence solely from a matching establishment name or address.

## Verified TLS blocker

A GitHub-hosted Ubuntu 26.04 runner tested official endpoints with its default TLS verification:
- `www.dgis.salud.gob.mx`: rejected with `EE certificate key too weak`.
- `dgis.salud.gob.mx`: same rejection.
- `sinaiscap.salud.gob.mx`: verified HTTPS, HTTP 200.

The DGIS acquisition workflow fails closed before ZIP download and inspection. Do not lower OpenSSL security level, disable certificate verification, or import data retrieved over HTTP.

## MEDFLOW acquisition and simulation policy

1. Keep the public DGIS source monitor separate from package acquisition.
2. Acquire only from the exact official DGIS URLs after verified TLS succeeds.
3. Record original filename, source URL, publication revision, retrieval time, SHA-256, byte size and institutional universe.
4. Inspect archive contents and descriptors before mapping fields.
5. Preserve raw source rows and versioned normalized projections separately.
6. Treat missing values, zero values, inactivated establishments and unavailable resources as distinct states.
7. For capacity simulation, label inputs as `OBSERVED_PUBLIC`, `OBSERVED_RESTRICTED`, `SYNTHETIC` or `ASSUMPTION`. Never train or present synthetic assumptions as official observations.
8. Until SINERHIAS access is granted, use published aggregates and synthetic hospital-level scenarios with explicit uncertainty bands.

## Next external action

Request DGIS/DGTI remediation of the weak-key TLS certificate on both DGIS hostnames, and request the approved distribution route for the 2025 packages. Separately request the formal process for access to SINERHIAS database reports or a documented public export.

No request has been sent and no credentials have been created.
