import test from "node:test";
import assert from "node:assert/strict";
import { buildPisetOverview, buildPisetCandidateAlerts } from "../../src/piset/engine.js";

const rows=[
 {geo_code:"GEO-A",geo_label:"Zona A",source_code:"INEGI_EIC",measure_code:"population",dimension_code:"none",dimension_value:"all",value:10000,unit_code:"person",period_end:"2026-12-31"},
 {geo_code:"GEO-A",geo_label:"Zona A",source_code:"SINAVE_SUIVE",denominator_source_code:"INEGI_EIC",measure_code:"incident_cases",dimension_code:"condition_code",dimension_value:"N18",case_definition_ref:"ckd.v1",value:30,unit_code:"case",period_end:"2026-12-31"}
];
test("does not classify different dimensions as duplicate numerator cohorts",()=>{
 const distinctDimensions=[
  {...rows[1],dimension_code:"condition_code"},
  {...rows[1],dimension_code:"age_band"}
 ];
 const alerts=buildPisetCandidateAlerts(distinctDimensions);
 assert.equal(alerts.some(item=>item.alert_code==="EPI_NUMERATOR_DUPLICATE_CANDIDATE"),false);
});

test("does not emit the retired mean-standard-deviation temporal alert",()=>{
 const history=Array.from({length:8},(_,index)=>{
  const month=String(index+1).padStart(2,"0");
  const start="2025-"+month+"-01";
  const end=new Date(Date.UTC(2025,index+1,0)).toISOString().slice(0,10);
  return {...rows[1],period_start:start,period_end:end,value:10+(index%3)};
 });
 const current={...rows[1],period_start:"2025-09-01",period_end:"2025-09-30",value:35};
 const alerts=buildPisetCandidateAlerts([...history,current]);
 assert.equal(alerts.some(item=>item.alert_code==="EPI_TEMPORAL_INCREASE_CANDIDATE"),false);
});

test("computes crude rate only when a compatible denominator exists",()=>{
 const result=buildPisetOverview(rows);
 assert.equal(result.totals.population,10000);
 assert.equal(result.disease_rates[0].rate_per_100000,300);
 assert.equal(result.disease_rates[0].source_code,"SINAVE_SUIVE");
 assert.equal(result.disease_rates[0].denominator_source_code,"INEGI_EIC");
});
test("does not fabricate a rate when population denominator is absent",()=>{
 const result=buildPisetOverview([rows[1]]);
 assert.equal(result.disease_rates[0].rate_per_100000,null);
 const alerts=buildPisetCandidateAlerts([rows[1]]);
 assert.equal(alerts.length,1);
 assert.equal(alerts[0].alert_code,"EPI_DENOMINATOR_MISSING");
});
test("keeps period and geographic count units explicit",()=>{
 const result=buildPisetOverview(rows);
 assert.equal(result.as_of,"2026-12-31");
 assert.ok(result.geography.every(item=>item.geography_code==="GEO-A"));
 const diseaseGeography=result.geography.find(item=>item.source_code==="SINAVE_SUIVE");
 const populationGeography=result.geography.find(item=>item.source_code==="INEGI_EIC");
 assert.equal(diseaseGeography.incident_cohort_memberships,30);
 assert.equal(populationGeography.incident_cohort_memberships,0);
 assert.equal(result.geography.length,2);
});

test("does not combine denominators or totals across geographic levels",()=>{
 const mixed=[
  {...rows[0],geography_level:"municipality"},
  {...rows[1],geography_level:"municipality"},
  {...rows[0],geo_code:"STATE-22",geo_label:"Querétaro estatal",geography_level:"state",value:50000}
 ];
 const result=buildPisetOverview(mixed);
 assert.equal(result.aggregation_state,"requires_data_review");
 assert.equal(result.totals.population,null);
 assert.equal(result.disease_rates[0].population,10000);
});
test("does not present sums of different disease cohorts as unique people",()=>{
 const multiple=[...rows,{...rows[1],dimension_value:"I10",value:20}];
 const result=buildPisetOverview(multiple);
 assert.equal(result.totals.incident_cases,null);
 assert.equal(result.disease_rates.length,2);
});
test("budget overrun creates an explainable candidate, not an automatic finding",()=>{
 const finance=[
  {geo_code:"GEO-A",geo_label:"Zona A",geography_level:"municipality",measure_code:"budget_mxn",dimension_code:"none",dimension_value:"all",value:100000,unit_code:"MXN",period_start:"2026-01-01",period_end:"2026-12-31"},
  {geo_code:"GEO-A",geo_label:"Zona A",geography_level:"municipality",measure_code:"expenditure_mxn",dimension_code:"none",dimension_value:"all",value:115000,unit_code:"MXN",period_start:"2026-01-01",period_end:"2026-12-31"}
 ];
 const alerts=buildPisetCandidateAlerts(finance);
 assert.equal(alerts[0].alert_code,"ECON_EXPENDITURE_ABOVE_BUDGET_CANDIDATE");
 assert.equal(alerts[0].evidence.variance_mxn,15000);
});

test("does not select one of conflicting population denominators",()=>{
 const duplicatePopulation=[...rows,{...rows[0],value:12000}];
 const result=buildPisetOverview(duplicatePopulation);
 assert.equal(result.disease_rates[0].rate_per_100000,null);
 assert.equal(result.disease_rates[0].denominator_status,"ambiguous");
 assert.equal(result.totals.population,null);
 const alerts=buildPisetCandidateAlerts(duplicatePopulation);
 assert.ok(alerts.some(item=>item.alert_code==="EPI_DENOMINATOR_AMBIGUOUS"));
});

test("keeps indicator domains at their own reporting frequencies",()=>{
 const annualPopulation={...rows[0],period_start:"2025-01-01",period_end:"2025-12-31"};
 const monthlyCases={...rows[1],period_start:"2026-11-01",period_end:"2026-11-30"};
 const result=buildPisetOverview([annualPopulation,monthlyCases]);
 assert.equal(result.totals.population,10000);
 assert.equal(result.totals.incident_cases,30);
 assert.equal(result.measure_totals.population.period_end,"2025-12-31");
 assert.equal(result.measure_totals.incident_cases.period_end,"2026-11-30");
 assert.equal(result.disease_rates[0].rate_per_100000,null);
 assert.equal(result.disease_rates[0].denominator_status,"missing");
});
test("does not produce a pooled financial alert across different source systems",()=>{
 const finance=[
  {source_code:"ERP_A",geo_code:"GEO-A",geo_label:"Zona A",geography_level:"municipality",measure_code:"budget_mxn",dimension_code:"cost_center_code",dimension_value:"CC-01",value:100000,unit_code:"MXN",period_start:"2026-01-01",period_end:"2026-12-31"},
  {source_code:"ERP_B",geo_code:"GEO-A",geo_label:"Zona A",geography_level:"municipality",measure_code:"expenditure_mxn",dimension_code:"cost_center_code",dimension_value:"CC-01",value:115000,unit_code:"MXN",period_start:"2026-01-01",period_end:"2026-12-31"}
 ];
 assert.equal(buildPisetCandidateAlerts(finance).length,0);
});

test("aggregates workforce, pharmacy, equipment and access snapshots without mixing units",()=>{
 const shared={geo_code:"GEO-A",geo_label:"Zona A",geography_level:"municipality",
  source_code:"INSTITUTION_AGGREGATE",period_start:"2026-01-01",period_end:"2026-12-31"};
 const measures=[
  {...shared,measure_code:"staff_fte",dimension_code:"resource_type",dimension_value:"all_staff",value:22.5,unit_code:"fte"},
  {...shared,measure_code:"equipment_units",dimension_code:"resource_type",dimension_value:"diagnostic_equipment",value:8,unit_code:"equipment"},
  {...shared,measure_code:"stock_units",dimension_code:"medication_class",dimension_value:"MED_CLASS_A",value:150,unit_code:"unit"},
  {...shared,measure_code:"dispensed_units",dimension_code:"medication_class",dimension_value:"MED_CLASS_A",value:44,unit_code:"unit"},
  {...shared,measure_code:"prescribed_units",dimension_code:"medication_class",dimension_value:"MED_CLASS_A",value:60,unit_code:"unit"},
  {...shared,measure_code:"accessible_population",dimension_code:"none",dimension_value:"all",value:5000,unit_code:"person"},
  {...shared,measure_code:"population_travel_time_gt_30m",dimension_code:"none",dimension_value:"all",value:1200,unit_code:"person"},
  {...shared,measure_code:"travel_time_minutes",dimension_code:"none",dimension_value:"median",value:35,unit_code:"minutes"}
 ];
 const result=buildPisetOverview(measures);
 const byMeasure=Object.fromEntries(result.resource_measure_rows.map(item=>[item.measure_code,item.value]));
 assert.equal(byMeasure.staff_fte,22.5);
 assert.equal(byMeasure.equipment_units,8);
 assert.equal(byMeasure.stock_units,150);
 assert.equal(byMeasure.dispensed_units,44);
 assert.equal(byMeasure.prescribed_units,60);
 assert.equal(byMeasure.accessible_population,5000);
 assert.equal(byMeasure.population_travel_time_gt_30m,1200);
 assert.equal(byMeasure.travel_time_minutes,35);
 assert.equal(result.measure_totals.accessible_population.value,5000);
 assert.equal(result.measure_totals.population_travel_time_gt_30m.value,1200);
 assert.ok(result.non_pooled_measures.includes("staff_fte"));
 assert.ok(result.non_pooled_measures.includes("equipment_units"));
 assert.ok(result.non_pooled_measures.includes("stock_units"));
});

test("keeps pharmacy classes separate instead of pooling unlike inventory units",()=>{
 const shared={geo_label:"Zona A",geography_level:"municipality",source_code:"INSTITUTION_AGGREGATE",
  measure_code:"stock_units",dimension_code:"medication_class",unit_code:"unit",
  period_start:"2026-01-01",period_end:"2026-12-31"};
 const rows=[
  {...shared,geo_code:"GEO-A",dimension_value:"ANTIBIOTIC_A",value:10},
  {...shared,geo_code:"GEO-B",dimension_value:"ANTIBIOTIC_A",value:20},
  {...shared,geo_code:"GEO-A",dimension_value:"ANTIBIOTIC_B",value:5},
  {...shared,geo_code:"GEO-B",dimension_value:"ANTIBIOTIC_B",value:15}
 ];
 const result=buildPisetOverview(rows);
 assert.equal(result.measure_totals.stock_units,undefined);
 assert.ok(result.non_pooled_measures.includes("stock_units"));
 const rowsByKey=Object.fromEntries(result.resource_measure_rows.map(item=>[
  item.geography_code+"|"+item.dimension_value,item.value
 ]));
 assert.deepEqual(rowsByKey,{
  "GEO-A|ANTIBIOTIC_A":10,"GEO-B|ANTIBIOTIC_A":20,
  "GEO-A|ANTIBIOTIC_B":5,"GEO-B|ANTIBIOTIC_B":15
 });
 assert.equal(result.resource_measure_row_count,4);
 assert.equal(result.resource_measure_rows_truncated,false);
});

test("bounds resource snapshot rows fairly across domains and declares truncation",()=>{
 const measures=[
  ["staff_fte","resource_type","nursing","fte"],
  ["equipment_units","resource_type","CT_SCANNER","equipment"],
  ["stock_units","medication_class","MED_CLASS_A","unit"],
  ["dispensed_units","medication_class","MED_CLASS_A","unit"],
  ["prescribed_units","medication_class","MED_CLASS_A","unit"],
  ["accessible_population","none","all","person"],
  ["population_travel_time_gt_30m","none","all","person"],
  ["travel_time_minutes","none","median","minutes"]
 ];
 const rows=measures.flatMap(([measure_code,dimension_code,dimension_value,unit_code],measureIndex)=>
  Array.from({length:30},(_,index)=>({
   geo_code:"GEO-"+measureIndex+"-"+String(index).padStart(3,"0"),geo_label:"Zona "+index,
   geography_level:"municipality",source_code:"INSTITUTION_AGGREGATE",
   measure_code,dimension_code,dimension_value,value:measure_code==="staff_fte"?2.5:6,unit_code,
   period_start:"2026-01-01",period_end:"2026-12-31"
  }))
 );
 const result=buildPisetOverview(rows);
 assert.equal(result.resource_measure_row_count,240);
 assert.equal(result.resource_measure_rows.length,200);
 assert.equal(result.resource_measure_rows_truncated,true);
 for(const [measure_code] of measures){
  assert.equal(result.resource_measure_rows.filter(item=>item.measure_code===measure_code).length,25);
 }
 const singleMeasure=buildPisetOverview(rows.filter(item=>item.measure_code==="equipment_units"));
 assert.equal(singleMeasure.resource_measure_row_count,30);
 assert.equal(singleMeasure.resource_measure_rows.length,25);
 assert.equal(singleMeasure.resource_measure_rows_truncated,true);
});

test("requires a declared denominator source and matches it exactly",()=>{
 const otherSourcePopulation={...rows[0],source_code:"CONAPO",value:20000};
 const result=buildPisetOverview([otherSourcePopulation,rows[1]]);
 assert.equal(result.disease_rates[0].rate_per_100000,null);
 assert.equal(result.disease_rates[0].denominator_status,"missing");
 const matchingPopulation={...rows[0],source_code:"INEGI_EIC",value:10000};
 const matched=buildPisetOverview([otherSourcePopulation,matchingPopulation,rows[1]]);
 assert.equal(matched.disease_rates[0].denominator_status,"unique");
 assert.equal(matched.disease_rates[0].rate_per_100000,300);
 const noReference={...rows[1],denominator_source_code:null};
 assert.equal(buildPisetOverview([matchingPopulation,noReference]).disease_rates[0].rate_per_100000,null);
});

test("withholds rates when the same numerator cohort is imported with conflicting denominator sources",()=>{
 const duplicate=[...rows,{...rows[1],denominator_source_code:"CONAPO"}];
 const result=buildPisetOverview(duplicate);
 assert.equal(result.disease_rates.length,2);
 assert.ok(result.disease_rates.every(item=>item.denominator_status==="ambiguous_numerator"));
 assert.ok(result.disease_rates.every(item=>item.rate_per_100000===null));
 assert.ok(result.data_quality_flags.includes("DUPLICATE_OR_CONFLICTING_DISEASE_NUMERATOR"));
 const alerts=buildPisetCandidateAlerts(duplicate);
 assert.ok(alerts.some(item=>item.alert_code==="EPI_NUMERATOR_DUPLICATE_CANDIDATE"));
});
