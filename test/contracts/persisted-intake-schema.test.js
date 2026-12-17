import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

test("persisted supervised intake JSON Schema accepts only its synthetic contract", async () => {
  const schema = JSON.parse(await readFile(
    new URL("../../contracts/v1/persisted-intake-import.schema.json", import.meta.url), "utf8"
  ));
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  const source = {
    system: "DEMO-HIS",
    record_id: "SRC-DEMO-001",
    version: "v1",
    observed_at: "2026-12-17T12:00:00Z"
  };
  const valid = {
    patient_id: "6b8a8471-46ac-42c9-9b1e-52ee5fa805b1",
    encounter_id: null,
    synthetic: true,
    fields: {
      name: { value: "Paciente DEMO-001", source },
      age: { value: 37, source },
      sex: { value: "F", source },
      encounter: { value: "ENC-DEMO-001", source },
      service: { value: "Servicio DEMO-URG", source }
    }
  };
  assert.equal(validate(valid), true, JSON.stringify(validate.errors));
  assert.equal(validate({ ...valid, synthetic: false }), false);
  const invalidName = structuredClone(valid);
  invalidName.fields.name.value = "Real Person";
  assert.equal(validate(invalidName), false);
  const invalidSource = structuredClone(valid);
  invalidSource.fields.age.source.system = "EXTERNAL-HIS";
  assert.equal(validate(invalidSource), false);
});
