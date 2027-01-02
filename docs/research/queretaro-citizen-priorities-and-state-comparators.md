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

## 4. Calibration pathway

### Citizen demand and experience
- Ingest the detailed PED topic tables and any municipal consultation outputs, where published.
- Review CONAMED open-data fields and coverage before use. CONAMED inconformities are a quality/experience signal and must not be merged into encounter counts or assumed to represent complaints from Querétaro.
- Seek state and institutional channels for complaints, requests, referral barriers, missed appointments and community-health requests. Deduplicate and classify them by issue, municipality, population group and time period only when the source supports those fields.

### Service utilization and epidemiology
- Obtain exact SINBA/DGIS exports and dictionaries for egresos, urgencias, morbidity, services delivered, deaths and resource census.
- Reconcile institutional universe, CLUES, service definition, year, age, sex, diagnostic coding, denominators and preliminary/definitive status before comparing periods. In particular, institutional changes around IMSS-Bienestar must not be treated as a continuous homogeneous series without validation.
- Keep utilization, epidemiological need and unmet-access indicators as different model inputs.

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
