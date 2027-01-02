# Querétaro citizen priorities and Mexican state synthetic comparators

**Status:** research prototype evidence pack  
**Target:** Secretaría de Salud del Estado de Querétaro  
**Reference period:** Querétaro PED 2021–2027, INEGI EIC 2025, INEGI/ENIGH-CONEVAL 2024  
**Classification:** public-evidence seeded synthetic scenarios; not an official forecast or institutional calibration.

## 1. Why separate citizen priorities from service demand

The Querétaro Plan Estatal de Desarrollo (PED) 2021–2027 incorporated a broad state planning consultation. Its health-priority synthesis groups the topics into 62% "Salud y Bienestar", 14% "Prevención de las adicciones" and 24% "Otros". The PED identifies 12 health-related thematic areas. These percentages are the distribution of priority themes in the consultation synthesis. They are not a sample of patients, diagnoses, clinical encounters, or medicine consumption. The overall participation figure for the whole state planning process is not a health-only sample.

For model governance, MEDFLOW stores the weights as a **citizen-priority reference**. The values can guide scenario attention, requirements coverage and dashboards, but they must not be used as demand shares, epidemiological prevalence or multipliers on visits, bed-days or supplies.

The PED proposes interdisciplinary health services at municipal level, including medical, nutrition, physical-therapy and psychological services, as well as infrastructure, supplies and equipment. It also proposes prevention and psychological care for young people aged 12–29, treatment and coordination with municipalities. MEDFLOW therefore creates two explicit service-design scenarios:
- municipality-level interdisciplinary health coverage planning;
- youth addiction prevention, psychological care and treatment-referral planning.

The remaining 24% "Otros" is left unclassified. MEDFLOW must not invent subtopics or apportion that share until the source-level records or a newer consultation are available.

## 2. State comparators

The current pack includes five state-level reference profiles. Population figures use the 2025 EIC residents-in-occupied-private-dwellings universe, not the rounded all-dwelling state total. Growth is the 2020–2025 annual average for residents in occupied private dwellings. Access deprivation uses the 2024 health-services-access social-indicator estimate published with INEGI/ENIGH and CONEVAL methodology.

| State | 2025 private-dwelling residents | Annual growth 2020–25 | Access deprivation 2024 | Synthetic use |
|---|---:|---:|---:|---|
| Querétaro | 2,599,947 | 1.7% | 24.1% | Target-state calibration frame; 18 municipal nodes |
| San Luis Potosí | 2,882,533 | 0.4% | 33.4% | Regional distribution, referral/transport and telehealth continuity stress |
| Hidalgo | 3,237,527 | 0.9% | 43.5% | Access-gap, territorial-equity and first-contact coverage stress |
| Estado de México | 17,561,797 | 0.6% | 40.2% | Population-scale, capacity-versus-demand and metropolitan queue stress |
| Guanajuato | 6,423,384 | 0.8% | 33.7% | Adjacent-state regional scale and cross-boundary coordination sensitivity |

The 2024 access-deprivation percentage is a social-indicator measure of people without reported access to health services under the stated measurement methodology. It is not a measure of care quality, available beds, waiting time, encounters, disease incidence or pharmaceutical consumption. It is a contextual signal for access-gap sensitivity only.

### Why each comparator is included

**San Luis Potosí:** its 2021–2027 state plan specifies expansion/rehabilitation across four regions, regional human-resource planning and telemedicine. This supports testing how a system behaves when service distribution and travel/referral connectivity matter, rather than assuming demand is served at the nearest municipal node.

**Hidalgo:** its 2024 access-deprivation indicator is materially higher than Querétaro's. It is suitable as a stress reference for potential unmet access and first-contact coverage, but a state-level estimate cannot be treated as a municipal distribution or a Querétaro coefficient.

**Estado de México:** it offers a much larger population-scale test. Its sectoral planning approach includes comparing installed capacity with population demand to determine which units require reinforcement or expansion. This supports synthetic queue and capacity-pressure experiments, not an assumption that Querétaro has the same density or facility mix.

**Guanajuato:** its population scale and adjacency to Querétaro make it useful for regional coordination and border-referral sensitivity. The state-level figure does not prove actual cross-state patient flows; those require observed referral or encounter data.

### Citizen demand signals across the comparator states

The comparator pack also stores **qualitative demand signals** extracted from public state-planning consultation materials. These are intentionally not assigned numeric weights because the source summaries do not publish comparable health-only sample counts.

| State | Citizen/planning evidence | Signals coded for synthetic stress scenarios | Attribution caveat |
|---|---|---|---|
| Querétaro | PED health-priority synthesis and proposals | Municipal interdisciplinary services; infrastructure, equipment and supplies; youth addiction prevention; psychological care and municipal treatment coordination | 62/14/24 is the theme share in the PED health synthesis, not a service-demand share. |
| San Luis Potosí | 7,356 direct consultation statements overall; 1,587 proposals in five regional forums; more than 70,000 forms distributed across 58 municipalities. The published summary does not isolate a health-only count. | Primary care for indigenous/marginalized communities, referral and counter-referral, prehospital emergency network, regional infrastructure, telemedicine and workforce development | These health themes are documented in the state strategy. The public consultation summary does not attribute each theme to a separately counted citizen proposal. |
| Hidalgo | 2025 PED update reports 18 citizen forums and 6,915 proposals overall. | Qualitative mentions of need for hospitals, medicines, doctors and improved access to health services | The cited summary does not publish per-topic counts; do not infer how many proposals were health-related. |
| Estado de México | The Wellbeing forum reports more than 33,000 attendees and more than 900 proposals across broad social themes. | Strengthen access to health services and integrated attention to vulnerable groups | The 900 proposals are not all health proposals; the forum includes wider social policy topics. |
| Guanajuato | PED Visión 2050 synthesis describes citizen concerns and proposals on health services. | Delayed attention, medicine shortages, hours not meeting needs, insufficient personnel, psychological support, chronic disease, disability, emergencies, mental health, addiction prevention, coverage and rural infrastructure | No comparable health-only response count or numeric topic weight is published in the synthesis. |

Sources: [Querétaro PED 2021–2027](https://implanqueretaro.gob.mx/ciet/PDFs/normateca/desarrollo/Plan-Estatal-de-Desarrollo-2021-2027.pdf); [San Luis Potosí PED consultation methodology](https://slp.gob.mx/ped/marco-juridico/metodologia/) and [health strategy](https://slp.gob.mx/secult/pdf/220408-PED-2021-2027-Completo.pdf); [Hidalgo PED 2025 update](https://planestataldedesarrollo.hidalgo.gob.mx/pdf/Actualizacion_PED_2025_2028_opt.pdf); [Estado de México PDEM 2023–2029](https://esp.edomex.gob.mx/sites/finanzas.edomex.gob.mx/files/files/DEF_GACETA_PDEM_2023-2029_V150324_2200hrs.pdf); [Guanajuato PED Visión 2050 synthesis](https://iplaneg.guanajuato.gob.mx/wp-content/uploads/2024/02/GDSV_Plan_Estatal_de_Desarrollo_2050_Version_Sintesis.pdf).

The new catalog maps these signals to six scenario families: delayed access/limited hours; medicine and supply availability; workforce and psychological-care capacity; hospital infrastructure/territorial coverage; chronic disease, disability, mental-health and emergency services; and primary-care equity, indigenous access and prehospital referral. Each scenario declares the evidence signals, model domains and missing calibration inputs. All demand-volume adjustments remain null until the appropriate data are acquired.

## 3. Rules for synthetic generation

1. Use Querétaro's EIC 2025 municipal population estimates as the target demographic frame, with private-dwelling residents and the separately reported collective-dwelling remainder kept distinct.
2. Retain the 62/14/24 citizen-priority weights as requirement/prioritization metadata. Do not split, multiply or reinterpret them as service utilization.
3. Use the PED's age band 12–29 only to define the youth cohort for a prevention scenario. Apply population counts and service intensity only after age-specific denominators and observed service evidence are mapped.
4. Use state access-deprivation values only as contextual gap signals. Do not multiply encounter, diagnosis, admission or inventory series by those values.
5. Do not copy another state's hospitals, beds, facilities, staffing, budgets, supply consumption or utilization into the Querétaro model.
6. Keep all service-volume increments uncalibrated unless the corresponding official or institution-authorized measure, denominator, geography and time period have been obtained and reconciled.
7. Keep each input's source, source period, unit, geography, population universe, status, transformation and evidence class in the source register.

### Reproducible export

Generate the public-evidence pack from the repository root:

```bash
node simulation/strategic/government/build-citizen-demand-reference.js --out=artifacts/medflow-citizen-demand-reference
```

The export contains:
- `citizen-demand-calibration-pack.json`: metadata, source boundaries, Querétaro priority profile, comparator profiles and six unquantified scenario definitions.
- `citizen-priorities.csv`: 62/14/24 priority categories and the proposed service domains.
- `state-comparators.csv`: state population/growth/access-gap values, citizen-signal identifiers, and explicit no-transfer flags.
- `cross-state-citizen-demand-scenarios.csv`: source state codes, evidence signals, model domains, missing calibration inputs and null demand-volume adjustments.

## 4. Quantified synthetic stress study

The qualitative catalog is now connected to a reproducible stress-study runner. It generates one unmodified reference case plus low/medium/high stress cases for each of the six citizen-signal families (19 total by default). The stress bands are **explicit exploratory assumptions**, not values estimated from consultation response counts, state access-gap percentages, clinical utilization, hospital records or the comparator-state plans.

| Citizen-signal family | Low | Medium | High | Existing MEDFLOW parameter affected |
|---|---:|---:|---:|---|
| Delayed access / limited hours | 3% capacity reduction | 7% | 15% | Effective service capacity; a proxy for hours, not an opening schedule or waiting-time model |
| Medicine and supply availability | 2% supplier-reliability reduction + 5% lead-time increase | 6% + 15% | 12% + 30% | Supplier reliability and replenishment lead time; does not increase clinical demand |
| Workforce and psychosocial capacity | 2% filled-FTE reduction + 0.5 pp monthly absence | 6% + 1.5 pp | 12% + 3 pp | Aggregate filled FTE and absence; no dedicated psychologist roster exists yet |
| Infrastructure and territorial capacity | 2% capacity and asset-equivalent reduction | 6% | 12% | Physical capacity and equipment asset-equivalents |
| Chronic disease / disability / mental health / emergency pressure | +0.5 pp annual demand growth | +1 pp | +2 pp | General service-demand growth across modeled resource classes; not condition-specific incidence |
| Primary-care equity / prehospital / referral access | 2% capacity-equivalent reduction in six lowest-density planning nodes | 6% | 12% | Geography-only lower-density municipal capacity proxy; not an Indigenous-population or route classifier |

**Interpretation rule:** the low/medium/high labels identify stress intensity only. They are not confidence intervals, likelihoods or forecasts. They are not inferred from the 62/14/24 citizen-priority shares. All are tagged `not_calibrated`.

### Supported vs. not yet modeled

The engine can quantify current supply, workforce FTE, physical-capacity, equipment, general-demand and digital-capacity effects. It cannot yet simulate appointment calendars, opening-hour time slots, arrival queues, waiting-time distributions, psychologist-specific staffing, diagnosis-specific disease burden, Indigenous population allocation, prehospital dispatch, patient travel times, referral completion or hospital catchment networks. In the scenarios that touch these concepts, the current model applies only a clearly labelled capacity-equivalent proxy and emits the missing inputs required for real calibration.

The lower-density municipal proxy selects six nodes by EIC 2025 population density (private-dwelling population divided by municipal surface area). It does **not** infer Indigenous identity or the presence/absence of Indigenous communities. No ethnicity field or person-level data are created.

### Reproducible execution

```bash
npm run simulation:government:citizen-demand-stress -- --years=5 --replications=100 --seed=20270102 --out=artifacts/medflow-citizen-demand-stress
```

Optional `--profiles=` accepts comma-separated profile IDs:
`delayed_access_and_limited_hours`,
`medicine_and_supply_availability`,
`workforce_and_psychological_care_capacity`,
`hospital_infrastructure_and_territorial_coverage`,
`chronic_disability_mental_health_and_emergency_pressure`,
`primary_care_equity_and_prehospital_referral`.

Outputs:
- `citizen-demand-stress-study.json`: aggregated metrics for each case and year, first-breach summary, proxy mappings and limitations.
- `stress-case-catalog.json`: full parameter bands and evidence mapping.
- `annual-stress-results.csv`: supply, stockout, utilization, capacity gap, equipment, workforce and digital metrics by case/year, including absolute and relative changes against the synthetic reference baseline.
- `municipal-capacity-stress.csv`: per-case, per-year, per-municipality and per-resource demand, capacity, equipment factor, utilization, gap and risk status. This retains territorial effects that can disappear in a state-level maximum or total.
- `stress-summary.csv`: end-of-horizon comparison, deltas versus the synthetic reference and first-breach indicators.
- `reproduction-manifest.json`: seed, replications, configuration/case hashes, output hashes and source commit.

Each case restarts the simulator with the same master seed and replication count, holding the seed schedule constant. Draw-by-draw alignment is not guaranteed when configuration-dependent branches change stochastic call paths. Treat deltas as conditional synthetic sensitivity comparisons, not paired common-random-number estimates or causal effects. This does not remove model uncertainty or calibrate the stress bands.



### Citizen demand and experience
- Ingest the detailed PED topic tables and any municipal consultation outputs, where published.
- Review CONAMED open-data fields and coverage before use. CONAMED inconformities are a quality/experience signal and must not be merged into encounter counts or assumed to represent complaints from Querétaro.
- Seek state and institutional channels for complaints, requests, referral barriers, missed appointments and community-health requests. Deduplicate and classify them by issue, municipality, population group and time period only when the source supports those fields.

### Service utilization and epidemiology
- Obtain exact SINBA/DGIS exports and dictionaries for egresos, urgencias, morbidity, services delivered, deaths and resource census.
- Reconcile institutional universe, CLUES, service definition, year, age, sex, diagnostic coding, denominators and preliminary/definitive status before comparing periods. In particular, institutional changes around IMSS-Bienestar must not be treated as a continuous homogeneous series without validation.
- Keep utilization, epidemiological need and unmet-access indicators as different model inputs.



### SINBA / DGIS source acquisition and calibration gates

The current official source pages expose four useful cubes/snapshots for the 2025–2026 service-demand pathway:

| Product | Published period / cutoff | Published label | MEDFLOW evidence treatment |
|---|---|---|---|
| [SINBA Egresos hospitalarios 2025](https://sinba.salud.gob.mx/cuboEGRESOS/egresos2025) | 2025; cut and publication 2026-04-01 | Page says DEFINITIVA; its note says PRELIMINARY pending federative-entity validation | Retain both statements; analytic status remains preliminary until the explicit validation caveat is cleared. |
| [SINBA Urgencias 2025](https://sinba.salud.gob.mx/cuboURGENCIAS/urgencias2025) | 2025; cut and publication 2026-04-01 | Page says DEFINITIVA; its note says PRELIMINARY pending federative-entity validation | Same treatment; urgent visits are not unique patients, admissions or bed-days. |
| [SIS consolidated by medical unit 2025](https://sinba.salud.gob.mx/cuboSIS/Plataforma_Consolidado_2025) | 2025; cut 2026-12-15; published December 2026 | PRELIMINAR | Monthly service observations; require exact variable dictionary and institution universe. |
| [SIS consolidated by medical unit 2026](https://sinba.salud.gob.mx/cuboSIS/Plataforma_Consolidado_2026) | 2026 year-to-date; cut 2026-12-15; published December 2026 | PRELIMINAR | Near-current but incomplete-year signal; never compare it as a full-year total with 2025. |

The [SINBA dynamic-cube landing page](https://sinba.salud.gob.mx/CubosDinamicos) further distinguishes hospital-discharge products: it describes SSA reporting through 2023 as definitive, OPD IMSS-Bienestar discharges from 2024 through 2025 as definitive, and sector-wide institutional morbidity for 2025–2026 as preliminary. That portal-level description does not erase the Egresos 2025 cube page's own explicit note that its displayed DEFINITIVA release remains under federative-entity validation. These are distinct products and institutional slices, not one homogeneous dataset. Keep the contradictory cube header/caveat visible and require a hashed, slice-specific validation record before classifying a 2025 Egresos or Urgencias slice as definitive. The exact Urgencias page itself has the same DEFINITIVA header plus preliminary validation note; do not infer an urgent-care slice status from the Egresos overview.

SINBA's own [dynamic-cube documentation](https://sinba.salud.gob.mx/CubosDinamicos) describes SIS service records as monthly and warns that specific program measures are **not additive across months** (including active family-planning users, nutrition-control cohorts, breastfeeding, people in treatment/control for diabetes, hypertension, obesity and dyslipidemia, selected infectious-disease control cohorts, Indigenous health program registers and traditional midwives). For these variables, use the last month in the selected reporting interval (December for an annual summary), not the sum of monthly values. Classify each exact variable from its pinned descriptor before aggregation.

The [DGIS Resources in Health catalog](https://www.dgis.salud.gob.mx/contenidos/basesdedatos/da_recursos_gobmx.html) lists both the 2025 sector-wide ZIP and a separate 2025 SSA/IMSS-Bienestar ZIP. They are different institutional universes; never sum the two or assume they are disjoint. The DGIS page also describes a federalization transition: 10,417 “IMB”-prefix CLUES were generated for transferred establishments, with the same number of former state-health CLUES deactivated. That is a structural break, not 10,417 additional facilities. Do not match old/new keys by string similarity or facility name; a documented crosswalk and establishment-level validation are required before any longitudinal linkage.

#### Pre-ingestion qualification contract

New registry entries and `validateSinbaCubeEvidenceContract()` make the gate explicit. The contract requires:
- exact registered cube ID, source revision, period year, publication label and validation caveat;
- for Egresos/Urgen­cias, an exact product-slice definition, matching institutional universe, slice-level publication/validation state, official HTTPS evidence URL and SHA-256; a cube-wide DEFINITIVA label alone is insufficient;
- explicit institutional universe plus hashed evidence for that declaration;
- Querétaro state code 22, a declared geography level/code system and a verified facility-to-municipality crosswalk when unit-level geography needs municipal mapping;
- exact mapped dimension headers (including month for monthly SIS);
- exact variable code, documented unit and semantic type (additive flow, non-additive snapshot, or rate/ratio);
- a SHA-256 for the exported source file, the variable dictionary, descriptors and institutional-universe evidence.

Aggregation rules are deterministic: additive flows may sum only mutually exclusive detail rows with subtotal/total rows excluded; non-additive monthly measures select the latest month; rates/ratios must be recomputed from numerator and denominator. Unknown semantics fail closed. The function returns `MAPPING_CONTRACT_VALIDATED_NOT_IMPORTED`; it is a pre-ingestion qualification contract, not a parser, successful import, calibration or clinical writeback.

The current DGIS ZIP importer already requires exact workbook/sheet/header mappings and preserves sector-wide versus SSA/IMSS-Bienestar universes. For SINBA OWC cubes, an authorized operator must export the exact cube locally and preserve the variable dictionary/descriptors and original file. The automated import of SINBA cubes is intentionally not enabled until those exports and their exact structures are available. In this revision no SINBA cube file was downloaded or imported. Tests exercise the contract and synthetic fixtures only.

Recommended acquisition sequence:
1. Export and hash the exact official cube locally; retain the publication page, source revision, time cut, source file and descriptors together.
2. Inspect row count, headers, dimensions, year/month coverage, state/municipality/unit key semantics, institution labels and additive/subtotal rows.
3. Build an exact header/variable mapping and validate the pre-ingestion contract; keep one source product/institutional universe per dataset version.
4. Import to `RESEARCH_STAGING`, reconcile Querétaro geography and CLUES only through a versioned crosswalk, then run data-quality and completeness checks.
5. Back-test historical years against a held-out period only after data-status, coding, institutional universe and denominator continuity are verified.

### Supply, workforce and equipment
- Use official DGIS resources and authorized state aggregates to establish bed, workforce, equipment and service capacity denominators. CLUES identifies establishments but does not prove active capacity, staffing or functional status.
- Obtain authorized stock, receipts, supplier lead-time, procurement budget, payroll, shift coverage, maintenance and asset condition aggregates before claiming calibration.
- Until those inputs exist, report synthetic parameters as illustrative assumptions with ranges and sensitivity, never as Querétaro observed values.

### Validation
- Internal verification: schema, arithmetic, reproducibility and invariants.
- Face validation: structured review with Secretaría de Salud/SESEQ subject-matter owners.
- Cross-validation: compare like-for-like public aggregate indicators from other states without importing their system parameters.
- Historical back-testing: fit on prior years and evaluate against a held-out period, keeping source status and institutional definitions stable.
- Sensitivity: vary uncertain service rates, lead times, staff availability, referral friction, transport and budget separately; identify which observations would most reduce uncertainty.

## 5. Comparator limitations and source register

| Evidence ID | Source | Applied use | Boundary |
|---|---|---|---|
| QRO-PED-01 | [Plan Estatal de Desarrollo Querétaro 2021–2027](https://implanqueretaro.gob.mx/ciet/PDFs/normateca/desarrollo/Plan-Estatal-de-Desarrollo-2021-2027.pdf) | Citizen priorities, municipal service proposals, ages 12–29 addiction-prevention focus | Consultation priorities, not utilization |
| INEGI-EIC-QRO-2025 | [Querétaro EIC 2025 results](https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/ei/EIC2025-def_QRO.pdf) | Target population frame, demographics | Residents in occupied private dwellings; collective-dwelling remainder separate |
| INEGI-EIC-2025-GEO | [EIC 2025 entity results and tabulations](https://www.inegi.org.mx/programas/eic/2025/default.html) | State population and annual growth comparator frame | State-level, not facility-level |
| INEGI-CONEVAL-ACCESS-2024 | [Pobreza Multidimensional 2024 results](https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2025/pm/pm2025_RR_08.pdf) | State access-deprivation context | Not service utilization or quality |
| SLP-PED-2021-2027 | [Plan Estatal de Desarrollo San Luis Potosí 2021–2027](https://slp.gob.mx/secult/pdf/220408-PED-2021-2027-Completo.pdf) | Regionalization, staffing by region and telemedicine stress dimensions | Policy direction, not proof of delivered capacity |
| EDOMEX-PS-2024-2029 | Estado de México sectoral planning instrument 2024–2029 | Installed capacity vs population-demand planning and coverage gaps | Planning approach, not validation of modeled queues |

**Critical evidence gap:** there is no authorized Querétaro hospital-level dataset in this package. It is a stronger public-evidence synthetic prototype and a transparent list of what is still needed for institutional calibration; it is not an operational forecast or a substitute for a SESEQ data-validation exercise.


### Interpreting the synthetic reference baseline

The unmodified synthetic reference configuration can itself produce supply shortages, workforce gaps or near-capacity utilization because its fixture parameters are exploratory. Those values are not evidence that Querétaro hospitals currently have those deficits. The study therefore reports both the raw reference and stress-case metrics, plus deltas against the reference for each year. The municipal CSV is required to inspect targeted low-density node effects; the statewide maximum alone may not move when a stress affects nodes that do not contain the most constrained resource.

The CI artifact uses 100 replications per case to provide a more stable Monte Carlo sensitivity summary than the earlier smoke run. Even with 100 replications, the outputs remain conditional on synthetic inputs; percentiles are not calibrated forecast probabilities or confidence intervals.
