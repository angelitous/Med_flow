import test from "node:test";
import assert from "node:assert/strict";
import { importInventoryHistory, parseStrictCsv } from "../../simulation/strategic/inventory-history-import.js";
import { calibrateInventoryPolicy } from "../../simulation/strategic/inventory-calibration.js";

const H = {
  sku: ["source_item_code","canonical_item_code","source_unit","simulation_unit","units_per_source_unit","unit_conversion_basis","unit_mapping_reviewed"],
  demand: ["source_item_code","period","demand_units","stockout_observed","estimated_unmet_demand_units"],
  po: ["source_item_code","order_id","ordered_at","promised_at","received_at","status","ordered_units","received_units","unit_cost_mxn"],
  receipt: ["source_item_code","order_id","receipt_id","received_at","received_units","unit_cost_mxn"]
};
const csv = (headers, rows) => [headers.join(","), ...rows.map(row => headers.map(key => row[key] ?? "").join(","))].join("\n") + "\n";
const monthAt = i => (2025 + Math.floor(i / 12)) + "-" + String(i % 12 + 1).padStart(2,"0");

function fixture({ reviewed = true, basis = "unconstrained_demand" } = {}) {
  const config = { supplies: [
    { code:"CANONICAL-SKU", label:"Synthetic canonical supply", criticality:"critical", maxStorageUnits:10000 },
    { code:"UNMAPPED-SKU", label:"Unmapped configured supply", criticality:"essential", maxStorageUnits:1000 }
  ] };
  const mappings = [
    {source_item_code:"SOURCE-CASE",canonical_item_code:"CANONICAL-SKU",source_unit:"case",simulation_unit:"each",units_per_source_unit:"10",unit_conversion_basis:"1 case = 10 each",unit_mapping_reviewed:String(reviewed)},
    {source_item_code:"SOURCE-EACH",canonical_item_code:"CANONICAL-SKU",source_unit:"each",simulation_unit:"each",units_per_source_unit:"1",unit_conversion_basis:"1 each = 1 each",unit_mapping_reviewed:"true"}
  ];
  const demand = [];
  for (let i=0;i<18;i++) for (const code of ["SOURCE-CASE","SOURCE-EACH"]) {
    demand.push({source_item_code:code,period:monthAt(i),demand_units:code==="SOURCE-CASE"?"10":"100",stockout_observed:"false",estimated_unmet_demand_units:""});
  }
  const orders = [];
  for (let i=0;i<5;i++) {
    const m=String(i+1).padStart(2,"0");
    orders.push({source_item_code:"SOURCE-CASE",order_id:"PO-"+(i+1),ordered_at:"2025-"+m+"-01",promised_at:"2025-"+m+"-28",received_at:"2025-"+m+"-21",status:"fulfilled",ordered_units:"10",received_units:"10",unit_cost_mxn:"50"});
  }
  orders.push({source_item_code:"SOURCE-CASE",order_id:"PO-OPEN",ordered_at:"2025-06-01",promised_at:"2025-07-01",received_at:"",status:"open",ordered_units:"20",received_units:"0",unit_cost_mxn:"50"});
  return {
    config,
    profile:{metadata:{datasetId:"synthetic-import-test-v1",dataClassification:"synthetic_fixture",sourceIds:["synthetic-source-system"],demandBasis:basis,periodStart:"2025-01",periodEnd:"2026-06",unitCostBasis:"per_source_unit"}},
    skuMapCsv:csv(H.sku,mappings),
    demandCsv:csv(H.demand,demand),
    procurementCsv:csv(H.po,orders)
  };
}

test("strict CSV parser handles escaped quotes and rejects duplicate headers or malformed quoting",()=>{
  assert.deepEqual(parseStrictCsv('code,label\nSKU-1,"gauze, sterile ""large"""\n',"test.csv",["code","label"]),[{code:"SKU-1",label:'gauze, sterile "large"'}]);
  assert.throws(()=>parseStrictCsv("code,code\n1,2\n","test.csv",["code","code"]),/duplicate column headers/);
  assert.throws(()=>parseStrictCsv('code,label\n1,"broken\n',"test.csv",["code","label"]),/unterminated quoted/);
  assert.deepEqual(parseStrictCsv("code,label\n","test.csv",["code","label"],{allowEmpty:true}),[]);
});

test("normalizes source units, aggregates aliases, preserves provenance and excludes open orders",()=>{
  const {dataset,report}=importInventoryHistory(fixture());
  assert.equal(report.status,"imported_with_coverage_gaps");
  assert.deepEqual(report.summary,{configuredSkus:2,mappedConfiguredSkus:1,unmappedConfiguredSkus:1,demandObservationRows:18,procurementOrderRows:6,calibrationProcurementEvents:5,excludedOpenOrders:1,skusWithCompleteMonthlyCoverage:1});
  assert.equal(dataset.demandObservations.length,18);
  assert.equal(dataset.metadata.sourceImportVersion,"0.2.0");
  assert.match(dataset.metadata.skuMappingSha256,/^[a-f0-9]{64}$/);
  assert.equal(dataset.demandObservations[0].demandUnits,200);
  assert.equal(dataset.procurementEvents.length,5);
  assert.equal(dataset.procurementEvents[0].orderedUnits,100);
  assert.equal(dataset.procurementEvents[0].unitCostMxn,5);
  assert.equal(report.procurementSummary[0].excludedOpenOrders,1);
  assert.equal(report.missingMonthlyObservations.find(x=>x.itemCode==="UNMAPPED-SKU").missingMonthCount,18);
  assert.equal(report.mappingAudit[0].unitConversionBasis,"1 case = 10 each");
  assert.ok(!JSON.stringify(dataset).includes("PO-OPEN"));
});

test("requires reviewed unit conversions and checks config UOM when one is declared",()=>{
  assert.throws(()=>importInventoryHistory(fixture({reviewed:false})),/must be true before an item can be imported/);
  const mismatch=fixture();
  mismatch.config.supplies[0].unitOfMeasure="box";
  assert.throws(()=>importInventoryHistory(mismatch),/does not match config.unitOfMeasure/);
});

test("does not impute missing months and aggregates stockout censoring across source aliases",()=>{
  const input=fixture();
  const lines=input.demandCsv.trimEnd().split("\n");
  input.demandCsv=lines.filter((line,i)=>i!==1&&i!==2).join("\n")+"\n";
  const result=importInventoryHistory(input);
  const coverage=result.report.missingMonthlyObservations.find(x=>x.itemCode==="CANONICAL-SKU");
  assert.equal(coverage.observedMonths,17);
  assert.equal(coverage.missingMonthCount,1);
  assert.equal(result.dataset.demandObservations.length,17);

  const stockout=fixture({basis:"issued_units"});
  stockout.demandCsv=stockout.demandCsv.replace("SOURCE-CASE,2025-01,10,false,","SOURCE-CASE,2025-01,10,true,");
  assert.equal(importInventoryHistory(stockout).dataset.demandObservations[0].stockoutObserved,true);
});

test("issued plus estimated unmet demand requires an estimate for every stockout source row",()=>{
  const input=fixture({basis:"issued_plus_estimated_unmet"});
  input.demandCsv=input.demandCsv.replace("SOURCE-CASE,2025-01,10,false,","SOURCE-CASE,2025-01,10,true,5");
  const result=importInventoryHistory(input);
  assert.ok(result.dataset.demandObservations[0].estimatedUnmetDemandUnits>0);
  const missing=input.demandCsv.replace(",true,5",",true,");
  assert.throws(()=>importInventoryHistory({...input,demandCsv:missing}),/is required for stockout months/);

  const estimateOnNonStockout=fixture({basis:"issued_plus_estimated_unmet"});
  estimateOnNonStockout.demandCsv=estimateOnNonStockout.demandCsv.replace(
    "SOURCE-CASE,2025-01,10,false,",
    "SOURCE-CASE,2025-01,10,false,5"
  );
  assert.throws(()=>importInventoryHistory(estimateOnNonStockout),/only valid for stockout rows/);

  const estimateWithIssuedOnly=fixture({basis:"issued_units"});
  estimateWithIssuedOnly.demandCsv=estimateWithIssuedOnly.demandCsv.replace(
    "SOURCE-CASE,2025-01,10,false,",
    "SOURCE-CASE,2025-01,10,false,5"
  );
  assert.throws(()=>importInventoryHistory(estimateWithIssuedOnly),/only valid for stockout rows/);
});

test("rejects unknown source SKUs, duplicate source-month rows and invalid procurement states",()=>{
  const unknown=fixture();
  unknown.demandCsv+="UNKNOWN-SKU,2025-01,1,false,\n";
  assert.throws(()=>importInventoryHistory(unknown),/has no reviewed entry in sku-map.csv/);

  const duplicate=fixture();
  duplicate.demandCsv+=duplicate.demandCsv.split("\n")[1]+"\n";
  assert.throws(()=>importInventoryHistory(duplicate),/duplicates a source SKU\/month/);

  const partial=fixture();
  partial.procurementCsv=partial.procurementCsv.replace("2025-01-21,fulfilled,10,10,50","2025-01-21,partial,10,10,50");
  assert.throws(()=>importInventoryHistory(partial),/partial orders require a dated positive receipt smaller than the order/);
});

test("normalized import output is directly consumable by calibration without mutating the scenario config",()=>{
  const input=fixture();
  input.config.supplies=input.config.supplies.filter(item=>item.code==="CANONICAL-SKU");
  const originalConfig=structuredClone(input.config);
  const imported=importInventoryHistory(input);
  assert.equal(imported.report.status,"complete_sku_month_coverage");
  assert.equal(imported.dataset.demandObservations.length,18);
  assert.equal(imported.dataset.demandObservations[0].demandUnits,200);
  assert.equal(imported.dataset.procurementEvents.length,5);
  assert.match(imported.dataset.metadata.skuMappingSha256,/^[a-f0-9]{64}$/);

  const calibration=calibrateInventoryPolicy({
    config:input.config,
    dataset:imported.dataset,
    policy:{
      cycleServiceLevelByCriticality:{critical:0.99,essential:0.97,routine:0.95},
      validationMonths:3,
      minimumTrainingMonths:12,
      minimumLeadTimeEvents:5,
      maxValidationWape:0.5,
      reviewPeriodDays:30
    }
  });
  const item=calibration.items[0];
  assert.equal(calibration.metadata.status,"proposed_not_applied");
  assert.equal(calibration.summary.readyForHumanReview,1);
  assert.equal(item.status,"ready_for_human_review");
  assert.equal(item.demand.meanMonthlyDemandUnits,200);
  assert.equal(item.procurement.fullDeliveryReliability,1);
  assert.equal(item.procurement.weightedMeanUnitCostMxn,5);
  assert.ok(item.recommendation);
  assert.deepEqual(input.config,originalConfig);
});

test("preserves individual partial receipts, reconciles order totals and calibrates separate receipt/completion timelines",()=>{
  const input=fixture();
  input.config.supplies=input.config.supplies.filter(item=>item.code==="CANONICAL-SKU");
  const summaries=[];
  for(let i=0;i<5;i++){
    const month=String(i+1).padStart(2,"0");
    summaries.push({
      source_item_code:"SOURCE-CASE",
      order_id:"PO-FULL-"+(i+1),
      ordered_at:"2025-"+month+"-01",
      promised_at:"2025-"+month+"-28",
      received_at:"2025-"+month+"-21",
      status:"fulfilled",
      ordered_units:"10",
      received_units:"10",
      unit_cost_mxn:""
    });
  }
  summaries.push({
    source_item_code:"SOURCE-CASE",order_id:"PO-OPEN",ordered_at:"2025-06-01",
    promised_at:"2025-07-01",received_at:"",status:"open",ordered_units:"20",
    received_units:"0",unit_cost_mxn:""
  });
  summaries.push({
    source_item_code:"SOURCE-CASE",order_id:"PO-PARTIAL",ordered_at:"2025-06-01",
    promised_at:"2025-06-30",received_at:"2025-06-20",status:"partial",
    ordered_units:"10",received_units:"4",unit_cost_mxn:""
  });
  input.procurementCsv=csv(H.po,summaries);

  const receipts=[
    {source_item_code:"SOURCE-CASE",order_id:"PO-FULL-1",receipt_id:"R-1A",received_at:"2025-01-10",received_units:"5",unit_cost_mxn:"50"},
    {source_item_code:"SOURCE-CASE",order_id:"PO-FULL-1",receipt_id:"R-1B",received_at:"2025-01-21",received_units:"5",unit_cost_mxn:"50"}
  ];
  for(let i=2;i<=5;i++){
    const month=String(i).padStart(2,"0");
    receipts.push({
      source_item_code:"SOURCE-CASE",
      order_id:"PO-FULL-"+i,
      receipt_id:"R-"+i,
      received_at:"2025-"+month+"-21",
      received_units:"10",
      unit_cost_mxn:"50"
    });
  }
  receipts.push(
    {source_item_code:"SOURCE-CASE",order_id:"PO-PARTIAL",receipt_id:"R-P1",received_at:"2025-06-10",received_units:"2",unit_cost_mxn:"60"},
    {source_item_code:"SOURCE-CASE",order_id:"PO-PARTIAL",receipt_id:"R-P2",received_at:"2025-06-20",received_units:"2",unit_cost_mxn:"60"}
  );
  input.receiptEventsCsv=csv(H.receipt,receipts);

  const originalConfig=structuredClone(input.config);
  const imported=importInventoryHistory(input);
  assert.equal(imported.report.status,"complete_sku_month_coverage");
  assert.deepEqual(imported.report.summary,{
    configuredSkus:1,
    mappedConfiguredSkus:1,
    unmappedConfiguredSkus:0,
    demandObservationRows:18,
    procurementOrderRows:7,
    calibrationProcurementEvents:6,
    excludedOpenOrders:1,
    skusWithCompleteMonthlyCoverage:1,
    receiptEventRows:8,
    ordersWithReceiptEvents:6,
    reconciledProcurementOrders:7
  });
  assert.equal(imported.dataset.receiptEvents.length,8);
  assert.equal(imported.dataset.procurementEvents.length,6);
  assert.match(imported.dataset.metadata.receiptEventsSha256,/^[a-f0-9]{64}$/);
  assert.equal(imported.dataset.metadata.receiptEventImportVersion,"0.1.0");
  assert.equal(imported.dataset.receiptEvents.filter(row=>row.orderRef===imported.dataset.procurementEvents[0].orderRef).length,2);
  assert.ok(imported.dataset.receiptEvents.every(row=>/^[a-f0-9]{64}$/.test(row.orderRef)));
  assert.ok(imported.dataset.receiptEvents.every(row=>/^[a-f0-9]{64}$/.test(row.receiptRef)));
  assert.ok(!JSON.stringify(imported.dataset).includes("PO-FULL-1"));
  assert.ok(!JSON.stringify(imported.dataset).includes("R-1A"));

  const calibrated=calibrateInventoryPolicy({
    config:input.config,
    dataset:imported.dataset,
    policy:{
      cycleServiceLevelByCriticality:{critical:0.99,essential:0.97,routine:0.95},
      validationMonths:3,
      minimumTrainingMonths:12,
      minimumLeadTimeEvents:5,
      maxValidationWape:0.5,
      reviewPeriodDays:30
    }
  });
  const item=calibrated.items[0];
  assert.equal(item.status,"ready_for_human_review");
  assert.equal(item.procurement.leadTimeMetric,"order_to_full_receipt_completion");
  assert.equal(item.procurement.leadTimeEventCount,5);
  assert.equal(item.procurement.meanLeadTimeDays,20);
  assert.equal(item.procurement.firstReceiptEvidenceBasis,"individual_receipt_events");
  assert.equal(item.procurement.firstReceiptEventCount,6);
  assert.equal(item.procurement.meanFirstReceiptLatencyDays,16.3333);
  assert.equal(item.procurement.interReceiptGapCount,2);
  assert.equal(item.procurement.meanInterReceiptGapDays,10.5);
  assert.equal(item.procurement.fullDeliveryReliability,0.833333);
  assert.equal(item.procurement.receivedEvents,8);
  assert.equal(item.procurement.weightedReceivedUnits,540);
  assert.equal(item.procurement.weightedMeanUnitCostMxn,5.0741);
  assert.equal(item.diagnostics.empiricalProtectionDemand.completedOrderLeadTimeObservationCount,5);
  assert.equal(item.diagnostics.empiricalProtectionDemand.parametricReorderPointUnits,
    item.recommendation.reorderPointUnits);
  assert.deepEqual(input.config,originalConfig);

  const inconsistent={...input,receiptEventsCsv:input.receiptEventsCsv.replace("R-P2,2025-06-20,2,60","R-P2,2025-06-20,1,60")};
  assert.throws(()=>importInventoryHistory(inconsistent),/receipt quantities do not reconcile/);
  const duplicate={...input,receiptEventsCsv:input.receiptEventsCsv.replace(
    "SOURCE-CASE,PO-FULL-1,R-1B,2025-01-21,5,50",
    "SOURCE-CASE,PO-FULL-1,R-1A,2025-01-21,5,50"
  )};
  assert.throws(()=>importInventoryHistory(duplicate),/duplicates a receipt identifier/);
});

test("requires auditable classification metadata and an explicit source unit-cost basis",()=>{
  const unauthorized=fixture();
  unauthorized.profile.metadata.dataClassification="institution_authorized";
  assert.throws(()=>importInventoryHistory(unauthorized),/authorizationReference/);
  const noBasis=fixture();
  delete noBasis.profile.metadata.unitCostBasis;
  assert.throws(()=>importInventoryHistory(noBasis),/unitCostBasis/);
});
