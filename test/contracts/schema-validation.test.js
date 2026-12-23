import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({
  allErrors: true,
  strict: true,
  validateFormats: true
});
addFormats(ajv);

const schemaCache = new Map();
const validatorCache = new Map();

const readSchema = async path => {
  if (!schemaCache.has(path)) {
    schemaCache.set(path, JSON.parse(await readFile(new URL(path, import.meta.url), "utf8")));
  }
  return schemaCache.get(path);
};

const getValidator = async path => {
  if (!validatorCache.has(path)) {
    validatorCache.set(path, ajv.compile(await readSchema(path)));
  }
  return validatorCache.get(path);
};

const validEventV1 = {
  event_id: "evt-100",
  event_type: "patient.registered",
  schema_version: "1.0.0",
  tenant_id: "hospital-demo",
  aggregate_type: "patient",
  aggregate_id: "patient-demo-1",
  occurred_at: "2026-12-16T10:00:00Z",
  recorded_at: "2026-12-16T10:00:01Z",
  actor: { type: "user", id: "user-demo-1" },
  correlation_id: "corr-demo-1",
  payload_ref: "opaque://payload/evt-100"
};

const validTaskV1 = {
  id: "task-100",
  tenant_id: "hospital-demo",
  title: "Revisar expediente",
  status: "assigned",
  priority: "high",
  owner_role: "medical_records",
  created_at: "2026-12-16T10:00:00Z",
  version: 1
};

const validClinicalDocument = {
  id: "doc-100",
  tenant_id: "hospital-demo",
  encounter_ref: "enc-demo-1",
  document_type: "progress-note",
  status: "draft",
  version: 1,
  author_ref: "staff-demo-1",
  source_refs: ["capture-100"],
  content_ref: "opaque://document/doc-100",
  created_at: "2026-12-16T10:00:00Z"
};

const validCaptureAsset = {
  id: "capture-100",
  tenant_id: "hospital-demo",
  media_type: "application/pdf",
  sha256: "a".repeat(64),
  source_type: "scan",
  uploaded_by: "staff-demo-1",
  captured_at: "2026-12-16T10:00:00Z",
  review_state: "needs_review"
};

const validUserProfile = {
  id: "user-demo-1",
  tenant_id: "hospital-demo",
  role: "doctor",
  facility_scopes: ["facility-demo-1"],
  status: "active"
};

const validCloudEventV2 = {
  specversion: "1.0",
  id: "evt-200",
  source: "urn:medflow:facility:facility-demo-1",
  type: "com.medflow.patient.registered.v2",
  subject: "patient/patient-demo-1",
  time: "2026-12-16T10:00:00Z",
  datacontenttype: "application/json",
  dataschema: "urn:medflow:schema:patient-registered:2.0.0",
  tenantid: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  facilityid: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  correlationid: "corr-demo-2",
  causationid: null,
  aggregatetype: "patient",
  aggregateid: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  aggregateversion: 1,
  actorid: "a".repeat(64),
  actortype: "service",
  classification: "operational",
  recordedat: "2026-12-16T10:00:01Z",
  data: {
    payload_ref: "opaque://payload/evt-200",
    sha256: "b".repeat(64)
  }
};

const validTaskV2 = {
  id: "task-200",
  tenant_id: "hospital-demo",
  facility_id: "facility-demo-1",
  workflow_instance_id: "workflow-demo-1",
  task_type: "identity-review",
  status: "needs_human_review",
  owner_id: "staff-demo-1",
  due_at: null,
  created_at: "2026-12-16T10:00:00Z",
  record_version: 1,
  automation_class: "B",
  evidence_refs: ["evidence-demo-1"],
  correlation_id: "corr-demo-2",
  idempotency_key: "task-create-200"
};

const validPatientCreate = {};
const validEncounterCreate = { patient_id: "b3a3e7b4-9f44-45de-85f3-0b9c4b5d7a10" };

const validStructuredImport = {
  target_patient_id: "DEMO-003",
  patient_reference: "DEMO-003",
  synthetic: true,
  fields: {
    name: { value: "Paciente DEMO-003", source: { system: "DEMO-HIS", record_id: "SRC-DEMO-003", version: "v1", observed_at: "2026-12-17T00:00:00Z" } },
    age: { value: 37, source: { system: "DEMO-HIS", record_id: "SRC-DEMO-003", version: "v1", observed_at: "2026-12-17T00:00:00Z" } }
  }
};
const validIdentityCandidate = {
  identifier_system: "https://hospital.example.org/mrn",
  identifier_type: "mrn",
  identifier_value: "MRN-SYNTHETIC-001",
  source_record_ref: "SRC-HIS-SYNTHETIC-001",
  expected_version: 1
};
const validIdentityAdjudication = {
  decision: "accept_identifier",
  expected_version: 1,
  reason_code: "source_verified"
};
const validWorkflowStart = { pathway_id: "patient-journey-core", pathway_version: 1 };
const validWorkflowPathwayDefinition = {
  pathway_id: "patient-journey-core",
  version: "1.0.0",
  initial_stage: "identity_resolution",
  safety_policy_code: "hospital-core",
  safety_policy_version: 1,
  transitions: [{ from: "identity_resolution", to: "encounter_registration" }],
  stages: [
    {
      id: "identity_resolution",
      owner: "integration_clinician",
      title: "Review identity evidence",
      automation_class: "B",
      requires_evidence: true,
      due_in_seconds: 300
    },
    {
      id: "encounter_registration",
      owner: "integration_clinician",
      automation_class: "B",
      due_in_seconds: null
    }
  ]
};
const validWorkflowTaskClaim = { expected_version: 1 };
const validWorkflowTaskTransition = {
  operation: "complete",
  expected_version: 2,
  reason_code: "source_reviewed",
  evidence_refs: ["urn:medflow:evidence:identity-decision:550e8400-e29b-41d4-a716-446655440000:550e8400-e29b-41d4-a716-446655440001"]
};
const validWorkflowTaskEscalation = {
  expected_version: 2,
  reason_code: "supervisor_required",
  evidence_refs: []
};
const validWorkflowStageAdvance = {
  target_stage: "encounter_registration",
  expected_version: 4,
  reason_code: "safety_gates_evaluated"
};
const validWorkflowHandoffCreate = {
  target_role_code: "receiving_clinician",
  expected_version: 3,
  reason_code: "specialty_review"
};
const validWorkflowHandoffResponse = {
  decision: "accept",
  expected_version: 1,
  reason_code: "recipient_accepted"
};
const validWorkflowHandoffCancel = {
  expected_version: 1,
  reason_code: "source_cancelled"
};

const cases = [
  {
    path: "../../contracts/v1/structured-intake-import.schema.json",
    valid: validStructuredImport,
    invalid: [
      { ...validStructuredImport, synthetic: false },
      { ...validStructuredImport, extra: "not allowed" },
      { ...validStructuredImport, fields: { age: { value: 131, source: validStructuredImport.fields.age.source } } },
      { ...validStructuredImport, fields: { name: { value: "No provenance" } } }
    ]
  },
  {
    path: "../../contracts/v1/patient-create.schema.json",
    valid: validPatientCreate,
    invalid: [ { display_reference: "PT-DEMO-001" }, { patient_name: "PHI field not accepted" } ]
  },
  {
    path: "../../contracts/v1/encounter-create.schema.json",
    valid: validEncounterCreate,
    invalid: [ {}, { ...validEncounterCreate, patient_id: "not-a-uuid" }, { ...validEncounterCreate, status: "completed" } ]
  },
  {
    path: "../../contracts/v1/event-envelope.schema.json",
    valid: validEventV1,
    invalid: [
      { ...validEventV1, occurred_at: "yesterday" },
      Object.fromEntries(Object.entries(validEventV1).filter(([key]) => key !== "event_id")),
      { ...validEventV1, unexpected: true }
    ]
  },
  {
    path: "../../contracts/v1/workflow-task.schema.json",
    valid: validTaskV1,
    invalid: [
      { ...validTaskV1, status: "unknown" },
      { ...validTaskV1, version: 0 },
      { ...validTaskV1, unexpected: true }
    ]
  },
  {
    path: "../../contracts/v1/clinical-document.schema.json",
    valid: validClinicalDocument,
    invalid: [
      { ...validClinicalDocument, status: "signed-without-approval" },
      { ...validClinicalDocument, created_at: "invalid-time" },
      { ...validClinicalDocument, unexpected: true }
    ]
  },
  {
    path: "../../contracts/v1/capture-asset.schema.json",
    valid: validCaptureAsset,
    invalid: [
      { ...validCaptureAsset, sha256: "not-a-hash" },
      { ...validCaptureAsset, media_type: "application/octet-stream" },
      { ...validCaptureAsset, unexpected: true }
    ]
  },
  {
    path: "../../contracts/v1/user-profile.schema.json",
    valid: validUserProfile,
    invalid: [
      { ...validUserProfile, role: "root" },
      { ...validUserProfile, facility_scopes: [] },
      { ...validUserProfile, unexpected: true }
    ]
  },
  {
    path: "../../contracts/v2/event-envelope.schema.json",
    valid: validCloudEventV2,
    invalid: [
      { ...validCloudEventV2, specversion: "2.0" },
      { ...validCloudEventV2, time: "not-a-date" },
      { ...validCloudEventV2, data: { payload_ref: "opaque://payload/no-hash" } },
      { ...validCloudEventV2, patient_name: "must-not-be-a-field" }
    ]
  },
  {
    path: "../../contracts/v2/workflow-task.schema.json",
    valid: validTaskV2,
    invalid: [
      { ...validTaskV2, idempotency_key: undefined },
      { ...validTaskV2, idempotency_key: "short" },
      { ...validTaskV2, created_at: "not-a-date" },
      { ...validTaskV2, automation_class: "E" }
    ]
  },
  {
    path: "../../contracts/v1/patient-identity-candidate-create.schema.json",
    valid: validIdentityCandidate,
    invalid: [
      { ...validIdentityCandidate, identifier_type: "unsupported" },
      { ...validIdentityCandidate, source_record_ref: "invalid source ref" },
      { ...validIdentityCandidate, expected_version: 0 },
      { ...validIdentityCandidate, raw_patient_name: "must-not-be-accepted" }
    ]
  },
  {
    path: "../../contracts/v1/patient-identity-adjudication.schema.json",
    valid: validIdentityAdjudication,
    invalid: [
      { ...validIdentityAdjudication, decision: "merge_patients" },
      { ...validIdentityAdjudication, reason_code: "free_text" },
      { ...validIdentityAdjudication, expected_version: 0 },
      { ...validIdentityAdjudication, auto_verify: true }
    ]
  },
  {
    path: "../../contracts/v1/workflow-instance-start.schema.json",
    valid: validWorkflowStart,
    invalid: [{ ...validWorkflowStart, pathway_version: 0 }, { ...validWorkflowStart, extra: true }]
  },
  {
    path: "../../contracts/v1/workflow-pathway-definition.schema.json",
    valid: validWorkflowPathwayDefinition,
    invalid: [
      { ...validWorkflowPathwayDefinition, stages: [{ ...validWorkflowPathwayDefinition.stages[0], due_at: "2026-12-22T12:00:00Z" }] },
      { ...validWorkflowPathwayDefinition, stages: [{ ...validWorkflowPathwayDefinition.stages[0], due_in_seconds: -1 }] },
      { ...validWorkflowPathwayDefinition, stages: [{ ...validWorkflowPathwayDefinition.stages[0], due_in_seconds: 31536001 }] },
      { ...validWorkflowPathwayDefinition, stages: [{ ...validWorkflowPathwayDefinition.stages[0], due_in_seconds: 1.5 }] },
      { ...validWorkflowPathwayDefinition, stages: [{ ...validWorkflowPathwayDefinition.stages[0], unexpected: true }] }
    ]
  },
  {
    path: "../../contracts/v1/workflow-task-claim.schema.json",
    valid: validWorkflowTaskClaim,
    invalid: [{ expected_version: 0 }, { expected_version: 1, extra: true }]
  },
  {
    path: "../../contracts/v1/workflow-task-transition.schema.json",
    valid: validWorkflowTaskTransition,
    invalid: [
      { ...validWorkflowTaskTransition, operation: "discharge" },
      { ...validWorkflowTaskTransition, expected_version: 0 },
      { ...validWorkflowTaskTransition, evidence_refs: ["bad ref"] },
      { ...validWorkflowTaskTransition, evidence_refs: ["urn:medflow:evidence:synthetic:fake-001"] },
      { ...validWorkflowTaskTransition, evidence_refs: ["https://example.org/unverified-document"] },
      { ...validWorkflowTaskTransition, evidence_refs: ["urn:medflow:evidence:capture-media:not-a-uuid:abc"] },
      { ...validWorkflowTaskTransition, extra: true }
    ]
  },
  {
    path: "../../contracts/v1/workflow-task-escalation.schema.json",
    valid: validWorkflowTaskEscalation,
    invalid: [
      { ...validWorkflowTaskEscalation, reason_code: "free text" },
      { ...validWorkflowTaskEscalation, expected_version: 0 },
      { ...validWorkflowTaskEscalation, evidence_refs: ["urn:medflow:evidence:synthetic:fake-001"] },
      { ...validWorkflowTaskEscalation, extra: true }
    ]
  },
  {
    path: "../../contracts/v1/workflow-stage-advance.schema.json",
    valid: validWorkflowStageAdvance,
    invalid: [
      { ...validWorkflowStageAdvance, target_stage: "Invalid Stage" },
      { ...validWorkflowStageAdvance, expected_version: 0 },
      { ...validWorkflowStageAdvance, reason_code: "ab" },
      { ...validWorkflowStageAdvance, extra: true }
    ]
  },
  {
    path: "../../contracts/v1/workflow-handoff-create.schema.json",
    valid: validWorkflowHandoffCreate,
    invalid: [
      { ...validWorkflowHandoffCreate, target_role_code: "Invalid Role" },
      { ...validWorkflowHandoffCreate, expected_version: 0 },
      { ...validWorkflowHandoffCreate, reason_code: "ab" },
      { ...validWorkflowHandoffCreate, extra: true }
    ]
  },
  {
    path: "../../contracts/v1/workflow-handoff-response.schema.json",
    valid: validWorkflowHandoffResponse,
    invalid: [
      { ...validWorkflowHandoffResponse, decision: "transfer" },
      { ...validWorkflowHandoffResponse, expected_version: 0 },
      { ...validWorkflowHandoffResponse, reason_code: "ab" },
      { ...validWorkflowHandoffResponse, extra: true }
    ]
  },
  {
    path: "../../contracts/v1/workflow-handoff-cancel.schema.json",
    valid: validWorkflowHandoffCancel,
    invalid: [
      { ...validWorkflowHandoffCancel, expected_version: 0 },
      { ...validWorkflowHandoffCancel, reason_code: "ab" },
      { ...validWorkflowHandoffCancel, extra: true }
    ]
  }
];

test("all registered contract schemas compile under JSON Schema Draft 2020-12", async () => {
  for (const item of cases) {
    const schema = await readSchema(item.path);
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    await assert.doesNotReject(() => getValidator(item.path), item.path);
  }
});

test("positive and negative contract fixtures are validated, not merely parsed", async () => {
  for (const item of cases) {
    const validate = await getValidator(item.path);
    assert.equal(
      validate(item.valid),
      true,
      `${item.path} positive fixture failed: ${JSON.stringify(validate.errors)}`
    );
    for (const invalid of item.invalid) {
      assert.equal(
        validate(invalid),
        false,
        `${item.path} accepted invalid fixture: ${JSON.stringify(invalid)}`
      );
    }
  }
});

test("CloudEvents v2 uses required core attributes and MEDFLOW event identity", async () => {
  const schema = await readSchema("../../contracts/v2/event-envelope.schema.json");
  for (const key of ["specversion", "id", "source", "type"]) {
    assert.ok(schema.required.includes(key), `Missing CloudEvents core attribute: ${key}`);
  }
  assert.ok(schema.required.includes("tenantid"));
  assert.ok(schema.required.includes("aggregateversion"));
});

test("v2 workflow task requires command correlation and idempotency keys", async () => {
  const schema = await readSchema("../../contracts/v2/workflow-task.schema.json");
  assert.ok(schema.required.includes("correlation_id"));
  assert.ok(schema.required.includes("idempotency_key"));
});
