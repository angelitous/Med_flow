# Querétaro health-system registry and territorial model

## Purpose and status

This module establishes MEDFLOW's first statewide health-network data layer. It is a source-backed registry schema and offline ingestion pipeline. It does not claim that the complete state directory has already been imported, nor that bed/staff capacity or facility catchments are calibrated.

The model separates municipalities, sanitary jurisdictions, establishments (CLUES), provider networks, service and schedule information, facility-specific capacity evidence, census localities, service-area assignments, referral relationships and institutional aggregate resource scopes.

## Geographic baseline

INEGI Censo 2020 municipality populations are the baseline in the code:

| Municipality | INEGI code | Population 2020 | SESEQ jurisdiction |
|---|---:|---:|---:|
| Amealco de Bonfil | 001 | 66,841 | JS-02 |
| Pinal de Amoles | 002 | 27,365 | JS-04 |
| Cadereyta de Montes | 003 | 69,075 | JS-03 |
| Arroyo Seco | 004 | 13,142 | JS-04 |
| Colón | 005 | 67,121 | JS-02 |
| Corregidora | 006 | 212,567 | JS-01 |
| Ezequiel Montes | 007 | 45,141 | JS-03 |
| Huimilpan | 008 | 36,808 | JS-01 |
| Jalpan de Serra | 009 | 27,343 | JS-04 |
| Landa de Matamoros | 010 | 18,794 | JS-04 |
| El Marqués | 011 | 231,668 | JS-01 |
| Pedro Escobedo | 012 | 77,404 | JS-02 |
| Peñamiller | 013 | 19,141 | JS-03 |
| Querétaro | 014 | 1,049,777 | JS-01 |
| San Joaquín | 015 | 8,359 | JS-03 |
| San Juan del Río | 016 | 297,804 | JS-02 |
| Tequisquiapan | 017 | 72,201 | JS-02 |
| Tolimán | 018 | 27,916 | JS-03 |

The sum of the 18 municipality baselines is 2,368,467. This is a 2020 reference, not a 2026 estimate, social-security affiliation count, unique-patient count or center catchment.

The four SESEQ sanitary jurisdictions follow the official territorial agreement:
- JS-01, Querétaro: Querétaro, Huimilpan, Corregidora and El Marqués.
- JS-02, San Juan del Río: San Juan del Río, Amealco, Colón, Pedro Escobedo and Tequisquiapan.
- JS-03, Cadereyta de Montes: Cadereyta, Ezequiel Montes, Peñamiller, San Joaquín and Tolimán.
- JS-04, Jalpan de Serra: Jalpan de Serra, Pinal de Amoles, Arroyo Seco and Landa de Matamoros.

Jurisdiction is an administrative SESEQ boundary. It is not automatically an institutional affiliation area or a primary-care facility's exclusive catchment.

## Municipality and sanitary-jurisdiction summaries

The API calculates each municipality's population reference, establishment-record counts by provider and type, imported locality rows and any locality-assignment counts. It also calculates jurisdiction summaries from the four official municipal groupings: total 2020 resident population, municipality count, facility records located in member municipalities by institution, explicitly registered SESEQ jurisdiction facility records, imported locality rows and catchment-assignment counts.

A provider's facility being physically located in the municipalities of a SESEQ jurisdiction does not make it part of SESEQ or assign it to that jurisdiction. The summary therefore distinguishes `facilitiesLocatedInMunicipalitySet` from `seseqJurisdictionFacilityRecords`. Non-SESEQ networks retain their own institutional identity.

Facility records receive a population-association summary only from imported locality assignments. The API keeps three independent values: official assigned residents, documented referral residents and geospatially estimated residents. No locality assignment means status `NOT_ASSIGNED`, not zero patients or a proven zero catchment.

## Establishment identity and provider separation

CLUES is the primary establishment key for the national catalogue. The monthly source includes establishment identity, entity/municipality/locality, address, typology and institution fields. The DGIS catalog information page reports September 2026 as its last update, while the historical archive separately lists a November 2026 file (ESTABLECIMIENTO_SALUD_202611.xlsx). MEDFLOW records both dates rather than treating the archive filename as proof that every field was refreshed in that month. DGIS warns that catalogue maintenance relies on updates submitted by responsible state and institutional contacts.

The current seed set contains 17 selected SESEQ examples to define and exercise the contract; it is explicitly not the complete statewide catalog and not the full set of 198 reported SESEQ health centers. A full CLUES data export and the current SESEQ provider-directory rows must be imported before any full state count is asserted.

Keep SESEQ, IMSS, ISSSTE, IMSS-Bienestar, Cruz Roja, DIF and unresolved institution codes distinct. Do not merge records based only on similar names; merge by CLUES and emit conflicts when name or municipality differs.

## Service, schedule and physical capacity

The SESEQ primary-care directory provides service indicators and days/hours per facility. A service flag is not a count of rooms, equipment, professionals or appointment capacity. Likewise a published 24-hour facility schedule does not mean every listed service is staffed continuously.

Facility capacity is explicitly nullable. Keep beds (censable/non-censable), consultation rooms, operating rooms, delivery rooms, ICU, imaging equipment, lab capability, workforce by role and daily throughput in distinct fields. Each physical datum requires its own source, date, facility key, unit and operational state. The importer accepts dated infrastructure observations with CURRENT_VERIFIED, PUBLISHED_HISTORICAL, PLANNED or NOT_VERIFIED status. Only CURRENT_VERIFIED plus FUNCTIONAL can populate a current operational capacity field; all observations remain in the evidence history.

Historical works and planning records must not be represented as currently functional assets. The 2024 infrastructure master-plan records a historical/project reference for Hospital General de Querétaro consultation rooms; this is not treated as a current operational room count in the model.

## Institution-level resource scopes

The model includes aggregate source-backed resource scopes which are not assigned to facility-level capacity:
- SESEQ programme outputs from the 2025 state government report, including primary/specialty consultations and mobile-service coverage.
- IMSS's 29 April 2026 communication, reporting 1.6 million people served, 22 family-medicine units and 3 hospitals, alongside prior-year activity.
- ISSSTE's 2025 Region II regionalization, reporting potential users and aggregate physical resources.

These populations have different definitions, reference periods and possible overlap. Do not sum them as if mutually exclusive or apportion them to individual units without additional source data.

## Locality data and catchment assignments

The ITER importer accepts Censo 2020 locality rows with entity, municipality, locality and population keys. Geographic joins use municipal and locality codes, not locality names alone. It drops municipal total rows (`LOC=0000`) from the locality table, but preserves `LOC=9998` and `LOC=9999` as special one-dwelling/two-dwelling locality aggregates; these are not real individually addressable localities and cannot be assigned to a facility. The locality record also retains the ITER's broad age structure (`POB0_14`, `POB15_64`, `POB65_MAS`, selected age-sex bands) and health-affiliation aggregates (`PDER_SS`, `PSINDER`, `PDER_IMSS`, `PDER_ISTE`, `PDER_ISTEE`, INSABI (`PDER_SEGP`), IMSS-Bienestar (`PDER_IMSSB`), PEMEX/Defensa/Marina (`PAFIL_PDOM`), private (`PAFIL_IPRIV`) and other (`PAFIL_OTRAI`) institutions). These are census-2020 locality aggregates, not provider enrolment records or patient data. Affiliation categories are not mutually exclusive: the ITER descriptor notes that one person may be affiliated with more than one institution, so provider-specific counts must not be summed as unique people. The code preserves `null` for suppressed/non-published cells (for example, small localities where confidentiality suppresses indicators); it does not impute them. Coordinate mapping parses the source LATITUD and LONGITUD values from degrees/minutes/seconds into decimal degrees when needed.

Referral relationships are stored separately from catchments. Each edge records origin CLUES, destination CLUES, provider, relationship type, service line, effective date and source. Allowed types are REFERRAL, REGIONAL_REFERRAL, EMERGENCY_TRANSFER and DIAGNOSTIC_SERVICE. No referral edge is generated from geographic proximity or inferred merely because a hospital is the nearest one.

Catchment assignment uses one of three explicit methods:
1. OFFICIAL_ASSIGNMENT: a source directly assigns the locality to the facility for the named institution.
2. DOCUMENTED_REFERRAL: a documented referral or regional relationship, not necessarily exclusive primary-care enrolment.
3. GEOSPATIAL_ESTIMATE: a separately described geographic model, such as service polygons or travel-time analysis.

The API preserves separate totals for official assigned residents, documented referral population and estimates. It rejects duplicate official locality assignment to two facilities within the same institution. It does not divide municipal population equally among centers or infer exclusive assignment from proximity.

## Data ingestion

Inputs must be downloaded from the official source, retained with their original filename and checksum, and converted/exported to UTF-8 CSV while preserving the source headers.

Required source inputs:
- CLUES: DGIS monthly establishment catalogue. The November 2026 archive entry is ESTABLECIMIENTO_SALUD_202611.xlsx.
- SESEQ directory: current center list with CLUES, name, municipality, jurisdiction, address, days/hours and service flags.
- ITER: INEGI Censo 2020 locality file; the importer filters entity 22.
- Area assignments: separate JSON file with locality-to-CLUES assignment, institution, method and citation/source.

Example command:

    node scripts/health-system-import.js --clues=./imports/ESTABLECIMIENTO_SALUD_202611.csv --seseq=./imports/seseq-centros.csv --iter=./imports/ITER_Queretaro_2020.csv --assignments=./imports/areas-responsabilidad.json --capacity=./imports/infrastructure-observations.json --referrals=./imports/referrals.json --out=./data/health-system/queretaro-registry.imported.json

The assignment file is a JSON array with clues, institution, municipalityCode, localityCode, assignmentMethod, sourceName, sourceUrl and optionally retrievedOn. The importer validates each locality against ITER, verifies that the CLUES exists in the imported/seed facility registry and requires a source for every assignment. The capacity JSON is a list of facility-specific metric observations with clues, metric, value, unit, evidenceStatus, currentOperationalStatus, observedOn, sourceName and sourceUrl. The referrals JSON is a list of directed facility relationships with originClues, destinationClues, institution, relationshipType, effectiveDate, sourceName and sourceUrl.

The derived JSON is generated separately from the hand-maintained seed data. Retain the source exports, SHA-256 hashes, retrieval time and import configuration with every promoted snapshot. Never commit a dataset until its provenance and licensing have been checked.

## API

- GET /api/health-system/overview
- GET /api/health-system/municipalities
- GET /api/health-system/jurisdictions
- GET /api/health-system/facilities
- GET /api/health-system/facilities/:CLUES
- GET /api/health-system/localities
- GET /api/health-system/catchments
- GET /api/health-system/infrastructure-observations
- GET /api/health-system/referrals
- GET /api/health-system/resources
- GET /api/health-system/reconciliation

The demo API is read-only. Import and promotion are offline operator actions.

## Gates before full-state use

1. Import one dated CLUES snapshot for all institutions in the state.
2. Reconcile every SESEQ CLUES against the provider directory; report missing identifiers, duplicates, institution mismatch and municipality/name conflicts.
3. Investigate mobile units, inactive units, historical records and units with incomplete location data separately.
4. Import ITER locality data and verify municipal totals against INEGI.
5. Obtain formal area-of-responsibility catalogs, microregional maps or official locality assignment lists for each institution.
6. Add facility capacity only from dated, facility-specific evidence. Distinguish completed works, planned works, reported equipment and assets confirmed functional.
7. Obtain staffed shift rosters, workforce totals and facility-period activity before estimating daily capacity or calibrating demand.
8. Validate travel times and referral paths with real route data and institutional referral rules.

## Status

SOURCE_BACKED_SCHEMA / PARTIAL_SEED_ONLY / NO_FACILITY_CATCHMENTS / CAPACITY_NOT_CALIBRATED.
