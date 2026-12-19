import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createServer } from "node:http";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { IdempotencyConflictError } from "../../src/infrastructure/identity/errors.js";
import { withAuthorizedTransaction } from "../../src/infrastructure/postgres/transaction.js";
import { createCoreV1Handler } from "../../src/http/core-v1-router.js";
import {
  createResolutionCase,
  listResolutionCases
} from "../../src/resolution/resolution-repository.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl = process.env.MEDFLOW_DATABASE_URL;
const issuer = "https://issuer.medflow.test/";

test("resolution registry enforces tenant/facility/purpose scope, idempotency, reporter confidentiality and opaque outbox events", {
  skip: !adminUrl || !runtimeUrl
    ? "requires disposable PostgreSQL admin and MEDFLOW_DATABASE_URL"
    : false
}, async t => {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 2,
    application_name: "medflow-resolution-test-admin"
  });
  const app = createPostgresPool(
    { ...process.env, MEDFLOW_DATABASE_URL: runtimeUrl, MEDFLOW_DB_POOL_MAX: "3" },
    { applicationName: "medflow-resolution-test-runtime" }
  );
  const tenantId = randomUUID();
  const facilityId = randomUUID();
  const otherFacilityId = randomUUID();
  const actorSubject = "resolution-reporter-" + randomUUID();
  const responderSubject = "resolution-responder-" + randomUUID();
  let httpServer;
  const token = Object.freeze({
    issuer,
    subject: actorSubject,
    tokenJti: randomUUID(),
    clientId: "medflow-resolution-test",
    expiresAt: Math.floor(Date.now() / 1000) + 300
  });

  try {
    await admin.query(
      "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, $3)",
      [tenantId, "resolution-" + tenantId.slice(0, 8), "Synthetic resolution test institution"]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES " +
      "($1, $2, 'resolution-a', 'Resolution facility A'), ($1, $3, 'resolution-b', 'Resolution facility B')",
      [tenantId, facilityId, otherFacilityId]
    );
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Resolution test reporter')",
      [issuer, actorSubject]
    );
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Resolution test responder')",
      [issuer, responderSubject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantId, issuer, actorSubject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantId, facilityId, issuer, actorSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'resolution_reporter')",
      [tenantId, facilityId, issuer, actorSubject]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantId, issuer, responderSubject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantId, facilityId, issuer, responderSubject]
    );
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, 'resolution_responder')",
      [tenantId, facilityId, issuer, responderSubject]
    );

    const permissions = [
      ["resolution.case.create", "operations"],
      ["resolution.case.read", "operations"],
      ["resolution.case.create", "quality"],
      ["resolution.case.read", "quality"],
      ["resolution.case.reporter_identity.read", "quality"],
      ["resolution.case.security.read", "quality"],
      ["resolution.case.security.reporter_identity.read", "quality"],
      ["resolution.case.acknowledge", "operations"],
      ["resolution.case.triage", "operations"],
      ["resolution.case.assign", "operations"],
      ["resolution.case.assignment.cancel", "operations"],
      ["resolution.case.assignment.respond", "operations"],
      ["resolution.case.assignment.read", "operations"]
    ];
    for (const [permissionCode, purposeCode] of permissions) {
      await admin.query(
        `INSERT INTO identity.role_permission_grants (
           tenant_id, role_code, permission_code, purpose_code, policy_version,
           approved_by_issuer, approved_by_subject, approved_at
         ) VALUES ($1, 'resolution_reporter', $2, $3, 'resolution-test-policy-v1', $4, $5, now())`,
        [tenantId, permissionCode, purposeCode, issuer, actorSubject]
      );
    }

    const resolve = verifiedToken => purposeCode => permissionCode =>
      resolveAuthorizationContext({
        pool: app,
        verifiedToken,
        tenantId,
        facilityId,
        purposeCode,
        permissionCode
      });
    const resolveActor = resolve(token);
    const responderToken = Object.freeze({
      issuer,
      subject: responderSubject,
      tokenJti: randomUUID(),
      clientId: "medflow-resolution-test-responder",
      expiresAt: Math.floor(Date.now() / 1000) + 300
    });
    await admin.query(
      `INSERT INTO identity.role_permission_grants (
         tenant_id, role_code, permission_code, purpose_code, policy_version,
         approved_by_issuer, approved_by_subject, approved_at
       ) VALUES
         ($1, 'resolution_responder', 'resolution.case.assignment.respond', 'operations', 'resolution-test-policy-v1', $2, $3, now()),
         ($1, 'resolution_responder', 'resolution.case.assignment.read', 'operations', 'resolution-test-policy-v1', $2, $3, now())`,
      [tenantId, issuer, actorSubject]
    );
    const qualityContext = resolveActor("quality");
    const operationsContext = resolveActor("operations");
    const createQuality = await qualityContext("resolution.case.create");
    const readQuality = await qualityContext("resolution.case.read");
    const readOperations = await operationsContext("resolution.case.read");
    const readReporterIdentity = await qualityContext("resolution.case.reporter_identity.read");
    const readSecurity = await qualityContext("resolution.case.security.read");
    const readSecurityReporterIdentity = await qualityContext("resolution.case.security.reporter_identity.read");

    const report = {
      domain: "patient_safety",
      event_type: "near_miss",
      category_code: "medication.near_miss",
      summary: "Potential medication process interruption",
      reported_severity: "moderate",
      observed_at: "2026-12-18T15:30:00-06:00",
      evidence_refs: [],
      reporter_visibility: "confidential",
      source_channel: "staff_ui"
    };
    const idempotencyKey = randomUUID();
    const first = await createResolutionCase(app, createQuality, {
      report,
      idempotencyKey,
      correlationId: randomUUID()
    });
    assert.equal(first.domain, "patient_safety");
    assert.equal(first.status, "reported");
    assert.equal(first.replayed, false);
    assert.ok(first.id);
    assert.ok(first.event_id);

    const securityReport = {
      ...report,
      domain: "privacy_security",
      event_type: "suspected_unauthorized_access",
      category_code: "security.access.suspected",
      summary: "Suspected unauthorized access to restricted subsystem"
    };
    const securityCase = await createResolutionCase(app, createQuality, {
      report: securityReport,
      idempotencyKey: randomUUID(),
      correlationId: randomUUID()
    });
    assert.equal(securityCase.domain, "privacy_security");
    assert.equal(securityCase.status, "reported");

    const duplicateInitialTransition = withAuthorizedTransaction(app, createQuality, client =>
      client.query(
        `INSERT INTO resolution.case_transitions (
           tenant_id, facility_id, purpose_code, case_id, from_status, to_status,
           reason_code, actor_issuer, actor_subject, case_version, correlation_id
         ) VALUES ($1, $2, $3, $4, NULL, 'reported', 'report_submitted', $5, $6, 1, $7)`,
        [tenantId, facilityId, "quality", first.id, issuer, actorSubject, randomUUID()]
      )
    );
    await assert.rejects(
      duplicateInitialTransition,
      error => error.code === "23505" && error.constraint === "resolution_case_transition_version_uq"
    );

    const otherReporterSubject = "resolution-other-reporter-" + randomUUID();
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Other synthetic reporter')",
      [issuer, otherReporterSubject]
    );
    const otherReporterCaseId = randomUUID();
    await admin.query(
      `INSERT INTO resolution.cases (
         tenant_id, facility_id, purpose_code, id, domain, event_type,
         category_code, summary, reported_severity, status, observed_at,
         evidence_refs, reporter_visibility, source_channel, record_version,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'quality', $3, 'patient_safety', 'near_miss',
         'medication.near_miss', 'Another reporter created this case', 'low',
         'reported', now(), '[]'::jsonb, 'confidential', 'staff_ui', 1, $4, $5)`,
      [tenantId, facilityId, otherReporterCaseId, issuer, otherReporterSubject]
    );
    await assert.rejects(
      withAuthorizedTransaction(app, createQuality, client =>
        client.query(
          `INSERT INTO resolution.case_transitions (
             tenant_id, facility_id, purpose_code, case_id, from_status, to_status,
             reason_code, actor_issuer, actor_subject, case_version, correlation_id
           ) VALUES ($1, $2, 'quality', $3, NULL, 'reported', 'report_submitted', $4, $5, 1, $6)`,
          [tenantId, facilityId, otherReporterCaseId, issuer, actorSubject, randomUUID()]
        )
      ),
      error => error.code === "42501"
    );

    const replay = await createResolutionCase(app, createQuality, {
      report,
      idempotencyKey,
      correlationId: randomUUID()
    });
    assert.equal(replay.id, first.id);
    assert.equal(replay.event_id, first.event_id);
    assert.equal(replay.replayed, true);

    await assert.rejects(
      createResolutionCase(app, createQuality, {
        report: { ...report, summary: "Different report content with same idempotency key" },
        idempotencyKey,
        correlationId: randomUUID()
      }),
      error => error instanceof IdempotencyConflictError
    );

    const qualityCases = await listResolutionCases(app, readQuality, {
      domain: "patient_safety",
      limit: 20,
      correlationId: randomUUID()
    });
    assert.equal(qualityCases.length, 2);
    assert.ok(qualityCases.some(record => record.id === first.id));
    assert.ok(qualityCases.some(record => record.id === otherReporterCaseId));
    const firstCaseInQueue = qualityCases.find(record => record.id === first.id);
    assert.equal(firstCaseInQueue.reporter_visibility, "confidential");
    assert.equal("reporter_issuer" in firstCaseInQueue, false);
    assert.equal("reporter_subject" in firstCaseInQueue, false);

    await assert.rejects(
      withAuthorizedTransaction(app, readQuality, client =>
        client.query(
          "SELECT created_by_issuer, created_by_subject FROM resolution.cases WHERE id = $1",
          [first.id]
        )
      ),
      error => error.code === "42501"
    );

    const publicTransitionHistory = await withAuthorizedTransaction(app, readQuality, client =>
      client.query(
        "SELECT from_status, to_status, reason_code, case_version FROM resolution.case_transitions WHERE case_id = $1",
        [first.id]
      )
    );
    assert.equal(publicTransitionHistory.rowCount, 1);
    assert.equal(publicTransitionHistory.rows[0].to_status, "reported");

    await assert.rejects(
      withAuthorizedTransaction(app, readQuality, client =>
        client.query(
          "SELECT actor_issuer, actor_subject FROM resolution.case_transitions WHERE case_id = $1",
          [first.id]
        )
      ),
      error => error.code === "42501"
    );

    await assert.rejects(
      listResolutionCases(app, readQuality, {
        domain: "privacy_security",
        correlationId: randomUUID()
      }),
      error => error.code === "SECURITY_CASE_ACCESS_REQUIRED"
    );
    await assert.rejects(
      listResolutionCases(app, readSecurity, { correlationId: randomUUID() }),
      error => error.code === "SECURITY_DOMAIN_FILTER_REQUIRED"
    );

    const securityCases = await listResolutionCases(app, readSecurity, {
      domain: "privacy_security",
      limit: 20,
      correlationId: randomUUID()
    });
    assert.equal(securityCases.length, 1);
    assert.equal(securityCases[0].id, securityCase.id);

    const qualityCannotReadSecurityCase = await withAuthorizedTransaction(app, readQuality, client =>
      client.query("SELECT summary FROM resolution.cases WHERE id = $1", [securityCase.id])
    );
    assert.equal(qualityCannotReadSecurityCase.rowCount, 0);

    const operationsCases = await listResolutionCases(app, readOperations, {
      correlationId: randomUUID()
    });
    assert.deepEqual(operationsCases, []);

    const hiddenIdentity = await withAuthorizedTransaction(app, readQuality, client =>
      client.query(
        "SELECT reporter_issuer, reporter_subject FROM resolution.case_reporter_identities WHERE case_id = $1",
        [first.id]
      )
    );
    assert.equal(hiddenIdentity.rowCount, 0);

    const visibleIdentity = await withAuthorizedTransaction(app, readReporterIdentity, client =>
      client.query(
        "SELECT reporter_issuer, reporter_subject FROM resolution.case_reporter_identities WHERE case_id = $1",
        [first.id]
      )
    );
    assert.equal(visibleIdentity.rowCount, 1);
    assert.equal(visibleIdentity.rows[0].reporter_issuer, issuer);
    assert.equal(visibleIdentity.rows[0].reporter_subject, actorSubject);

    // Reporter-identity permission must not become a side door into case content or history.
    const reporterOnlyContent = await withAuthorizedTransaction(app, readReporterIdentity, async client => {
      const cases = await client.query(
        "SELECT summary FROM resolution.cases WHERE id = $1",
        [first.id]
      );
      const transitions = await client.query(
        "SELECT reason_code FROM resolution.case_transitions WHERE case_id = $1",
        [first.id]
      );
      return { caseRows: cases.rowCount, transitionRows: transitions.rowCount };
    });
    assert.equal(reporterOnlyContent.caseRows, 0);
    assert.equal(reporterOnlyContent.transitionRows, 0);

    const qualityIdentityCannotSeeSecurityReporter = await withAuthorizedTransaction(app, readReporterIdentity, client =>
      client.query(
        "SELECT reporter_issuer FROM resolution.case_reporter_identities WHERE case_id = $1",
        [securityCase.id]
      )
    );
    assert.equal(qualityIdentityCannotSeeSecurityReporter.rowCount, 0);

    const securityVisibleIdentity = await withAuthorizedTransaction(app, readSecurityReporterIdentity, client =>
      client.query(
        "SELECT reporter_issuer, reporter_subject FROM resolution.case_reporter_identities WHERE case_id = $1",
        [securityCase.id]
      )
    );
    assert.equal(securityVisibleIdentity.rowCount, 1);
    assert.equal(securityVisibleIdentity.rows[0].reporter_subject, actorSubject);

    const securityIdentityCannotReadCaseContent = await withAuthorizedTransaction(app, readSecurityReporterIdentity, async client => {
      const cases = await client.query("SELECT summary FROM resolution.cases WHERE id = $1", [securityCase.id]);
      const transitions = await client.query(
        "SELECT reason_code FROM resolution.case_transitions WHERE case_id = $1",
        [securityCase.id]
      );
      return { caseRows: cases.rowCount, transitionRows: transitions.rowCount };
    });
    assert.equal(securityIdentityCannotReadCaseContent.caseRows, 0);
    assert.equal(securityIdentityCannotReadCaseContent.transitionRows, 0);

    await admin.query(
      `INSERT INTO resolution.cases (
         tenant_id, facility_id, purpose_code, id, domain, event_type,
         category_code, summary, reported_severity, status, observed_at,
         evidence_refs, reporter_visibility, source_channel, record_version,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, 'quality', $3, 'patient_safety', 'near_miss',
         'medication.near_miss', 'Case in another facility for RLS test', 'low',
         'reported', now(), '[]'::jsonb, 'confidential', 'staff_ui', 1, $4, $5)`,
      [tenantId, otherFacilityId, randomUUID(), issuer, actorSubject]
    );

    const otherFacilityVisibility = await withAuthorizedTransaction(app, readQuality, client =>
      client.query(
        "SELECT id FROM resolution.cases WHERE facility_id = $1",
        [otherFacilityId]
      )
    );
    assert.equal(otherFacilityVisibility.rowCount, 0);

    const eventRow = await admin.query(
      "SELECT envelope, aggregate_type, event_type FROM integration.outbox_events WHERE id = $1",
      [first.event_id]
    );
    assert.equal(eventRow.rowCount, 1);
    assert.equal(eventRow.rows[0].aggregate_type, "resolution_case");
    assert.equal(eventRow.rows[0].event_type, "com.medflow.resolution.case-reported.v1");
    assert.equal(eventRow.rows[0].envelope.classification, "sensitive");
    const eventJson = JSON.stringify(eventRow.rows[0].envelope);
    assert.equal(eventJson.includes(report.summary), false);
    assert.equal(eventJson.includes(actorSubject), false);

    const securityEventRow = await admin.query(
      "SELECT envelope, aggregate_type, event_type FROM integration.outbox_events WHERE id = $1",
      [securityCase.event_id]
    );
    assert.equal(securityEventRow.rowCount, 1);
    assert.equal(securityEventRow.rows[0].aggregate_type, "resolution_case");
    assert.equal(securityEventRow.rows[0].envelope.classification, "restricted");
    const securityEventJson = JSON.stringify(securityEventRow.rows[0].envelope);
    assert.equal(securityEventJson.includes(securityReport.summary), false);
    assert.equal(securityEventJson.includes(actorSubject), false);

    const audit = await admin.query(
      "SELECT count(*)::int AS count FROM audit.access_events " +
      "WHERE tenant_id = $1 AND facility_id = $2 AND resource_type = 'resolution_case' AND resource_id = $3",
      [tenantId, facilityId, first.id]
    );
    assert.ok(audit.rows[0].count >= 1);

    const apiToken = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJyZXNvbHV0aW9uLXRlc3QifQ.c2lnbmF0dXJl";
    const responderApiToken = "eyJhbGciOiJub25lIn0.eyJzdWIiOiJyZXNvbHV0aW9uLXJlc3BvbmRlciJ9.c2lnbmF0dXJl";
    const handler = createCoreV1Handler({
      pool: app,
      async verifyAccessToken(value) {
        if (value === apiToken) return token;
        if (value === responderApiToken) return responderToken;
        throw Object.assign(new Error("Invalid test token"), { status: 401 });
      }
    });
    httpServer = createServer((req, res) => {
      handler(req, res, new URL(req.url, "http://localhost"))
        .catch(() => {
          if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "TEST_HANDLER_FAILURE" } }));
        });
    });
    httpServer.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      httpServer.once("listening", resolve);
      httpServer.once("error", reject);
    });
    const baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
    const apiHeaders = {
      authorization: `Bearer ${apiToken}`,
      "content-type": "application/json",
      "x-medflow-tenant-id": tenantId,
      "x-medflow-facility-id": facilityId,
      "x-medflow-purpose": "operations"
    };
    const apiReport = {
      domain: "technical",
      event_type: "integration_failure",
      category_code: "integration.delivery_failure",
      summary: "Non-clinical integration delivery failed",
      reported_severity: "low",
      observed_at: "2026-12-18T16:00:00-06:00",
      evidence_refs: [],
      reporter_visibility: "identified",
      source_channel: "staff_ui"
    };
    const apiCreate = await fetch(baseUrl + "/core/v1/resolution-cases", {
      method: "POST",
      headers: { ...apiHeaders, "idempotency-key": randomUUID() },
      body: JSON.stringify(apiReport)
    });
    assert.equal(apiCreate.status, 201);
    const apiCreated = (await apiCreate.json()).data;
    assert.equal(apiCreated.domain, "technical");
    assert.equal(apiCreated.status, "reported");

    const identifiedReporter = await withAuthorizedTransaction(app, readOperations, client =>
      client.query(
        "SELECT reporter_issuer, reporter_subject FROM resolution.case_reporter_identities WHERE case_id = $1",
        [apiCreated.id]
      )
    );
    assert.equal(identifiedReporter.rowCount, 1);
    assert.equal(identifiedReporter.rows[0].reporter_subject, actorSubject);

    const apiList = await fetch(baseUrl + "/core/v1/resolution-cases?domain=technical&limit=10", {
      headers: apiHeaders
    });
    assert.equal(apiList.status, 200);
    const apiCases = (await apiList.json()).data;
    assert.equal(apiCases.length, 1);
    assert.equal(apiCases[0].id, apiCreated.id);

    const securityApiHeaders = { ...apiHeaders, "x-medflow-purpose": "quality" };
    const securityApiList = await fetch(
      baseUrl + "/core/v1/resolution-cases?domain=privacy_security&limit=10",
      { headers: securityApiHeaders }
    );
    assert.equal(securityApiList.status, 200);
    const securityApiCases = (await securityApiList.json()).data;
    assert.equal(securityApiCases.length, 1);
    assert.equal(securityApiCases[0].id, securityCase.id);

    const spoofed = await fetch(baseUrl + "/core/v1/resolution-cases", {
      method: "POST",
      headers: { ...apiHeaders, "idempotency-key": randomUUID() },
      body: JSON.stringify({ ...apiReport, tenant_id: randomUUID() })
    });
    assert.equal(spoofed.status, 400);
    assert.equal((await spoofed.json()).error.code, "UNKNOWN_FIELD");

    const spoofedMonitor = await fetch(baseUrl + "/core/v1/resolution-cases", {
      method: "POST",
      headers: { ...apiHeaders, "idempotency-key": randomUUID() },
      body: JSON.stringify({ ...apiReport, source_channel: "authorized_monitor" })
    });
    assert.equal(spoofedMonitor.status, 403);
    assert.equal((await spoofedMonitor.json()).error.code, "SOURCE_CHANNEL_NOT_AUTHORIZED");

    const acknowledgeResponse = await fetch(
      baseUrl + "/core/v1/resolution-cases/" + apiCreated.id + "/acknowledge",
      {
        method: "POST",
        headers: { ...apiHeaders, "idempotency-key": randomUUID() },
        body: JSON.stringify({ expected_version: 1 })
      }
    );
    assert.equal(acknowledgeResponse.status, 200);
    const acknowledged = (await acknowledgeResponse.json()).data;
    assert.equal(acknowledged.status, "acknowledged");
    assert.equal(acknowledged.record_version, 2);

    const triageResponse = await fetch(
      baseUrl + "/core/v1/resolution-cases/" + apiCreated.id + "/triage",
      {
        method: "POST",
        headers: { ...apiHeaders, "idempotency-key": randomUUID() },
        body: JSON.stringify({
          expected_version: 2,
          triage_severity: "moderate",
          triage_category_code: "integration.delivery",
          triage_reason_code: "validated_operational_scope"
        })
      }
    );
    assert.equal(triageResponse.status, 200);
    const triaged = (await triageResponse.json()).data;
    assert.equal(triaged.status, "triaged");
    assert.equal(triaged.record_version, 3);
    assert.equal(triaged.triage_severity, "moderate");

    const assignerContext = await operationsContext("resolution.case.assign");
    const hiddenRecipient = await withAuthorizedTransaction(app, assignerContext, client =>
      client.query(
        "SELECT issuer, subject FROM identity.principals WHERE issuer = $1 AND subject = $2",
        [issuer, responderSubject]
      )
    );
    assert.equal(hiddenRecipient.rowCount, 0, "ordinary RLS must hide another staff principal");

    const recipientEligibility = await withAuthorizedTransaction(app, assignerContext, client =>
      client.query(
        "SELECT identity_private.resolution_assignment_target_is_eligible(" +
          "$1, $2, $3, $4, $5, $6, $7) AS eligible",
        [
          tenantId, facilityId, "operations", "resolution_responder",
          "resolution.case.assignment.respond", issuer, responderSubject
        ]
      )
    );
    assert.equal(recipientEligibility.rows[0].eligible, true);

    const crossTenantEligibility = await withAuthorizedTransaction(app, assignerContext, client =>
      client.query(
        "SELECT identity_private.resolution_assignment_target_is_eligible(" +
          "$1, $2, $3, $4, $5, $6, $7) AS eligible",
        [
          randomUUID(), facilityId, "operations", "resolution_responder",
          "resolution.case.assignment.respond", issuer, responderSubject
        ]
      )
    );
    assert.equal(crossTenantEligibility.rows[0].eligible, false);

    const assignmentResponse = await fetch(
      baseUrl + "/core/v1/resolution-cases/" + apiCreated.id + "/assignments",
      {
        method: "POST",
        headers: { ...apiHeaders, "idempotency-key": randomUUID() },
        body: JSON.stringify({
          expected_version: 3,
          target_role_code: "resolution_responder",
          target_issuer: issuer,
          target_subject: responderSubject,
          reason_code: "specialist_integration_review"
        })
      }
    );
    assert.equal(assignmentResponse.status, 201);
    const offered = (await assignmentResponse.json()).data;
    assert.equal(offered.status, "pending");
    assert.equal(offered.target_role_code, "resolution_responder");

    const responderHeaders = {
      ...apiHeaders,
      authorization: "Bearer " + responderApiToken
    };
    const responderQueueResponse = await fetch(
      baseUrl + "/core/v1/resolution-assignments?limit=10",
      { headers: responderHeaders }
    );
    assert.equal(responderQueueResponse.status, 200);
    const responderQueue = (await responderQueueResponse.json()).data;
    assert.ok(responderQueue.some(item => item.id === offered.id));

    const acceptResponse = await fetch(
      baseUrl + "/core/v1/resolution-assignments/" + offered.id + "/respond",
      {
        method: "POST",
        headers: { ...responderHeaders, "idempotency-key": randomUUID() },
        body: JSON.stringify({
          decision: "accepted",
          expected_version: 1,
          reason_code: "review_responsibility_accepted"
        })
      }
    );
    assert.equal(acceptResponse.status, 200);
    const accepted = (await acceptResponse.json()).data;
    assert.equal(accepted.status, "accepted");
    assert.equal(accepted.record_version, 2);

    const assignedCases = await listResolutionCases(app, readOperations, {
      domain: "technical", limit: 10, correlationId: randomUUID()
    });
    const assignedCase = assignedCases.find(item => item.id === apiCreated.id);
    assert.ok(assignedCase);
    assert.equal(assignedCase.status, "assigned");
    assert.equal(assignedCase.current_owner_role_code, "resolution_responder");
    assert.equal(assignedCase.current_assignment_id, offered.id);
    assert.equal(assignedCase.record_version, 4);

    const triageOperations = await operationsContext("resolution.case.triage");
    await assert.rejects(
      withAuthorizedTransaction(app, triageOperations, client =>
        client.query(
          "UPDATE resolution.cases SET current_owner_role_code = 'forged_owner' WHERE id = $1",
          [apiCreated.id]
        )
      ),
      error => error.code === "42501"
    );

    const assignCommandContext = await operationsContext("resolution.case.assign");
    await assert.rejects(
      withAuthorizedTransaction(app, assignCommandContext, client =>
        client.query(
          "UPDATE resolution.cases SET current_owner_role_code = 'forged_by_assigner' WHERE id = $1",
          [apiCreated.id]
        )
      ),
      error => error.code === "42501"
    );

    // The requester cannot target and then accept their own offer.
    const selfOfferResponse = await fetch(
      baseUrl + "/core/v1/resolution-cases/" + apiCreated.id + "/assignments",
      {
        method: "POST",
        headers: { ...apiHeaders, "idempotency-key": randomUUID() },
        body: JSON.stringify({
          expected_version: 4,
          target_role_code: "resolution_reporter",
          target_issuer: issuer,
          target_subject: actorSubject,
          reason_code: "self_assignment_negative_test"
        })
      }
    );
    assert.equal(selfOfferResponse.status, 201);
    const selfOffer = (await selfOfferResponse.json()).data;
    const selfAcceptResponse = await fetch(
      baseUrl + "/core/v1/resolution-assignments/" + selfOffer.id + "/respond",
      {
        method: "POST",
        headers: { ...apiHeaders, "idempotency-key": randomUUID() },
        body: JSON.stringify({
          decision: "accepted",
          expected_version: 1,
          reason_code: "self_acceptance_must_be_denied"
        })
      }
    );
    assert.equal(selfAcceptResponse.status, 403);
    assert.equal((await selfAcceptResponse.json()).error.code, "ASSIGNMENT_SELF_ACCEPTANCE_DENIED");

    const cancelSelfOfferResponse = await fetch(
      baseUrl + "/core/v1/resolution-assignments/" + selfOffer.id + "/cancel",
      {
        method: "POST",
        headers: { ...apiHeaders, "idempotency-key": randomUUID() },
        body: JSON.stringify({
          expected_version: 1,
          reason_code: "self_offer_cancelled_after_negative_test"
        })
      }
    );
    assert.equal(cancelSelfOfferResponse.status, 200);
    const cancelledSelfOffer = (await cancelSelfOfferResponse.json()).data;
    assert.equal(cancelledSelfOffer.status, "cancelled");

    const ownerAfterCancellation = await listResolutionCases(app, readOperations, {
      domain: "technical", limit: 10, correlationId: randomUUID()
    });
    const stillOwnedCase = ownerAfterCancellation.find(item => item.id === apiCreated.id);
    assert.equal(stillOwnedCase.status, "assigned");
    assert.equal(stillOwnedCase.current_assignment_id, offered.id);
  } finally {
    if (httpServer) {
      await new Promise(resolve => httpServer.close(resolve));
    }
    await app.end();
    await admin.end();
  }
});
