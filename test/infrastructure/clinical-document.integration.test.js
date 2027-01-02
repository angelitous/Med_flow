import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createPostgresPool } from "../../src/infrastructure/postgres/pool.js";
import { resolveAuthorizationContext } from "../../src/infrastructure/identity/resolve-authorization-context.js";
import { sha256Canonical } from "../../src/integration/domain-events.js";
import { createPatient, createEncounter } from "../../src/patient-administration/repository.js";
import {
  createClinicalDocument, getClinicalDocument, submitClinicalDocument,
  reviewClinicalDocument, signClinicalDocument, amendClinicalDocument
} from "../../src/clinical-documentation/clinical-document-repository.js";
import {
  createClinicalDocumentConfiguration, reviseClinicalDocumentConfiguration,
  approveClinicalDocumentConfiguration, activateClinicalDocumentConfiguration
} from "../../src/clinical-documentation/clinical-configuration-repository.js";
import {
  createClinicalAuthoritySource, getClinicalAuthoritySource, reviseClinicalAuthoritySource,
  verifyClinicalAuthoritySource, activateClinicalAuthoritySource, suspendClinicalAuthoritySource
} from "../../src/clinical-documentation/clinical-authority-source-repository.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const runtimeUrl = process.env.MEDFLOW_DATABASE_URL;

test("clinical document draft, independent review, verified signature and amendment are durable", {
  skip: !adminUrl || !runtimeUrl ? "requires a disposable PostgreSQL service and MEDFLOW_TEST_ADMIN_DATABASE_URL/MEDFLOW_DATABASE_URL" : false
}, async t => {
  const admin = new Pool({ connectionString: adminUrl, max: 2, application_name: "medflow-clinical-document-admin-test" });
  const app = createPostgresPool({ ...process.env, MEDFLOW_DB_POOL_MAX: "4" }, {
    applicationName: "medflow-clinical-document-runtime-test"
  });
  t.after(async () => {
    await app.end();
    await admin.end();
  });

  const tenantId = randomUUID();
  const facilityId = randomUUID();
  const issuer = "https://issuer.medflow.clinical-document.test/";
  const authorSubject = "synthetic-document-author-" + randomUUID();
  const reviewerSubject = "synthetic-document-reviewer-" + randomUUID();
  const signerSubject = "synthetic-document-signer-" + randomUUID();
  const makeToken = subject => Object.freeze({
    issuer, subject, tokenJti: randomUUID(), clientId: "medflow-clinical-test",
    expiresAt: Math.floor(Date.now() / 1000) + 600
  });
  const authorToken = makeToken(authorSubject);
  const reviewerToken = makeToken(reviewerSubject);
  const signerToken = makeToken(signerSubject);

  await admin.query(
    "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, 'Synthetic clinical-document institution')",
    [tenantId, "doc-" + tenantId.slice(0, 8)]
  );
  await admin.query(
    "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1, $2, 'doc-facility', 'Synthetic document facility')",
    [tenantId, facilityId]
  );

  for (const [subject, displayName] of [
    [authorSubject, "Synthetic document author"],
    [reviewerSubject, "Synthetic independent reviewer"],
    [signerSubject, "Synthetic authorized signer"]
  ]) {
    await admin.query(
      "INSERT INTO identity.principals (issuer, subject, display_name) VALUES ($1, $2, $3)",
      [issuer, subject, displayName]
    );
    await admin.query(
      "INSERT INTO identity.tenant_memberships (tenant_id, issuer, subject) VALUES ($1, $2, $3)",
      [tenantId, issuer, subject]
    );
    await admin.query(
      "INSERT INTO identity.facility_memberships (tenant_id, facility_id, issuer, subject) VALUES ($1, $2, $3, $4)",
      [tenantId, facilityId, issuer, subject]
    );
  }

  const serviceId = randomUUID();
  await admin.query(
    `INSERT INTO organization.hospital_services (
       tenant_id,facility_id,id,service_code,name,service_type,status,
       created_by_issuer,created_by_subject,
       approved_by_issuer,approved_by_subject,approved_at,
       activated_by_issuer,activated_by_subject,activated_at
     ) VALUES ($1,$2,$3,'DOC_MED','Synthetic Documentation Medicine','clinical','active',$4,$5,$4,$5,now(),$4,$5,now())`,
    [tenantId, facilityId, serviceId, issuer, authorSubject]
  );

  const actorRoles = [
    {
      subject: authorSubject,
      role: "document_author",
      permissions: [
        "patient.create", "encounter.create", "patient.care_team.initial_intake",
        "clinical.document.create", "clinical.document.read",
        "clinical.document.revise", "clinical.document.submit", "clinical.document.review", "clinical.document.amend",
        "clinical.configuration.create", "clinical.configuration.read", "clinical.configuration.revise",
        "clinical.configuration.source.create", "clinical.configuration.source.revise", "clinical.configuration.source.verify"
      ]
    },
    {
      subject: reviewerSubject,
      role: "document_reviewer",
      permissions: ["clinical.document.read", "clinical.document.review",
        "clinical.configuration.read", "clinical.configuration.approve", "clinical.configuration.activate",
        "clinical.configuration.source.read", "clinical.configuration.source.verify",
        "clinical.configuration.source.activate", "clinical.configuration.source.suspend"]
    },
    {
      subject: signerSubject,
      role: "document_signer",
      permissions: ["clinical.document.read", "clinical.document.sign"]
    }
  ];

  for (const item of actorRoles) {
    await admin.query(
      "INSERT INTO identity.role_bindings (tenant_id, facility_id, issuer, subject, role_code) VALUES ($1, $2, $3, $4, $5)",
      [tenantId, facilityId, issuer, item.subject, item.role]
    );
    for (const permission of item.permissions) {
      await admin.query(
        `INSERT INTO identity.role_permission_grants (
           tenant_id, role_code, permission_code, purpose_code, policy_version,
           approved_by_issuer, approved_by_subject, approved_at
         ) VALUES ($1,$2,$3,'treatment','synthetic-document-policy-v1',$4,$5,now())`,
        [tenantId, item.role, permission, issuer, authorSubject]
      );
    }
  }

  await admin.query(
    `INSERT INTO identity.workforce_assignments (
       tenant_id,facility_id,id,issuer,subject,service_id,workforce_role_code,
       authorization_role_code,status,valid_from,created_by_issuer,created_by_subject,
       approved_by_issuer,approved_by_subject,approved_at
     ) VALUES ($1,$2,$3,$4,$5,$6,'attending_physician','document_author','active',now()-interval '1 hour',$4,$5,$4,$5,now())`,
    [tenantId, facilityId, randomUUID(), issuer, authorSubject, serviceId]
  );

  const resolve = (verifiedToken, permissionCode, useClinicalService = false) => resolveAuthorizationContext({
    pool: app, verifiedToken, tenantId, facilityId,
    purposeCode: "treatment", permissionCode,
    serviceId: ["patient.create", "encounter.create"].includes(permissionCode) ||
      (useClinicalService && permissionCode.startsWith("clinical.document.")) ? serviceId : null
  });
  const patientCreateContext = await resolve(authorToken, "patient.create");
  const encounterCreateContext = await resolve(authorToken, "encounter.create");
  const authorCreateContext = await resolve(authorToken, "clinical.document.create", true);
  const authorReadContext = await resolve(authorToken, "clinical.document.read", true);
  const authorSubmitContext = await resolve(authorToken, "clinical.document.submit", true);
  const authorReviewContext = await resolve(authorToken, "clinical.document.review", true);
  const authorAmendContext = await resolve(authorToken, "clinical.document.amend", true);
  const reviewerContext = await resolve(reviewerToken, "clinical.document.review");
  const authorConfigurationCreateContext = await resolve(authorToken, "clinical.configuration.create");
  const authorConfigurationReviseContext = await resolve(authorToken, "clinical.configuration.revise");
  const reviewerConfigurationApproveContext = await resolve(reviewerToken, "clinical.configuration.approve");
  const reviewerConfigurationActivateContext = await resolve(reviewerToken, "clinical.configuration.activate");
  const authorSourceCreateContext = await resolve(authorToken, "clinical.configuration.source.create");
  const authorSourceVerifyContext = await resolve(authorToken, "clinical.configuration.source.verify");
  const authorSourceReviseContext = await resolve(authorToken, "clinical.configuration.source.revise");
  const reviewerSourceReadContext = await resolve(reviewerToken, "clinical.configuration.source.read");
  const reviewerSourceVerifyContext = await resolve(reviewerToken, "clinical.configuration.source.verify");
  const reviewerSourceActivateContext = await resolve(reviewerToken, "clinical.configuration.source.activate");
  const reviewerSourceSuspendContext = await resolve(reviewerToken, "clinical.configuration.source.suspend");
  const signerContext = await resolve(signerToken, "clinical.document.sign");

  const patient = await createPatient(app, patientCreateContext, {
    idempotencyKey: randomUUID(), correlationId: randomUUID()
  });
  const encounter = await createEncounter(app, encounterCreateContext, {
    patientId: patient.id, idempotencyKey: randomUUID(), correlationId: randomUUID()
  });

  const draft = {
    document_type: "progress_note",
    title: "Synthetic progression note",
    synthetic: true,
    content: {
      sections: {
        subjective: "Synthetic test content only.",
        objective: "No real patient measurements.",
        assessment: "Synthetic evaluation placeholder.",
        plan: "No clinical action is generated by this test."
      }
    },
    source_evidence_refs: []
  };
  const created = await createClinicalDocument(app, authorCreateContext, {
    encounterId: encounter.id, command: draft,
    idempotencyKey: "clinical-document-create-0001", correlationId: randomUUID()
  });
  assert.equal(created.status, "draft");
  assert.equal(created.revision.revision_number, 1);
  assert.equal(created.revision.evidence_count, 0);

  const submitted = await submitClinicalDocument(app, authorSubmitContext, {
    documentId: created.document_id, expectedVersion: 1,
    idempotencyKey: randomUUID(), correlationId: randomUUID()
  });
  assert.equal(submitted.status, "in_review");
  assert.equal(submitted.record_version, 2);

  await assert.rejects(
    reviewClinicalDocument(app, authorReviewContext, {
      documentId: created.document_id, expectedVersion: 2, decision: "approve",
      reasonCode: "author_cannot_review", idempotencyKey: randomUUID(), correlationId: randomUUID()
    }),
    error => error.code === "SELF_REVIEW_FORBIDDEN" && error.status === 409
  );

  const approved = await reviewClinicalDocument(app, reviewerContext, {
    documentId: created.document_id, expectedVersion: 2,
    decision: "approve", reasonCode: "independent_review",
    idempotencyKey: randomUUID(), correlationId: randomUUID()
  });
  assert.equal(approved.status, "approved");
  assert.equal(approved.record_version, 3);

  const signingRefs = {
    documentId: created.document_id,
    expectedVersion: 3,
    credentialRef: "synthetic-credential-ref-001",
    attestationRef: "synthetic-attestation-ref-001",
    idempotencyKey: randomUUID(),
    correlationId: randomUUID()
  };
  await assert.rejects(
    signClinicalDocument(app, signerContext, signingRefs),
    error => error.code === "CLINICAL_ATTESTATION_NOT_CONFIGURED" && error.status === 503
  );

  const syntheticVerifier = async input => ({
    verified: true,
    signerIssuer: input.actor.issuer,
    signerSubject: input.actor.subject,
    credentialRef: input.credentialRef,
    attestationRef: input.attestationRef,
    providerCode: "synthetic-test-attestor",
    contentSha256: input.contentSha256,
    evidenceManifestSha256: input.evidenceManifestSha256,
    verifiedAt: new Date().toISOString()
  });
  const signed = await signClinicalDocument(app, signerContext, {
    ...signingRefs,
    idempotencyKey: randomUUID(),
    verifyClinicalAttestation: syntheticVerifier
  });
  assert.equal(signed.status, "signed");
  assert.equal(signed.revision_number, 1);
  assert.equal(signed.provider_code, "synthetic-test-attestor");

  const amended = await amendClinicalDocument(app, authorAmendContext, {
    documentId: created.document_id,
    expectedVersion: 4,
    reasonCode: "correction_after_review",
    command: {
      synthetic: true,
      content: {
        sections: {
          subjective: "Synthetic corrected content only.",
          objective: "No real patient measurements.",
          assessment: "Updated synthetic evaluation placeholder.",
          plan: "No clinical action is generated by this test."
        }
      },
      source_evidence_refs: []
    },
    idempotencyKey: randomUUID(),
    correlationId: randomUUID()
  });
  assert.equal(amended.status, "amended");
  assert.equal(amended.revision.revision_number, 2);

  const snapshot = await getClinicalDocument(app, authorReadContext, {
    documentId: created.document_id, correlationId: randomUUID()
  });
  assert.equal(snapshot.document.status, "amended");
  assert.equal(snapshot.document.current_revision_number, 2);
  assert.equal(snapshot.revisions.length, 2);
  assert.equal(snapshot.revisions[0].revision_reason_code, "initial_draft");
  assert.equal(snapshot.revisions[1].revision_reason_code, "correction_after_review");
  assert.equal(snapshot.signatures.length, 1);
  assert.equal(snapshot.signatures[0].revision_number, 1);
  assert.equal(snapshot.signatures[0].verification_status, "verified");

  const configurationEffectiveFrom = new Date(Date.now() - 60_000).toISOString();
  const authoritySource = version => ({
    source_code: "synthetic-documentation-policy-source",
    source_type: "institutional_policy",
    jurisdiction: "institutional",
    source_identifier: "SYN-DOC-SOURCE-" + version,
    title: "Synthetic institutional documentation policy source v" + version,
    issuing_authority: "Synthetic governance committee",
    official_uri: "https://example.invalid/institutional-policy/" + version,
    document_register_ref: "urn:medflow:synthetic-document-register:policy-" + version,
    source_document_sha256: (version === 1 ? "b" : "c").repeat(64),
    publication_date: "2026-01-01",
    effective_from: configurationEffectiveFrom,
    effective_until: null,
    default_locator: "section 1"
  });
  const sourceV1 = await createClinicalAuthoritySource(
    app, authorSourceCreateContext, authoritySource(1),
    { idempotencyKey: "clinical-authority-source-create-v1", correlationId: randomUUID() }
  );
  assert.equal(sourceV1.status, "draft");
  await assert.rejects(
    verifyClinicalAuthoritySource(app, authorSourceVerifyContext, sourceV1.id, {
      expectedVersion: 1,
      verification: {
        verification_method: "institutional_document_register",
        verification_evidence_ref: "urn:medflow:synthetic-verification:self",
        verification_note: "The source creator cannot verify their own institutional source."
      },
      idempotencyKey: randomUUID(), correlationId: randomUUID()
    }),
    error => error.code === "AUTHORIZATION_DENIED" || error.code === "INDEPENDENT_SOURCE_VERIFICATION_REQUIRED"
  );
  const verifiedSourceV1 = await verifyClinicalAuthoritySource(
    app, reviewerSourceVerifyContext, sourceV1.id, {
      expectedVersion: 1,
      verification: {
        verification_method: "institutional_document_register",
        verification_evidence_ref: "urn:medflow:synthetic-verification:policy-v1",
        verification_note: "Compared the synthetic register entry and the exact archived test-document digest."
      },
      idempotencyKey: "clinical-authority-source-verify-v1", correlationId: randomUUID()
    }
  );
  assert.equal(verifiedSourceV1.status, "verified");
  const activeSourceV1 = await activateClinicalAuthoritySource(
    app, reviewerSourceActivateContext, sourceV1.id,
    { expectedVersion: 1, idempotencyKey: "clinical-authority-source-activate-v1", correlationId: randomUUID() }
  );
  assert.equal(activeSourceV1.status, "active");
  const templateConfiguration = version => ({
    artifact_type: "template",
    artifact_code: "synthetic-progress-note",
    document_type: "progress_note",
    service_id: null,
    target_role_code: null,
    schema_version: "medflow.clinical-document-template.v1",
    effective_from: configurationEffectiveFrom,
    effective_until: null,
    content: {
      title: "Synthetic institutional progress note v" + version,
      sections: [{
        section_code: "subjective",
        label: "Subjective",
        required: true,
        allowed_states: ["present", "unknown", "not_assessed", "not_applicable", "patient_declined", "unavailable", "needs_clarification"],
        input_modes: ["free_text", "structured_form", "imported_source"]
      }]
    }
  });
  const policyConfiguration = (artifactCode, source, sourceVersion) => ({
    artifact_type: "policy",
    artifact_code: artifactCode,
    document_type: "progress_note",
    service_id: null,
    target_role_code: null,
    schema_version: "medflow.clinical-document-policy.v1",
    authority_class: "institution_policy",
    authority_reference: source.source_identifier,
    source_title: source.title,
    issuing_body: source.issuing_authority,
    source_uri: source.official_uri,
    authority_source_id: sourceV1.id,
    authority_source_version: sourceVersion,
    authority_locator: "section 1",
    effective_from: configurationEffectiveFrom,
    effective_until: null,
    content: {
      statement: "Synthetic policy content for automated tests only; it is not clinical guidance.",
      policy_points: ["Require an independent human review before signing."]
    }
  });
  const initialTemplate = await createClinicalDocumentConfiguration(
    app, authorConfigurationCreateContext, templateConfiguration(1),
    { idempotencyKey: "clinical-template-create-v1", correlationId: randomUUID() }
  );
  const initialPolicy = await createClinicalDocumentConfiguration(
    app, authorConfigurationCreateContext, policyConfiguration("synthetic-documentation-v1", authoritySource(1), 1),
    { idempotencyKey: "clinical-policy-create-v1", correlationId: randomUUID() }
  );
  for (const configuration of [initialTemplate, initialPolicy]) {
    const approvedConfiguration = await approveClinicalDocumentConfiguration(
      app, reviewerConfigurationApproveContext, configuration.id,
      { expectedVersion: 1, idempotencyKey: randomUUID(), correlationId: randomUUID() }
    );
    assert.equal(approvedConfiguration.status, "approved");
    const activeConfiguration = await activateClinicalDocumentConfiguration(
      app, reviewerConfigurationActivateContext, configuration.id,
      { expectedVersion: 1, idempotencyKey: randomUUID(), correlationId: randomUUID() }
    );
    assert.equal(activeConfiguration.status, "active");
  }

  const clinicalEvolution = {
    patient_ref: patient.id,
    encounter_ref: encounter.id,
    note_type: "daily_inpatient_evolution",
    template_ref: "template:synthetic-progress-note",
    template_version: 1,
    input_modes: ["free_text"],
    policy_ref: "policy:synthetic-documentation-v1",
    expected_encounter_version: encounter.record_version,
    source_refs: ["capture-session:synthetic-evolution-001"],
    sections: [{
      section_code: "subjective",
      state: "unknown",
      content: "",
      evidence_refs: [],
      exception_reason_code: "not_assessed"
    }],
    review_state: "draft",
    idempotency_key: "clinical-evolution-create-0001",
    human_review_required: true
  };
  const evolutionDocument = await createClinicalDocument(app, authorCreateContext, {
    encounterId: encounter.id,
    command: {
      document_type: "progress_note",
      title: "Synthetic clinical-evolution contract fixture",
      synthetic: true,
      clinical_evolution: clinicalEvolution
    },
    idempotencyKey: "clinical-evolution-document-0001",
    correlationId: randomUUID()
  });
  assert.equal(evolutionDocument.status, "draft");
  const persistedEvolution = await admin.query(
    `SELECT content, content_sha256
       FROM clinical.document_revisions
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='treatment'
        AND document_id=$3 AND revision_number=1`,
    [tenantId, facilityId, evolutionDocument.document_id]
  );
  assert.equal(persistedEvolution.rowCount, 1);
  assert.deepEqual(persistedEvolution.rows[0].content.clinical_evolution.snapshot, clinicalEvolution);
  const v1Resolution = persistedEvolution.rows[0].content.clinical_evolution.configuration_resolution;
  assert.equal(persistedEvolution.rows[0].content.clinical_evolution.template_policy_resolution, "resolved");
  assert.equal(v1Resolution.template.version, 1);
  assert.equal(v1Resolution.template.ref, "synthetic-progress-note");
  assert.equal(v1Resolution.policy.version, 1);
  assert.equal(v1Resolution.policy.authority_class, "institution_policy");
  assert.equal(v1Resolution.policy.authority_source.version, 1);
  assert.equal(v1Resolution.policy.authority_source.source_identifier, "SYN-DOC-SOURCE-1");
  assert.equal(v1Resolution.policy.authority_source.verification_method, "institutional_document_register");
  assert.equal(v1Resolution.policy.authority_source.source_document_sha256, "b".repeat(64));
  assert.equal(v1Resolution.policy.authority_locator, "section 1");
  assert.equal(v1Resolution.policy_execution, "not_executed_authority_reference_only");
  assert.match(v1Resolution.template.content_sha256, /^[a-f0-9]{64}$/);
  assert.match(v1Resolution.policy.content_sha256, /^[a-f0-9]{64}$/);
  assert.match(persistedEvolution.rows[0].content_sha256, /^[a-f0-9]{64}$/);

  const revisedTemplate = await reviseClinicalDocumentConfiguration(
    app, authorConfigurationReviseContext, initialTemplate.id, templateConfiguration(2),
    { expectedVersion: 1, idempotencyKey: "clinical-template-revise-v2", correlationId: randomUUID() }
  );
  assert.equal(revisedTemplate.version, 2);
  const revisedSource = await reviseClinicalAuthoritySource(
    app, authorSourceReviseContext, sourceV1.id, authoritySource(2),
    { expectedVersion: 1, idempotencyKey: "clinical-authority-source-revise-v2", correlationId: randomUUID() }
  );
  assert.equal(revisedSource.version, 2);
  const verifiedSourceV2 = await verifyClinicalAuthoritySource(
    app, reviewerSourceVerifyContext, sourceV1.id, {
      expectedVersion: 2,
      verification: {
        verification_method: "institutional_document_register",
        verification_evidence_ref: "urn:medflow:synthetic-verification:policy-v2",
        verification_note: "Compared the updated synthetic register entry and the exact archived test-document digest."
      },
      idempotencyKey: "clinical-authority-source-verify-v2", correlationId: randomUUID()
    }
  );
  assert.equal(verifiedSourceV2.status, "verified");
  const activeSourceV2 = await activateClinicalAuthoritySource(
    app, reviewerSourceActivateContext, sourceV1.id,
    { expectedVersion: 2, idempotencyKey: "clinical-authority-source-activate-v2", correlationId: randomUUID() }
  );
  assert.equal(activeSourceV2.status, "active");
  const sourceHistory = await getClinicalAuthoritySource(app, reviewerSourceReadContext, sourceV1.id, {
    correlationId: randomUUID()
  });
  assert.equal(sourceHistory.active_version, 2);
  assert.equal(sourceHistory.revisions.find(revision => revision.version === 1).status, "superseded");
  const secondPolicy = await createClinicalDocumentConfiguration(
    app, authorConfigurationCreateContext, policyConfiguration("synthetic-documentation-v2", authoritySource(2), 2),
    { idempotencyKey: "clinical-policy-create-v2", correlationId: randomUUID() }
  );
  const secondPolicyApproved = await approveClinicalDocumentConfiguration(
    app, reviewerConfigurationApproveContext, secondPolicy.id,
    { expectedVersion: 1, idempotencyKey: randomUUID(), correlationId: randomUUID() }
  );
  assert.equal(secondPolicyApproved.status, "approved");
  await activateClinicalDocumentConfiguration(
    app, reviewerConfigurationActivateContext, secondPolicy.id,
    { expectedVersion: 1, idempotencyKey: randomUUID(), correlationId: randomUUID() }
  );
  const revisedTemplateApproved = await approveClinicalDocumentConfiguration(
    app, reviewerConfigurationApproveContext, initialTemplate.id,
    { expectedVersion: 2, idempotencyKey: randomUUID(), correlationId: randomUUID() }
  );
  assert.equal(revisedTemplateApproved.status, "approved");
  const revisedTemplateActivated = await activateClinicalDocumentConfiguration(
    app, reviewerConfigurationActivateContext, initialTemplate.id,
    { expectedVersion: 2, idempotencyKey: randomUUID(), correlationId: randomUUID() }
  );
  assert.equal(revisedTemplateActivated.status, "active");

  const authoredEvolution = {
    contract_version: 2,
    patient_ref: patient.id,
    encounter_ref: encounter.id,
    note_type: "daily_inpatient_evolution",
    template_ref: "template:synthetic-progress-note",
    template_version: 2,
    input_modes: ["free_text"],
    policy_ref: "policy:synthetic-documentation-v2",
    expected_encounter_version: encounter.record_version,
    source_refs: ["capture-session:synthetic-authored-source-001"],
    sections: [{
      section_code: "subjective",
      state: "present",
      content: "Synthetic manually authored observation; not independently verified.",
      evidence_refs: [],
      authored_input_mode: "free_text"
    }],
    review_state: "draft",
    idempotency_key: "clinical-evolution-v2-authored-0001",
    human_review_required: true
  };
  const authoredDocument = await createClinicalDocument(app, authorCreateContext, {
    encounterId: encounter.id,
    command: {
      document_type: "progress_note",
      title: "Synthetic authored-source provenance fixture",
      synthetic: true,
      clinical_evolution: authoredEvolution
    },
    idempotencyKey: "clinical-evolution-v2-authored-doc-0001",
    correlationId: randomUUID()
  });
  assert.equal(authoredDocument.status, "draft");
  assert.equal(authoredDocument.revision.evidence_count, 0);
  const authoredConfigurationSnapshot = await admin.query(
    `SELECT content, content_sha256
       FROM clinical.document_revisions
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='treatment'
        AND document_id=$3 AND revision_number=1`,
    [tenantId, facilityId, authoredDocument.document_id]
  );
  assert.equal(authoredConfigurationSnapshot.rowCount, 1);
  const authoredConfiguration = authoredConfigurationSnapshot.rows[0].content.clinical_evolution.configuration_resolution;
  assert.equal(authoredConfiguration.template.version, 2);
  assert.equal(authoredConfiguration.policy.ref, "synthetic-documentation-v2");
  assert.equal(authoredConfiguration.policy.authority_class, "institution_policy");
  assert.equal(sha256Canonical(authoredConfigurationSnapshot.rows[0].content),
    authoredConfigurationSnapshot.rows[0].content_sha256);

  const withdrawnSource = await suspendClinicalAuthoritySource(
    app, reviewerSourceSuspendContext, sourceV1.id, {
      expectedVersion: 2,
      status: "withdrawn",
      reason: "The synthetic institutional register record was withdrawn for regression testing.",
      idempotencyKey: "clinical-authority-source-withdraw-v2",
      correlationId: randomUUID()
    }
  );
  assert.equal(withdrawnSource.status, "withdrawn");
  const blockedEvolution = structuredClone(authoredEvolution);
  blockedEvolution.idempotency_key = "clinical-evolution-blocked-after-source-withdrawal";
  const blockedDocumentCommand = {
    document_type: "progress_note",
    title: "Synthetic blocked policy source fixture",
    synthetic: true,
    clinical_evolution: blockedEvolution
  };
  await assert.rejects(
    createClinicalDocument(app, authorCreateContext, {
      encounterId: encounter.id,
      command: blockedDocumentCommand,
      idempotencyKey: "clinical-evolution-source-withdrawal-blocked",
      correlationId: randomUUID()
    }),
    error => error.code === "CLINICAL_POLICY_NOT_RESOLVED" && error.status === 409
  );

  const authoredRevision = await admin.query(
    `SELECT content, content_sha256
       FROM clinical.document_revisions
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='treatment'
        AND document_id=$3 AND revision_number=1`,
    [tenantId, facilityId, authoredDocument.document_id]
  );
  assert.equal(authoredRevision.rowCount, 1);
  const authoredContent = authoredRevision.rows[0].content;
  assert.deepEqual(authoredContent.clinical_evolution.snapshot, authoredEvolution);
  assert.equal(sha256Canonical(authoredContent), authoredRevision.rows[0].content_sha256);
  assert.equal(authoredContent.clinical_evolution.authored_sources.length, 1);

  const authoredSourceRows = await admin.query(
    `SELECT section_code, input_mode, assertion_kind, source_ref, assertion_sha256,
        contract_version, authored_by_issuer, authored_by_subject, client_id, captured_at
       FROM clinical.document_authored_sources
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code='treatment'
        AND document_id=$3 AND revision_number=1`,
    [tenantId, facilityId, authoredDocument.document_id]
  );
  assert.equal(authoredSourceRows.rowCount, 1);
  assert.equal(authoredSourceRows.rows[0].section_code, "subjective");
  assert.equal(authoredSourceRows.rows[0].input_mode, "free_text");
  assert.equal(authoredSourceRows.rows[0].assertion_kind, "clinician_authored_assertion");
  assert.equal(authoredSourceRows.rows[0].contract_version, 2);
  assert.equal(authoredSourceRows.rows[0].authored_by_issuer, issuer);
  assert.equal(authoredSourceRows.rows[0].authored_by_subject, authorSubject);
  assert.match(authoredSourceRows.rows[0].assertion_sha256, /^[a-f0-9]{64}$/);
  assert.match(
    authoredSourceRows.rows[0].source_ref,
    /^urn:medflow:clinical-document-authored:[0-9a-f-]{36}:[a-f0-9]{64}$/
  );
  assert.deepEqual(
    authoredContent.clinical_evolution.authored_sources[0].source_ref,
    authoredSourceRows.rows[0].source_ref
  );
});
