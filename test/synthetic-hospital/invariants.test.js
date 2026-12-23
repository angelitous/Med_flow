import test from "node:test";
import assert from "node:assert/strict";
import { assertBedPatientConservation } from "../../src/synthetic-hospital/invariants.js";

test("bed-patient conservation accepts a bijective occupied-bed assignment", () => {
  const result = assertBedPatientConservation({
    beds: [{ id: "BED-1", status: "occupied", patientId: "PAT-1" }],
    patients: [{ id: "PAT-1", status: "admitted", bedId: "BED-1" }]
  });
  assert.deepEqual(result, { patients: 1, beds: 1, occupiedBeds: 1, assignedPatients: 1 });
});

test("bed-patient conservation rejects phantom occupied beds", () => {
  assert.throws(() => assertBedPatientConservation({
    beds: [{ id: "BED-1", status: "occupied", patientId: null }],
    patients: []
  }), /OCCUPIED_BED_WITHOUT_PATIENT/);
});

test("bed-patient conservation rejects duplicate and mismatched assignments", () => {
  assert.throws(() => assertBedPatientConservation({
    beds: [{ id: "BED-1", status: "occupied", patientId: "PAT-1" }],
    patients: [{ id: "PAT-1", bedId: null }]
  }), /OCCUPIED_BED_PATIENT_MISMATCH/);
  assert.throws(() => assertBedPatientConservation({
    beds: [{ id: "BED-1", status: "occupied", patientId: "PAT-1" }],
    patients: [{ id: "PAT-1", bedId: "BED-1" }, { id: "PAT-1", bedId: "BED-1" }]
  }), /DUPLICATE_PATIENT_ID/);
  assert.throws(() => assertBedPatientConservation({
    beds: [{ id: "BED-1", status: "available", patientId: "PAT-1" }],
    patients: [{ id: "PAT-1", bedId: "BED-1" }]
  }), /NON_OCCUPIED_BED_HAS_PATIENT/);
});
