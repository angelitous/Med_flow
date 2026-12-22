import test from "node:test";
import assert from "node:assert/strict";
import {
  assertPatientCareTeamAssignmentCreate,
  assertCareTeamExpectedVersion,
  assertPatientCareTeamEnd
} from "../../src/patient-administration/care-team-contracts.js";

const workforceAssignmentId="2b6a78e8-7f04-46d4-9c71-6883d8a8d112";

test("care-team delegation accepts a bounded, supported clinician role",()=>{
  const validFrom=new Date(Date.now()+1000).toISOString();
  const validUntil=new Date(Date.now()+3600000).toISOString();
  assert.deepEqual(assertPatientCareTeamAssignmentCreate({
    workforce_assignment_id:workforceAssignmentId,
    care_role_code:"consulting_clinician",
    valid_from:validFrom,
    valid_until:validUntil
  }),{
    workforceAssignmentId,
    careRoleCode:"consulting_clinician",
    validFrom:new Date(validFrom).toISOString(),
    validUntil:new Date(validUntil).toISOString()
  });
});

test("care-team contracts reject client-selected identity, status and unknown fields",()=>{
  const body={
    workforce_assignment_id:workforceAssignmentId,
    care_role_code:"consulting_clinician",
    valid_from:new Date(Date.now()+1000).toISOString(),
    valid_until:null,
    issuer:"https://attacker.example/",
    subject:"forged-principal",
    status:"active"
  };
  assert.throws(()=>assertPatientCareTeamAssignmentCreate(body),error=>error.code==="UNKNOWN_FIELD");
});

test("care-team contracts reject unsupported roles and retroactive access grants",()=>{
  assert.throws(()=>assertPatientCareTeamAssignmentCreate({
    workforce_assignment_id:workforceAssignmentId,
    care_role_code:"hospital_admin",
    valid_from:new Date(Date.now()+1000).toISOString(),
    valid_until:null
  }),error=>error.code==="INVALID_CARE_ROLE");
  assert.throws(()=>assertPatientCareTeamAssignmentCreate({
    workforce_assignment_id:workforceAssignmentId,
    care_role_code:"consulting_clinician",
    valid_from:new Date(Date.now()-120000).toISOString(),
    valid_until:null
  }),error=>error.code==="INVALID_VALID_FROM");
});

test("care-team timestamps require an explicit timezone",()=>{
  assert.throws(()=>assertPatientCareTeamAssignmentCreate({
    workforce_assignment_id:workforceAssignmentId,
    care_role_code:"consulting_clinician",
    valid_from:new Date(Date.now()+1000).toISOString().slice(0,-1),
    valid_until:null
  }),error=>error.code==="INVALID_VALID_FROM");
});

test("covering clinician assignments require an explicit expiry",()=>{
  assert.throws(()=>assertPatientCareTeamAssignmentCreate({
    workforce_assignment_id:workforceAssignmentId,
    care_role_code:"covering_clinician",
    valid_from:new Date(Date.now()+1000).toISOString(),
    valid_until:null
  }),error=>error.code==="COVERAGE_EXPIRY_REQUIRED");
});

test("care-team lifecycle commands require positive optimistic versions and controlled end reasons",()=>{
  assert.equal(assertCareTeamExpectedVersion({expected_version:3}),3);
  assert.throws(()=>assertCareTeamExpectedVersion({expected_version:0}),error=>error.code==="INVALID_EXPECTED_VERSION");
  assert.deepEqual(assertPatientCareTeamEnd({expected_version:2,reason_code:"transferred"}),{
    expectedVersion:2,reasonCode:"transferred"
  });
  assert.throws(()=>assertPatientCareTeamEnd({expected_version:2,reason_code:"because"}),error=>error.code==="INVALID_END_REASON");
  assert.throws(()=>assertPatientCareTeamEnd({expected_version:2,reason_code:"care_completed",restored:true}),error=>error.code==="UNKNOWN_FIELD");
});
