import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { Pool } from "pg";
import {
  createPostgresPool,
  createOutboxRelayPool,
  createInboxConsumerPool
} from "../../src/infrastructure/postgres/pool.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { createPatient, createEncounter } from "../../src/patient-administration/repository.js";
import { createWorkforceAssignment, approveWorkforceAssignment, suspendWorkforceAssignment, listWorkforceAssignments } from "../../src/workforce/repository.js";
import { getWorkforceOperationalProjection } from "../../src/workforce/projection-repository.js";
import { consumeWorkforceAssignmentEvent, WORKFORCE_PROJECTION_CONSUMER_ID } from "../../src/workforce/event-consumer.js";
import { createDomainEvent, sha256Canonical } from "../../src/integration/domain-events.js";
import { runOutboxBatch } from "../../src/integration/outbox-relay.js";
import { processInboxEvent } from "../../src/integration/inbox-consumer.js";
import { normalizeHl7AdtA03 } from "../../src/integration/partner-adapters/hl7v2-adt.js";
import { buildPartnerCloudEvent } from "../../src/integration/partner-adapters/partner-event.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const appUrl = process.env.MEDFLOW_DATABASE_URL;
const relayUrl = process.env.MEDFLOW_RELAY_DATABASE_URL;
const consumerUrl = process.env.MEDFLOW_CONSUMER_DATABASE_URL;
const partnerProfile = JSON.parse(await readFile(new URL("../../contracts/partners/synthetic-his/v1/partner-profile.json", import.meta.url), "utf8"));
const partnerHl7Fixture = await readFile(new URL("../../simulation/interop/fixtures/adt-a03-v251.hl7", import.meta.url), "utf8");

test("durable outbox/inbox preserves atomic writes, at-least-once delivery, ordering and consumer deduplication", {
  skip: !adminUrl || !appUrl || !relayUrl || !consumerUrl
    ? "requires disposable PostgreSQL admin, application, relay and consumer URLs"
    : false
}, async () => {
  const admin = new Pool({ connectionString: adminUrl, max: 2, application_name: "medflow-outbox-test-admin" });
  const app = createPostgresPool({ ...process.env, MEDFLOW_DATABASE_URL: appUrl });
  const relay = createOutboxRelayPool({ ...process.env, MEDFLOW_RELAY_DATABASE_URL: relayUrl });
  const consumer = createInboxConsumerPool({ ...process.env, MEDFLOW_CONSUMER_DATABASE_URL: consumerUrl });

  const tenantId = randomUUID();
  const facilityId = randomUUID();
  const issuer = "https://issuer.medflow.test/";
  const subject = "outbox-test-" + randomUUID();
  const token = Object.freeze({
    issuer, subject, tokenJti: randomUUID(), clientId: "medflow-outbox-test",
    expiresAt: Math.floor(Date.now() / 1000) + 300
  });
  const approverSubject = "outbox-approver-" + randomUUID();
  const approverToken = Object.freeze({
    issuer, subject: approverSubject, tokenJti: randomUUID(),
    clientId: "medflow-outbox-approver-test", expiresAt: Math.floor(Date.now() / 1000) + 300
  });
  const effectTable = "integration.test_consumer_effects_" + randomUUID().replaceAll("-", "");
  let effectTableCreated = false;

  try {
    await admin.query(
      "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, $3)",
      [tenantId, "outbox-" + tenantId.slice(0, 8), "Synthetic outbox test institution"]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1, $2, 'outbox-facility', 'Synthetic outbox facility')",
      [tenantId, facilityId]
    );
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Synthetic outbox actor')",
      [issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantId, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantId, facilityId, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'outbox_clinician')",
      [tenantId, facilityId, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Synthetic Workforce Approver')",
      [issuer, approverSubject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantId, issuer, approverSubject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantId, facilityId, issuer, approverSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'outbox_approver')",
      [tenantId, facilityId, issuer, approverSubject]
    );
    const serviceId = randomUUID();
    const workforceAssignmentId = randomUUID();
    await admin.query(
      `INSERT INTO organization.hospital_services (
         tenant_id,facility_id,id,service_code,name,service_type,status,
         created_by_issuer,created_by_subject,
         approved_by_issuer,approved_by_subject,approved_at,
         activated_by_issuer,activated_by_subject,activated_at
       ) VALUES ($1,$2,$3,'OUTBOX_MED','Outbox Test Medicine','clinical','active',$4,$5,$4,$5,now(),$4,$5,now())`,
      [tenantId,facilityId,serviceId,issuer,subject]
    );
    await admin.query(
      `INSERT INTO identity.workforce_assignments (
         tenant_id,facility_id,id,issuer,subject,service_id,workforce_role_code,
         authorization_role_code,status,valid_from,created_by_issuer,created_by_subject,
         approved_by_issuer,approved_by_subject,approved_at
       ) VALUES ($1,$2,$3,$4,$5,$6,'attending_physician','outbox_clinician','active',
         now()-interval '1 hour',$4,$5,$4,$5,now())`,
      [tenantId,facilityId,workforceAssignmentId,issuer,subject,serviceId]
    );
    for (const permissionCode of ["patient.create", "patient.care_team.initial_intake", "encounter.create"]) {
      await admin.query(
        "INSERT INTO identity.role_permission_grants (" +
        "tenant_id, role_code, permission_code, purpose_code, policy_version, " +
        "approved_by_issuer, approved_by_subject, approved_at" +
        ") VALUES ($1, 'outbox_clinician', $2, 'treatment', 'outbox-test-policy-v1', $3, $4, now())",
        [tenantId, permissionCode, issuer, subject]
      );
    }
    for (const permissionCode of ["workforce.assignment.create","workforce.assignment.read"]) {
      await admin.query(
        "INSERT INTO identity.role_permission_grants (tenant_id,role_code,permission_code,purpose_code,policy_version,approved_by_issuer,approved_by_subject,approved_at) " +
        "VALUES ($1,'outbox_clinician',$2,'operations','outbox-test-policy-v1',$3,$4,now())",
        [tenantId,permissionCode,issuer,subject]
      );
    }
    for (const permissionCode of ["workforce.assignment.approve","workforce.assignment.suspend","workforce.assignment.read"]) {
      await admin.query(
        "INSERT INTO identity.role_permission_grants (tenant_id,role_code,permission_code,purpose_code,policy_version,approved_by_issuer,approved_by_subject,approved_at) " +
        "VALUES ($1,'outbox_approver',$2,'operations','outbox-test-policy-v1',$3,$4,now())",
        [tenantId,permissionCode,issuer,subject]
      );
    }

    const resolve = permissionCode => resolveAuthorizationContext({
      pool: app, verifiedToken: token, tenantId, facilityId,
      purposeCode: "treatment", permissionCode, serviceId
    });
    const resolveWorkforce = (permissionCode, verifiedToken = token, scopedServiceId = serviceId) => resolveAuthorizationContext({
      pool: app, verifiedToken, tenantId, facilityId,
      purposeCode: "operations", permissionCode, serviceId: scopedServiceId
    });
    const patientContext = await resolve("patient.create");
    const encounterContext = await resolve("encounter.create");
    const workforceContext = await resolveWorkforce("workforce.assignment.create");
    const workforceApproveContext = await resolveWorkforce("workforce.assignment.approve", approverToken, null);
    const workforceSuspendContext = await resolveWorkforce("workforce.assignment.suspend", approverToken, null);
    const workforceReadContext = await resolveWorkforce("workforce.assignment.read", token, serviceId);

    const patientIdempotencyKey = randomUUID();
    const [patient, patientRetry] = await Promise.all([
      createPatient(app, patientContext, {
        idempotencyKey: patientIdempotencyKey,
        correlationId: randomUUID()
      }),
      createPatient(app, patientContext, {
        idempotencyKey: patientIdempotencyKey,
        correlationId: randomUUID()
      })
    ]);
    assert.equal(patientRetry.id, patient.id);
    assert.equal(patientRetry.event_id, patient.event_id);
    assert.deepEqual([patient.replayed, patientRetry.replayed].sort(), [false, true]);

    const secondPatient = await createPatient(app, patientContext, {
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const encounter = await createEncounter(app, encounterContext, {
      patientId: patient.id,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });

    assert.ok(patient.event_id);
    assert.ok(secondPatient.event_id);
    assert.ok(encounter.event_id);

    const versionTwoEvent = createDomainEvent({
      tenantId,
      facilityId,
      actorIssuer: issuer,
      actorSubject: subject
    }, {
      aggregateType: "patient",
      aggregateId: patient.id,
      aggregateVersion: 2,
      eventType: "com.medflow.patient-administration.patient-updated.v1",
      correlationId: randomUUID()
    });
    await admin.query(
      "INSERT INTO integration.outbox_events (" +
      "id, tenant_id, facility_id, aggregate_type, aggregate_id, aggregate_version, " +
      "event_type, envelope, envelope_sha256" +
      ") VALUES ($1, $2, $3, 'patient', $4, 2, $5, $6::jsonb, $7)",
      [
        versionTwoEvent.id, tenantId, facilityId, patient.id, versionTwoEvent.type,
        JSON.stringify(versionTwoEvent), sha256Canonical(versionTwoEvent)
      ]
    );

    const eventRows = await admin.query(
      "SELECT id, envelope, envelope_sha256, status FROM integration.outbox_events " +
      "WHERE tenant_id = $1 ORDER BY created_at, id",
      [tenantId]
    );
    assert.equal(eventRows.rowCount, 4);

    const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
    addFormats(ajv);
    const eventSchema = JSON.parse(await readFile(
      new URL("../../contracts/v2/event-envelope.schema.json", import.meta.url), "utf8"
    ));
    const validateEvent = ajv.compile(eventSchema);
    for (const row of eventRows.rows) {
      assert.equal(validateEvent(row.envelope), true, JSON.stringify(validateEvent.errors));
      assert.equal(row.envelope.classification, "operational");
      assert.equal(row.envelope.data.payload_ref.includes(patient.display_reference), false);
      assert.equal(JSON.stringify(row.envelope).includes(subject), false);
    }

    let simulatedAckLoss = true;
    const delivered = [];
    const firstDispatch = await runOutboxBatch(relay, {
      workerId: "outbox-test-relay-1",
      tenantId,
      batchSize: 10,
      maxAttempts: 3,
      baseBackoffMs: 0,
      maxBackoffMs: 0,
      publish: async event => {
        delivered.push(event);
        if (event.id === patient.event_id && simulatedAckLoss) {
          simulatedAckLoss = false;
          throw Object.assign(new Error("simulated broker acknowledgement loss"), { code: "ACK_LOST" });
        }
      }
    });
    assert.deepEqual(firstDispatch, {
      claimed: 3, published: 2, retryable: 1, deadLettered: 0, rejected: 0
    });

    const retryDispatch = await runOutboxBatch(relay, {
      workerId: "outbox-test-relay-2",
      tenantId,
      batchSize: 10,
      maxAttempts: 3,
      baseBackoffMs: 0,
      maxBackoffMs: 0,
      publish: async event => { delivered.push(event); }
    });
    assert.equal(retryDispatch.claimed, 1);
    assert.equal(retryDispatch.published, 1);
    assert.equal(delivered.filter(event => event.id === patient.event_id).length, 2);

    const orderedDispatch = await runOutboxBatch(relay, {
      workerId: "outbox-test-relay-ordered",
      tenantId,
      batchSize: 10,
      publish: async event => { delivered.push(event); }
    });
    assert.equal(orderedDispatch.claimed, 1);
    assert.equal(orderedDispatch.published, 1);
    assert.equal(delivered.filter(event => event.id === versionTwoEvent.id).length, 1);

    const allPublished = await admin.query(
      "SELECT count(*)::int AS count FROM integration.outbox_events WHERE tenant_id = $1 AND status = 'published'",
      [tenantId]
    );
    assert.equal(allPublished.rows[0].count, 4);

    const deadLetterPatient = await createPatient(app, patientContext, {
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    const deadLetterRun = await runOutboxBatch(relay, {
      workerId: "outbox-test-deadletter",
      tenantId,
      batchSize: 10,
      maxAttempts: 8,
      baseBackoffMs: 0,
      maxBackoffMs: 0,
      publish: async () => {
        throw Object.assign(new Error("simulated permanent delivery failure"), {
          code: "UPSTREAM_REJECTED", permanent: true
        });
      }
    });
    assert.equal(deadLetterRun.claimed, 1);
    assert.equal(deadLetterRun.deadLettered, 1);
    const deadLetterRow = await admin.query(
      "SELECT status, attempt_count, last_error_code FROM integration.outbox_events WHERE id = $1",
      [deadLetterPatient.event_id]
    );
    assert.deepEqual(deadLetterRow.rows[0], {
      status: "dead_lettered",
      attempt_count: 1,
      last_error_code: "UPSTREAM_REJECTED"
    });

    await admin.query(
      "CREATE TABLE " + effectTable +
      " (tenant_id uuid NOT NULL, event_id text NOT NULL, aggregate_id uuid NOT NULL, PRIMARY KEY (tenant_id, event_id))"
    );
    effectTableCreated = true;
    await admin.query("ALTER TABLE " + effectTable + " ENABLE ROW LEVEL SECURITY");
    await admin.query("ALTER TABLE " + effectTable + " FORCE ROW LEVEL SECURITY");
    await admin.query(
      "CREATE POLICY test_consumer_scope ON " + effectTable +
      " FOR INSERT TO medflow_consumer " +
      "WITH CHECK (tenant_id = NULLIF(current_setting('medflow.tenant_id', true), '')::uuid)"
    );
    await admin.query("GRANT INSERT ON " + effectTable + " TO medflow_consumer");

    const applyEffect = async (client, event) => {
      await client.query(
        "INSERT INTO " + effectTable + " (tenant_id, event_id, aggregate_id) VALUES ($1, $2, $3)",
        [event.tenantid, event.id, event.aggregateid]
      );
    };
    const authorizeLocalEvent = async (_client, event) =>
      event.source === "urn:medflow:core:patient-administration" &&
      [
        "com.medflow.patient-administration.patient-registered.v1",
        "com.medflow.patient-administration.encounter-registered.v1"
      ].includes(event.type);

    const patientEvent = eventRows.rows.find(row => row.id === patient.event_id).envelope;
    await assert.rejects(
      processInboxEvent(consumer, {
        consumerId: "unauthorized-projection-v1",
        event: patientEvent,
        authorizeEvent: async () => false,
        applyEffect
      }),
      error => error.code === "EVENT_AUTHORIZATION_DENIED" && error.status === 403
    );
    const deniedReceipt = await admin.query(
      "SELECT count(*)::int AS count FROM integration.inbox_messages " +
      "WHERE consumer_id = 'unauthorized-projection-v1' AND source = $1 AND event_id = $2",
      [patientEvent.source, patientEvent.id]
    );
    assert.equal(deniedReceipt.rows[0].count, 0);

    const firstConsume = await processInboxEvent(consumer, {
      consumerId: "patient-projection-v1",
      event: patientEvent,
      authorizeEvent: authorizeLocalEvent,
      applyEffect
    });
    assert.equal(firstConsume.status, "processed");
    const duplicateConsume = await processInboxEvent(consumer, {
      consumerId: "patient-projection-v1",
      event: patientEvent,
      authorizeEvent: authorizeLocalEvent,
      applyEffect
    });
    assert.equal(duplicateConsume.status, "duplicate_suppressed");
    const effectsAfterDuplicate = await admin.query(
      "SELECT count(*)::int AS count FROM " + effectTable + " WHERE event_id = $1",
      [patientEvent.id]
    );
    assert.equal(effectsAfterDuplicate.rows[0].count, 1);

    const changedSameId = {
      ...patientEvent,
      data: { ...patientEvent.data, payload_ref: patientEvent.data.payload_ref + ":tampered" }
    };
    await assert.rejects(
      processInboxEvent(consumer, {
        consumerId: "patient-projection-v1",
        event: changedSameId,
        authorizeEvent: authorizeLocalEvent,
        applyEffect
      }),
      error => error.code === "EVENT_ID_PAYLOAD_CONFLICT" && error.status === 409
    );

    const secondPatientEvent = eventRows.rows.find(row => row.id === secondPatient.event_id).envelope;
    await assert.rejects(
      processInboxEvent(consumer, {
        consumerId: "patient-projection-v1",
        event: secondPatientEvent,
        authorizeEvent: authorizeLocalEvent,
        applyEffect: async (client, event) => {
          await applyEffect(client, event);
          throw new Error("simulated consumer crash before commit");
        }
      }),
      /simulated consumer crash/
    );
    const afterRollback = await admin.query(
      "SELECT " +
      "(SELECT count(*) FROM integration.inbox_messages WHERE consumer_id = 'patient-projection-v1' AND source = $1 AND event_id = $2)::int AS inbox_count, " +
      "(SELECT count(*) FROM " + effectTable + " WHERE event_id = $2)::int AS effect_count",
      [secondPatientEvent.source, secondPatientEvent.id]
    );
    assert.equal(afterRollback.rows[0].inbox_count, 0);
    assert.equal(afterRollback.rows[0].effect_count, 0);

    const secondConsume = await processInboxEvent(consumer, {
      consumerId: "patient-projection-v1",
      event: secondPatientEvent,
      authorizeEvent: authorizeLocalEvent,
      applyEffect
    });
    assert.equal(secondConsume.status, "processed");

    const versionGap = await processInboxEvent(consumer, {
      consumerId: "patient-projection-v1",
      event: { ...secondPatientEvent, id: randomUUID(), aggregateversion: 3 },
      authorizeEvent: authorizeLocalEvent,
      applyEffect
    });
    assert.equal(versionGap.status, "deferred_version_gap");
    assert.equal(versionGap.effectApplied, false);

    const stale = await processInboxEvent(consumer, {
      consumerId: "patient-projection-v1",
      event: { ...secondPatientEvent, id: randomUUID() },
      authorizeEvent: authorizeLocalEvent,
      applyEffect
    });
    assert.equal(stale.status, "stale_event_rejected");

    const partnerCandidate = await normalizeHl7AdtA03(partnerHl7Fixture, {
      profile: partnerProfile,
      resolveEncounter: async input => {
        assert.equal(input.partnerId, "synthetic-his");
        return { aggregateId: encounter.id };
      },
      resolveLocation: async () => ({ locationId: null })
    });
    const partnerEvent = buildPartnerCloudEvent(partnerCandidate, {
      profile: partnerProfile,
      tenantId,
      facilityId,
      aggregateVersion: 1,
      correlationId: randomUUID(),
      recordedAt: new Date().toISOString(),
      payloadRef: "urn:medflow:protected-payload:" + randomUUID()
    });
    const authorizePartnerEvent = async (_client, event) =>
      event.source === "urn:medflow:partner:synthetic-his" &&
      event.type === "com.medflow.patient-administration.encounter-discharge-candidate-received.v1";
    const partnerConsume = await processInboxEvent(consumer, {
      consumerId: "partner-adt-projection-v1",
      event: partnerEvent,
      authorizeEvent: authorizePartnerEvent,
      applyEffect
    });
    assert.equal(partnerConsume.status, "processed");
    const partnerDuplicate = await processInboxEvent(consumer, {
      consumerId: "partner-adt-projection-v1",
      event: partnerEvent,
      authorizeEvent: authorizePartnerEvent,
      applyEffect
    });
    assert.equal(partnerDuplicate.status, "duplicate_suppressed");
    const tamperedPartnerEvent = {
      ...partnerEvent,
      data: { ...partnerEvent.data, sha256: "0".repeat(64) }
    };
    await assert.rejects(
      processInboxEvent(consumer, {
        consumerId: "partner-adt-projection-v1",
        event: tamperedPartnerEvent,
        authorizeEvent: authorizePartnerEvent,
        applyEffect
      }),
      error => error.code === "EVENT_ID_PAYLOAD_CONFLICT" && error.status === 409
    );
    const partnerGap = await processInboxEvent(consumer, {
      consumerId: "partner-adt-projection-v1",
      event: { ...partnerEvent, id: partnerEvent.id + ":v3", aggregateversion: 3 },
      authorizeEvent: authorizePartnerEvent,
      applyEffect
    });
    assert.equal(partnerGap.status, "deferred_version_gap");
    const partnerStale = await processInboxEvent(consumer, {
      consumerId: "partner-adt-projection-v1",
      event: { ...partnerEvent, id: partnerEvent.id + ":stale" },
      authorizeEvent: authorizePartnerEvent,
      applyEffect
    });
    assert.equal(partnerStale.status, "stale_event_rejected");
    const partnerEffects = await admin.query("SELECT count(*)::int AS count FROM " + effectTable + " WHERE event_id = $1", [partnerEvent.id]);
    assert.equal(partnerEffects.rows[0].count, 1);

    const finalEffects = await admin.query("SELECT count(*)::int AS count FROM " + effectTable);
    assert.equal(finalEffects.rows[0].count, 3);

    const workforceCommand = {
      issuer, subject, serviceId,
      displayName: "Synthetic Workforce Outbox Member",
      workforceRoleCode: "attending_physician", authorizationRoleCode: "outbox_clinician",
      jobTitle: "Attending physician", validFrom: new Date(Date.now() - 60000).toISOString(),
      validUntil: null, supervisorIssuer: null, supervisorSubject: null,
      credentialRefs: [], sourceCode: "manual"
    };
    const workforceIdempotencyKey = randomUUID();
    const workforceAssignment = await createWorkforceAssignment(app, workforceContext, workforceCommand, {
      idempotencyKey: workforceIdempotencyKey, correlationId: randomUUID()
    });
    const workforceReplay = await createWorkforceAssignment(app, workforceContext, workforceCommand, {
      idempotencyKey: workforceIdempotencyKey, correlationId: randomUUID()
    });
    assert.equal(workforceAssignment.replayed, false);
    assert.equal(workforceReplay.replayed, true);
    assert.equal(workforceReplay.id, workforceAssignment.id);
    assert.equal(workforceReplay.event_id, workforceAssignment.event_id);
    assert.equal(workforceAssignment.status, "pending_approval");
    const workforceReadRowsAfterCreate = await listWorkforceAssignments(app, workforceReadContext, {limit:20});
    const visiblePendingAssignment = workforceReadRowsAfterCreate.find(row => row.id === workforceAssignment.id);
    assert.ok(visiblePendingAssignment, "service-scoped workforce reader must see the newly created assignment");
    assert.equal(visiblePendingAssignment.status, "pending_approval");

    const workforceOutboxResult = await admin.query(
      "SELECT aggregate_type,aggregate_id,aggregate_version,event_type,envelope,envelope_sha256,status " +
      "FROM integration.outbox_events WHERE id=$1", [workforceAssignment.event_id]
    );
    assert.equal(workforceOutboxResult.rowCount, 1);
    const workforceOutbox = workforceOutboxResult.rows[0];
    assert.equal(workforceOutbox.aggregate_type, "workforce_assignment");
    assert.equal(workforceOutbox.aggregate_id, workforceAssignment.id);
    assert.equal(workforceOutbox.aggregate_version, 1);
    assert.equal(workforceOutbox.event_type, "com.medflow.workforce.assignment-created.v1");
    assert.equal(workforceOutbox.status, "pending");
    assert.equal(workforceOutbox.envelope.source, "urn:medflow:core:workforce");
    assert.equal(workforceOutbox.envelope.classification, "operational");
    assert.equal(validateEvent(workforceOutbox.envelope), true, JSON.stringify(validateEvent.errors));
    assert.equal(sha256Canonical(workforceOutbox.envelope), workforceOutbox.envelope_sha256);
    assert.equal(JSON.stringify(workforceOutbox.envelope).includes(subject), false);
    assert.equal(JSON.stringify(workforceOutbox.envelope).includes(workforceCommand.displayName), false);

    assert.equal(workforceOutbox.envelope.data.workforce_assignment.status, "pending_approval");
    assert.equal(workforceOutbox.envelope.data.workforce_assignment.service_id, serviceId);
    assert.equal(JSON.stringify(workforceOutbox.envelope).includes(issuer), false);
    assert.equal(JSON.stringify(workforceOutbox.envelope).includes(workforceCommand.displayName), false);

    await assert.rejects(
      () => approveWorkforceAssignment(app, workforceApproveContext, {
        assignmentId: workforceAssignment.id, expectedVersion: 2,
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      error => error.code === "VERSION_CONFLICT"
    );
    const approvalKey = randomUUID();
    const approved = await approveWorkforceAssignment(app, workforceApproveContext, {
      assignmentId: workforceAssignment.id, expectedVersion: 1,
      idempotencyKey: approvalKey, correlationId: randomUUID()
    });
    const approvedReplay = await approveWorkforceAssignment(app, workforceApproveContext, {
      assignmentId: workforceAssignment.id, expectedVersion: 1,
      idempotencyKey: approvalKey, correlationId: randomUUID()
    });
    assert.equal(approved.status, "active");
    assert.equal(approved.record_version, 2);
    assert.equal(approvedReplay.replayed, true);
    assert.equal(approvedReplay.event_id, approved.event_id);
    const suspensionKey = randomUUID();
    const suspended = await suspendWorkforceAssignment(app, workforceSuspendContext, {
      assignmentId: workforceAssignment.id, expectedVersion: 2, reasonCode: "reassignment",
      idempotencyKey: suspensionKey, correlationId: randomUUID()
    });
    const suspendedReplay = await suspendWorkforceAssignment(app, workforceSuspendContext, {
      assignmentId: workforceAssignment.id, expectedVersion: 2, reasonCode: "reassignment",
      idempotencyKey: suspensionKey, correlationId: randomUUID()
    });
    assert.equal(suspended.status, "suspended");
    assert.equal(suspended.record_version, 3);
    assert.equal(suspendedReplay.replayed, true);
    assert.equal(suspendedReplay.event_id, suspended.event_id);
    await assert.rejects(
      () => suspendWorkforceAssignment(app, workforceSuspendContext, {
        assignmentId: workforceAssignment.id, expectedVersion: 3, reasonCode: "reassignment",
        idempotencyKey: randomUUID(), correlationId: randomUUID()
      }),
      // RLS conceals a suspended assignment from this command instead of disclosing its state.
      error => error.code === "WORKFORCE_ASSIGNMENT_NOT_FOUND"
    );

    const workforceEvents = await admin.query(
      "SELECT aggregate_version,event_type,envelope,envelope_sha256,status FROM integration.outbox_events " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND aggregate_type='workforce_assignment' AND aggregate_id=$3 ORDER BY aggregate_version",
      [tenantId, facilityId, workforceAssignment.id]
    );
    assert.deepEqual(workforceEvents.rows.map(row => row.aggregate_version), [1,2,3]);
    assert.deepEqual(workforceEvents.rows.map(row => row.event_type), [
      "com.medflow.workforce.assignment-created.v1",
      "com.medflow.workforce.assignment-approved.v1",
      "com.medflow.workforce.assignment-suspended.v1"
    ]);
    for (const row of workforceEvents.rows) {
      assert.equal(sha256Canonical(row.envelope), row.envelope_sha256);
      assert.equal(row.envelope.aggregateversion, row.aggregate_version);
      assert.equal(row.status, "pending");
    }

    const workforcePublished = [];
    const workforceRelayBatches = [];
    for (let batch = 0; batch < 3; batch += 1) {
      const result = await runOutboxBatch(relay, {
        workerId: "workforce-outbox-test-relay", tenantId, batchSize: 10,
        aggregateTypes: ["workforce_assignment"],
        publish: async event => { workforcePublished.push(event); }
      });
      workforceRelayBatches.push(result);
      if (result.claimed === 0) break;
    }
    assert.deepEqual(
      workforceRelayBatches.reduce((total, result) => ({
        claimed: total.claimed + result.claimed,
        published: total.published + result.published,
        retryable: total.retryable + result.retryable,
        deadLettered: total.deadLettered + result.deadLettered,
        rejected: total.rejected + result.rejected
      }), {claimed:0,published:0,retryable:0,deadLettered:0,rejected:0}),
      {claimed:3,published:3,retryable:0,deadLettered:0,rejected:0}
    );
    assert.deepEqual(workforcePublished.map(event => event.aggregateversion), [1,2,3]);
    const workforceConsumes = [];
    const lifecycleSnapshots = [];
    for (const event of workforcePublished) {
      workforceConsumes.push(await consumeWorkforceAssignmentEvent(consumer, event));
      lifecycleSnapshots.push(await getWorkforceOperationalProjection(app, workforceReadContext));
    }
    assert.deepEqual(workforceConsumes.map(result => result.status), ["processed","processed","processed"]);
    assert.equal(lifecycleSnapshots[0].totals.pending_approval_count, 1);
    assert.equal(lifecycleSnapshots[0].totals.eligible_active_count, 0);
    assert.equal(lifecycleSnapshots[0].totals.event_pending_count, 1);
    assert.equal(lifecycleSnapshots[1].totals.eligible_active_count, 1);
    assert.equal(lifecycleSnapshots[1].totals.pending_approval_count, 0);
    assert.equal(lifecycleSnapshots[1].totals.event_pending_count, 1);
    assert.equal(lifecycleSnapshots[2].totals.eligible_active_count, 0);
    assert.equal(lifecycleSnapshots[2].totals.suspended_count, 1);
    assert.equal(lifecycleSnapshots[2].totals.event_pending_count, 1);
    assert.equal(lifecycleSnapshots[2].reconciliation.state, "pending");
    assert.equal((await consumeWorkforceAssignmentEvent(consumer, workforcePublished[0])).status, "duplicate_suppressed");
    const invalidWorkforceEvent = {
      ...workforcePublished[0],
      data: {
        ...workforcePublished[0].data,
        workforce_assignment: {
          ...workforcePublished[0].data.workforce_assignment,
          status: "unrecognized_status"
        }
      }
    };
    await assert.rejects(
      () => consumeWorkforceAssignmentEvent(consumer, invalidWorkforceEvent),
      error => error.code === "INVALID_WORKFORCE_EVENT" && error.permanent === true
    );

    const versionGapEvent = createDomainEvent(
      {tenantId,facilityId,actorIssuer:issuer,actorSubject:subject},
      {
        aggregateType:"workforce_assignment",aggregateId:workforceAssignment.id,aggregateVersion:5,
        eventType:"com.medflow.workforce.assignment-approved.v1",correlationId:randomUUID(),
        workforceAssignment:{
          service_id:serviceId,workforce_role_code:"attending_physician",status:"active",
          valid_from:workforceCommand.validFrom,valid_until:null
        }
      }
    );
    const workforceVersionGap = await consumeWorkforceAssignmentEvent(consumer, versionGapEvent);
    assert.equal(workforceVersionGap.status, "deferred_version_gap");
    const workforcePosition = await admin.query(
      "SELECT aggregate_type,aggregate_version,facility_id FROM integration.consumer_aggregate_positions " +
      "WHERE tenant_id=$1 AND consumer_id=$2 AND aggregate_id=$3",
      [tenantId,WORKFORCE_PROJECTION_CONSUMER_ID,workforceAssignment.id]
    );
    assert.equal(workforcePosition.rowCount, 1);
    assert.equal(workforcePosition.rows[0].aggregate_type, "workforce_assignment");
    assert.equal(workforcePosition.rows[0].aggregate_version, 3);
    assert.equal(workforcePosition.rows[0].facility_id, facilityId);
    const workforceProjectionRow = await admin.query(
      "SELECT assignment_status,aggregate_version,service_id,workforce_role_code FROM workforce.assignment_event_projection " +
      "WHERE tenant_id=$1 AND facility_id=$2 AND assignment_id=$3",
      [tenantId,facilityId,workforceAssignment.id]
    );
    assert.deepEqual(workforceProjectionRow.rows[0], {
      assignment_status:"suspended",aggregate_version:3,service_id:serviceId,workforce_role_code:"attending_physician"
    });

    const workforceProjection = await getWorkforceOperationalProjection(app, workforceReadContext);
    assert.equal(workforceProjection.totals.assignment_count, 2);
    assert.equal(workforceProjection.totals.eligible_active_count, 0);
    assert.equal(workforceProjection.totals.suspended_count, 1);
    assert.equal(workforceProjection.totals.event_pending_count, 1);
    assert.equal(workforceProjection.reconciliation.state, "pending");
    assert.equal(workforceProjection.reconciliation.pending_assignment_count, 1);
    assert.equal(workforceProjection.indicators.staffing_coverage.state, "unavailable");
    assert.equal(workforceProjection.indicators.staffing_coverage.denominator, null);
  } finally {
    if (effectTableCreated) await admin.query("DROP TABLE IF EXISTS " + effectTable);
    await consumer.end();
    await relay.end();
    await app.end();
    await admin.end();
  }
});
