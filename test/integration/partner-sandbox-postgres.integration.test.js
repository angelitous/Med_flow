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
  configurePartnerWorkerCapacity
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
  const facilityIdTwo = randomUUID();
  const issuer = "https://partner-sandbox.medflow.test/";
  const maker = "partner-manager-" + randomUUID();
  const capacityAdmin = "institution-capacity-admin-" + randomUUID();
  const approver = "partner-approver-" + randomUUID();
  const worker = "partner-worker-" + randomUUID();
  const makerTwo = "partner-manager-two-" + randomUUID();
  const approverTwo = "partner-approver-two-" + randomUUID();
  const workerTwo = "partner-worker-two-" + randomUUID();
  const policyVersion = "partner-sandbox-policy-v1";
  const managerRole = "partner_sandbox_manager";
  const capacityRole = "institution_capacity_manager";
  const workerRole = "partner_sandbox_worker";

  const tokenFor = subject => ({
    issuer,
    subject,
    tokenJti: randomUUID(),
    clientId: "medflow-partner-sandbox-test",
    expiresAt: Math.floor(Date.now() / 1000) + 600
  });

  async function addIdentity(subject, roleCode, permissions, scopedFacilityId = facilityId) {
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
      [tenantId, scopedFacilityId, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1,$2,$3,$4,$5)",
      [tenantId, scopedFacilityId, issuer, subject, roleCode]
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
    "integration.partner.sandbox.manage"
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
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1,$2,'partner-facility-two','Synthetic partner sandbox facility two')",
      [tenantId, facilityIdTwo]
    );
    await addIdentity(approver, managerRole, managerPermissions);
    await addIdentity(maker, managerRole, managerPermissions);
    await addIdentity(capacityAdmin, capacityRole, ["integration.partner.worker.capacity.manage"]);
    await addIdentity(worker, workerRole, ["integration.partner.sandbox.process"]);
    await addIdentity(approverTwo, managerRole, managerPermissions, facilityIdTwo);
    await addIdentity(makerTwo, managerRole, managerPermissions, facilityIdTwo);
    await addIdentity(workerTwo, workerRole, ["integration.partner.sandbox.process"], facilityIdTwo);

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
    const capacityManagerContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(capacityAdmin), tenantId, facilityId,
      purposeCode: "operations", permissionCode: "integration.partner.worker.capacity.manage"
    });
    const readerContext = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(maker), tenantId, facilityId,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.read"
    });
    const managerContextTwo = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(makerTwo), tenantId, facilityId: facilityIdTwo,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.manage"
    });
    const approverContextTwo = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(approverTwo), tenantId, facilityId: facilityIdTwo,
      purposeCode: "operations", permissionCode: "integration.partner.sandbox.manage"
    });
    const workerContextTwo = await resolveAuthorizationContext({
      pool: app, verifiedToken: tokenFor(workerTwo), tenantId, facilityId: facilityIdTwo,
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

    const connectorTwo = {
      ...connectorTemplate,
      connectorId: randomUUID(),
      tenantId,
      facilityId: facilityIdTwo
    };
    const registeredTwo = await registerPartnerSandboxConnector(app, managerContextTwo, {
      connector: connectorTwo, profile, correlationId: randomUUID()
    });
    await approvePartnerSandboxConnector(app, approverContextTwo, registeredTwo.id, {
      correlationId: randomUUID()
    });
    await activatePartnerSandboxConnector(app, approverContextTwo, registeredTwo.id, {
      correlationId: randomUUID()
    });
    const digestTwo = "c".repeat(64);
    const targetTwo = await addPartnerSandboxTarget(app, managerContextTwo, registeredTwo.id, {
      sourceReferenceDigest: digestTwo,
      protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:synthetic-target-0003",
      correlationId: randomUUID()
    });
    assert.equal(targetTwo.job.status, "pending");

    const capacityConfigured = await configurePartnerWorkerCapacity(app, capacityManagerContext, {
      maxConcurrent: 1,
      maxRequestsPerMinute: 1,
      correlationId: randomUUID()
    });
    assert.equal(capacityConfigured.max_concurrent, 1);
    assert.equal(capacityConfigured.max_requests_per_minute, 1);
    await assert.rejects(
      () => configurePartnerWorkerCapacity(app, managerContext, {
        maxConcurrent: 8, maxRequestsPerMinute: 600, correlationId: randomUUID()
      }),
      error => error.code === "AUTHORIZATION_DENIED"
    );
    await assert.rejects(
      () => configurePartnerWorkerCapacity(app, workerContext, {
        maxConcurrent: 8, maxRequestsPerMinute: 600, correlationId: randomUUID()
      }),
      error => error.code === "AUTHORIZATION_DENIED"
    );

    const digest = "a".repeat(64);
    const target = await addPartnerSandboxTarget(app, managerContext, registered.id, {
      sourceReferenceDigest: digest,
      protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:synthetic-target-0001",
      correlationId: randomUUID()
    });
    assert.equal(target.alreadyExists, false);
    assert.equal(target.job.status, "pending");
    const secondDigest = "b".repeat(64);
    const secondTarget = await addPartnerSandboxTarget(app, managerContext, registered.id, {
      sourceReferenceDigest: secondDigest,
      protectedReferenceRef: "urn:medflow:protected-reference:partner-resource:synthetic-target-0002",
      correlationId: randomUUID()
    });
    assert.equal(secondTarget.job.status, "pending");

    await assert.rejects(
      () => claimDuePartnerPollJobs(app, managerContext, { limit: 1 }),
      error => error.code === "AUTHORIZATION_DENIED"
    );

    // Two independent worker transactions race for two due jobs. The shared
    // policy-row lock must admit only one globally, despite both replicas asking.
    const facilityOneRows = await withReaderCheck(app, workerContext);
    const facilityTwoRows = await withReaderCheck(app, workerContextTwo);
    assert.equal(facilityOneRows.connectors, 1);
    assert.equal(facilityTwoRows.connectors, 1);

    const competingClaims = await Promise.all([
      claimDuePartnerPollJobs(app, workerContext, { limit: 5, leaseSeconds: 60, correlationId: randomUUID() }),
      claimDuePartnerPollJobs(app, workerContextTwo, { limit: 5, leaseSeconds: 60, correlationId: randomUUID() })
    ]);
    const winners = competingClaims.flatMap(result => result.claimed);
    assert.equal(winners.length, 1);
    assert.equal(competingClaims.reduce((sum, result) => sum + result.capacity.availableConcurrency, 0), 1);
    const winnerFromFacilityOne = competingClaims[0].claimed.length > 0;
    const winnerContext = winnerFromFacilityOne ? workerContext : workerContextTwo;
    const bypassContext = winnerFromFacilityOne ? workerContextTwo : workerContext;
    const bypassJobId = winnerFromFacilityOne ? targetTwo.job.id : target.job.id;

    const activeReservations = await admin.query(
      "SELECT count(*)::integer AS active FROM integration.partner_worker_capacity_leases " +
      "WHERE tenant_id=$1 AND service_code='partner_fhir_poll' AND lease_until > clock_timestamp()",
      [tenantId]
    );
    assert.equal(activeReservations.rows[0].active, 1);

    // Even a direct SQL lease transition cannot skip repository admission:
    // the AFTER UPDATE trigger must reserve capacity or roll the whole update back.
    await assert.rejects(
      () => withAuthorizedTransaction(app, bypassContext, async client => client.query(
        `UPDATE integration.partner_poll_jobs
            SET status='leased', attempt_count=attempt_count+1,
                lease_generation=lease_generation+1, lease_token=$4,
                lease_owner_issuer=$5, lease_owner_subject=$6,
                lease_until=clock_timestamp()+interval '60 seconds',
                record_version=record_version+1
          WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND status='pending'
          RETURNING id`,
        [
          tenantId, bypassContext.facilityId, bypassJobId, randomUUID(),
          bypassContext.actorIssuer, bypassContext.actorSubject
        ]
      )),
      error => error.code === "55000"
    );

    await releasePartnerPollJob(app, winnerContext, {
      jobId: winners[0].id,
      leaseToken: winners[0].leaseToken,
      leaseGeneration: winners[0].leaseGeneration,
      correlationId: randomUUID()
    });

    // A one-request-per-minute policy remains enforced after the job lease is
    // released; capacity recovery cannot bypass the shared rate bucket.
    const rateLimited = await claimDuePartnerPollJobs(app, workerContext, {
      limit: 5, leaseSeconds: 60, correlationId: randomUUID()
    });
    assert.equal(rateLimited.claimed.length, 0);
    assert.equal(rateLimited.capacity.availableRateTokens < 1, true);

    await configurePartnerWorkerCapacity(app, capacityManagerContext, {
      maxConcurrent: 1, maxRequestsPerMinute: 60, correlationId: randomUUID()
    });

    const allowedTargets = new Map([
      [digest, target.protected_reference_ref],
      [secondDigest, secondTarget.protected_reference_ref]
    ]);
    const result = await runPartnerSandboxBatch(app, workerContext, {
      resourceReferenceStore: {
        async resolve(input) {
          assert.equal(input.tenantId, tenantId);
          assert.equal(input.facilityId, facilityId);
          assert.equal(input.connectorId, registered.id);
          assert.equal(allowedTargets.has(input.sourceReferenceDigest), true);
          assert.equal(input.protectedReferenceRef, allowedTargets.get(input.sourceReferenceDigest));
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
    assert.equal(result.scheduled, 1);
    assert.equal(result.workerErrors, 0);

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

    await admin.query(
      "UPDATE integration.partner_poll_jobs SET next_attempt_at=now() " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [tenantId, facilityId, secondTarget.job.id]
    );

    const firstLeaseBatch = await claimDuePartnerPollJobs(app, workerContext, { limit: 1, leaseSeconds: 60 });
    assert.equal(firstLeaseBatch.claimed.length, 1);
    const firstLease = firstLeaseBatch.claimed[0];
    assert.equal(firstLease.sourceReferenceDigest, secondDigest);
    const released = await releasePartnerPollJob(app, workerContext, {
      jobId: firstLease.id,
      leaseToken: firstLease.leaseToken,
      leaseGeneration: firstLease.leaseGeneration,
      errorCode: "WORKER_SHUTDOWN",
      correlationId: randomUUID()
    });
    assert.equal(released.status, "pending");
    assert.equal(released.attemptCount, 0);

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
    await admin.query(
      "UPDATE integration.partner_worker_capacity_leases SET lease_until=now()-interval '1 second' " +
      "WHERE tenant_id=$1 AND service_code='partner_fhir_poll' AND lease_token=$2 AND lease_generation=$3",
      [tenantId, afterRelease.leaseToken, afterRelease.leaseGeneration]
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
    const completed = await completePartnerPollJob(app, workerContext, {
      jobId: reclaimed.id,
      leaseToken: reclaimed.leaseToken,
      leaseGeneration: reclaimed.leaseGeneration,
      pollIntervalSeconds: 300,
      correlationId: randomUUID()
    });
    assert.equal(completed.status, "pending");

    const visible = await withReaderCheck(app, readerContext);
    assert.equal(visible.connectors, 1);
    assert.equal(visible.observations, 1);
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
      [issuer, [maker, approver, worker, makerTwo, approverTwo, workerTwo, capacityAdmin]]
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
    return { connectors: connectors.rows[0].count, observations: observations.rows[0].count };
  });
}
