# Local inventory-history import contract

**Status:** local-only acquisition and normalization utility. It prepares source extracts for the inventory calibration tool; it is not a procurement integration, warehouse interface, transaction processor or institutional endorsement.

## Purpose and data boundary

The importer accepts five required local inputs: a complete strategic simulation configuration, an import profile, a reviewed source-SKU map, monthly demand CSV and purchase-order summary CSV. An optional receipt-events CSV preserves each physical delivery as a separate record. It produces a normalized calibration dataset, a coverage/quality report and a SHA-256 import manifest.

Run it on a trusted workstation or institutional on-premises host. Do not commit source extracts, normalized output, price histories, supplier records or authorization references to Git. The CLI performs no network calls. Files are opened locally and output files are written with owner-only permissions (0600) inside a newly created output directory (0700). It refuses to overwrite an existing output directory. Logs contain aggregate counts only, not source row values.

## Required inputs

### 1. Import profile JSON

The profile is a small metadata file, not a source export:

~~~json
{
  "metadata": {
    "datasetId": "site-inventory-history-2025-v1",
    "dataClassification": "institution_authorized",
    "sourceIds": ["authorized-stock-ledger-export", "authorized-procurement-export"],
    "authorizationReference": "INTERNAL-DATA-APPROVAL-REFERENCE",
    "demandBasis": "issued_units",
    "periodStart": "2025-01",
    "periodEnd": "2026-06",
    "unitCostBasis": "per_source_unit"
  }
}
~~~

Allowed classifications are synthetic_fixture, public_aggregate and institution_authorized. The last requires the institution's authorization reference. Do not label public aggregate extracts as site-authorized records. sourceIds must be unique and identify the source systems/editions without embedding personal data.

demandBasis is one of:

- unconstrained_demand: the source provides true/estimated demand including unmet demand.
- issued_units: the source provides quantities issued/supplied. Any month with stockout is marked censored and will be excluded by the calibrator.
- issued_plus_estimated_unmet: demand_units carries issued quantity and estimated_unmet_demand_units carries a separately estimated unfilled quantity for every source row marked as a stockout.

unitCostBasis must be per_source_unit. The importer divides the source-unit price by the declared number of simulation units per source unit.

### 2. SKU mapping CSV

Exact header:

~~~csv
source_item_code,canonical_item_code,source_unit,simulation_unit,units_per_source_unit,unit_conversion_basis,unit_mapping_reviewed
~~~

Each source identifier must map to a configured canonical_item_code. units_per_source_unit must be positive. unit_conversion_basis records the human-reviewed statement (for example, 1 case = 10 each). unit_mapping_reviewed must be true; the importer does not infer conversions from labels. Where the target configuration declares unitOfMeasure, it must match simulation_unit.

Multiple source identifiers may map to one configured SKU only when they share the same simulation unit. Monthly demand is aggregated across mapped source identifiers into one canonical SKU/month observation. If one source identifier has a stockout in that month, the aggregate is marked censored; the calibration layer will exclude it for issued_units unless the profile explicitly uses the unmet-demand basis.

### 3. Monthly demand CSV

Exact header:

~~~csv
source_item_code,period,demand_units,stockout_observed,estimated_unmet_demand_units
~~~

- period uses YYYY-MM.
- demand_units is interpreted according to demandBasis and converted to simulation units.
- stockout_observed must be literal true or false.
- estimated_unmet_demand_units may be blank except when the profile uses issued_plus_estimated_unmet and that source row is marked as stockout. When present, it is converted using the same SKU conversion factor.

The importer rejects duplicate source-SKU/month rows. It aggregates different mapped source identifiers and does not create missing months or assume that a missing row means zero demand. The report lists missing months per configured SKU; the calibrator will block an incomplete fit or holdout window.

### 4. Procurement events CSV

One row represents one purchase-order line summarized to its current state. This remains the order-level source of truth for ordered quantity, final status, cumulative received quantity and (for fulfilled orders) completion date. Exact header:

~~~csv
source_item_code,order_id,ordered_at,promised_at,received_at,status,ordered_units,received_units,unit_cost_mxn
~~~

- ordered_at, promised_at and received_at use YYYY-MM-DD; promised_at may be blank.
- ordered_units and received_units are in the source unit and are converted.
- unit_cost_mxn is MXN per source unit and is converted to MXN per simulation unit. It may be blank when no quantity has been received, or when the optional detailed receipt-events CSV supplies the per-receipt costs.
- order_id must be unique for the source SKU in the export. It is checked for duplicates but is not copied to the normalized dataset.
- fulfilled requires the full quantity and a receipt date.
- partial requires a dated receipt greater than zero and below the ordered quantity.
- failed and cancelled require zero received quantity and no receipt date.
- open requires zero received quantity and no receipt date; open orders are excluded from the calibrator's lead-time and supplier-reliability denominator and counted separately in the import report.

If an order line received multiple deliveries, aggregate cumulative received quantity in the source export. For a completed order, received_at should be the date the ordered quantity was fully received. For a partially received order, it should be the date of the latest summarized receipt. Do not emit each partial receipt as a new full purchase-order row: doing so would duplicate the order denominator and bias the reliability estimate. A partial row contributes its received units to realized cost and its non-full outcome to delivery reliability, but it does not contribute to the completed-order lead-time distribution. If the source system cannot provide a defensible order-line summary, keep it out of this importer until a separate receipt-event adapter is defined.

### 5. Optional detailed receipt-events CSV

When the source system can export each goods-receipt transaction, provide a separate CSV with this exact header:

~~~csv
source_item_code,order_id,receipt_id,received_at,received_units,unit_cost_mxn
~~~

Each row represents one physical receipt against one purchase-order line. `received_units` and `unit_cost_mxn` use the source unit and are converted using the reviewed SKU map. Receipt identifiers must be unique within the canonical SKU/order pair. A receipt must map to an existing purchase-order line, occur on or after its order date and within the declared dataset period, and have positive quantity and cost.

The importer sorts receipts by receipt date and reconciles their cumulative quantities and latest date against the purchase-order summary. The sum of receipt quantities must equal the order's summarized `received_units`; the latest receipt date must equal `received_at`. A fulfilled order must reconcile to the full ordered quantity. Open, failed and cancelled orders cannot carry receipt rows. An order with received quantity cannot be imported in detailed mode without its complete receipt history. No receipt is inferred or synthesized.

Purchase-order and receipt identifiers are not copied into the normalized dataset. They are replaced by deterministic SHA-256 references so receipt sequences can be reconciled without exposing source transaction IDs. The order summary remains one row per order; individual receipts are never counted as independent supplier orders.

## Execution

The command expects a complete simulation config accepted by MEDFLOW's strategic config validator and a new output directory:

~~~bash
node simulation/strategic/import-inventory-history.js \
  --config=./private-data/site-strategic-config.json \
  --profile=./private-data/import-profile.json \
  --sku-map=./private-data/sku-map.csv \
  --demand=./private-data/monthly-demand.csv \
  --procurement=./private-data/procurement-events.csv \
  --receipts=./private-data/receipt-events.csv \
  --out=./private-output/inventory-import-2025-2026
~~~

The default paths above are examples only. Use a versioned, reviewable site config whose supply quantities use the same simulation units declared in the SKU map. Never use the synthetic Querétaro template as a substitute for a site's authoritative item master or real facility consumption.

Outputs:

- calibration-dataset.json: directly consumable as the dataset input to calibrate-inventory.js. When detailed receipts are supplied, it includes a separate `receiptEvents` array and order/receipt reference hashes.
- import-report.json: mapped and unmapped SKU counts, source-to-simulation unit conversions, missing month coverage, order status counts and excluded open orders.
- import-manifest.json: SHA-256 hashes of the config/profile/source files and normalized outputs, including the optional receipt export, file basenames, runtime and local-only boundary.

The report status is complete_sku_month_coverage only when every configured SKU is mapped and has an observation for every declared month. Otherwise it is imported_with_coverage_gaps; the import still preserves valid observations, but the calibration readiness gate will block incomplete SKU histories. No rows are inferred or imputed.

After importing, run calibration separately:

~~~bash
node simulation/strategic/calibrate-inventory.js \
  --config=./private-data/site-strategic-config.json \
  --dataset=./private-output/inventory-import-2025-2026/calibration-dataset.json \
  --policy=./private-data/inventory-calibration-policy.json \
  --out=./private-output/inventory-calibration-review
~~~

The two commands remain separated so import normalization can be reviewed before any statistical recommendation is generated. A ready_for_human_review calibration result remains a proposal only; it is not an approved inventory policy or an order instruction.

## Explicit limitations

The importer does not infer current on-hand stock, item master identity, package size, minimum order quantity, shelf life, lost demand, supplier identity, contract/SLA, freight, tax, discounts or the economic order quantity. The receipt-events export must be complete for every order with received quantity; a partial export is rejected rather than treated as a complete delivery history. It does not calculate supplier-level performance when supplier identity has been intentionally omitted from the contract. It does not reconcile returns, substitutions, inter-facility transfers, consignment, stock adjustments or inventory write-offs. Those transaction classes require explicit source semantics before being included.

Source system code, SKU identity, base unit and cost inclusions must be reconciled by an authorized inventory/procurement data owner. A source export may contain historical corrections or partial receipts; retain the original authorized source extract and audit its extraction query, timestamp, filters and completeness outside this normalized report. Hashes prove byte identity of the imported files; they do not prove that the source extract is complete or true.

No Querétaro facility-level source extracts are bundled in the repository. The existing Querétaro planning profiles remain public-data-seeded synthetic assumptions and are not calibration targets.
