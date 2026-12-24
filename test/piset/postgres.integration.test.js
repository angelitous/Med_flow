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
import { createPisetClinicalCaseRateImport } from "../../src/piset/repository.js";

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

    const createContext=async(tenantId,facilityId,permissionCode,purposeCode="operations")=>resolveAuthorizationContext({
      pool:app,verifiedToken:token,tenantId,facilityId,purposeCode,permissionCode
    });
    await admin.query(
      "INSERT INTO identity.role_permission_grants (tenant_id,role_code,permission_code,purpose_code,policy_version,approved_by_issuer,approved_by_subject,approved_at) VALUES ($1,'piset_steward','piset.read','quality','piset-test-policy-v1',$2,$3,now()),($1,'piset_steward','piset.aggregate.import','quality','piset-test-policy-v1',$2,$3,now())",
      [tenantA,issuer,subject]
    );
    const importContext=await createContext(tenantA,facilityA,"piset.aggregate.import");
    const readContext=await createContext(tenantA,facilityA,"piset.read");
    const qualityReadContext=await createContext(tenantA,facilityA,"piset.read","quality");
    const qualityImportContext=await createContext(tenantA,facilityA,"piset.aggregate.import","quality");
    const reviewContext=await createContext(tenantA,facilityA,"piset.alert.review");

    const governanceValidFrom="2026-01-01T00:00:00Z";
    const governanceApprovedAt="2025-12-01T00:00:00Z";
    const governanceValidUntil="2027-12-01T00:00:00Z";
    await admin.query(
      `INSERT INTO intelligence.piset_governance_source_versions
        (tenant_id,facility_id,source_code,dataset_code,source_version,status_code,quality_status,
         license_code,methodology_ref,valid_from,valid_until,approval_ref,approved_by,approved_at)
       VALUES
        ($1,$2,'SINAVE_SUIVE','disease_cases','SINAVE-RATE-2025-v1','approved','validated',
         'INSTITUTIONAL_AUTHORIZED','SINAVE-SUIVE:reference-confirmed-rate-v1',$3,$4,'qro-source-approval-sinave-v1','qro-source-committee',$5),
        ($1,$2,'INEGI_EIC','population','EIC-2025-v1','approved','validated',
         'PUBLIC_OFFICIAL','INEGI-EIC-2025:population-denominator-v1',$3,$4,'qro-source-approval-inegi-v1','qro-source-committee',$5)`,
      [tenantA,facilityA,governanceValidFrom,governanceValidUntil,governanceApprovedAt]
    );
    await admin.query(
      `INSERT INTO intelligence.piset_governance_case_definitions
        (tenant_id,facility_id,case_definition_ref,case_definition_version,condition_code,reference_standard,
         status_code,valid_from,valid_until,approval_ref,approved_by,approved_at)
       VALUES ($1,$2,'ckd.incidence.v1','1','N18','independent_expert_panel',
         'approved',$3,$4,'qro-case-definition-approval-ckd-v1','independent-qro-case-committee',$5)`,
      [tenantA,facilityA,governanceValidFrom,governanceValidUntil,governanceApprovedAt]
    );
    await admin.query(
      `INSERT INTO intelligence.piset_governance_secondary_use_authorizations
        (tenant_id,facility_id,authorization_ref,purpose_code,
         numerator_source_code,numerator_dataset_code,numerator_source_version,
         denominator_source_code,denominator_dataset_code,denominator_source_version,
         condition_code,geography_level,geography_scope_code,status_code,
         valid_from,valid_until,approval_ref,approved_by,approved_at)
       VALUES ($1,$2,'quality-authorization-qro-v1','quality',
         'SINAVE_SUIVE','disease_cases','SINAVE-RATE-2025-v1',
         'INEGI_EIC','population','EIC-2025-v1','N18','municipality','22-014','approved',
         $3,$4,'qro-secondary-use-approval-v1','qro-data-governance-committee',$5)`,
      [tenantA,facilityA,governanceValidFrom,governanceValidUntil,governanceApprovedAt]
    );
    await admin.query(
      `INSERT INTO intelligence.piset_governance_privacy_assessments
        (tenant_id,facility_id,privacy_assessment_ref,purpose_code,
         numerator_source_code,numerator_source_version,denominator_source_code,denominator_source_version,
         condition_code,geography_level,geography_scope_code,
         aggregate_only,patient_level_processing_permitted,minimum_cell_count,status_code,
         valid_from,valid_until,approval_ref,approved_by,approved_at)
       VALUES ($1,$2,'privacy-assessment-qro-v1','quality',
         'SINAVE_SUIVE','SINAVE-RATE-2025-v1','INEGI_EIC','EIC-2025-v1',
         'N18','municipality','22-014',true,false,5,'approved',
         $3,'2027-06-01T00:00:00Z','qro-privacy-approval-v1','qro-privacy-committee',$4)`,
      [tenantA,facilityA,governanceValidFrom,governanceApprovedAt]
    );
    await admin.query(
      `INSERT INTO intelligence.piset_governance_evidence_policies
        (tenant_id,facility_id,policy_version,purpose_code,minimum_cell_count,max_source_age_days,
         status_code,valid_from,valid_until,approval_ref,approved_by,approved_at)
       VALUES ($1,$2,'qro-case-rates-v1','quality',5,45,'approved',
         $3,$4,'qro-evidence-policy-approval-v1','institutional-epidemiology-committee',$5)`,
      [tenantA,facilityA,governanceValidFrom,governanceValidUntil,governanceApprovedAt]
    );

    const core=createCoreV1Handler({pool:app,verifyAccessToken:async bearer=>{
      if(bearer!=="a.b.c")throw Object.assign(new Error("Invalid test token"),{status:401,code:"AUTHENTICATION_FAILED"});
      return token;
    }});
    server=createServer((req,res)=>{void core(req,res,new URL(req.url,"http://127.0.0.1"));});
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    const base="http://127.0.0.1:"+server.address().port;
    const headers=(tenantId=tenantA,facilityId=facilityA,purpose="operations")=>({
      authorization:"Bearer a.b.c","x-medflow-tenant-id":tenantId,
      "x-medflow-facility-id":facilityId,"x-medflow-purpose":purpose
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

    await assert.rejects(
      withAuthorizedTransaction(app,importContext,client=>client.query(
        "INSERT INTO intelligence.piset_observations (tenant_id,facility_id,purpose_code,batch_id,row_number,geography_level,geography_code,geography_label,measure_code,dimension_code,dimension_value,value_numeric,unit_code,case_definition_ref,period_start,period_end) VALUES ($1,$2,'operations',$3,995,'municipality','22-014','Municipio de prueba','incident_cases','condition_code','N18',9,'case','ckd.no-denominator.v1','2025-01-01','2025-12-31')",
        [tenantA,facilityA,batchId]
      )),
      error=>error.code==="23514"&&error.constraint==="piset_observations_denominator_source_check"
    );

    const smallPharmacyImport={
      source_code:"INSTITUTION_AGGREGATE",dataset_code:"pharmacy_stock",
      source_metadata:{...sourceMetadata,source_version:"PHARMACY-SNAPSHOT-v1",methodology_ref:"HOSPITAL-PHARMACY:stock-snapshot-v1",
        coverage_note:"Conteo agregado de existencias por clase farmacológica; sin lote individual."},
      period_start:"2025-01-01",period_end:"2025-12-31",geography_level:"facility",
      rows:[{geo_code:"FACILITY-A",geo_label:"Farmacia agregada",measure_code:"stock_units",
        dimension_code:"medication_class",dimension_value:"MED_CLASS_A",value:4,unit_code:"unit"}]
    };
    const smallPharmacyResponse=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(),"content-type":"application/json","idempotency-key":randomUUID()},
      body:JSON.stringify(smallPharmacyImport)});
    assert.equal(smallPharmacyResponse.status,422);
    assert.equal((await smallPharmacyResponse.json()).error.code,"SMALL_CELL_SUPPRESSION_REQUIRED");
    await assert.rejects(
      withAuthorizedTransaction(app,importContext,client=>client.query(
        "INSERT INTO intelligence.piset_observations (tenant_id,facility_id,purpose_code,batch_id,row_number,geography_level,geography_code,geography_label,measure_code,dimension_code,dimension_value,value_numeric,unit_code,period_start,period_end) VALUES ($1,$2,'operations',$3,997,'facility','FACILITY-A','Farmacia agregada','stock_units','medication_class','MED_CLASS_A',4,'unit','2025-01-01','2025-12-31')",
        [tenantA,facilityA,batchId]
      )),
      error=>error.code==="23514"&&error.constraint==="piset_observations_small_cell_suppression_check"
    );

    const importDisease={
      source_code:"SINAVE_SUIVE",dataset_code:"disease_cases",
      source_metadata:{...sourceMetadata,source_version:"SINAVE-2025-v1",methodology_ref:"SINAVE-SUIVE:case-count-v1",
        coverage_note:"Conteo agregado sintético de validación; cobertura municipal especificada."},
      period_start:"2025-01-01",period_end:"2025-12-31",geography_level:"municipality",
      rows:[
        {geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"incident_cases",
          dimension_code:"condition_code",dimension_value:"N18",value:12,unit_code:"case",
          case_definition_ref:"ckd.incidence.v1",denominator_source_code:"INEGI_EIC"},
        {geo_code:"22-999",geo_label:"Zona de vigilancia de prueba",measure_code:"incident_cases",
          dimension_code:"condition_code",dimension_value:"N18",value:8,unit_code:"case",
          case_definition_ref:"ckd.incidence.v1",denominator_source_code:"INEGI_EIC"}
      ]
    };
    const diseaseResponse=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(),"content-type":"application/json","idempotency-key":randomUUID()},
      body:JSON.stringify(importDisease)});
    assert.equal(diseaseResponse.status,201);

    const directRateImport={
      source_code:"SINAVE_SUIVE",dataset_code:"disease_cases",
      source_metadata:{...sourceMetadata,source_version:"SINAVE-RATE-2025-v1",
        methodology_ref:"SINAVE-SUIVE:reference-confirmed-rate-v1",
        coverage_note:"Tasa municipal de incidencia con denominador y definicion aprobados."},
      period_start:"2025-01-01",period_end:"2025-12-31",geography_level:"municipality",
      rows:[{geo_code:"22-014",geo_label:"Municipio de prueba",measure_code:"incidence_rate_per_100k",
        dimension_code:"condition_code",dimension_value:"N18",value:100,unit_code:"cases_per_100k",
        case_definition_ref:"ckd.incidence.v1",case_definition_version:"1",
        denominator_source_code:"INEGI_EIC",denominator_source_version:"EIC-2025-v1",
        numerator_count:12,denominator_value:12000,evidence_policy_version:"qro-case-rates-v1",
        authorization_ref:"quality-authorization-qro-v1",authorization_expires_at:"2027-12-01T00:00:00Z",
        privacy_assessment_ref:"privacy-assessment-qro-v1",privacy_expires_at:"2027-06-01T00:00:00Z",
        case_definition_approved_by:"institutional-epidemiology-committee",
        case_definition_approved_at:"2026-12-01T00:00:00Z",
        reference_standard:"independent_expert_panel",reference_verdict:"confirmed_against_reference",
        source_watermark_at:"2026-12-20T12:00:00Z",
        evidence_policy_approved_by:"institutional-epidemiology-committee",
        evidence_policy_approved_at:"2026-12-01T00:00:00Z"}]
    };
    const directRateResponse=await fetch(base+"/core/v1/piset/imports",{method:"POST",
      headers:{...headers(tenantA,facilityA,"quality"),"content-type":"application/json","idempotency-key":randomUUID()},
      body:JSON.stringify(directRateImport)});
    assert.equal(directRateResponse.status,403);
    assert.equal((await directRateResponse.json()).error.code,"CLINICAL_CASE_RATE_PROJECTION_REQUIRED");

    const clinicalRateImport=await createPisetClinicalCaseRateImport(app,qualityImportContext,{
      rows:[{
        source_code:"SINAVE_SUIVE",dataset_code:"disease_cases",source_version:"SINAVE-RATE-2025-v1",
        denominator_source_code:"INEGI_EIC",denominator_source_version:"EIC-2025-v1",
        geography_level:"municipality",geo_code:"22-014",geo_label:"Municipio de prueba",
        period_start:"2025-01-01",period_end:"2025-12-31",condition_code:"N18",
        case_definition_ref:"ckd.incidence.v1",case_definition_version:"1",
        case_definition_status:"rejected",case_definition_approved_by:"caller-forged",
        case_definition_approved_at:"2026-12-22T00:00:00Z",
        incident_case_count:12,population_denominator:12000,
        authorization_purpose:"treatment",authorization_status:"revoked",
        authorization_ref:"quality-authorization-qro-v1",authorization_expires_at:"2020-01-01T00:00:00Z",
        privacy_status:"rejected",privacy_assessment_ref:"privacy-assessment-qro-v1",
        privacy_expires_at:"2020-01-01T00:00:00Z",
        reference_verdict:"confirmed_against_reference",reference_standard:"histopathology",
        source_quality_status:"rejected",source_watermark_at:"2026-12-22T12:00:00Z"
      }],
      policy:{version:"qro-case-rates-v1",approvedBy:"caller-forged",
        approvedAt:"2026-12-22T00:00:00Z",purposeCode:"quality",minimumCellCount:1000,maxSourceAgeDays:1},
      asOf:"2026-12-23T12:00:00Z",
      sourceMetadata:{...sourceMetadata,source_version:"SINAVE-RATE-2025-v1",
        extracted_at:"2026-12-23T12:00:00Z",license_code:"INSTITUTIONAL_AUTHORIZED",
        methodology_ref:"SINAVE-SUIVE:reference-confirmed-rate-v1",
        coverage_note:"Tasa municipal de incidencia con denominador y definicion aprobados."},
      idempotencyKey:randomUUID(),correlationId:randomUUID()
    });
    assert.equal(clinicalRateImport.imported,true);
    assert.equal(clinicalRateImport.projection.acceptedCount,1);
    const storedRate=await withAuthorizedTransaction(app,qualityReadContext,client=>client.query(
      "SELECT value_numeric::float8 AS rate,numerator_value,denominator_value,case_definition_version,denominator_source_code,denominator_source_version,evidence_policy_version,authorization_ref,authorization_expires_at,privacy_assessment_ref,privacy_expires_at,case_definition_approved_by,case_definition_approved_at,reference_verdict,evidence_policy_approved_by,evidence_policy_approved_at FROM intelligence.piset_observations WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='quality' AND measure_code='incidence_rate_per_100k' AND geography_code='22-014' AND period_end='2025-12-31'",
      [tenantA,facilityA]
    ));
    assert.equal(storedRate.rowCount,1);
    assert.equal(storedRate.rows[0].rate,100);
    assert.equal(Number(storedRate.rows[0].numerator_value),12);
    assert.equal(Number(storedRate.rows[0].denominator_value),12000);
    assert.equal(storedRate.rows[0].case_definition_approved_by,"independent-qro-case-committee",
      "case-definition approver must come from the persistent registry, not caller input");
    assert.equal(storedRate.rows[0].evidence_policy_approved_by,"institutional-epidemiology-committee",
      "evidence-policy approver must come from the persistent registry, not caller input");
    assert.equal(new Date(storedRate.rows[0].authorization_expires_at).toISOString(),"2027-12-01T00:00:00.000Z");
    assert.equal(new Date(storedRate.rows[0].privacy_expires_at).toISOString(),"2027-06-01T00:00:00.000Z");

    await assert.rejects(
      createPisetClinicalCaseRateImport(app,qualityImportContext,{
        rows:[{
          source_code:"SINAVE_SUIVE",dataset_code:"disease_cases",source_version:"SINAVE-RATE-2025-v1",
          denominator_source_code:"INEGI_EIC",denominator_source_version:"EIC-2025-v1",
          geography_level:"municipality",geo_code:"22-014",geo_label:"Municipio de prueba",
          period_start:"2025-01-01",period_end:"2025-12-31",condition_code:"N18",
          case_definition_ref:"ckd.incidence.v1",case_definition_version:"1",
          incident_case_count:12,population_denominator:12000,
          authorization_ref:"missing-authorization-v1",privacy_assessment_ref:"privacy-assessment-qro-v1",
          reference_verdict:"confirmed_against_reference",source_watermark_at:"2026-12-22T12:00:00Z"
        }],
        policy:{version:"qro-case-rates-v1"},asOf:"2026-12-23T12:00:00Z",
        sourceMetadata:{...sourceMetadata,source_version:"SINAVE-RATE-2025-v1",
          extracted_at:"2026-12-23T12:00:00Z",license_code:"INSTITUTIONAL_AUTHORIZED",
          methodology_ref:"SINAVE-SUIVE:reference-confirmed-rate-v1"},
        idempotencyKey:randomUUID(),correlationId:randomUUID()
      }),
      error=>error.code==="CLINICAL_CASE_GOVERNANCE_NOT_APPROVED"
    );
    const governanceVisibility=await withAuthorizedTransaction(app,qualityReadContext,client=>client.query(
      "SELECT count(*)::int AS count FROM intelligence.piset_governance_source_versions",
    ));
    assert.equal(governanceVisibility.rows[0].count,2);
    await assert.rejects(
      withAuthorizedTransaction(app,qualityImportContext,client=>client.query(
        "UPDATE intelligence.piset_governance_evidence_policies SET status_code='revoked' WHERE tenant_id=$1 AND facility_id=$2 AND policy_version='qro-case-rates-v1'",
        [tenantA,facilityA]
      )),
      error=>error.code==="42501",
      "runtime role must have no UPDATE privilege on institutional approval records"
    );
    const noRuntimeUpdate=await admin.query(
      "SELECT has_table_privilege('medflow_app','intelligence.piset_governance_evidence_policies','UPDATE') AS can_update"
    );
    assert.equal(noRuntimeUpdate.rows[0].can_update,false);
    assert.equal(storedRate.rows[0].case_definition_version,"1");
    assert.equal(storedRate.rows[0].denominator_source_code,"INEGI_EIC");
    assert.equal(storedRate.rows[0].denominator_source_version,"EIC-2025-v1");
    assert.equal(storedRate.rows[0].evidence_policy_version,"qro-case-rates-v1");
    assert.equal(storedRate.rows[0].authorization_ref,"quality-authorization-qro-v1");
    assert.equal(storedRate.rows[0].privacy_assessment_ref,"privacy-assessment-qro-v1");
    assert.equal(storedRate.rows[0].reference_verdict,"confirmed_against_reference");
    assert.equal(storedRate.rows[0].evidence_policy_approved_by,"institutional-epidemiology-committee");
    assert.ok(storedRate.rows[0].evidence_policy_approved_at);

    // Synthetic operational ledger: only facility-level aggregate counts may escape.
    const unitId=randomUUID(),roomId=randomUUID();
    const bedIds=Array.from({length:10},()=>randomUUID());
    const patientIds=Array.from({length:5},()=>randomUUID());
    const encounterIds=Array.from({length:5},()=>randomUUID());
    await admin.query(
      "INSERT INTO patient_administration.hospital_units (tenant_id,facility_id,id,code,name,status) VALUES ($1,$2,$3,'GEN','Unidad general','active')",
      [tenantA,facilityA,unitId]
    );
    await admin.query(
      "INSERT INTO patient_administration.rooms (tenant_id,facility_id,unit_id,id,code,name,status) VALUES ($1,$2,$3,$4,'R01','Sala de prueba','active')",
      [tenantA,facilityA,unitId,roomId]
    );
    await admin.query(
      "INSERT INTO patient_administration.beds (tenant_id,facility_id,room_id,id,code,operational_status) SELECT $1,$2,$3,bed_id,'B-'||ordinality::text,'available' FROM unnest($4::uuid[]) WITH ORDINALITY AS x(bed_id,ordinality)",
      [tenantA,facilityA,roomId,bedIds]
    );
    await admin.query(
      "INSERT INTO patient_administration.patients (tenant_id,id,display_reference,identity_state,status,record_version,created_by_issuer,created_by_subject) SELECT $1,patient_id,'DEMO-'||left(patient_id::text,8),'verified','active',1,$3,$4 FROM unnest($2::uuid[]) AS x(patient_id)",
      [tenantA,patientIds,issuer,subject]
    );
    await admin.query(
      "INSERT INTO patient_administration.patient_access_scopes (tenant_id,patient_id,facility_id,purpose_code,granted_by_issuer,granted_by_subject) SELECT $1,patient_id,$3,'treatment',$4,$5 FROM unnest($2::uuid[]) AS x(patient_id)",
      [tenantA,patientIds,facilityA,issuer,subject]
    );
    await admin.query(
      "INSERT INTO patient_administration.encounters (tenant_id,id,facility_id,patient_id,status,purpose_code,record_version,created_by_issuer,created_by_subject) SELECT $1,encounter_id,$2,patient_id,'in_progress','treatment',1,$4,$5 FROM unnest($3::uuid[],$6::uuid[]) AS x(encounter_id,patient_id)",
      [tenantA,facilityA,encounterIds,issuer,subject,patientIds]
    );
    await admin.query(
      "INSERT INTO patient_administration.bed_assignments (tenant_id,facility_id,encounter_id,bed_id,assigned_by_issuer,assigned_by_subject) SELECT $1,$2,encounter_id,bed_id,$5,$6 FROM unnest($3::uuid[],$4::uuid[]) AS x(encounter_id,bed_id)",
      [tenantA,facilityA,encounterIds,bedIds.slice(0,5),issuer,subject]
    );

    const overviewResponse=await fetch(base+"/core/v1/piset/overview",{headers:headers()});
    assert.equal(overviewResponse.status,200);
    const overviewPayload=(await overviewResponse.json()).data;
    const overview=overviewPayload.overview;
    assert.equal(overview.totals.population,12000);
    const matchedRate=overview.disease_rates.find(item=>item.geography_code==="22-014");
    assert.equal(matchedRate.denominator_status,"unique");
    assert.equal(matchedRate.rate_per_100000,100);
    assert.equal(matchedRate.source_code,"SINAVE_SUIVE");
    assert.equal(matchedRate.denominator_source_code,"INEGI_EIC");
    const missingRate=overview.disease_rates.find(item=>item.geography_code==="22-999");
    assert.equal(missingRate.denominator_status,"missing");
    assert.equal(missingRate.rate_per_100000,null);
    assert.equal(overviewPayload.operational_capacity.status,"available");
    assert.deepEqual(overviewPayload.operational_capacity.totals,{
      total_beds:10,functional_beds:10,occupied_beds:5,available_beds:5,blocked_beds:0,maintenance_beds:0
    });
    assert.equal(overviewPayload.operational_capacity.source_code,"MEDFLOW_BED_LEDGER");
    assert.deepEqual(Object.keys(overviewPayload.operational_capacity).sort(),
      ["observed_at","scope","source_code","source_watermark","status","totals"].sort());
    assert.equal(Object.hasOwn(overviewPayload.operational_capacity,"patient_id"),false);
    assert.equal(Object.hasOwn(overviewPayload.operational_capacity,"encounter_id"),false);
    assert.ok(overviewPayload.resource_integrations.some(item=>item.domain==="bed_capacity"&&item.state==="connected_live_aggregate"));
    assert.ok(overviewPayload.resource_integrations.some(item=>item.domain==="workforce"&&item.state==="aggregate_import_only"));

    // Application role cannot read assignment rows directly with piset.read.
    const directRows=await withAuthorizedTransaction(app,readContext,client=>
      client.query("SELECT encounter_id,bed_id FROM patient_administration.bed_assignments"));
    assert.equal(directRows.rowCount,0);
    await assert.rejects(
      withAuthorizedTransaction(app,readContext,client=>client.query("SET LOCAL ROLE medflow_piset_aggregator")),
      error=>error.code==="42501"
    );

    // A small cell forces complementary suppression of all facility totals.
    await admin.query("UPDATE patient_administration.beds SET operational_status='blocked' WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantA,facilityA,bedIds[9]]);
    const suppressedResponse=await fetch(base+"/core/v1/piset/overview",{headers:headers()});
    assert.equal(suppressedResponse.status,200);
    const suppressed=(await suppressedResponse.json()).data.operational_capacity;
    assert.equal(suppressed.status,"suppressed_small_cell");
    assert.equal(suppressed.totals,null);
    assert.equal(suppressed.suppression_threshold,5);

    // An active assignment on a blocked bed is a data-integrity conflict.
    // The projection must withhold every total until the source ledger is reconciled.
    await admin.query("UPDATE patient_administration.beds SET operational_status='blocked' WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantA,facilityA,bedIds[0]]);
    const reconciliationResponse=await fetch(base+"/core/v1/piset/overview",{headers:headers()});
    assert.equal(reconciliationResponse.status,200);
    const reconciliation=(await reconciliationResponse.json()).data.operational_capacity;
    assert.equal(reconciliation.status,"reconciliation_required");
    assert.equal(reconciliation.totals,null);
    assert.deepEqual(reconciliation.quality_flags,["ACTIVE_ASSIGNMENT_ON_BLOCKED_OR_MAINTENANCE_BED"]);

    const qualityOverviewResponse=await fetch(base+"/core/v1/piset/overview",{headers:headers(tenantA,facilityA,"quality")});
    assert.equal(qualityOverviewResponse.status,200);
    const qualityCapacity=(await qualityOverviewResponse.json()).data.operational_capacity;
    assert.equal(qualityCapacity.status,"purpose_restricted");
    assert.equal(qualityCapacity.totals,null);
    const qualitySourcesResponse=await fetch(base+"/core/v1/piset/sources",{headers:headers(tenantA,facilityA,"quality")});
    assert.equal(qualitySourcesResponse.status,200);
    const qualitySources=(await qualitySourcesResponse.json()).data;
    assert.ok(qualitySources.connected.some(item=>item.source_code==="MEDFLOW_BED_LEDGER"&&item.status==="purpose_restricted"));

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
    const isolatedPayload=(await isolated.json()).data;
    const isolatedOverview=isolatedPayload.overview;
    assert.equal(isolatedOverview.data_state,"empty");
    assert.equal(isolatedOverview.source_rows,0);
    assert.equal(isolatedPayload.operational_capacity.status,"not_provisioned");
    assert.equal(isolatedPayload.operational_capacity.totals,null);

    const audit=await admin.query(
      "SELECT action,resource_type FROM audit.access_events WHERE tenant_id=$1 AND facility_id=$2 AND resource_type IN ('piset_import_batch','piset_alert','piset_operational_capacity')",
      [tenantA,facilityA]
    );
    assert.ok(audit.rows.some(row=>row.action==="create"&&row.resource_type==="piset_import_batch"));
    assert.ok(audit.rows.some(row=>row.action==="update"&&row.resource_type==="piset_alert"));
    assert.ok(audit.rows.some(row=>row.action==="read"&&row.resource_type==="piset_import_batch"));
    assert.ok(audit.rows.some(row=>row.action==="read"&&row.resource_type==="piset_alert"));
    assert.ok(audit.rows.some(row=>row.action==="read"&&row.resource_type==="piset_operational_capacity"));

    const sourceRead=await fetch(base+"/core/v1/piset/sources",{headers:headers()});
    assert.equal(sourceRead.status,200);
    const sourceData=(await sourceRead.json()).data;
    assert.ok(sourceData.imports.some(item=>item.source_code==="INEGI_EIC"&&item.source_version==="EIC-2025-table-v1"));
    assert.ok(sourceData.registered.includes("MEDFLOW_BED_LEDGER"));
    assert.ok(sourceData.connected.some(item=>item.source_code==="MEDFLOW_BED_LEDGER"&&item.status==="live_adapter"));
  }finally{
    if(server){const closed=once(server,"close");server.close();await closed;}
    await app.end();await admin.end();
  }
});
