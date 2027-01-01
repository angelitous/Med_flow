# MEDFLOW Government Health Systems Simulation Lab — Querétaro v0.1

**Status:** engineering research prototype; based on public demographic estimates and synthetic operating assumptions; not a state health-system forecast and not institutionally validated.  
**Implementation:** `simulation/strategic/government/`; uses the existing isolated strategic simulation engine.  
**Planning horizon:** 2025–2045 (21 annual observations, 20 elapsed years).

## 1. Purpose

The Government Health Systems Simulation Lab is a reproducible policy-planning demonstrator. It supports controlled what-if experiments over public demographic references and explicit synthetic assumptions while MEDFLOW has no access to institutional operational data.

The first state demonstrator represents Querétaro through 18 municipal planning nodes. A planning node is a hypothetical aggregate for scenario analysis; it is not a facility registry, a count of hospitals, or a representation of the actual capacity of a municipality.

The lab does not connect to operational hospital workflows, place orders, assign personnel, change budgets, transfer patients or issue clinical recommendations.

## 2. Evidence model

Every input is assigned to one of three evidence classes:

1. **Observed public statistical estimates:** 2020 municipal census populations and 2010–2020 municipal annual average growth rates; 2025 municipal estimates for residents in occupied private dwellings from the INEGI Encuesta Intercensal 2025 (EIC); 2025 municipal continental surface area; and the EIC 2025 state population total.
2. **Derived scenario transformations:** municipal population density is calculated from EIC 2025 population in occupied private dwellings divided by municipal continental surface area. The EIC-reported state-level 1.7% annual average growth rate for residents in occupied private dwellings is applied uniformly across municipal baselines as a sensitivity, not as a municipal growth estimate. Historical 2010–2020 municipal rates are also extrapolated onto the 2025 EIC baseline only for sensitivity testing.
3. **Synthetic scenario assumptions:** hypothetical resource capacities, utilization starting points, supply consumption rates, opening stocks, supplier reliability, lead times, procurement budget, inflation, future policy shocks and MEDFLOW workload/capacity.

The model classification `public_data_seeded_synthetic` means a configuration combines public observations with synthetic inputs. It must not be interpreted as calibrated, site-calibrated or institutionally validated.

### 2.1 Integrated references and registered evidence feeds

| Source ID | Data used | Status |
|---|---|---|
| INEGI_EIC_2025_QRO | 2025 municipal population estimates for residents in occupied private dwellings | Integrated public observation |
| INEGI_MUNICIPAL_SURFACE_2025_QRO | Municipal continental surface area (km2) | Integrated public reference |
| QRO_ECONOMIC_REGIONS_LEGISLATIVE_2026 | Four municipal economic-region labels used in the state fiscal-allocation model | Integrated administrative classification |
| INEGI_CPV_2020_QRO | 2020 municipal census population and 2010–2020 municipal average annual growth | Integrated historical reference |
| INEGI_MEXICO_EN_CIFRAS_QRO | State aggregate population total for 2025 | Integrated state reference |
| DGIS_CLUES_ANNUAL_2025 | Annual CLUES establishment register, 2025 closing | Registered; CSV importer implemented; no live source file ingested |
| DGIS_CLUES_MONTHLY_2026_11 | November 2026 monthly CLUES workbook | Bounded XLSX parser and municipal aggregate importer implemented; no live source file ingested |
| DGIS_RESOURCES_SECTORIAL_2025 | Sector-wide physical, human, material and financial resources | Bounded ZIP inspector and explicit XLSX/CSV aggregate importer implemented; no live source file ingested |
| DGIS_RESOURCES_SSA_IMSSB_2025 | SSA and IMSS-Bienestar resources | Separate institutional universe; bounded ZIP inspector and explicit XLSX/CSV aggregate importer implemented; no live source file ingested |
| CONAPO_MUNICIPAL_PROJECTIONS_2020_2040 | Municipal reconstruction 1990–2020 and age-sex projections 2021–2040 | Registered; wide-CSV importer implemented; no live source file ingested |
| DGIS_SINBA_CUBES | Hospital discharges, resources and morbidity cubes | Registered historical/product-specific references; not yet imported into this lab |
| SHCP_TRANSPARENCIA_PRESUPUESTARIA | Budget and investment context | Candidate; not used as hospital budget |

The source register records dataset dates, geographic coverage, file revision and limitations. Municipal EIC 2025 estimates and territorial attributes are already embedded as public reference values. The newer CLUES, DGIS and CONAPO feeds are registered with explicit source versions and importer boundaries, but registration is not ingestion: no real government CSV, XLSX or ZIP bytes have yet been loaded into the lab.

Municipal population values were taken from INEGI EIC 2025 pre-tabulated results (consultation dated 2026-11-04), reproduced in an annex to the Querétaro State Congress Gazette dated 2026-12-12. The source register links the INEGI programme and supporting publication.

### 2.2 Public-health evidence import boundary

The local evidence commands are `npm run simulation:government:evidence`, `npm run simulation:government:resources:inspect` and `npm run simulation:government:resources:import`. They support CONAPO municipal age-sex CSV, annual 2025 CLUES CSV, monthly November 2026 CLUES XLSX, and the two separate DGIS 2025 resource ZIP packages. The CONAPO source is wide: one municipality/year/sex row with 18 age-group columns and a reported total; the importer expands the age columns and reconciles their sum to the total. The DGIS adapter first inspects archive entries, workbook sheets and CSV headers, then imports only operator-selected tables with explicit column mappings verified against DGIS resource catalogues/descriptors.

The importers emit separate research evidence CSVs and SHA-256 provenance manifests. They retain source/institutional universes, years, units, geography and coverage; keep state aggregates separate from municipality rows; discard CLUES/facility identifiers and contact/address fields from outputs; and do not write into PISET, PostgreSQL clinical tables or the strategic engine. They do not automatically merge the sector-wide and SSA/IMSS-Bienestar series or reconcile the 10,417 CLUES transfers/deactivations reported by DGIS. The outputs are research evidence artifacts, not institutional calibration.

## 3. Geographic reference and population universe

The 2020 census recorded 2,368,467 residents in Querétaro. The 2025 EIC municipal estimates for residents in occupied private dwellings sum to 2,599,947 across the 18 municipalities. INEGI's state aggregate population reference for 2025 is 2,606,836. The 6,889-person difference is calculated as the state total minus the municipal private-dwelling subtotal; it is consistent with the EIC state release's rounded report of about 6.9 thousand residents in collective dwellings.

The municipal planning nodes therefore use the EIC 2025 estimate for residents in occupied private dwellings. The additional 6,889 residents in collective dwellings remain at state level and are not allocated to municipalities in this baseline. This avoids silently mixing two different population universes.

These municipal figures are survey estimates, not a full census enumeration. The EIC 2025 uses a sample and publishes estimates for municipal domains. They are more suitable than a proportional reallocation of the 2020 census because they incorporate the EIC 2025 municipal distribution, including significant differences between municipal growth trajectories.

The state-level EIC release identifies a 2025 reference date of 15 October 2025 and reports publication on 22 September 2026. The 2025 municipal totals are retained with the evidence label `official_eic2025_estimate_private_dwellings`; the 2020–2025 annualized growth rates are labeled derived parameters.

## 4. Municipal planning nodes and hypothetical capacity profiles

Each municipality receives one public-data territorial profile and one hypothetical planning node. The territorial profile contains EIC 2025 population, municipal continental surface area, calculated population density and one of the four state economic-region labels.

The 18 municipalities are grouped as follows under the regional component used in the 2026 state legislative fiscal-allocation annex:

- Sierra Gorda: Arroyo Seco, Jalpan de Serra, Landa de Matamoros and Pinal de Amoles.
- Semidesierto: Cadereyta de Montes, Colón, Peñamiller, San Joaquín and Tolimán.
- Sur: Amealco de Bonfil, Ezequiel Montes, Pedro Escobedo, San Juan del Río and Tequisquiapan.
- Centro: Corregidora, Huimilpan, El Marqués and Querétaro.

Population density is calculated as the EIC 2025 estimate for residents in occupied private dwellings divided by the municipal continental surface-area estimate in km2. The regional labels are administrative/fiscal planning categories used in the state's municipal economic-region component (CMR), not health service catchments, actual hospital referral networks or evidence of travel time. They are retained for descriptive and future stratified sensitivity analyses only. The capacity and population CSV files both carry the municipal surface, calculated density and economic-region fields so that downstream analysis can aggregate the synthetic results by territory without implying cross-municipal patient flow.

Each municipality also receives four synthetic resource-pressure dimensions:

- inpatient bed-days per month;
- operating-room minutes per month;
- laboratory tests per month; and
- sterilization cycles per month.

Node tiers are assigned by explicit 2025 EIC population thresholds: small (<60,000), regional (60,000–199,999), and large (>=200,000). These are modeling tiers, not INEGI or health-sector classifications.

The tier coefficients and initial utilization are hypothetical parameters in `QUERETARO_SYNTHETIC_CAPACITY_PROFILES`. They do not represent real beds, rooms, tests, sterilizers, staff or facility capacity. The first objective is to test model behavior, output traceability and sensitivity. Before policy interpretation, the coefficients need sensitivity ranges and calibration to official resource data or institutionally supplied measurements.

The synthetic hospital's supply template is scaled to each municipality relative to its EIC 2025 private-dwelling population and the 260,000-person synthetic reference. Supply units and the statewide procurement budget therefore remain synthetic. The output labels MXN because the engine's contract uses that unit, but the amount is not an official budget appropriation or expenditure.

## 5. Population sensitivity experiments

CONAPO's pinned 2024 municipal reconstruction/projection release is now registered as a separate public evidence source. Its 1990–2020 history and 2021–2040 projections by sex and quinquennial age group are not yet used in the strategic engine. When a real local CSV is staged, use the separate output and reconcile its municipality keys, reference date and population universe against EIC 2025 before constructing age-specific demand curves.

Four independent municipal demographic trajectories are exported:

- `eic_state_2020_2025_rate_continuation`: applies the EIC-reported 1.7% annual average growth rate for residents in occupied private dwellings at state level to all municipal baselines as a common sensitivity. It is not a municipality-specific growth estimate or official projection.
- `census_2010_2020_trend_continuation`: extends each municipality's observed 2010–2020 average annual growth rate as a sensitivity test.
- `uniform_moderate_growth`: applies a common 1.0% annual assumption.
- `spatial_concentration_stress`: applies 2.2%, 1.2% and 0.4% annual rates to large, regional and small population tiers, respectively. These are synthetic assumptions.

The first scenario uses a state-level EIC rate uniformly across municipal baselines. The second applies municipality-specific 2010–2020 Census total-population rates to an EIC 2025 private-dwelling baseline; because these vintages have different population universes, this is a deliberately qualified sensitivity test, not a strictly comparable growth series. Neither is a municipal forward forecast or a CONAPO projection. The latter two are synthetic stress/assumption scenarios.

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
- `municipal-capacity.csv`: municipal planning-node capacity by resource and year, with surface, density and economic-region dimensions for grouped comparisons;
- `municipal-population.csv`: municipal demographic sensitivity curves, area, density, economic region and evidence classes;
- `source-register.json`: source metadata, status and caveats;
- `simulation-config.json`: full reproducible configuration;
- `reproduction-manifest.json`: seed, replications, input hash, source IDs and output checksums.

Identical configuration and seed produce identical simulation values. Generation timestamps and runtime metadata naturally differ between separate runs.

## 8. Known limitations and next evidence gates

The prototype does not yet model:

- municipality-level population projections by age cohort;
- actual establishment locations, counts, functional status or institutional ownership;
- service catchment areas, travel times, referral and patient-transfer flows;
- actual staffing rosters, skill mix, vacancies, shifts or absenteeism;
- verified bed, operating-room, laboratory, sterilization or equipment availability;
- supplier catalogs, purchase orders, minimum order quantities, expiry, cold chain, warehouse and transport networks;
- approved hospital budgets, payroll, energy, maintenance or capital-project schedules;
- local epidemiology linked to service-line demand;
- measured MEDFLOW workload and on-premises hardware benchmarks.

Before presenting numerical results as evidence for a government decision, the project requires further public-source extraction with dataset vintage and methodology, historical back-testing, sensitivity/uncertainty analysis, independent model review, and eventually site calibration under a data-sharing agreement. A presentation may demonstrate the method and hypothetical results, but must label them as a research prototype and must not present the simulated capacity or budget values as conditions observed in Querétaro.

## 9. Official references

- INEGI, *Encuesta Intercensal 2025 — Querétaro*, published 2026-09-22: https://www.inegi.org.mx/programas/eic/2025/#tabulados
- INEGI, *Resultados EIC 2025 — Querétaro*, state release: https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/ei/EIC2025-def_QRO.pdf
- Querétaro State Congress Gazette, 2026-12-12, annex reproducing municipal estimates from INEGI EIC 2025 pre-tabulated results queried 2026-11-04 and municipal continental surface-area estimates: https://site.legislaturaqueretaro.gob.mx/CloudPLQ/SerPar/Gacetas/G062_TI_61.pdf#page=59
- Querétaro State Congress Gazette, 2026-12-12, Componente Municipal de Región Económica (CMR), assigning the 18 municipalities to Sierra Gorda, Semidesierto, Sur and Centro for state fiscal-allocation purposes: https://site.legislaturaqueretaro.gob.mx/CloudPLQ/SerPar/Gacetas/G062_TI_61.pdf#page=59
- INEGI, *Principales resultados del Censo de Población y Vivienda 2020: Querétaro*: https://inegi.org.mx/contenidos/productos/prod_serv/contenidos/espanol/bvinegi/productos/nueva_estruc/702825198282.pdf
- INEGI, *México en Cifras — Querétaro*: https://www.inegi.org.mx/app/areasgeograficas/?ag=22
- INEGI, *Catálogo Único de Claves Geoestadísticas*: https://www.inegi.org.mx/servicios/catalogounico.html
- Secretaría de Salud / DGIS, *SINBA Cubos dinámicos*: https://sinba.salud.gob.mx/cubosdinamicos
- CONAPO, *Reconstrucción y proyecciones de la población de los municipios de México 1990–2040* (vintage 2024): https://www.gob.mx/conapo/documentos/reconstruccion-y-proyecciones-de-la-poblacion-de-los-municipios-de-mexico-1990-2040
- CONAPO municipal CSV resource (datos.gob.mx; CC BY 4.0): https://www.datos.gob.mx/dataset/proyecciones-de-poblacion/resource/3c3092be-583e-4490-8c23-67ef9a64b198
- SHCP, *Transparencia Presupuestaria*: https://www.transparenciapresupuestaria.gob.mx/
