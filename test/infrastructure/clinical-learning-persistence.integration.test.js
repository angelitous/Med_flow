import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl = process.env.MEDFLOW_DATABASE_URL;

async function withRuntimeContext(pool, context, callback) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL ROLE medflow_app");
    await client.query(
      "SELECT set_config('medflow.actor_issuer', $1, true), " +
      "set_config('medflow.actor_subject', $2, true), " +
      "set_config('medflow.tenant_id', $3, true), " +
      "set_config('medflow.facility_id', $4, true), " +
      "set_config('medflow.purpose_code', $5, true), " +
      "set_config('medflow.permission_code', $6, true)",
      [
        context.actorIssuer,
        context.actorSubject,
        context.tenantId,
        context.facilityId,
        context.purposeCode,
        context.permissionCode
      ]
    );
    const result = await callback(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
}

test("clinical learning persistence enforces tenant/facility/purpose RLS and append-only history", {
  skip: !adminUrl || !runtimeUrl
    ? "requires a disposable PostgreSQL service and MEDFLOW_TEST_ADMIN_DATABASE_URL/MEDFLOW_DATABASE_URL"
    : false
}, async () => {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 2,
    application_name: "medflow-clinical-learning-admin-test"
  });
  const app = createPostgresPool(
    { ...process.env, MEDFLOW_DB_POOL_MAX: "3" },
    { applicationName: "medflow-clinical-learning-runtime-test" }
  );

  const tenantId = randomUUID();
  const facilityId = randomUUID();
  const otherFacilityId = randomUUID();
  const otherTenantId = randomUUID();
  const otherTenantFacilityId = randomUUID();
  const patientId = randomUUID();
  const encounterId = randomUUID();
  const actorIssuer = "https://issuer.medflow.test/";
  const actorSubject = "clinical-learning-actor-" + randomUUID();
  const otherActorSubject = "clinical-learning-other-actor-" + randomUUID();

  const context = (purposeCode, permissionCode, overrides = {}) => ({
    tenantId,
    facilityId,
    actorIssuer,
    actorSubject,
    purposeCode,
    permissionCode,
    ...overrides
  });

  try {
    await admin.query(
      "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, $3), ($4, $5, $6)",
      [
        tenantId, "learning-" + tenantId.slice(0, 8), "Synthetic learning institution",
        otherTenantId, "learning-" + otherTenantId.slice(0, 8), "Other synthetic institution"
      ]
    );
    await admin.query(
      "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES " +
      "($1, $2, 'learning-main', 'Learning main facility'), " +
      "($1, $3, 'learning-other', 'Learning other facility'), " +
      "($4, $5, 'learning-tenant-b', 'Other tenant facility')",
      [tenantId, facilityId, otherFacilityId, otherTenantId, otherTenantFacilityId]
    );
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES " +
      "($1, $2, 'Synthetic clinical learning actor'), " +
      "($1, $3, 'Synthetic different actor')",
      [actorIssuer, actorSubject, otherActorSubject]
    );
    await admin.query(
      "INSERT INTO patient_administration.patients " +
      "(tenant_id, id, display_reference, created_by_issuer, created_by_subject) " +
      "VALUES ($1, $2, $3, $4, $5)",
      [tenantId, patientId, "CL-" + patientId.slice(0, 12), actorIssuer, actorSubject]
    );

    for (const purposeCode of ["treatment", "quality", "research"]) {
      await admin.query(
        "INSERT INTO patient_administration.patient_access_scopes " +
        "(tenant_id, patient_id, facility_id, purpose_code, granted_by_issuer, granted_by_subject) " +
        "VALUES ($1, $2, $3, $4, $5, $6)",
        [tenantId, patientId, facilityId, purposeCode, actorIssuer, actorSubject]
      );
    }
    await admin.query(
      "INSERT INTO patient_administration.encounters " +
      "(tenant_id, id, facility_id, patient_id, purpose_code, created_by_issuer, created_by_subject) " +
      "VALUES ($1, $2, $3, $4, 'treatment', $5, $6)",
      [tenantId, encounterId, facilityId, patientId, actorIssuer, actorSubject]
    );

    const predictionId = randomUUID();
    const predictionRef = "opaque:prediction:" + predictionId;
    const snapshotSha = "a".repeat(64);
    const modelSha = "b".repeat(64);
    const predictionSha = "c".repeat(64);

    await withRuntimeContext(app, context("treatment", "clinical.intelligence.assessment.create"), client =>
      client.query(
        "INSERT INTO clinical_intelligence.prediction_snapshots (" +
        "tenant_id, facility_id, id, patient_id, encounter_id, pathway_code, pathway_version, " +
        "patient_context_snapshot_ref, patient_context_snapshot_sha256, context_as_of, " +
        "model_id, model_version, model_artifact_sha256, intended_use_code, prediction_payload, " +
        "prediction_payload_sha256, evidence_refs, generated_by_issuer, generated_by_subject" +
        ") VALUES ($1,$2,$3,$4,$5,'differential.v1','1.0'," +
        "$6,$7,now() - interval '1 minute','clinical-model','1.0.0',$8," +
        "'differential_navigation',$9::jsonb,$10,'[]'::jsonb,$11,$12)",
        [
          tenantId, facilityId, predictionId, patientId, encounterId,
          "opaque:context:snapshot:001", snapshotSha, modelSha,
          JSON.stringify({ hypotheses: [{ ref: "opaque:hypothesis:001", score: 0.42 }] }),
          predictionSha, actorIssuer, actorSubject
        ]
      )
    );

    const visiblePrediction = await withRuntimeContext(
      app, context("treatment", "clinical.intelligence.assessment.read"),
      client => client.query(
        "SELECT id FROM clinical_intelligence.prediction_snapshots WHERE id = $1",
        [predictionId]
      )
    );
    assert.equal(visiblePrediction.rowCount, 1);

    const crossFacilityPrediction = await withRuntimeContext(
      app,
      context("treatment", "clinical.intelligence.assessment.read", { facilityId: otherFacilityId }),
      client => client.query(
        "SELECT id FROM clinical_intelligence.prediction_snapshots WHERE id = $1",
        [predictionId]
      )
    );
    assert.equal(crossFacilityPrediction.rowCount, 0);

    const crossTenantPrediction = await withRuntimeContext(
      app,
      context("treatment", "clinical.intelligence.assessment.read", {
        tenantId: otherTenantId,
        facilityId: otherTenantFacilityId
      }),
      client => client.query(
        "SELECT id FROM clinical_intelligence.prediction_snapshots WHERE id = $1",
        [predictionId]
      )
    );
    assert.equal(crossTenantPrediction.rowCount, 0);

    const feedbackId = randomUUID();
    const feedbackValues = [
      tenantId, facilityId, feedbackId, patientId, encounterId, predictionId,
      "opaque:hypothesis:001", "accepted_as_relevant", "clinical_compatibility",
      "Findings are compatible with the proposed hypothesis.",
      JSON.stringify(["opaque:evidence:001"]), 1, "learning-feedback-000001",
      "d".repeat(64), actorIssuer, actorSubject
    ];
    await withRuntimeContext(app, context("treatment", "clinical.intelligence.hypothesis.feedback"), client =>
      client.query(
        "INSERT INTO clinical_intelligence.hypothesis_feedback_events (" +
        "tenant_id, facility_id, id, patient_id, encounter_id, prediction_id, hypothesis_ref, " +
        "decision, reason_code, rationale, evidence_refs, expected_hypothesis_set_version, " +
        "idempotency_key, request_sha256, recorded_by_issuer, recorded_by_subject" +
        ") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16)",
        feedbackValues
      )
    );

    await assert.rejects(
      withRuntimeContext(app, context("treatment", "clinical.intelligence.hypothesis.feedback"), client =>
        client.query(
          "INSERT INTO clinical_intelligence.hypothesis_feedback_events (" +
          "tenant_id, facility_id, id, patient_id, encounter_id, prediction_id, hypothesis_ref, " +
          "decision, reason_code, rationale, evidence_refs, expected_hypothesis_set_version, " +
          "idempotency_key, request_sha256, recorded_by_issuer, recorded_by_subject" +
          ") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16)",
          [tenantId, facilityId, randomUUID(), patientId, encounterId, predictionId,
            "opaque:hypothesis:001", "accepted_as_relevant", "clinical_compatibility",
            "Findings are compatible with the proposed hypothesis.",
            JSON.stringify(["opaque:evidence:001"]), 1, "learning-feedback-000002",
            "e".repeat(64), actorIssuer, otherActorSubject]
        )
      ),
      error => error.code === "42501"
    );

    const outcomeId = randomUUID();
    await withRuntimeContext(app, context("treatment", "clinical.outcome.reconcile"), client =>
      client.query(
        "INSERT INTO clinical_intelligence.clinical_outcomes (" +
        "tenant_id, facility_id, id, patient_id, encounter_id, outcome_version, " +
        "signed_discharge_document_ref, signed_discharge_document_sha256, diagnostic_resolution, " +
        "primary_diagnosis, secondary_diagnoses, disposition, pending_result_refs, unresolved_items, " +
        "follow_up_required, expected_encounter_version, idempotency_key, request_sha256, " +
        "reconciled_by_issuer, reconciled_by_subject" +
        ") VALUES ($1,$2,$3,$4,$5,1,'opaque:clinical-document:discharge-001',$6,'diagnosis_established'," +
        "$7::jsonb,'[]'::jsonb,'home','[]'::jsonb,'[]'::jsonb,false,1,$8,$9,$10,$11)",
        [
          tenantId, facilityId, outcomeId, patientId, encounterId, "f".repeat(64),
          JSON.stringify({
            concept_code: "J18.9",
            code_system: "https://hl7.org/fhir/sid/icd-10-cm",
            display: "Pneumonia",
            certainty: "probable",
            evidence_refs: ["opaque:evidence:001"]
          }),
          "learning-outcome-000001", "1".repeat(64), actorIssuer, actorSubject
        ]
      )
    );

    const adjudicationId = randomUUID();
    await withRuntimeContext(app, context("research", "clinical.outcome.adjudicate"), client =>
      client.query(
        "INSERT INTO clinical_intelligence.diagnostic_adjudications (" +
        "tenant_id, facility_id, id, patient_id, encounter_id, purpose_code, outcome_id, outcome_version, " +
        "diagnosis_ref, verdict, reference_standard, evidence_refs, rationale, idempotency_key, " +
        "request_sha256, reviewed_by_issuer, reviewed_by_subject" +
        ") VALUES ($1,$2,$3,$4,$5,'research',$6,1,'opaque:diagnosis:001'," +
        "'confirmed_against_reference','histopathology',$7::jsonb,$8,$9,$10,$11,$12)",
        [
          tenantId, facilityId, adjudicationId, patientId, encounterId, outcomeId,
          JSON.stringify(["opaque:pathology-report:001"]),
          "Reference pathology report satisfies the prespecified standard.",
          "learning-adjudication-00001", "2".repeat(64), actorIssuer, actorSubject
        ]
      )
    );

    const eligibilityId = randomUUID();
    await withRuntimeContext(app, context("research", "clinical.learning.eligibility.evaluate"), async client => {
      await client.query(
        "INSERT INTO clinical_intelligence.learning_eligibility_decisions (" +
        "tenant_id, facility_id, id, patient_id, encounter_id, purpose_code, outcome_id, outcome_version, " +
        "use_type, status, reason_codes, eligibility_policy_ref, eligibility_policy_version, " +
        "data_use_authorization_ref, privacy_assessment_ref, source_manifest_ref, " +
        "patient_level_partition_policy_ref, diagnostic_label_quality, " +
        "idempotency_key, request_sha256, evaluated_by_issuer, evaluated_by_subject" +
        ") VALUES ($1,$2,$3,$4,$5,'research',$6,1,'model_development','eligible',$7::jsonb," +
        "'opaque:eligibility-policy:001',1,'opaque:data-use-authorization:001'," +
        "'opaque:privacy-assessment:001','opaque:source-manifest:001'," +
        "'opaque:patient-partition-policy:v1','confirmed_against_reference',$8,$9,$10,$11)",
        [
          tenantId, facilityId, eligibilityId, patientId, encounterId, outcomeId,
          JSON.stringify(["approved_research_use"]),
          "learning-eligibility-00001", "3".repeat(64), actorIssuer, actorSubject
        ]
      );
      await client.query(
        "INSERT INTO clinical_intelligence.learning_eligibility_adjudication_links (" +
        "tenant_id, facility_id, patient_id, encounter_id, purpose_code, " +
        "learning_eligibility_decision_id, diagnostic_adjudication_id, linked_by_issuer, linked_by_subject" +
        ") VALUES ($1,$2,$3,$4,'research',$5,$6,$7,$8)",
        [tenantId, facilityId, patientId, encounterId, eligibilityId, adjudicationId, actorIssuer, actorSubject]
      );
    });

    const missingAdjudicationEligibilityId = randomUUID();
    await assert.rejects(
      withRuntimeContext(app, context("research", "clinical.learning.eligibility.evaluate"), client =>
        client.query(
          "INSERT INTO clinical_intelligence.learning_eligibility_decisions (" +
          "tenant_id, facility_id, id, patient_id, encounter_id, purpose_code, outcome_id, outcome_version, " +
          "use_type, status, reason_codes, eligibility_policy_ref, eligibility_policy_version, " +
          "data_use_authorization_ref, privacy_assessment_ref, source_manifest_ref, " +
          "patient_level_partition_policy_ref, diagnostic_label_quality, " +
          "idempotency_key, request_sha256, evaluated_by_issuer, evaluated_by_subject" +
          ") VALUES ($1,$2,$3,$4,$5,'research',$6,1,'model_development','eligible',$7::jsonb," +
          "'opaque:eligibility-policy:001',1,'opaque:data-use-authorization:001'," +
          "'opaque:privacy-assessment:001','opaque:source-manifest:001'," +
          "'opaque:patient-partition-policy:v1','adjudicated_supported',$8,$9,$10,$11)",
          [
            tenantId, facilityId, missingAdjudicationEligibilityId, patientId, encounterId, outcomeId,
            JSON.stringify(["approved_research_use"]),
            "learning-eligibility-no-adj-0001", "4".repeat(64), actorIssuer, actorSubject
          ]
        )
      ),
      error => error.code === "23514"
    );

    const visibleEligibility = await withRuntimeContext(
      app, context("research", "clinical.learning.eligibility.read"),
      client => client.query(
        "SELECT id, status FROM clinical_intelligence.learning_eligibility_decisions WHERE id = $1",
        [eligibilityId]
      )
    );
    assert.equal(visibleEligibility.rowCount, 1);
    assert.equal(visibleEligibility.rows[0].status, "eligible");
    const linkedAdjudications = await withRuntimeContext(
      app, context("research", "clinical.learning.eligibility.read"),
      client => client.query(
        "SELECT diagnostic_adjudication_id FROM clinical_intelligence.learning_eligibility_adjudication_links " +
        "WHERE learning_eligibility_decision_id = $1",
        [eligibilityId]
      )
    );
    assert.equal(linkedAdjudications.rowCount, 1);
    assert.equal(linkedAdjudications.rows[0].diagnostic_adjudication_id, adjudicationId);

    const wrongPurposeRead = await withRuntimeContext(
      app, context("quality", "clinical.learning.eligibility.read"),
      client => client.query(
        "SELECT id FROM clinical_intelligence.learning_eligibility_decisions WHERE id = $1",
        [eligibilityId]
      )
    );
    assert.equal(wrongPurposeRead.rowCount, 0);

    const appMutationContext = context("treatment", "clinical.intelligence.assessment.read");
    await assert.rejects(
      withRuntimeContext(app, appMutationContext, client =>
        client.query(
          "UPDATE clinical_intelligence.prediction_snapshots SET model_version = 'tampered' WHERE id = $1",
          [predictionId]
        )
      ),
      error => error.code === "42501"
    );
    await assert.rejects(
      withRuntimeContext(app, appMutationContext, client =>
        client.query(
          "DELETE FROM clinical_intelligence.prediction_snapshots WHERE id = $1",
          [predictionId]
        )
      ),
      error => error.code === "42501"
    );

    await assert.rejects(
      admin.query(
        "UPDATE clinical_intelligence.prediction_snapshots SET model_version = 'tampered' WHERE id = $1",
        [predictionId]
      ),
      error => error.code === "55000"
    );
    await assert.rejects(
      admin.query(
        "DELETE FROM clinical_intelligence.diagnostic_adjudications WHERE id = $1",
        [adjudicationId]
      ),
      error => error.code === "55000"
    );

    const privileges = await admin.query(
      "SELECT " +
      "has_table_privilege('medflow_app', 'clinical_intelligence.prediction_snapshots', 'UPDATE') AS can_update, " +
      "has_table_privilege('medflow_app', 'clinical_intelligence.prediction_snapshots', 'DELETE') AS can_delete, " +
      "has_table_privilege('medflow_app', 'clinical_intelligence.prediction_snapshots', 'TRUNCATE') AS can_truncate"
    );
    assert.deepEqual(privileges.rows[0], {
      can_update: false,
      can_delete: false,
      can_truncate: false
    });

    const rls = await admin.query(
      "SELECT c.relrowsecurity, c.relforcerowsecurity " +
      "FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace " +
      "WHERE n.nspname = 'clinical_intelligence' AND c.relname = 'learning_eligibility_decisions'"
    );
    assert.equal(rls.rows[0].relrowsecurity, true);
    assert.equal(rls.rows[0].relforcerowsecurity, true);
  } finally {
    await app.end();
    await admin.end();
  }
});
