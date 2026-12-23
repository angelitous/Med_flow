import test from "node:test";
import assert from "node:assert/strict";
import {
  assertMaintenanceAssetCreate,
  assertMaintenanceRequestCreate,
  assertMaintenanceVerification,
  assertMaintenancePathwayDefinition,
  MaintenanceContractError
} from "../../src/operations/maintenance-contract.js";

const NOW = Date.parse("2026-12-21T12:00:00.000Z");
const validAsset = {
  asset_code: "MON-ER-001",
  asset_type: "medical_equipment",
  label: "Monitor multiparámetro",
  location_code: "ER-BOX-01",
  criticality: "high"
};
const validRequest = {
  asset_id: "d18c9cf0-3d6d-4b5b-a2f9-2f870e5e11cd",
  request_type: "corrective",
  issue_code: "power_failure",
  priority: "high",
  source_code: "staff_report",
  due_at: "2026-12-22T12:00:00.000Z"
};
const validVerification = {
  expected_version: 2,
  evidence_type: "service_report",
  source_system_code: "facility_cmms",
  source_reference: "urn:medflow:source:maintenance:work-order-0001",
  source_sha256: "a".repeat(64)
};
const validPathway = {
  operational_domain: "maintenance",
  subject_type: "maintenance_request",
  initial_stage: "resolve_request",
  transitions: [],
  stages: [{
    id: "resolve_request",
    owner: "facilities_maintenance",
    title: "Assess and resolve maintenance request",
    automation_class: "D",
    requires_evidence: false,
    terminal: true,
    priority: "high"
  }]
};

test("accepts bounded maintenance asset records", () => {
  const result = assertMaintenanceAssetCreate(validAsset);
  assert.equal(result.asset_code, "MON-ER-001");
  assert.equal(result.criticality, "high");
});

test("rejects patient identifiers, free text and unknown fields on assets", () => {
  assert.throws(
    () => assertMaintenanceAssetCreate({ ...validAsset, patient_id: "patient-1" }),
    error => error instanceof MaintenanceContractError && error.code === "UNKNOWN_FIELD"
  );
  assert.throws(() => assertMaintenanceAssetCreate({ ...validAsset, notes: "free text" }));
});

test("accepts bounded corrective maintenance requests with future deadlines", () => {
  const result = assertMaintenanceRequestCreate(validRequest, { now: NOW });
  assert.equal(result.asset_id, validRequest.asset_id);
  assert.equal(result.due_at, "2026-12-22T12:00:00.000Z");
});

test("rejects malformed assets, non-allowlisted issue codes and past deadlines", () => {
  assert.throws(() => assertMaintenanceRequestCreate({ ...validRequest, asset_id: "not-a-uuid" }, { now: NOW }));
  assert.throws(() => assertMaintenanceRequestCreate({ ...validRequest, issue_code: "patient_deterioration" }, { now: NOW }));
  assert.throws(
    () => assertMaintenanceRequestCreate({ ...validRequest, due_at: "2026-12-20T12:00:00.000Z" }, { now: NOW }),
    error => error instanceof MaintenanceContractError && error.code === "INVALID_DUE_AT"
  );
  assert.throws(() => assertMaintenanceRequestCreate({ ...validRequest, patient_name: "synthetic" }, { now: NOW }));
});

test("requires an opaque source reference, digest and expected version for verification", () => {
  const result = assertMaintenanceVerification(validVerification);
  assert.equal(result.expected_version, 2);
  assert.equal(result.source_sha256, "a".repeat(64));
  assert.throws(() => assertMaintenanceVerification({ ...validVerification, source_reference: "https://example.org/report.pdf" }));
  assert.throws(() => assertMaintenanceVerification({ ...validVerification, source_sha256: "not-a-hash" }));
  assert.throws(() => assertMaintenanceVerification({ ...validVerification, approver_id: "anyone" }));
});

test("accepts only a single-stage, human-owned maintenance pathway", () => {
  const stage = assertMaintenancePathwayDefinition(validPathway);
  assert.equal(stage.stage_id, "resolve_request");
  assert.equal(stage.owner_role_code, "facilities_maintenance");
});

test("rejects clinical, multi-stage or automated maintenance pathways", () => {
  const clinical = structuredClone(validPathway);
  clinical.operational_domain = "clinical";
  assert.throws(() => assertMaintenancePathwayDefinition(clinical));

  const multiStage = structuredClone(validPathway);
  multiStage.stages.push({ ...multiStage.stages[0], id: "second_stage" });
  assert.throws(() => assertMaintenancePathwayDefinition(multiStage));

  const automated = structuredClone(validPathway);
  automated.stages[0].automation_class = "A";
  assert.throws(() => assertMaintenancePathwayDefinition(automated));
});
