import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

function compileValidator(schema) {
  const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
  addFormats(ajv);
  return ajv.compile(schema);
}

const schemaPath = "../../contracts/v1/hospital-service-definition.schema.json";
const base = {
  service_id: "6a0f6b1c-4c48-4f8d-9b20-6f15f2e6c001",
  code: "EMERGENCY_MEDICINE",
  name: "Emergency Medicine",
  service_type: "clinical",
  description: "Emergency assessment, stabilization and disposition.",
  lifecycle: "draft",
  institution_scope: {
    institution_id: "6a0f6b1c-4c48-4f8d-9b20-6f15f2e6c002",
    facility_ids: ["6a0f6b1c-4c48-4f8d-9b20-6f15f2e6c003"]
  },
  organizational_unit_refs: ["6a0f6b1c-4c48-4f8d-9b20-6f15f2e6c004"],
  capability_refs: ["6a0f6b1c-4c48-4f8d-9b20-6f15f2e6c005"],
  accountability: { owner_role_code: "emergency_service_director" },
  source_authority_refs: ["authority:adt:encounter"],
  definition_version: 1,
  created_at: "2026-12-18T12:00:00Z",
  created_by: "actor:registry-author"
};

test("hospital service definition schema accepts a valid draft", async () => {
  const schema = JSON.parse(await readFile(new URL(schemaPath, import.meta.url), "utf8"));
  const validate = compileValidator(schema);
  assert.equal(validate(base), true, JSON.stringify(validate.errors));
});

test("hospital service definition schema accepts active only with approval and activation evidence", async () => {
  const schema = JSON.parse(await readFile(new URL(schemaPath, import.meta.url), "utf8"));
  const validate = compileValidator(schema);
  const active = {
    ...base,
    lifecycle: "active",
    approved_at: "2026-12-18T13:00:00Z",
    approved_by: "actor:independent-approver",
    activation_at: "2026-12-18T14:00:00Z",
    activation_by: "actor:institutional-operator"
  };
  assert.equal(validate(active), true, JSON.stringify(validate.errors));
});

test("hospital service definition schema rejects missing scope, malformed identifiers and unknown fields", async () => {
  const schema = JSON.parse(await readFile(new URL(schemaPath, import.meta.url), "utf8"));
  const validate = compileValidator(schema);
  const invalid = [
    { ...base, institution_scope: { institution_id: "not-a-uuid", facility_ids: [] } },
    { ...base, code: "emergency medicine" },
    { ...base, unauthorized_writeback: true },
    { ...base, source_authority_refs: [] }
  ];
  for (const entry of invalid) {
    assert.equal(validate(entry), false, JSON.stringify(entry) + " was unexpectedly accepted");
  }
});

test("hospital service definition schema rejects approved or active states without required governance evidence", async () => {
  const schema = JSON.parse(await readFile(new URL(schemaPath, import.meta.url), "utf8"));
  const validate = compileValidator(schema);
  const invalid = [
    { ...base, lifecycle: "approved" },
    { ...base, lifecycle: "active", approved_at: "2026-12-18T13:00:00Z", approved_by: "actor:approver" }
  ];
  for (const entry of invalid) {
    assert.equal(validate(entry), false, JSON.stringify(entry) + " was unexpectedly accepted");
  }
});
