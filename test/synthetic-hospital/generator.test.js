import test from "node:test";
import assert from "node:assert/strict";
import { createSyntheticHospitalDataset } from "../../src/synthetic-hospital/generator.js";

test("dataset generation is deterministic for the same seed", () => {
  const first = createSyntheticHospitalDataset({ seed: 20261218, patientCount: 20 });
  const second = createSyntheticHospitalDataset({ seed: 20261218, patientCount: 20 });
  assert.deepEqual(first.patients, second.patients);
  assert.deepEqual(first.beds, second.beds);
  assert.deepEqual(first.bedCounts, second.bedCounts);
});

test("dataset has unique bed and patient identifiers and contains synthetic records only", () => {
  const dataset = createSyntheticHospitalDataset({ seed: 77 });
  assert.equal(dataset.beds.length, 1240);
  assert.equal(dataset.patients.length, 48);
  assert.equal(new Set(dataset.beds.map(item => item.id)).size, dataset.beds.length);
  assert.equal(new Set(dataset.patients.map(item => item.id)).size, dataset.patients.length);
  assert.ok(dataset.beds.every(item => item.synthetic === true));
  assert.ok(dataset.patients.every(item => item.synthetic === true && item.id.startsWith("SYN-PAT-")));
  assert.ok(dataset.patients.every(item => !Object.hasOwn(item, "name")));
  const assigned = dataset.patients.filter(item => item.bedId);
  const occupied = dataset.beds.filter(item => item.status === "occupied");
  assert.equal(occupied.length, assigned.length);
  assert.ok(occupied.every(bed => assigned.some(patient => patient.id === bed.patientId && patient.bedId === bed.id)));
  assert.ok(dataset.patients.filter(item => item.status === "admitted").every(item => item.bedId));
});
