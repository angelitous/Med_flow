import test from "node:test";
import assert from "node:assert/strict";
import {
  assertStructuredIntakeImport,
  buildStructuredIntakePreview
} from "../../src/intake/structured-source-adapter.js";

const source = {
  system: "DEMO-HIS",
  record_id: "SRC-DEMO-003",
  version: "v1",
  observed_at: "2026-12-17T00:00:00Z"
};
const patient = {
  id: "DEMO-003",
  name: "Paciente DEMO-003",
  age: 37,
  sex: "F",
  unit: "Urgencias",
  encounter: "ENC-DEMO-1003",
  status: "Admisión pendiente"
};
const valid = {
  target_patient_id: "DEMO-003",
  patient_reference: "DEMO-003",
  synthetic: true,
  fields: {
    name: { value: "Paciente DEMO-003", source },
    age: { value: 37, source },
    service: { value: "Urgencias", source }
  }
};

test("structured source adapter validates field values and per-field provenance", () => {
  const command = assertStructuredIntakeImport(valid);
  const preview = buildStructuredIntakePreview(command, patient);
  assert.equal(preview.review_state, "pending_human_review");
  assert.equal(preview.fields.length, 3);
  assert.equal(preview.fields[0].comparison, "match");
  assert.equal(preview.fields[0].review_status, "candidate");
  assert.equal(preview.fields[0].provenance.source_system, "DEMO-HIS");
  assert.equal(preview.fields[0].provenance.source_record_version, "v1");
});

test("field candidates are marked discrepant and never silently overwrite the registry", () => {
  const changed = structuredClone(valid);
  changed.fields.name.value = "Nombre distinto";
  const command = assertStructuredIntakeImport(changed);
  const preview = buildStructuredIntakePreview(command, patient);
  assert.equal(preview.fields[0].comparison, "discrepancy");
  assert.equal(preview.fields[0].candidate_value, "Nombre distinto");
  assert.equal(preview.fields[0].current_value, "Paciente DEMO-003");
  assert.equal(patient.name, "Paciente DEMO-003");
});

test("non-synthetic packages, unknown fields and mismatched patient references are rejected", () => {
  assert.throws(() => assertStructuredIntakeImport({ ...valid, synthetic: false }), { code: "NON_SYNTHETIC_SOURCE_REJECTED" });
  assert.throws(() => assertStructuredIntakeImport({ ...valid, unexpected: true }), { code: "UNKNOWN_FIELD" });
  assert.throws(() => assertStructuredIntakeImport({ ...valid, patient_reference: "DEMO-004" }), { code: "PATIENT_REFERENCE_MISMATCH" });
});

test("invalid or unprovenanced candidates are rejected", () => {
  assert.throws(() => assertStructuredIntakeImport({
    ...valid, fields: { ...valid.fields, age: { value: 999, source } }
  }), { code: "INVALID_CANDIDATE_VALUE" });
  assert.throws(() => assertStructuredIntakeImport({
    ...valid, fields: { name: { value: "Paciente DEMO-003" } }
  }), { code: "INVALID_CANDIDATE_FIELD" });
  assert.throws(() => assertStructuredIntakeImport({
    ...valid, fields: { name: { value: "Paciente DEMO-003", source: { ...source, record_id: "REC-EXTERNAL-1" } } }
  }), { code: "INVALID_SOURCE_RECORD" });
});
