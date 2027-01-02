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

**Code verification in v0.4:** input validation, duplicate resource rejection, deterministic replay, annual projections, procurement and payroll budget separation, workforce FTE/vacancy/attrition/absence/recruitment, equipment availability, maintenance budget coverage, age-related failure pressure, downtime, delayed replacement pipeline, equipment-linked physical-capacity factors and first-risk-year behavior.

**Not yet completed:**

- conceptual review by hospital supply-chain, facilities, finance, workforce and clinical-operations specialists;
- data calibration using authorized site-level inventory and consumption histories;
- historical back-testing against demand, shortage and procurement outcomes;
- validation of shelf life, expiry, cold chain, minimum order quantities, pack sizes, substitutions, supplier tiers, transport routes, warehouse capacity and multi-echelon transfers;
- hospital roster validation, shifts, skill mix, contract type, leave, training, overtime and collective agreements;
- site calibration of equipment uptime, maintenance schedules, mean-time-to-repair, asset age and replacement planning; the current model is only an annualized synthetic fleet abstraction;
- a full operating/capital budget model across payroll, procurement, utilities, maintenance and investment; payroll is currently modeled separately, while other non-procurement cost categories remain open;
- network-level patient transfer, referral substitution and service relocation;
- PostgreSQL growth benchmarks, load/soak tests and backup/restore drills on target hardware;
- institution-specific operating thresholds and acceptance.

Do not promote synthetic or public-data outputs to site_calibrated or institution_validated without the separate evidence and governance gates.

## 9. Next engineering increments

1. Add item pack sizes, minimum order quantities, shelf life, expiry, storage conditions, receiving capacity and verified maintenance-spare dependencies.
2. Add supplier and distribution network entities, multi-echelon inventory, transport lanes, supplier concentration and correlated disruption.
3. Add service-line demand cohorts and public demographic/epidemiological source adapters with data lineage.
4. Extend the synthetic workforce model to shift schedules, skill mix, contract types, training and overtime.
5. Calibrate equipment fleet/maintenance assumptions against an authorized asset register, work orders, uptime logs, vendor SLAs and repair histories; then add serial-level age cohorts, critical spare dependencies, preventive-maintenance calendars and asset replacement optimization.
6. Add non-payroll operating and capital budget allocation, investment lead times and scenario optimization.
7. Add benchmark-backed digital capacity profiles and workload traces, then connect them to MEDFLOW capacity guardrails without slowing core clinical transactions.

A future optimizer should compare interventions only after cost functions, feasibility constraints, evidence quality and decision ownership are explicit. Recommendations must remain human-reviewed and must not execute operational actions.

## 10. One-factor-at-a-time sensitivity analysis (v0.4)

The separate `simulation/strategic/sensitivity.js` module perturbs 32 declared parameters independently around the same validated configuration. For every selected scenario it runs a base case, a lower case and a higher case per parameter. The seed, replication count and scenario remain fixed across each comparison. This makes the result reproducible and helps reduce Monte Carlo noise; it does not make the parameter deltas empirical estimates.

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
| Annual maintenance-budget growth | ±1.0 percentage point |
| Annual capital-replacement-budget growth | ±1.0 percentage point |
| Initial maintenance-budget envelope | ±10% |
| Initial capital-replacement-budget envelope | ±10% |
| Mean annual equipment failures per asset | ±10% relative |
| Mean repair time | ±0.5 days |
| Preventive-maintenance days per asset/year | ±1 day |
| Annual fleet renewal rate | ±1 percentage point |
| Mean useful equipment life | ±1 year |
| Mean maintenance-spare supplier reliability | ±5 percentage points |
| Mean initial maintenance-spare inventory | ±10% |
| Mean maintenance-spare replenishment lead time | ±0.5 months |
| Spare units required per corrective repair | +0.1 units |

For each checkpoint (5, 10, 15 and 20 years from the selected base year, where included in the configured horizon), the analysis reports 32 metrics covering population, critical-item fill and stockout risk, procurement spend and budget utilization, physical-resource saturation, digital storage/write/concurrency saturation, risk flags, available workforce, staffing gap and utilization, funded-position vacancy rate, payroll cost and payroll-budget utilization, staffing roles at warning threshold, weighted equipment availability, failure events, corrective downtime, maintenance-budget utilization and backlog, capital replacement-budget utilization, asset-equivalent replacement backlog, equipment groups below availability target and maximum mean equipment age.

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

## 12. Synthetic equipment uptime, maintenance, replacement and spare-parts model (v0.4)

The engine models equipment as asset groups linked to a declared physical-capacity resource. The synthetic reference configuration includes four groups: mechanical bed/patient-support systems, operating-room anesthesia/support systems, laboratory analyzers and sterilization/reprocessing systems. Each group declares installed asset-equivalents, mean fleet age, useful life, annual failures per asset, age-related failure multiplier, mean time to repair, planned-maintenance days per asset-year, annual renewal rate, replacement lead time, replacement unit cost, annual maintenance cost, capacity dependency weight and availability warning threshold.

For each simulated year and replication the engine:
1. advances the aggregate fleet age and processes replacement orders whose lead-time bucket has elapsed;
2. accrues the annual renewal target, carries replacement backlog and places new orders subject to the separate capital-replacement budget;
3. allocates the maintenance budget in declared priority order, computes preventive-maintenance coverage and records the unfunded maintenance backlog;
4. samples annual failures, estimates corrective downtime from failure count × mean repair time, and combines this with funded preventive-maintenance downtime;
5. estimates asset availability and effective available asset-equivalents; and
6. reduces only the linked physical-resource capacity by the configured equipment dependency weight and unavailable share.

The model reports annual failure events, mean fleet age, planned and corrective downtime, availability p05/p50, effective assets, maintenance cost required/spend/coverage/backlog, replacement orders/deliveries/pending/backlog and capital replacement spend/budget utilization. The Querétaro runner adds `equipment-condition.csv`, with municipality, economic region, equipment group, linked capacity resource, availability, failure, downtime, maintenance, spare-part fill and replacement metrics. `municipal-capacity.csv` also reports the equipment availability factor used to scale each resource's usable capacity.

**Shared spare inventory coupling (v0.4):** each asset group may declare one or more required spare supply codes and average units consumed per preventive-maintenance event or corrective repair. The model adds these expected requirements to each month’s demand for the matching item in the existing supply catalog. The spare demand is fulfilled from the same on-hand stock, supplier pipeline, reorder process and procurement budget as other hospital supplies; it does not create a second warehouse or double-count stock. The annual item-level share of spare demand fulfilled then constrains preventive-maintenance completion and corrective repair. Missing repair parts add the configured spare-shortage delay to mean repair downtime; missing preventive parts leave a corresponding share of preventive work incomplete. The model reports spare demand/fulfillment, preventive and corrective spare availability, delayed repairs and maintenance-spare risk flags. Querétaro equipment groups reference the corresponding municipality-specific spare item codes.

This coupling is an annual planning approximation: expected spare demand uses the declared baseline annual failure rate and is distributed across months. It is not an exact work-order bill of materials, serial-level part consumption, repair-event schedule or real-time stock reservation. A future increment must support multi-part repair kits, pack sizes, critical stock policies, equipment-specific bills of materials, correlated supplier disruption and actual maintenance work orders.

**Budget separation:** equipment maintenance services and capital replacement have dedicated envelopes, growth rates and outputs. Spare-part purchases remain procurement spend in the shared supply inventory and therefore compete under the procurement budget; they are not charged a second time to the maintenance-service budget. An optional `economy.annualMaintenanceSpareProcurementBudgetMxn` can ring-fence a sub-envelope for maintenance-spare items. When configured, the spare and general pools together equal (and never exceed) the total annual procurement budget; maintenance-spare items cannot silently borrow the general pool, nor can general items borrow the spare earmark. When the optional field is absent, legacy shared-pool behaviour is preserved. The earmark scales with the procurement budget's annual growth and scenario multiplier. None of these envelopes is implicitly cut by the procurement `budget_squeeze` scenario. The procurement budget, workforce payroll budget, equipment maintenance-service budget and capital replacement budget remain distinct fiscal dimensions.

**Evidence boundary:** all asset counts, ages, useful lives, failures, repair times, maintenance coverage, replacement rates, lead times and budgets in the reference fixture are synthetic planning controls. Querétaro node counts are fractional asset-equivalents scaled by municipal EIC 2025 private-dwelling population. These are not real equipment inventory counts, CLUES asset registers, service contracts, maintenance work orders, uptime logs, vendor service-level agreements or audited budgets. The model has no serial-level asset cohorts, parts-level dependency network, work-order queue, shift-level downtime, component condition monitoring, repair vendor assignment or exact procurement contract. Annualized replacement buckets are deliberately coarse.

The model does not initiate preventive maintenance, repair requests, replacement purchases or asset write-offs. It only reports scenario pressure. Before institutional use, calibrate against a legally authorized equipment register, asset acquisition dates, uptime/service history, work orders, repair and preventive-maintenance records, vendor SLAs, critical spare consumption and approved capital/maintenance budgets. Validate equipment-to-service capacity weights with engineering and clinical operations.

## 13. Maintenance work-order planning layer (v0.1)

The new `simulation/strategic/maintenance-work-orders.js` derives a reproducible planning calendar from annual equipment, spare-fill and workforce projections. It creates two planning batch types for each equipment group and year:

- **Preventive batches:** expected asset-equivalent tasks placed in declared calendar windows (the synthetic reference uses quarterly windows).
- **Corrective batches:** expected failure-related repair work distributed uniformly across months because the equipment engine reports annual failure distributions, not dated failure events.

Each batch includes new and carryover work-order equivalents, work blocked by maintenance-budget or spare-part availability, required technician hours, projected technician capacity, completed equivalents, remaining queue, priority, technician role and evidence classification. Annual technician capacity is derived from projected available FTE multiplied by the role's annual productive-hours assumption. Within each role, the planner allocates annual capacity by priority and places corrective work before preventive work at equal priority. Uncompleted technician-constrained equivalents carry into the next planning year.

The Querétaro laboratory exports `maintenance-work-orders.csv`, `maintenance-work-order-calendar.csv` and `maintenance-work-order-summary.csv`. Municipal equipment groups reference a municipality-prefixed synthetic biomedical-maintenance-technician planning role.

**Important model boundary:** this v0.1 layer is a post-simulation planning calculation. Its technician queue/backlog does not feed back into equipment uptime in this version; monthly corrective due dates are uniformly distributed assumptions. It does not create records in MEDFLOW's operational `operations.maintenance_requests` domain, assign a real person, dispatch a vendor or close a task with evidence. Output rows are fractional asset-equivalent planning batches, not actual CMMS work orders or maintenance instructions.

### 14. Ring-fenced maintenance-spare procurement sub-envelope (v0.1)

The supply engine supports an optional maintenance-spare procurement earmark. It is a *sub-envelope* inside `annualProcurementBudgetMxn`, not a fifth budget added on top. The general pool receives total procurement budget minus the earmark. Each monthly replenishment consumes only its corresponding pool when the earmark is explicitly configured. If the field is absent, the engine preserves legacy shared-pool behavior. The earmark uses the same annual budget growth and scenario multipliers as total procurement, and validation rejects an earmark greater than the total annual procurement budget.

This enables scenario analysis to distinguish “there is enough aggregate purchasing power” from “the procurement policy actually reserves money for critical maintenance parts”. Spare parts continue to use the same inventory, supplier pipeline, delivery retries, storage limits and item-level stock; the earmark does not create duplicate stock or charge the purchase again to maintenance services.



## 15. Discrete incremental-budget allocation optimizer (v0.1)

The new `simulation/strategic/budget-optimizer.js` evaluates a fixed additional annual budget across three interventions: maintenance-service funding, capital replacement and a ring-fenced maintenance-spare procurement sub-envelope. A finite simplex grid is enumerated at a declared step size (0.25 produces 15 portfolios; 0.50 produces 6). Every candidate receives the same seed, replication count, scenario set and checkpoint years.

The score is a weighted stress index: equipment-availability shortfall (30%), preventive-spare shortfall (15%), corrective-spare shortfall (20%), maintenance backlog relative to required maintenance (15%), replacement backlog relative to installed asset-equivalents (10%) and corrective downtime relative to annual installed asset-days (10%). Candidates are ranked by worst-case score over selected scenario/checkpoint combinations, then mean score, followed by a stable candidate-ID tie-break. The score consumes p05 availability/spare rates and p95 backlogs/downtime.

The optimizer conserves the incremental annual envelope to the cent. A maintenance-spare increment raises total procurement budget and its ring-fenced sub-envelope by the same amount, leaving the general procurement pool unchanged. The other two interventions raise their respective service-maintenance and capital-replacement budgets. Payroll assumptions are not changed.

Run a reproducible analysis:

~~~bash
npm run simulation:government:budget-optimize -- --budget=25000000 --years=21 --seed=20270101 --replications=3 --step=0.25 --scenarios=supplier_disruption,combined_stress --out=./artifacts/queretaro-budget-optimization
~~~

The runner writes `budget-optimization.json`, `budget-allocation-ranking.csv` and `reproduction-manifest.json` with input and output hashes. The budget is nominal MXN per year; the parameter is not an inflation-adjusted present value or a multi-year appropriation model.

**Decision boundary:** this finite grid is not a global optimum, causal estimate, official budget recommendation or validated economic utility function. Score weights require review by public-finance, hospital engineering, procurement and clinical-operations specialists. Querétaro capacities, equipment, supplies, workforce and budget profiles remain public-data-seeded synthetic assumptions. No purchases, work orders, payroll changes or operational database writes are made.


## 16. Inventory lots, FEFO, purchasing units and receiving throughput (v0.1)

The monthly supply engine now maintains internal inventory lots rather than treating every on-hand unit as interchangeable. Each lot has a quantity, receipt month and expiry month. Issues consume in **FEFO** order (first-expiry, first-out); expired quantities are removed before that month's demand is served. Annual and item-level results report expired units, received units, ordered units, peak monthly receipts and delivery-deferred unit-months.

Perishable items declare `shelfLifeMonths`, `initialStockRemainingShelfLifeMonths` and `remainingShelfLifeOnReceiptMonths`. All three are required together. The initial stock receives its declared remaining shelf life from simulation month zero; newly received lots receive the declared remaining shelf life from the actual receipt month. A partially received shipment retains the expiry month established by its first receipt; the remaining balance does not receive a fresh shelf-life clock each time another portion is processed. If the balance expires before it can be received, it is counted as expired and discarded from the receiving queue. The receipt assumption is deterministic and synthetic; it is not inferred from a manufacture date or a real supplier batch label.

Optional `packageSizeUnits` and `minimumOrderQuantityUnits` constrain procurement to whole pack multiples. The MOQ must be a positive multiple of pack size and fit within modeled storage capacity. The engine rounds the requested quantity down to a pack multiple, raises it to the MOQ when needed, and suppresses a purchase when budget or storage cannot fund/hold at least one MOQ. Optional `maxReceivingUnitsPerMonth` limits monthly receipt throughput. A successful supplier delivery is marked delivered once; remaining quantities stay in the receiving queue and are not subjected to repeated supplier-reliability draws as the warehouse processes the balance. `deliveryDeferredUnitMonths` accumulates units awaiting receipt or storage space across months.

The Querétaro synthetic builder scales pack size, MOQ and receiving throughput into integer municipal-equivalent units for each hypothetical planning node. This is a modeling convenience for the municipal-node abstraction, not a real supplier case-pack contract. The annual government CSV now exposes expired stock, received units and delivery-deferred unit-months.

**Decision and data boundary:** shelf-life inputs, remaining life at receipt, package sizes, MOQs and receiving capacities in the synthetic reference are illustrative assumptions. This version does not model lot-level manufacture dates, heterogeneous supplier expiry labels, recall/quarantine events, temperature excursions, cold-chain monitoring, shared dock staffing, receiving shifts, warehouse zones, cross-facility transfers or central distribution. It does not generate real inventory movements, receiving records, purchase orders or accounting entries. Site calibration requires authorized item master data, batch/expiry histories, supplier agreements, pack specifications, warehouse receiving logs and expiry/write-off records.


## 17. Multilevel logistics network and supplier concentration (v0.1)

The new `simulation/strategic/logistics-network.js` estimates distribution constraints separately from the strategic inventory engine. It builds a conceptual state-level central distribution point, one hypothetical regional distribution node per administrative economic region, and one municipal service point for every planning municipality. It then models the two transport echelons: central-to-regional and regional-to-municipal service.

Each route carries a declared distance, average speed, transit-time allowance, vehicle count, trips per vehicle per month, payload in abstract logistics load units and monthly transport capacity. Regional hubs have a separate dispatch/throughput limit. Each supply category is assigned a synthetic load-unit conversion so mixed item units can be assessed together without pretending that unit counts are tonnes, cubic metres or pallets.

The model runs five independent logistics stress cases: baseline, dominant-supplier disruption, transport-capacity squeeze, a Sierra Gorda regional-hub outage, and combined logistics stress. Primary-route arrivals, regional-hub dispatch capacity and last-mile deliveries are accounted for as separate stages. A primary route may reach the hub while the hub's dispatch queue grows; the route CSV and regional-flow CSV report that hub queue explicitly rather than misclassifying it as municipal delivery. Category-level synthetic supplier mixes use a dominant supplier and two backup suppliers. The output includes supplier concentration HHI, supplier disruption exposure, route utilization and backlog, regional flow, municipal service level, item-level transport shortfall and weighted transit hours.

Run the Querétaro logistics lab:

~~~bash
npm run simulation:government:logistics -- --years=3 --replications=10 --seed=20270101 --scenarios=baseline,supplier_disruption,combined_stress --logistics-scenarios=baseline,dominant_supplier_disruption,transport_capacity_squeeze,regional_hub_outage,combined_logistics_stress --out=./artifacts/queretaro-logistics
~~~

The bundle includes `logistics-projection.json`, `logistics-annual-metrics.csv`, `logistics-routes.csv`, `logistics-regional-flows.csv`, `logistics-municipal-flows.csv`, `logistics-item-flows.csv`, `logistics-supplier-risk.csv` and a hash-based `reproduction-manifest.json`.

**Interpretation boundary:** the four Querétaro economic regions are administrative planning strata only; they are not established referral networks, health-service catchments or measured transport territories. Central/regional warehouse locations, route kilometres, speeds, fleet sizes, payloads, trip frequency, capacities, category load-unit factors, supplier identities/shares and backup recovery are synthetic controls, not observed facilities, road routes, vehicles or procurement market shares. The logistics calculation takes annual item-level p50 demand from the strategic engine and divides it evenly across twelve planning months. Version 0.1 reported transport availability without a regional inventory state. Version 0.2 adds a separate synthetic hub-buffer and same-SKU lateral-transfer overlay as specified in section 18; this overlay still does not mutate the strategic engine inventory or feed route shortfalls back into clinical capacity, supplier contracts or procurement. Route congestion, traffic, road closures, weather, driver shifts, fuel, cold chain, cross-docking inventory and vehicle breakdown events require separate evidence and validation. No purchase order, stock-transfer instruction, dispatch, delivery receipt or operational database write is performed.

Before presenting route distances or facility placement as institutional facts, replace the synthetic network with authorized facility coordinates, road-network-derived travel matrices, verified warehouse locations, vehicle registers, supplier contract data, dispatch logs, transport payload measurements and receiving/service-level records. Keep source provenance and evidence class per observation.

## 18. Regional inventory buffers and same-SKU lateral transfers (v0.2)

The logistics layer now carries a separate, monthly, regional-hub inventory state across the full projection horizon. It groups the Querétaro municipal supply-template codes into a normalized base SKU (the municipal prefix is removed), so a transfer is possible only when the same configured SKU exists at both regional hubs. It does not permit substitution between different products merely because they share a category.

The baseline policy is intentionally explicit and configurable in simulateRegionalInventoryYear: a 14-day synthetic opening buffer, a 7-day target buffer, and a maximum hub storage level equivalent to 60 days of current monthly demand. These are model controls, not WHO-prescribed defaults or observed Querétaro stock policies. The monthly replenishment quantity is constrained by the supplier, central throughput and primary-route availability ratios calculated by the logistics model. Regional hub dispatch capacity is allocated first to critical, then essential, then routine SKUs; within each priority tier the order is deterministic by normalized SKU. This tier order is a declared heuristic, not an optimized allocation policy.

After monthly demand is served, the model evaluates lateral-transfer candidates within the same echelon. A donor must have transferable stock above its target buffer; the recipient must have a projected deficit against its target buffer. A deterministic primal-simplex linear program then allocates same-SKU shipments jointly across candidate donor-recipient pairs, subject to donor stock, recipient deficit and shared directed-corridor capacity constraints. The declared surrogate objective weights criticality and shortage urgency while penalizing road distance, estimated transit time and toll burden normalized by corridor capacity. A dispatched transfer arrives one planning month later. Inventory is persisted between projected years and transfer shipments dispatched in the last month of one year remain in transit into the next year.

The regional inventory state is tracked in item units by SKU and region, while route, storage and mixed-category capacities remain in abstract logistics load units. The model uses FEFO consumption for lots with declared shelf life. It preserves the lot expiry month when stock is transferred; transfer does not restart or extend the expiry clock. A product with a declared shelf life is excluded from lateral transfers unless its supply master explicitly declares transferHandlingValidated: true, because the current synthetic reference does not carry validated temperature, humidity, hazardous-material, packaging or other handling compatibility data. Nonperishable SKUs may use the synthetic transfer corridors. Transfers received above a SKU's synthetic storage ceiling are reported as storage overflow rather than silently added to available stock.

The runner now emits two additional auditable files: logistics-regional-inventory.csv (monthly SKU-level opening stock, central receipts, incoming transfers, demand, deliveries, expiry, overflow and closing stock) and logistics-interregional-transfers.csv (SKU, donor and recipient region, dispatch month, estimated arrival, abstract corridor load and evidence type). Annual metrics expose regional transfer load, expired-buffer load and mean regional inventory load. All movement rows remain synthetic estimates. No stock-transfer order, pick list, dispatch, transport booking, warehouse movement, receiving receipt or operational database write is created.

**Methodological boundary.** This is a deterministic monthly linear program over candidate transfers generated from annual p50 demand divided evenly across twelve months. It is optimal only for the declared linear surrogate objective and constraints; the objective weights are technical utility units, not MXN, a validated health-economic utility or a global inventory-policy optimum. It is not a stochastic lot-level WMS, full multi-period inventory optimization, vehicle-routing problem or supplier-allocation MILP. It does not optimize buffer days, holding or expiry cost, monetary transfer cost, vehicle schedules, driver shifts, route disruption, cold chain, storage-zone compatibility, serial/lot traceability beyond the synthetic expiry clock, or hospital-level substitution rules. The synthetic stock pools only the same normalized template SKU between the administrative scenario regions; it does not assert that those regions form real health-system logistics territories. The underlying strategic engine inventory, FEFO lots, purchase orders, procurement budgets and receiving records remain unchanged by this overlay.

**Research and practice basis.** The structure follows the distinction between vertical multi-echelon flows and same-echelon lateral transfers described by Paterson et al. (2011), whose review separates proactive and reactive policies. The current rule is reactive and threshold-based, not an optimal policy. Sbai and Berrado (2023) demonstrate simulation-based selection of multi-echelon stock policies for a public-sector pharmaceutical distribution case and emphasize inventory allocation across echelons. WHO's quality-management toolkit identifies buffer and alert stock, stock records, expiry monitoring and storage conditions as relevant inventory controls; WHO TRS 1025 Annex 7 addresses good storage and distribution practices for medical products. Li et al. (2026) explicitly incorporate shelf life and transshipment in a two-echelon pharmaceutical model, which supports preserving expiry through a transfer rather than resetting it.

References:
- Paterson, C., Kiesmüller, G., Teunter, R., & Glazebrook, K. (2011). Inventory models with lateral transshipments: A review. European Journal of Operational Research, 210(2), 125–136. https://doi.org/10.1016/j.ejor.2010.05.048
- Sbai, N., & Berrado, A. (2023). Simulation-Based Approach for Multi-Echelon Inventory System Selection: Case of Distribution Systems. Processes, 11(3), 796. https://doi.org/10.3390/pr11030796
- World Health Organization. Pillar 3 — Procurement, supply chain and inventory management. https://www.who.int/tools/quality-management-system-for-non-laboratory-settings/pillar-3--procurement-supply-chain-and-inventory-management
- World Health Organization. (2020). Good storage and distribution practices for medical products. WHO Technical Report Series 1025, Annex 7. https://www.who.int/publications/m/item/trs-1025-annex-7/
- Li, S., Ouyang, R., Guo, L., Lan, H., Wang, T., & Gao, K. (2026). Joint Ordering Optimization for a Two-Echelon Pharmaceutical Supply Chain Considering Shelf Life and a Transshipment Mechanism. Mathematics, 14(2), 302. https://doi.org/10.3390/math14020302

## 19. INEGI Red Nacional de Caminos matrix and constrained redistribution optimization (v0.3)

The road-distance layer now has a provenance-checked public-network pathway through the INEGI SAKBÉ v3.1 routing API. The API provides destination search and destination-to-destination routes for three preferences: suggested/optimal, toll-preferred and toll-free. Its route response includes kilometres, estimated minutes, tolls, warning text and GeoJSON route geometry. The model's matrix builder requests the three alternatives, stores their source metadata and computes a SHA-256 digest over source metadata, resolved planning nodes and route rows. The model runner selects one preference with --road-route.

The matrix deliberately routes between **municipal-seat public geographic references**, not hospitals or warehouses. The state-level origin is the Santiago de Querétaro municipal-seat reference. Each regional hub proxy uses the municipal seat of the host municipality selected by the existing scenario builder; each municipal service point uses its municipal-seat reference. Where a regional hub and service-point proxy resolve to the same public municipal destination, the last-mile row is recorded as a zero-distance co-location of the planning anchors, not as a verified delivery trip. The central reference is not an assertion that a central distribution warehouse exists in that location. Fleet counts, vehicle payload, storage, central inbound capacity and regional hub throughput remain synthetic scenario assumptions even when road geometry and route distances are INEGI-derived.

The API requires a 36-character token. Register directly with INEGI and set it only in the process environment; never place the token in shell history, source files, artifacts or logs:

~~~bash
# Register for the SAKBÉ token via INEGI's token-registration page.
# In PowerShell, set the secret for this process/session without committing it:
$env:INEGI_SAKBE_TOKEN = "<token received from INEGI>"

npm run simulation:government:road-matrix -- --rnc-edition=2026 --vehicle=5 --route-preferences=suggested,toll_preferred,toll_free --out=./artifacts/queretaro-road-network-matrix.json
~~~

The route-matrix builder fails closed if the API's returned source metadata does not identify the requested RNC edition (default 2026), if destination search returns an ambiguous municipality-seat match, or if any route is missing. It does not silently fall back to straight-line distances or the synthetic route profile. INEGI documentation states that route time represents optimal continuous travel and excludes live traffic, weather, fuel stops and other operational delay. Reports using the API must credit INEGI/SAKBÉ as required by its use conditions.

Run the logistics projection against the versioned matrix:

~~~bash
npm run simulation:government:logistics -- --years=3 --replications=10 --seed=20270101 --logistics-scenarios=baseline,dominant_supplier_disruption,transport_capacity_squeeze,regional_hub_outage,combined_logistics_stress --road-matrix=./artifacts/queretaro-road-network-matrix.json --road-route=suggested --out=./artifacts/queretaro-logistics-rnc-2026
~~~

The runner copies the exact road matrix into the evidence bundle and includes the route preference, RNC edition, API source string, retrieval timestamp and matrix hash in reproduction-manifest.json. Route CSVs distinguish a public RNC-derived distance/time estimate from the modeled monthly flow, while interregional transfer rows preserve SKU/expiry and the route's selected data source. Toll-free and toll-preferred route alternatives remain in the matrix even if the projection selects only one alternative.

### Redistribution optimization model

The monthly transfer allocator now solves a linear program over feasible same-SKU transfers. Decision variables are item units transferred from one donor region to one recipient region. Constraints limit the total units taken from each donor SKU, cap each recipient SKU at its projected target-buffer deficit, and share the remaining capacity of each directed interregional corridor across all SKUs. Non-perishable eligibility and previously validated handling restrictions are evaluated before creating candidate variables; the lot extraction step preserves the expiry month.

The deterministic primal-simplex solver maximizes a declared surrogate objective: criticality and recipient urgency increase service benefit; distance, estimated travel time and normalized toll burden reduce transfer value. Defaults are recorded with each optimizer run: priority weights (critical=100, essential=50, routine=10), distance penalty 0.05 utility units per kilometre, transit penalty 0.2 utility units per hour, and toll penalty 10 utility units per MXN per route-load-unit. These values are not calibrated monetary costs; they are transparent scenario weights for comparing feasible transfers under scarce transport capacity. The solver reports objective value, decision variable count, constraint count and simplex iteration count per planning month. It does not convert the objective into pesos or claim global optimality beyond the defined linear surrogate.

The reproducible output bundle adds logistics-transfer-optimization.csv and road-network-matrix.json, and includes road-source and optimizer metadata in the projection and manifest. If no road matrix is supplied, the runner explicitly labels route distances as synthetic assumptions and writes a not_supplied road-matrix artifact.

**Road-data boundary:** municipal-seat destinations are public map references, not licensed facility coordinates. No coordinates or identities of health facilities, pharmacies, hospitals, regional stores or state warehouses are inferred. The RNC route matrix does not provide live traffic or prove actual delivery performance. The API's vehicle code is a routing profile only and does not establish the real fleet's weight, height, axle, cold-chain, hazardous-material or payload compliance. The network's synthetic fleet availability and load-unit capacity are not converted into real vehicle trips without those data. Route usage must follow INEGI attribution conditions.

References:
- Instituto Nacional de Estadística y Geografía (INEGI). Red Nacional de Caminos 2026. https://www.inegi.org.mx/programas/rnc/
- INEGI. API de Ruteo — SAKBÉ v3.1, developer guide and terms of use. https://www.inegi.org.mx/servicios/api-ruteo/
- Xu, Y., & Szmerekovsky, J. (2023). The impact of transshipment on an integrated platelet supply chain: A multi-stage stochastic programming approach. Computers & Industrial Engineering. https://doi.org/10.1016/j.cie.2023.108991

## 20. Comparative redistribution policy experiment (v0.3.1)

The logistics runner now evaluates multiple declared redistribution objectives against the same strategic simulation output, logistics scenarios, road-matrix artifact and seed. Each policy receives a fresh regional inventory state; no policy run inherits transfers or stock from another. This isolates the effect of the redistribution objective rather than confounding it with a different demand trajectory or opening inventory.

The default experiment contains four profiles:

| Policy | Objective profile |
|---|---|
| \`balanced_lp\` | Current reference weights: critical 100, essential 50, routine 10; distance 0.05, transit time 0.2 and normalized toll penalty 10. |
| \`priority_first\` | Critical 250, essential 80, routine 10; route penalties are deliberately weak. |
| \`route_efficiency\` | Current priority weights with stronger distance 0.2, transit time 0.6 and normalized toll penalty 20. |
| \`no_lateral_transfers\` | All objective weights are zero, producing a counterfactual without lateral redistribution. |

All profiles retain the same feasibility constraints: same normalized SKU, donor transferable surplus, recipient target-buffer deficit, shared directed-corridor capacity, one-month transfer lead time, lot-level FEFO extraction and the explicit perishable-handling gate. The profile changes the declared utility objective, not the underlying stock or safety rules.

Run the default four-policy experiment:

~~~powershell
npm run simulation:government:logistics -- --years=3 --replications=10 --seed=20270101 --logistics-scenarios=baseline,dominant_supplier_disruption,transport_capacity_squeeze,regional_hub_outage,combined_logistics_stress --road-matrix=./artifacts/queretaro-road-network-matrix.json --road-route=suggested --redistribution-policies=balanced_lp,priority_first,route_efficiency,no_lateral_transfers --out=./artifacts/queretaro-logistics-policy-comparison
~~~

The runner executes each profile independently and emits \`logistics-redistribution-policy-comparison.csv\`. Rows report the base and logistics scenarios, year, municipal service level, annual shortfall units, lateral-transfer load, expired-buffer load, mean regional inventory and weighted estimated transit time. The reproduction manifest records each profile's exact weights, the primary profile, the input matrix hash and a hash for the comparison output. The first listed profile supplies the primary projection and transfer detail files; the comparison CSV retains the outcomes for every requested profile.

**Interpretation rule:** compare service level, shortfall, expiry, inventory and transit metrics across profiles. Do not rank policies by raw \`redistribution_objective_value\` across different weight profiles: each objective is a different declared utility scale. None of the profiles minimizes MXN procurement, storage, fuel, labor or transfer costs. The profiles are scenario experiments whose weights require sensitivity analysis and institutional approval before they could support a real allocation recommendation.

The no-transfer profile is a counterfactual baseline, not a recommendation to suspend transfers in an operating system. The experiment only models synthetic candidate allocations; it does not create movement orders, reserve stock, change strategic inventory or perform a warehouse action.

## 21. Redistribution-weight sensitivity experiment (v0.3.2)

The logistics runner adds an optional one-factor-at-a-time sensitivity experiment around the \`balanced_lp\` reference objective. Six declared weights are perturbed independently by a default \(\pm25\%\): critical, essential and routine priority; distance penalty; estimated transit-time penalty; and normalized toll penalty. Each low/high case uses a fresh regional inventory state, while sharing the same strategic simulation, seed, replications, horizon, logistics scenarios and road-matrix artifact.

Run it together with the four-policy comparison:

~~~powershell
npm run simulation:government:logistics -- --years=3 --replications=10 --seed=20270101 --scenarios=baseline,supplier_disruption,combined_stress --logistics-scenarios=baseline,dominant_supplier_disruption,transport_capacity_squeeze,regional_hub_outage,combined_logistics_stress --road-matrix=./artifacts/queretaro-road-network-matrix.json --road-route=suggested --redistribution-policies=balanced_lp,priority_first,route_efficiency,no_lateral_transfers --redistribution-sensitivity=true --redistribution-sensitivity-delta=0.25 --out=./artifacts/queretaro-logistics-sensitivity
~~~

The experiment reuses the \`balanced_lp\` reference run already performed by the policy comparison when it is present; otherwise it computes that reference once. The six factors require twelve additional logistics runs. Outputs are \`logistics-redistribution-sensitivity.json\` and \`logistics-redistribution-sensitivity.csv\`; both are covered by the reproduction manifest's SHA-256 output map.

The measured outcomes are municipal logistics service level and annual shortfall (as control indicators), annual transfer load, expired-buffer load, mean regional inventory, transfer-load-weighted INEGI/synthetic estimated travel time and distance, transfer dispatch records and distinct transferred SKUs. Each row retains the scenario, year, low/base/high weight and metric values, and low/high deltas.

**Interpretation boundary:** this is a local one-factor-at-a-time experiment, not a global search, factorial design, Bayesian calibration or probabilistic confidence interval. It does not estimate interaction effects between weights. The LP objective values are omitted from cross-perturbation ranking because their utility scale changes with the weights; weights are not monetary costs. Route-time/distance metrics are weighted estimates, not field travel observations. The inventory engine consumes monthly demand from regional stock, then dispatches lateral transfers; those transfers arrive in a later month. The resulting item-level delivered/annual-demand ratios are passed into the municipal service-flow calculation, where last-mile capacity further constrains delivery. Therefore, redistribution weights can change the modelled municipal service level and shortfall through later transfer receipts. This is a causal pathway inside the synthetic model only, not empirical evidence that an actual hospital network would achieve the same effect. The analysis does not feed these simulated outcomes back into the strategic demand engine or clinical-capacity model, and it writes no operational inventory or transfer instructions.


## 22. Factorial interactions and Pareto screening for redistribution (v0.5)

The logistics redistribution analysis adds an optional **full two-level factorial design** for the six LP objective weights. With six factors, the design evaluates all 2^6 = 64 low/high combinations. The default perturbation is ±25% around the balanced_lp reference weights; the width is configurable from 1% through 90%. Each cell starts a fresh regional-inventory state and reuses the same strategic simulation, scenarios, network options, seed and replication result. The balanced reference run is reused as the central comparison and is not counted as one of the 64 factorial cells.

The factors are critical-item priority, essential-item priority, routine-item priority, distance penalty, transit-time penalty and normalized toll penalty. The design estimates six main effects and all fifteen two-factor interactions for each reported metric and scenario-year checkpoint. Effects use orthogonal coded contrasts over levels −1 and +1; a positive effect means the metric is higher at the high coded level, with the other factorial factors balanced. These are model response contrasts, not causal effects in a real health system.

The factorial design measures interaction terms among the six declared weights. It does not estimate curvature or quadratic responses, and a two-level design cannot identify an interior optimum. The central balanced run is a reference point, not a center-point augmentation used to estimate curvature. Weight values remain optimizer utility weights: they are not MXN costs, clinically validated priorities, or empirically calibrated transport costs. Objective values must not be compared as if they were money.

### Pareto screening

For every scenario-year checkpoint, the runner constructs a non-dominated screening set over six regional logistics burden proxies: expired regional-buffer load, mean regional inventory load, transfer load, transfer-weighted transit hours, transfer-weighted distance and transfer dispatch records. Candidate points must satisfy the balanced reference's municipal service-level and annual-shortfall guardrails. When no transfer occurs, transfer time and distance are represented as zero burden; missing route metrics for a positive transfer load make the point unscorable.

The municipal service-level and shortfall guardrails are downstream model outputs that can respond to lateral-transfer receipts: transfer decisions are made after current-month stock consumption, receipts can replenish stock in later months, and the resulting item-service ratios feed municipal delivery estimates subject to last-mile capacity. This establishes an internal counterfactual pathway in the synthetic simulation, not an empirically validated effect in a real health system. The Pareto output is **not decision-eligible**: minimizing mean inventory without an independently validated minimum safety-stock constraint could reward understocking, and the model still lacks calibrated site data, actual holding/transport costs, verified facility geography and supplier contracts. It does not select a procurement, inventory, staffing, routing or clinical policy. Institutional decisions require validation by responsible logistics and clinical-operational authorities.

Run the combined OAT, factorial and Pareto analyses:

~~~bash
npm run simulation:government:logistics -- \
  --years=3 \
  --replications=10 \
  --seed=20270101 \
  --scenarios=baseline,supplier_disruption,combined_stress \
  --logistics-scenarios=baseline,dominant_supplier_disruption,transport_capacity_squeeze,regional_hub_outage,combined_logistics_stress \
  --road-matrix=./artifacts/queretaro-road-network-matrix.json \
  --road-route=suggested \
  --redistribution-policies=balanced_lp,priority_first,route_efficiency,no_lateral_transfers \
  --redistribution-sensitivity=true \
  --redistribution-sensitivity-delta=0.25 \
  --redistribution-factorial=true \
  --redistribution-factorial-delta=0.25 \
  --out=./artifacts/queretaro-logistics-factorial
~~~

The runner adds:
- logistics-redistribution-factorial.json — design metadata, all 64 factorial cells, main and two-factor effects, and Pareto fronts;
- logistics-redistribution-factorial.csv — cell-level metrics relative to the central balanced reference;
- logistics-redistribution-factorial-effects.csv — six main effects and fifteen two-factor interactions per metric/checkpoint; and
- logistics-redistribution-pareto-front.csv — non-dominated points after service/shortfall guardrails.

All outputs remain synthetic or public-data-seeded synthetic according to their inputs. A supplied road matrix changes route evidence provenance only; the factorial analysis does not turn proxy facility locations, synthetic inventory policies or modeled transfers into observed operations. No operational stock is changed, no transfer is dispatched, and no purchase or budget action is authorized.

## 23. Reproducible GitHub Actions campaign (v0.5)

The branch-specific workflow `.github/workflows/logistics-factorial-campaign.yml` runs the reference three-year, ten-replication campaign on a GitHub-hosted runner after relevant pushes to the strategic simulation branch. It also supports manual `workflow_dispatch`. The run is intentionally isolated from institutional systems and uses the generated Querétaro route assumptions because no RNC road matrix has been supplied to this campaign.

The workflow runs the baseline, supplier-disruption and combined-stress strategic scenarios against the five logistics scenarios, four redistribution policy profiles, OAT sensitivity and the complete (2^6) factorial design. It validates the expected factorial cell/effect counts, service and causal-attribution guardrails, Pareto non-decision status, synthetic road-network mode and every SHA-256 entry before uploading the full output directory as a 30-day GitHub Actions artifact.

The artifact name includes the source commit SHA. The workflow does not commit generated campaign output back to the repository, modify inventory, execute transfers, initiate procurement or access production systems. The run must not be described as route-calibrated or institution-validated. A later run with an authorized RNC matrix must retain the matrix edition, source, retrieval timestamp and matrix hash in the reproduction manifest.

### Service-level response diagnostics

The factorial output records whether municipal logistics service level is invariant across the 64 design cells, how many scenario-year checkpoints and design points differ from the balanced reference, and the maximum absolute modelled delta. Main and pairwise interaction estimates are also emitted for service level and annual shortfall. These response effects reflect the code path from subsequent lateral-transfer receipts to item-level inventory delivery and onward to municipal delivery constrained by last-mile capacity. They remain synthetic counterfactual estimates, not observed performance, calibrated causal effects or guaranteed service improvements.

## 24. Synthetic regional supply-allocation imbalance and transfer activation (v0.6)

The reference Querétaro fixture originally replenished every region in proportion to its own demand. That configuration produced similar stock coverage across regions and did not create a donor surplus and recipient deficit for the same normalized SKU; the optimizer therefore received zero decision variables. A 64-cell factorial run under those conditions is structurally valid but does not test the optimizer's response to meaningful weight changes.

The additional `regional_supply_allocation_imbalance` logistics scenario is an explicit synthetic stress fixture. It applies a raw regional replenishment multiplier of 1.25 to Centro and 0.70 to other active regions. The multipliers are divided by their monthly-demand-load-weighted mean before use, so their weighted mean is one and aggregate central-to-regional requested load is conserved before route-capacity constraints. The higher-allocation region can accumulate donor stock while lower-allocation regions develop same-SKU replenishment deficits. Route and hub capacities remain independent constraints; when they bind, actual delivered primary load can be lower than the conserved requested amount.

The inventory engine now permits these normalized central receipt ratios to exceed 1.0 where the scenario explicitly allocates more than one month of demand to a donor buffer, subject to the existing 60-day regional storage ceiling. Candidate recipient deficits include both the next-period dispatch requirement and the target safety buffer, rather than clipping an unserved demand requirement to zero stock before calculating the transfer need. Transfers remain same-SKU only, preserve lot expiry and one-month lead time, obey donor/recipient and shared route capacity constraints, and remain synthetic allocations rather than operational movements.

The factorial manifest reports active design points and scenario-year checkpoints with positive transfer load and the number of checkpoints where at least one transfer response metric differs across the 64 weight combinations. The campaign validator requires the designated imbalance scenario to produce actual transfer load and at least one weight-responsive transfer checkpoint; an all-zero or weight-insensitive run is not accepted as optimizer validation.

These multipliers are intentionally synthetic test controls, not recommended allocation shares, official Querétaro assumptions, evidence of inequity in the current system or observed supplier behavior. Their purpose is to test that the optimizer can detect and act on a deliberately constructed donor/recipient imbalance while preserving the declared aggregate upstream load before transport bottlenecks. Institutional policy work requires authorized facility-level demand and inventory, service-level histories, validated stock policies, actual route data and responsible public-sector review.

### Pareto reference inclusion

Each scenario-year Pareto screen now retains the central `balanced_lp` reference in a separate `centralBaseline` object alongside the 64 factorial cells. The reference is used to define the service-level and shortfall guardrails and to compare the non-dominated set. It is marked `centralBaselineOnFront` when its objective vector is non-dominated; when another feasible point dominates it, it remains visible as a benchmark but is not forced into the Pareto front. The central reference is not counted as a 65th factorial cell and does not enter main-effect or interaction estimation. The Pareto CSV continues to contain only non-dominated points.

## 25. Multi-donor optimizer identifiability design (v0.7)

The original allocation-imbalance fixture remains available as a single-donor regression case. A second scenario, `regional_supply_allocation_multi_donor`, allocates replenishment asymmetrically to Centro and Sur (raw multipliers 1.55 and 1.35) while Semidesierto and Sierra Gorda receive a raw multiplier of 0.30. The multipliers are normalized by demand load so the weighted regional allocation totals one before route bottlenecks; route capacity is independently constrained to 5% of its nominal monthly corridor capacity in this stress case.

The Querétaro synthetic planning configuration also adds one explicitly labeled, non-expiring routine-priority facility-consumables SKU. It exists only to create competition across critical, essential and routine priority tiers during optimizer experiments; it is not a statement about an observed procurement item or a recommended stock policy.

Interregional corridors now use independent synthetic values for distance, average speed/estimated time and non-zero toll estimates. Their route attributes are deliberately not perfectly collinear, allowing the factorial experiment to distinguish distance, time and toll weight effects. They remain invented stress-test controls and are not measured journey times, traffic or toll quotations.

The optimizer normalizes each corridor toll by nominal monthly route load capacity, not by the scenario-reduced residual capacity. This prevents a capacity squeeze from inflating the per-unit toll penalty merely because fewer load units remain available on a lane. The residual capacity still constrains the LP independently.

Factorial metadata now records, for each of the six optimizer weights, the metrics and scenario-year checkpoints showing non-zero main effects. The dedicated four-region regression fixture requires two active donors, two recipients, at least three transferred SKUs, all three priority classes, non-zero tolls and distinct distance/time/toll values. The campaign gate rejects a full factorial run if any of the six declared weights has no observable main effect under the designated stress design.

An observable main effect in this synthetic design demonstrates code-path identifiability under the declared test assumptions; it does not establish economic calibration, clinical benefit, causal validity in a real network or a recommended redistribution policy.
