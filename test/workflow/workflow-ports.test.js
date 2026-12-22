import test from "node:test";
import assert from "node:assert/strict";
import { advanceWorkflowStage, startWorkflowForMaintenanceRequest } from "../../src/workflow/workflow-repository.js";
import { createPatient } from "../../src/patient-administration/repository.js";
import { changeBedAssignment } from "../../src/patient-administration/bed-management-repository.js";
import {
  verifyMaintenanceRequest,
  linkMaintenanceRequestToWorkflowInTransaction
} from "../../src/operations/maintenance-repository.js";
import { createPatientIdentityInTransaction } from "../../src/patient-administration/patient-identity-write-port.js";
import { bumpEncounterVersionForBedAssignmentInTransaction } from "../../src/patient-administration/encounter-write-port.js";
import { completeMaintenanceWorkflowFromVerifiedRequestInTransaction } from "../../src/workflow/workflow-repository.js";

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

test("maintenance workflow start fails closed when the owner link port is absent", async () => {
  await assert.rejects(
    startWorkflowForMaintenanceRequest(
      null,
      { permissionCode: "workflow.instance.start", purposeCode: "operations" },
      {},
      { maintenancePathwayValidator: () => ({}) }
    ),
    error => error.status === 503 && error.code === "MAINTENANCE_LINK_PORT_UNAVAILABLE"
  );
});

test("patient identity owner creates access scope before selecting the patient under forced RLS", async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      if (sql.includes("SELECT id, display_reference")) {
        return {
          rowCount: 1,
          rows: [{ id: "patient-1", display_reference: "PT-1", identity_state: "unresolved" }]
        };
      }
      return { rowCount: 1, rows: [] };
    }
  };
  const patient = await createPatientIdentityInTransaction(client, {
    permissionCode: "patient.create",
    tenantId: "tenant-1",
    facilityId: "facility-1",
    purposeCode: "treatment",
    actorIssuer: "issuer",
    actorSubject: "subject"
  });
  assert.equal(patient.id, "patient-1");
  assert.match(statements[0], /INSERT INTO patient_administration\.patients/);
  assert.match(statements[1], /INSERT INTO patient_administration\.patient_access_scopes/);
  assert.match(statements[2], /SELECT id, display_reference/);
});

test("patient administration owner increments encounter version for bed assignment", async () => {
  let statement = "";
  const result = await bumpEncounterVersionForBedAssignmentInTransaction({
    async query(sql) {
      statement = sql;
      return { rowCount: 1, rows: [{ record_version: 9 }] };
    }
  }, {
    permissionCode: "bed.assign",
    tenantId: "tenant-1",
    facilityId: "facility-1"
  }, {
    encounterId: "encounter-1",
    expectedVersion: 8
  });
  assert.equal(result.record_version, 9);
  assert.match(statement, /UPDATE patient_administration\.encounters/);
});

test("resource operations owner links its maintenance request within the workflow transaction", async () => {
  let statement = "";
  const result = await linkMaintenanceRequestToWorkflowInTransaction({
    async query(sql) {
      statement = sql;
      return { rowCount: 1, rows: [{ id: "request-1", record_version: 2 }] };
    }
  }, {
    permissionCode: "workflow.instance.start",
    purposeCode: "operations",
    tenantId: "tenant-1",
    facilityId: "facility-1"
  }, {
    requestId: "request-1",
    instanceId: "workflow-1"
  });
  assert.equal(result.record_version, 2);
  assert.match(statement, /UPDATE operations\.maintenance_requests/);
});

test("workflow owner closes a maintenance instance only under maintenance verification authority", async () => {
  let statement = "";
  const result = await completeMaintenanceWorkflowFromVerifiedRequestInTransaction({
    async query(sql) {
      statement = sql;
      return { rowCount: 1, rows: [{ record_version: 4, status: "completed" }] };
    }
  }, {
    permissionCode: "operations.maintenance.request.verify",
    purposeCode: "operations",
    tenantId: "tenant-1",
    facilityId: "facility-1"
  }, {
    workflowInstanceId: "workflow-1",
    requestId: "request-1"
  });
  assert.equal(result.status, "completed");
  assert.match(statement, /UPDATE workflow\.instances/);
});
