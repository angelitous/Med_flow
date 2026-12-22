import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceWorkflowStage,
  startWorkflowForMaintenanceRequest
} from "../../src/workflow/workflow-repository.js";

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
