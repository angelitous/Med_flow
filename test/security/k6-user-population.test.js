import test from "node:test";
import assert from "node:assert/strict";
import {canReadPiset,expectedRolePopulation,roleForVirtualUser,ROLE_DISTRIBUTION,ROLE_READ_PATHS,PISET_READ_ROLES} from "../../security/k6/user-population.js";

test("synthetic hospital role mix sums to 100 percent",()=>{
  assert.equal(ROLE_DISTRIBUTION.reduce((total,item)=>total+item.sharePercent,0),100);
});

test("assigns exact deterministic role counts to 10000 concurrent virtual users",()=>{
  assert.deepEqual(expectedRolePopulation(10000),{
    doctor:3500,
    nurse:3000,
    admissions:1000,
    medical_records:700,
    pharmacy:700,
    quality:500,
    director:400,
    it_admin:200
  });
});

test("assigns every hospital role a valid read-only workspace route",()=>{
  assert.deepEqual(Object.keys(ROLE_READ_PATHS).sort(),ROLE_DISTRIBUTION.map(item=>item.role).sort());
  for(const path of Object.values(ROLE_READ_PATHS)) {
    assert.ok(path.startsWith("/api/"));
    assert.equal(path.includes("/journeys"),false);
  }
  assert.equal(ROLE_READ_PATHS.quality,"/api/piset/overview");
  assert.equal(ROLE_READ_PATHS.director,"/api/piset/overview");
  assert.equal(ROLE_READ_PATHS.it_admin,"/api/piset/overview");
});

test("allows only PISET-authorized DEMO roles to read the aggregate dashboard",()=>{
  assert.deepEqual(PISET_READ_ROLES,["director","quality","it_admin"]);
  for(const role of PISET_READ_ROLES)assert.equal(canReadPiset(role),true);
  for(const role of ["doctor","nurse","admissions","medical_records","pharmacy"]) {
    assert.equal(canReadPiset(role),false);
  }
});

test("repeats the same role distribution for each 100-user cohort",()=>{
  for(let id=1;id<=100;id++)assert.equal(roleForVirtualUser(id),roleForVirtualUser(id+100));
});

test("rejects invalid virtual user identifiers and population sizes",()=>{
  for(const id of [0,-1,1.5,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>roleForVirtualUser(id),RangeError);
  for(const count of [-1,1.5,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>expectedRolePopulation(count),RangeError);
});
