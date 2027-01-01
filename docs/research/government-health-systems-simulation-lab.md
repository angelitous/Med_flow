# MEDFLOW Government Health Systems Simulation Lab — Querétaro v0.1

**Status:** engineering research prototype; public-data-seeded and synthetic; not a state health-system forecast and not institutionally validated.  
**Implementation:** `simulation/strategic/government/`; uses the existing isolated strategic simulation engine.  
**Planning horizon:** 2025–2045 (21 annual observations, 20 elapsed years).

## 1. Purpose

The Government Health Systems Simulation Lab is a reproducible policy-planning demonstrator. It supports controlled what-if experiments over public demographic references and explicit synthetic assumptions while MEDFLOW has no access to institutional operational data.

The first state demonstrator represents Querétaro through 18 municipal planning nodes. A planning node is a hypothetical aggregate for scenario analysis; it is not a facility registry, a count of hospitals, or a representation of the actual capacity of a municipality.

The lab does not connect to operational hospital workflows, place orders, assign personnel, change budgets, transfer patients or issue clinical recommendations.

## 2. Evidence model

Every input is assigned to one of three evidence classes:

1. **Observed public reference:** census population by municipality in 2020; published 2010–2020 municipal annual average population growth rates; and the state-level population reference for 2025 published in INEGI México en Cifras (reference updated 2026-06-01).
2. **Derived estimate:** each municipality's 2025 population allocation. It is calculated by multiplying the state-level 2025 reference by each municipality's share of the state's 2020 census population. The largest-remainder allocation reconciles the 18 integer estimates exactly to the state total. These values are not official municipal 2025 counts.
3. **Synthetic scenario assumptions:** hypothetical resource capacities, utilization starting points, supply consumption rates, opening stocks, supplier reliability, lead times, procurement budget, inflation, demand growth, digital workload and future policy shocks.

The model classification `public_data_seeded_synthetic` means the configuration combines public observations with synthetic inputs. It must not be interpreted as calibrated, site-calibrated or institutionally validated.

### 2.1 Integrated public references

| Source ID | Data used | Status |
|---|---|---|
| INEGI_CPV_2020_QRO | 18 municipal population values (2020) and annual average population growth (2010–2020) | Integrated |
| INEGI_MEXICO_EN_CIFRAS_QRO | State aggregate population reference for 2025 | Integrated |
| INEGI_GEO_CATALOG | Municipal geo-statistical keys | Geographic crosswalk |
| DGIS_SINBA_CUBES | Establishments, resources, discharges and services | Candidate; not yet imported |
| CONAPO_POPULATION_PROJECTIONS | Demographic projection vintage, age structure and migration | Candidate; dataset/vintage must be selected |
| SHCP_TRANSPARENCIA_PRESUPUESTARIA | Budget and investment context | Candidate; not used as hospital budget |

Source URLs and data caveats are stored in `queretaro-reference.js` and exported as `source-register.json`.

## 3. Geographic reference and municipal allocation

The official 2020 municipal populations sum to 2,368,467. The INEGI state-level 2025 reference is 2,606,836. Because the latter source is a state aggregate, the prototype does not label the proportional municipal allocation as observed data.

Allocation rule:

```text
municipal_share_2020 = municipal_population_2020 / state_population_2020
municipal_population_2025_estimate =
  municipal_share_2020 * state_population_reference_2025
```

Integer values use the largest-remainder method so that the municipal estimates reconcile exactly to 2,606,836. The output retains the label `derived_estimate_not_official_municipal_count`.

Do not use this allocation as an official population estimate or an administrative planning denominator without replacing it with an approved municipality-level projection or dataset.

## 4. Municipal planning nodes and hypothetical capacity profiles

Each municipality receives one synthetic planning node and four resource-pressure dimensions:

- inpatient bed-days per month;
- operating-room minutes per month;
- laboratory tests per month; and
- sterilization cycles per month.

Node tiers are assigned by explicit 2020 population cutoffs: small (<60,000), regional (60,000–199,999), and large (>=200,000). These are modeling tiers, not INEGI or health-sector classifications.

The tier coefficients and initial utilization are hypothetical parameters in `QUERETARO_SYNTHETIC_CAPACITY_PROFILES`. They do not represent real beds, rooms, tests, sterilizers, staff or facility capacity. The first objective is to test model behavior, output traceability and sensitivity. Before policy interpretation, the coefficients need sensitivity ranges and calibration to official resource data or institutionally supplied measurements.

The synthetic hospital's supply template is scaled to each municipality relative to its 260,000-person reference population. Supply units and the statewide procurement budget therefore remain synthetic. The output labels MXN because the engine's contract uses that unit, but the amount is not an official budget appropriation or expenditure.

## 5. Population sensitivity experiments

Three independent municipal demographic trajectories are exported:

- `historical_trend_continuation`: applies each municipality's observed 2010–2020 annual average growth rate to later years. This is a sensitivity test, not a forecast.
- `uniform_moderate_growth`: applies a common 1.0% annual assumption.
- `spatial_concentration_stress`: applies 2.2%, 1.2% and 0.4% annual rates to large, regional and small population tiers, respectively. This is a synthetic stress scenario.

These curves are reported separately from the strategic capacity engine's statewide demand scenarios. The current build does not yet reconcile each municipal demographic curve into a municipality-specific epidemiological, utilization and capacity model. Do not imply that it does.

## 6. Strategic capacity and supply scenarios

The existing engine runs the state-scale strategic scenarios across 18 municipal planning nodes. Its results include Monte Carlo p05/p50/p95 statistics for:

- supply demand, fulfillment, shortage, stockout and procurement spend;
- demand/capacity utilization and capacity gaps by municipal resource;
- digital records, storage, write throughput and concurrent users.

The scenario catalog includes baseline, demographic pressure, epidemiological pressure, budget squeeze, supplier disruption, resilience investment and combined stress. Scenario deltas are exploratory assumptions; they are not policy forecasts.

## 7. Reproducibility and outputs

Run from the repository root:

```bash
npm run simulation:government:queretaro
```

A smaller deterministic run for tests or rapid inspection:

```bash
node simulation/strategic/government/run-queretaro-lab.js \
  --seed=20270101 \
  --replications=30 \
  --years=21 \
  --scenarios=baseline,combined_stress \
  --out=./artifacts/medflow-government-queretaro
```

The runner writes:

- `projection.json`: scenario outputs, municipal nodes, population curves and limitations;
- `annual-metrics.csv`: state-scale annual scenario metrics;
- `municipal-capacity.csv`: municipal planning-node capacity by resource and year;
- `municipal-population.csv`: municipal demographic sensitivity curves;
- `source-register.json`: source metadata, status and caveats;
- `simulation-config.json`: full reproducible configuration;
- `reproduction-manifest.json`: seed, replications, input hash, source IDs and output checksums.

Identical configuration and seed produce identical simulation values. Generation timestamps and runtime metadata naturally differ between separate runs.

## 8. Known limitations and next evidence gates

The prototype does not yet model:

- municipality-level official projections by age cohort;
- actual establishment locations, counts, functional status or institutional ownership;
- service catchment areas, travel times, referral and patient-transfer flows;
- actual staffing rosters, skill mix, vacancies, shifts or absenteeism;
- verified bed, operating-room, laboratory, sterilization or equipment availability;
- supplier catalogs, purchase orders, minimum order quantities, expiry, cold chain, warehouse and transport networks;
- approved hospital budgets, payroll, energy, maintenance or capital-project schedules;
- local epidemiology linked to service-line demand;
- measured MEDFLOW workload and on-premises hardware benchmarks.

Before presenting numerical results as evidence for a government decision, the project requires public-source extraction with dataset vintage and methodology, historical back-testing, sensitivity/uncertainty analysis, independent model review, and eventually site calibration under a data-sharing agreement. A presentation may demonstrate the method and hypothetical results, but must label them as a research prototype and must not present the simulated capacity or budget values as conditions observed in Querétaro.

## 9. Official references

- INEGI, *Principales resultados del Censo de Población y Vivienda 2020: Querétaro*: https://inegi.org.mx/contenidos/productos/prod_serv/contenidos/espanol/bvinegi/productos/nueva_estruc/702825198282.pdf
- INEGI, *México en Cifras — Querétaro*: https://www.inegi.org.mx/app/areasgeograficas/?ag=22
- INEGI, *Catálogo Único de Claves Geoestadísticas*: https://www.inegi.org.mx/servicios/catalogounico.html
- Secretaría de Salud / DGIS, *SINBA Cubos dinámicos*: https://sinba.salud.gob.mx/cubosdinamicos
- CONAPO: https://www.gob.mx/conapo
- SHCP, *Transparencia Presupuestaria*: https://www.transparenciapresupuestaria.gob.mx/
