import test from "node:test";
import assert from "node:assert/strict";
import {
  SCIM_USER_SCHEMA,SCIM_ENTERPRISE_USER_SCHEMA,SCIM_PATCH_SCHEMA,
  assertScimUserCreate,applyScimPatch,scimUserResource,parseScimUserFilter
} from "../../src/workforce/scim-contracts.js";

const user={
  schemas:[SCIM_USER_SCHEMA,SCIM_ENTERPRISE_USER_SCHEMA],
  externalId:"hr-employee-0001",
  userName:"doctor.synthetic",
  displayName:"Persona Sintética",
  name:{givenName:"Persona",familyName:"Sintética"},
  title:"Médico adscrito",
  active:true,
  [SCIM_ENTERPRISE_USER_SCHEMA]:{department:"Urgencias"}
};
const profile={
  id:"33333333-3333-4333-8333-333333333333",
  external_id:"hr-employee-0001",user_name:"doctor.synthetic",
  display_name:"Persona Sintética",given_name:"Persona",family_name:"Sintética",
  job_title:"Médico adscrito",department:"Urgencias",employment_active:true,
  record_version:2,last_payload_sha256:"a".repeat(64),
  created_at:new Date("2026-12-21T00:00:00Z"),updated_at:new Date("2026-12-21T01:00:00Z")
};

test("SCIM User create maps only approved workforce attributes",()=>{
  const result=assertScimUserCreate(user);
  assert.equal(result.externalId,"hr-employee-0001");
  assert.equal(result.userName,"doctor.synthetic");
  assert.equal(result.department,"Urgencias");
  assert.equal(result.employmentActive,true);
  assert.throws(()=>assertScimUserCreate({...user,active:"false"}),e=>e.code==="INVALID_SCIM_ACTIVE");
  assert.throws(()=>assertScimUserCreate({...user,phoneNumbers:[{value:"555"}]}),e=>e.code==="UNSUPPORTED_SCIM_ATTRIBUTE");
  assert.throws(()=>assertScimUserCreate({...user,externalId:undefined}),e=>e.code==="EXTERNAL_ID_REQUIRED");
});
test("SCIM PATCH supports constrained employment and department attributes",()=>{
  const next=applyScimPatch(profile,{
    schemas:[SCIM_PATCH_SCHEMA],
    Operations:[
      {op:"replace",path:"active",value:false},
      {op:"replace",path:"title",value:"Jefe de guardia"},
      {op:"replace",path:SCIM_ENTERPRISE_USER_SCHEMA+":department",value:"Medicina Interna"}
    ]
  });
  assert.equal(next.employmentActive,false);
  assert.equal(next.jobTitle,"Jefe de guardia");
  assert.equal(next.department,"Medicina Interna");
  assert.equal(next.externalId,profile.external_id);
});
test("SCIM PATCH rejects unsupported paths and attempts to rewrite externalId",()=>{
  assert.throws(()=>applyScimPatch(profile,{schemas:[SCIM_PATCH_SCHEMA],Operations:[{op:"replace",path:"externalId",value:"new"}]}),e=>e.code==="IMMUTABLE_SCIM_ATTRIBUTE");
  assert.throws(()=>applyScimPatch(profile,{schemas:[SCIM_PATCH_SCHEMA],Operations:[{op:"move",path:"active",value:false}]}),e=>e.code==="INVALID_SCIM_PATCH");
  assert.throws(()=>applyScimPatch(profile,{schemas:[SCIM_PATCH_SCHEMA],Operations:[{op:"replace",path:"password",value:"x"}]}),e=>e.code==="INVALID_SCIM_PATH");
});
test("SCIM resources expose server-generated identifiers, version and location",()=>{
  const {resource,etag,location}=scimUserResource(profile,"https://medflow.example.test");
  assert.equal(resource.id,profile.id);
  assert.equal(resource.externalId,profile.external_id);
  assert.equal(resource.active,true);
  assert.equal(resource.meta.version,etag);
  assert.equal(resource.meta.location,location);
  assert.equal(new URL(location).pathname,"/scim/v2/Users/"+profile.id);
});
test("SCIM filters accept only exact externalId or userName equality filters",()=>{
  assert.deepEqual(parseScimUserFilter('externalId eq "hr-1"'),{attribute:"external_id",value:"hr-1"});
  assert.deepEqual(parseScimUserFilter('userName eq "Doctor.One"'),{attribute:"user_name",value:"Doctor.One"});
  assert.equal(parseScimUserFilter(null),null);
  assert.throws(()=>parseScimUserFilter('userName co "doc"'),e=>e.status===400);
});
test("SCIM ETags are strong validators and patch paths are case-insensitive",()=>{
  const {etag}=scimUserResource(profile,"https://medflow.example.test");
  assert.match(etag,/^"[^"]+"$/);
  assert.equal(etag.startsWith("W/"),false);
  const next=applyScimPatch(profile,{
    schemas:[SCIM_PATCH_SCHEMA],
    Operations:[{op:"replace",path:"NAME.GIVENNAME",value:"Persona Actualizada"}]
  });
  assert.equal(next.givenName,"Persona Actualizada");
});
