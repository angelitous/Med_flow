import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { Pool } from "pg";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";
import { withAuthorizedTransaction } from "../../src/infrastructure/postgres/transaction.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { createOidcAccessTokenVerifier } from "../../src/infrastructure/identity/oidc-access-token.js";
import { createPatient, createEncounter, listPatients, listEncounters, updateEncounter } from "../../src/patient-administration/repository.js";
import { createCoreV1Handler } from "../../src/http/core-v1-router.js";
import { listBeds, changeBedAssignment } from "../../src/patient-administration/bed-management-repository.js";
import { createIdentifierKeyring } from "../../src/patient-administration/identifier-tokenization.js";
import { createIdentityMatchCase, listIdentityMatchCases, adjudicateIdentityMatchCase } from "../../src/patient-administration/identity-reconciliation-repository.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl = process.env.MEDFLOW_DATABASE_URL;

test("PostgreSQL RLS, institutional IAM, idempotent patient/encounter commands and HTTP vertical slice", {
  skip: !adminUrl || !runtimeUrl ? "requires a disposable PostgreSQL service and MEDFLOW_TEST_ADMIN_DATABASE_URL/MEDFLOW_DATABASE_URL" : false
}, async t => {
  const admin = new Pool({ connectionString: adminUrl, max: 2, application_name: "medflow-test-admin" });
  const app = createPostgresPool({ ...process.env, MEDFLOW_DB_POOL_MAX: "4" }, { applicationName: "medflow-test-runtime-test" });
  let httpServer;
  try {
    const tenantA = randomUUID();
    const tenantB = randomUUID();
    const facilityA = randomUUID();
    const facilityA2 = randomUUID();
    const facilityB = randomUUID();
    const issuer = "https://issuer.medflow.test/";
    const subject = `synthetic-clinician-${randomUUID()}`;
    const reviewerSubject = `synthetic-identity-reviewer-${randomUUID()}`;
    const token = Object.freeze({ issuer, subject, tokenJti: randomUUID(), clientId: "medflow-test", expiresAt: Math.floor(Date.now() / 1000) + 300 });
    const reviewerToken = Object.freeze({ issuer, subject: reviewerSubject, tokenJti: randomUUID(), clientId: "medflow-test", expiresAt: Math.floor(Date.now() / 1000) + 300 });
    const httpAudience = "https://api.medflow.test";
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const publicJwk = await exportJWK(publicKey);
    publicJwk.kid = "medflow-postgres-integration-key";
    publicJwk.use = "sig";
    publicJwk.alg = "RS256";
    const verifyHttpAccessToken = createOidcAccessTokenVerifier({
      issuer,
      audience: httpAudience,
      jwksResolver: createLocalJWKSet({ keys: [publicJwk] })
    });
    async function issueHttpAccessToken(tokenSubject) {
      const issuedAt = Math.floor(Date.now() / 1000);
      return new SignJWT({ client_id: "medflow-test" })
        .setProtectedHeader({ alg: "RS256", typ: "at+jwt", kid: publicJwk.kid })
        .setIssuer(issuer)
        .setSubject(tokenSubject)
        .setAudience(httpAudience)
        .setJti(randomUUID())
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + 300)
        .sign(privateKey);
    }
    const clinicianBearer = await issueHttpAccessToken(subject);
    const reviewerBearer = await issueHttpAccessToken(reviewerSubject);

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
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Synthetic identity reviewer')",
      [issuer, reviewerSubject]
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
      for (const permissionCode of ["patient.read", "patient.create", "encounter.read", "encounter.create", "encounter.update", "bed.read", "bed.assign", "patient.identity.match", "patient.identity.adjudicate"]) {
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
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantA, facilityA, issuer, reviewerSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'identity_reviewer')",
      [tenantA, facilityA, issuer, reviewerSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_permission_grants (tenant_id, role_code, permission_code, purpose_code, policy_version, approved_by_issuer, approved_by_subject, approved_at) " +
      "VALUES ($1, 'identity_reviewer', 'patient.identity.adjudicate', 'treatment', 'test-policy-v1', $2, $3, now())",
      [tenantA, issuer, subject]
    );

    const resolve = (tenantId, facilityId, permissionCode) => resolveAuthorizationContext({
      pool: app, verifiedToken: token, tenantId, facilityId,
      purposeCode: "treatment", permissionCode
    });
    const resolveReviewer = (tenantId, facilityId, permissionCode) => resolveAuthorizationContext({
      pool: app, verifiedToken: reviewerToken, tenantId, facilityId,
      purposeCode: "treatment", permissionCode
    });

    const createContext = await resolve(tenantA, facilityA, "patient.create");
    const readContext = await resolve(tenantA, facilityA, "patient.read");
    const encounterContext = await resolve(tenantA, facilityA, "encounter.create");
    const encounterReadContext = await resolve(tenantA, facilityA, "encounter.read");
    const encounterUpdateContext = await resolve(tenantA, facilityA, "encounter.update");
    const bedReadContext = await resolve(tenantA, facilityA, "bed.read");
    const bedAssignContext = await resolve(tenantA, facilityA, "bed.assign");
    const identityMatchContext = await resolve(tenantA, facilityA, "patient.identity.match");
    const identityAdjudicateContext = await resolve(tenantA, facilityA, "patient.identity.adjudicate");
    const reviewerIdentityContext = await resolveReviewer(tenantA, facilityA, "patient.identity.adjudicate");
    const identityKeyring = createIdentifierKeyring({
      keys: { v1: "a".repeat(64), v2: "b".repeat(64) },
      activeVersion: "v1"
    });
    const scopeProbe = await withAuthorizedTransaction(app, createContext, async client => {
      const result = await client.query(
        "SELECT current_user AS current_user, " +
        "current_setting('medflow.tenant_id', true) AS tenant_id, " +
        "current_setting('medflow.facility_id', true) AS facility_id, " +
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
      actor_issuer: issuer,
      actor_subject: subject,
      permission_code: "patient.create"
    });
    const idempotencyKey = randomUUID();
    const correlationId = randomUUID();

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

    const identityCase = await createIdentityMatchCase(app, identityMatchContext, {
      patientId: createOne.id,
      identifierSystem: "https://hospital.example.org/mrn",
      identifierType: "mrn",
      identifierValue: "MRN-IDENTITY-0001",
      sourceRecordRef: "SRC-HIS-0001",
      expectedVersion: 1,
      idempotencyKey: "identity-match-create-0001",
      correlationId: randomUUID(),
      keyring: identityKeyring
    });
    assert.equal(identityCase.status, "pending");
    assert.equal(identityCase.match_state, "unmatched");
    assert.equal(identityCase.patient_record_version, 2);
    assert.equal(Object.hasOwn(identityCase, "identifier_hmac"), false, "HMAC material must not be exposed in command responses");
    const identityCaseReplay = await createIdentityMatchCase(app, identityMatchContext, {
      patientId: createOne.id,
      identifierSystem: "https://hospital.example.org/mrn",
      identifierType: "mrn",
      identifierValue: "MRN-IDENTITY-0001",
      sourceRecordRef: "SRC-HIS-0001",
      expectedVersion: 1,
      idempotencyKey: "identity-match-create-0001",
      correlationId: randomUUID(),
      keyring: identityKeyring
    });
    assert.equal(identityCaseReplay.replayed, true);
    assert.equal(identityCaseReplay.case_id, identityCase.case_id);

    await assert.rejects(
      adjudicateIdentityMatchCase(app, identityAdjudicateContext, {
        caseId: identityCase.case_id, decision: "accept_identifier",
        expectedVersion: 1, reasonCode: "source_verified",
        idempotencyKey: "identity-self-review-0001", correlationId: randomUUID()
      }),
      error => error.code === "SELF_ADJUDICATION_FORBIDDEN" && error.status === 409
    );

    const acceptedIdentity = await adjudicateIdentityMatchCase(app, reviewerIdentityContext, {
      caseId: identityCase.case_id, decision: "accept_identifier",
      expectedVersion: 1, reasonCode: "source_verified",
      idempotencyKey: "identity-adjudicate-0001", correlationId: randomUUID()
    });
    assert.equal(acceptedIdentity.status, "accepted");
    assert.equal(acceptedIdentity.record_version, 2);
    assert.equal(acceptedIdentity.patient_record_version, 3);

    const rawIdentifierPersisted = await admin.query(
      "SELECT identifier_hmac, source_record_ref FROM patient_administration.external_identifiers " +
      "WHERE tenant_id = $1 AND patient_id = $2",
      [tenantA, createOne.id]
    );
    assert.equal(rawIdentifierPersisted.rowCount, 1);
    assert.equal(JSON.stringify(rawIdentifierPersisted.rows).includes("MRN-IDENTITY-0001"), false,
      "raw identifiers must not persist in PostgreSQL");

    const samePatientReplay = await createIdentityMatchCase(app, identityMatchContext, {
      patientId: createOne.id,
      identifierSystem: "https://hospital.example.org/mrn",
      identifierType: "mrn",
      identifierValue: "MRN-IDENTITY-0001",
      sourceRecordRef: "SRC-HIS-0001",
      expectedVersion: 3,
      idempotencyKey: "identity-match-same-0001",
      correlationId: randomUUID(),
      keyring: identityKeyring
    });
    assert.equal(samePatientReplay.outcome, "already_linked");

    const rotatedKeyring = createIdentifierKeyring({
      keys: { v1: "a".repeat(64), v2: "b".repeat(64) },
      activeVersion: "v2"
    });
    const conflictIdentity = await createIdentityMatchCase(app, identityMatchContext, {
      patientId: secondPatient.id,
      identifierSystem: "https://hospital.example.org/mrn",
      identifierType: "mrn",
      identifierValue: "MRN-IDENTITY-0001",
      sourceRecordRef: "SRC-HIS-0002",
      expectedVersion: 1,
      idempotencyKey: "identity-match-conflict-0001",
      correlationId: randomUUID(),
      keyring: rotatedKeyring
    });
    assert.equal(conflictIdentity.status, "conflict");
    assert.equal(conflictIdentity.match_state, "other_patient");
    assert.equal(conflictIdentity.matched_patient_id, createOne.id);

    await assert.rejects(
      adjudicateIdentityMatchCase(app, reviewerIdentityContext, {
        caseId: conflictIdentity.case_id, decision: "accept_identifier",
        expectedVersion: 1, reasonCode: "source_verified",
        idempotencyKey: "identity-conflict-accept-0001", correlationId: randomUUID()
      }),
      error => error.code === "IDENTIFIER_CONFLICT_REQUIRES_ESCALATION" && error.status === 409
    );
    const escalatedIdentity = await adjudicateIdentityMatchCase(app, reviewerIdentityContext, {
      caseId: conflictIdentity.case_id, decision: "escalate_conflict",
      expectedVersion: 1, reasonCode: "duplicate_identity_suspected",
      idempotencyKey: "identity-conflict-escalate-0001", correlationId: randomUUID()
    });
    assert.equal(escalatedIdentity.status, "escalated");
    assert.equal((await listIdentityMatchCases(app, reviewerIdentityContext)).length, 2);
    const patientAfterIdentity = await listPatients(app, readContext);
    assert.equal(patientAfterIdentity.find(p => p.id === createOne.id).identity_state, "unresolved",
      "linking an external identifier must not auto-verify the patient identity");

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

    // Exercise the real HTTP adapter with the same runtime DB and a controlled verifier boundary.
    const coreHandler = createCoreV1Handler({
      pool: app,
      identityKeyring,
      verifyAccessToken: verifyHttpAccessToken
    });
    httpServer = createServer((req, res) => {
      void coreHandler(req, res, new URL(req.url, "http://127.0.0.1"));
    });
    httpServer.listen(0, "127.0.0.1");
    await once(httpServer, "listening");
    const address = httpServer.address();
    const base = `http://127.0.0.1:${address.port}`;
    const headers = {
      authorization: "Bearer " + clinicianBearer,
      "x-medflow-tenant-id": tenantA,
      "x-medflow-facility-id": facilityA,
      "x-medflow-purpose": "treatment"
    };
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
    const apiIdentityCreate = await fetch(`${base}/core/v1/patients/${apiPatient.id}/identity-cases`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        identifier_system: "https://hospital.example.org/mrn",
        identifier_type: "mrn",
        identifier_value: "MRN-HTTP-0001",
        source_record_ref: "SRC-HIS-HTTP-0001",
        expected_version: 1
      })
    });
    assert.equal(apiIdentityCreate.status, 201);
    const apiIdentityCase = (await apiIdentityCreate.json()).data;
    assert.equal(apiIdentityCase.status, "pending");
    const reviewerHeaders = { ...headers, authorization: "Bearer " + reviewerBearer };
    const identityQueueResponse = await fetch(`${base}/core/v1/identity-cases`, { headers: reviewerHeaders });
    assert.equal(identityQueueResponse.status, 200);
    assert.ok((await identityQueueResponse.json()).data.some(row => row.case_id === apiIdentityCase.case_id));
    const apiIdentityDecision = await fetch(`${base}/core/v1/identity-cases/${apiIdentityCase.case_id}/decision`, {
      method: "POST",
      headers: { ...reviewerHeaders, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({
        decision: "accept_identifier",
        expected_version: 1,
        reason_code: "source_verified"
      })
    });
    assert.equal(apiIdentityDecision.status, 200);
    assert.equal((await apiIdentityDecision.json()).data.status, "accepted");
    const identityDetailResponse = await fetch(`${base}/core/v1/identity-cases/${apiIdentityCase.case_id}`, { headers: reviewerHeaders });
    assert.equal(identityDetailResponse.status, 200);
    const identityDetail = (await identityDetailResponse.json()).data;
    assert.equal(identityDetail.case.status, "accepted");
    assert.equal(identityDetail.decisions.length, 1);
    assert.equal(identityDetail.decisions[0].decision, "accept_identifier");
    assert.equal(identityDetail.decisions[0].reason_code, "source_verified");
    assert.equal(Object.hasOwn(identityDetail.case, "identifier_hmac"), false, "detail API must not disclose HMAC fingerprints");
    const patientAfterApiIdentity = await fetch(`${base}/core/v1/patients`, { headers });
    assert.equal(patientAfterApiIdentity.status, 200);
    assert.equal((await patientAfterApiIdentity.json()).data.find(row => row.id === apiPatient.id).identity_state, "unresolved");
    const apiEncounterCreate = await fetch(`${base}/core/v1/encounters`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ patient_id: apiPatient.id })
    });
    assert.equal(apiEncounterCreate.status, 201);
    const apiEncounter = (await apiEncounterCreate.json()).data;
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
    const invalidApiCreate = await fetch(`${base}/core/v1/patients`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", "idempotency-key": randomUUID() },
      body: JSON.stringify({ display_reference: "API-UNKNOWN-FIELD", role: "director" })
    });
    assert.equal(invalidApiCreate.status, 400);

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
