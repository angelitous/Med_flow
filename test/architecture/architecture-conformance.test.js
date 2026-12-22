import test from "node:test";
import assert from "node:assert/strict";
import {
  inspectEventEnvelope,
  parseYamlInlineListMap,
  parseYamlObjectList,
  validateDependencyGraph,
  runConformance
} from "../../scripts/architecture-conformance.mjs";

test("parses the bounded-context profile used by the enterprise capability map", () => {
  const source = [
    "bounded_contexts:",
    "  - id: patient_identity",
    "    owner: patient_identity_domain",
    "    primary_data: patient_reference_and_adjudication",
    "    risk_class: critical",
    "    dependencies: [organization_tenancy, identity_authorization]",
    "  - id: workflow_task",
    "    owner: workflow_domain",
    "    primary_data: workflow_instance_and_task",
    "    risk_class: high",
    "    dependencies: []",
    ""
  ].join("\n");

  const contexts = parseYamlObjectList(source, "bounded_contexts");
  assert.equal(contexts.length, 2);
  assert.equal(contexts[0].id, "patient_identity");
  assert.deepEqual(contexts[0].dependencies, ["organization_tenancy", "identity_authorization"]);
  assert.equal(contexts[1].risk_class, "high");
});

test("parses product-to-context mappings without accepting an empty mapping", () => {
  const source = [
    "product_contexts:",
    "  medflow_os: [patient_identity, workflow_task]",
    "  medflow_research: [clinical_record_evidence]",
    ""
  ].join("\n");

  assert.deepEqual(parseYamlInlineListMap(source, "product_contexts"), {
    medflow_os: ["patient_identity", "workflow_task"],
    medflow_research: ["clinical_record_evidence"]
  });
});

test("detects unknown dependencies and dependency cycles", () => {
  const errors = validateDependencyGraph([
    { id: "alpha", dependencies: ["beta"] },
    { id: "beta", dependencies: ["alpha"] },
    { id: "gamma", dependencies: ["missing"] }
  ]);

  assert.ok(errors.some(error => error.includes('unknown dependency "missing"')));
  assert.ok(errors.some(error => error.includes("Dependency cycle detected")));
});

test("rejects patient-identifying and clinical content in v2 event envelopes", () => {
  const fields = [
    "specversion", "id", "source", "type", "subject", "time",
    "datacontenttype", "dataschema", "tenantid", "facilityid",
    "correlationid", "causationid", "aggregatetype", "aggregateid",
    "aggregateversion", "actorid", "actortype", "classification",
    "recordedat", "data"
  ];
  const properties = Object.fromEntries(fields.map(field => [field, { type: "string" }]));
  properties.data = {
    type: "object",
    additionalProperties: false,
    required: ["payload_ref", "sha256"],
    properties: {
      payload_ref: { type: "string" },
      sha256: { type: "string" }
    }
  };
  properties.patient_name = { type: "string" };

  const errors = inspectEventEnvelope({
    required: fields,
    properties
  }, "v2/event-envelope.schema.json");

  assert.ok(errors.some(error => error.includes('forbidden direct clinical/identity field "patient_name"')));
});

test("accepts a minimal v2 event envelope with opaque payload custody", () => {
  const fields = [
    "specversion", "id", "source", "type", "subject", "time",
    "datacontenttype", "dataschema", "tenantid", "facilityid",
    "correlationid", "causationid", "aggregatetype", "aggregateid",
    "aggregateversion", "actorid", "actortype", "classification",
    "recordedat", "data"
  ];
  const properties = Object.fromEntries(fields.map(field => [field, { type: "string" }]));
  properties.data = {
    type: "object",
    additionalProperties: false,
    required: ["payload_ref", "sha256"],
    properties: {
      payload_ref: { type: "string" },
      sha256: { type: "string" }
    }
  };

  assert.deepEqual(inspectEventEnvelope({
    required: fields,
    properties
  }, "v2/event-envelope.schema.json"), []);
});

test("the repository architecture and all registered contract schemas conform", async () => {
  const result = await runConformance();
  assert.deepEqual(result.errors, []);
  assert.ok(result.counts.planes >= 4);
  assert.ok(result.counts.products >= 6);
  assert.ok(result.counts.contexts >= 19);
  assert.ok(result.counts.contracts >= 30);
});
