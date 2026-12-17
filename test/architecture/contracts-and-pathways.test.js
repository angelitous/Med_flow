import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");

test("v1 schemas remain present and v2 contracts are strict JSON Schema 2020-12", async () => {
  const files = [
    "../../contracts/v1/event-envelope.schema.json",
    "../../contracts/v1/workflow-task.schema.json",
    "../../contracts/v1/clinical-document.schema.json",
    "../../contracts/v1/capture-asset.schema.json",
    "../../contracts/v1/user-profile.schema.json",
    "../../contracts/v2/event-envelope.schema.json",
    "../../contracts/v2/workflow-task.schema.json"
  ];
  for (const path of files) {
    const schema = JSON.parse(await read(path));
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.equal(schema.type, "object");
    assert.equal(schema.additionalProperties, false);
    assert.ok(schema.required.length > 0);
  }
});

test("v2 event contract implements CloudEvents core attributes and MEDFLOW provenance", async () => {
  const schema = JSON.parse(await read("../../contracts/v2/event-envelope.schema.json"));
  for (const key of [
    "specversion", "id", "source", "type", "subject", "time",
    "datacontenttype", "dataschema", "tenantid", "facilityid",
    "aggregatetype", "aggregateid", "aggregateversion", "actorid",
    "actortype", "correlationid", "causationid", "recordedat",
    "classification", "data"
  ]) {
    assert.ok(schema.required.includes(key), "missing event contract field: " + key);
  }
  assert.ok(schema.properties.data.required.includes("payload_ref"));
  assert.ok(schema.properties.data.required.includes("sha256"));
});

test("v2 workflow contract models waiting, review, ownership and bounded automation", async () => {
  const schema = JSON.parse(await read("../../contracts/v2/workflow-task.schema.json"));
  assert.ok(schema.properties.status.enum.includes("waiting_external"));
  assert.ok(schema.properties.status.enum.includes("needs_human_review"));
  assert.deepEqual(schema.properties.automation_class.enum, ["A", "B", "C", "D"]);
  assert.ok(schema.required.includes("owner_id"));
  assert.ok(schema.required.includes("evidence_refs"));
  assert.ok(schema.required.includes("correlation_id"));
  assert.ok(schema.required.includes("idempotency_key"));
});

test("patient journey workflow preserves safe failure routes and invariants", async () => {
  const yaml = await read("../../pathways/v1/patient-journey-core.yaml");
  for (const marker of [
    "identity_resolution",
    "automatic_patient_merge",
    "waiting_external",
    "needs_human_review",
    "unknown_is_not_negative",
    "all_mutations_are_idempotent_and_version_checked",
    "repeated_failure"
  ]) {
    assert.ok(yaml.includes(marker), "missing pathway marker: " + marker);
  }
});
