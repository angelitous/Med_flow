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
 assert.equal(result.geography[0].incident_cases,30);
});
