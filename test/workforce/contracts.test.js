import test from "node:test";
import assert from "node:assert/strict";
import {assertCreateHospitalService,assertCreateWorkforceAssignment,assertExpectedVersion,assertWorkforceSuspension,assertServiceSelectorScope} from "../../src/workforce/contracts.js";
const serviceId="2b6a78e8-7f04-46d4-9c71-6883d8a8d112";
test("service definitions require stable code and supported type",()=>{assert.equal(assertCreateHospitalService({code:"MEDICINA_INTERNA",name:"Medicina Interna",service_type:"clinical"}).serviceType,"clinical");assert.throws(()=>assertCreateHospitalService({code:"medicine/internal",name:"Medicina Interna",service_type:"clinical"}),e=>e.code==="INVALID_SERVICE_CODE");});
test("workforce assignments require institutional issuer, service and a pre-authorized role",()=>{const c=assertCreateWorkforceAssignment({issuer:"https://identity.hospital.example/",subject:"subject-001",service_id:serviceId,display_name:"Persona sintética",workforce_role_code:"nurse",authorization_role_code:"nurse",job_title:"Enfermera general",valid_from:"2026-12-21T08:00:00.000Z",valid_until:"2027-01-21T08:00:00.000Z",credential_refs:[],source_code:"manual"});assert.equal(c.serviceId,serviceId);assert.throws(()=>assertCreateWorkforceAssignment({issuer:"javascript:alert(1)",subject:"x",service_id:serviceId,workforce_role_code:"nurse",authorization_role_code:"nurse",valid_from:"2026-12-21T08:00:00.000Z"}),e=>e.code==="INVALID_ISSUER");});
test("residents and interns require supervisor and credential references",()=>{const base={issuer:"https://identity.hospital.example/",subject:"resident-001",service_id:serviceId,workforce_role_code:"resident",authorization_role_code:"doctor",valid_from:"2026-12-21T08:00:00.000Z",credential_refs:[]};assert.throws(()=>assertCreateWorkforceAssignment(base),e=>e.code==="SUPERVISION_AND_CREDENTIALS_REQUIRED");assert.equal(assertCreateWorkforceAssignment({...base,credential_refs:["urn:medflow:credential:synthetic:resident-001"],supervisor_issuer:"https://identity.hospital.example/",supervisor_subject:"attending-001"}).supervisorSubject,"attending-001");});
test("validity, expected version and suspension reason are validated",()=>{assert.throws(()=>assertCreateWorkforceAssignment({issuer:"https://identity.hospital.example/",subject:"x",service_id:serviceId,workforce_role_code:"nurse",authorization_role_code:"nurse",valid_from:"2026-12-21T08:00:00.000Z",valid_until:"2026-12-20T08:00:00.000Z"}),e=>e.code==="INVALID_VALIDITY_RANGE");assert.equal(assertExpectedVersion({expected_version:4}),4);assert.throws(()=>assertExpectedVersion({expected_version:0}),e=>e.code==="INVALID_EXPECTED_VERSION");assert.deepEqual(assertWorkforceSuspension({expected_version:2,reason_code:"employment_change"}),{expectedVersion:2,reasonCode:"employment_change"});});

test("clinical patient, capture and workflow access require a verified service context",()=>{
 const service="2b6a78e8-7f04-46d4-9c71-6883d8a8d112";
 assert.doesNotThrow(()=>assertServiceSelectorScope("workforce.self.read",service,"operations"));
 assert.doesNotThrow(()=>assertServiceSelectorScope("organization.services.read",service,"operations"));
 assert.doesNotThrow(()=>assertServiceSelectorScope("patient.read",service,"treatment"));
 assert.doesNotThrow(()=>assertServiceSelectorScope("encounter.create",service,"treatment"));
 assert.throws(()=>assertServiceSelectorScope("patient.read",null,"treatment"),e=>e.code==="SERVICE_CONTEXT_REQUIRED"&&e.status===409);
 assert.throws(()=>assertServiceSelectorScope("encounter.create",null,"treatment"),e=>e.code==="SERVICE_CONTEXT_REQUIRED"&&e.status===409);
 assert.throws(()=>assertServiceSelectorScope("patient.read",service,"research"),e=>e.code==="PURPOSE_NOT_SUPPORTED"&&e.status===403);
 assert.doesNotThrow(()=>assertServiceSelectorScope("capture.import.create",service,"treatment"));
 assert.throws(()=>assertServiceSelectorScope("capture.import.create",null,"treatment"),e=>e.code==="SERVICE_CONTEXT_REQUIRED");
 assert.doesNotThrow(()=>assertServiceSelectorScope("workflow.task.read",service,"treatment"));
 assert.throws(()=>assertServiceSelectorScope("workflow.task.read",null,"treatment"),e=>e.code==="SERVICE_CONTEXT_REQUIRED");
 assert.doesNotThrow(()=>assertServiceSelectorScope("workflow.instance.start",null,"operations"));
 assert.throws(()=>assertServiceSelectorScope("patient.identity.adjudicate",service,"treatment"),e=>e.code==="SERVICE_DATA_SCOPE_NOT_IMPLEMENTED");
 assert.throws(()=>assertServiceSelectorScope("workforce.lifecycle.read",service,"operations"),e=>e.code==="SERVICE_SELECTOR_NOT_SUPPORTED");
});
