import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {createPostgresPool} from "../../src/infrastructure/postgres/pool.js";
import {resolveAuthorizationContext} from "../../src/infrastructure/identity/resolve-authorization-context.js";
import {createScimUser,getScimUser,patchScimUser,deleteScimUser,listWorkforceLifecycleProfiles,listWorkforceAccessBlocks,reviewWorkforceLifecycleProfile,reinstateWorkforceAccess} from "../../src/workforce/scim-repository.js";

const adminUrl=process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl=process.env.MEDFLOW_DATABASE_URL;
const canRun=Boolean(adminUrl&&runtimeUrl);

test("SCIM leaver events create a facility access block; rehire never restores roles or permissions automatically",{
  skip:canRun?false:"requires the disposable PostgreSQL service supplied by CI"
},async()=>{
  const admin=new Pool({connectionString:adminUrl,max:2,application_name:"medflow-scim-lifecycle-test-admin"});
  const app=createPostgresPool({...process.env,MEDFLOW_DB_POOL_MAX:"4"},{applicationName:"medflow-scim-lifecycle-test-runtime"});
  try{
    const tenantId=randomUUID(),facilityId=randomUUID();
    const issuer="https://issuer.scim.medflow.test/";
    const target="synthetic-target-"+randomUUID();
    const reviewerOne="synthetic-hr-reviewer-one-"+randomUUID();
    const reviewerTwo="synthetic-hr-reviewer-two-"+randomUUID();
    const reinstater="synthetic-hr-reinstater-"+randomUUID();
    const principals=[
      [target,"SCIM target synthetic"],
      [reviewerOne,"SCIM reviewer one"],
      [reviewerTwo,"SCIM reviewer two"],
      [reinstater,"SCIM reinstater"]
    ];
    await admin.query("INSERT INTO organization.tenants (id,code,name) VALUES ($1,$2,$3)",[tenantId,"scim-"+tenantId.slice(0,8),"Synthetic SCIM tenant"]);
    await admin.query("INSERT INTO organization.facilities (tenant_id,id,code,name) VALUES ($1,$2,$3,$4)",[tenantId,facilityId,"SCIM-FAC","Synthetic SCIM facility"]);
    for(const [subject,display] of principals){
      await admin.query("INSERT INTO identity.principals (issuer,subject,display_name) VALUES ($1,$2,$3)",[issuer,subject,display]);
      await admin.query("INSERT INTO identity.tenant_memberships (tenant_id,issuer,subject) VALUES ($1,$2,$3)",[tenantId,issuer,subject]);
      await admin.query("INSERT INTO identity.facility_memberships (tenant_id,facility_id,issuer,subject) VALUES ($1,$2,$3,$4)",[tenantId,facilityId,issuer,subject]);
    }
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id,facility_id,issuer,subject,role_code) VALUES "+
      "($1,$2,$3,$4,'synthetic_target_role'),($1,$2,$3,$5,'synthetic_hr_reviewer'),"+
      "($1,$2,$3,$6,'synthetic_hr_reviewer'),($1,$2,$3,$7,'synthetic_hr_reinstater')",
      [tenantId,facilityId,issuer,target,reviewerOne,reviewerTwo,reinstater]
    );
    const grants=[
      ["synthetic_target_role","patient.read"],
      ["synthetic_hr_reviewer","workforce.lifecycle.read"],
      ["synthetic_hr_reviewer","workforce.lifecycle.review"],
      ["synthetic_hr_reviewer","workforce.lifecycle.reinstate"],
      ["synthetic_hr_reinstater","workforce.lifecycle.read"],
      ["synthetic_hr_reinstater","workforce.lifecycle.reinstate"]
    ];
    for(const [role,permission] of grants){
      await admin.query(
        "INSERT INTO identity.role_permission_grants (tenant_id,role_code,permission_code,purpose_code,policy_version,approved_by_issuer,approved_by_subject,approved_at) "+
        "VALUES ($1,$2,$3,'operations','synthetic-scim-policy-v1',$4,$5,now())",
        [tenantId,role,permission,issuer,reviewerOne]
      );
    }

    const token=(subject)=>Object.freeze({
      issuer,subject,tokenJti:randomUUID(),clientId:"synthetic-scim-test",
      expiresAt:Math.floor(Date.now()/1000)+600
    });
    const context=(subject,permission)=>resolveAuthorizationContext({
      pool:app,verifiedToken:token(subject),tenantId,facilityId,
      purposeCode:"operations",permissionCode:permission
    });
    const connector={id:"hr-test",tenantId,facilityId};
    const createCommand={
      externalId:"HR-"+randomUUID(),userName:"employee.synthetic",
      displayName:"Empleado Sintético",givenName:"Empleado",familyName:"Sintético",
      jobTitle:"Médico",department:"Urgencias",employmentActive:true
    };
    const createKey="scim-create-event-"+randomUUID();
    const created=await createScimUser(app,connector,createCommand,{idempotencyKey:createKey});
    const replay=await createScimUser(app,connector,createCommand,{idempotencyKey:createKey});
    assert.equal(replay.id,created.id);
    assert.equal(replay.replayed,true);
    await assert.rejects(
      createScimUser(app,connector,{...createCommand,department:"Farmacia"},{idempotencyKey:createKey}),
      error=>error.code==="IDEMPOTENCY_KEY_REUSED"
    );
    assert.equal(created.employment_active,true);
    assert.equal(created.reviewed_version,0);

    const otherFacilityId=randomUUID();
    await admin.query("INSERT INTO organization.facilities (tenant_id,id,code,name) VALUES ($1,$2,$3,$4)",[tenantId,otherFacilityId,"SCIM-OTHER","Synthetic other facility"]);
    await assert.rejects(
      getScimUser(app,{id:connector.id,tenantId,facilityId:otherFacilityId},created.id),
      error=>error.code==="SCIM_USER_NOT_FOUND"&&error.status===404
    );

    const reviewOne=await context(reviewerOne,"workforce.lifecycle.review");
    const linked=await reviewWorkforceLifecycleProfile(app,reviewOne,{
      profileId:created.id,expectedVersion:created.record_version,issuer,subject:target
    });
    assert.equal(linked.identity_linked,true);
    assert.equal(linked.reviewed_version,created.record_version);

    const duplicateHrProfile=await createScimUser(app,connector,{
      externalId:"HR-DUPLICATE-"+randomUUID(),userName:"employee.duplicate",
      displayName:"Otra ficha sintética",givenName:"Otra",familyName:"Ficha",
      jobTitle:"Personal clínico",department:"Urgencias",employmentActive:true
    });
    await assert.rejects(
      reviewWorkforceLifecycleProfile(app,await context(reviewerTwo,"workforce.lifecycle.review"),{
        profileId:duplicateHrProfile.id,expectedVersion:duplicateHrProfile.record_version,issuer,subject:target
      }),
      error=>error.code==="WORKFORCE_IDENTITY_ALREADY_LINKED"&&error.status===409
    );

    const deleted=await deleteScimUser(app,connector,duplicateHrProfile.id,{
      idempotencyKey:"scim-delete-event-"+randomUUID(),
      ifMatch:'"'+duplicateHrProfile.record_version+"-"+duplicateHrProfile.last_payload_sha256.slice(0,12)+'"'
    });
    assert.equal(deleted.employment_active,false);
    assert.equal(deleted.replayed,false);

    const profiles=await listWorkforceLifecycleProfiles(app,await context(reviewerOne,"workforce.lifecycle.read"));
    assert.ok(profiles.some(profile=>profile.id===created.id&&profile.linked_subject===target));

    const patientContext=await context(target,"patient.read");
    assert.equal(patientContext.actorSubject,target);

    const currentEtag='"'+created.record_version+"-"+created.last_payload_sha256.slice(0,12)+'"';
    const staleEtag='"0-stale-version"';
    await assert.rejects(
      patchScimUser(app,connector,created.id,{
        externalId:created.external_id,userName:"employee.synthetic",
        displayName:"Empleado Sintético",givenName:"Empleado",familyName:"Sintético",
        jobTitle:"Médico",department:"Urgencias",employmentActive:false
      },{
        requestBody:{schemas:["urn:ietf:params:scim:api:messages:2.0:PatchOp"],Operations:[{op:"replace",path:"active",value:false}]},
        idempotencyKey:"scim-stale-etag-"+randomUUID(),ifMatch:staleEtag
      }),
      error=>error.code==="SCIM_PRECONDITION_FAILED"&&error.status===412
    );
    const inactive=await patchScimUser(app,connector,created.id,{
      externalId:created.external_id,userName:"employee.synthetic",
      displayName:"Empleado Sintético",givenName:"Empleado",familyName:"Sintético",
      jobTitle:"Médico",department:"Urgencias",employmentActive:false
    },{
      requestBody:{schemas:["urn:ietf:params:scim:api:messages:2.0:PatchOp"],Operations:[{op:"replace",path:"active",value:false}]},
      idempotencyKey:"scim-leaver-event-"+randomUUID(),ifMatch:currentEtag
    });
    assert.equal(inactive.employment_active,false);
    const blocked=await listWorkforceAccessBlocks(app,await context(reviewerOne,"workforce.lifecycle.read"));
    assert.ok(blocked.some(item=>item.profile_id===created.id&&item.subject===target));
    await assert.rejects(context(target,"patient.read"),e=>e.code==="UNAUTHENTICATED"||e.status===401);

    const rehire=await patchScimUser(app,connector,created.id,{
      externalId:created.external_id,userName:"employee.synthetic",
      displayName:"Empleado Sintético",givenName:"Empleado",familyName:"Sintético",
      jobTitle:"Médico",department:"Medicina Interna",employmentActive:true
    },{
      requestBody:{schemas:["urn:ietf:params:scim:api:messages:2.0:PatchOp"],Operations:[{op:"replace",path:"active",value:true}]},
      idempotencyKey:"scim-rehire-event-"+randomUUID(),
      ifMatch:'"'+inactive.record_version+"-"+inactive.last_payload_sha256.slice(0,12)+'"'
    });
    assert.equal(rehire.employment_active,true);
    await assert.rejects(context(target,"patient.read"),e=>e.code==="UNAUTHENTICATED"||e.status===401);

    const reviewerTwoContext=await context(reviewerTwo,"workforce.lifecycle.review");
    const reReviewed=await reviewWorkforceLifecycleProfile(app,reviewerTwoContext,{
      profileId:created.id,expectedVersion:rehire.record_version,issuer,subject:target
    });
    assert.equal(reReviewed.reviewed_version,rehire.record_version);
    const reviewerTwoReinstateContext=await context(reviewerTwo,"workforce.lifecycle.reinstate");
    await assert.rejects(
      reinstateWorkforceAccess(app,reviewerTwoReinstateContext,{
        blockId:blocked.find(x=>x.profile_id===created.id).id,expectedVersion:1,reasonCode:"rehire_verified"
      }),
      e=>e.code==="SEPARATION_OF_DUTIES_REQUIRED"&&e.status===403
    );
    const reinstaterContext=await context(reinstater,"workforce.lifecycle.reinstate");
    const activeRoleCount=await admin.query(
      "SELECT count(*)::int AS total FROM identity.role_bindings WHERE tenant_id=$1 AND facility_id=$2 AND issuer=$3 AND subject=$4 AND status='active'",
      [tenantId,facilityId,issuer,target]
    );
    assert.equal(activeRoleCount.rows[0].total,1);
    await assert.rejects(
      reinstateWorkforceAccess(app,reinstaterContext,{blockId:blocked.find(x=>x.profile_id===created.id).id,expectedVersion:1,reasonCode:"rehire_verified"}),
      e=>e.code==="ACCESS_REINSTATEMENT_REQUIRES_ROLE_REPROVISIONING"
    );
    await admin.query(
      "UPDATE identity.role_bindings SET status='suspended' WHERE tenant_id=$1 AND facility_id=$2 AND issuer=$3 AND subject=$4",
      [tenantId,facilityId,issuer,target]
    );
    const restored=await reinstateWorkforceAccess(app,reinstaterContext,{
      blockId:blocked.find(x=>x.profile_id===created.id).id,expectedVersion:1,reasonCode:"rehire_verified"
    });
    assert.equal(restored.status,"cleared");
    await assert.rejects(context(target,"patient.read"),e=>e.status===403);

    const audit=await admin.query(
      "SELECT count(*)::int AS total FROM audit.access_events WHERE tenant_id=$1 AND facility_id=$2 AND resource_type IN ('workforce_lifecycle_profile','workforce_access_block')",
      [tenantId,facilityId]
    );
    assert.ok(audit.rows[0].total>=3);
    const roleCountAfter=await admin.query(
      "SELECT count(*)::int AS total FROM identity.role_bindings WHERE tenant_id=$1 AND facility_id=$2 AND issuer=$3 AND subject=$4 AND status='active'",
      [tenantId,facilityId,issuer,target]
    );
    assert.equal(roleCountAfter.rows[0].total,0);
  }finally{
    await app.end();
    await admin.end();
  }
});
