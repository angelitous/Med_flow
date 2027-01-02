import test from "node:test";
import assert from "node:assert/strict";
import { QUERETARO_HOSPITAL_PROFILES } from "../../src/synthetic-hospital/network-catalog.js";
import {
  buildActiveCensusFixturePlan,
  deterministicFixtureUuid
} from "../../src/synthetic-operations/load-census-fixture.js";

function profile(id, providerCode, capacity, occupancy) {
  return { id, providerCode, capacity: { censableBeds: capacity }, initialOccupancy: occupancy };
}

function bedsFor(hospitalId, capacities) {
  return capacities.flatMap(([serviceId, count]) =>
    Array.from({ length: count }, (_, index) => ({
      bed_id: hospitalId + "-" + serviceId + "-" + index,
      hospital_id: hospitalId,
      service_id: serviceId,
      bed_code: serviceId + "-" + String(index + 1).padStart(3, "0"),
      status: "available"
    }))
  );
}

test("Querétaro capacity and occupancy assumptions produce a 447-encounter synthetic census", () => {
  const expected = QUERETARO_HOSPITAL_PROFILES.map(item => ({
    provider: item.providerCode,
    capacity: item.capacity.censableBeds,
    occupancy: item.initialOccupancy,
    target: Math.round(item.capacity.censableBeds * item.initialOccupancy)
  }));
  assert.deepEqual(expected, [
    { provider: "SESEQ", capacity: 120, occupancy: 0.88, target: 106 },
    { provider: "IMSS", capacity: 291, occupancy: 0.91, target: 265 },
    { provider: "ISSSTE", capacity: 90, occupancy: 0.84, target: 76 }
  ]);
  assert.equal(expected.reduce((sum, item) => sum + item.target, 0), 447);
});

test("deterministic fixture UUIDs are stable RFC-4122 version-5 UUIDs", () => {
  const first = deterministicFixtureUuid("patient:LOAD-CENSUS-SESEQ-0001");
  assert.equal(first, deterministicFixtureUuid("patient:LOAD-CENSUS-SESEQ-0001"));
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first, deterministicFixtureUuid("encounter:LOAD-CENSUS-SESEQ-0001"));
});

test("allocates occupancy proportionally across services and remains repeatable", () => {
  const hospitals = [profile("hospital-a", "A", 10, 0.6)];
  const beds = bedsFor("hospital-a", [["IM", 6], ["SUR", 4]]);
  const first = buildActiveCensusFixturePlan(hospitals, beds);
  const second = buildActiveCensusFixturePlan(hospitals, beds);
  assert.equal(first.totalActiveEncounters, 6);
  assert.deepEqual(first.encounters, second.encounters);
  assert.equal(first.encounters.filter(item => item.serviceId === "IM").length, 4);
  assert.equal(first.encounters.filter(item => item.serviceId === "SUR").length, 2);
  assert.equal(new Set(first.encounters.map(item => item.bedId)).size, 6);
  assert.equal(new Set(first.encounters.map(item => item.patientId)).size, 6);
});

test("rejects missing, duplicated or capacity-mismatched synthetic beds", () => {
  const hospitals = [profile("hospital-a", "A", 3, 0.5)];
  const beds = bedsFor("hospital-a", [["IM", 3]]);
  assert.throws(() => buildActiveCensusFixturePlan(hospitals, beds.slice(0, 2)), /capacity/);
  assert.throws(() => buildActiveCensusFixturePlan(hospitals, [...beds, beds[0]]), /Duplicate/);
});
