import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createPisetDemoService } from "../../src/piset/demo-service.js";

test("demo service exposes synthetic aggregates and review state",()=>{
 const service=createPisetDemoService();
 const overview=service.overview();
 assert.equal(overview.mode,"synthetic-demo");
 assert.equal(overview.overview.data_state,"available");
 assert.ok(overview.overview.totals.population>0);
 assert.equal(overview.operational_capacity.source_code,"DEMO_SYNTHETIC");
 assert.equal(overview.operational_capacity.status,"demo_synthetic_only");
 assert.equal(overview.operational_capacity.totals,null);
 assert.ok(overview.resource_integrations.some(item=>item.domain==="workforce"&&item.state==="aggregate_import_only"));
 assert.ok(overview.resource_integrations.some(item=>item.domain==="financial_ledger"&&item.state==="aggregate_import_only"));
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

test("bundled synthetic sample files produce a denominator-compatible crude ratio",async()=>{
 const service=createPisetDemoService();
 const population=JSON.parse(await readFile(new URL("../../public/samples/piset-demo-population.json",import.meta.url),"utf8"));
 const cases=JSON.parse(await readFile(new URL("../../public/samples/piset-demo-incident-cases.json",import.meta.url),"utf8"));
 assert.equal(service.import(population).observations_imported,1);
 assert.equal(service.import(cases).observations_imported,1);
 const overview=service.overview().overview;
 const row=overview.disease_rates.find(item=>item.geography_code==="QRO-DEMO-IMPORT");
 assert.ok(row);
 assert.equal(row.denominator_status,"unique");
 assert.equal(row.rate_per_100000,500);
});
