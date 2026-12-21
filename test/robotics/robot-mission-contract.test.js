import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

let Ajv2020;
let addFormats;
try {
  ({ default: Ajv2020 } = await import("ajv/dist/2020.js"));
  ({ default: addFormats } = await import("ajv-formats"));
} catch (error) {
  if (process.env.CI === "true") throw error;
}

const validMission = {
  schema_version: "1.0.0",
  mission_id: "mission-0001",
  tenant_id: "tenant-queretaro",
  facility_id: "facility-hospital-a",
  workflow_task_ref: "urn:medflow:workflow-task:task-0001",
  mission_type: "delivery",
  payload_class: "clean_linen",
  origin_location_id: "central-linen",
  destination_location_id: "ward-storage-03",
  priority: "routine",
  robot_capability_profile_id: "amr-clean-load-v1",
  route_constraints: {
    allowed_zone_ids: ["service-corridor-a"],
    restricted_zone_ids: ["icu", "emergency-egress"],
    speed_profile_id: "ward-transit-speed-profile"
  },
  safety_controls: {
    stop_on_link_loss: true,
    require_human_pickup_confirmation: true,
    require_human_delivery_confirmation: true,
    require_delivery_evidence: true,
    manual_fallback_profile_id: "manual-porter-v1"
  },
  authorization: {
    decision: "allow",
    policy_id: "facility-logistics-policy",
    policy_version: "1.0.0",
    policy_sha256: "a".repeat(64),
    authorization_ref: "urn:medflow:authorization:auth-0001",
    evaluated_at: "2026-12-21T10:00:00.000Z",
    expires_at: "2026-12-21T10:10:00.000Z"
  },
  approval_ref: "urn:medflow:approval:approval-0001",
  idempotency_key: "00000000-0000-4000-8000-000000000001",
  correlation_id: "correlation-0001",
  created_at: "2026-12-21T10:00:00.000Z",
  expires_at: "2026-12-21T10:10:00.000Z"
};

async function compileMissionSchema() {
  const schema = JSON.parse(await readFile(new URL("../../contracts/v1/robot-mission-dispatch.schema.json", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  return ajv.compile(schema);
}

test("accepts a bounded, authorized non-clinical mission", { skip: !Ajv2020 || !addFormats }, async () => {
  const validate = await compileMissionSchema();
  assert.equal(validate(validMission), true, JSON.stringify(validate.errors));
});

test("rejects clinical and hazardous payload classes", { skip: !Ajv2020 || !addFormats }, async () => {
  const validate = await compileMissionSchema();
  for (const payloadClass of ["medication", "blood_product", "patient", "specimen", "infectious_waste"]) {
    const candidate = structuredClone(validMission);
    candidate.payload_class = payloadClass;
    assert.equal(validate(candidate), false, "payload class " + payloadClass + " must be excluded");
  }
});

test("rejects free-form instructions and patient identifiers", { skip: !Ajv2020 || !addFormats }, async () => {
  const validate = await compileMissionSchema();
  const withInstruction = { ...validMission, natural_language_command: "take this to the ICU" };
  const withPatientId = { ...validMission, patient_id: "synthetic-patient-001" };
  assert.equal(validate(withInstruction), false);
  assert.equal(validate(withPatientId), false);
});

test("requires explicit authorization and human handoff controls", { skip: !Ajv2020 || !addFormats }, async () => {
  const validate = await compileMissionSchema();
  const denied = structuredClone(validMission);
  denied.authorization.decision = "deny";
  const noHumanHandoff = structuredClone(validMission);
  noHumanHandoff.safety_controls.require_human_delivery_confirmation = false;
  assert.equal(validate(denied), false);
  assert.equal(validate(noHumanHandoff), false);
});
