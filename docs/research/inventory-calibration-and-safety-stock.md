# Inventory calibration and safety-stock proposals

**Status:** Implemented as a deterministic research/calibration utility. It is not an operational inventory policy, a procurement authorization or an institutional validation result.

## Objective and integration boundary

The strategic hospital simulation currently consumes SKU-level assumptions for monthly demand, reorder point, lead-time distribution, supplier reliability, unit cost and storage capacity. This utility estimates candidate replacements from a separately supplied, versioned historical dataset. It writes a report and proposed configuration patches; it does not modify the source configuration, call procurement systems, move inventory or write to hospital databases.

The utility is deliberately outside the strategic simulation engine. A calibration report can be reviewed and then manually translated into a versioned scenario configuration. This keeps observed input data, statistical estimates, scenario assumptions and policy decisions distinguishable.

## Replenishment policy and equations

The simulator checks inventory position at a monthly review point. For a periodic-review policy, the protection interval includes both the review interval R and replenishment lead time L.

For monthly mean demand μd, monthly demand standard deviation σd, mean lead time μL, lead-time standard deviation σL, review interval R, and an explicitly supplied cycle-service target α, the approximation is:

\[
SS = z_{\alpha}\sqrt{(\mu_L+R)\sigma_d^2+\mu_d^2\sigma_L^2}
\]

\[
ROP = \mu_d(\mu_L+R)+SS
\]

The implementation converts all intervals to months before evaluating the equation. It uses the configured review interval (default 30 days) and a normal quantile zα. The formula assumes demand and lead-time variation are independent and uses an approximation for the distribution of demand over the protection interval. It is not appropriate by default for intermittent, highly skewed or lumpy demand; those cases need an empirical or distribution-specific method.

A separate empirical diagnostic now resamples uncensored training-month demand and fully completed order lead times (20,000 scenarios by default) to estimate the protection-demand distribution. It reports empirical P50/P90/P95/P99 and the target-cycle-service empirical reorder-point quantile, then measures the simulated cycle service achieved by the parametric ROP. The simulation uses a SHA-256-derived deterministic seed based on the dataset, SKU, training values, lead-time observations and policy settings. It is diagnostic only: it does not replace, average with, or automatically modify the parametric recommendation.

A second diagnostic tests **observed month-level dependence** between demand and completed-order lead time. It joins each uncensored training month to the mean lead time of purchase orders placed in that same calendar month, requiring at least 12 matched months by default. The bootstrap resamples paired monthly regimes rather than independently shuffling the demand and lead-time series. It reports the month-level Pearson correlation, paired empirical reorder-point quantile, difference from the independent bootstrap, and the cycle-service estimate achieved by the parametric ROP under the paired regimes.

This paired diagnostic is not causal: a purchase order's placement month is used as a shared operating-regime label, not proof that demand caused the supplier delay or vice versa. Multiple completed orders in one month are summarized to one monthly mean so high-order-volume months do not become multiple independent calendar months. Only orders placed and completed by the final day of the demand-training window are paired; orders in the holdout or completed after the cut-off are excluded. Months without a completed order are not imputed. The diagnostic assumes the observed monthly demand rate persists across the protection interval and does not model serial persistence, emergency counterfactuals, supplier capacity, budget constraints or inter-hospital redistribution. When matched coverage is below the minimum, it reports unavailable instead of manufacturing a dependence estimate.

The service-level input is a **cycle service level** target, not a fill-rate target. These measures are not interchangeable. All three criticality classes require explicit target values in the policy input. Tail diagnostics separate Monte Carlo resolution from historical support: they require at least 30 simulated observations in the upper tail and at least 5 expected original source observations/regimes in that tail to label resolution adequate. Twenty thousand bootstrap draws cannot create historical tail evidence that is absent from a short source series; for example, 12 paired months at a 95% target provide only 0.6 expected upper-tail months and remain low-resolution. These thresholds are explicit engineering warnings, not inferential guarantees or institutional standards. For very high targets, the default 20,000 simulations may also be insufficient; the report warns rather than implying a precise tail estimate. Horizons longer than 24 months are marked unavailable by this diagnostic rather than truncated. The illustrative policy values shown below are configuration examples, not MEDFLOW defaults, clinical standards or a recommendation for any health authority.

## Historical data contract

The runner accepts three independent JSON files: a complete strategic simulation configuration, a monthly demand dataset, and a calibration policy.

### Demand dataset

Required metadata:

- datasetId, sourceIds, dataClassification, demandBasis, periodStart, periodEnd.
- dataClassification: institution_authorized, public_aggregate or synthetic_fixture.
- institution_authorized also requires an authorizationReference.
- demandBasis: unconstrained_demand, issued_units or issued_plus_estimated_unmet.

Each demand observation contains itemCode, period (YYYY-MM), demandUnits and optional stockoutObserved. When demandBasis is issued_units, observations from stockout months are censored and excluded from both fit and holdout validation. When using issued_plus_estimated_unmet, stockout rows must provide estimatedUnmetDemandUnits; that estimate is added to issued units. unconstrained_demand should only be selected when the upstream source genuinely measures or estimates unmet demand, not simply when a field is named “demand”.

A SKU needs a complete monthly sequence for the configured fit window and temporal holdout. The default split is the first 12 or more complete months for fitting and the last 3 complete months for holdout validation. Missing or censored periods block the SKU rather than being silently imputed. The holdout forecasts are a constant training-period mean; WAPE, MAE and signed bias are diagnostic gates, not a claim that a production-grade time-series forecast has been built.

### Procurement events

Each order event contains itemCode, orderedAt, status, orderedUnits and cumulative receivedUnits. A received order also contains receivedAt and unitCostMxn. Optional promisedAt supports reporting fully fulfilled orders completed on or before the promised date. A dataset may additionally supply individual `receiptEvents`, each containing itemCode, orderRef, receiptRef, receivedAt, receivedUnits and unitCostMxn.

Accepted statuses are fulfilled, partial, failed and cancelled. A fulfilled event must be received in full. A partial event must have a positive receipt smaller than its order. Failed and cancelled events cannot carry a receipt. Cancelled events are excluded from the supplier full-delivery reliability denominator; failed and partial events are not.

The replenishment lead-time mean and sample standard deviation used by the parametric ROP are fitted only from fully fulfilled purchase orders both placed and fully received on or before the final day of the demand-training window. Orders placed in the temporal holdout, and orders that complete after the training cut-off, are excluded from this fit. The report also exposes the count of all completed lead-time events available in the dataset period so reviewers can see what was excluded from the training fit. Partial orders remain non-full outcomes in the supplier-reliability denominator and do not define completed-order lead time. When individual `receiptEvents` are available, the report additionally estimates time from order to first receipt and gaps between successive receipts; these descriptive metrics are not used as replenishment lead time. Supplier full-delivery reliability and weighted unit cost are descriptive over all supplied order summaries/received units in the declared dataset period because the current source contract does not carry an independently auditable final-status timestamp for every partial, failed or cancelled order. They must not be described as temporal-holdout-validated estimates. A dataset that omits failed, open or partial orders can bias these estimates; the report exposes event counts, but cannot repair incomplete source-system history.

## Readiness gates and outputs

Default policy guardrails are 12 training months, 3 temporal holdout months, 5 fully completed lead-time observations, a maximum holdout WAPE of 0.50, and a 30-day review interval. These are transparent technical defaults that must be reviewed for each dataset. Detailed receipt evidence is reconciled to each order summary before it is used; receipt rows never inflate the number of supplier orders or the full-delivery reliability denominator. The cycle-service targets are mandatory policy inputs.

A SKU is marked ready_for_human_review only when:

1. Training and validation windows are complete and contain no uncorrected censored periods.
2. The temporal holdout WAPE is within the configured policy limit.
3. The number of fully completed lead-time events placed and completed within the demand-training window reaches the configured minimum.
4. A weighted observed unit cost and full-delivery reliability can be estimated.
5. The recommended reorder point fits within the configured storage capacity.

A recommendation includes safetyStockUnits, reorderPointUnits, and a proposed patch for baseMonthlyDemandUnits, reorderPointUnits, averageLeadTimeMonths, leadTimeStdDevMonths, supplierReliability and unitCostMxn. It intentionally does not change initialOnHandUnits, orderQuantityUnits, maxStorageUnits, pack size, minimum order quantity, shelf life, or receiving capacity. The available data contract does not establish current opening stock nor the ordering and holding costs required to optimize economic order quantity. Any recommendation exceeding storage is blocked, not clipped.

Outputs:

- inventory-calibration-report.json: evidence metadata, data-quality gates, per-SKU statistics, parametric proposal, empirical protection-demand diagnostic and explicit limitations.
- inventory-calibration-proposals.csv: review-oriented SKU summary, independent and paired-joint diagnostic status, month-level correlation, empirical ROP comparisons, warnings and proposed patch.
- inventory-calibration-manifest.json: input and report SHA-256 digests, source commit, runtime and no-write boundary.

ready_for_human_review means eligible for review only. It does not mean approved, institutionally calibrated, statistically stable or clinically adequate. Do not relabel an input as institution_authorized unless the data owner has granted authorization and the reference is recorded.

## Execution

Prepare these files locally; never commit confidential procurement or stock data to the repository.

~~~bash
node simulation/strategic/calibrate-inventory.js \
  --config=./private-data/site-strategic-config.json \
  --dataset=./private-data/inventory-history.json \
  --policy=./private-data/inventory-calibration-policy.json \
  --out=./artifacts/inventory-calibration
~~~

The config must be a complete strategic simulation configuration accepted by validateStrategicConfig. The dataset must contain one monthly observation per SKU/month and procurement events in the declared period. The policy must specify cycleServiceLevelByCriticality for critical, essential and routine; other guardrails are optional and use the defaults above. `empiricalSimulationCount` defaults to 20,000 and accepts 1,000 to 100,000 simulations. It controls the reproducible empirical diagnostics, not the parametric reorder-point recommendation. `minimumJointRegimeMonths` defaults to 12 and accepts 6 to 120; lower thresholds should be explicitly justified and reported as limited evidence. A missing SKU history is reported as blocked, not silently backfilled from the synthetic configuration.

Example policy structure (targets are deliberately illustrative):

~~~json
{
  "cycleServiceLevelByCriticality": {
    "critical": 0.99,
    "essential": 0.97,
    "routine": 0.95
  },
  "validationMonths": 3,
  "minimumTrainingMonths": 12,
  "minimumLeadTimeEvents": 5,
  "maxValidationWape": 0.5,
  "reviewPeriodDays": 30,
  "empiricalSimulationCount": 20000,
  "minimumJointRegimeMonths": 12
}
~~~

## Verification and evidence boundaries

Automated tests cover the variable-demand/variable-lead-time pathway, explicit service-level targets, temporal holdout, censoring of stockout months, provided unmet-demand estimates, sparse procurement history, storage infeasibility, source metadata, inconsistent event states, separate first-receipt and completion timing, receipt quantity/date reconciliation, independent and paired bootstrap reproducibility, positive/negative month-level dependence, insufficient paired-month coverage, tail-resolution warnings, long-horizon fail-closed behavior and the no-mutation contract.

No Querétaro procurement records, hospital stock ledger, item master, supplier SLA, price catalogue or authorized site dataset are included in this implementation. It is therefore not possible to claim that any generated parameter is calibrated to a real hospital. For a future site run, reconcile SKU identity and units of measure first, document procurement-event completeness, validate price inclusions (tax, freight and discounts), and obtain logistics and clinical-operational sign-off on the cycle-service targets.

## Method references

- Binnenpoorte, R. (2022). Inventory management under demand and lead-time uncertainty. University of Twente, section on safety stock and reorder point. [PDF](https://essay.utwente.nl/fileshare/file/93513/Binnenpoorte_MA_BMS.pdf).
- Hegge, E. (2021). Safety stock. Eindhoven University of Technology. The derivation discusses the variance approximation when both demand and lead time vary. [PDF](https://pure.tue.nl/ws/portalfiles/portal/199490063/Hegge_E.pdf).
- Trapero, J. R., Holgado de Frutos, E., & Pedregal, D. J. (2024). “Demand forecasting under lost sales stock policies.” International Journal of Forecasting. The paper explains why sales/issued quantities can be censored by stockouts and why demand estimation needs to account for this. [DOI: 10.1016/j.ijforecast.2023.09.004](https://doi.org/10.1016/j.ijforecast.2023.09.004).
- Mersereau, A. J. (2015). “Demand Estimation from Censored Observations with Inventory Record Inaccuracy.” Manufacturing & Service Operations Management, 17(3), 335. [DOI: 10.1287/msom.2015.0520](https://doi.org/10.1287/msom.2015.0520).
