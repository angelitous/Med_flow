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
 assert.equal(overview.operational_capacity.status,"not_connected");
 assert.equal(overview.operational_capacity.totals,null);
 assert.ok(overview.resource_integrations.some(item=>item.domain==="workforce"&&item.state==="aggregate_import_only"));
 assert.ok(overview.resource_integrations.some(item=>item.domain==="financial_ledger"&&item.state==="aggregate_import_only"));
 const candidate=service.alerts()[0];
 const reviewed=service.review(candidate.id,{decision:"defer",expected_version:1,reason_code:"need_more_data",notes:"Revisar cobertura."});
 assert.equal(reviewed.alert.status,"deferred");
 assert.equal(reviewed.alert.record_version,2);
 assert.throws(()=>service.review(candidate.id,{decision:"defer",expected_version:1,reason_code:"need_more_data"}),{code:"ALERT_VERSION_CONFLICT"});
});
test("demo PISET consumes a versioned synthetic capacity projection without patient-level data",()=>{
 const service=createPisetDemoService();
 const projection={
  classification:"SYNTHETIC_ONLY",sourceCode:"DEMO_SYNTHETIC",sourceSchema:"synthetic_demo",
  sourceTables:["hospitals","beds","bed_assignments","encounters"],
  projectionVersion:"medflow.synthetic-operations.piset-capacity.v1",
  reconciliation:{bedStatusDiscrepancies:0},
  geographyLevel:"facility",
  period:{kind:"point_in_time",snapshotAt:"2026-12-24T12:00:00.000Z",date:"2026-12-24"},
  hospitals:[
   {geoCode:"HOSPITAL-A",geoLabel:"Hospital A",provider:"SESEQ",municipality:"Querétaro",modelVersion:"v1",sourceReferences:["source-a"],capacityReferenceBeds:200,inventoryBeds:100,occupiedBeds:50,availableBeds:50,activeEncounters:20},
   {geoCode:"HOSPITAL-B",geoLabel:"Hospital B",provider:"IMSS",municipality:"Querétaro",modelVersion:"v1",sourceReferences:["source-b"],capacityReferenceBeds:150,inventoryBeds:100,occupiedBeds:40,availableBeds:60,activeEncounters:12},
   {geoCode:"HOSPITAL-C",geoLabel:"Hospital C",provider:"ISSSTE",municipality:"Querétaro",modelVersion:"v1",sourceReferences:["source-c"],capacityReferenceBeds:151,inventoryBeds:100,occupiedBeds:30,availableBeds:70,activeEncounters:10}
  ]
 };
 const result=service.overview({operationalProjection:projection});
 const capacity=result.operational_capacity;
 assert.equal(capacity.status,"connected_live_aggregate");
 assert.equal(capacity.projection_version,projection.projectionVersion);
 assert.equal(capacity.source_schema,"synthetic_demo");
 assert.equal(capacity.period.start,"2026-12-24");
 assert.equal(capacity.geography.level,"facility");
 assert.equal(capacity.denominator.measure,"inventoryBeds");
 assert.equal(capacity.denominator.value,300);
 assert.equal(capacity.totals.availableBeds,180);
 assert.equal(capacity.totals.occupiedBeds,120);
 assert.equal(capacity.hospitals.length,3);
 assert.equal(capacity.hospitals[0].source_version,"v1");
 assert.deepEqual(capacity.hospitals[0].source_references,["source-a"]);
 assert.equal(capacity.privacy.patient_level_fields_included,false);
 assert.equal(capacity.limitations.some(item=>item.includes("No epidemiological rate")),true);
});

test("PISET suppresses an entire metric across facilities when any small cell exists",()=>{
 const service=createPisetDemoService();
 const projection={
  classification:"SYNTHETIC_ONLY",sourceCode:"DEMO_SYNTHETIC",sourceSchema:"synthetic_demo",
  sourceTables:["hospitals","beds"],projectionVersion:"medflow.synthetic-operations.piset-capacity.v1",
  reconciliation:{bedStatusDiscrepancies:0},
  geographyLevel:"facility",period:{kind:"point_in_time",snapshotAt:"2026-12-24T12:00:00.000Z",date:"2026-12-24"},
  hospitals:[
   {geoCode:"A",geoLabel:"Hospital A",provider:"SESEQ",municipality:"Querétaro",modelVersion:"v1",sourceReferences:[],capacityReferenceBeds:100,inventoryBeds:100,occupiedBeds:10,availableBeds:90,activeEncounters:12},
   {geoCode:"B",geoLabel:"Hospital B",provider:"IMSS",municipality:"Querétaro",modelVersion:"v1",sourceReferences:[],capacityReferenceBeds:50,inventoryBeds:50,occupiedBeds:3,availableBeds:47,activeEncounters:8},
   {geoCode:"C",geoLabel:"Hospital C",provider:"ISSSTE",municipality:"Querétaro",modelVersion:"v1",sourceReferences:[],capacityReferenceBeds:50,inventoryBeds:50,occupiedBeds:10,availableBeds:40,activeEncounters:6}
  ]
 };
 const capacity=service.overview({operationalProjection:projection}).operational_capacity;
 assert.equal(capacity.status,"connected_live_aggregate_with_suppression");
 assert.equal(capacity.totals.occupiedBeds,null);
 assert.equal(capacity.hospitals[0].measures.occupiedBeds,null);
 assert.equal(capacity.hospitals[1].measures.occupiedBeds,null);
 assert.ok(capacity.privacy.suppressed_measures.includes("occupiedBeds"));
 assert.equal(capacity.totals.availableBeds,177);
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
