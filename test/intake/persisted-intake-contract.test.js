import test from "node:test";
import assert from "node:assert/strict";
import { assertPersistedIntakeImport } from "../../src/intake/persisted-intake-contract.js";

const patientId = "6b8a8471-46ac-42c9-9b1e-52ee5fa805b1";
const source = {
  system: "DEMO-HIS",
  record_id: "SRC-DEMO-INTAKE-01",
  version: "v1",
  observed_at: "2026-12-17T12:00:00Z"
};
const valid = {
  patient_id: patientId,
  synthetic: true,
  fields: {
    name: { value: "Paciente DEMO-001", source },
    age: { value: 37, source },
    sex: { value: "F", source },
    encounter: { value: "ENC-DEMO-001", source },
    service: { value: "Servicio DEMO-URG", source }
  }
};

test("persisted intake contract accepts opaque patient refs and fully sourced synthetic candidates", () => {
  const result = assertPersistedIntakeImport(valid);
  assert.equal(result.patient_id, patientId);
  assert.equal(result.encounter_id, null);
  assert.equal(result.fields.name.source.observed_at, "2026-12-17T12:00:00.000Z");
  assert.equal(Object.keys(result.fields).length, 5);
});

test("persisted intake rejects real-mode packages, PHI-shaped strings and unknown fields", () => {
  assert.throws(() => assertPersistedIntakeImport({ ...valid, synthetic: false }), { code: "NON_SYNTHETIC_SOURCE_REJECTED" });
  assert.throws(() => assertPersistedIntakeImport({ ...valid, unexpected: true }), { code: "UNKNOWN_FIELD" });
  const realName = structuredClone(valid);
  realName.fields.name.value = "Juan Perez";
  assert.throws(() => assertPersistedIntakeImport(realName), { code: "INVALID_CANDIDATE_VALUE" });
});

test("persisted intake rejects mismatched identifiers, unsupported fields and missing provenance", () => {
  assert.throws(() => assertPersistedIntakeImport({ ...valid, patient_id: "not-a-uuid" }), { code: "INVALID_PATIENT_ID" });
  assert.throws(() => assertPersistedIntakeImport({ ...valid, fields: { unknown: { value: "x", source } } }), { code: "UNKNOWN_CANDIDATE_FIELD" });
  assert.throws(() => assertPersistedIntakeImport({ ...valid, fields: { name: { value: "Paciente DEMO-001" } } }), { code: "INVALID_CANDIDATE_FIELD" });
  assert.throws(() => assertPersistedIntakeImport({ ...valid, fields: { name: { value: "Paciente DEMO-001", source: { ...source, record_id: "EXT-001" } } } }), { code: "INVALID_SOURCE_RECORD" });
});
