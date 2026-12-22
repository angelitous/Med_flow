import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { Pool } from "pg";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { withAuthorizedTransaction } from "../../src/infrastructure/postgres/transaction.js";
import { createPatient, createEncounter } from "../../src/patient-administration/repository.js";
import { createCoreV1Handler } from "../../src/http/core-v1-router.js";
import {
  createClinicalAssessmentSnapshot,
  recordClinicalHypothesisFeedback,
  reconcileClinicalOutcome,
  createLearningDataUseAuthorization,
  createClinicalDiagnosticAdjudication,
  createLearningEligibilityDecision
} from "../../src/clinical-intelligence/clinical-learning-repository.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl = process.env.MEDFLOW_DATABASE_URL;

test("clinical learning persistence enforces append-only history, purpose authorization, patient scope, idempotency and outcome-version binding", {
  skip: !adminUrl || !runtimeUrl
    ? "requires disposable PostgreSQL admin and MEDFLOW_DATABASE_URL"
    : false
}, async t => {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 2,
    application_name: "medflow-clinical-learning-test-admin"
  });
  const app = createPostgresPool({
    ...process.env,
    MEDFLOW_DATABASE_URL: runtimeUrl,
    MEDFLOW_DB_POOL_MAX: "4"
  }, { applicationName: "medflow-clinical-learning-test-runtime" });

  t.after(async () => {
    await app.end();
    await admin.end();
  });

  const tenantId = randomUUID();
  const facilityA = randomUUID();
  const facilityB = randomUUID();
  const issuer = "https://issuer.medflow.test/";
  const subject = "clinical-learning-" + randomUUID();
  const roleCode = "clinical_learning_tester";
  const token = Object.freeze({
    issuer,
    subject,
    tokenJti: randomUUID(),
    clientId: "medflow-clinical-learning-test",
    expiresAt: Math.floor(Date.now() / 1000) + 600
  });

  await admin.query(
    "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, $3)",
    [tenantId, "cl-" + tenantId.slice(0, 12), "Synthetic clinical-learning institution"]
  );
  await admin.query(
    "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES " +
    "($1, $2, 'clinical-learning-a', 'Synthetic clinical facility A'), " +
    "($1, $3, 'clinical-learning-b', 'Synthetic clinical facility B')",
    [tenantId, facilityA, facilityB]
  );
  await admin.query(
    "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, 'Synthetic clinical learning actor')",
    [issuer, subject]
  );
  await admin.query(
    "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
    [tenantId, issuer, subject]
  );
  await admin.query(
    "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES " +
    "($1, $2, $3, $4), ($1, $5, $3, $4)",
    [tenantId, facilityA, issuer, subject, facilityB]
  );
  await admin.query(
    "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES " +
    "($1, $2, $3, $4, $5), ($1, $6, $3, $4, $5)",
    [tenantId, facilityA, issuer, subject, roleCode, facilityB]
  );

  const treatmentPermissions = [
    "patient.create",
    "encounter.read",
    "encounter.create",
    "clinical.intelligence.assessment.create",
    "clinical.intelligence.assessment.read",
    "clinical.intelligence.hypothesis.feedback",
    "clinical.intelligence.hypothesis.feedback.read",
    "clinical.outcome.reconcile",
    "clinical.outcome.read"
  ];
  const qualityPermissions = [
    "clinical.intelligence.assessment.read",
    "clinical.learning.authorization.manage",
    "clinical.learning.authorization.read",
    "clinical.outcome.adjudicate",
    "clinical.outcome.adjudication.read",
    "clinical.learning.eligibility.evaluate",
    "clinical.learning.eligibility.read"
  ];

  for (const permissionCode of treatmentPermissions) {
    await admin.query(
      "INSERT INTO identity.role_permission_grants (" +
      "tenant_id, role_code, permission_code, purpose_code, policy_version, " +
      "approved_by_issuer, approved_by_subject, approved_at" +
      ") VALUES ($1, $2, $3, 'treatment', 'clinical-learning-test-v1', $4, $5, now())",
      [tenantId, roleCode, permissionCode, issuer, subject]
    );
  }
  for (const permissionCode of qualityPermissions) {
    await admin.query(
      "INSERT INTO identity.role_permission_grants (" +
      "tenant_id, role_code, permission_code, purpose_code, policy_version, " +
      "approved_by_issuer, approved_by_subject, approved_at" +
      ") VALUES ($1, $2, $3, 'quality', 'clinical-learning-test-v1', $4, $5, now())",
      [tenantId, roleCode, permissionCode, issuer, subject]
    );
  }

  const resolve = (facilityId, purposeCode, permissionCode) =>
    resolveAuthorizationContext({
      pool: app,
      verifiedToken: token,
      tenantId,
      facilityId,
      purposeCode,
      permissionCode
    });

  const patientCreate = await resolve(facilityA, "treatment", "patient.create");
  const encounterCreate = await resolve(facilityA, "treatment", "encounter.create");
  const assessmentCreate = await resolve(facilityA, "treatment", "clinical.intelligence.assessment.create");
  const feedbackWrite = await resolve(facilityA, "treatment", "clinical.intelligence.hypothesis.feedback");
  const feedbackRead = await resolve(facilityA, "treatment", "clinical.intelligence.hypothesis.feedback.read");
  const outcomeReconcile = await resolve(facilityA, "treatment", "clinical.outcome.reconcile");

  const authorizationManage = await resolve(facilityA, "quality", "clinical.learning.authorization.manage");
  const adjudicate = await resolve(facilityA, "quality", "clinical.outcome.adjudicate");
  const adjudicationRead = await resolve(facilityA, "quality", "clinical.outcome.adjudication.read");
  const eligibilityEvaluate = await resolve(facilityA, "quality", "clinical.learning.eligibility.evaluate");
  const eligibilityRead = await resolve(facilityA, "quality", "clinical.learning.eligibility.read");
  const qualityAssessmentRead = await resolve(facilityA, "quality", "clinical.intelligence.assessment.read");
  const facilityBAssessmentRead = await resolve(facilityB, "treatment", "clinical.intelligence.assessment.read");

  const patient = await createPatient(app, patientCreate, {
    idempotencyKey: "clinical-patient-" + randomUUID(),
    correlationId: randomUUID()
  });
  const encounter = await createEncounter(app, encounterCreate, {
    patientId: patient.id,
    idempotencyKey: "clinical-encounter-" + randomUUID(),
    correlationId: randomUUID()
  });

  // Clinical care and secondary-use access are separate scopes, even for the same human actor.
  await admin.query(
    "INSERT INTO patient_administration.patient_access_scopes (" +
    "tenant_id, patient_id, facility_id, purpose_code, granted_by_issuer, granted_by_subject" +
    ") VALUES ($1, $2, $3, 'quality', $4, $5)",
    [tenantId, patient.id, facilityA, issuer, subject]
  );

  const assessmentInput = {
    patientId: patient.id,
    encounterId: encounter.id,
    modelId: "clinical-reasoning-baseline",
    modelVersion: "0.1.0",
    modelArtifactSha256: "a".repeat(64),
    contextSnapshotRef: "opaque:context:snapshot:001",
    contextSnapshotSha256: "b".repeat(64),
    contextAsOf: "2026-12-21T12:00:00.000Z",
    knowledgePackageVersion: "knowledge-package-v1",
    calibrationProfileVersion: null,
    uncertaintyStatus: "not_calibrated",
    intendedUseCode: "silent_evaluation",
    hypotheses: [{
      conceptCode: "R50.9",
      codeSystem: "https://hl7.org/fhir/sid/icd-10-cm",
      display: "Fever, unspecified",
      probability: null,
      probabilityStatus: "not_calibrated",
      evidenceRefs: ["opaque:evidence:source:001"]
    }],
    idempotencyKey: "clinical-assessment-" + randomUUID()
  };

  const assessment = await createClinicalAssessmentSnapshot(app, assessmentCreate, assessmentInput);
  const assessmentRetry = await createClinicalAssessmentSnapshot(app, assessmentCreate, assessmentInput);
  assert.equal(assessmentRetry.id, assessment.id);
  assert.equal(assessmentRetry.event_id, assessment.event_id);
  assert.equal(assessmentRetry.replayed, true);

  await assert.rejects(
    createClinicalAssessmentSnapshot(app, assessmentCreate, {
      ...assessmentInput,
      modelVersion: "0.1.1"
    }),
    error => error?.code === "IDEMPOTENCY_CONFLICT" || error?.status === 409
  );

  const feedbackInput = {
    assessmentId: assessment.id,
    hypothesisId: assessment.hypotheses[0].hypothesis_id,
    decision: "accepted_as_relevant",
    reasonCode: "clinical_compatibility",
    rationale: "This is clinically relevant for the active differential.",
    evidenceRefs: ["opaque:evidence:source:001"],
    expectedHypothesisSetVersion: 1,
    idempotencyKey: "clinical-feedback-" + randomUUID()
  };
  const feedback = await recordClinicalHypothesisFeedback(app, feedbackWrite, feedbackInput);
  const feedbackRetry = await recordClinicalHypothesisFeedback(app, feedbackWrite, feedbackInput);
  assert.equal(feedbackRetry.id, feedback.id);
  assert.equal(feedbackRetry.replayed, true);
  assert.equal(feedback.resulting_hypothesis_set_version, 2);

  await assert.rejects(
    recordClinicalHypothesisFeedback(app, feedbackWrite, {
      ...feedbackInput,
      idempotencyKey: "clinical-stale-" + randomUUID(),
      expectedHypothesisSetVersion: 1
    }),
    error => error?.status === 409 && error?.code === "EXPECTED_VERSION_CONFLICT"
  );

  const addedFeedback = await recordClinicalHypothesisFeedback(app, feedbackWrite, {
    assessmentId: assessment.id,
    hypothesisId: null,
    decision: "added_by_physician",
    reasonCode: "physician_added_differential",
    rationale: "An additional diagnosis was identified during physician review.",
    evidenceRefs: ["opaque:evidence:source:002"],
    clinicianHypothesis: {
      conceptCode: "B34.9",
      codeSystem: "https://hl7.org/fhir/sid/icd-10-cm",
      display: "Viral infection, unspecified",
      certainty: "possible",
      evidenceRefs: ["opaque:evidence:source:002"]
    },
    expectedHypothesisSetVersion: 2,
    idempotencyKey: "clinical-feedback-add-" + randomUUID()
  });
  assert.equal(addedFeedback.resulting_hypothesis_set_version, 3);

  // Quality purpose never inherits the treatment-only assessment pathway.
  const qualityAssessmentRows = await withAuthorizedTransaction(app, qualityAssessmentRead, client =>
    client.query(
      "SELECT id FROM clinical_intelligence.assessment_snapshots WHERE id = $1",
      [assessment.id]
    )
  );
  assert.equal(qualityAssessmentRows.rowCount, 0);

  // The same actor at another facility has a valid facility role but no access scope to this patient.
  const crossFacilityAssessmentRows = await withAuthorizedTransaction(app, facilityBAssessmentRead, client =>
    client.query(
      "SELECT id FROM clinical_intelligence.assessment_snapshots WHERE id = $1",
      [assessment.id]
    )
  );
  assert.equal(crossFacilityAssessmentRows.rowCount, 0);

  const outcomeInput = {
    encounterId: encounter.id,
    expectedEncounterVersion: encounter.record_version,
    expectedOutcomeVersion: 0,
    signedDischargeDocumentRef: "opaque:clinical-document:discharge:001",
    signedDischargeDocumentVersion: 1,
    diagnosticResolution: "undetermined",
    primaryDiagnosis: null,
    secondaryDiagnoses: [],
    disposition: "home",
    pendingResultRefs: ["opaque:lab-result:pending:001"],
    unresolvedItems: [{
      itemCode: "pending_reference_result",
      taskRef: "opaque:task:follow-up:001",
      safetyRelevance: "time_sensitive",
      dueAt: "2026-12-22T12:00:00.000Z"
    }],
    followUpRequired: true,
    followUpPlanRef: "opaque:follow-up:plan:001",
    idempotencyKey: "clinical-outcome-" + randomUUID()
  };
  await assert.rejects(
    reconcileClinicalOutcome(app, outcomeReconcile, {
      ...outcomeInput,
      followUpRequired: false,
      followUpPlanRef: null,
      idempotencyKey: "clinical-outcome-invalid-pending-" + randomUUID()
    }),
    error => error?.status === 400 && error?.code === "PENDING_RESULTS_REQUIRE_FOLLOW_UP"
  );

  const outcomeV1 = await reconcileClinicalOutcome(app, outcomeReconcile, outcomeInput);
  const outcomeV2 = await reconcileClinicalOutcome(app, outcomeReconcile, {
    ...outcomeInput,
    expectedOutcomeVersion: 1,
    signedDischargeDocumentRef: "opaque:clinical-document:discharge:addendum:001",
    signedDischargeDocumentVersion: 2,
    idempotencyKey: "clinical-outcome-amend-" + randomUUID()
  });
  assert.equal(outcomeV1.record_version, 1);
  assert.equal(outcomeV2.record_version, 2);
  assert.equal(outcomeV2.expected_outcome_version, 1);
  assert.equal(outcomeV2.supersedes_outcome_id, outcomeV1.id);

  await assert.rejects(
    reconcileClinicalOutcome(app, outcomeReconcile, {
      ...outcomeInput,
      expectedOutcomeVersion: 1,
      idempotencyKey: "clinical-outcome-stale-version-" + randomUUID()
    }),
    error => error?.status === 409 && error?.code === "EXPECTED_OUTCOME_VERSION_CONFLICT"
  );

  // A secondary-use principal with a quality scope cannot read this clinical outcome before an active grant exists.
  const outcomeReadBeforeAuthorization = await withAuthorizedTransaction(app, adjudicate, client =>
    client.query(
      "SELECT id FROM clinical_intelligence.outcome_reconciliations WHERE id = $1",
      [outcomeV2.id]
    )
  );
  assert.equal(outcomeReadBeforeAuthorization.rowCount, 0);

  const authorizationInput = {
    patientId: patient.id,
    encounterId: encounter.id,
    sourceOutcomeId: outcomeV2.id,
    useType: "diagnostic_adjudication",
    basisCode: "institutional_quality_authority",
    legalBasisRef: "opaque:legal-basis:quality:001",
    privacyAssessmentRef: "opaque:privacy-assessment:001",
    authorityRecordRef: "opaque:quality-authority:001",
    decisionReasonCode: "approved_quality_review",
    idempotencyKey: "clinical-auth-" + randomUUID()
  };
  const authV1 = await createLearningDataUseAuthorization(app, authorizationManage, authorizationInput);

  const authorizedOutcomeRows = await withAuthorizedTransaction(app, adjudicate, client =>
    client.query(
      "SELECT id, record_version FROM clinical_intelligence.outcome_reconciliations WHERE id = $1",
      [outcomeV2.id]
    )
  );
  assert.equal(authorizedOutcomeRows.rowCount, 1);
  assert.equal(authorizedOutcomeRows.rows[0].record_version, 2);

  const authV2 = await createLearningDataUseAuthorization(app, authorizationManage, {
    ...authorizationInput,
    authorizationChainId: authV1.authorization_chain_id,
    recordVersion: 2,
    supersedesAuthorizationId: authV1.id,
    status: "revoked",
    decisionReasonCode: "revoked_authority_withdrawn",
    idempotencyKey: "clinical-auth-revoke-" + randomUUID()
  });
  assert.equal(authV2.status, "revoked");

  const revokedOutcomeRows = await withAuthorizedTransaction(app, adjudicate, client =>
    client.query(
      "SELECT id FROM clinical_intelligence.outcome_reconciliations WHERE id = $1",
      [outcomeV2.id]
    )
  );
  assert.equal(revokedOutcomeRows.rowCount, 0);

  await assert.rejects(
    createClinicalDiagnosticAdjudication(app, adjudicate, {
      patientId: patient.id,
      encounterId: encounter.id,
      sourceOutcomeId: outcomeV2.id,
      dataUseAuthorizationId: authV1.id,
      diagnosisRef: "opaque:diagnosis:primary:001",
      verdict: "confirmed_against_reference",
      referenceStandard: "histopathology",
      evidenceRefs: ["opaque:evidence:pathology:001"],
      rationale: "The reference pathology report confirms the diagnosis.",
      expectedOutcomeVersion: 2,
      idempotencyKey: "clinical-adjudication-revoked-" + randomUUID()
    }),
    error => error?.status === 403 && error?.code === "DATA_USE_AUTHORIZATION_INACTIVE"
  );

  const authV3 = await createLearningDataUseAuthorization(app, authorizationManage, {
    ...authorizationInput,
    authorizationChainId: authV1.authorization_chain_id,
    recordVersion: 3,
    supersedesAuthorizationId: authV2.id,
    status: "approved",
    decisionReasonCode: "reauthorized_after_review",
    idempotencyKey: "clinical-auth-reauthorize-" + randomUUID()
  });
  assert.equal(authV3.status, "approved");

  const adjudication = await createClinicalDiagnosticAdjudication(app, adjudicate, {
    patientId: patient.id,
    encounterId: encounter.id,
    sourceOutcomeId: outcomeV2.id,
    dataUseAuthorizationId: authV3.id,
    diagnosisRef: "opaque:diagnosis:primary:001",
    verdict: "confirmed_against_reference",
    referenceStandard: "histopathology",
    evidenceRefs: ["opaque:evidence:pathology:001"],
    rationale: "The reference pathology report confirms the diagnosis.",
    expectedOutcomeVersion: 2,
    idempotencyKey: "clinical-adjudication-" + randomUUID()
  });
  assert.equal(adjudication.verdict, "confirmed_against_reference");

  const staleAdjudication = await assert.rejects(
    createClinicalDiagnosticAdjudication(app, adjudicate, {
      patientId: patient.id,
      encounterId: encounter.id,
      sourceOutcomeId: outcomeV2.id,
      dataUseAuthorizationId: authV3.id,
      diagnosisRef: "opaque:diagnosis:primary:001",
      verdict: "confirmed_against_reference",
      referenceStandard: "histopathology",
      evidenceRefs: ["opaque:evidence:pathology:001"],
      rationale: "The reference pathology report confirms the diagnosis.",
      expectedOutcomeVersion: 1,
      idempotencyKey: "clinical-adjudication-stale-" + randomUUID()
    }),
    error => error?.status === 409 && error?.code === "EXPECTED_OUTCOME_VERSION_CONFLICT"
  );
  assert.equal(staleAdjudication, undefined);

  const modelAuthorization = await createLearningDataUseAuthorization(app, authorizationManage, {
    patientId: patient.id,
    encounterId: encounter.id,
    sourceOutcomeId: outcomeV2.id,
    useType: "model_development",
    basisCode: "institutional_quality_authority",
    legalBasisRef: "opaque:legal-basis:model-development:001",
    privacyAssessmentRef: "opaque:privacy-assessment:model-development:001",
    authorityRecordRef: "opaque:quality-authority:model-development:001",
    decisionReasonCode: "approved_model_development",
    idempotencyKey: "clinical-model-auth-" + randomUUID()
  });

  const eligibility = await createLearningEligibilityDecision(app, eligibilityEvaluate, {
    patientId: patient.id,
    encounterId: encounter.id,
    sourceOutcomeId: outcomeV2.id,
    dataUseAuthorizationId: modelAuthorization.id,
    expectedOutcomeVersion: 2,
    useType: "model_development",
    status: "eligible",
    reasonCodes: ["authorized_secondary_use", "reference_adjudicated"],
    eligibilityPolicyRef: "opaque:eligibility-policy:clinical-v1",
    eligibilityPolicyVersion: 1,
    sourceManifestRef: "opaque:source-manifest:clinical-v1",
    diagnosticAdjudicationRefs: [adjudication.id],
    patientLevelPartitionPolicyRef: "opaque:patient-level-partition:v1",
    diagnosticLabelQuality: "confirmed_against_reference",
    datasetRecordRef: "opaque:dataset-record:synthetic:001",
    idempotencyKey: "clinical-eligibility-" + randomUUID()
  });
  assert.equal(eligibility.status, "eligible");
  assert.equal(eligibility.human_governance_review_required, true);

  const staleEligibility = await assert.rejects(
    createLearningEligibilityDecision(app, eligibilityEvaluate, {
      patientId: patient.id,
      encounterId: encounter.id,
      sourceOutcomeId: outcomeV2.id,
      dataUseAuthorizationId: modelAuthorization.id,
      expectedOutcomeVersion: 1,
      useType: "model_development",
      status: "eligible",
      reasonCodes: ["authorized_secondary_use", "reference_adjudicated"],
      eligibilityPolicyRef: "opaque:eligibility-policy:clinical-v1",
      eligibilityPolicyVersion: 1,
      sourceManifestRef: "opaque:source-manifest:clinical-v1",
      diagnosticAdjudicationRefs: [adjudication.id],
      patientLevelPartitionPolicyRef: "opaque:patient-level-partition:v1",
      diagnosticLabelQuality: "confirmed_against_reference",
      datasetRecordRef: "opaque:dataset-record:synthetic:002",
      idempotencyKey: "clinical-eligibility-stale-" + randomUUID()
    }),
    error => error?.status === 409 && error?.code === "EXPECTED_OUTCOME_VERSION_CONFLICT"
  );
  assert.equal(staleEligibility, undefined);

  const eventRows = await admin.query(
    "SELECT aggregate_type, envelope FROM integration.outbox_events " +
    "WHERE tenant_id = $1 AND aggregate_type IN ('clinical_assessment', 'clinical_outcome', 'clinical_learning_governance')",
    [tenantId]
  );
  assert.ok(eventRows.rowCount >= 8);
  for (const row of eventRows.rows) {
    const envelope = JSON.stringify(row.envelope);
    assert.equal(envelope.includes(patient.display_reference), false);
    assert.equal(envelope.includes(subject), false);
    assert.equal(typeof row.envelope.actorid, "string");
    assert.equal(row.envelope.actorid.length, 64);
    assert.equal(envelope.includes("pathology report"), false);
  }

  const treatmentAssessmentHistory = await withAuthorizedTransaction(app, feedbackRead, client =>
    client.query(
      "SELECT count(*)::int AS count FROM clinical_intelligence.hypothesis_feedback_events WHERE assessment_id = $1",
      [assessment.id]
    )
  );
  assert.equal(treatmentAssessmentHistory.rows[0].count, 2);

  const eligibilityReadBack = await withAuthorizedTransaction(app, eligibilityRead, client =>
    client.query(
      "SELECT id, status, expected_outcome_version FROM clinical_intelligence.learning_eligibility_decisions WHERE id = $1",
      [eligibility.id]
    )
  );
  assert.equal(eligibilityReadBack.rowCount, 1);
  assert.equal(eligibilityReadBack.rows[0].expected_outcome_version, 2);

  const adjudicationReadBack = await withAuthorizedTransaction(app, adjudicationRead, client =>
    client.query(
      "SELECT id, verdict FROM clinical_intelligence.diagnostic_adjudications WHERE id = $1",
      [adjudication.id]
    )
  );
  assert.equal(adjudicationReadBack.rowCount, 1);
  assert.equal(adjudicationReadBack.rows[0].verdict, "confirmed_against_reference");

  const runtimeMutationPrivileges = await admin.query(
    "SELECT has_table_privilege('medflow_app', 'clinical_intelligence.assessment_snapshots', 'UPDATE') AS can_update, " +
    "has_table_privilege('medflow_app', 'clinical_intelligence.assessment_snapshots', 'DELETE') AS can_delete"
  );
  assert.equal(runtimeMutationPrivileges.rows[0].can_update, false);
  assert.equal(runtimeMutationPrivileges.rows[0].can_delete, false);

  const appendOnlyTrigger = await admin.query(
    "SELECT count(*)::int AS count FROM pg_trigger " +
    "WHERE tgrelid = 'clinical_intelligence.assessment_snapshots'::regclass " +
    "AND tgname = 'clinical_assessment_append_only' AND NOT tgisinternal"
  );
  assert.equal(appendOnlyTrigger.rows[0].count, 1);

  // Exercise the real Core v1 HTTP router against the same disposable PostgreSQL institution.
  const coreHandler = createCoreV1Handler({
    pool: app,
    verifyAccessToken: async accessToken => {
      if (accessToken !== "syntheticheader.syntheticpayload.syntheticsignature") {
        throw Object.assign(new Error("Invalid synthetic access token"), { status: 401, code: "INVALID_TOKEN" });
      }
      return token;
    }
  });
  const server = createServer((req, res) => {
    void coreHandler(req, res, new URL(req.url, "http://127.0.0.1"));
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseUrl = "http://127.0.0.1:" + server.address().port;

  const apiRequest = async (method, routePath, {
    purpose = "treatment", facilityId = facilityA, body,
    idempotencyKey = "clinical-api-" + randomUUID()
  } = {}) => {
    const response = await fetch(baseUrl + routePath, {
      method,
      headers: {
        authorization: "Bearer syntheticheader.syntheticpayload.syntheticsignature",
        "content-type": "application/json",
        "x-medflow-tenant-id": tenantId,
        "x-medflow-facility-id": facilityId,
        "x-medflow-purpose": purpose,
        "x-correlation-id": randomUUID(),
        "idempotency-key": idempotencyKey
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return { status: response.status, payload: await response.json() };
  };

  const apiAssessmentResponse = await apiRequest(
    "POST",
    "/core/v1/encounters/" + encounter.id + "/clinical-assessments",
    {
      body: {
        patient_id: patient.id,
        model_id: "clinical-reasoning-http",
        model_version: "0.1.0",
        model_artifact_sha256: "c".repeat(64),
        context_snapshot_ref: "opaque:context:http:001",
        context_snapshot_sha256: "d".repeat(64),
        context_as_of: "2026-12-21T13:00:00.000Z",
        knowledge_package_version: "knowledge-package-http-v1",
        uncertainty_status: "not_calibrated",
        intended_use_code: "silent_evaluation",
        hypotheses: [{
          concept_code: "R50.9",
          code_system: "https://hl7.org/fhir/sid/icd-10-cm",
          display: "Fever, unspecified",
          probability_status: "not_calibrated",
          evidence_refs: ["opaque:evidence:http:001"]
        }]
      },
      idempotencyKey: "clinical-http-assessment-" + randomUUID()
    }
  );
  assert.equal(apiAssessmentResponse.status, 201, JSON.stringify(apiAssessmentResponse.payload));
  const apiAssessmentId = apiAssessmentResponse.payload.data.id;
  const apiHypothesisId = apiAssessmentResponse.payload.data.hypotheses[0].hypothesis_id;

  const apiEncounterWorklist = await apiRequest("GET", "/core/v1/encounters?limit=20");
  assert.equal(apiEncounterWorklist.status, 200);
  assert.ok(apiEncounterWorklist.payload.data.some(item => item.id === encounter.id));

  const crossFacilityEncounterWorklist = await apiRequest(
    "GET", "/core/v1/encounters?limit=20", { facilityId: facilityB }
  );
  assert.equal(crossFacilityEncounterWorklist.status, 200);
  assert.equal(crossFacilityEncounterWorklist.payload.data.length, 0);

  const apiEncounterAssessments = await apiRequest(
    "GET", "/core/v1/encounters/" + encounter.id + "/clinical-assessments?limit=20"
  );
  assert.equal(apiEncounterAssessments.status, 200);
  assert.ok(apiEncounterAssessments.payload.data.some(item => item.id === apiAssessmentId));

  const apiAssessmentRead = await apiRequest(
    "GET", "/core/v1/clinical-assessments/" + apiAssessmentId
  );
  assert.equal(apiAssessmentRead.status, 200);
  assert.equal(apiAssessmentRead.payload.data.hypotheses.length, 1);

  const apiFeedback = await apiRequest(
    "POST", "/core/v1/clinical-assessments/" + apiAssessmentId + "/hypothesis-feedback",
    {
      body: {
        hypothesis_id: apiHypothesisId,
        decision: "accepted_as_relevant",
        reason_code: "clinical_compatibility",
        rationale: "The physician considers this hypothesis relevant.",
        evidence_refs: ["opaque:evidence:http:001"],
        expected_hypothesis_set_version: 1
      }
    }
  );
  assert.equal(apiFeedback.status, 201, JSON.stringify(apiFeedback.payload));
  assert.equal(apiFeedback.payload.data.resulting_hypothesis_set_version, 2);

  const apiAssessmentReadAfterFeedback = await apiRequest(
    "GET", "/core/v1/clinical-assessments/" + apiAssessmentId
  );
  assert.equal(apiAssessmentReadAfterFeedback.status, 200);
  assert.equal(apiAssessmentReadAfterFeedback.payload.data.physician_feedback.length, 1);

  const spoofedIdentityBody = await apiRequest(
    "POST", "/core/v1/clinical-assessments/" + apiAssessmentId + "/hypothesis-feedback",
    {
      body: {
        hypothesis_id: apiHypothesisId,
        decision: "accepted_as_relevant",
        reason_code: "clinical_compatibility",
        evidence_refs: ["opaque:evidence:http:001"],
        expected_hypothesis_set_version: 2,
        actor_subject: subject
      }
    }
  );
  assert.equal(spoofedIdentityBody.status, 400);
  assert.equal(spoofedIdentityBody.payload.error.code, "UNKNOWN_FIELD");

  const apiOutcomeResponse = await apiRequest(
    "POST",
    "/core/v1/encounters/" + encounter.id + "/clinical-outcome-reconciliations",
    {
      body: {
        expected_encounter_version: encounter.record_version,
        expected_outcome_version: 2,
        signed_discharge_document_ref: "opaque:clinical-document:http-discharge:001",
        signed_discharge_document_version: 1,
        diagnostic_resolution: "undetermined",
        primary_diagnosis: null,
        secondary_diagnoses: [],
        disposition: "home",
        pending_result_refs: ["opaque:lab-result:http-pending:001"],
        unresolved_items: [{
          item_code: "pending_reference_result",
          task_ref: "opaque:task:http-follow-up:001",
          safety_relevance: "time_sensitive",
          due_at: "2026-12-23T12:00:00.000Z"
        }],
        follow_up_required: true,
        follow_up_plan_ref: "opaque:follow-up:http-plan:001"
      }
    }
  );
  assert.equal(apiOutcomeResponse.status, 201, JSON.stringify(apiOutcomeResponse.payload));
  const apiOutcomeId = apiOutcomeResponse.payload.data.id;

  const apiOutcomeRead = await apiRequest(
    "GET", "/core/v1/clinical-outcomes/" + apiOutcomeId
  );
  assert.equal(apiOutcomeRead.status, 200);
  assert.equal(apiOutcomeRead.payload.data.diagnostic_resolution, "undetermined");

  const apiLatestOutcome = await apiRequest(
    "GET", "/core/v1/encounters/" + encounter.id + "/clinical-outcomes/latest"
  );
  assert.equal(apiLatestOutcome.status, 200);
  assert.equal(apiLatestOutcome.payload.data.id, apiOutcomeId);
  assert.equal(apiLatestOutcome.payload.data.record_version, 3);

  const staleOutcomeResponse = await apiRequest(
    "POST",
    "/core/v1/encounters/" + encounter.id + "/clinical-outcome-reconciliations",
    {
      body: {
        expected_encounter_version: encounter.record_version,
        expected_outcome_version: 2,
        signed_discharge_document_ref: "opaque:document:stale-outcome:001",
        signed_discharge_document_version: 1,
        diagnostic_resolution: "undetermined",
        primary_diagnosis: null,
        secondary_diagnoses: [],
        disposition: "home",
        pending_result_refs: [],
        unresolved_items: [],
        follow_up_required: false
      }
    }
  );
  assert.equal(staleOutcomeResponse.status, 409);
  assert.equal(staleOutcomeResponse.payload.error.code, "EXPECTED_OUTCOME_VERSION_CONFLICT");

  const apiAuthorizationResponse = await apiRequest(
    "POST", "/core/v1/clinical-outcomes/" + apiOutcomeId + "/data-use-authorizations",
    {
      purpose: "quality",
      body: {
        patient_id: patient.id,
        encounter_id: encounter.id,
        use_type: "diagnostic_adjudication",
        basis_code: "institutional_quality_authority",
        legal_basis_ref: "opaque:legal-basis:http-quality:001",
        privacy_assessment_ref: "opaque:privacy-assessment:http:001",
        authority_record_ref: "opaque:quality-authority:http:001",
        decision_reason_code: "approved_quality_review"
      }
    }
  );
  assert.equal(apiAuthorizationResponse.status, 201, JSON.stringify(apiAuthorizationResponse.payload));
  const apiAuthorizationId = apiAuthorizationResponse.payload.data.id;

  const apiAdjudication = await apiRequest(
    "POST", "/core/v1/clinical-outcomes/" + apiOutcomeId + "/diagnostic-adjudications",
    {
      purpose: "quality",
      body: {
        patient_id: patient.id,
        encounter_id: encounter.id,
        data_use_authorization_id: apiAuthorizationId,
        diagnosis_ref: "opaque:diagnosis:http:001",
        verdict: "supported_without_definitive_reference",
        reference_standard: "predefined_clinical_criteria",
        evidence_refs: ["opaque:evidence:clinical-criteria:http:001"],
        rationale: "The available predefined clinical criteria support the diagnosis, although a definitive reference is not yet available.",
        expected_outcome_version: 3
      }
    }
  );
  assert.equal(apiAdjudication.status, 201, JSON.stringify(apiAdjudication.payload));

  const apiModelAuthorization = await apiRequest(
    "POST", "/core/v1/clinical-outcomes/" + apiOutcomeId + "/data-use-authorizations",
    {
      purpose: "quality",
      body: {
        patient_id: patient.id,
        encounter_id: encounter.id,
        use_type: "model_development",
        basis_code: "institutional_quality_authority",
        legal_basis_ref: "opaque:legal-basis:http-model:001",
        privacy_assessment_ref: "opaque:privacy-assessment:http-model:001",
        authority_record_ref: "opaque:quality-authority:http-model:001",
        decision_reason_code: "approved_model_development"
      }
    }
  );
  assert.equal(apiModelAuthorization.status, 201, JSON.stringify(apiModelAuthorization.payload));

  const apiEligibility = await apiRequest(
    "POST", "/core/v1/clinical-outcomes/" + apiOutcomeId + "/learning-eligibility-evaluations",
    {
      purpose: "quality",
      body: {
        patient_id: patient.id,
        encounter_id: encounter.id,
        data_use_authorization_id: apiModelAuthorization.payload.data.id,
        expected_outcome_version: 3,
        use_type: "model_development",
        status: "eligible",
        reason_codes: ["authorized_secondary_use", "label_quality_reviewed"],
        eligibility_policy_ref: "opaque:eligibility-policy:http-v1",
        eligibility_policy_version: 1,
        source_manifest_ref: "opaque:source-manifest:http-v1",
        diagnostic_adjudication_refs: [apiAdjudication.payload.data.id],
        patient_level_partition_policy_ref: "opaque:partition-policy:http-v1",
        diagnostic_label_quality: "adjudicated_supported",
        dataset_record_ref: "opaque:dataset-record:http:001"
      }
    }
  );
  assert.equal(apiEligibility.status, 201, JSON.stringify(apiEligibility.payload));

  const apiEligibilityRead = await apiRequest(
    "GET", "/core/v1/clinical-outcomes/" + apiOutcomeId + "/learning-eligibility",
    { purpose: "quality" }
  );
  assert.equal(apiEligibilityRead.status, 200);
  assert.equal(apiEligibilityRead.payload.data.length, 1);

  const wrongPurposeAuthorization = await apiRequest(
    "POST", "/core/v1/clinical-outcomes/" + apiOutcomeId + "/data-use-authorizations",
    {
      purpose: "treatment",
      body: {
        patient_id: patient.id,
        encounter_id: encounter.id,
        use_type: "quality_evaluation",
        basis_code: "institutional_quality_authority",
        legal_basis_ref: "opaque:legal-basis:wrong-purpose:001",
        privacy_assessment_ref: "opaque:privacy-assessment:wrong-purpose:001",
        authority_record_ref: "opaque:quality-authority:wrong-purpose:001",
        decision_reason_code: "approved_quality_review"
      }
    }
  );
  assert.equal(wrongPurposeAuthorization.status, 403);
});
