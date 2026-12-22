import test from "node:test";
import assert from "node:assert/strict";
import { advanceWorkflowStage, startWorkflowForMaintenanceRequest } from "../../src/workflow/workflow-repository.js";
import { createPatient } from "../../src/patient-administration/repository.js";
import { changeBedAssignment } from "../../src/patient-administration/bed-management-repository.js";
import { verifyMaintenanceRequest } from "../../src/operations/maintenance-repository.js";

test("workflow stage advancement fails closed without the safety-policy port", async () => {
  await assert.rejects(
    advanceWorkflowStage(
      null,
      { permissionCode: "workflow.stage.advance" },
      {},
      {}
    ),
    error => error.status === 503 && error.code === "SAFETY_POLICY_PORT_UNAVAILABLE"
  );
});

test("maintenance workflow start fails closed without the pathway validator port", async () => {
  await assert.rejects(
    startWorkflowForMaintenanceRequest(
      null,
      { permissionCode: "workflow.instance.start", purposeCode: "operations" },
      {},
      {}
    ),
    error => error.status === 503 && error.code === "MAINTENANCE_PATHWAY_PORT_UNAVAILABLE"
  );
});


test("patient registration fails closed without the patient-identity owner port", async () => {
  await assert.rejects(
    createPatient(null, { permissionCode: "patient.create" }, {}, {}),
    error => error.status === 503 && error.code === "PATIENT_IDENTITY_PORT_UNAVAILABLE"
  );
});

test("bed assignment fails closed without the encounter owner port", async () => {
  await assert.rejects(
    changeBedAssignment(null, { permissionCode: "bed.assign" }, {}, {}),
    error => error.status === 503 && error.code === "ENCOUNTER_VERSION_PORT_UNAVAILABLE"
  );
});

test("maintenance verification fails closed without the workflow owner port", async () => {
  await assert.rejects(
    verifyMaintenanceRequest(
      null,
      { permissionCode: "operations.maintenance.request.verify", purposeCode: "operations" },
      {},
      {}
    ),
    error => error.status === 503 && error.code === "WORKFLOW_COMPLETION_PORT_UNAVAILABLE"
  );
});
