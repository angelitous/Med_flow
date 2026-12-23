import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { withAuthorizedTransaction } from "../../src/infrastructure/postgres/transaction.js";
import {
  registerPartnerSandboxConnector,
  approvePartnerSandboxConnector,
  activatePartnerSandboxConnector,
  addPartnerSandboxTarget,
  claimDuePartnerPollJobs,
  completePartnerPollJob,
  releasePartnerPollJob,
  configurePartnerWorkerCapacityPolicy
} from "../../src/integration/partner-sandbox/persistence-repository.js";
import { runPartnerSandboxBatch } from "../../src/integration/partner-sandbox/poll-worker.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const appUrl = process.env.MEDFLOW_DATABASE_URL;
const profile = JSON.parse(await readFile(
  new URL("../../contracts/partners/synthetic-his/v1/partner-profile.json", import.meta.url), "utf8"
));
const connectorTemplate = JSON.parse(await readFile(
  new URL("../../contracts/partners/sandbox-connector/v1/synthetic-fhir-connector.json", import.meta.url), "utf8"
));
const fhirFixture = JSON.parse(await readFile(
  new URL("../../simulation/interop/fixtures/fhir-r4-encounter.json", import.meta.url), "utf8"
));

function verifiedResponse(body, init = {}) {
  const response = new Response(body, init);
  Object.defineProperty(response, "transportSecurity", {
    value: Object.freeze({
      scheme: "mtls",
      credentialRef: connectorTemplate.auth.credentialRef,
      peerVerified: true,
      destinationPolicy: "institution-cidr-pinned",
      destinationAddressSetSha256: "c".repeat(64),
      networkPolicySha256: "d".repeat(64),
      destinationAddressSha256: "e".repeat(64),
      serverName: connectorTemplate.auth.expectedServerName,
      tlsProtocol: "TLSv1.3",
      peerCertificateSha256: "a".repeat(64),
      clientCertificateSha256: "b".repeat(64)
    })
  });
  return response;
}

test("partner sandbox registry, RLS, persistent cursors, shadow evidence and fenced polling leases", {
  skip: !adminUrl || !appUrl
    ? "requires disposable PostgreSQL admin and application URLs"
    : false
}, async () => {
  const admin = new Pool({ connectionString: adminUrl, max: 2, application_name: "medflow-partner-sandbox-test-admin" });
  const app = createPostgresPool({
    ...process.env,
    MEDFLOW_DATABASE_URL: appUrl,
    MEDFLOW_DB_POOL_MAX: "6"
  });
  const tenantId = randomUUID();
  const facilityId = randomUUID();
  const secondFacilityId = randomUUID();
  const issuer = "https://partner-sandbox.medflow.test/";
  const maker = "partner-manager-" + randomUUID();
  const approver = "partner-approver-" + randomUUID();
  const worker = "partner-worker-" + randomUUID();
  const policyVersion = "partner-sandbox-policy-v1";
  const managerRole = "partner_sandbox_manager";
  const workerRole = "partner_sandbox_worker";

  const permissionRegistry = await admin.query(
    "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint " +
    "WHERE conrelid = 'identity.role_permission_grants'::regclass " +
    "AND conname = 'role_permission_grants_permission_code_check'"
  );
  assert.equal(permissionRegistry.rowCount, 1);
  for (const permissionCode of [
    "integration.partner.sandbox.capacity.manage",
    "patient.care_team.assign",
    "workforce.lifecycle.read",
    "operations.supply.requisition.create"
  ]) {
    assert.ok(permissionRegistry.rows[0].definition.includes(permissionCode),
      "permission registry must preserve " + permissionCode);
  }

  const tokenFor = subject => ({
    issuer,
    subject,
    tokenJti: randomUUID(),
    clientId: "medflow-partner-sandbox-test",
    expiresAt: Math.floor(Date.now() / 1000) + 600
  });

  async function addIdentity(subject, roleCode, permissions) {
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1,$2,$3)",
      [issuer, subject, "Synthetic partner sandbox test actor"]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1,$2,$3)",
      [tenantId, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1,$2,$3,$4)",
      [tenantId, facilityId, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1,$2,$3,$4,$5)",
      [tenantId, facilityId, issuer, subject, roleCode]
    );
    for (const permissionCode of permissions) {
      await admin.query(
        "INSERT INTO identity.role_permission_grants (" +
        "tenant_id, role_code, permission_code, purpose_code, policy_version, " +
        "approved_by_issuer, approved_by_subject, approved_at" +
        ") VALUES ($1,$2,$3,'operations',$4,$5,$6,now()) " +
        "ON CONFLICT (tenant_id, role_code, permission_code, purpose_code) DO NOTHING",
        [tenantId, roleCode, permissionCode, policyVersion, issuer, approver]
      );
    }
  }

  const managerPermissions = [
    "integration.partner.sandbox.read",
    "integration.partner.sandbox.manage",
    "integration.partner.sandbox.capacity.manage"
  ];

  try {
    await admin.query(
      "INSERT INTO organization.tenants (id, code, name) VALUES ($1,$2,$3)",
      [tenantId, "partner-" + tenantId.slice(0, 8), "Synthetic partner sandbox institution"]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1,$2,'partner-facility','Synthetic partner sandbox facility')",
      [tenantId, facilityId]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1,$2,'partner-facility-2','Synthetic partner sandbox facility 2')",
      [tenantId, secondFacilityId]
    );
    await addIdentity(approver, managerRole, managerPermissions);
    await addIdentity(maker, managerRole, managerPermissions);
    await addIdentity(worker, workerRole, ["integration.partner.sandbox.process"]);
    for (const [subject, roleCode] of [
      [approver, managerRole], [maker, managerRole], [worker, workerRole]
    ]) {
      await admin.query(
        "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1,$2,$3,$4)",
        [tenantId, secondFacilityId, issuer, subject]
      );
      await admin.query(
        "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1,$2,$3,$4,$5)",
        [tenantId, secondFacilityId, issuer, subject, roleCode]
      );
    }

    const managerContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(maker), tenantId, facilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.manage"
    });
    const approverContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(approver), tenantId, facilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.manage"
    });
    const workerContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(worker), tenantId, facilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.process"
    });
    const readerContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(maker), tenantId, facilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.read"
    });
    const capacityManagerContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(maker), tenantId, facilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.capacity.manage"
    });
    const managerContext2 = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(maker), tenantId, facilityId: secondFacilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.manage"
    });
    const approverContext2 = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(approver), tenantId, facilityId: secondFacilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.manage"
    });
    const workerContext2 = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(worker), tenantId, facilityId: secondFacilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.process"
    });

    const connector = {
      ...connectorTemplate,
      connectorId: randomUUID(),
      tenantId,
      facilityId
    };
    await assert.rejects(
      () => registerPartnerSandboxConnector(app, managerContext, {
        connector, profile: { ...profile, patientName: "must-not-persist" },
        correlationId: randomUUID()
      }),
      error => error.code === "INVALID_PARTNER_PROFILE_SCHEMA"
    );
    const registered = await registerPartnerSandboxConnector(app, managerContext, {
      connector, profile, correlationId: randomUUID()
    });
    assert.equal(registered.status, "draft");
    await assert.rejects(
      () => approvePartnerSandboxConnector(app, managerContext, registered.id, { correlationId: randomUUID() }),
      error => error.code === "FOUR_EYES_APPROVAL_REQUIRED"
    );

    const approved = await approvePartnerSandboxConnector(app, approverContext, registered.id, {
      correlationId: randomUUID()
    });
    assert.equal(approved.status, "approved");
    const activated = await activatePartnerSandboxConnector(app, approverContext, registered.id, {
      correlationId: randomUUID()
    });
    assert.equal(activated.status, "active");

    const digest = "a".repeat(64);
    const target = await addPartnerSandboxTarget(app, managerContext, registered.id, {
      sourceReferenceDigest: digest,
      protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:synthetic-target-0001",
      correlationId: randomUUID()
    });
    assert.equal(target.alreadyExists, false);
    assert.equal(target.job.status, "pending");

    await assert.rejects(
      () => claimDuePartnerPollJobs(app, managerContext, { limit: 1 }),
      error => error.code === "AUTHORIZATION_DENIED"
    );

    const result = await runPartnerSandboxBatch(app, workerContext, {
      resourceReferenceStore: {
        async resolve(input) {
          assert.equal(input.tenantId, tenantId);
          assert.equal(input.facilityId, facilityId);
          assert.equal(input.connectorId, registered.id);
          assert.equal(input.sourceReferenceDigest, digest);
          assert.equal(input.protectedReferenceRef, target.protected_reference_ref);
          return "enc-synth-0042";
        }
      },
      transportProvider: {
        async getTransport({ connector: activeConnector }) {
          return {
            security: {
              scheme: "mtls",
              credentialRef: activeConnector.auth.credentialRef,
              peerVerified: false,
              peerVerification: "per-response",
              destinationPolicy: "institution-cidr-pinned",
              serverName: activeConnector.auth.expectedServerName
            },
            async request(url, init) {
              assert.equal(String(url), "https://his.example.test/fhir/Encounter/enc-synth-0042");
              assert.equal(init.method, "GET");
              return verifiedResponse(JSON.stringify(fhirFixture), {
                status: 200,
                headers: {
                  "content-type": "application/fhir+json",
                  etag: 'W/"opaque-v42-a"'
                }
              });
            }
          };
        }
      },
      resolveEncounter: async input => {
        assert.equal(input.resourceId, "enc-synth-0042");
        return { aggregateId: "33333333-3333-4333-8333-333333333333" };
      },
      resolveLocation: async input => {
        assert.equal(input.locationReference, "Location/ward-bed-12");
        return { locationId: "44444444-4444-4444-8444-444444444444" };
      }
    }, { limit: 5, concurrency: 2, leaseSeconds: 60 });
    assert.equal(result.claimed, 1);
    assert.equal(result.scheduled, 1, JSON.stringify({ results: result.results, capacity: result.capacity, workerErrors: result.workerErrors }, null, 2));
    assert.equal(result.workerErrors, 0);
    const completedCycleReservations = await admin.query(
      "SELECT count(*)::integer AS count FROM integration.partner_worker_capacity_leases " +
      "WHERE tenant_id=$1 AND facility_id=$2",
      [tenantId, facilityId]
    );
    assert.equal(completedCycleReservations.rows[0].count, 0,
      "a successfully completed poll must release its distributed capacity reservation");

    const defaultCapacityPolicy = await admin.query(
      "SELECT max_concurrent, max_per_facility, max_job_admissions_per_minute, admission_tokens FROM integration.partner_worker_capacity_policies " +
      "WHERE tenant_id=$1 AND service_code='partner_sandbox_poll'",
      [tenantId]
    );
    assert.equal(defaultCapacityPolicy.rowCount, 1);
    assert.equal(defaultCapacityPolicy.rows[0].max_concurrent, 8);
    assert.equal(defaultCapacityPolicy.rows[0].max_per_facility, 4);
    assert.equal(defaultCapacityPolicy.rows[0].max_job_admissions_per_minute, 60);
    assert.ok(Number(defaultCapacityPolicy.rows[0].admission_tokens) >= 0);
    assert.ok(Number(defaultCapacityPolicy.rows[0].admission_tokens) <= 60);

    await assert.rejects(
      () => withAuthorizedTransaction(app, workerContext, client => client.query(
        `INSERT INTO integration.partner_worker_capacity_policies (
           tenant_id, service_code, max_concurrent, max_per_facility,
           max_job_admissions_per_minute, admission_tokens, admission_refilled_at
         ) VALUES ($1,'partner_sandbox_poll',8,4,60,60,clock_timestamp()+interval '1 day')`,
        [tenantId]
      )),
      error => error.code === "42501"
    );

    const persisted = await admin.query(
      `SELECT c.status AS connector_status, c.approved_by_subject,
              c.activated_by_subject,
              j.status AS job_status, j.attempt_count, j.lease_generation,
              j.last_error_code,
              cur.revision AS cursor_revision, cur.etag, cur.source_version_token,
              o.outcome, o.payload_sha256, o.aggregate_id, o.location_id,
              o.source_reference_digest
         FROM integration.partner_connectors c
         JOIN integration.partner_connector_targets t
           ON t.tenant_id=c.tenant_id AND t.facility_id=c.facility_id AND t.connector_id=c.id
         JOIN integration.partner_poll_jobs j
           ON j.tenant_id=t.tenant_id AND j.facility_id=t.facility_id
          AND j.connector_id=t.connector_id AND j.target_id=t.id
         JOIN integration.partner_connector_cursors cur
           ON cur.tenant_id=t.tenant_id AND cur.facility_id=t.facility_id
          AND cur.connector_id=t.connector_id AND cur.source_reference_digest=t.source_reference_digest
         JOIN integration.partner_shadow_observations o
           ON o.tenant_id=t.tenant_id AND o.facility_id=t.facility_id
          AND o.connector_id=t.connector_id AND o.target_id=t.id
        WHERE c.tenant_id=$1 AND c.facility_id=$2 AND c.id=$3`,
      [tenantId, facilityId, registered.id]
    );
    assert.equal(persisted.rowCount, 1);
    const row = persisted.rows[0];
    assert.equal(row.connector_status, "active");
    assert.equal(row.approved_by_subject, approver);
    assert.equal(row.activated_by_subject, approver);
    assert.equal(row.job_status, "pending");
    assert.equal(row.attempt_count, 0);
    assert.equal(row.cursor_revision, 1);
    assert.equal(row.etag, 'W/"opaque-v42-a"');
    assert.equal(row.source_version_token, "opaque-v42-a");
    assert.equal(row.outcome, "discharge_candidate");
    assert.equal(row.source_reference_digest, digest);
    assert.equal(row.aggregate_id, "33333333-3333-4333-8333-333333333333");
    assert.equal(row.location_id, "44444444-4444-4444-8444-444444444444");

    const observationContent = await admin.query(
      "SELECT to_jsonb(o)::text AS content FROM integration.partner_shadow_observations o " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3",
      [tenantId, facilityId, registered.id]
    );
    assert.equal(observationContent.rows[0].content.includes("enc-synth-0042"), false);
    assert.equal(observationContent.rows[0].content.includes("pat-synth-0042"), false);
    assert.equal(observationContent.rows[0].content.includes("Paciente"), false);

    const repeatedTarget = await addPartnerSandboxTarget(app, managerContext, registered.id, {
      sourceReferenceDigest: digest,
      protectedReferenceRef: target.protected_reference_ref,
      correlationId: randomUUID()
    });
    assert.equal(repeatedTarget.alreadyExists, true);
    await assert.rejects(
      () => addPartnerSandboxTarget(app, managerContext, registered.id, {
        sourceReferenceDigest: digest,
        protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:other-target-0002",
        correlationId: randomUUID()
      }),
      error => error.code === "PARTNER_TARGET_DIGEST_CONFLICT"
    );

    const secondDigest = "b".repeat(64);
    const secondTarget = await addPartnerSandboxTarget(app, managerContext, registered.id, {
      sourceReferenceDigest: secondDigest,
      protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:synthetic-target-0002",
      correlationId: randomUUID()
    });
    await admin.query(
      "UPDATE integration.partner_poll_jobs SET next_attempt_at=now() " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantId, facilityId, secondTarget.job.id]
    );

    const firstLeaseBatch = await claimDuePartnerPollJobs(app, workerContext, { limit: 1, leaseSeconds: 60 });
    assert.equal(firstLeaseBatch.claimed.length, 1);
    const firstLease = firstLeaseBatch.claimed[0];
    assert.equal(firstLease.sourceReferenceDigest, secondDigest);
    const firstReservation = await admin.query(
      "SELECT capacity_reservation_id FROM integration.partner_poll_jobs " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantId, facilityId, firstLease.id]
    );
    assert.ok(firstReservation.rows[0].capacity_reservation_id);
    const released = await releasePartnerPollJob(app, workerContext, {
      jobId: firstLease.id,
      leaseToken: firstLease.leaseToken,
      leaseGeneration: firstLease.leaseGeneration,
      errorCode: "WORKER_SHUTDOWN",
      correlationId: randomUUID()
    });
    assert.equal(released.status, "pending");
    assert.equal(released.attemptCount, 0);
    const releaseReservationRemaining = await admin.query(
      "SELECT count(*)::integer AS count FROM integration.partner_worker_capacity_leases " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND reservation_id=$3",
      [tenantId, facilityId, firstReservation.rows[0].capacity_reservation_id]
    );
    assert.equal(releaseReservationRemaining.rows[0].count, 0,
      "a shutdown release must free the distributed capacity reservation immediately");

    const afterReleaseBatch = await claimDuePartnerPollJobs(app, workerContext, { limit: 1, leaseSeconds: 60 });
    assert.equal(afterReleaseBatch.claimed.length, 1);
    const afterRelease = afterReleaseBatch.claimed[0];
    assert.equal(afterRelease.id, firstLease.id);
    assert.equal(afterRelease.attempt, 1);
    assert.equal(afterRelease.leaseGeneration, firstLease.leaseGeneration + 1);

    await admin.query(
      "UPDATE integration.partner_poll_jobs SET lease_until=now()-interval '1 second' " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantId, facilityId, afterRelease.id]
    );
    const reclaimedBatch = await claimDuePartnerPollJobs(app, workerContext, { limit: 1, leaseSeconds: 60 });
    assert.equal(reclaimedBatch.claimed.length, 1);
    const reclaimed = reclaimedBatch.claimed[0];
    assert.equal(reclaimed.id, afterRelease.id);
    assert.equal(reclaimed.leaseGeneration, afterRelease.leaseGeneration + 1);
    assert.notEqual(reclaimed.leaseToken, afterRelease.leaseToken);

    await assert.rejects(
      () => completePartnerPollJob(app, workerContext, {
        jobId: afterRelease.id,
        leaseToken: afterRelease.leaseToken,
        leaseGeneration: afterRelease.leaseGeneration,
        pollIntervalSeconds: 300,
        correlationId: randomUUID()
      }),
      error => error.code === "PARTNER_POLL_LEASE_LOST"
    );
    const reclaimedReservation = await admin.query(
      "SELECT capacity_reservation_id FROM integration.partner_poll_jobs " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantId, facilityId, reclaimed.id]
    );
    assert.ok(reclaimedReservation.rows[0].capacity_reservation_id);
    const completed = await completePartnerPollJob(app, workerContext, {
      jobId: reclaimed.id,
      leaseToken: reclaimed.leaseToken,
      leaseGeneration: reclaimed.leaseGeneration,
      pollIntervalSeconds: 300,
      correlationId: randomUUID()
    });
    assert.equal(completed.status, "pending");
    const completionReservationRemaining = await admin.query(
      "SELECT count(*)::integer AS count FROM integration.partner_worker_capacity_leases " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND reservation_id=$3",
      [tenantId, facilityId, reclaimedReservation.rows[0].capacity_reservation_id]
    );
    assert.equal(completionReservationRemaining.rows[0].count, 0,
      "a completed poll must free the distributed capacity reservation immediately");


    // Distributed admission: two independent facility contexts (two worker replicas)
    // must share one tenant/service quota while retaining per-facility sublimits.
    const configuredCapacity = await configurePartnerWorkerCapacityPolicy(app, capacityManagerContext, {
      maxConcurrent: 2,
      maxPerFacility: 1,
      maxJobAdmissionsPerMinute: 60,
      correlationId: randomUUID()
    });
    assert.equal(configuredCapacity.maxConcurrent, 2);
    assert.equal(configuredCapacity.maxPerFacility, 1);
    assert.equal(configuredCapacity.maxJobAdmissionsPerMinute, 60);
    await assert.rejects(
      () => configurePartnerWorkerCapacityPolicy(app, workerContext, {
        maxConcurrent: 4, maxPerFacility: 2, correlationId: randomUUID()
      }),
      error => error.code === "AUTHORIZATION_DENIED"
    );
    await assert.rejects(
      () => configurePartnerWorkerCapacityPolicy(app, capacityManagerContext, {
        maxConcurrent: 2, maxPerFacility: 3, correlationId: randomUUID()
      }),
      error => error.code === "INVALID_PARTNER_WORKER_CAPACITY"
    );
    await assert.rejects(
      () => configurePartnerWorkerCapacityPolicy(app, capacityManagerContext, {
        maxConcurrent: 2, maxPerFacility: 1, maxJobAdmissionsPerMinute: 3601,
        correlationId: randomUUID()
      }),
      error => error.code === "INVALID_PARTNER_WORKER_CAPACITY"
    );

    const secondConnector = {
      ...connectorTemplate,
      connectorId: randomUUID(),
      tenantId,
      facilityId: secondFacilityId
    };
    const registeredSecond = await registerPartnerSandboxConnector(app, managerContext2, {
      connector: secondConnector, profile, correlationId: randomUUID()
    });
    await approvePartnerSandboxConnector(app, approverContext2, registeredSecond.id, {
      correlationId: randomUUID()
    });
    await activatePartnerSandboxConnector(app, approverContext2, registeredSecond.id, {
      correlationId: randomUUID()
    });

    for (const [digest, suffix] of [["c".repeat(64), "a1"], ["d".repeat(64), "a2"]]) {
      await addPartnerSandboxTarget(app, managerContext, registered.id, {
        sourceReferenceDigest: digest,
        protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:capacity-" + suffix,
        correlationId: randomUUID()
      });
    }
    for (const [digest, suffix] of [["e".repeat(64), "b1"], ["f".repeat(64), "b2"]]) {
      await addPartnerSandboxTarget(app, managerContext2, registeredSecond.id, {
        sourceReferenceDigest: digest,
        protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:capacity-" + suffix,
        correlationId: randomUUID()
      });
    }

    const facilityAClaim = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 10, leaseSeconds: 60
    });
    assert.equal(facilityAClaim.claimed.length, 1);
    assert.equal(facilityAClaim.capacity.maxConcurrent, 2);

    const sameFacilityBlocked = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 10, leaseSeconds: 60
    });
    assert.equal(sameFacilityBlocked.claimed.length, 0);
    assert.equal(sameFacilityBlocked.capacity.activeTenant, 1);
    assert.equal(sameFacilityBlocked.capacity.availableTenant, 1);
    assert.equal(sameFacilityBlocked.capacity.availableFacility, 0);

    // Replica A cannot exceed its facility sublimit, while replica B can still
    // claim the one remaining institution-wide slot.
    const [facilityACompetingClaim, facilityBClaim] = await Promise.all([
      claimDuePartnerPollJobs(app, workerContext, { limit: 10, leaseSeconds: 60 }),
      claimDuePartnerPollJobs(app, workerContext2, { limit: 10, leaseSeconds: 60 })
    ]);
    assert.equal(facilityACompetingClaim.claimed.length, 0);
    assert.equal(facilityBClaim.claimed.length, 1);
    assert.equal(facilityBClaim.capacity.activeTenant, 2);
    assert.equal(facilityBClaim.capacity.maxPerFacility, 1);

    const [facilityABlocked, facilityBBlocked] = await Promise.all([
      claimDuePartnerPollJobs(app, workerContext, { limit: 10, leaseSeconds: 60 }),
      claimDuePartnerPollJobs(app, workerContext2, { limit: 10, leaseSeconds: 60 })
    ]);
    assert.equal(facilityABlocked.claimed.length, 0);
    assert.equal(facilityBBlocked.claimed.length, 0);
    assert.equal(facilityABlocked.capacity.activeTenant, 2);
    assert.equal(facilityABlocked.capacity.availableTenant, 0);

    // Downscaling does not revoke active work: no new claims enter while
    // usage is above the new ceiling, but valid leases can still finalize.
    const reducedCapacity = await configurePartnerWorkerCapacityPolicy(app, capacityManagerContext, {
      maxConcurrent: 1, maxPerFacility: 1, correlationId: randomUUID()
    });
    assert.equal(reducedCapacity.maxConcurrent, 1);
    const blockedDuringDownsize = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 10, leaseSeconds: 60
    });
    assert.equal(blockedDuringDownsize.claimed.length, 0);
    assert.equal(blockedDuringDownsize.capacity.activeTenant, 2);
    assert.equal(blockedDuringDownsize.capacity.availableTenant, 0);

    const completedDuringDownsize = await completePartnerPollJob(app, workerContext, {
      jobId: facilityAClaim.claimed[0].id,
      leaseToken: facilityAClaim.claimed[0].leaseToken,
      leaseGeneration: facilityAClaim.claimed[0].leaseGeneration,
      pollIntervalSeconds: 300,
      correlationId: randomUUID()
    });
    assert.equal(completedDuringDownsize.status, "pending");
    const releasedDuringDownsize = await releasePartnerPollJob(app, workerContext2, {
      jobId: facilityBClaim.claimed[0].id,
      leaseToken: facilityBClaim.claimed[0].leaseToken,
      leaseGeneration: facilityBClaim.claimed[0].leaseGeneration,
      errorCode: "WORKER_SHUTDOWN",
      correlationId: randomUUID()
    });
    assert.equal(releasedDuringDownsize.status, "pending");

    await configurePartnerWorkerCapacityPolicy(app, capacityManagerContext, {
      maxConcurrent: 2, maxPerFacility: 1, correlationId: randomUUID()
    });

    // Simulate a node dying past lease expiry: the reservation stops consuming
    // global capacity, the old fencing token is rejected, and a new replica reclaims it.
    const expiringBatch = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 1, leaseSeconds: 60
    });
    assert.equal(expiringBatch.claimed.length, 1);
    const expiringJob = expiringBatch.claimed[0];
    await admin.query(
      "UPDATE integration.partner_poll_jobs SET lease_until=now()-interval '1 second' " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantId, facilityId, expiringJob.id]
    );
    await admin.query(
      "UPDATE integration.partner_worker_capacity_leases SET lease_until=now()-interval '1 second' " +
      "WHERE tenant_id=$1 AND service_code='partner_sandbox_poll' AND reservation_id=(" +
      "SELECT capacity_reservation_id FROM integration.partner_poll_jobs " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3)",
      [tenantId, facilityId, expiringJob.id]
    );
    const otherFacilityAfterExpiry = await claimDuePartnerPollJobs(app, workerContext2, {
      limit: 1, leaseSeconds: 60
    });
    assert.equal(otherFacilityAfterExpiry.claimed.length, 1);
    assert.equal(otherFacilityAfterExpiry.capacity.activeTenant, 1);
    await assert.rejects(
      () => completePartnerPollJob(app, workerContext, {
        jobId: expiringJob.id,
        leaseToken: expiringJob.leaseToken,
        leaseGeneration: expiringJob.leaseGeneration,
        pollIntervalSeconds: 300,
        correlationId: randomUUID()
      }),
      error => error.code === "PARTNER_POLL_LEASE_LOST"
    );

    const recoveredExpiredJob = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 1, leaseSeconds: 60
    });
    assert.equal(recoveredExpiredJob.claimed.length, 1);
    assert.equal(recoveredExpiredJob.claimed[0].id, expiringJob.id);
    assert.equal(recoveredExpiredJob.claimed[0].leaseGeneration, expiringJob.leaseGeneration + 1);
    assert.notEqual(recoveredExpiredJob.claimed[0].leaseToken, expiringJob.leaseToken);

    await releasePartnerPollJob(app, workerContext2, {
      jobId: otherFacilityAfterExpiry.claimed[0].id,
      leaseToken: otherFacilityAfterExpiry.claimed[0].leaseToken,
      leaseGeneration: otherFacilityAfterExpiry.claimed[0].leaseGeneration,
      errorCode: "WORKER_SHUTDOWN", correlationId: randomUUID()
    });
    await releasePartnerPollJob(app, workerContext, {
      jobId: recoveredExpiredJob.claimed[0].id,
      leaseToken: recoveredExpiredJob.claimed[0].leaseToken,
      leaseGeneration: recoveredExpiredJob.claimed[0].leaseGeneration,
      errorCode: "WORKER_SHUTDOWN", correlationId: randomUUID()
    });
    const remainingCapacityLeases = await admin.query(
      "SELECT count(*)::integer AS count FROM integration.partner_worker_capacity_leases " +
      "WHERE tenant_id=$1 AND lease_until > now()",
      [tenantId]
    );
    assert.equal(remainingCapacityLeases.rows[0].count, 0);

    // A separate token bucket limits new poll-job admissions even when active
    // global and per-facility concurrency slots have been released.
    await configurePartnerWorkerCapacityPolicy(app, capacityManagerContext, {
      maxConcurrent: 8,
      maxPerFacility: 4,
      maxJobAdmissionsPerMinute: 1,
      correlationId: randomUUID()
    });
    const rateLimitedBatch = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 10, leaseSeconds: 60
    });
    assert.equal(rateLimitedBatch.claimed.length, 1);
    assert.equal(rateLimitedBatch.capacity.maxJobAdmissionsPerMinute, 1);
    assert.equal(rateLimitedBatch.capacity.availableJobAdmissions, 0);
    const rateLimitedJob = rateLimitedBatch.claimed[0];

    const consumedAdmissionToken = await admin.query(
      "SELECT admission_tokens FROM integration.partner_worker_capacity_policies " +
      "WHERE tenant_id=$1 AND service_code='partner_sandbox_poll'",
      [tenantId]
    );
    assert.equal(Number(consumedAdmissionToken.rows[0].admission_tokens), 0);

    await releasePartnerPollJob(app, workerContext, {
      jobId: rateLimitedJob.id,
      leaseToken: rateLimitedJob.leaseToken,
      leaseGeneration: rateLimitedJob.leaseGeneration,
      errorCode: "WORKER_SHUTDOWN",
      correlationId: randomUUID()
    });

    const blockedByAdmissionRate = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 10, leaseSeconds: 60
    });
    assert.equal(blockedByAdmissionRate.claimed.length, 0);
    assert.equal(blockedByAdmissionRate.capacity.activeTenant, 0);
    assert.equal(blockedByAdmissionRate.capacity.availableTenant, 8);
    assert.equal(blockedByAdmissionRate.capacity.availableFacility, 4);
    assert.equal(blockedByAdmissionRate.capacity.availableJobAdmissions, 0);

    // Direct SQL cannot bypass the admission budget by manufacturing a job lease
    // and reservation outside claimDuePartnerPollJobs.
    await assert.rejects(
      () => withAuthorizedTransaction(app, workerContext, async client => {
        const reservationId = randomUUID();
        const leaseToken = randomUUID();
        const changed = await client.query(
          `UPDATE integration.partner_poll_jobs
              SET status='leased', attempt_count=attempt_count+1,
                  lease_generation=lease_generation+1, lease_token=$4,
                  lease_owner_issuer=$5, lease_owner_subject=$6,
                  lease_until=now()+($7::text||' seconds')::interval,
                  capacity_reservation_id=$8,
                  record_version=record_version+1, updated_at=now()
            WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND status='pending'`,
          [
            tenantId, facilityId, rateLimitedJob.id, leaseToken,
            workerContext.actorIssuer, workerContext.actorSubject, 60, reservationId
          ]
        );
        assert.equal(changed.rowCount, 1);
        await client.query(
          `INSERT INTO integration.partner_worker_capacity_leases (
             tenant_id, service_code, reservation_id, facility_id, lease_until
           )
           SELECT job.tenant_id, 'partner_sandbox_poll', job.capacity_reservation_id,
                  job.facility_id, job.lease_until
             FROM integration.partner_poll_jobs job
            WHERE job.tenant_id=$1 AND job.facility_id=$2 AND job.id=$3
              AND job.status='leased' AND job.capacity_reservation_id=$4
              AND job.lease_token=$5`,
          [tenantId, facilityId, rateLimitedJob.id, reservationId, leaseToken]
        );
      }),
      error => error.code === "53300"
    );

    const visible = await withReaderCheck(app, readerContext);
    assert.equal(visible.connectors, 1);
    assert.equal(visible.observations, 1);
    assert.equal(visible.capacityPolicies, 0);
    assert.equal(visible.capacityLeases, 0);
  } finally {
    await admin.query("DELETE FROM audit.access_events WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_worker_capacity_leases WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_worker_capacity_policies WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_poll_job_transitions WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_shadow_observations WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_connector_cursors WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_poll_jobs WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_connector_targets WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM integration.partner_connectors WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM identity.role_permission_grants WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM identity.role_bindings WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM identity.facility_memberships WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM identity.tenant_memberships WHERE tenant_id=$1", [tenantId]);
    await admin.query("DELETE FROM organization.facilities WHERE tenant_id=$1", [tenantId]);
    await admin.query(
      "DELETE FROM identity.principals WHERE issuer=$1 AND subject = ANY($2::text[])",
      [issuer, [maker, approver, worker]]
    );
    await admin.query("DELETE FROM organization.tenants WHERE id=$1", [tenantId]);
    await app.end();
    await admin.end();
  }
});

async function withReaderCheck(pool, context) {
  const { withAuthorizedTransaction } = await import("../../src/infrastructure/postgres/transaction.js");
  return withAuthorizedTransaction(pool, context, async client => {
    const connectors = await client.query("SELECT count(*)::integer AS count FROM integration.partner_connectors");
    const observations = await client.query("SELECT count(*)::integer AS count FROM integration.partner_shadow_observations");
    const capacityPolicies = await client.query("SELECT count(*)::integer AS count FROM integration.partner_worker_capacity_policies");
    const capacityLeases = await client.query("SELECT count(*)::integer AS count FROM integration.partner_worker_capacity_leases");
    return {
      connectors: connectors.rows[0].count,
      observations: observations.rows[0].count,
      capacityPolicies: capacityPolicies.rows[0].count,
      capacityLeases: capacityLeases.rows[0].count
    };
  });
}
