import test from "node:test";
import assert from "node:assert/strict";
import { createPisetDemoService } from "../../src/piset/demo-service.js";

test("demo service exposes synthetic aggregates and review state",()=>{
 const service=createPisetDemoService();
 const overview=service.overview();
 assert.equal(overview.mode,"synthetic-demo");
 assert.equal(overview.overview.data_state,"available");
 assert.ok(overview.overview.totals.population>0);
 const candidate=service.alerts()[0];
 const reviewed=service.review(candidate.id,{decision:"defer",expected_version:1,reason_code:"need_more_data",notes:"Revisar cobertura."});
 assert.equal(reviewed.alert.status,"deferred");
 assert.equal(reviewed.alert.record_version,2);
 assert.throws(()=>service.review(candidate.id,{decision:"defer",expected_version:1,reason_code:"need_more_data"}),{code:"ALERT_VERSION_CONFLICT"});
});
test("demo import records only aggregate rows",()=>{
 const service=createPisetDemoService();
 const command={source_code:"DEMO_SYNTHETIC",dataset_code:"population",period_start:"2026-01-01",period_end:"2026-12-31",
  geography_level:"municipality",rows:[{geo_code:"GEO-DEMO",geo_label:"Zona DEMO",measure_code:"population",
   dimension_code:"none",dimension_value:"all",value:5000,unit_code:"person"}]};
 const result=service.import(command);
 assert.equal(result.observations_imported,1);
 assert.equal(service.sources().batches[0].row_count,1);
});
