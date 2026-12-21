import test from "node:test";
import assert from "node:assert/strict";
import { buildPisetOverview, buildPisetCandidateAlerts } from "../../src/piset/engine.js";

const rows=[
 {geo_code:"GEO-A",geo_label:"Zona A",measure_code:"population",dimension_code:"none",dimension_value:"all",value:10000,unit_code:"person",period_end:"2026-12-31"},
 {geo_code:"GEO-A",geo_label:"Zona A",measure_code:"incident_cases",dimension_code:"condition_code",dimension_value:"N18",case_definition_ref:"ckd.v1",value:30,unit_code:"case",period_end:"2026-12-31"}
];
test("computes crude rate only when a compatible denominator exists",()=>{
 const result=buildPisetOverview(rows);
 assert.equal(result.totals.population,10000);
 assert.equal(result.disease_rates[0].rate_per_100000,300);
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
 assert.equal(result.geography[0].geography_code,"GEO-A");
 assert.equal(result.geography[0].incident_cohort_memberships,30);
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
