# MEDFLOW Strategic Hospital Supply and Capacity Simulation v0.1

**Status:** engineering research prototype; synthetic-only fixture; not commissioned for institutional planning.  
**Owner:** MEDFLOW Strategic Planning / Simulation bounded context.  
**Runtime:** Node.js built-ins; isolated under simulation/strategic/.  
**Related boundaries:** ADR-012 simulation-first validation, ADR-011 modular monolith, docs/engineering/capacity-and-delivery-guardrails.md, and the non-clinical requisition workflow.

## 1. Purpose

The simulator explores whether a declared hospital operating model can sustain future demand across three separate but linked domains:

1. **Hospital supply resilience:** replenishment, stock, pipeline, supplier reliability, delivery delay, price inflation and procurement budget.
2. **Physical service capacity:** demand/capacity ratios for configurable resources such as bed-days, operating-room time, sterilization cycles and laboratory throughput.
3. **MEDFLOW digital capacity:** annual record creation, cumulative storage, peak write demand and concurrent-user pressure.

It is a planning and stress-testing laboratory. It does not issue requisitions, approve purchases, reserve or transfer stock, execute procurement, change budget, assign staff, modify clinical records, or make clinical decisions.

## 2. Why this is not the existing requisition workflow

The current operations.supply-requisition bounded workflow captures and authorizes a request. Its documented boundary explicitly excludes stock ledger, purchase orders, vendor orders, receipt, stock transfer and invoice payment.

This simulator therefore owns a different concern: **what-if analysis over a synthetic or explicitly sourced parameter set**. It does not widen the requisition category allowlist or treat an approved request as proof that inventory exists.

The initial simulator includes general hospital supplies, not a medication-centered pharmacy model:

- medical consumables;
- PPE and biosecurity;
- laboratory consumables;
- cleaning and sanitation;
- linen and laundry;
- food service;
- medical gases;
- utilities;
- maintenance spares;
- equipment assets; and
- IT/digital supplies.

Medication dispensing, controlled products, blood products, implants and device-specific clinical controls are excluded from v0.1.

## 3. Model structure

### 3.1 Demand drivers

For a scenario and year offset t, the engine calculates a combined annual service-demand rate from population growth, aging-related demand pressure, epidemiological demand growth and policy adjustment. A selected scenario may add further pressure.

demandFactor(t) = (1 + combinedAnnualDemandGrowth)^t

For each supply or physical-capacity resource, demand is scaled by its declared elasticity:

resourceDemand(t) = baselineDemand × demandFactor(t)^demandElasticity

Population is projected separately from service demand:

population(t) = baselinePopulation × (1 + populationGrowth + scenarioPopulationDelta)^t

These are declared scenario assumptions. The model does not infer a causal epidemiological forecast from population growth alone.

### 3.2 Monthly supply replenishment

The inventory abstraction maintains on-hand units and in-transit orders for each item. Each simulated month:

1. due orders are received, delayed or failed according to the declared lead time and supplier reliability;
2. stochastic demand is sampled using the item demand-volatility parameter;
3. fulfilled and unfulfilled quantities are recorded;
4. inventory position is calculated as on-hand plus open pipeline quantity;
5. a replenishment order is proposed when inventory position is at or below the reorder point;
6. storage headroom and the remaining monthly procurement budget constrain the order quantity.

Items are ordered in declared criticality order (critical, essential, routine) to make budget allocation deterministic and explicit. Every replication has a distinct deterministic pseudo-random seed.

The model records total demand, fulfilled units, shortage units, fill rate, months with stockout, critical stockout months, on-hand inventory, procurement spend, constrained orders and failed deliveries.

### 3.3 Physical capacity

A configurable resource has baseline monthly capacity and baseline demand. The engine projects demand and capacity independently, then computes:

utilization = projectedDemand / projectedCapacity

A warning flag is emitted when the p95 utilization reaches the resource-specific warning threshold. A ratio of 1.0 or greater is labeled capacity_exceeded.

The initial implementation is a resource pressure model. It is not a patient-flow DES, a validated staffing roster, a bed-allocation engine, or a hospital layout model.

### 3.4 MEDFLOW digital capacity

The digital model projects each record domain separately, including clinical documents, encounter events, audit events, interoperability events, supply events and media metadata.

It reports:

- annual and cumulative records;
- annual and cumulative estimated storage;
- storage capacity and utilization;
- peak writes per second and modeled write capacity;
- peak concurrent users and modeled concurrent-user capacity.

Storage utilization, write throughput utilization and concurrency utilization are independent pressure dimensions. A larger storage volume does not imply that database writes or concurrent requests are adequately provisioned.

The engine does not claim to measure PostgreSQL throughput. Actual technical limits require benchmarks against a declared dataset, query mix, hardware profile, concurrency, retention policy and recovery target.

## 4. Scenarios

The scenario library currently contains:

| Scenario | Additional assumptions |
|---|---|
| baseline | Declared assumptions continue |
| demographic_pressure | Additional population and aging-related demand growth |
| epidemiological_pressure | Additional service-demand growth |
| budget_squeeze | Lower procurement budget, slower budget growth and additional inflation |
| supplier_disruption | Higher disruption probability, longer delivery delay and lower supplier reliability |
| resilience_investment | Larger reorder policy, additional physical capacity growth and digital capacity expansion |
| combined_stress | Concurrent demand, fiscal, inflation and supplier pressure |

Scenario deltas in code are experimental controls, not data-derived probabilities or a forecast for Querétaro. Before institutional use they must be reviewed, versioned and calibrated against authorized source data.

## 5. Uncertainty and reporting

runStrategicSimulation() executes independent replications and summarizes annual metrics using p05, p50, p95 and mean values. The output also provides the first year in which a declared warning threshold is reached for supply, physical capacity or digital capacity.

A p95 indicator is a planning signal under the model's input assumptions. It is not a confidence guarantee, an incident probability or evidence that an actual hospital will experience that outcome. Replication counts should increase when tail estimates drive decisions.

Reproducibility coordinates include model version, configuration version, configuration SHA-256, random seed, replication count, source commit and runtime version.

## 6. Evidence classifications

The model accepts the following source classifications:

- synthetic_only: all input values are generated or illustrative;
- public_data_baseline: values are imported from a documented public source and retain source provenance;
- site_calibrated: site-specific parameters are supported by an opaque calibration evidence reference.

institution_validated is rejected by the engine. Institutional validation is an external governance outcome and cannot be self-asserted by a configuration file. It requires independent model review, documented input lineage, back-testing, operational validation and written institutional acceptance.

The shipped fixture is synthetic_only. Its population, resource capacities, demand, budget, prices and digital workload values are illustrative and must not be represented as observed Querétaro hospital data.

## 7. Run and outputs

~~~bash
npm run simulation:strategic
npm run simulation:strategic -- --seed=20270101 --replications=100
npm run simulation:strategic -- --years=20 --scenarios=baseline,combined_stress,resilience_investment
npm run simulation:strategic -- --config=./path/to/scenario.json --out=./artifacts/strategic-run
~~~

The runner writes:

- projection.json — full annual scenario results and limitations;
- annual-metrics.csv — comparison-friendly annual metrics;
- reproduction-manifest.json — reproducibility and evidence classification.

The output directory defaults to simulation/strategic/output/. Output artifacts are generated, should not be committed as source fixtures, and must remain classified according to the input data.

## 8. Verification and validation boundaries

**Code verification in v0.2:** input validation, duplicate resource rejection, deterministic replay, annual projections, procurement budget constraints, workforce/paid-FTE projections, vacancies, attrition, absence, recruitment caps, separate payroll-budget pressure, scenario catalog coverage and first-risk-year behavior.

**Not yet completed:**

- conceptual review by hospital supply-chain, facilities, finance, workforce and clinical-operations specialists;
- data calibration using authorized site-level inventory and consumption histories;
- historical back-testing against demand, shortage and procurement outcomes;
- validation of shelf life, expiry, cold chain, minimum order quantities, pack sizes, substitutions, supplier tiers, transport routes, warehouse capacity and multi-echelon transfers;
- hospital roster validation, shifts, skill mix, contract type, leave, training, overtime and collective agreements;
- equipment-specific uptime, service/maintenance schedules, mean-time-to-repair, asset age and replacement planning;
- a full operating/capital budget model across payroll, procurement, utilities, maintenance and investment; payroll is currently modeled separately, while other non-procurement cost categories remain open;
- network-level patient transfer, referral substitution and service relocation;
- PostgreSQL growth benchmarks, load/soak tests and backup/restore drills on target hardware;
- institution-specific operating thresholds and acceptance.

Do not promote synthetic or public-data outputs to site_calibrated or institution_validated without the separate evidence and governance gates.

## 9. Next engineering increments

1. Add item pack sizes, minimum order quantities, shelf life, expiry, storage conditions and receiving capacity.
2. Add supplier and distribution network entities, multi-echelon inventory, transport lanes, supplier concentration and correlated disruption.
3. Add service-line demand cohorts and public demographic/epidemiological source adapters with data lineage.
4. Extend the synthetic workforce model to shift schedules, skill mix, contract types, training and overtime, then add equipment uptime/maintenance as a separate constraint.
5. Add non-payroll operating and capital budget allocation, investment lead times and scenario optimization.
6. Add benchmark-backed digital capacity profiles and workload traces, then connect them to MEDFLOW capacity guardrails without slowing core clinical transactions.

A future optimizer should compare interventions only after cost functions, feasibility constraints, evidence quality and decision ownership are explicit. Recommendations must remain human-reviewed and must not execute operational actions.

## 10. One-factor-at-a-time sensitivity analysis (v0.2)

The separate `simulation/strategic/sensitivity.js` module perturbs 19 declared parameters independently around the same validated configuration. For every selected scenario it runs a base case, a lower case and a higher case per parameter. The seed, replication count and scenario remain fixed across each comparison. This makes the result reproducible and helps reduce Monte Carlo noise; it does not make the parameter deltas empirical estimates.

| Parameter | Low/high perturbation around the configured value |
|---|---:|
| Annual population growth | ±0.5 percentage points |
| Annual aging-related demand growth | ±0.3 percentage points |
| Annual epidemiological demand growth | ±0.5 percentage points |
| Annual policy demand adjustment | ±0.3 percentage points |
| Annual procurement-budget growth | ±1.0 percentage point |
| Annual procurement price inflation | ±1.0 percentage point |
| Initial procurement-budget envelope | ±10% |
| Mean supplier delivery reliability | ±5 percentage points |
| Mean supplier lead time | ±0.5 months |
| Mean monthly supply-demand volatility | ±5 percentage points |
| Mean physical-capacity growth | ±0.5 percentage points |
| Mean digital record-domain growth | ±2 percentage points |
| Annual peak-write demand growth | ±3 percentage points |
| Annual payroll-budget growth | ±1.0 percentage point |
| Annual wage inflation | ±1.0 percentage point |
| Initial payroll-budget envelope | ±10% |
| Mean annual staff attrition | ±1.0 percentage point |
| Mean monthly staff absence | ±1.0 percentage point |
| Mean annual hiring capacity | ±10% |

For each checkpoint (5, 10, 15 and 20 years from the selected base year, where included in the configured horizon), the analysis reports 19 metrics covering population, critical-item fill and stockout risk, procurement spend and budget utilization, physical-resource saturation, digital storage/write/concurrency saturation, risk flags, available workforce, staffing gap and utilization, funded-position vacancy rate, payroll cost and payroll-budget utilization, and staffing roles at warning threshold.

The tornado ranking sorts parameters by the absolute difference between their high and low cases for each metric/checkpoint. A large range means the selected model output is sensitive to that input under the chosen configuration; it does not establish causality or the probability of either outcome. This method does not measure interactions between simultaneous changes. The existing combined-stress scenario remains a separate joint-stress test.

Run the Querétaro analysis:

~~~bash
npm run simulation:government:sensitivity -- --years=21 --seed=20270101 --replications=30 --scenarios=baseline,combined_stress --out=./artifacts/queretaro-sensitivity
~~~

The runner writes `sensitivity-analysis.json`, `sensitivity-tornado.csv` and `reproduction-manifest.json`. The manifest records the input configuration SHA-256, exact perturbation analysis version, scenario IDs, seed, replication count, checkpoint offsets, output hashes and evidence boundary. The default replication count is 10 for an initial run; use a higher count before interpreting tail metrics in a formal presentation.

All perturbation widths are exploratory scenario controls. They are not confidence intervals, official government assumptions, empirical supplier distributions, CONAPO projections, staffing distributions or calibrated institutional parameters. The output retains the input evidence classification and never asserts institutional validation or authorizes a procurement, clinical-Core or budget write.

## 11. Synthetic workforce capacity and payroll model (v0.2)

The engine now models a separate workforce domain. Each declared role group contains funded FTE, filled FTE, baseline staffing demand, annual hiring capacity, annual attrition and its standard deviation, monthly absence and its standard deviation, planned funded-position growth, hiring-capacity growth, demand elasticity, monthly salary and a warning utilization threshold.

For each year and replication the model samples attrition and absence, subtracts separations, caps recruitment at the declared annual hiring capacity, estimates average filled FTE during the year, converts it to available FTE after absence, scales service-related staffing demand and computes vacancies, staffing gaps, utilization and payroll cost. Payroll cost is compared with a separate payroll envelope and wage/budget growth assumptions; it is not added to procurement spend. Payroll pressure is reported as a risk signal and does not automatically reduce staffing, change contracts or authorize hiring actions.

The Querétaro builder distributes the synthetic role groups across the 18 municipal planning nodes using each municipality's EIC 2025 private-dwelling population share. The runner exports `workforce-capacity.csv` by scenario, year, municipality and role group, alongside the annual dashboard, physical-capacity and population files.

**Evidence boundary:** all role counts, funded/filled/demand FTE, recruitment limits, attrition, absence, salaries and payroll budgets are synthetic assumptions. They are not DGIS workforce observations, IMSS-Bienestar rosters, active staffing records, funded vacancies, shift rosters or observed institutional payroll. The current model does not yet represent named staff, skill credentials, shift coverage, leave calendars, training, overtime, labor agreements, individual contracts or facility-level staffing. It also does not impose a hard payroll budget constraint on recruitment; it reports the budget pressure separately for review.

The remaining validation sequence is to acquire and legally review official workforce aggregates, map definitions and reference periods, calibrate municipal and facility-level staffing models with authorized data, then validate service-specific skill mix and shift coverage with the institution before promoting any result beyond `public_data_seeded_synthetic`.

