# MEDFLOW — PISET prototype commissioning and operating runbook

**Version:** 0.1 · **Date:** 2026-12-21  
**Status:** engineering prototype; synthetic demo and authenticated aggregate Core slice. Not a production clinical release.  
**Depends on:** ADR-022, ADR-023, PISET architecture v0.1, migrations 0019–0025; ADR-024 PISET operational capacity bridge.

## 1. What is implemented

PISET currently provides:
- A browser workspace at `/core/piset.html`.
- A synthetic DEMO service with population, disease-incidence, capacity and cost observations; data are fictional, in-memory and reset on restart.
- Authenticated Core API endpoints for overview, source/import batches, aggregate observations, candidate alerts and human review.
- PostgreSQL persistence scoped by tenant, facility and purpose with forced RLS.
- Read-only facility-level live bed-capacity projection from the MEDFLOW bed ledger for `operations` purpose, using a dedicated NOLOGIN aggregate-function owner, FORCE RLS and minimum-cell suppression. No patient or encounter identifiers are returned.
- Import contract that rejects individual identifiers/free-text fields and requires coded disease definition references for disease counts.
- Versioned alert review, idempotency, checksums and audit events.
- Separate indicators for incident cases, prevalent cases, population, capacity, cost, budget, expenditure, tariff and compensation.

The public-source registry remains metadata only: no live INEGI, SINBA, SINAVE, CLUES, IMSS, ISSSTE or state-hospital connector is activated. External datasets are imported as curated aggregate JSON. The internal `MEDFLOW_BED_LEDGER` adapter is read-only and reports facility-wide bed inventory/occupancy only when MEDFLOW has been provisioned and explicitly authorized as the source of record for that ledger. If an external HIS/ADT owns occupancy, do not seed MEDFLOW with an unverified copy; implement and validate a source-specific adapter instead. Workforce, pharmacy, diagnostics-equipment and finance-ledger integrations are not implemented. The UI uses geographic rows and relative bars; it does not yet render official municipal polygons or travel-time isochrones.

## 2. Safe local demonstration

Requirements: Node.js 20+.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm start
```

Open:
- Hospital command center: `http://localhost:4173/`
- PISET workspace: `http://localhost:4173/core/piset.html`

In demo mode, the PISET workspace clearly labels all outputs as synthetic. The role selector is a presentation control, not an institutional IAM mechanism. Import/review state lives in memory only. Never enter names, CURP, addresses, record identifiers, clinical text or any real patient information.

### DEMO acceptance smoke test

1. Open `/core/piset.html` and verify the synthetic-only banner.
2. In **Archivos de prueba sintéticos**, download the population package and import it.
3. Download the incidence package and import it after the population package.
4. Confirm the disease-rate row for `QRO-DEMO-IMPORT` shows **500 per 100,000** for the shared synthetic period (75 incident cases / 15,000 population).
5. Confirm the source/lote panel identifies `DEMO_SYNTHETIC` and that the workspace never labels this result as a Querétaro estimate.
6. Review a candidate alert using the DEMO review control and verify that the state changes without executing an operational or clinical action.
7. Restart the demo server and confirm import/review state resets; that is expected for volatile DEMO persistence.

## 3. Institutional runtime preconditions

Do not enable this runtime until the institution has:
- Approved the purpose and lawful basis for every data source and processing use.
- Named owners for Epidemiology/Public Health, Finance, Hospital Operations, Data Governance, Privacy, Security, IT and clinical review.
- Approved source authority, denominators, case definitions, geographic units, suppression thresholds and retention.
- Provisioned institution-managed PostgreSQL, database backups/restore testing, secrets, OIDC and network controls.
- Completed local legal/privacy/security review, and ethics review where research activity requires it.
- Approved a shadow-mode pilot with synthetic or public aggregates before importing institutional aggregates.

Required Core settings:
- `MEDFLOW_DATABASE_URL`: application login that inherits `medflow_app`; not a superuser, migration owner or table owner.
- `MEDFLOW_MIGRATION_DATABASE_URL`: separate migration owner used only by the checksum-verified runner.
- `MEDFLOW_OIDC_ISSUER`, `MEDFLOW_OIDC_AUDIENCE`, `MEDFLOW_OIDC_JWKS_URL`: server-side resource-server validation.
- Browser OIDC settings already used by MEDFLOW: `MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT`, `MEDFLOW_OIDC_TOKEN_ENDPOINT`, `MEDFLOW_OIDC_CLIENT_ID`, `MEDFLOW_OIDC_REDIRECT_URI`.
- PISET redirect override, when the IdP requires explicit registration: `MEDFLOW_OIDC_PISET_REDIRECT_URI=https://<medflow-origin>/core/piset.html`. The browser client ID can be overridden with `MEDFLOW_OIDC_PISET_CLIENT_ID`; otherwise the base MEDFLOW public client ID is reused.
- Existing institutional identity HMAC/keyring settings remain mandatory for the institutional runtime.

Use the separate on-premises deployment profile described in [deployment/README.md](../../deployment/README.md). Keep MEDFLOW and PostgreSQL on institution-controlled infrastructure. The application role must not own protected tables or bypass RLS.

## 4. Database migration and access provisioning

1. Review migrations `db/migrations/0019_piset_aggregate_intelligence.sql` through `db/migrations/0025_piset_explicit_denominator_source.sql`, plus `db/roles/003_medflow_piset_aggregator_role.sql`, with the institution's DBA. Migration 0025 adds the denominator-source CHECK as `NOT VALID`: it rejects new disease observations without an approved denominator source while allowing legacy rows to remain pending review. Before enabling epidemiological rates, the data steward must identify historical disease rows lacking this field, validate the population source, universe, geography and period, then backfill and validate the constraint. Never infer the denominator source from the disease numerator source.
2. Confirm the earlier MEDFLOW schema and the non-login `medflow_app` role are installed.
3. As a database administrator, run `db/roles/003_medflow_piset_aggregator_role.sql`. This creates `medflow_piset_aggregator` as `NOLOGIN`, `NOSUPERUSER` and `NOBYPASSRLS`; it must never be granted to the application login or `medflow_app`.
4. Temporarily grant `medflow_piset_aggregator` to the separate migration login so the migration runner can transfer ownership of the aggregate function:

```sql
GRANT medflow_piset_aggregator TO <migration_login>;
```

5. Apply migrations with the separate maintenance connection:

```bash
npm run migrate
```

Immediately after successful migration, revoke the temporary role membership:

```sql
REVOKE medflow_piset_aggregator FROM <migration_login>;
```

The function remains owned by the non-login aggregate role. The `medflow_app` role receives only `EXECUTE` on the aggregate function and does not receive direct SELECT permission on bed assignments for PISET.

After migration 0025, inspect legacy disease observations:

```sql
SELECT count(*) AS disease_rows_without_denominator_source
FROM intelligence.piset_observations
WHERE measure_code IN ('disease_cases','incident_cases','prevalent_cases','disease_deaths')
  AND denominator_source_code IS NULL;
```

Backfill each historical cohort only from an approved, documented source crosswalk after confirming reporting period, population universe and geography. Do not blanket-copy the disease numerator source. After the steward signs off, validate the database invariant:

```sql
ALTER TABLE intelligence.piset_observations
  VALIDATE CONSTRAINT piset_observations_denominator_source_check;
```

Until that validation is complete, legacy rows without a denominator source remain ineligible for a calculated rate; new rows are already required to specify an allowlisted denominator source. The migration runner requires `MEDFLOW_MIGRATION_DATABASE_URL`; it takes an advisory lock, verifies existing checksums and refuses to modify an already-applied migration. Do not edit a migration after it has been applied; add a forward migration.

6. Use the institution's approved IAM process to provision `identity.role_permission_grants` for:
   - `piset.read` for approved Operations, Quality or Research roles with the corresponding purpose.
   - `piset.aggregate.import` only for designated data stewards/authorized importers.
   - `piset.alert.review` only for named reviewers (for example Epidemiology, Quality or approved Operations leads).
7. Keep tenant, facility, role, purpose and policy version explicit. Do not grant the three permissions to every role. The browser's tenant/facility headers select context; they never grant access.
8. Register the exact PISET callback URI at the institution's IdP. Verify Authorization Code + PKCE and the access-token audience.
9. Run the existing commissioning preflight, authentication and RLS tests before enabling the service.

### Operational bed capacity bridge

The `MEDFLOW_BED_LEDGER` projection reads `hospital_units`, `rooms`, `beds`, `bed_assignments` and the linked treatment encounter state through `patient_administration.piset_bed_capacity_snapshot()`. The function is `SECURITY DEFINER`, owned by `medflow_piset_aggregator` (a non-login, non-superuser, non-BYPASSRLS role), with a fixed `search_path`. Its owner receives narrowly scoped SELECT grants and role-specific RLS policies; `medflow_app` receives function EXECUTE only. Do not grant the aggregator role to the application login.

The snapshot exposes `total_beds`, `functional_beds`, `occupied_beds`, `available_beds`, `blocked_beds` and `maintenance_beds`, plus `source_watermark` and `observed_at`. It does not expose patient IDs, encounter IDs, bed IDs or unit-level breakdowns. If an active assignment is found on a blocked/maintenance bed, all totals are withheld with `reconciliation_required`. If any non-zero count is 1–4, all totals are withheld with `suppressed_small_cell`; institution policy may require a higher threshold. An empty inventory is `not_provisioned`, not zero capacity. The watermark is derived from bed and assignment timestamps; it is not a guarantee of a real-time ADT feed.

Inventory provisioning is deliberately separate from PISET. The current bed inventory schema has no general hospital topology administration endpoint. A hospital must provision/validate the unit-room-bed catalogue through its approved DBA/operations procedure before enabling this projection, and formally name the single writer for bed assignments. Never allow MEDFLOW and an external HIS/ADT to write the same assignment independently.

`MEDFLOW_BED_LEDGER` is an internal source. It is not a live IMSS, ISSSTE or state-hospital connector and it does not establish that MEDFLOW is the operational source of record in a customer hospital.

## 5. Core API

All institutional calls require:
- `Authorization: Bearer <institutional access token>`
- `x-medflow-tenant-id: <UUID>`
- `x-medflow-facility-id: <UUID>`
- `x-medflow-purpose: operations|quality|research`

Routes:
- `GET /core/v1/piset/overview` — aggregate measures/geography plus `operational_capacity` for `operations` purpose. Bed capacity is returned only as facility-wide totals; `quality` and `research` calls receive `purpose_restricted` for this source.
- `GET /core/v1/piset/sources` — registered source codes and imported batch totals.
- `GET /core/v1/piset/alerts?limit=100` — candidate/reviewed alerts.
- `POST /core/v1/piset/imports` — import a bounded aggregate package; requires `piset.aggregate.import` and `Idempotency-Key`.
- `POST /core/v1/piset/alerts/{alert_uuid}/reviews` — record a human review; requires `piset.alert.review` and `Idempotency-Key`.

No endpoint accepts patient-level clinical records, names, CURP, addresses, medical record numbers or free-text notes.

## 6. Aggregate JSON contract example

This illustrative package is synthetic and is not a claim about any Querétaro municipality. Use the same denominator period, geography and universe as the numerator. Replace all labels, codes and source period only after reviewing the official source metadata.

```json
{
  "source_code": "INEGI_EIC",
  "dataset_code": "population",
  "source_metadata": {
    "source_version": "EIC-2025-release-or-table-version",
    "published_at": null,
    "extracted_at": "2026-12-21T12:00:00Z",
    "license_code": "PUBLIC_OFFICIAL",
    "methodology_ref": "INEGI-EIC-2025:exact-table-and-variable-methodology",
    "coverage_note": "Describe the exact table universe, population definition and known exclusions."
  },
  "period_start": "2025-01-01",
  "period_end": "2025-12-31",
  "geography_level": "municipality",
  "rows": [
    {
      "geo_code": "22-014",
      "geo_label": "Municipio de ejemplo",
      "measure_code": "population",
      "dimension_code": "none",
      "dimension_value": "all",
      "value": 120000,
      "unit_code": "person"
    }
  ]
}
```

Disease counts use `dataset_code: disease_cases`, `measure_code: incident_cases` or `prevalent_cases`, `dimension_code: condition_code`, a coded value such as `N18`, `unit_code: case`, a coded `case_definition_ref` and an explicit `denominator_source_code` identifying the allowlisted population source to use (for example `INEGI_EIC`). The engine calculates a rate only when exactly one population row from that declared source matches the same geography and full reporting period. It does not infer the denominator source from the disease numerator source. Institutional commissioning must separately approve the exact definition, source coverage, numerator, denominator, deduplication and period logic.

For finance, use separate dataset/measure pairs:
- `economic_cost / cost_mxn`
- `economic_cost / budget_mxn`
- `economic_cost / expenditure_mxn`
- `economic_cost / tariff_mxn`
- `economic_cost / compensation_mxn`

All non-synthetic imports must carry persisted source provenance: source version/release, optional publication timestamp, extraction timestamp, approved license classification, methodology reference and coverage note. For every disease-count observation, set `denominator_source_code` to the registered source that supplies its population denominator (for example `INEGI_EIC` for a `SINAVE_SUIVE` case numerator). The rate engine matches numerator and denominator by that exact source code, geography and full reporting period; missing, ambiguous or mismatched denominators result in no rate. The exact table/dataset metadata and source file checksum should also be retained in the controlled source register. For finance, the aggregate row contract still does not encode the full accounting basis, price-year, cost-pool drivers or case-mix adjustment; therefore the source manifest and Finance sign-off remain mandatory, and values must not be used for reimbursement, tariff setting or procurement decisions.

The API and PostgreSQL jointly reject:
- imports with missing source metadata, impossible dates, missing timezone, or a license classified as pending review;
- direct database writes with pending/unapproved license classifications or the synthetic-only source code;
- positive population, disease, bed, equipment and pharmacy quantity cells smaller than five; both the API contract and PostgreSQL CHECK constraints enforce this floor. Institutions may set a stricter suppression threshold and must not lower their own disclosure policy;
- fractional values for discrete population, case, death, bed, equipment and stock counts, mismatched measure/unit pairs, duplicate geography/measure/dimension rows within a source batch, and invalid disease-definition dimensions;
- identifier-like patterns in import labels, source notes and review notes at the API layer; PostgreSQL repeats basic pattern checks for persisted coverage and review notes;
- person-level fields (including patient ID, CURP, encounter ID, name, address, phone, email, date of birth, free-text clinical notes) and identifier-like content detected in geographic labels, source notes or alert-review comments;
- unknown fields, unregistered source codes and unsupported dataset/measure combinations;
- incompatible units, duplicate geography/measure/dimension rows, invalid dates and negative values;
- disease case counts without a coded disease-definition reference and condition dimension.

Import is not a direct connector to the named source. It is a controlled aggregate file ingestion path.

## 7. Alert states and response

Alert lifecycle: candidate → human review → accepted for action, deferred or false positive. Acceptance records that a human reviewer approved assignment of a follow-up; it does not execute a clinical action, declare an outbreak, divert patients or alter a treatment.

Every candidate should be checked against:
- source version, extraction time, coverage, completeness, delay and corrections;
- case definition, numerator, denominator, geography and period;
- age/sex adjustment or case-mix where appropriate;
- seasonality, multiple testing, population movement and diagnostic access;
- the responsible public-health/clinical/operations lead.

The present temporal increase rule is a deliberately simple descriptive screen (historical mean + 2 SD with minimum count and at least six earlier observations). It is not seasonally adjusted, not a validated outbreak algorithm and should remain shadow-only until local validation. The current disease-rate view is a crude, geography- and period-matched aggregate rate; it does not yet perform age/sex standardization or multi-axis stratum matching. Do not use it for adjusted comparisons between regions with different population structures. It must not be used as the official SINAVE notification or outbreak declaration mechanism.

## 8. Current limitations and release gates

Not yet delivered in PISET 0.1:
- age/sex-stratified disease denominators and direct standardization; current crude rates require explicit allowlisted denominator source plus matching geography, full period and all-population universe;
- the synchronous PISET projection is currently bounded at 50,000 observations per calculation; larger installations require partitioned/pre-aggregated queries or a dedicated analytical read model. The Core fails closed and returns `ANALYTICS_ROW_LIMIT_EXCEEDED` rather than publishing partial totals;
- direct public-data ETL/API adapters and scheduled refresh;
- official INEGI geography boundary import and map layers;
- travel-time routing/2SFCA/AccessMod implementation;
- a governed case-definition registry with clinical/epidemiological approval lifecycle;
- full source provenance (source release/hash, extraction timestamp, license, data dictionary, source coverage, revisions and methodology) persisted on every import; resource snapshot API previews at most 200 rows across eight measures and exposes row count/truncation metadata;
- financial ledger reconciliation and TDABC time/resource capture; current measures are aggregate inputs only;
- live workforce/shift, pharmacy inventory and diagnostics-equipment connectors; these domains support curated aggregate snapshots only and do not have HR/payroll, pharmacy lot/expiry or biomedical CMMS integrations;
- unit/ward/room bed-capacity breakdown, hospital topology provisioning workflow and external HIS/ADT bed adapter; current internal bridge is facility-wide only;
- validated staffing, bed, equipment and pharmaceutical forecasting;
- seasonal/spatial statistical models with false-discovery controls and out-of-sample evaluation;
- alert escalation/assignment workflow integration;
- institutional data-connectors for IMSS, ISSSTE and state services;
- evaluation of real-world impact and clinical safety.

Do not describe PISET as production-ready or as a national surveillance source. The prototype is ready for controlled technical demonstration and synthetic/public aggregate testing. Operational pilot requires the approvals and release gates above.

## 9. Evidence and traceability

- Architecture and decisions: [ADR-022](../adr/ADR-022-automatic-census-and-population-intelligence.md), [ADR-023](../adr/ADR-023-piset-economic-epidemiological-territorial-intelligence.md), [ADR-024](../adr/ADR-024-piset-operational-capacity-bridge.md).
- Technical architecture: [PISET architecture](../architecture/piset-economic-epidemiological-territorial-intelligence.md).
- Source inventory: [PISET source register](../data/piset-source-register-v0.1.csv).
- Indicator definitions: [PISET indicator registry](../indicators/piset-indicator-registry-v0.1.csv).
- Alert catalogue: [PISET alert catalogue](../alerts/piset-alert-catalog-v0.1.csv).
