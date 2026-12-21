import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { Pool } from "pg";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { withAuthorizedTransaction } from "../../src/infrastructure/postgres/transaction.js";
import { createCoreV1Handler } from "../../src/http/core-v1-router.js";

const adminUrl=process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl=process.env.MEDFLOW_DATABASE_URL;
const sourceMetadata={
  source_version:"EIC-2025-table-v1",
  published_at:"2026-06-01T00:00:00Z",
  extracted_at:"2026-12-21T12:00:00Z",
  license_code:"PUBLIC_OFFICIAL",
  methodology_ref:"INEGI-EIC-2025:table-population",
  coverage_note:"Tabla agregada de población municipal; universo y exclusiones documentados."
};

test("PISET PostgreSQL vertical enforces permissions, RLS, provenance, idempotency, small-cell constraints and human review",{
  skip:!adminUrl||!runtimeUrl?"requires disposable PostgreSQL and MEDFLOW_TEST_ADMIN_DATABASE_URL/MEDFLOW_DATABASE_URL":false
},async t=>{
  const admin=new Pool({connectionString:adminUrl,max:2,application_name:"medflow-piset-admin-test"});
  const app=createPostgresPool({...process.env,MEDFLOW_DB_POOL_MAX:"3"},{applicationName:"medflow-piset-runtime-test"});
  let server;
  try{
    const tenantA=randomUUID(),tenantB=randomUUID();
    const facilityA=randomUUID(),facilityB=randomUUID();
    const issuer="https://issuer.medflow.test/";
    const subject="piset-steward-"+randomUUID();
    const token=Object.freeze({issuer,subject,tokenJti:randomUUID(),clientId:"medflow-piset-test",
      expiresAt:Math.floor(Date.now()/1000)+300});

    await admin.query(
      "INSERT INTO organization.tenants (id,code,name) VALUES ($1,$2,'PISET test A'),($3,$4,'PISET test B')",
      [tenantA,"piset-a-"+tenantA.slice(0,8),tenantB,"piset-b-"+tenantB.slice(0,8)]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id,id,code,name) VALUES ($1,$2,'piset-a','PISET facility A'),($3,$4,'piset-b','PISET facility B')",
      [tenantA,facilityA,tenantB,facilityB]
    );
    await admin.query(
      "INSERT INTO identity.principals (issuer,subject,display_name) VALUES ($1,$2,'Synthetic PISET data steward')",
      [issuer,subject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id,issuer,subject) VALUES ($1,$3,$4),($2,$3,$4)",
      [tenantA,tenantB,issuer,subject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id,facility_id,issuer,subject) VALUES ($1,$2,$5,$6),($3,$4,$5,$6)",
      [tenantA,facilityA,tenantB,facilityB,issuer,subject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id,facility_id,issuer,subject,role_code) VALUES ($1,$2,$5,$6,'piset_steward'),($3,$4,$5,$6,'piset_steward')",
      [tenantA,facilityA,tenantB,facilityB,issuer,subject]
    );
    for(const tenantId of [tenantA,tenantB]){
      for(const permissionCode of ["piset.read","piset.aggregate.import","piset.alert.review"]){
        await admin.query(
          "INSERT INTO identity.role_permission_grants (tenant_id,role_code,permission_code,purpose_code,policy_version,approved_by_issuer,approved_by_subject,approved_at) VALUES ($1,'piset_steward',$2,'operations','piset-test-policy-v1',$3,$4,now())",
          [tenantId,permissionCode,issuer,subject]
        );
      }
    }

    const createContext=async(tenantId,facilityId,permissionCode)=>resolveAuthorizationContext({
      pool:app,verifiedToken:token,tenantId,facilityId,purposeCode:"operations",permissionCode
    });
    const importContext=await createContext(tenantA,facilityA,"piset.aggregate.import");
    const readContext=await createContext(tenantA,facilityA,"piset.read");
    const reviewContext=await createContext(tenantA,facilityA,"piset.alert.review");

    const core=createCoreV1Handler({pool:app,verifyAccessToken:async bearer=>{
      if(bearer!=="a.b.c")throw Object.assign(new Error("Invalid test token"),{status:401,code:"AUTHENTICATION_FAILED"});
      return token;
    }});
    server=createServer((req,res)=>{void core(req,res,new URL(req.url,"http://127.0.0.1"));});
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    const base="http://127.0.0.1:"+server.address().port;
    const headers=(tenantId=tenantA,facilityId=facilityA)=>({
      authorization:"Bearer a.b.c","x-medflow-tenant-id":tenantId,
      "x-medflow-facility-id":facilityId,"x-medflow-purpose":"operations"
    });
    const importPopulation={
      source_code:"INEGI_EIC",dataset_code:"population",source_metadata:sourceMetadata,
      period_start:"2025-01-01",period_end:"2025-12-31",geography_level:"municipality",
      rows:[{geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"population",
        dimension_code:"none",dimension_value:"all",value:12000,unit_code:"person"}]
    };
    const importKey=randomUUID();
    const first=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(),"content-type":"application/json","idempotency-key":importKey},
      body:JSON.stringify(importPopulation)});
    assert.equal(first.status,201);
    const firstPayload=await first.json();
    const batchId=firstPayload.data.batch.id;
    assert.ok(batchId);

    const replay=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(),"content-type":"application/json","idempotency-key":importKey},
      body:JSON.stringify(importPopulation)});
    assert.equal(replay.status,200);
    assert.equal((await replay.json()).data.batch.id,batchId);

    const conflicting=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(),"content-type":"application/json","idempotency-key":importKey},
      body:JSON.stringify({...importPopulation,rows:[{...importPopulation.rows[0],value:13000}]})});
    assert.equal(conflicting.status,409);

    const tinyCell=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(),"content-type":"application/json","idempotency-key":randomUUID()},
      body:JSON.stringify({...importPopulation,rows:[{...importPopulation.rows[0],value:4}]})});
    assert.equal(tinyCell.status,422);
    assert.equal((await tinyCell.json()).error.code,"SMALL_CELL_SUPPRESSION_REQUIRED");

    await assert.rejects(
      withAuthorizedTransaction(app,importContext,client=>client.query(
        "INSERT INTO intelligence.piset_observations (tenant_id,facility_id,purpose_code,batch_id,row_number,geography_level,geography_code,geography_label,measure_code,dimension_code,dimension_value,value_numeric,unit_code,period_start,period_end) VALUES ($1,$2,'operations',$3,999,'municipality','22-999','Zona pequeña','population','none','all',4,'person','2025-01-01','2025-12-31')",
        [tenantA,facilityA,batchId]
      )),
      error=>error.code==="23514"&&error.constraint==="piset_observations_small_cell_suppression_check"
    );

    await assert.rejects(
      withAuthorizedTransaction(app,importContext,client=>client.query(
        "INSERT INTO intelligence.piset_observations (tenant_id,facility_id,purpose_code,batch_id,row_number,geography_level,geography_code,geography_label,measure_code,dimension_code,dimension_value,value_numeric,unit_code,period_start,period_end) VALUES ($1,$2,'operations',$3,998,'municipality','22-998','Contacto 4421234567','population','none','all',12000,'person','2025-01-01','2025-12-31')",
        [tenantA,facilityA,batchId]
      )),
      error=>error.code==="23514"&&error.constraint==="piset_observations_geography_label_no_identifiers_check"
    );
    await assert.rejects(
      admin.query("UPDATE intelligence.piset_import_batches SET methodology_ref='personal.contact@example.org' WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",[tenantA,facilityA,batchId]),
      error=>error.code==="23514"&&error.constraint==="piset_batch_methodology_no_identifiers_check"
    );
    await assert.rejects(
      admin.query("UPDATE intelligence.piset_import_batches SET coverage_note='personal.contact@example.org' WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",[tenantA,facilityA,batchId]),
      error=>error.code==="23514"&&error.constraint==="piset_batch_metadata_no_identifiers_check"
    );

    const importDisease={
      source_code:"SINAVE_SUIVE",dataset_code:"disease_cases",
      source_metadata:{...sourceMetadata,source_version:"SINAVE-2025-v1",methodology_ref:"SINAVE-SUIVE:case-count-v1",
        coverage_note:"Conteo agregado sintético de validación; cobertura municipal especificada."},
      period_start:"2025-01-01",period_end:"2025-12-31",geography_level:"municipality",
      rows:[{geo_code:"22-999",geo_label:"Zona de vigilancia de prueba",measure_code:"incident_cases",
        dimension_code:"condition_code",dimension_value:"N18",value:12,unit_code:"case",
        case_definition_ref:"ckd.incidence.v1"}]
    };
    const diseaseResponse=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(),"content-type":"application/json","idempotency-key":randomUUID()},
      body:JSON.stringify(importDisease)});
    assert.equal(diseaseResponse.status,201);

    const overviewResponse=await fetch(base+"/core/v1/piset/overview",{headers:headers()});
    assert.equal(overviewResponse.status,200);
    const overview=(await overviewResponse.json()).data.overview;
    assert.equal(overview.totals.population,12000);
    assert.equal(overview.disease_rates[0].denominator_status,"missing");
    assert.equal(overview.disease_rates[0].rate_per_100000,null);

    const alertsResponse=await fetch(base+"/core/v1/piset/alerts",{headers:headers()});
    assert.equal(alertsResponse.status,200);
    const alert=(await alertsResponse.json()).data.find(item=>item.alert_code==="EPI_DENOMINATOR_MISSING");
    assert.ok(alert);
    assert.equal(alert.status,"candidate");

    const reviewResponse=await fetch(base+"/core/v1/piset/alerts/"+alert.id+"/reviews",{
      method:"POST",headers:{...headers(),"content-type":"application/json","idempotency-key":randomUUID()},
      body:JSON.stringify({decision:"defer",expected_version:alert.record_version,reason_code:"need_more_data",notes:"Esperar validación epidemiológica de denominador."})
    });
    assert.equal(reviewResponse.status,200);
    const reviewed=(await reviewResponse.json()).data;
    assert.equal(reviewed.alert.status,"deferred");
    assert.equal(reviewed.alert.record_version,alert.record_version+1);
    await assert.rejects(
      admin.query("UPDATE intelligence.piset_alert_reviews SET notes='personal.contact@example.org' WHERE alert_id=$1",[alert.id]),
      error=>error.code==="23514"&&error.constraint==="piset_alert_review_notes_no_identifiers_check"
    );

    const isolated=await fetch(base+"/core/v1/piset/overview",{headers:headers(tenantB,facilityB)});
    assert.equal(isolated.status,200);
    const isolatedOverview=(await isolated.json()).data.overview;
    assert.equal(isolatedOverview.data_state,"empty");
    assert.equal(isolatedOverview.source_rows,0);

    const audit=await admin.query(
      "SELECT action,resource_type FROM audit.access_events WHERE tenant_id=$1 AND facility_id=$2 AND resource_type IN ('piset_import_batch','piset_alert')",
      [tenantA,facilityA]
    );
    assert.ok(audit.rows.some(row=>row.action==="create"&&row.resource_type==="piset_import_batch"));
    assert.ok(audit.rows.some(row=>row.action==="update"&&row.resource_type==="piset_alert"));
    assert.ok(audit.rows.some(row=>row.action==="read"&&row.resource_type==="piset_import_batch"));
    assert.ok(audit.rows.some(row=>row.action==="read"&&row.resource_type==="piset_alert"));

    const sourceRead=await fetch(base+"/core/v1/piset/sources",{headers:headers()});
    assert.equal(sourceRead.status,200);
    const sourceData=(await sourceRead.json()).data;
    assert.ok(sourceData.imports.some(item=>item.source_code==="INEGI_EIC"&&item.source_version==="EIC-2025-table-v1"));
  }finally{
    if(server){const closed=once(server,"close");server.close();await closed;}
    await app.end();await admin.end();
  }
});
