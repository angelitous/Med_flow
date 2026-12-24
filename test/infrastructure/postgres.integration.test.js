import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { Pool } from "pg";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";
import { withAuthorizedTransaction } from "../../src/infrastructure/postgres/transaction.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { createPatient, createEncounter, listPatients, listEncounters, updateEncounter } from "../../src/patient-administration/repository.js";
import {
  createPatientCareTeamAssignment, approvePatientCareTeamAssignment,
  listPatientCareTeamAssignments, endPatientCareTeamAssignment
} from "../../src/patient-administration/care-team-repository.js";
import { suspendWorkforceAssignment } from "../../src/workforce/repository.js";
import { createCoreV1Handler } from "../../src/http/core-v1-router.js";
import { listBeds, changeBedAssignment } from "../../src/patient-administration/bed-management-repository.js";
import { assertPersistedIntakeImport } from "../../src/intake/persisted-intake-contract.js";
import { createPersistedIntakeImport, getPersistedIntakeImport, reviewPersistedIntakeCandidate } from "../../src/intake/persisted-intake-repository.js";
import { createEncryptedFilesystemMediaObjectStore } from "../../src/infrastructure/storage/encrypted-filesystem-media-object-store.js";
import {
  createCaptureMediaObject, getCaptureMediaObject, readApprovedCaptureMediaObject,
  reviewCaptureMediaObject, deleteCaptureMediaObject,
  setCaptureMediaRetention, reconcileCaptureMediaObjects
} from "../../src/capture-media/capture-media-repository.js";
import { createIdentifierKeyring } from "../../src/patient-administration/identifier-tokenization.js";
import { createIdentityMatchCase, adjudicateIdentityMatchCase, getIdentityMatchCase } from "../../src/patient-administration/identity-reconciliation-repository.js";
import {
  startWorkflowForEncounter, listWorkflowTasks, getWorkflowInstance, claimWorkflowTask,
  transitionWorkflowTask, advanceWorkflowStage, createWorkflowTaskHandoff,
  listWorkflowHandoffs, respondWorkflowHandoff, cancelWorkflowHandoff
} from "../../src/workflow/workflow-repository.js";
import { sha256Canonical } from "../../src/integration/domain-events.js";
import {
  claimDueWorkflowTaskDeadlineEvents,
  completeWorkflowTaskDeadlineEvent,
  retryWorkflowTaskDeadlineEvent
} from "../../src/workflow/workflow-sla-worker.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl = process.env.MEDFLOW_DATABASE_URL;

test("PostgreSQL RLS, institutional IAM, idempotent patient/encounter commands and HTTP vertical slice", {
  skip: !adminUrl || !runtimeUrl ? "requires a disposable PostgreSQL service and MEDFLOW_TEST_ADMIN_DATABASE_URL/MEDFLOW_DATABASE_URL" : false
}, async t => {
  const admin = new Pool({ connectionString: adminUrl, max: 2, application_name: "medflow-test-admin" });
  const app = createPostgresPool({ ...process.env, MEDFLOW_DB_POOL_MAX: "4" }, { applicationName: "medflow-test-runtime-test" });
  let httpServer;
  let mediaRoot;
  let mediaStore;
  const mediaScanner = {
    async scan({ bytes, sha256 }) {
      return {
        verdict: bytes.includes(Buffer.from("MEDFLOW-TEST-INFECTED")) ? "infected" : "clean",
        engine: "synthetic-test-scanner",
        engineVersion: "1.0",
        scannedSha256: sha256
      };
    }
  };
  try {
    mediaRoot = await mkdtemp(join(tmpdir(), "medflow-capture-manifest-test-"));
    t.after(() => rm(mediaRoot, { recursive: true, force: true }));
    const testKey = Buffer.alloc(32, 0x37);
    mediaStore = createEncryptedFilesystemMediaObjectStore({
      rootDirectory: mediaRoot,
      keyProvider: {
        async getActiveKey() { return { keyId: "synthetic-it-key-v1", key: testKey }; },
        async getKey(keyId) { return keyId === "synthetic-it-key-v1" ? testKey : null; }
      }
    });
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const facilityA = randomUUID();
    const facilityA2 = randomUUID();
    const facilityB = randomUUID();
    const issuer = "https://issuer.medflow.test/";
    const subject = `synthetic-clinician-${randomUUID()}`;
    const reviewerSubject = `synthetic-identity-reviewer-${randomUUID()}`;
    const receiverSubject = `synthetic-receiving-clinician-${randomUUID()}`;
    const schedulerSubject = `synthetic-workflow-scheduler-${randomUUID()}`;
    const token = Object.freeze({ issuer, subject, tokenJti: randomUUID(), clientId: "medflow-test", expiresAt: Math.floor(Date.now() / 1000) + 300 });
    const reviewerToken = Object.freeze({ issuer, subject: reviewerSubject, tokenJti: randomUUID(), clientId: "medflow-test", expiresAt: Math.floor(Date.now() / 1000) + 300 });
    const receiverToken = Object.freeze({ issuer, subject: receiverSubject, tokenJti: randomUUID(), clientId: "medflow-test", expiresAt: Math.floor(Date.now() / 1000) + 300 });
    const schedulerToken = Object.freeze({ issuer, subject: schedulerSubject, tokenJti: randomUUID(), clientId: "medflow-test", expiresAt: Math.floor(Date.now() / 1000) + 300 });

    await admin.query(
      "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, $3), ($4, $5, $6)",
      [tenantA, `tenant-${tenantA.slice(0, 8)}`, "Synthetic institution A", tenantB, `tenant-${tenantB.slice(0, 8)}`, "Synthetic institution B"]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1, $2, 'facility-a', 'Synthetic facility A'), ($1, $3, 'facility-a2', 'Synthetic facility A2'), ($4, $5, 'facility-b', 'Synthetic facility B')",
      [tenantA, facilityA, facilityA2, tenantB, facilityB]
    );
    const unitId = randomUUID();
    const roomId = randomUUID();
    const bedOne = randomUUID();
    const bedTwo = randomUUID();
    await admin.query("INSERT INTO patient_administration.hospital_units (tenant_id, facility_id, id, code, name) VALUES ($1, $2, $3, 'MED', 'Medical ward')", [tenantA, facilityA, unitId]);
    await admin.query("INSERT INTO patient_administration.rooms (tenant_id, facility_id, unit_id, id, code, name) VALUES ($1, $2, $3, $4, '101', 'Room 101')", [tenantA, facilityA, unitId, roomId]);
    await admin.query("INSERT INTO patient_administration.beds (tenant_id, facility_id, room_id, id, code) VALUES ($1, $2, $3, $4, 'AA'), ($1, $2, $3, $5, 'BB')", [tenantA, facilityA, roomId, bedOne, bedTwo]);
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Synthetic test actor')",
      [issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Synthetic identity reviewer'), ($1, $3, 'Synthetic receiving clinician'), ($1, $4, 'Synthetic workflow scheduler service')",
      [issuer, reviewerSubject, receiverSubject, schedulerSubject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $3, $4), ($2, $3, $4)",
      [tenantA, tenantB, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $5, $6), ($1, $3, $5, $6), ($4, $7, $5, $6)",
      [tenantA, facilityA, facilityA2, tenantB, issuer, subject, facilityB]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $5, $6, 'integration_clinician'), ($1, $3, $5, $6, 'integration_clinician'), ($4, $7, $5, $6, 'integration_clinician')",
      [tenantA, facilityA, facilityA2, tenantB, issuer, subject, facilityB]
    );
    for (const tenantId of [tenantA, tenantB]) {
      for (const permissionCode of ["patient.read", "patient.create", "encounter.read", "encounter.create", "encounter.update", "bed.read", "bed.assign", "patient.identity.match", "patient.identity.adjudicate", "capture.import.create", "capture.import.read", "capture.import.review", "capture.media.create", "capture.media.read", "capture.media.review", "capture.media.delete", "capture.media.reconcile", "capture.media.retention", "workflow.definition.read", "workflow.instance.start", "workflow.instance.read", "workflow.task.read", "workflow.task.claim", "workflow.task.update", "workflow.task.escalate", "workflow.stage.advance", "workflow.handoff.create", "workflow.handoff.read", "workflow.handoff.cancel", "patient.care_team.read", "patient.care_team.assign", "patient.care_team.approve", "patient.care_team.end", "patient.care_team.initial_intake", "workforce.assignment.suspend"]) {
        await admin.query(
          `INSERT INTO identity.role_permission_grants (
             tenant_id, role_code, permission_code, purpose_code, policy_version,
             approved_by_issuer, approved_by_subject, approved_at
           ) VALUES ($1, 'integration_clinician', $2, 'treatment', 'test-policy-v1', $3, $4, now())`,
          [tenantId, permissionCode, issuer, subject]
        );
      }
    }

    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantA, issuer, reviewerSubject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantA, issuer, receiverSubject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantA, issuer, schedulerSubject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantA, facilityA, issuer, schedulerSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'workflow_scheduler')",
      [tenantA, facilityA, issuer, schedulerSubject]
    );
    await admin.query(
      `INSERT INTO identity.role_permission_grants (
         tenant_id, role_code, permission_code, purpose_code, policy_version,
         approved_by_issuer, approved_by_subject, approved_at
       ) VALUES ($1, 'workflow_scheduler', 'workflow.sla.process', 'treatment', 'test-policy-v1', $2, $3, now())`,
      [tenantA, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantA, facilityA, issuer, receiverSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'receiving_clinician')",
      [tenantA, facilityA, issuer, receiverSubject]
    );
    for (const permissionCode of [
      "patient.read", "encounter.read", "encounter.create", "capture.media.read",
      "workflow.instance.read", "workflow.task.read",
      "workflow.handoff.read", "workflow.handoff.respond", "workflow.task.update"
    ]) {
      await admin.query(
        `INSERT INTO identity.role_permission_grants (
           tenant_id, role_code, permission_code, purpose_code, policy_version,
           approved_by_issuer, approved_by_subject, approved_at
         ) VALUES ($1, 'receiving_clinician', $2, 'treatment', 'test-policy-v1', $3, $4, now())`,
        [tenantA, permissionCode, issuer, subject]
      );
    }
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantA, facilityA, issuer, reviewerSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'identity_reviewer')",
      [tenantA, facilityA, issuer, reviewerSubject]
    );
    for (const permissionCode of ["patient.identity.adjudicate", "patient.care_team.assign", "patient.care_team.approve", "patient.create"]) {
      await admin.query(
        "INSERT INTO identity.role_permission_grants (tenant_id, role_code, permission_code, purpose_code, policy_version, approved_by_issuer, approved_by_subject, approved_at) " +
        "VALUES ($1, 'identity_reviewer', $2, 'treatment', 'test-policy-v1', $3, $4, now())",
        [tenantA, permissionCode, issuer, subject]
      );
    }

    const serviceA = randomUUID();
    const serviceAAlt = randomUUID();
    const serviceA2 = randomUUID();
    const serviceB = randomUUID();
    const serviceMap = new Map([
      [`${tenantA}:${facilityA}`, serviceA],
      [`${tenantA}:${facilityA2}`, serviceA2],
      [`${tenantB}:${facilityB}`, serviceB]
    ]);
    for (const item of [
      { tenantId: tenantA, facilityId: facilityA, id: serviceA, code: "MED_A", name: "Synthetic Medicine A" },
      { tenantId: tenantA, facilityId: facilityA, id: serviceAAlt, code: "MED_A_ALT", name: "Synthetic Medicine A Alternate" },
      { tenantId: tenantA, facilityId: facilityA2, id: serviceA2, code: "MED_A2", name: "Synthetic Medicine A2" },
      { tenantId: tenantB, facilityId: facilityB, id: serviceB, code: "MED_B", name: "Synthetic Medicine B" }
    ]) {
      await admin.query(
        `INSERT INTO organization.hospital_services (
           tenant_id,facility_id,id,service_code,name,service_type,status,
           created_by_issuer,created_by_subject,
           approved_by_issuer,approved_by_subject,approved_at,
           activated_by_issuer,activated_by_subject,activated_at
         ) VALUES ($1,$2,$3,$4,$5,'clinical','active',$6,$7,$6,$7,now(),$6,$7,now())`,
        [item.tenantId,item.facilityId,item.id,item.code,item.name,issuer,subject]
      );
    }
    const workforceIds = {
      actorA: randomUUID(), actorAAlt: randomUUID(), actorA2: randomUUID(), actorB: randomUUID(),
      receiverA: randomUUID(), reviewerA: randomUUID()
    };
    const workforceRows = [
      { id: workforceIds.actorA, tenantId: tenantA, facilityId: facilityA, serviceId: serviceA, worker: subject, role: "integration_clinician", workforceRole: "attending_physician" },
      { id: workforceIds.actorAAlt, tenantId: tenantA, facilityId: facilityA, serviceId: serviceAAlt, worker: subject, role: "integration_clinician", workforceRole: "attending_physician" },
      { id: workforceIds.actorA2, tenantId: tenantA, facilityId: facilityA2, serviceId: serviceA2, worker: subject, role: "integration_clinician", workforceRole: "attending_physician" },
      { id: workforceIds.actorB, tenantId: tenantB, facilityId: facilityB, serviceId: serviceB, worker: subject, role: "integration_clinician", workforceRole: "attending_physician" },
      { id: workforceIds.receiverA, tenantId: tenantA, facilityId: facilityA, serviceId: serviceA, worker: receiverSubject, role: "receiving_clinician", workforceRole: "attending_physician" },
      { id: workforceIds.reviewerA, tenantId: tenantA, facilityId: facilityA, serviceId: serviceA, worker: reviewerSubject, role: "identity_reviewer", workforceRole: "nursing_supervisor" }
    ];
    for (const item of workforceRows) {
      await admin.query(
        `INSERT INTO identity.workforce_assignments (
           tenant_id,facility_id,id,issuer,subject,service_id,workforce_role_code,
           authorization_role_code,status,valid_from,created_by_issuer,created_by_subject,
           approved_by_issuer,approved_by_subject,approved_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'active',now()-interval '1 hour',$4,$9,$4,$9,now())`,
        [item.tenantId,item.facilityId,item.id,issuer,item.worker,item.serviceId,item.workforceRole,item.role,subject]
      );
    }

    const serviceScopedPermissions = new Set([
      "patient.read","patient.create","encounter.read","encounter.create","encounter.update",
      "bed.read","bed.assign","patient.care_team.read","patient.care_team.assign",
      "patient.care_team.approve","patient.care_team.end","workforce.assignment.suspend",
      "capture.import.create","capture.import.read","capture.import.review",
      "capture.media.create","capture.media.read","capture.media.review","capture.media.delete",
      "capture.media.reconcile","capture.media.retention",
      "workflow.instance.start","workflow.instance.read","workflow.task.read","workflow.task.claim",
      "workflow.task.update","workflow.task.escalate","workflow.stage.advance",
      "workflow.handoff.create","workflow.handoff.read","workflow.handoff.respond","workflow.handoff.cancel"
    ]);
    const resolve = (tenantId, facilityId, permissionCode, verifiedToken = token) => resolveAuthorizationContext({
      pool: app, verifiedToken, tenantId, facilityId,
      purposeCode: "treatment", permissionCode,
      serviceId: serviceScopedPermissions.has(permissionCode) ? (serviceMap.get(`${tenantId}:${facilityId}`) ?? null) : null
    });

    const createContext = await resolve(tenantA, facilityA, "patient.create");
    const readContext = await resolve(tenantA, facilityA, "patient.read");
    const encounterContext = await resolve(tenantA, facilityA, "encounter.create");
    const encounterReadContext = await resolve(tenantA, facilityA, "encounter.read");
    const encounterUpdateContext = await resolve(tenantA, facilityA, "encounter.update");
    const bedReadContext = await resolve(tenantA, facilityA, "bed.read");
    const bedAssignContext = await resolve(tenantA, facilityA, "bed.assign");
    const captureCreateContext = await resolve(tenantA, facilityA, "capture.import.create");
    const captureReadContext = await resolve(tenantA, facilityA, "capture.import.read");
    const captureReviewContext = await resolve(tenantA, facilityA, "capture.import.review");
    const mediaCreateContext = await resolve(tenantA, facilityA, "capture.media.create");
    const mediaReadContext = await resolve(tenantA, facilityA, "capture.media.read");
    const mediaReviewContext = await resolve(tenantA, facilityA, "capture.media.review");
    const mediaDeleteContext = await resolve(tenantA, facilityA, "capture.media.delete");
    const mediaReconcileContext = await resolve(tenantA, facilityA, "capture.media.reconcile");
    const mediaRetentionContext = await resolve(tenantA, facilityA, "capture.media.retention");
    const identityMatchContext = await resolve(tenantA, facilityA, "patient.identity.match");
    const identityAdjudicateContext = await resolve(tenantA, facilityA, "patient.identity.adjudicate");
    const careTeamAssignContext = await resolve(tenantA, facilityA, "patient.care_team.assign");
    const careTeamReadContext = await resolve(tenantA, facilityA, "patient.care_team.read");
    const careTeamEndContext = await resolve(tenantA, facilityA, "patient.care_team.end");
    const careTeamApproveSelfContext = await resolve(tenantA, facilityA, "patient.care_team.approve");
    const workforceSuspendContext = await resolve(tenantA, facilityA, "workforce.assignment.suspend");
    const receiverPatientReadContext = await resolve(tenantA, facilityA, "patient.read", receiverToken);
    const receiverEncounterReadContext = await resolve(tenantA, facilityA, "encounter.read", receiverToken);
    const sameFacilityOtherServicePatientReadContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: token, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "patient.read", serviceId: serviceAAlt
    });
    const sameFacilityOtherServiceEncounterCreateContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: token, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "encounter.create", serviceId: serviceAAlt
    });
    const receiverCaptureMediaReadContext = await resolve(tenantA, facilityA, "capture.media.read", receiverToken);
    const receiverWorkflowReadContext = await resolve(tenantA, facilityA, "workflow.instance.read", receiverToken);
    const reviewerIdentityContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: reviewerToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "patient.identity.adjudicate"
    });
    const reviewerPatientCreateContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: reviewerToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "patient.create", serviceId: serviceA
    });
    const reviewerCareTeamApproveContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: reviewerToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "patient.care_team.approve", serviceId: serviceA
    });
    const reviewerCareTeamAssignContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: reviewerToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "patient.care_team.assign", serviceId: serviceA
    });
    const identityKeyring = createIdentifierKeyring({
      keys: { v1: "a".repeat(64), v2: "b".repeat(64) }, activeVersion: "v1"
    });
    const workflowStartContext = await resolve(tenantA, facilityA, "workflow.instance.start");
    const workflowReadContext = await resolve(tenantA, facilityA, "workflow.instance.read");
    const workflowTaskReadContext = await resolve(tenantA, facilityA, "workflow.task.read");
    const workflowTaskClaimContext = await resolve(tenantA, facilityA, "workflow.task.claim");
    const workflowTaskUpdateContext = await resolve(tenantA, facilityA, "workflow.task.update");
    const workflowStageAdvanceContext = await resolve(tenantA, facilityA, "workflow.stage.advance");
    const workflowHandoffCreateContext = await resolve(tenantA, facilityA, "workflow.handoff.create");
    const workflowHandoffReadContext = await resolve(tenantA, facilityA, "workflow.handoff.read");
    const workflowHandoffCancelContext = await resolve(tenantA, facilityA, "workflow.handoff.cancel");
    const workflowSlaWorkerContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: schedulerToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "workflow.sla.process"
    });
    const receiverHandoffReadContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: receiverToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "workflow.handoff.read", serviceId: serviceA
    });
    const receiverHandoffRespondContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: receiverToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "workflow.handoff.respond", serviceId: serviceA
    });
    const receiverTaskUpdateContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: receiverToken, tenantId: tenantA, facilityId: facilityA,
      purposeCode: "treatment", permissionCode: "workflow.task.update", serviceId: serviceA
    });
    const admissionSafetyPolicy = {
      version: "hospital-core-safety/1.0.0",
      approvedBy: "synthetic-governance-reviewer",
      approvedAt: "2026-12-17T10:00:00Z",
      hooks: {
        identity: "warn", allergy: "warn", diagnostic: "warn", deterioration: "warn",
        medication: "warn", consent: "warn", handoff: "warn", discharge: "warn",
        follow_up: "warn", supervision: "warn"
      }
    };
    const admissionSafetyPolicyHash = sha256Canonical(admissionSafetyPolicy);
    await admin.query(
      `INSERT INTO workflow.safety_policy_versions (
         tenant_id, facility_id, purpose_code, safety_policy_code, version, status,
         policy, policy_sha256, approved_by_issuer, approved_by_subject, approved_at,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'hospital-core', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(admissionSafetyPolicy), admissionSafetyPolicyHash, issuer, subject]
    );
    const admissionPathwayDefinition = {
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
          title: "Review patient identity evidence",
          automation_class: "B",
          requires_evidence: true
        },
        {
          id: "encounter_registration",
          owner: "integration_clinician",
          title: "Complete admission registration",
          automation_class: "B",
          requires_evidence: false
        }
      ]
    };
    const admissionPathwayHash = sha256Canonical(admissionPathwayDefinition);
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status, definition, definition_sha256,
         approved_by_issuer, approved_by_subject, approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'patient-journey-core', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(admissionPathwayDefinition), admissionPathwayHash, issuer, subject]
    );
    const captureEvidencePathwayDefinition = {
      pathway_id: "capture-evidence-review",
      version: "1.0.0",
      initial_stage: "document_review",
      safety_policy_code: "hospital-core",
      safety_policy_version: 1,
      transitions: [{ from: "document_review", to: "evidence_validation" }],
      stages: [
        {
          id: "document_review",
          owner: "integration_clinician",
          title: "Review source document evidence",
          automation_class: "B",
          requires_evidence: true
        },
        {
          id: "evidence_validation",
          owner: "integration_clinician",
          title: "Validate retained evidence provenance",
          automation_class: "B",
          requires_evidence: false
        }
      ]
    };
    const captureEvidencePathwayHash = sha256Canonical(captureEvidencePathwayDefinition);
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status, definition, definition_sha256,
         approved_by_issuer, approved_by_subject, approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'capture-evidence-review', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(captureEvidencePathwayDefinition), captureEvidencePathwayHash, issuer, subject]
    );
    const strictSafetyPolicy = {
      ...admissionSafetyPolicy,
      version: "hospital-core-safety/strict/1.0.0",
      hooks: { ...admissionSafetyPolicy.hooks, identity: "block" }
    };
    const strictSafetyPolicyHash = sha256Canonical(strictSafetyPolicy);
    await admin.query(
      `INSERT INTO workflow.safety_policy_versions (
         tenant_id, facility_id, purpose_code, safety_policy_code, version, status,
         policy, policy_sha256, approved_by_issuer, approved_by_subject, approved_at,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'hospital-core-strict', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(strictSafetyPolicy), strictSafetyPolicyHash, issuer, subject]
    );
    const strictPathwayDefinition = {
      ...admissionPathwayDefinition,
      pathway_id: "patient-journey-strict",
      safety_policy_code: "hospital-core-strict"
    };
    const strictPathwayHash = sha256Canonical(strictPathwayDefinition);
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status, definition, definition_sha256,
         approved_by_issuer, approved_by_subject, approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'patient-journey-strict', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(strictPathwayDefinition), strictPathwayHash, issuer, subject]
    );
    const slaPathwayDefinition = {
      pathway_id: "workflow-task-sla",
      version: "1.0.0",
      initial_stage: "deadline_review",
      safety_policy_code: "hospital-core",
      safety_policy_version: 1,
      transitions: [{ from: "deadline_review", to: "follow_up_review" }],
      stages: [
        {
          id: "deadline_review",
          owner: "integration_clinician",
          title: "Review synthetic task deadline",
          automation_class: "B",
          requires_evidence: false,
          due_in_seconds: 0
        },
        {
          id: "follow_up_review",
          owner: "integration_clinician",
          title: "Review relative follow-up deadline",
          automation_class: "B",
          requires_evidence: false,
          due_in_seconds: 120
        }
      ]
    };
    const slaPathwayHash = sha256Canonical(slaPathwayDefinition);
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status, definition, definition_sha256,
         approved_by_issuer, approved_by_subject, approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'workflow-task-sla', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(slaPathwayDefinition), slaPathwayHash, issuer, subject]
    );
    const { due_in_seconds: _relativeDeadline, ...legacyStaticDeadlineStage } =
      slaPathwayDefinition.stages[0];
    const legacyStaticDeadlineDefinition = {
      ...slaPathwayDefinition,
      pathway_id: "workflow-task-sla-static",
      transitions: [],
      stages: [{
        ...legacyStaticDeadlineStage,
        due_at: "2020-01-01T00:00:00Z"
      }]
    };
    const legacyStaticDeadlineHash = sha256Canonical(legacyStaticDeadlineDefinition);
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status, definition, definition_sha256,
         approved_by_issuer, approved_by_subject, approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'workflow-task-sla-static', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(legacyStaticDeadlineDefinition), legacyStaticDeadlineHash, issuer, subject]
    );
    const handoffPathwayDefinition = {
      pathway_id: "workflow-task-handoff",
      version: "1.0.0",
      initial_stage: "handoff_review",
      safety_policy_code: "hospital-core",
      safety_policy_version: 1,
      transitions: [],
      stages: [{
        id: "handoff_review",
        owner: "integration_clinician",
        title: "Synthetic cross-service handoff review",
        automation_class: "B",
        requires_evidence: false
      }]
    };
    const handoffPathwayHash = sha256Canonical(handoffPathwayDefinition);
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status, definition, definition_sha256,
         approved_by_issuer, approved_by_subject, approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'treatment', 'workflow-task-handoff', 1, 'approved', $3::jsonb, $4, $5, $6, now(), $5, $6)`,
      [tenantA, facilityA, JSON.stringify(handoffPathwayDefinition), handoffPathwayHash, issuer, subject]
    );
    const scopeProbe = await withAuthorizedTransaction(app, createContext, async client => {
      const result = await client.query(
        "SELECT current_user AS current_user, " +
        "current_setting('medflow.tenant_id', true) AS tenant_id, " +
        "current_setting('medflow.facility_id', true) AS facility_id, " +
        "current_setting('medflow.service_id', true) AS service_id, " +
        "current_setting('medflow.actor_issuer', true) AS actor_issuer, " +
        "current_setting('medflow.actor_subject', true) AS actor_subject, " +
        "current_setting('medflow.permission_code', true) AS permission_code"
      );
      return result.rows[0];
    });
    assert.deepEqual(scopeProbe, {
      current_user: "medflow_app",
      tenant_id: tenantA,
      facility_id: facilityA,
      service_id: serviceA,
      actor_issuer: issuer,
      actor_subject: subject,
      permission_code: "patient.create"
    });
    const idempotencyKey = randomUUID();
    const correlationId = randomUUID();

    await assert.rejects(
      createPatient(app, reviewerPatientCreateContext, {
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "INITIAL_INTAKE_AUTHORITY_REQUIRED" && error.status === 403
    );

    const [createOne, createTwo] = await Promise.all([
      createPatient(app, createContext, { idempotencyKey, correlationId }),
      createPatient(app, createContext, { idempotencyKey, correlationId: randomUUID() })
    ]);
    assert.equal(createOne.id, createTwo.id, "concurrent retries must return one durable patient ID");
    assert.deepEqual([createOne.replayed, createTwo.replayed].sort(), [false, true]);
    assert.equal(createOne.identity_state, "unresolved", "patient identity must not be auto-verified");
    assert.match(createOne.display_reference, /^PT-[0-9a-f-]{36}$/i, "the API must mint opaque patient references server-side");

    const secondPatient = await createPatient(app, createContext, {
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });

    // A different service in the same facility must not see this patient either.
    assert.equal((await listPatients(app, sameFacilityOtherServicePatientReadContext, {
      correlationId: randomUUID()
    })).length, 0);
    await assert.rejects(
      createEncounter(app, sameFacilityOtherServiceEncounterCreateContext, {
        patientId: createOne.id, idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "PATIENT_NOT_FOUND" && error.status === 404
    );

    // A service assignment alone must not expose any patient. A separately approved
    // patient-care-team relationship grants access only to the assigned patient.
    assert.equal((await listPatients(app, receiverPatientReadContext, { correlationId: randomUUID() })).length, 0);
    assert.equal((await listEncounters(app, receiverEncounterReadContext, {
      correlationId: randomUUID()
    })).length, 0);
    await assert.rejects(
      createEncounter(app, await resolve(tenantA, facilityA, "encounter.create", receiverToken), {
        patientId: createOne.id, idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "PATIENT_NOT_FOUND" && error.status === 404
    );
    await assert.rejects(
      createPatientCareTeamAssignment(app, careTeamAssignContext, {
        patientId: createOne.id, workforceAssignmentId: workforceIds.actorA,
        careRoleCode: "consulting_clinician",
        validFrom: new Date(Date.now() - 1000).toISOString(),
        validUntil: new Date(Date.now() + 3600000).toISOString()
      }, { idempotencyKey: randomUUID(), correlationId: randomUUID() }),
      error => error.code === "SELF_DELEGATION_FORBIDDEN" && error.status === 403
    );
    const pendingCareAssignment = await createPatientCareTeamAssignment(app, careTeamAssignContext, {
      patientId: createOne.id, workforceAssignmentId: workforceIds.receiverA,
      careRoleCode: "consulting_clinician",
      validFrom: new Date(Date.now() - 1000).toISOString(),
      validUntil: new Date(Date.now() + 3600000).toISOString()
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(pendingCareAssignment.status, "pending_approval");
    assert.equal((await listPatients(app, receiverPatientReadContext, { correlationId: randomUUID() })).length, 0);
    await assert.rejects(
      withAuthorizedTransaction(app, careTeamApproveSelfContext, client => client.query(
        `UPDATE patient_administration.patient_care_team_assignments
            SET status='active', approved_by_issuer=$5, approved_by_subject=$6,
                approved_at=now(), record_version=record_version+1
          WHERE tenant_id=$1 AND facility_id=$2 AND service_id=$3 AND id=$4`,
        [tenantA, facilityA, serviceA, pendingCareAssignment.id, issuer, subject]
      )),
      error => error.code === "42501"
    );
    await assert.rejects(
      approvePatientCareTeamAssignment(app, careTeamApproveSelfContext, {
        assignmentId: pendingCareAssignment.id, expectedVersion: pendingCareAssignment.record_version
      }, { idempotencyKey: randomUUID(), correlationId: randomUUID() }),
      error => error.code === "SEPARATION_OF_DUTIES_REQUIRED" && error.status === 403
    );
    const approvedCareAssignment = await approvePatientCareTeamAssignment(app, reviewerCareTeamApproveContext, {
      assignmentId: pendingCareAssignment.id, expectedVersion: pendingCareAssignment.record_version
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(approvedCareAssignment.status, "active");
    assert.equal(approvedCareAssignment.approved_by_subject, reviewerSubject);
    const receiverVisiblePatients = await listPatients(app, receiverPatientReadContext, { correlationId: randomUUID() });
    assert.deepEqual(receiverVisiblePatients.map(row => row.id), [createOne.id]);
    const visibleCareTeam = await listPatientCareTeamAssignments(app, careTeamReadContext, {
      patientId: createOne.id, correlationId: randomUUID()
    });
    assert.equal(visibleCareTeam.length, 2);
    const initialCareAssignment = visibleCareTeam.find(row => row.origin_code === "initial_registration");
    assert.ok(initialCareAssignment, "patient registration must create the registrar's initial-intake relationship");
    assert.ok(visibleCareTeam.some(row => row.id === approvedCareAssignment.id && row.status === "active"));

    const identityCase = await createIdentityMatchCase(app, identityMatchContext, {
      patientId: createOne.id, identifierSystem: "https://hospital.example.org/mrn",
      identifierType: "mrn", identifierValue: "MRN-INTEGRATION-0001",
      sourceRecordRef: "SRC-HIS-INTEGRATION-0001", expectedVersion: 1,
      idempotencyKey: "identity-create-integration-01", correlationId: randomUUID(),
      keyring: identityKeyring
    });
    assert.equal(identityCase.status, "pending");
    assert.equal(identityCase.match_state, "unmatched");
    assert.equal(Object.hasOwn(identityCase, "identifier_hmac"), false);
    await assert.rejects(
      adjudicateIdentityMatchCase(app, identityAdjudicateContext, {
        caseId: identityCase.case_id, decision: "accept_identifier", expectedVersion: 1,
        reasonCode: "source_verified", idempotencyKey: "identity-self-review-0001",
        correlationId: randomUUID()
      }),
      error => error.code === "SELF_ADJUDICATION_FORBIDDEN" && error.status === 409
    );
    const acceptedIdentity = await adjudicateIdentityMatchCase(app, reviewerIdentityContext, {
      caseId: identityCase.case_id, decision: "accept_identifier", expectedVersion: 1,
      reasonCode: "source_verified", idempotencyKey: "identity-review-integration-01",
      correlationId: randomUUID()
    });
    assert.equal(acceptedIdentity.status, "accepted");
    assert.equal(acceptedIdentity.patient_record_version, 3);
    // The runtime RLS policy hides terminal cases from the UPDATE path. Verify the
    // database trigger independently as a defense against privileged SQL mutation.
    await assert.rejects(
      admin.query(
        `UPDATE patient_administration.identity_match_cases
            SET status = 'rejected', record_version = record_version + 1,
                reviewed_by_issuer = $3, reviewed_by_subject = $4,
                reviewed_at = now(), reason_code = 'source_not_trusted'
          WHERE tenant_id = $1 AND id = $2`,
        [tenantA, identityCase.case_id, issuer, subject]
      ),
      error => error.code === "42501"
    );
    const identityCaseDetail = await getIdentityMatchCase(app, identityAdjudicateContext, {
      caseId: identityCase.case_id, correlationId: randomUUID()
    });
    const identityEvidenceRef = identityCaseDetail.decisions[0].evidence_ref;
    assert.match(identityEvidenceRef, /^urn:medflow:evidence:identity-decision:/);
    const persistedIdentifier = await admin.query(
      "SELECT identifier_hmac FROM patient_administration.external_identifiers WHERE tenant_id = $1 AND patient_id = $2",
      [tenantA, createOne.id]
    );
    assert.equal(persistedIdentifier.rowCount, 1);
    assert.equal(JSON.stringify(persistedIdentifier.rows).includes("MRN-INTEGRATION-0001"), false);
    assert.equal((await listPatients(app, readContext)).find(row => row.id === createOne.id).identity_state, "unresolved");

    const encounterKey = randomUUID();
    const encounter = await createEncounter(app, encounterContext, {
      patientId: createOne.id, idempotencyKey: encounterKey, correlationId: randomUUID()
    });
    await assert.rejects(
      createEncounter(app, encounterContext, {
        patientId: secondPatient.id, idempotencyKey: encounterKey, correlationId: randomUUID()
      }),
      error => error.code === "IDEMPOTENCY_KEY_REUSED" && error.status === 409
    );
    assert.equal(encounter.patient_id, createOne.id);

    assert.equal(encounter.status, "registered");

    const workflowStartKey = randomUUID();
    const workflowStarted = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id, pathwayId: "patient-journey-core", pathwayVersion: 1,
      idempotencyKey: workflowStartKey, correlationId: randomUUID()
    });
    assert.equal(workflowStarted.instance.status, "in_progress");
    assert.equal(workflowStarted.instance.current_stage, "identity_resolution");
    assert.equal(workflowStarted.initial_task.status, "queued");
    assert.equal(workflowStarted.initial_task.requires_evidence, true);
    const workflowReplay = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id, pathwayId: "patient-journey-core", pathwayVersion: 1,
      idempotencyKey: workflowStartKey, correlationId: randomUUID()
    });
    assert.equal(workflowReplay.replayed, true);
    assert.equal(workflowReplay.instance.id, workflowStarted.instance.id);

    const workflowInbox = await listWorkflowTasks(app, workflowTaskReadContext, { correlationId: randomUUID() });
    assert.ok(workflowInbox.some(task => task.id === workflowStarted.initial_task.id));
    const claimedTask = await claimWorkflowTask(app, workflowTaskClaimContext, {
      taskId: workflowStarted.initial_task.id, expectedVersion: 1,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(claimedTask.task.status, "assigned");
    assert.equal(claimedTask.task.owner_subject, subject);
    await assert.rejects(
      transitionWorkflowTask(app, workflowTaskUpdateContext, {
        taskId: workflowStarted.initial_task.id, operation: "complete", expectedVersion: 2,
        reasonCode: "evidence_missing", evidenceRefs: [],
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "TASK_EVIDENCE_REQUIRED" && error.status === 409
    );
    const startedTask = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: workflowStarted.initial_task.id, operation: "start", expectedVersion: 2,
      reasonCode: "work_started", evidenceRefs: [],
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(startedTask.task.status, "in_progress");
    const fakeIdentityEvidenceRef = `urn:medflow:evidence:identity-decision:${randomUUID()}:${randomUUID()}`;
    await assert.rejects(
      transitionWorkflowTask(app, workflowTaskUpdateContext, {
        taskId: workflowStarted.initial_task.id, operation: "complete", expectedVersion: 3,
        reasonCode: "source_reviewed", evidenceRefs: [fakeIdentityEvidenceRef],
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "WORKFLOW_EVIDENCE_NOT_VERIFIED" && error.status === 409
    );
    await assert.rejects(
      transitionWorkflowTask(app, workflowTaskUpdateContext, {
        taskId: workflowStarted.initial_task.id, operation: "complete", expectedVersion: 3,
        reasonCode: "source_reviewed", evidenceRefs: ["urn:medflow:evidence:synthetic:identity-review-001"],
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "INVALID_EVIDENCE_REFERENCES" && error.status === 400
    );
    const completedTask = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: workflowStarted.initial_task.id, operation: "complete", expectedVersion: 3,
      reasonCode: "source_reviewed",
      evidenceRefs: [identityEvidenceRef],
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(completedTask.task.status, "completed");
    assert.equal(completedTask.task.record_version, 4);
    const workflowDetail = await getWorkflowInstance(app, workflowReadContext, {
      instanceId: workflowStarted.instance.id, correlationId: randomUUID()
    });
    assert.equal(workflowDetail.tasks.length, 1);
    assert.equal(workflowDetail.tasks[0].status, "completed");
    assert.equal(workflowDetail.tasks[0].evidence_refs.length, 1);
    assert.equal(workflowDetail.tasks[0].verified_evidence.length, 1);
    assert.equal(workflowDetail.tasks[0].verified_evidence[0].evidence_type, "identity_decision");
    assert.equal(workflowDetail.tasks[0].verified_evidence[0].source_state, "accepted");
    assert.equal(workflowDetail.instance.safety_policy_code, "hospital-core");
    assert.equal(workflowDetail.instance.safety_policy_version, 1);
    const stageAdvanceKey = randomUUID();
    const stageAdvance = await advanceWorkflowStage(app, workflowStageAdvanceContext, {
      instanceId: workflowStarted.instance.id,
      targetStage: "encounter_registration",
      expectedVersion: workflowDetail.instance.record_version,
      reasonCode: "identity_reviewed",
      idempotencyKey: stageAdvanceKey,
      correlationId: randomUUID()
    });
    assert.equal(stageAdvance.advanced, true);
    assert.equal(stageAdvance.next_task.stage_id, "encounter_registration");
    assert.ok(stageAdvance.safety_findings.some(item =>
      item.hook === "identity" && item.status === "unknown" && item.action === "warn"
    ));
    assert.ok(stageAdvance.safety_findings.some(item =>
      item.hook === "diagnostic" && item.status === "unknown"
    ));
    const stageAdvanceReplay = await advanceWorkflowStage(app, workflowStageAdvanceContext, {
      instanceId: workflowStarted.instance.id,
      targetStage: "encounter_registration",
      expectedVersion: workflowDetail.instance.record_version,
      reasonCode: "identity_reviewed",
      idempotencyKey: stageAdvanceKey,
      correlationId: randomUUID()
    });
    assert.equal(stageAdvanceReplay.replayed, true);
    const workflowAfterAdvance = await getWorkflowInstance(app, workflowReadContext, {
      instanceId: workflowStarted.instance.id, correlationId: randomUUID()
    });
    assert.equal(workflowAfterAdvance.instance.current_stage, "encounter_registration");
    assert.equal(workflowAfterAdvance.stage_transitions.length, 1);
    assert.equal(workflowAfterAdvance.safety_evaluations.length, 1);
    assert.equal(workflowAfterAdvance.tasks.length, 2);

    const strictWorkflow = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id, pathwayId: "patient-journey-strict", pathwayVersion: 1,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const strictClaim = await claimWorkflowTask(app, workflowTaskClaimContext, {
      taskId: strictWorkflow.initial_task.id, expectedVersion: 1,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const strictStart = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: strictWorkflow.initial_task.id, operation: "start",
      expectedVersion: strictClaim.task.record_version, reasonCode: "work_started",
      evidenceRefs: [], idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const strictComplete = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: strictWorkflow.initial_task.id, operation: "complete",
      expectedVersion: strictStart.task.record_version, reasonCode: "source_reviewed",
      evidenceRefs: [identityEvidenceRef],
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(strictComplete.task.status, "completed");
    const strictBeforeAdvance = await getWorkflowInstance(app, workflowReadContext, {
      instanceId: strictWorkflow.instance.id, correlationId: randomUUID()
    });
    const strictAdvance = await advanceWorkflowStage(app, workflowStageAdvanceContext, {
      instanceId: strictWorkflow.instance.id, targetStage: "encounter_registration",
      expectedVersion: strictBeforeAdvance.instance.record_version,
      reasonCode: "identity_gate", idempotencyKey: "strict-stage-advance-001",
      correlationId: randomUUID()
    });
    assert.equal(strictAdvance.advanced, false);
    assert.equal(strictAdvance.decision, "blocked");
    assert.ok(strictAdvance.findings.some(item =>
      item.code === "IDENTITY_UNVERIFIED" && item.action === "block"
    ));
    const strictAfterAdvance = await getWorkflowInstance(app, workflowReadContext, {
      instanceId: strictWorkflow.instance.id, correlationId: randomUUID()
    });
    assert.equal(strictAfterAdvance.instance.current_stage, "identity_resolution");
    assert.equal(strictAfterAdvance.stage_transitions.length, 0);
    assert.equal(strictAfterAdvance.safety_evaluations.length, 1);
    assert.equal(strictAfterAdvance.safety_evaluations[0].decision, "blocked");

    // Explicit task handoff: custody remains with the source owner until a distinct
    // actor in the target role accepts. Cancel and decline both return the task to source.
    const handoffWorkflow = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id, pathwayId: "workflow-task-handoff", pathwayVersion: 1,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const handoffClaimed = await claimWorkflowTask(app, workflowTaskClaimContext, {
      taskId: handoffWorkflow.initial_task.id, expectedVersion: 1,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const handoffStarted = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: handoffWorkflow.initial_task.id, operation: "start",
      expectedVersion: handoffClaimed.task.record_version, reasonCode: "work_started",
      evidenceRefs: [], idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(handoffStarted.task.record_version, 3);

    const cancelledHandoff = await createWorkflowTaskHandoff(app, workflowHandoffCreateContext, {
      taskId: handoffWorkflow.initial_task.id,
      targetRoleCode: "receiving_clinician",
      expectedVersion: handoffStarted.task.record_version,
      reasonCode: "specialty_review",
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(cancelledHandoff.handoff.status, "pending");
    assert.equal(cancelledHandoff.task.status, "waiting_external");
    assert.equal(cancelledHandoff.task.owner_subject, subject);
    assert.equal(cancelledHandoff.task.owner_role_code, "integration_clinician");
    assert.equal(cancelledHandoff.task.record_version, 4);
    await assert.rejects(
      createWorkflowTaskHandoff(app, workflowHandoffCreateContext, {
        taskId: handoffWorkflow.initial_task.id,
        targetRoleCode: "integration_clinician",
        expectedVersion: cancelledHandoff.task.record_version,
        reasonCode: "same_role_route",
        idempotencyKey: randomUUID(),
        correlationId: randomUUID()
      }),
      error => error.code === "HANDOFF_TARGET_ROLE_UNCHANGED" && error.status === 409
    );
    await assert.rejects(
      createWorkflowTaskHandoff(app, workflowHandoffCreateContext, {
        taskId: handoffWorkflow.initial_task.id,
        targetRoleCode: "receiving_clinician",
        expectedVersion: cancelledHandoff.task.record_version,
        reasonCode: "duplicate_request",
        idempotencyKey: randomUUID(),
        correlationId: randomUUID()
      }),
      error => error.code === "WORKFLOW_HANDOFF_ALREADY_PENDING" && error.status === 409
    );

    const receiverInbox = await listWorkflowHandoffs(app, receiverHandoffReadContext, {
      correlationId: randomUUID()
    });
    assert.ok(receiverInbox.some(item => item.id === cancelledHandoff.handoff.id));
    const sourceInbox = await listWorkflowHandoffs(app, workflowHandoffReadContext, {
      correlationId: randomUUID()
    });
    assert.ok(sourceInbox.some(item => item.id === cancelledHandoff.handoff.id));

    await assert.rejects(
      transitionWorkflowTask(app, workflowTaskUpdateContext, {
        taskId: handoffWorkflow.initial_task.id, operation: "block",
        expectedVersion: cancelledHandoff.task.record_version, reasonCode: "handoff_pending",
        evidenceRefs: [], idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "WORKFLOW_HANDOFF_PENDING" && error.status === 409
    );

    const cancelledResponse = await cancelWorkflowHandoff(app, workflowHandoffCancelContext, {
      handoffId: cancelledHandoff.handoff.id, expectedVersion: 1,
      reasonCode: "source_replanned", idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(cancelledResponse.handoff.status, "cancelled");
    assert.equal(cancelledResponse.task.status, "in_progress");
    assert.equal(cancelledResponse.task.owner_subject, subject);
    assert.equal(cancelledResponse.task.owner_role_code, "integration_clinician");
    assert.equal(cancelledResponse.task.record_version, 5);

    const declinedHandoff = await createWorkflowTaskHandoff(app, workflowHandoffCreateContext, {
      taskId: handoffWorkflow.initial_task.id,
      targetRoleCode: "receiving_clinician",
      expectedVersion: cancelledResponse.task.record_version,
      reasonCode: "specialty_review",
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(declinedHandoff.task.record_version, 6);
    const declinedResponse = await respondWorkflowHandoff(app, receiverHandoffRespondContext, {
      handoffId: declinedHandoff.handoff.id, decision: "decline", expectedVersion: 1,
      reasonCode: "recipient_unavailable", idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(declinedResponse.handoff.status, "declined");
    assert.equal(declinedResponse.task.status, "in_progress");
    assert.equal(declinedResponse.task.owner_subject, subject);
    assert.equal(declinedResponse.task.owner_role_code, "integration_clinician");
    assert.equal(declinedResponse.task.record_version, 7);

    const acceptedHandoff = await createWorkflowTaskHandoff(app, workflowHandoffCreateContext, {
      taskId: handoffWorkflow.initial_task.id,
      targetRoleCode: "receiving_clinician",
      expectedVersion: declinedResponse.task.record_version,
      reasonCode: "specialty_review",
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(acceptedHandoff.task.record_version, 8);
    const acceptedResponse = await respondWorkflowHandoff(app, receiverHandoffRespondContext, {
      handoffId: acceptedHandoff.handoff.id, decision: "accept", expectedVersion: 1,
      reasonCode: "recipient_accepted", idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(acceptedResponse.handoff.status, "accepted");
    assert.equal(acceptedResponse.task.status, "assigned");
    assert.equal(acceptedResponse.task.owner_subject, receiverSubject);
    assert.equal(acceptedResponse.task.owner_role_code, "receiving_clinician");
    assert.equal(acceptedResponse.task.record_version, 9);

    await assert.rejects(
      transitionWorkflowTask(app, workflowTaskUpdateContext, {
        taskId: handoffWorkflow.initial_task.id, operation: "start",
        expectedVersion: acceptedResponse.task.record_version, reasonCode: "stale_source_owner",
        evidenceRefs: [], idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "TASK_NOT_OWNED_BY_ACTOR" && error.status === 403
    );
    const receiverContinuesTask = await transitionWorkflowTask(app, receiverTaskUpdateContext, {
      taskId: handoffWorkflow.initial_task.id, operation: "start",
      expectedVersion: acceptedResponse.task.record_version, reasonCode: "receiver_continues",
      evidenceRefs: [], idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(receiverContinuesTask.task.status, "in_progress");
    assert.equal(receiverContinuesTask.task.owner_subject, receiverSubject);
    assert.equal(receiverContinuesTask.task.owner_role_code, "receiving_clinician");

    const handoffHistory = await listWorkflowHandoffs(app, receiverHandoffReadContext, {
      correlationId: randomUUID()
    });
    assert.ok(!handoffHistory.some(item => item.id === cancelledHandoff.handoff.id),
      "recipient role must not see a cancellation issued by the source owner");
    assert.ok(handoffHistory.some(item => item.id === declinedHandoff.handoff.id &&
      item.history.some(event => event.to_status === "declined")));
    assert.ok(handoffHistory.some(item => item.id === acceptedHandoff.handoff.id &&
      item.history.some(event => event.to_status === "accepted")));
    const sourceHandoffHistory = await listWorkflowHandoffs(app, workflowHandoffReadContext, {
      correlationId: randomUUID()
    });
    assert.ok(sourceHandoffHistory.some(item => item.id === cancelledHandoff.handoff.id &&
      item.history.some(event => event.to_status === "cancelled")));

    // Durable SLA worker: deadline events are created transactionally with queued tasks,
    // claimed with a fencing lease, retried with backoff and cancelled on task completion.
    await assert.rejects(
      startWorkflowForEncounter(app, workflowStartContext, {
        encounterId: encounter.id,
        pathwayId: "workflow-task-sla-static",
        pathwayVersion: 1,
        idempotencyKey: randomUUID(),
        correlationId: randomUUID()
      }),
      error => error.code === "INVALID_APPROVED_PATHWAY"
    );

    const slaWorkflow = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id,
      pathwayId: "workflow-task-sla",
      pathwayVersion: 1,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.ok(slaWorkflow.initial_task.due_at);
    assert.equal(
      new Date(slaWorkflow.initial_task.due_at).getTime(),
      new Date(slaWorkflow.initial_task.created_at).getTime(),
      "zero-second SLA must be calculated from the same database transaction timestamp as task creation"
    );
    const claimedDeadlineBatch = await claimDueWorkflowTaskDeadlineEvents(app, workflowSlaWorkerContext, {
      limit: 10, leaseSeconds: 120, correlationId: randomUUID()
    });
    const claimedDeadline = claimedDeadlineBatch.claimed.find(
      event => event.task_id === slaWorkflow.initial_task.id
    );
    assert.ok(claimedDeadline, "past-due queued task should yield one durable SLA lease");
    assert.equal(claimedDeadline.attempt_count, 1);
    assert.equal(claimedDeadline.lease_generation, 1);
    const duplicateDeadlineClaim = await claimDueWorkflowTaskDeadlineEvents(app, workflowSlaWorkerContext, {
      limit: 10, leaseSeconds: 120, correlationId: randomUUID()
    });
    assert.ok(!duplicateDeadlineClaim.claimed.some(event => event.id === claimedDeadline.id),
      "an unexpired lease must not be claimed twice");

    await assert.rejects(
      completeWorkflowTaskDeadlineEvent(app, workflowSlaWorkerContext, {
        eventId: claimedDeadline.id,
        leaseToken: randomUUID(),
        correlationId: randomUUID()
      }),
      error => error.code === "WORKFLOW_SLA_LEASE_LOST" && error.status === 409
    );
    const processedDeadline = await completeWorkflowTaskDeadlineEvent(app, workflowSlaWorkerContext, {
      eventId: claimedDeadline.id,
      leaseToken: claimedDeadline.lease_token,
      correlationId: randomUUID()
    });
    assert.equal(processedDeadline.status, "processed");
    const processedDeadlineRow = await withAuthorizedTransaction(app, workflowSlaWorkerContext, async client => {
      const result = await client.query(
        "SELECT status, attempt_count, lease_generation, processed_at FROM workflow.task_sla_events WHERE id=$1",
        [claimedDeadline.id]
      );
      return result.rows[0];
    });
    assert.equal(processedDeadlineRow.status, "processed");
    assert.ok(processedDeadlineRow.processed_at);
    const deadlineOutbox = await admin.query(
      "SELECT count(*)::int AS count FROM integration.outbox_events WHERE aggregate_type='workflow' AND aggregate_id=$1 AND event_type='com.medflow.workflow.task-deadline-exceeded.v1'",
      [slaWorkflow.instance.id]
    );
    assert.equal(deadlineOutbox.rows[0].count, 1);

    const slaTaskClaim = await claimWorkflowTask(app, workflowTaskClaimContext, {
      taskId: slaWorkflow.initial_task.id,
      expectedVersion: slaWorkflow.initial_task.record_version,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const slaTaskStarted = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: slaWorkflow.initial_task.id,
      operation: "start",
      expectedVersion: slaTaskClaim.task.record_version,
      reasonCode: "deadline_review_started",
      evidenceRefs: [],
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const slaTaskCompleted = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: slaWorkflow.initial_task.id,
      operation: "complete",
      expectedVersion: slaTaskStarted.task.record_version,
      reasonCode: "deadline_review_completed",
      evidenceRefs: [],
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(slaTaskCompleted.task.status, "completed");
    const slaInstanceBeforeAdvance = await getWorkflowInstance(app, workflowReadContext, {
      instanceId: slaWorkflow.instance.id,
      correlationId: randomUUID()
    });
    const slaStageAdvance = await advanceWorkflowStage(app, workflowStageAdvanceContext, {
      instanceId: slaWorkflow.instance.id,
      targetStage: "follow_up_review",
      expectedVersion: slaInstanceBeforeAdvance.instance.record_version,
      reasonCode: "deadline_review_complete",
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(slaStageAdvance.advanced, true);
    const expectedFollowUpDue = new Date(slaStageAdvance.next_task.created_at).getTime() + 120000;
    assert.equal(
      new Date(slaStageAdvance.next_task.due_at).getTime(),
      expectedFollowUpDue,
      "stage deadline must be calculated relative to the stage task's creation time"
    );
    const followUpSlaResult = await admin.query(
      `SELECT e.status, e.due_at, t.created_at
         FROM workflow.task_sla_events e
         JOIN workflow.tasks t
           ON t.tenant_id=e.tenant_id AND t.facility_id=e.facility_id
          AND t.purpose_code=e.purpose_code AND t.id=e.task_id
        WHERE e.tenant_id=$1 AND e.facility_id=$2 AND e.purpose_code=$3 AND e.task_id=$4`,
      [tenantA, facilityA, "treatment", slaStageAdvance.next_task.id]
    );
    const followUpSlaEvent = followUpSlaResult.rows[0];
    assert.equal(followUpSlaEvent.status, "pending");
    assert.equal(
      new Date(followUpSlaEvent.due_at).getTime() - new Date(followUpSlaEvent.created_at).getTime(),
      120000
    );

    const retryWorkflow = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id,
      pathwayId: "workflow-task-sla",
      pathwayVersion: 1,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const retryBatch = await claimDueWorkflowTaskDeadlineEvents(app, workflowSlaWorkerContext, {
      limit: 10, leaseSeconds: 120, correlationId: randomUUID()
    });
    const retryLease = retryBatch.claimed.find(event => event.task_id === retryWorkflow.initial_task.id);
    assert.ok(retryLease);
    const retryResult = await retryWorkflowTaskDeadlineEvent(app, workflowSlaWorkerContext, {
      eventId: retryLease.id,
      leaseToken: retryLease.lease_token,
      errorCode: "outbox_temporarily_unavailable",
      correlationId: randomUUID()
    });
    assert.equal(retryResult.status, "pending");
    assert.equal(retryResult.attempt_count, 1);
    assert.equal(retryResult.lease_generation, 1);
    assert.ok(new Date(retryResult.next_attempt_at).getTime() > Date.now());

    const terminalSlaWorkflow = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id,
      pathwayId: "workflow-task-sla",
      pathwayVersion: 1,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const terminalLeaseBatch = await claimDueWorkflowTaskDeadlineEvents(app, workflowSlaWorkerContext, {
      limit: 10, leaseSeconds: 120, correlationId: randomUUID()
    });
    const terminalLease = terminalLeaseBatch.claimed.find(
      event => event.task_id === terminalSlaWorkflow.initial_task.id
    );
    assert.ok(terminalLease);
    const terminalClaim = await claimWorkflowTask(app, workflowTaskClaimContext, {
      taskId: terminalSlaWorkflow.initial_task.id,
      expectedVersion: 1,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const terminalStarted = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: terminalSlaWorkflow.initial_task.id,
      operation: "start",
      expectedVersion: terminalClaim.task.record_version,
      reasonCode: "work_started",
      evidenceRefs: [],
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const terminalCompleted = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: terminalSlaWorkflow.initial_task.id,
      operation: "complete",
      expectedVersion: terminalStarted.task.record_version,
      reasonCode: "deadline_task_completed",
      evidenceRefs: [],
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(terminalCompleted.task.status, "completed");
    const cancelledDeadlineRow = await withAuthorizedTransaction(app, workflowSlaWorkerContext, async client => {
      const result = await client.query(
        "SELECT status, lease_token, lease_owner_issuer FROM workflow.task_sla_events WHERE id=$1",
        [terminalLease.id]
      );
      return result.rows[0];
    });
    assert.equal(cancelledDeadlineRow.status, "cancelled");
    assert.equal(cancelledDeadlineRow.lease_token, null);
    assert.equal(cancelledDeadlineRow.lease_owner_issuer, null);
    await assert.rejects(
      completeWorkflowTaskDeadlineEvent(app, workflowSlaWorkerContext, {
        eventId: terminalLease.id,
        leaseToken: terminalLease.lease_token,
        correlationId: randomUUID()
      }),
      error => error.code === "WORKFLOW_SLA_LEASE_LOST" && error.status === 409
    );

    // Persisted Capture vertical slice: synthetic candidates are linked to opaque Core IDs,
    // remain separate from the patient master, and require field-level human review.
    const captureSource = {
      system: "DEMO-HIS",
      record_id: "SRC-DEMO-CORE-001",
      version: "v1",
      observed_at: "2026-12-17T12:00:00Z"
    };
    const captureCommand = assertPersistedIntakeImport({
      patient_id: createOne.id,
      encounter_id: encounter.id,
      synthetic: true,
      fields: {
        name: { value: "Paciente DEMO-CORE-001", source: captureSource },
        age: { value: 37, source: captureSource },
        sex: { value: "F", source: captureSource },
        encounter: { value: "ENC-DEMO-CORE-001", source: captureSource },
        service: { value: "Servicio DEMO-MED", source: captureSource }
      }
    });
    const captureIdempotencyKey = randomUUID();
    const persistedImport = await createPersistedIntakeImport(app, captureCreateContext, captureCommand, {
      idempotencyKey: captureIdempotencyKey,
      correlationId: randomUUID()
    });
    assert.equal(persistedImport.review_state, "pending_human_review");
    assert.equal(persistedImport.field_count, 5);
    assert.ok(persistedImport.event_id);
    const persistedReplay = await createPersistedIntakeImport(app, captureCreateContext, captureCommand, {
      idempotencyKey: captureIdempotencyKey,
      correlationId: randomUUID()
    });
    assert.equal(persistedReplay.replayed, true);
    assert.equal(persistedReplay.id, persistedImport.id);
    assert.equal(Object.hasOwn(persistedReplay, "fields"), false, "idempotency payload must not duplicate candidate values");

    const loadedImport = await getPersistedIntakeImport(app, captureReadContext, persistedImport.id, {
      correlationId: randomUUID()
    });
    assert.equal(loadedImport.fields.length, 5);
    assert.equal(loadedImport.fields.find(field => field.field === "name").review_status, "candidate");
    assert.equal(loadedImport.fields.find(field => field.field === "name").provenance.source_system, "DEMO-HIS");

    // Capture media uses an institution-scoped manifest and a two-phase storage saga.
    // The scanner here is a deterministic test double, not an antimalware product.
    const mediaBytes = Buffer.from(
      "%PDF-1.7\\nMEDFLOW-SYNTHETIC-FIXTURE-V1\\nSynthetic document fixture\\n%%EOF\\n",
      "ascii"
    );
    const mediaIdempotencyKey = randomUUID();
    const mediaUpload = await createCaptureMediaObject(app, mediaCreateContext, {
      importId: persistedImport.id,
      bytes: mediaBytes,
      mediaType: "application/pdf",
      synthetic: true,
      idempotencyKey: mediaIdempotencyKey,
      correlationId: randomUUID()
    }, { store: mediaStore, scanner: mediaScanner });
    assert.equal(mediaUpload.storage_state, "quarantined");
    assert.equal(mediaUpload.scan_status, "clean");
    assert.equal(mediaUpload.review_status, "pending");
    assert.equal(mediaUpload.record_version, 2);
    assert.equal(mediaUpload.sha256.length, 64);
    assert.equal(Object.hasOwn(mediaUpload, "encryption_key_id"), false);

    const captureWorkflow = await startWorkflowForEncounter(app, workflowStartContext, {
      encounterId: encounter.id, pathwayId: "capture-evidence-review", pathwayVersion: 1,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const captureClaim = await claimWorkflowTask(app, workflowTaskClaimContext, {
      taskId: captureWorkflow.initial_task.id, expectedVersion: 1,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const captureStarted = await transitionWorkflowTask(app, workflowTaskUpdateContext, {
      taskId: captureWorkflow.initial_task.id, operation: "start",
      expectedVersion: captureClaim.task.record_version, reasonCode: "capture_review_started",
      evidenceRefs: [], idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const quarantinedMediaEvidenceRef = `urn:medflow:evidence:capture-media:${mediaUpload.id}:${mediaUpload.sha256}`;
    await assert.rejects(
      transitionWorkflowTask(app, workflowTaskUpdateContext, {
        taskId: captureWorkflow.initial_task.id, operation: "complete",
        expectedVersion: captureStarted.task.record_version, reasonCode: "source_not_approved",
        evidenceRefs: [quarantinedMediaEvidenceRef], idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "WORKFLOW_EVIDENCE_NOT_VERIFIED" && error.status === 409
    );

    const mediaMetadata = await getCaptureMediaObject(app, mediaReadContext, mediaUpload.id, {
      correlationId: randomUUID()
    });
    assert.equal(mediaMetadata.storage_state, "quarantined");
    await assert.rejects(
      readApprovedCaptureMediaObject(app, mediaReadContext, mediaStore, mediaUpload.id, {
        correlationId: randomUUID()
      }),
      error => error.code === "MEDIA_OBJECT_NOT_APPROVED" && error.status === 409
    );

    const mediaReview = await reviewCaptureMediaObject(app, mediaReviewContext, {
      mediaId: mediaUpload.id,
      decision: "approve",
      expectedVersion: 2,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(mediaReview.storage_state, "available");
    assert.equal(mediaReview.review_status, "approved");
    assert.equal(mediaReview.record_version, 3);
    const approvedMediaMetadata = await getCaptureMediaObject(app, mediaReadContext, mediaUpload.id, {
      correlationId: randomUUID()
    });
    assert.ok(approvedMediaMetadata.evidence_ref);
    const fieldReview = await reviewPersistedIntakeCandidate(app, captureReviewContext, {
      importId: persistedImport.id, fieldKey: "name", reviewStatus: "accepted",
      expectedVersion: 1, idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(fieldReview.review_status, "accepted");
    const candidateAdmin = await admin.connect();
    try {
      await candidateAdmin.query("BEGIN");
      await candidateAdmin.query(
        `SELECT set_config('medflow.permission_code', $1, true),
                set_config('medflow.actor_issuer', $2, true),
                set_config('medflow.actor_subject', $3, true)`,
        ["capture.import.review", issuer, subject]
      );
      await assert.rejects(
        candidateAdmin.query(
          `UPDATE capture.intake_candidates
              SET review_status = 'rejected', reviewed_by_issuer = $5,
                  reviewed_by_subject = $6, reviewed_at = now()
            WHERE tenant_id = $1 AND facility_id = $2 AND import_id = $3 AND field_key = $4`,
          [tenantA, facilityA, persistedImport.id, "name", issuer, subject]
        ),
        error => error.code === "42501"
      );
    } finally {
      await candidateAdmin.query("ROLLBACK");
      candidateAdmin.release();
    }
    const reviewedImport = await getPersistedIntakeImport(app, captureReadContext, persistedImport.id, {
      correlationId: randomUUID()
    });
    const acceptedNameEvidenceRef = reviewedImport.fields.find(field => field.field === "name").evidence_ref;
    assert.ok(acceptedNameEvidenceRef);
    // Evidence verification must hold a shared lock on the source until the task command commits.
    // A concurrent media disposition/review takes the matching exclusive advisory lock and must not race past evidence validation.
    const sourceLock = await admin.connect();
    let captureCompletionPromise;
    try {
      await sourceLock.query("BEGIN");
      await sourceLock.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`medflow:capture-media:${mediaUpload.id.toLowerCase()}`]
      );

      captureCompletionPromise = transitionWorkflowTask(app, workflowTaskUpdateContext, {
        taskId: captureWorkflow.initial_task.id, operation: "complete",
        expectedVersion: captureStarted.task.record_version, reasonCode: "sources_reviewed",
        evidenceRefs: [approvedMediaMetadata.evidence_ref, acceptedNameEvidenceRef],
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }).then(
        result => ({ status: "resolved", result }),
        error => ({ status: "rejected", error })
      );

      let sourceLockWaitObserved = false;
      const waitDeadline = Date.now() + 3000;
      while (Date.now() < waitDeadline) {
        const waiting = await admin.query(
          "SELECT count(*)::int AS count FROM pg_stat_activity " +
          "WHERE application_name LIKE 'medflow-test-runtime-test%' AND wait_event_type = 'Lock'"
        );
        if (waiting.rows[0].count > 0) {
          sourceLockWaitObserved = true;
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(
        sourceLockWaitObserved,
        true,
        "workflow evidence resolution must wait for the exclusive transaction advisory lock used by Capture media state mutations"
      );
    } finally {
      await sourceLock.query("ROLLBACK");
      sourceLock.release();
    }

    const captureCompletion = await captureCompletionPromise;
    assert.equal(captureCompletion.status, "resolved", captureCompletion.error?.message);
    const captureTaskCompleted = captureCompletion.result;
    assert.equal(captureTaskCompleted.task.status, "completed");
    assert.deepEqual(
      captureTaskCompleted.task.verified_evidence.map(item => item.evidence_type).sort(),
      ["capture_field", "capture_media"]
    );
    const captureWorkflowDetail = await getWorkflowInstance(app, workflowReadContext, {
      instanceId: captureWorkflow.instance.id, correlationId: randomUUID()
    });
    assert.equal(captureWorkflowDetail.tasks[0].verified_evidence.length, 2);
    const captureStageAdvance = await advanceWorkflowStage(app, workflowStageAdvanceContext, {
      instanceId: captureWorkflow.instance.id,
      targetStage: "evidence_validation",
      expectedVersion: captureWorkflowDetail.instance.record_version,
      reasonCode: "provenance_verified",
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(captureStageAdvance.advanced, true);
    assert.equal(captureStageAdvance.next_task.stage_id, "evidence_validation");
    const captureWorkflowAfterAdvance = await getWorkflowInstance(app, workflowReadContext, {
      instanceId: captureWorkflow.instance.id, correlationId: randomUUID()
    });
    assert.equal(captureWorkflowAfterAdvance.stage_transitions.length, 1);
    assert.equal(captureWorkflowAfterAdvance.tasks[0].verified_evidence.length, 2);

    const mediaReadback = await readApprovedCaptureMediaObject(
      app, mediaReadContext, mediaStore, mediaUpload.id, { correlationId: randomUUID() }
    );
    assert.deepEqual(mediaReadback.bytes, mediaBytes);
    assert.equal(mediaReadback.metadata.sha256, mediaUpload.sha256);

    const mediaReplay = await createCaptureMediaObject(app, mediaCreateContext, {
      importId: persistedImport.id,
      bytes: mediaBytes,
      mediaType: "application/pdf",
      synthetic: true,
      idempotencyKey: mediaIdempotencyKey,
      correlationId: randomUUID()
    }, { store: mediaStore, scanner: mediaScanner });
    assert.equal(mediaReplay.id, mediaUpload.id);
    assert.equal(mediaReplay.replayed, true);
    await assert.rejects(
      getCaptureMediaObject(app, await resolve(tenantA, facilityA2, "capture.media.read"), mediaUpload.id, {
        correlationId: randomUUID()
      }),
      error => error.code === "MEDIA_OBJECT_NOT_FOUND" && error.status === 404
    );

    const infectedBytes = Buffer.from(
      "%PDF-1.7\\nMEDFLOW-SYNTHETIC-FIXTURE-V1\\nMEDFLOW-TEST-INFECTED\\n%%EOF\\n",
      "ascii"
    );
    const infectedMedia = await createCaptureMediaObject(app, mediaCreateContext, {
      importId: persistedImport.id,
      bytes: infectedBytes,
      mediaType: "application/pdf",
      synthetic: true,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    }, { store: mediaStore, scanner: mediaScanner });
    assert.equal(infectedMedia.storage_state, "rejected");
    assert.equal(infectedMedia.scan_status, "infected");
    await assert.rejects(
      reviewCaptureMediaObject(app, mediaReviewContext, {
        mediaId: infectedMedia.id,
        decision: "approve",
        expectedVersion: 2,
        idempotencyKey: randomUUID(),
        correlationId: randomUUID()
      }),
      error => error.code === "MEDIA_OBJECT_NOT_REVIEWABLE" && error.status === 409
    );

    // Recovery worker: simulate a process crash after encrypted object publication
    // but before the manifest leaves upload_pending.
    const pendingMediaId = randomUUID();
    const pendingBytes = Buffer.from(
      "%PDF-1.7\\nMEDFLOW-SYNTHETIC-FIXTURE-V1\\nPending upload recovery fixture\\n%%EOF\\n",
      "ascii"
    );
    const pendingReceipt = await mediaStore.put({
      objectId: pendingMediaId, bytes: pendingBytes, mediaType: "application/pdf"
    });
    await admin.query(
      `INSERT INTO capture.media_objects (
         tenant_id, facility_id, id, import_id, purpose_code,
         storage_provider, storage_version, sha256, byte_size, media_type,
         storage_state, scan_status, review_status, synthetic_only,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, $4, 'treatment', $5, $6, $7, $8, 'application/pdf',
                 'upload_pending', 'not_scanned', 'pending', true, $9, $10)`,
      [
        tenantA, facilityA, pendingMediaId, persistedImport.id,
        pendingReceipt.storage_provider, pendingReceipt.storage_version,
        pendingReceipt.sha256, pendingReceipt.byte_size, issuer, subject
      ]
    );
    const uploadRecovery = await reconcileCaptureMediaObjects(app, mediaReconcileContext, {
      store: mediaStore, scanner: mediaScanner, limit: 10, correlationId: randomUUID()
    });
    assert.ok(uploadRecovery.upload_reconciled >= 1);
    const recoveredMedia = await getCaptureMediaObject(app, mediaReadContext, pendingMediaId, {
      correlationId: randomUUID()
    });
    assert.equal(recoveredMedia.storage_state, "quarantined");
    assert.equal(recoveredMedia.scan_status, "clean");

    // A due retention date does not override an active legal hold.
    const legalHold = await setCaptureMediaRetention(app, mediaRetentionContext, {
      mediaId: mediaUpload.id,
      retentionPolicyCode: "research-7y",
      retainUntil: new Date(Date.now() - 86400000).toISOString(),
      legalHold: true,
      legalHoldReason: "Active institutional legal review pending closure.",
      expectedVersion: 3,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(legalHold.legal_hold, true);
    assert.equal(legalHold.record_version, 4);
    const ordinaryMediaRead = await getCaptureMediaObject(app, mediaReadContext, mediaUpload.id, {
      correlationId: randomUUID()
    });
    assert.equal(ordinaryMediaRead.legal_hold, true);
    assert.equal(Object.hasOwn(ordinaryMediaRead, "legal_hold_reason"), false,
      "legal-hold rationale is restricted to the retention operator response");
    await assert.rejects(
      deleteCaptureMediaObject(app, mediaDeleteContext, mediaStore, {
        mediaId: mediaUpload.id,
        expectedVersion: 4,
        idempotencyKey: randomUUID(),
        correlationId: randomUUID()
      }),
      error => error.code === "MEDIA_OBJECT_LEGAL_HOLD" && error.status === 409
    );
    const heldRun = await reconcileCaptureMediaObjects(app, mediaReconcileContext, {
      store: mediaStore, scanner: mediaScanner, limit: 10, correlationId: randomUUID()
    });
    assert.equal(heldRun.deleted, 0);

    const holdReleased = await setCaptureMediaRetention(app, mediaRetentionContext, {
      mediaId: mediaUpload.id,
      retentionPolicyCode: "research-7y",
      retainUntil: new Date(Date.now() - 86400000).toISOString(),
      legalHold: false,
      expectedVersion: 4,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(holdReleased.legal_hold, false);
    assert.equal(holdReleased.record_version, 5);
    const dueDisposition = await reconcileCaptureMediaObjects(app, mediaReconcileContext, {
      store: mediaStore, scanner: mediaScanner, limit: 10, correlationId: randomUUID()
    });
    assert.ok(dueDisposition.deleted >= 1);
    const disposedMedia = await getCaptureMediaObject(app, mediaReadContext, mediaUpload.id, {
      correlationId: randomUUID()
    });
    assert.equal(disposedMedia.storage_state, "deleted");
    assert.equal(disposedMedia.legal_hold, false);
    await assert.rejects(
      mediaStore.get(mediaUpload.id),
      error => error.code === "MEDIA_OBJECT_NOT_FOUND" && error.status === 404
    );

    // Simulate a crash after the object store removes bytes but before the manifest finalizes.
    const crashAfterDeleteStore = {
      provider: mediaStore.provider,
      storageVersion: mediaStore.storageVersion,
      maxBytes: mediaStore.maxBytes,
      get: (...args) => mediaStore.get(...args),
      put: (...args) => mediaStore.put(...args),
      async delete(id) {
        await mediaStore.delete(id);
        const error = new Error("simulated process interruption after external delete");
        error.code = "SIMULATED_PROCESS_INTERRUPTION";
        throw error;
      }
    };
    await assert.rejects(
      deleteCaptureMediaObject(app, mediaDeleteContext, crashAfterDeleteStore, {
        mediaId: infectedMedia.id,
        expectedVersion: 2,
        idempotencyKey: randomUUID(),
        correlationId: randomUUID()
      }),
      error => error.code === "SIMULATED_PROCESS_INTERRUPTION"
    );
    const pendingDelete = await getCaptureMediaObject(app, mediaReadContext, infectedMedia.id, {
      correlationId: randomUUID()
    });
    assert.equal(pendingDelete.storage_state, "delete_pending");
    const deleteRecovery = await reconcileCaptureMediaObjects(app, mediaReconcileContext, {
      store: mediaStore, scanner: mediaScanner, limit: 10, correlationId: randomUUID()
    });
    assert.ok(deleteRecovery.deleted >= 1);
    const recoveredDelete = await getCaptureMediaObject(app, mediaReadContext, infectedMedia.id, {
      correlationId: randomUUID()
    });
    assert.equal(recoveredDelete.storage_state, "deleted");

    await assert.rejects(
      reviewPersistedIntakeCandidate(app, captureReviewContext, {
        importId: persistedImport.id, fieldKey: "age", reviewStatus: "accepted",
        expectedVersion: 1, idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "VERSION_CONFLICT"
    );

    let expectedCaptureVersion = reviewedImport.record_version;
    for (const [fieldKey, reviewStatus] of [["age", "rejected"], ["sex", "accepted"], ["encounter", "accepted"], ["service", "accepted"]]) {
      const reviewed = await reviewPersistedIntakeCandidate(app, captureReviewContext, {
        importId: persistedImport.id, fieldKey, reviewStatus,
        expectedVersion: expectedCaptureVersion,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      });
      expectedCaptureVersion += 1;
      assert.equal(reviewed.record_version, expectedCaptureVersion);
    }
    const fullyReviewed = await getPersistedIntakeImport(app, captureReadContext, persistedImport.id, {
      correlationId: randomUUID()
    });
    assert.equal(fullyReviewed.review_state, "reviewed");
    assert.ok(fullyReviewed.fields.every(field => field.review_status !== "candidate"));
    await assert.rejects(
      getPersistedIntakeImport(app, await resolve(tenantA, facilityA2, "capture.import.read"), persistedImport.id, {
        correlationId: randomUUID()
      }),
      error => error.code === "INTAKE_IMPORT_NOT_FOUND" && error.status === 404
    );

    assert.equal((await listPatients(app, readContext, { correlationId: randomUUID() })).length, 2);
    assert.equal((await listEncounters(app, encounterReadContext, { correlationId: randomUUID() })).length, 1);

    const bedEncounter = await createEncounter(app, encounterContext, {
      patientId: secondPatient.id, idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const bedEncounter2 = await createEncounter(app, encounterContext, {
      patientId: secondPatient.id, idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const bedInventory = await listBeds(app, bedReadContext, { correlationId: randomUUID() });
    assert.equal(bedInventory.length, 2);
    assert.ok(bedInventory.every(row => row.occupancy_status === "unoccupied"));
    const assignmentKey = randomUUID();
    const allocated = await changeBedAssignment(app, bedAssignContext, {
      encounterId: bedEncounter.id, operation: "assign", bedId: bedOne, expectedVersion: 1,
      idempotencyKey: assignmentKey, correlationId: randomUUID()
    });
    assert.equal(allocated.record_version, 2);
    assert.equal(allocated.assignment.bed_id, bedOne);
    const bedEncounterStarted = await updateEncounter(app, encounterUpdateContext, {
      encounterId: bedEncounter.id, status: "in_progress", expectedVersion: 2,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(bedEncounterStarted.record_version, 3);
    await assert.rejects(
      updateEncounter(app, encounterUpdateContext, {
        encounterId: bedEncounter.id, status: "completed", expectedVersion: 3,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "ACTIVE_BED_ASSIGNMENT" && error.status === 409
    );
    const allocationReplay = await changeBedAssignment(app, bedAssignContext, {
      encounterId: bedEncounter.id, operation: "assign", bedId: bedOne, expectedVersion: 1,
      idempotencyKey: assignmentKey, correlationId: randomUUID()
    });
    assert.equal(allocationReplay.replayed, true);
    assert.equal(allocationReplay.event_id, allocated.event_id);
    await assert.rejects(
      changeBedAssignment(app, bedAssignContext, {
        encounterId: bedEncounter2.id, operation: "assign", bedId: bedOne, expectedVersion: 1,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "BED_ALLOCATION_CONFLICT" && error.status === 409
    );
    const transferred = await changeBedAssignment(app, bedAssignContext, {
      encounterId: bedEncounter.id, operation: "assign", bedId: bedTwo, expectedVersion: 3,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(transferred.record_version, 4);
    assert.ok(transferred.released_assignment_id);
    const released = await changeBedAssignment(app, bedAssignContext, {
      encounterId: bedEncounter.id, operation: "release", expectedVersion: 4,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(released.record_version, 5);
    const bedEncounter3 = await createEncounter(app, encounterContext, {
      patientId: secondPatient.id, idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const allocationRace = await Promise.allSettled([
      changeBedAssignment(app, bedAssignContext, {
        encounterId: bedEncounter2.id, operation: "assign", bedId: bedTwo, expectedVersion: 1,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      changeBedAssignment(app, bedAssignContext, {
        encounterId: bedEncounter3.id, operation: "assign", bedId: bedTwo, expectedVersion: 1,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      })
    ]);
    const raceWinners = allocationRace.filter(result => result.status === "fulfilled");
    const raceLosers = allocationRace.filter(result => result.status === "rejected");
    assert.equal(raceWinners.length, 1, "concurrent commands must produce exactly one active bed allocation");
    assert.equal(raceLosers.length, 1);
    assert.equal(raceLosers[0].reason.code, "BED_ALLOCATION_CONFLICT");
    const winningEncounterId = raceWinners[0].value.encounter_id;
    await changeBedAssignment(app, bedAssignContext, {
      encounterId: winningEncounterId, operation: "release", expectedVersion: 2,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal((await listBeds(app, bedReadContext, { correlationId: randomUUID() })).filter(row => row.occupancy_status === "occupied").length, 0);

    const activationKey = randomUUID();
    const activated = await updateEncounter(app, encounterUpdateContext, {
      encounterId: encounter.id, status: "in_progress", expectedVersion: 1,
      idempotencyKey: activationKey, correlationId: randomUUID()
    });
    assert.equal(activated.status, "in_progress");
    assert.equal(activated.record_version, 2);
    const activationReplay = await updateEncounter(app, encounterUpdateContext, {
      encounterId: encounter.id, status: "in_progress", expectedVersion: 1,
      idempotencyKey: activationKey, correlationId: randomUUID()
    });
    assert.equal(activationReplay.replayed, true);
    assert.equal(activationReplay.event_id, activated.event_id);
    const completed = await updateEncounter(app, encounterUpdateContext, {
      encounterId: encounter.id, status: "completed", expectedVersion: 2,
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    assert.equal(completed.status, "completed");
    assert.equal(completed.record_version, 3);
    assert.ok(completed.ended_at, "terminal encounter state must set ended_at");
    await assert.rejects(
      updateEncounter(app, encounterUpdateContext, {
        encounterId: encounter.id, status: "in_progress", expectedVersion: 3,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "INVALID_STATE_TRANSITION" && error.status === 409
    );
    await assert.rejects(
      updateEncounter(app, encounterUpdateContext, {
        encounterId: encounter.id, status: "cancelled", expectedVersion: 1,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "VERSION_CONFLICT" && error.status === 409
    );

    const endedCareAssignment = await endPatientCareTeamAssignment(app, careTeamEndContext, {
      assignmentId: approvedCareAssignment.id,
      expectedVersion: approvedCareAssignment.record_version,
      reasonCode: "care_completed"
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(endedCareAssignment.status, "ended");
    assert.equal((await listPatients(app, receiverPatientReadContext, { correlationId: randomUUID() })).length, 0);
    await assert.rejects(
      getWorkflowInstance(app, receiverWorkflowReadContext, {
        instanceId: workflowStarted.instance.id, correlationId: randomUUID()
      }),
      error => error.code === "WORKFLOW_INSTANCE_NOT_FOUND" && error.status === 404
    );
    await assert.rejects(
      getCaptureMediaObject(app, receiverCaptureMediaReadContext, mediaUpload.id, {
        correlationId: randomUUID()
      }),
      error => error.code === "MEDIA_OBJECT_NOT_FOUND" && error.status === 404
    );

    const otherFacilityRead = await resolve(tenantA, facilityA2, "patient.read");
    assert.equal((await listPatients(app, otherFacilityRead, { correlationId: randomUUID() })).length, 0);
    const otherTenantRead = await resolve(tenantB, facilityB, "patient.read");
    assert.equal((await listPatients(app, otherTenantRead, { correlationId: randomUUID() })).length, 0);
    await assert.rejects(
      createEncounter(app, await resolve(tenantA, facilityA2, "encounter.create"), {
        patientId: createOne.id, idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "PATIENT_NOT_FOUND" && error.status === 404
    );

    const unknownFacility = randomUUID();
    await assert.rejects(
      resolve(tenantA, unknownFacility, "patient.read"),
      error => error.code === "AUTHORIZATION_DENIED" && error.status === 403
    );

    const revokedJti = randomUUID();
    await admin.query(
      `INSERT INTO identity.revoked_access_tokens (
         issuer, token_jti, subject, expires_at, reason_code, revoked_by_issuer, revoked_by_subject
       ) VALUES ($1, $2, $3, now() + interval '5 minutes', 'administrative_revocation', $1, $3)`,
      [issuer, revokedJti, subject]
    );
    await assert.rejects(
      resolveAuthorizationContext({
        pool: app,
        verifiedToken: { ...token, tokenJti: revokedJti },
        tenantId: tenantA, facilityId: facilityA,
        purposeCode: "treatment", permissionCode: "patient.read"
      }),
      error => error.code === "AUTHENTICATION_FAILED" && error.status === 401
    );

    // A one-connection pool proves SET LOCAL state cannot leak between transactions.
    const reusePool = new Pool({ connectionString: runtimeUrl, max: 1, application_name: "medflow-rls-pool-reuse-test" });
    try {
      await withAuthorizedTransaction(reusePool, readContext, async client => {
        const result = await client.query("SELECT count(*)::int AS count FROM patient_administration.patients");
        assert.equal(result.rows[0].count, 2);
      });
      const afterCommit = await reusePool.query("SELECT count(*)::int AS count FROM patient_administration.patients");
      assert.equal(afterCommit.rows[0].count, 0, "transaction-local tenant context must reset on pool reuse");
    } finally {
      await reusePool.end();
    }

    const unscoped = await app.query("SELECT count(*)::int AS count FROM patient_administration.patients");
    assert.equal(unscoped.rows[0].count, 0, "missing RLS context must deny visibility");
    await assert.rejects(
      app.query("UPDATE patient_administration.patients SET status = 'inactive'"),
      error => error.code === "42501"
    );

    const audit = await admin.query(
      "SELECT action, resource_type, count(*)::int AS count FROM audit.access_events WHERE tenant_id = $1 GROUP BY action, resource_type",
      [tenantA]
    );
    assert.ok(audit.rows.some(row => row.action === "create" && row.resource_type === "patient"));
    assert.ok(audit.rows.some(row => row.action === "create" && row.resource_type === "encounter"));
    assert.ok(audit.rows.some(row => row.action === "update" && row.resource_type === "encounter"));
    assert.ok(audit.rows.some(row => row.action === "read" && row.resource_type === "patient"));

    const coreHandler = createCoreV1Handler({
      pool: app,
      identityKeyring,
      verifyAccessToken: async bearer => {
        if (bearer === "reviewer.a.b") return reviewerToken;
        if (bearer === "receiver.a.b") return receiverToken;
        assert.equal(bearer, "a.b.c");
        return token;
      }
    });
    httpServer = createServer((req, res) => {
      void coreHandler(req, res, new URL(req.url, "http://127.0.0.1"));
    });
    httpServer.listen(0, "127.0.0.1");
    await once(httpServer, "listening");
    const address = httpServer.address();
    const base = `http://127.0.0.1:${address.port}`;
    const identityHeaders = {
      authorization: "Bearer a.b.c",
      "x-medflow-tenant-id": tenantA,
      "x-medflow-facility-id": facilityA,
      "x-medflow-purpose": "treatment"
    };
    const headers = { ...identityHeaders, "x-medflow-service-id": serviceA };
    const reviewerHeaders = { ...identityHeaders, authorization: "Bearer reviewer.a.b" };
    const reviewerClinicalHeaders = { ...headers, authorization: "Bearer reviewer.a.b" };
    const unauthorized = await fetch(`${base}/core/v1/patients`, {
      headers: { ...headers, authorization: "Basic invalid" }
    });
    assert.equal(unauthorized.status, 401);
    const listResponse = await fetch(`${base}/core/v1/patients`, { headers });
    assert.equal(listResponse.status, 200);
    const apiPayload = await listResponse.json();
    assert.equal(apiPayload.api_version, "v1");
    assert.equal(apiPayload.data.length, 2);
    const encounterListResponse = await fetch(`${base}/core/v1/encounters`, { headers });
    assert.equal(encounterListResponse.status, 200);
    assert.equal((await encounterListResponse.json()).data.length, 4);
    const bedListResponse = await fetch(base + "/core/v1/beds", { headers });
    assert.equal(bedListResponse.status, 200);
    assert.equal((await bedListResponse.json()).data.length, 2);
    const apiCreate = await fetch(`${base}/core/v1/patients`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({})
    });
    assert.equal(apiCreate.status, 201);
    const apiPatient = (await apiCreate.json()).data;
    const unscopedPatientList = await fetch(`${base}/core/v1/patients`, { headers: identityHeaders });
    assert.equal(unscopedPatientList.status, 409);
    assert.equal((await unscopedPatientList.json()).error.code, "SERVICE_CONTEXT_REQUIRED");

    const apiCareTeamCreate = await fetch(`${base}/core/v1/patients/${apiPatient.id}/care-team`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        workforce_assignment_id: workforceIds.receiverA,
        care_role_code: "consulting_clinician",
        valid_from: new Date(Date.now() - 1000).toISOString(),
        valid_until: new Date(Date.now() + 3600000).toISOString()
      })
    });
    assert.equal(apiCareTeamCreate.status, 201);
    const apiCareTeamPending = (await apiCareTeamCreate.json()).data;
    assert.equal(apiCareTeamPending.status, "pending_approval");
    const apiCareTeamRead = await fetch(`${base}/core/v1/patients/${apiPatient.id}/care-team`, { headers });
    assert.equal(apiCareTeamRead.status, 200);
    assert.equal((await apiCareTeamRead.json()).data.length, 2);
    const apiCareTeamSelfApprove = await fetch(`${base}/core/v1/patient-care-team/${apiCareTeamPending.id}/approve`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ expected_version: 1 })
    });
    assert.equal(apiCareTeamSelfApprove.status, 403);
    assert.equal((await apiCareTeamSelfApprove.json()).error.code, "SEPARATION_OF_DUTIES_REQUIRED");
    const apiCareTeamApprove = await fetch(`${base}/core/v1/patient-care-team/${apiCareTeamPending.id}/approve`, {
      method: "POST",
      headers: { ...reviewerClinicalHeaders, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ expected_version: 1 })
    });
    assert.equal(apiCareTeamApprove.status, 200);
    assert.equal((await apiCareTeamApprove.json()).data.status, "active");
    const receiverApiPatients = await fetch(`${base}/core/v1/patients`, {
      headers: { ...headers, authorization: "Bearer receiver.a.b" }
    });
    assert.equal(receiverApiPatients.status, 200);
    assert.deepEqual((await receiverApiPatients.json()).data.map(item => item.id), [apiPatient.id]);

    const apiIdentityCreate = await fetch(`${base}/core/v1/patients/${apiPatient.id}/identity-cases`, {
      method: "POST",
      headers: { ...identityHeaders, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        identifier_system: "https://hospital.example.org/mrn", identifier_type: "mrn",
        identifier_value: "MRN-HTTP-INTEGRATION-0001", source_record_ref: "SRC-HIS-HTTP-0001",
        expected_version: 1
      })
    });
    assert.equal(apiIdentityCreate.status, 201);
    const apiIdentityCase = (await apiIdentityCreate.json()).data;
    assert.equal(apiIdentityCase.status, "pending");
    const identityQueueResponse = await fetch(`${base}/core/v1/identity-cases`, { headers: reviewerHeaders });
    assert.equal(identityQueueResponse.status, 200);
    assert.ok((await identityQueueResponse.json()).data.some(row => row.case_id === apiIdentityCase.case_id));
    const apiIdentityDecision = await fetch(`${base}/core/v1/identity-cases/${apiIdentityCase.case_id}/decision`, {
      method: "POST",
      headers: { ...reviewerHeaders, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ decision: "accept_identifier", expected_version: 1, reason_code: "source_verified" })
    });
    assert.equal(apiIdentityDecision.status, 200);
    assert.equal((await apiIdentityDecision.json()).data.status, "accepted");
    const identityDetail = await fetch(`${base}/core/v1/identity-cases/${apiIdentityCase.case_id}`, { headers: reviewerHeaders });
    assert.equal(identityDetail.status, 200);
    const identityDetailData = (await identityDetail.json()).data;
    assert.equal(identityDetailData.decisions.length, 1);
    assert.equal(Object.hasOwn(identityDetailData.case, "identifier_hmac"), false);
    const apiCareTeamEnd = await fetch(`${base}/core/v1/patient-care-team/${apiCareTeamPending.id}/end`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ expected_version: 2, reason_code: "care_completed" })
    });
    assert.equal(apiCareTeamEnd.status, 200);
    assert.equal((await apiCareTeamEnd.json()).data.status, "ended");
    const receiverApiPatientsAfterEnd = await fetch(`${base}/core/v1/patients`, {
      headers: { ...headers, authorization: "Bearer receiver.a.b" }
    });
    assert.equal(receiverApiPatientsAfterEnd.status, 200);
    assert.equal((await receiverApiPatientsAfterEnd.json()).data.length, 0);

    const apiEncounterCreate = await fetch(`${base}/core/v1/encounters`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ patient_id: apiPatient.id })
    });
    assert.equal(apiEncounterCreate.status, 201);
    const apiEncounter = (await apiEncounterCreate.json()).data;
    const apiWorkflowStart = await fetch(`${base}/core/v1/encounters/${apiEncounter.id}/workflows`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ pathway_id: "patient-journey-core", pathway_version: 1 })
    });
    assert.equal(apiWorkflowStart.status, 201);
    const apiWorkflow = (await apiWorkflowStart.json()).data;
    const apiTaskQueue = await fetch(`${base}/core/v1/tasks`, { headers });
    assert.equal(apiTaskQueue.status, 200);
    assert.ok((await apiTaskQueue.json()).data.some(task => task.id === apiWorkflow.initial_task.id));
    const apiTaskClaim = await fetch(`${base}/core/v1/tasks/${apiWorkflow.initial_task.id}/claim`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ expected_version: 1 })
    });
    assert.equal(apiTaskClaim.status, 200);
    const apiClaimedTask = (await apiTaskClaim.json()).data.task;
    const apiTaskStart = await fetch(`${base}/core/v1/tasks/${apiWorkflow.initial_task.id}`, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ operation: "start", expected_version: apiClaimedTask.record_version, reason_code: "work_started", evidence_refs: [] })
    });
    assert.equal(apiTaskStart.status, 200);
    const apiStartedTask = (await apiTaskStart.json()).data.task;
    const apiTaskComplete = await fetch(`${base}/core/v1/tasks/${apiWorkflow.initial_task.id}`, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        operation: "complete", expected_version: apiStartedTask.record_version,
        reason_code: "source_reviewed", evidence_refs: [identityDetailData.decisions[0].evidence_ref]
      })
    });
    assert.equal(apiTaskComplete.status, 200);
    assert.equal((await apiTaskComplete.json()).data.task.status, "completed");
    const apiWorkflowDetail = await fetch(`${base}/core/v1/workflows/${apiWorkflow.instance.id}`, { headers });
    assert.equal(apiWorkflowDetail.status, 200);
    const apiWorkflowBeforeAdvance = (await apiWorkflowDetail.json()).data;
    assert.equal(apiWorkflowBeforeAdvance.tasks[0].status, "completed");
    const apiStageAdvance = await fetch(`${base}/core/v1/workflows/${apiWorkflow.instance.id}/advance`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        target_stage: "encounter_registration",
        expected_version: apiWorkflowBeforeAdvance.instance.record_version,
        reason_code: "identity_reviewed"
      })
    });
    assert.equal(apiStageAdvance.status, 200);
    const apiStageAdvanceData = (await apiStageAdvance.json()).data;
    assert.equal(apiStageAdvanceData.advanced, true);
    assert.equal(apiStageAdvanceData.next_task.stage_id, "encounter_registration");
    assert.ok(apiStageAdvanceData.safety_findings.some(item =>
      item.hook === "identity" && item.status === "unknown"
    ));
    const apiWorkflowAfterAdvanceResponse = await fetch(`${base}/core/v1/workflows/${apiWorkflow.instance.id}`, { headers });
    assert.equal(apiWorkflowAfterAdvanceResponse.status, 200);
    const apiWorkflowAfterAdvance = (await apiWorkflowAfterAdvanceResponse.json()).data;
    assert.equal(apiWorkflowAfterAdvance.instance.current_stage, "encounter_registration");
    assert.equal(apiWorkflowAfterAdvance.stage_transitions.length, 1);

    const apiHandoffWorkflowStart = await fetch(`${base}/core/v1/encounters/${apiEncounter.id}/workflows`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ pathway_id: "workflow-task-handoff", pathway_version: 1 })
    });
    assert.equal(apiHandoffWorkflowStart.status, 201);
    const apiHandoffWorkflow = (await apiHandoffWorkflowStart.json()).data;
    const apiHandoffClaim = await fetch(`${base}/core/v1/tasks/${apiHandoffWorkflow.initial_task.id}/claim`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ expected_version: 1 })
    });
    assert.equal(apiHandoffClaim.status, 200);
    const apiHandoffStarted = await fetch(`${base}/core/v1/tasks/${apiHandoffWorkflow.initial_task.id}`, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        operation: "start",
        expected_version: (await apiHandoffClaim.json()).data.task.record_version,
        reason_code: "work_started",
        evidence_refs: []
      })
    });
    assert.equal(apiHandoffStarted.status, 200);
    const apiHandoffTask = (await apiHandoffStarted.json()).data.task;
    assert.equal(apiHandoffTask.owner_subject, subject);
    const apiHandoffCreate = await fetch(`${base}/core/v1/tasks/${apiHandoffWorkflow.initial_task.id}/handoffs`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        target_role_code: "receiving_clinician",
        expected_version: apiHandoffTask.record_version,
        reason_code: "specialty_review"
      })
    });
    assert.equal(apiHandoffCreate.status, 201);
    const apiHandoff = (await apiHandoffCreate.json()).data;
    assert.equal(apiHandoff.handoff.status, "pending");
    assert.equal(apiHandoff.task.status, "waiting_external");
    assert.equal(apiHandoff.task.owner_subject, apiHandoffTask.owner_subject);
    const apiHandoffInbox = await fetch(`${base}/core/v1/handoffs`, { headers });
    assert.equal(apiHandoffInbox.status, 200);
    assert.ok((await apiHandoffInbox.json()).data.some(item => item.id === apiHandoff.handoff.id));
    const apiHandoffCancel = await fetch(`${base}/core/v1/handoffs/${apiHandoff.handoff.id}/cancel`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ expected_version: 1, reason_code: "source_replanned" })
    });
    assert.equal(apiHandoffCancel.status, 200);
    const apiHandoffCancelled = (await apiHandoffCancel.json()).data;
    assert.equal(apiHandoffCancelled.handoff.status, "cancelled");
    assert.equal(apiHandoffCancelled.task.status, "in_progress");
    assert.equal(apiHandoffCancelled.task.owner_subject, apiHandoffTask.owner_subject);

    const apiEncounterUpdate = await fetch(`${base}/core/v1/encounters/${apiEncounter.id}`, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ status: "in_progress", expected_version: 1 })
    });
    assert.equal(apiEncounterUpdate.status, 200);
    assert.equal((await apiEncounterUpdate.json()).data.status, "in_progress");
    const apiBedAssign = await fetch(base + "/core/v1/encounters/" + apiEncounter.id + "/bed-assignment", {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ operation: "assign", bed_id: bedOne, expected_version: 2 })
    });
    assert.equal(apiBedAssign.status, 200);

    const apiCaptureSource = {
      system: "DEMO-HIS",
      record_id: "SRC-DEMO-API-001",
      version: "v1",
      observed_at: "2026-12-17T12:15:00Z"
    };
    const apiCaptureCreate = await fetch(`${base}/core/v1/intake-imports`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        patient_id: apiPatient.id,
        encounter_id: apiEncounter.id,
        synthetic: true,
        fields: { name: { value: "Paciente DEMO-API-001", source: apiCaptureSource } }
      })
    });
    assert.equal(apiCaptureCreate.status, 201);
    const apiCapture = (await apiCaptureCreate.json()).data;
    const apiCaptureRead = await fetch(`${base}/core/v1/intake-imports/${apiCapture.id}`, { headers });
    assert.equal(apiCaptureRead.status, 200);
    const apiCapturePayload = (await apiCaptureRead.json()).data;
    assert.equal(apiCapturePayload.fields.length, 1);
    assert.equal(apiCapturePayload.fields[0].review_status, "candidate");
    const apiCaptureReview = await fetch(`${base}/core/v1/intake-imports/${apiCapture.id}/fields/name`, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ review_status: "accepted", expected_version: 1 })
    });
    assert.equal(apiCaptureReview.status, 200);
    assert.equal((await apiCaptureReview.json()).data.review_state, "reviewed");

    const invalidApiCreate = await fetch(`${base}/core/v1/patients`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ display_reference: "API-UNKNOWN-FIELD", role: "director" })
    });
    assert.equal(invalidApiCreate.status, 400);

    // Exercise the entire suspension/reassignment lifecycle on an isolated patient so
    // later API closeout tests cannot pre-end the relationship being asserted here.
    const suspensionPatient = await createPatient(app, createContext, {
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    });
    const initialSuspensionLink = await admin.query(
      `SELECT id, record_version
         FROM patient_administration.patient_care_team_assignments
        WHERE tenant_id=$1 AND facility_id=$2 AND patient_id=$3
          AND origin_code='initial_registration' AND status='active'`,
      [tenantA, facilityA, suspensionPatient.id]
    );
    assert.equal(initialSuspensionLink.rowCount, 1);

    const suspensionCareRequest = await createPatientCareTeamAssignment(app, reviewerCareTeamAssignContext, {
      patientId: suspensionPatient.id,
      workforceAssignmentId: workforceIds.receiverA,
      careRoleCode: "consulting_clinician",
      validFrom: new Date(Date.now() - 1000).toISOString(),
      validUntil: new Date(Date.now() + 3600000).toISOString()
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(suspensionCareRequest.status, "pending_approval");
    const suspensionCareAssignment = await approvePatientCareTeamAssignment(app, careTeamApproveSelfContext, {
      assignmentId: suspensionCareRequest.id,
      expectedVersion: suspensionCareRequest.record_version
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(suspensionCareAssignment.status, "active");

    const endedInitialCareAssignment = await endPatientCareTeamAssignment(app, careTeamEndContext, {
      assignmentId: initialSuspensionLink.rows[0].id,
      expectedVersion: initialSuspensionLink.rows[0].record_version,
      reasonCode: "transferred"
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(endedInitialCareAssignment.status, "ended");

    // Suspending the workforce assignment must terminally end the only remaining link.
    const suspendedReceiverWorkforce = await suspendWorkforceAssignment(app, workforceSuspendContext, {
      assignmentId: workforceIds.receiverA,
      expectedVersion: 1,
      reasonCode: "employment_change",
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(suspendedReceiverWorkforce.status, "suspended");
    const terminalCareLink = await admin.query(
      `SELECT status, end_reason_code, ended_by_issuer, ended_by_subject, record_version
         FROM patient_administration.patient_care_team_assignments
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3`,
      [tenantA, facilityA, suspensionCareAssignment.id]
    );
    assert.equal(terminalCareLink.rowCount, 1);
    assert.equal(terminalCareLink.rows[0].status, "ended");
    assert.equal(terminalCareLink.rows[0].end_reason_code, "workforce_suspended");
    assert.equal(terminalCareLink.rows[0].ended_by_issuer, issuer);
    assert.equal(terminalCareLink.rows[0].ended_by_subject, subject);
    assert.equal(terminalCareLink.rows[0].record_version, suspensionCareAssignment.record_version + 1);
    const suspensionAudit = await admin.query(
      `SELECT count(*)::int AS count
         FROM audit.access_events
        WHERE tenant_id=$1 AND facility_id=$2
          AND resource_type='patient_care_team_assignment' AND resource_id=$3
          AND action='update' AND actor_subject=$4`,
      [tenantA, facilityA, suspensionCareAssignment.id, subject]
    );
    assert.ok(suspensionAudit.rows[0].count >= 1, "automatic care-team termination must be audited");

    // Even a privileged workforce correction cannot resurrect the historical care-team grant.
    await admin.query(
      `UPDATE identity.workforce_assignments
          SET status='active', suspended_by_issuer=NULL, suspended_by_subject=NULL,
              suspended_at=NULL, suspension_reason_code=NULL,
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3`,
      [tenantA, facilityA, workforceIds.receiverA]
    );
    assert.equal((await listPatients(app, receiverPatientReadContext, {
      correlationId: randomUUID()
    })).some(row => row.id === suspensionPatient.id), false,
    "a reactivated workforce row must not restore an ended patient-care relationship");

    // With no active care-team member, an authorized service manager retains only the
    // minimum patient-registry access needed to request a new, independently approved link.
    const reassignmentRequest = await createPatientCareTeamAssignment(app, reviewerCareTeamAssignContext, {
      patientId: suspensionPatient.id,
      workforceAssignmentId: workforceIds.receiverA,
      careRoleCode: "consulting_clinician",
      validFrom: new Date(Date.now() - 1000).toISOString(),
      validUntil: new Date(Date.now() + 3600000).toISOString()
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(reassignmentRequest.status, "pending_approval");
    assert.equal((await listPatients(app, receiverPatientReadContext, {
      correlationId: randomUUID()
    })).some(row => row.id === suspensionPatient.id), false,
    "reassignment must not grant clinical access before independent approval");
    const reassignmentApproval = await approvePatientCareTeamAssignment(app, careTeamApproveSelfContext, {
      assignmentId: reassignmentRequest.id,
      expectedVersion: reassignmentRequest.record_version
    }, { idempotencyKey: randomUUID(), correlationId: randomUUID() });
    assert.equal(reassignmentApproval.status, "active");
    assert.equal(reassignmentApproval.approved_by_subject, subject);
    const linksAfterReassignment = await admin.query(
      `SELECT status, end_reason_code FROM patient_administration.patient_care_team_assignments
        WHERE tenant_id=$1 AND facility_id=$2 AND workforce_assignment_id=$3
          AND patient_id=$4
        ORDER BY created_at, id`,
      [tenantA, facilityA, workforceIds.receiverA, suspensionPatient.id]
    );
    assert.ok(linksAfterReassignment.rows.some(row => row.status === "ended" && row.end_reason_code === "workforce_suspended"));
    assert.ok(linksAfterReassignment.rows.some(row => row.status === "active" && row.end_reason_code === null));
    assert.deepEqual(
      (await listPatients(app, receiverPatientReadContext, { correlationId: randomUUID() }))
        .filter(row => row.id === suspensionPatient.id).map(row => row.id),
      [suspensionPatient.id],
      "only the newly created and independently approved link may restore access"
    );

    // A context resolved earlier must stop working when the token is revoked.
    await admin.query(
      "INSERT INTO identity.revoked_access_tokens (issuer, token_jti, subject, expires_at, reason_code, revoked_by_issuer, revoked_by_subject) " +
      "VALUES ($1, $2, $3, now() + interval '5 minutes', 'administrative_revocation', $1, $3)",
      [issuer, token.tokenJti, subject]
    );
    await assert.rejects(
      listPatients(app, readContext, { correlationId: randomUUID() }),
      error => error.code === "AUTHENTICATION_FAILED" && error.status === 401
    );
  } finally {
    if (httpServer) {
      const closed = once(httpServer, "close");
      httpServer.close();
      await closed;
    }
    await app.end();
    await admin.end();
  }
});


test("PostgreSQL institution profile registry enforces RLS, independent approval, idempotency and versioned activation", {
  skip: !adminUrl || !runtimeUrl ? "requires a disposable PostgreSQL service and MEDFLOW_TEST_ADMIN_DATABASE_URL/MEDFLOW_DATABASE_URL" : false
}, async () => {
  const admin = new Pool({ connectionString: adminUrl, max: 2, application_name: "medflow-profile-registry-admin-test" });
  const app = createPostgresPool({ ...process.env, MEDFLOW_DB_POOL_MAX: "4" }, { applicationName: "medflow-profile-registry-runtime-test" });
  let httpServer;
  try {
    const tenantId = randomUUID();
    const facilityId = randomUUID();
    const otherFacilityId = randomUUID();
    const issuer = "https://issuer.medflow.test/";
    const author = "profile-author-" + randomUUID();
    const reviewer = "profile-reviewer-" + randomUUID();
    const activator = "profile-activator-" + randomUUID();
    const supplyReviewer = "supply-reviewer-" + randomUUID();
    const actors = [
      { subject: author, role: "profile_author", token: "author.a.b", permissions: [
        "organization.commissioning.read", "organization.profile.read", "organization.profile.create",
        "organization.profile.revise", "organization.profile.approve"
      ]},
      { subject: reviewer, role: "profile_reviewer", token: "reviewer.a.b", permissions: [
        "organization.profile.read", "organization.profile.approve"
      ]},
      { subject: activator, role: "profile_activator", token: "activator.a.b", permissions: [
        "organization.profile.read", "organization.profile.activate"
      ]},
      { subject: supplyReviewer, role: "supply_chain_reviewer", token: "supplyreviewer.a.b", permissions: []}
    ];

    await admin.query(
      "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, $3)",
      [tenantId, "profile-" + tenantId.slice(0, 8), "Synthetic Profile Registry Institution"]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1, $2, 'profile-facility', 'Profile Registry Facility'), ($1, $3, 'profile-other-facility', 'Other Facility')",
      [tenantId, facilityId, otherFacilityId]
    );

    const tokens = {};
    for (const actor of actors) {
      await admin.query(
        "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, $3)",
        [issuer, actor.subject, actor.role]
      );
      await admin.query(
        "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
        [tenantId, issuer, actor.subject]
      );
      await admin.query(
        "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
        [tenantId, facilityId, issuer, actor.subject]
      );
      await admin.query(
        "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, $5)",
        [tenantId, facilityId, issuer, actor.subject, actor.role]
      );
      for (const permissionCode of actor.permissions) {
        await admin.query(
          `INSERT INTO identity.role_permission_grants (
             tenant_id, role_code, permission_code, purpose_code, policy_version,
             approved_by_issuer, approved_by_subject, approved_at
           ) VALUES ($1, $2, $3, 'operations', 'profile-policy-v1', $4, $5, now())`,
          [tenantId, actor.role, permissionCode, issuer, author]
        );
      }
      tokens[actor.token] = Object.freeze({
        issuer,
        subject: actor.subject,
        tokenJti: randomUUID(),
        clientId: "medflow-profile-test",
        expiresAt: Math.floor(Date.now() / 1000) + 300
      });
    }

    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES " +
      "($1, $2, $3, $4, 'facilities_maintenance'), ($1, $2, $3, $4, 'maintenance_self_test'), " +
      "($1, $2, $3, $5, 'maintenance_verifier'), ($1, $2, $3, $5, 'supply_authorizer')",
      [tenantId, facilityId, issuer, reviewer, activator]
    );

    const maintenanceGrants = [
      ["profile_author", [
        "operations.maintenance.asset.create",
        "operations.maintenance.asset.read",
        "operations.maintenance.request.create",
        "operations.maintenance.request.read",
        "operations.supply.catalog.create",
        "operations.supply.catalog.read",
        "operations.supply.requisition.create",
        "operations.supply.requisition.read",
        "workflow.instance.start"
      ]],
      ["supply_chain_reviewer", [
        "workflow.task.read", "workflow.task.claim", "workflow.task.update", "workflow.task.escalate",
        "operations.supply.requisition.read", "operations.supply.requisition.decide"
      ]],
      ["facilities_maintenance", [
        "workflow.task.read", "workflow.task.claim", "workflow.task.update", "workflow.task.escalate"
      ]],
      ["maintenance_self_test", [
        "operations.maintenance.request.read", "operations.maintenance.request.verify",
        "operations.supply.requisition.read", "operations.supply.requisition.decide"
      ]],
      ["maintenance_verifier", [
        "operations.maintenance.request.read", "operations.maintenance.request.verify"
      ]],
      ["supply_authorizer", [
        "operations.supply.requisition.read", "operations.supply.requisition.decide"
      ]]
    ];
    for (const [roleCode, permissionCodes] of maintenanceGrants) {
      for (const permissionCode of permissionCodes) {
        await admin.query(
          `INSERT INTO identity.role_permission_grants (
             tenant_id, role_code, permission_code, purpose_code, policy_version,
             approved_by_issuer, approved_by_subject, approved_at
           ) VALUES ($1, $2, $3, 'operations', 'maintenance-test-policy-v1', $4, $5, now())`,
          [tenantId, roleCode, permissionCode, issuer, reviewer]
        );
      }
    }

    const maintenancePathwayDefinition = {
      operational_domain: "maintenance",
      subject_type: "maintenance_request",
      initial_stage: "resolve_request",
      transitions: [],
      stages: [{
        id: "resolve_request",
        owner: "facilities_maintenance",
        title: "Assess, assign and resolve maintenance request",
        automation_class: "D",
        requires_evidence: false,
        terminal: true,
        priority: "high"
      }]
    };
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status,
         definition, definition_sha256, approved_by_issuer, approved_by_subject,
         approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'operations', 'maintenance-resolution-test', 1, 'approved',
         $3::jsonb, $4, $5, $6, now(), $7, $8)`,
      [
        tenantId, facilityId, JSON.stringify(maintenancePathwayDefinition),
        sha256Canonical(maintenancePathwayDefinition),
        issuer, reviewer, issuer, author
      ]
    );

    const supplyPathwayDefinition = {
      operational_domain: "supply_chain",
      subject_type: "supply_requisition",
      initial_stage: "authorize_requisition",
      transitions: [],
      stages: [{
        id: "authorize_requisition",
        owner: "supply_chain_reviewer",
        title: "Review institutional non-clinical supply requisition",
        automation_class: "D",
        requires_evidence: false,
        terminal: true,
        priority: "high"
      }]
    };
    await admin.query(
      `INSERT INTO workflow.pathway_definitions (
         tenant_id, facility_id, purpose_code, pathway_id, version, status,
         definition, definition_sha256, approved_by_issuer, approved_by_subject,
         approved_at, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'operations', 'supply-requisition-authorization-test', 1, 'approved',
         $3::jsonb, $4, $5, $6, now(), $7, $8)`,
      [
        tenantId, facilityId, JSON.stringify(supplyPathwayDefinition),
        sha256Canonical(supplyPathwayDefinition),
        issuer, activator, issuer, author
      ]
    );

    const coreHandler = createCoreV1Handler({
      pool: app,
      verifyAccessToken: async value => {
        if (!tokens[value]) throw Object.assign(new Error("Invalid synthetic token"), { status: 401, code: "AUTHENTICATION_FAILED" });
        return tokens[value];
      }
    });
    httpServer = createServer((req, res) => {
      void coreHandler(req, res, new URL(req.url, "http://127.0.0.1"));
    });
    httpServer.listen(0, "127.0.0.1");
    await once(httpServer, "listening");
    const base = `http://127.0.0.1:${httpServer.address().port}`;
    const contextHeaders = token => ({
      authorization: "Bearer " + token,
      "x-medflow-tenant-id": tenantId,
      "x-medflow-facility-id": facilityId,
      "x-medflow-purpose": "operations"
    });
    const post = async (path, token, body, key) => fetch(base + path, {
      method: "POST",
      headers: {
        ...contextHeaders(token),
        "content-type": "application/json",
        "idempotency-key": key || randomUUID()
      },
      body: JSON.stringify(body)
    });

    const maintenanceAssetKey = randomUUID();
    const maintenanceAssetResponse = await post(
      "/core/v1/maintenance-assets",
      "author.a.b",
      {
        asset_code: "SYN-MON-001",
        asset_type: "medical_equipment",
        label: "Monitor multiparámetro de prueba",
        location_code: "ER-BOX-01",
        criticality: "high"
      },
      maintenanceAssetKey
    );
    assert.equal(maintenanceAssetResponse.status, 201);
    const maintenanceAsset = (await maintenanceAssetResponse.json()).data.asset;
    assert.equal(maintenanceAsset.asset_code, "SYN-MON-001");

    const maintenanceAssetReplay = await post(
      "/core/v1/maintenance-assets",
      "author.a.b",
      {
        asset_code: "SYN-MON-001",
        asset_type: "medical_equipment",
        label: "Monitor multiparámetro de prueba",
        location_code: "ER-BOX-01",
        criticality: "high"
      },
      maintenanceAssetKey
    );
    assert.equal(maintenanceAssetReplay.status, 200);
    assert.equal((await maintenanceAssetReplay.json()).data.replayed, true);

    const maintenanceRequestResponse = await post(
      "/core/v1/maintenance-requests",
      "author.a.b",
      {
        asset_id: maintenanceAsset.id,
        request_type: "corrective",
        issue_code: "power_failure",
        priority: "high",
        source_code: "staff_report"
      }
    );
    assert.equal(maintenanceRequestResponse.status, 201);
    const maintenanceRequest = (await maintenanceRequestResponse.json()).data.request;
    assert.equal(maintenanceRequest.status, "workflow_pending");
    assert.equal(maintenanceRequest.record_version, 1);
    await assert.rejects(
      admin.query(
        "UPDATE operations.maintenance_requests SET verification_source_ref=$4 " +
        "WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations' AND id=$3",
        [
          tenantId, facilityId, maintenanceRequest.id,
          "urn:medflow:source:maintenance:partial-evidence"
        ]
      ),
      error => error.code === "23514"
    );

    const maintenanceWorkflowStart = await post(
      `/core/v1/maintenance-requests/${maintenanceRequest.id}/workflow`,
      "author.a.b",
      {
        pathway_id: "maintenance-resolution-test",
        pathway_version: 1
      }
    );
    assert.equal(maintenanceWorkflowStart.status, 201);
    const maintenanceWorkflow = (await maintenanceWorkflowStart.json()).data;
    assert.equal(maintenanceWorkflow.instance.subject_type, "maintenance_request");
    assert.equal(maintenanceWorkflow.instance.subject_id, maintenanceRequest.id);
    assert.equal(maintenanceWorkflow.initial_task.owner_role_code, "facilities_maintenance");
    assert.equal(maintenanceWorkflow.initial_task.status, "queued");

    const maintenanceListBeforeWork = await fetch(base + "/core/v1/maintenance-requests", {
      headers: contextHeaders("author.a.b")
    });
    assert.equal(maintenanceListBeforeWork.status, 200);
    assert.equal(
      (await maintenanceListBeforeWork.json()).data.find(item => item.id === maintenanceRequest.id).status,
      "awaiting_assignment"
    );

    const maintenanceTaskClaim = await post(
      `/core/v1/tasks/${maintenanceWorkflow.initial_task.id}/claim`,
      "reviewer.a.b",
      { expected_version: 1 }
    );
    assert.equal(maintenanceTaskClaim.status, 200);
    assert.equal((await maintenanceTaskClaim.json()).data.task.owner_subject, reviewer);

    const maintenanceTaskStart = await fetch(
      base + `/core/v1/tasks/${maintenanceWorkflow.initial_task.id}`,
      {
        method: "PATCH",
        headers: {
          ...contextHeaders("reviewer.a.b"),
          "content-type": "application/json",
          "idempotency-key": randomUUID()
        },
        body: JSON.stringify({
          operation: "start",
          expected_version: 2,
          reason_code: "maintenance_started",
          evidence_refs: []
        })
      }
    );
    assert.equal(maintenanceTaskStart.status, 200);
    assert.equal((await maintenanceTaskStart.json()).data.task.status, "in_progress");

    const maintenanceTaskComplete = await fetch(
      base + `/core/v1/tasks/${maintenanceWorkflow.initial_task.id}`,
      {
        method: "PATCH",
        headers: {
          ...contextHeaders("reviewer.a.b"),
          "content-type": "application/json",
          "idempotency-key": randomUUID()
        },
        body: JSON.stringify({
          operation: "complete",
          expected_version: 3,
          reason_code: "service_performed",
          evidence_refs: []
        })
      }
    );
    assert.equal(maintenanceTaskComplete.status, 200);
    assert.equal((await maintenanceTaskComplete.json()).data.task.status, "completed");

    const maintenanceListAwaitingVerification = await fetch(base + "/core/v1/maintenance-requests", {
      headers: contextHeaders("author.a.b")
    });
    assert.equal(maintenanceListAwaitingVerification.status, 200);
    assert.equal(
      (await maintenanceListAwaitingVerification.json()).data.find(item => item.id === maintenanceRequest.id).status,
      "awaiting_verification"
    );

    const reviewerMaintenanceVerifyContext = await resolveAuthorizationContext({
      pool: app,
      verifiedToken: tokens["reviewer.a.b"],
      tenantId,
      facilityId,
      purposeCode: "operations",
      permissionCode: "operations.maintenance.request.verify"
    });
    const activatorMaintenanceVerifyContext = await resolveAuthorizationContext({
      pool: app,
      verifiedToken: tokens["activator.a.b"],
      tenantId,
      facilityId,
      purposeCode: "operations",
      permissionCode: "operations.maintenance.request.verify"
    });

    await assert.rejects(
      withAuthorizedTransaction(app, activatorMaintenanceVerifyContext, async client => {
        await client.query(
          "SELECT set_config('medflow.maintenance_request_id', $1, true)",
          [maintenanceRequest.id]
        );
        return client.query(
          `UPDATE workflow.instances
              SET status='completed', completed_at=now(),
                  record_version=record_version+1, updated_at=now()
            WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations'
              AND id=$3 AND status='in_progress'`,
          [tenantId, facilityId, maintenanceWorkflow.instance.id]
        );
      }),
      error => error.code === "42501"
    );

    await assert.rejects(
      withAuthorizedTransaction(app, reviewerMaintenanceVerifyContext, async client => {
        await client.query(
          "SELECT set_config('medflow.maintenance_request_id', $1, true)",
          [maintenanceRequest.id]
        );
        return client.query(
          `UPDATE operations.maintenance_requests
              SET verification_evidence_type='service_report',
                  verification_source_code='facility_cmms',
                  verification_source_ref='urn:medflow:source:maintenance:service-report-0001',
                  verification_sha256=$4,
                  verified_by_issuer=$5, verified_by_subject=$6,
                  verified_at=now(), record_version=record_version+1, updated_at=now()
            WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='operations' AND id=$3`,
          [tenantId, facilityId, maintenanceRequest.id, "a".repeat(64), issuer, reviewer]
        );
      }),
      error => error.code === "42501"
    );

    const sameActorVerification = await post(
      `/core/v1/maintenance-requests/${maintenanceRequest.id}/verify`,
      "reviewer.a.b",
      {
        expected_version: 2,
        evidence_type: "service_report",
        source_system_code: "facility_cmms",
        source_reference: "urn:medflow:source:maintenance:service-report-0001",
        source_sha256: "a".repeat(64)
      }
    );
    assert.equal(sameActorVerification.status, 403);
    assert.equal((await sameActorVerification.json()).error.code, "SEPARATION_OF_DUTIES_REQUIRED");

    const maintenanceVerificationKey = randomUUID();
    const independentVerification = await post(
      `/core/v1/maintenance-requests/${maintenanceRequest.id}/verify`,
      "activator.a.b",
      {
        expected_version: 2,
        evidence_type: "service_report",
        source_system_code: "facility_cmms",
        source_reference: "urn:medflow:source:maintenance:service-report-0001",
        source_sha256: "a".repeat(64)
      },
      maintenanceVerificationKey
    );
    assert.equal(independentVerification.status, 200);
    const verifiedMaintenance = (await independentVerification.json()).data;
    assert.equal(verifiedMaintenance.workflow_status, "completed");
    assert.equal(verifiedMaintenance.request.verification_sha256, "a".repeat(64));

    const maintenanceListClosed = await fetch(base + "/core/v1/maintenance-requests", {
      headers: contextHeaders("author.a.b")
    });
    assert.equal(maintenanceListClosed.status, 200);
    const closedMaintenance = (await maintenanceListClosed.json()).data.find(item => item.id === maintenanceRequest.id);
    assert.equal(closedMaintenance.status, "completed");
    assert.equal(closedMaintenance.workflow_status, "completed");

    const maintenanceAudit = await admin.query(
      "SELECT count(*)::int AS count FROM audit.access_events WHERE tenant_id=$1 AND facility_id=$2 AND resource_type='maintenance_request' AND resource_id=$3",
      [tenantId, facilityId, maintenanceRequest.id]
    );
    assert.ok(maintenanceAudit.rows[0].count >= 3);
    const maintenanceOutbox = await admin.query(
      "SELECT count(*)::int AS count FROM integration.outbox_events WHERE tenant_id=$1 AND facility_id=$2 AND aggregate_type='workflow' AND aggregate_id=$3 AND event_type='com.medflow.maintenance.request.verified.v1'",
      [tenantId, facilityId, maintenanceWorkflow.instance.id]
    );
    assert.equal(maintenanceOutbox.rows[0].count, 1);

    const supplyCatalogKey = randomUUID();
    const supplyCatalogCreate = await post(
      "/core/v1/supply-catalog-items",
      "author.a.b",
      {
        item_code: "SYN-CLEAN-001",
        category: "cleaning_supply",
        label: "Detergente neutro sintético",
        unit_code: "liter"
      },
      supplyCatalogKey
    );
    assert.equal(supplyCatalogCreate.status, 201);
    const supplyItem = (await supplyCatalogCreate.json()).data.item;
    const supplyCatalogReplay = await post(
      "/core/v1/supply-catalog-items",
      "author.a.b",
      {
        item_code: "SYN-CLEAN-001",
        category: "cleaning_supply",
        label: "Detergente neutro sintético",
        unit_code: "liter"
      },
      supplyCatalogKey
    );
    assert.equal(supplyCatalogReplay.status, 200);
    assert.equal((await supplyCatalogReplay.json()).data.replayed, true);
    const supplyRequisitionResponse = await post(
      "/core/v1/supply-requisitions",
      "author.a.b",
      {
        requesting_service_code: "urgencias",
        delivery_location_code: "almacen-urgencias",
        priority: "high",
        reason_code: "unplanned_consumption",
        lines: [{ catalog_item_id: supplyItem.id, quantity: 12.5 }]
      }
    );
    assert.equal(supplyRequisitionResponse.status, 201);
    const supplyRequisition = (await supplyRequisitionResponse.json()).data.requisition;
    assert.equal(supplyRequisition.approval_status, "pending");
    assert.equal(supplyRequisition.lines.length, 1);
    assert.equal(Number(supplyRequisition.lines[0].quantity), 12.5);

    // Exercise the SECURITY DEFINER predicate as the actual restricted runtime role.
    const runtimePredicateClient=await app.connect();
    try {
      await runtimePredicateClient.query("BEGIN");
      await runtimePredicateClient.query("SET LOCAL ROLE medflow_app");
      await runtimePredicateClient.query(
        "SELECT set_config('medflow.tenant_id',$1,true), set_config('medflow.facility_id',$2,true), set_config('medflow.purpose_code','operations',true), set_config('medflow.permission_code','workflow.instance.start',true), set_config('medflow.supply_requisition_id',$3,true)",
        [tenantId,facilityId,supplyRequisition.id]
      );
      const runtimePending=await runtimePredicateClient.query(
        "SELECT workflow.is_pending_supply_requisition_for_workflow_start($1,$2,$3) AS allowed",
        [tenantId,facilityId,supplyRequisition.id]
      );
      assert.equal(runtimePending.rows[0].allowed,true,
        "the restricted runtime role must resolve the exact pending request through SECURITY DEFINER");
      await runtimePredicateClient.query("COMMIT");
    } catch(error) {
      await runtimePredicateClient.query("ROLLBACK");
      throw error;
    } finally {
      runtimePredicateClient.release();
    }

    // The predicate must also reject mismatched or stale scope.
    const pendingPredicateClient = await admin.connect();
    try {
      await pendingPredicateClient.query("BEGIN");
      await pendingPredicateClient.query(
        "SELECT set_config('medflow.tenant_id',$1,true), set_config('medflow.facility_id',$2,true), set_config('medflow.purpose_code','operations',true), set_config('medflow.permission_code','workflow.instance.start',true), set_config('medflow.supply_requisition_id',$3,true)",
        [tenantId,facilityId,supplyRequisition.id]
      );
      const allowedPending = await pendingPredicateClient.query(
        "SELECT workflow.is_pending_supply_requisition_for_workflow_start($1,$2,$3) AS allowed",
        [tenantId,facilityId,supplyRequisition.id]
      );
      assert.equal(allowedPending.rows[0].allowed,true,
        "only the exact pending, unlinked requisition in the current facility may start");
      const wrongRequest = await pendingPredicateClient.query(
        "SELECT workflow.is_pending_supply_requisition_for_workflow_start($1,$2,$3) AS allowed",
        [tenantId,facilityId,randomUUID()]
      );
      assert.equal(wrongRequest.rows[0].allowed,false,
        "the predicate must reject any requisition ID other than the transaction-bound ID");
      const wrongFacility = await pendingPredicateClient.query(
        "SELECT workflow.is_pending_supply_requisition_for_workflow_start($1,$2,$3) AS allowed",
        [tenantId,otherFacilityId,supplyRequisition.id]
      );
      assert.equal(wrongFacility.rows[0].allowed,false,
        "the predicate must reject a facility outside the transaction-bound scope");
      await pendingPredicateClient.query("COMMIT");
    } catch (error) {
      await pendingPredicateClient.query("ROLLBACK");
      throw error;
    } finally {
      pendingPredicateClient.release();
    }

    const supplyWorkflowStart = await post(
      `/core/v1/supply-requisitions/${supplyRequisition.id}/workflow`,
      "author.a.b",
      { pathway_id: "supply-requisition-authorization-test", pathway_version: 1 }
    );
    const supplyWorkflowStartPayload = await supplyWorkflowStart.clone().json();
    assert.equal(supplyWorkflowStart.status, 201, JSON.stringify(supplyWorkflowStartPayload));
    const supplyWorkflow = (await supplyWorkflowStart.json()).data;
    assert.equal(supplyWorkflow.instance.subject_type, "supply_requisition");
    assert.equal(supplyWorkflow.instance.patient_id, null);
    assert.equal(supplyWorkflow.instance.encounter_id, null);
    assert.equal(supplyWorkflow.instance.subject_id, supplyRequisition.id);
    assert.equal(supplyWorkflow.initial_task.owner_role_code, "supply_chain_reviewer");

    const postStartPredicateClient=await admin.connect();
    try {
      await postStartPredicateClient.query("BEGIN");
      await postStartPredicateClient.query(
        "SELECT set_config('medflow.tenant_id',$1,true), set_config('medflow.facility_id',$2,true), set_config('medflow.purpose_code','operations',true), set_config('medflow.permission_code','workflow.instance.start',true), set_config('medflow.supply_requisition_id',$3,true)",
        [tenantId,facilityId,supplyRequisition.id]
      );
      const alreadyLinked=await postStartPredicateClient.query(
        "SELECT workflow.is_pending_supply_requisition_for_workflow_start($1,$2,$3) AS allowed",
        [tenantId,facilityId,supplyRequisition.id]
      );
      assert.equal(alreadyLinked.rows[0].allowed,false,
        "once a workflow is linked the pending-start predicate must close");
      await postStartPredicateClient.query("COMMIT");
    } catch (error) {
      await postStartPredicateClient.query("ROLLBACK");
      throw error;
    } finally {
      postStartPredicateClient.release();
    }

    const linkedSupplyAdmin = await admin.query(
      "SELECT workflow_instance_id FROM operations.supply_requisitions WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantId, facilityId, supplyRequisition.id]
    );
    assert.equal(linkedSupplyAdmin.rowCount, 1);
    assert.equal(linkedSupplyAdmin.rows[0].workflow_instance_id, supplyWorkflow.instance.id,
      "the supply requisition must be linked to the workflow instance before any task is visible");

    const policyClient = await app.connect();
    let supplyPolicyDiagnostics;
    try {
      await policyClient.query("BEGIN");
      await policyClient.query("SET LOCAL ROLE medflow_app");
      await policyClient.query(
        "SELECT set_config('medflow.actor_issuer',$1,true), set_config('medflow.actor_subject',$2,true), " +
        "set_config('medflow.tenant_id',$3,true), set_config('medflow.facility_id',$4,true), " +
        "set_config('medflow.purpose_code','operations',true), set_config('medflow.permission_code','workflow.task.read',true), " +
        "set_config('medflow.role_code','supply_chain_reviewer',true), set_config('medflow.service_id','',true)",
        [issuer, supplyReviewer, tenantId, facilityId]
      );
      const policyResult = await policyClient.query(
        "SELECT " +
        "workflow.actor_can_access_instance($1,$2,'operations',$3) AS restrictive_parent_scope, " +
        "workflow.is_supply_requisition_workflow_subject($1,$2,'operations',$3,NULL) AS permissive_task_scope, " +
        "(SELECT count(*)::int FROM workflow.instances i WHERE i.tenant_id=$1 AND i.facility_id=$2 AND i.id=$3) AS visible_parent_rows, " +
        "(SELECT count(*)::int FROM workflow.tasks t JOIN workflow.instances i ON i.tenant_id=t.tenant_id AND i.facility_id=t.facility_id AND i.purpose_code=t.purpose_code AND i.id=t.workflow_instance_id WHERE t.tenant_id=$1 AND t.facility_id=$2 AND t.id=$4) AS visible_task_rows",
        [tenantId, facilityId, supplyWorkflow.instance.id, supplyWorkflow.initial_task.id]
      );
      supplyPolicyDiagnostics = policyResult.rows[0];
      await policyClient.query("ROLLBACK");
    } catch (error) {
      try { await policyClient.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      policyClient.release();
    }
    assert.equal(supplyPolicyDiagnostics.restrictive_parent_scope, true,
      "care-team parent policy must recognize the exact linked non-clinical requisition: " + JSON.stringify(supplyPolicyDiagnostics));
    assert.equal(supplyPolicyDiagnostics.permissive_task_scope, true,
      "supply task SELECT policy must recognize the exact linked requisition: " + JSON.stringify(supplyPolicyDiagnostics));
    assert.equal(supplyPolicyDiagnostics.visible_parent_rows, 1,
      "the task reader must see its exact parent workflow instance: " + JSON.stringify(supplyPolicyDiagnostics));
    assert.equal(supplyPolicyDiagnostics.visible_task_rows, 1,
      "the task reader must see its exact queued workflow task: " + JSON.stringify(supplyPolicyDiagnostics));

    const supplyTaskQueue = await fetch(base + "/core/v1/tasks", {
      headers: contextHeaders("supplyreviewer.a.b")
    });
    const supplyTaskQueuePayload = await supplyTaskQueue.clone().json();
    assert.equal(supplyTaskQueue.status, 200, JSON.stringify(supplyTaskQueuePayload));
    assert.ok(supplyTaskQueuePayload.data.some(task => task.id === supplyWorkflow.initial_task.id),
      "the authorized supply reviewer must see the exact linked supply task");

    const supplyTaskClaim = await post(
      `/core/v1/tasks/${supplyWorkflow.initial_task.id}/claim`,
      "supplyreviewer.a.b",
      { expected_version: 1 }
    );
    const supplyTaskClaimPayload = await supplyTaskClaim.clone().json();
    assert.equal(supplyTaskClaim.status, 200, JSON.stringify(supplyTaskClaimPayload));
    const supplyTaskStart = await fetch(base + `/core/v1/tasks/${supplyWorkflow.initial_task.id}`, {
      method: "PATCH",
      headers: {
        ...contextHeaders("supplyreviewer.a.b"),
        "content-type": "application/json",
        "idempotency-key": randomUUID()
      },
      body: JSON.stringify({
        operation: "start", expected_version: 2,
        reason_code: "supply_review_started", evidence_refs: []
      })
    });
    assert.equal(supplyTaskStart.status, 200);
    const supplyTaskComplete = await fetch(base + `/core/v1/tasks/${supplyWorkflow.initial_task.id}`, {
      method: "PATCH",
      headers: {
        ...contextHeaders("supplyreviewer.a.b"),
        "content-type": "application/json",
        "idempotency-key": randomUUID()
      },
      body: JSON.stringify({
        operation: "complete", expected_version: 3,
        reason_code: "supply_review_completed", evidence_refs: []
      })
    });
    assert.equal(supplyTaskComplete.status, 200);

    const supplyReviewerSelfDecision = await post(
      `/core/v1/supply-requisitions/${supplyRequisition.id}/decision`,
      "supplyreviewer.a.b",
      {
        expected_version: 2,
        decision: "approved",
        decision_reason_code: "approved_need_confirmed",
        evidence_type: "need_assessment",
        source_system_code: "institution_dms",
        source_reference: "urn:medflow:source:supply:need-review-0001",
        source_sha256: "b".repeat(64)
      }
    );
    assert.equal(supplyReviewerSelfDecision.status, 403);
    assert.equal((await supplyReviewerSelfDecision.json()).error.code, "SEPARATION_OF_DUTIES_REQUIRED");

    const supplyDecision = await post(
      `/core/v1/supply-requisitions/${supplyRequisition.id}/decision`,
      "activator.a.b",
      {
        expected_version: 2,
        decision: "approved",
        decision_reason_code: "approved_budget_reviewed",
        evidence_type: "budget_review",
        source_system_code: "finance_system",
        source_reference: "urn:medflow:source:supply:budget-review-0001",
        source_sha256: "c".repeat(64)
      }
    );
    assert.equal(supplyDecision.status, 200);
    const decidedSupply = (await supplyDecision.json()).data;
    assert.equal(decidedSupply.requisition.approval_status, "approved");
    assert.equal(decidedSupply.workflow_status, "completed");

    const supplyList = await fetch(base + "/core/v1/supply-requisitions", {
      headers: contextHeaders("author.a.b")
    });
    assert.equal(supplyList.status, 200);
    const approvedSupply = (await supplyList.json()).data.find(item => item.id === supplyRequisition.id);
    assert.equal(approvedSupply.status, "approved");
    assert.equal(approvedSupply.lines.length, 1);
    const supplyAudit = await admin.query(
      "SELECT count(*)::int AS count FROM audit.access_events WHERE tenant_id=$1 AND facility_id=$2 AND resource_type='supply_requisition' AND resource_id=$3",
      [tenantId, facilityId, supplyRequisition.id]
    );
    assert.ok(supplyAudit.rows[0].count >= 3);
    const supplyOutbox = await admin.query(
      "SELECT count(*)::int AS count FROM integration.outbox_events WHERE tenant_id=$1 AND facility_id=$2 AND aggregate_type='workflow' AND aggregate_id=$3 AND event_type='com.medflow.supply.requisition.decided.v1'",
      [tenantId, facilityId, supplyWorkflow.instance.id]
    );
    assert.equal(supplyOutbox.rows[0].count, 1);

    const makeProfile = (name, environment = "sandbox") => ({
      schema_version: "medflow.institution-profile.v1",
      profile_id: "synthetic-profile-registry",
      institution: {
        code: "SYN-REGISTRY",
        name,
        country: "MX",
        timezone: "America/Mexico_City"
      },
      deployment: {
        mode: "onprem",
        environment,
        network_zone: "restricted_lan"
      },
      facilities: [{
        id: "SYN-FAC-01",
        name: "Synthetic Facility",
        facility_type: "general_hospital",
        timezone: "America/Mexico_City",
        departments: [{ id: "ED", code: "URG", name: "Urgencias" }]
      }],
      integrations: [],
      requested_modules: ["organization", "patient-administration"],
      integration_policy: {
        allowed_fhir_origins: [],
        default_data_direction: "read_only",
        write_back_enabled: false,
        automatic_network_scanning: false,
        automatic_patient_matching: false
      }
    });

    const initialProfile = makeProfile("Synthetic Profile Registry Hospital");
    const validation = await post("/core/v1/institution-profiles/validate", "author.a.b", { profile: initialProfile });
    assert.equal(validation.status, 200);
    assert.equal((await validation.json()).data.valid, true);

    const createKey = randomUUID();
    const createdResponse = await post("/core/v1/institution-profiles", "author.a.b", { profile: initialProfile }, createKey);
    assert.equal(createdResponse.status, 201);
    const created = (await createdResponse.json()).data;
    assert.equal(created.status, "draft");
    assert.equal(created.current_version, 1);
    const replayResponse = await post("/core/v1/institution-profiles", "author.a.b", { profile: initialProfile }, createKey);
    assert.equal(replayResponse.status, 200);
    assert.equal((await replayResponse.json()).data.replayed, true);
    const conflictingReplay = await post("/core/v1/institution-profiles", "author.a.b", {
      profile: makeProfile("Different payload using the same key")
    }, createKey);
    assert.equal(conflictingReplay.status, 409);

    const selfApproval = await post(
      `/core/v1/institution-profiles/${created.id}/approve`,
      "author.a.b",
      { expected_version: 1 }
    );
    assert.equal(selfApproval.status, 403);
    assert.equal((await selfApproval.json()).error.code, "INDEPENDENT_APPROVAL_REQUIRED");

    const approval = await post(
      `/core/v1/institution-profiles/${created.id}/approve`,
      "reviewer.a.b",
      { expected_version: 1 }
    );
    assert.equal(approval.status, 200);
    assert.equal((await approval.json()).data.status, "approved");

    const activation = await post(
      `/core/v1/institution-profiles/${created.id}/activate`,
      "activator.a.b",
      { expected_version: 1 }
    );
    assert.equal(activation.status, 200);
    const activated = (await activation.json()).data;
    assert.equal(activated.status, "active");
    assert.equal(activated.registry_activation_only, true);
    assert.equal(activated.modules_activated, false);
    assert.equal(activated.integrations_activated, false);

    const revisedProfile = makeProfile("Synthetic Profile Registry Hospital · Revision 2");
    const revisionResponse = await post(
      `/core/v1/institution-profiles/${created.id}/revisions`,
      "author.a.b",
      { profile: revisedProfile, expected_version: 1 }
    );
    assert.equal(revisionResponse.status, 201);
    assert.equal((await revisionResponse.json()).data.version, 2);

    const prematureActivation = await post(
      `/core/v1/institution-profiles/${created.id}/activate`,
      "activator.a.b",
      { expected_version: 2 }
    );
    assert.equal(prematureActivation.status, 409);

    const secondApproval = await post(
      `/core/v1/institution-profiles/${created.id}/approve`,
      "reviewer.a.b",
      { expected_version: 2 }
    );
    assert.equal(secondApproval.status, 200);

    const secondActivation = await post(
      `/core/v1/institution-profiles/${created.id}/activate`,
      "activator.a.b",
      { expected_version: 2 }
    );
    assert.equal(secondActivation.status, 200);

    const detail = await fetch(base + `/core/v1/institution-profiles/${created.id}`, {
      headers: contextHeaders("author.a.b")
    });
    assert.equal(detail.status, 200);
    const profileDetail = (await detail.json()).data;
    assert.equal(profileDetail.current_version, 2);
    assert.equal(profileDetail.active_version, 2);
    assert.equal(profileDetail.revisions.find(item => item.version === 1).status, "superseded");
    assert.equal(profileDetail.revisions.find(item => item.version === 2).status, "active");
    assert.equal(profileDetail.history.length, 7);

    const unauthorizedPreflight = await fetch(base + "/core/v1/commissioning/preflight", {
      headers: contextHeaders("supplyreviewer.a.b")
    });
    assert.equal(unauthorizedPreflight.status, 403);

    const preflightResponse = await fetch(base + "/core/v1/commissioning/preflight", {
      headers: contextHeaders("author.a.b")
    });
    assert.equal(preflightResponse.status, 200);
    const preflight = (await preflightResponse.json()).data;
    assert.equal(preflight.schema_version, "medflow.host-preflight.v1");
    assert.ok(["conditional", "technical_checks_passed"].includes(preflight.overall_status));
    assert.equal(preflight.authorization_scope.permission_code, "organization.commissioning.read");
    assert.equal(preflight.audit.recorded, true);
    const preflightAudit = await admin.query(
      "SELECT count(*)::int AS count FROM audit.access_events WHERE tenant_id = $1 AND facility_id = $2 AND permission_code = 'organization.commissioning.read' AND resource_type = 'commissioning_preflight' AND actor_subject = $3",
      [tenantId, facilityId, author]
    );
    assert.equal(preflightAudit.rows[0].count, 1);

    const list = await fetch(base + "/core/v1/institution-profiles", {
      headers: contextHeaders("author.a.b")
    });
    assert.equal(list.status, 200);
    assert.ok((await list.json()).data.some(item => item.id === created.id));

    const wrongPurpose = await fetch(base + `/core/v1/institution-profiles/${created.id}`, {
      headers: { ...contextHeaders("author.a.b"), "x-medflow-purpose": "treatment" }
    });
    assert.equal(wrongPurpose.status, 403);

    const otherFacility = await fetch(base + `/core/v1/institution-profiles/${created.id}`, {
      headers: {
        ...contextHeaders("author.a.b"),
        "x-medflow-facility-id": otherFacilityId
      }
    });
    assert.equal(otherFacility.status, 403);

    const productionProfile = makeProfile("Synthetic production profile", "production");
    const productionCreated = await post(
      "/core/v1/institution-profiles",
      "author.a.b",
      { profile: { ...productionProfile, profile_id: "synthetic-production-profile" } }
    );
    assert.equal(productionCreated.status, 201);
    const productionId = (await productionCreated.json()).data.id;
    const productionApproval = await post(
      `/core/v1/institution-profiles/${productionId}/approve`,
      "reviewer.a.b",
      { expected_version: 1 }
    );
    assert.equal(productionApproval.status, 200);
    const productionActivation = await post(
      `/core/v1/institution-profiles/${productionId}/activate`,
      "activator.a.b",
      { expected_version: 1 }
    );
    assert.equal(productionActivation.status, 409);
    assert.equal((await productionActivation.json()).error.code, "PRODUCTION_COMMISSIONING_NOT_IMPLEMENTED");

    const auditCount = await admin.query(
      "SELECT count(*)::int AS count FROM audit.access_events WHERE tenant_id = $1 AND facility_id = $2 AND resource_type = 'institution_profile' AND resource_id = $3",
      [tenantId, facilityId, created.id]
    );
    assert.ok(auditCount.rows[0].count >= 6);
  } finally {
    if (httpServer) {
      const closed = once(httpServer, "close");
      httpServer.close();
      await closed;
    }
    await app.end();
    await admin.end();
  }
});
