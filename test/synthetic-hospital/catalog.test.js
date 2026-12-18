import test from "node:test";
import assert from "node:assert/strict";
import { HOSPITAL_MODEL, assertHospitalModelIntegrity } from "../../src/synthetic-hospital/catalog.js";

test("synthetic hospital model reconciles locations and bed capacity", () => {
  const result = assertHospitalModelIntegrity();
  assert.equal(result.valid, true);
  assert.equal(result.buildingCount, 7);
  assert.equal(result.floorCount, 28);
  assert.equal(result.bedCapacity, 1240);
  assert.equal(result.departmentCount, HOSPITAL_MODEL.departments.length);
  assert.equal(result.networkSiteCount, 5);
});

test("the reference disclosure explicitly prevents a false hospital affiliation", () => {
  assert.match(HOSPITAL_MODEL.hospital.referenceDisclosure, /not a replica/i);
  assert.equal(HOSPITAL_MODEL.classification, "SYNTHETIC_ONLY");
});

test("invalid floor capacity is rejected", () => {
  const altered = structuredClone(HOSPITAL_MODEL);
  altered.buildings[0].floors[0].bedCapacity += 1;
  assert.throws(() => assertHospitalModelIntegrity(altered), /capacity does not reconcile/i);
});
