# MEDFLOW — PISET prototype commissioning and operating runbook

**Version:** 0.1 · **Date:** 2026-12-21  
**Status:** engineering prototype; synthetic demo and authenticated aggregate Core slice. Not a production clinical release.  
**Depends on:** ADR-022, ADR-023, PISET architecture v0.1, migrations 0019–0022.

## 1. What is implemented

PISET currently provides:
- A browser workspace at `/core/piset.html`.
- A synthetic DEMO service with population, disease-incidence, capacity and cost observations; data are fictional, in-memory and reset on restart.
- Authenticated Core API endpoints for overview, source/import batches, aggregate observations, candidate alerts and human review.
- PostgreSQL persistence scoped by tenant, facility and purpose with forced RLS.
- Import contract that rejects individual identifiers/free-text fields and requires coded disease definition references for disease counts.
- Versioned alert review, idempotency, checksums and audit events.
- Separate indicators for incident cases, prevalent cases, population, capacity, cost, budget, expenditure, tariff and compensation.

The source registry is metadata only. No live INEGI, SINBA, SINAVE, CLUES, IMSS, ISSSTE or state-hospital connector is activated. External datasets are currently imported as curated aggregate JSON. The UI uses geographic rows and relative bars; it does not yet render official municipal polygons or travel-time isochrones.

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

1. Review migrations `db/migrations/0019_piset_aggregate_intelligence.sql`, `db/migrations/0020_piset_database_privacy_invariants.sql` and `db/migrations/0021_piset_additional_privacy_checks.sql`, `db/migrations/0022_piset_privacy_regex_correction.sql` and their checksums with the institution's DBA.
2. Confirm the earlier MEDFLOW schema and the non-login `medflow_app` role are installed.
3. Apply migrations with the separate maintenance connection:

```bash
npm run migrate
```

The migration runner requires `MEDFLOW_MIGRATION_DATABASE_URL`; it takes an advisory lock, verifies existing checksums and refuses to modify an already-applied migration. Do not edit a migration after it has been applied; add a forward migration.

4. Use the institution's approved IAM process to provision `identity.role_permission_grants` for:
   - `piset.read` for approved Operations, Quality or Research roles with the corresponding purpose.
   - `piset.aggregate.import` only for designated data stewards/authorized importers.
   - `piset.alert.review` only for named reviewers (for example Epidemiology, Quality or approved Operations leads).
5. Keep tenant, facility, role, purpose and policy version explicit. Do not grant the three permissions to every role. The browser's tenant/facility headers select context; they never grant access.
6. Register the exact PISET callback URI at the institution's IdP. Verify Authorization Code + PKCE and the access-token audience.
7. Run the existing commissioning preflight, authentication and RLS tests before enabling the service.

## 5. Core API

All institutional calls require:
- `Authorization: Bearer <institutional access token>`
- `x-medflow-tenant-id: <UUID>`
- `x-medflow-facility-id: <UUID>`
- `x-medflow-purpose: operations|quality|research`

Routes:
- `GET /core/v1/piset/overview` — aggregate measures and geography summary.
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

Disease counts use `dataset_code: disease_cases`, `measure_code: incident_cases` or `prevalent_cases`, `dimension_code: condition_code`, a coded value such as `N18`, `unit_code: case` and a coded `case_definition_ref`. The reference is syntactically checked, not automatically certified as an approved epidemiological definition. Institutional commissioning must separately approve the exact definition, source coverage, numerator, denominator, deduplication and period logic.

For finance, use separate dataset/measure pairs:
- `economic_cost / cost_mxn`
- `economic_cost / budget_mxn`
- `economic_cost / expenditure_mxn`
- `economic_cost / tariff_mxn`
- `economic_cost / compensation_mxn`

All non-synthetic imports must carry persisted source provenance: source version/release, optional publication timestamp, extraction timestamp, approved license classification, methodology reference and coverage note. The exact table/dataset metadata and source file checksum should also be retained in the controlled source register. For finance, the aggregate row contract still does not encode the full accounting basis, price-year, cost-pool drivers or case-mix adjustment; therefore the source manifest and Finance sign-off remain mandatory, and values must not be used for reimbursement, tariff setting or procurement decisions.

The API and PostgreSQL jointly reject:
- imports with missing source metadata, impossible dates, missing timezone, or a license classified as pending review;
- direct database writes with pending/unapproved license classifications or the synthetic-only source code;
- positive population and disease-count cells smaller than five; both the API contract and a PostgreSQL CHECK constraint enforce this floor. Institutions may set a stricter suppression threshold and must not lower their own disclosure policy;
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
- age/sex-stratified disease denominators and direct standardization; current crude rates require matching all-population denominator period and geography;
- the synchronous PISET projection is currently bounded at 50,000 observations per calculation; larger installations require partitioned/pre-aggregated queries or a dedicated analytical read model. The Core fails closed and returns `ANALYTICS_ROW_LIMIT_EXCEEDED` rather than publishing partial totals;
- direct public-data ETL/API adapters and scheduled refresh;
- official INEGI geography boundary import and map layers;
- travel-time routing/2SFCA/AccessMod implementation;
- a governed case-definition registry with clinical/epidemiological approval lifecycle;
- full source provenance (source release/hash, extraction timestamp, license, data dictionary, source coverage, revisions and methodology) persisted on every import;
- financial ledger reconciliation and TDABC time/resource capture; current measures are aggregate inputs only;
- validated staffing, bed, equipment and pharmaceutical forecasting;
- seasonal/spatial statistical models with false-discovery controls and out-of-sample evaluation;
- alert escalation/assignment workflow integration;
- institutional data-connectors for IMSS, ISSSTE and state services;
- evaluation of real-world impact and clinical safety.

Do not describe PISET as production-ready or as a national surveillance source. The prototype is ready for controlled technical demonstration and synthetic/public aggregate testing. Operational pilot requires the approvals and release gates above.

## 9. Evidence and traceability

- Architecture and decisions: [ADR-022](../adr/ADR-022-automatic-census-and-population-intelligence.md), [ADR-023](../adr/ADR-023-piset-economic-epidemiological-territorial-intelligence.md).
- Technical architecture: [PISET architecture](../architecture/piset-economic-epidemiological-territorial-intelligence.md).
- Source inventory: [PISET source register](../data/piset-source-register-v0.1.csv).
- Indicator definitions: [PISET indicator registry](../indicators/piset-indicator-registry-v0.1.csv).
- Alert catalogue: [PISET alert catalogue](../alerts/piset-alert-catalog-v0.1.csv).
