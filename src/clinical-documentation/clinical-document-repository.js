import { randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { createDomainEvent, appendOutboxEvent, sha256Canonical } from "../integration/domain-events.js";
import { resolveWorkflowEvidence } from "../workflow/evidence-resolver.js";
import {
  assertClinicalDocumentDraft, assertClinicalReasonCode, assertExpectedVersion,
  assertAttestationReferences
} from "./clinical-document-contract.js";
import { assertClinicalEvolutionContext } from "./clinical-evolution-contract.js";
import { resolveClinicalDocumentConfiguration } from "./clinical-configuration-repository.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  throw error;
}

function assertUuid(name, value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    fail(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    fail(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}

function assertCorrelationId(value) {
  assertUuid("correlation_id", value);
}

function iso(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

async function beginCommand(client, context, commandType, idempotencyKey, requestSha256) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, requestSha256]
  );
  if (inserted.rowCount === 1) return { replayed: false };

  const existing = await client.query(
    `SELECT request_sha256, response_payload
       FROM identity.command_idempotency
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5
      FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Clinical-document idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestSha256) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Clinical-document idempotency response is missing");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishCommand(client, context, commandType, idempotencyKey, response) {
  const result = await client.query(
    `UPDATE identity.command_idempotency SET response_payload=$6::jsonb
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Clinical-document command response could not be committed");
}

async function writeAudit(client, context, {
  action, resourceType = "clinical_document", resourceId = null, correlationId, outcome = "allowed"
}) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      outcome, context.policyVersion, correlationId
    ]
  );
}

function assertPermission(context, permission) {
  if (context.permissionCode !== permission) {
    fail(403, "AUTHORIZATION_DENIED", permission + " permission is required");
  }
}

async function loadDocument(client, context, documentId, { lock = false } = {}) {
  const result = await client.query(
    `SELECT id, patient_id, encounter_id, document_type, title, status,
        current_revision_number, record_version, created_by_issuer, created_by_subject,
        updated_by_issuer, updated_by_subject, created_at, updated_at, synthetic_only
       FROM clinical.documents
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
      ${lock ? "FOR UPDATE" : ""}`,
    [context.tenantId, context.facilityId, context.purposeCode, documentId]
  );
  if (result.rowCount !== 1) fail(404, "CLINICAL_DOCUMENT_NOT_FOUND", "Clinical document was not found");
  return result.rows[0];
}

async function resolveEvidenceSet(client, context, {
  evidenceRefs, patientId, encounterId
}) {
  const refs = [...evidenceRefs].sort();
  const evidence = [];

  for (const evidenceRef of refs) {
    const result = await client.query(
      `SELECT te.id, te.evidence_ref, te.evidence_type, te.source_resource_id,
          te.source_subresource_key, te.source_sha256, te.source_version, te.source_state,
          te.source_reviewed_by_issuer, te.source_reviewed_by_subject, te.source_reviewed_at,
          wi.patient_id, wi.encounter_id, t.status AS task_status
         FROM workflow.task_evidence te
         JOIN workflow.tasks t
           ON t.tenant_id=te.tenant_id AND t.facility_id=te.facility_id
          AND t.purpose_code=te.purpose_code AND t.id=te.task_id
         JOIN workflow.instances wi
           ON wi.tenant_id=t.tenant_id AND wi.facility_id=t.facility_id
          AND wi.purpose_code=t.purpose_code AND wi.id=t.workflow_instance_id
        WHERE te.tenant_id=$1 AND te.facility_id=$2 AND te.purpose_code=$3
          AND te.evidence_ref=$4 AND t.status='completed'
          AND wi.patient_id=$5 AND wi.encounter_id=$6
        ORDER BY te.attached_at DESC
        LIMIT 1`,
      [context.tenantId, context.facilityId, context.purposeCode, evidenceRef, patientId, encounterId]
    );
    if (result.rowCount !== 1) {
      fail(409, "CLINICAL_EVIDENCE_NOT_AVAILABLE", "Evidence must be attached to a completed task in the same patient encounter");
    }
    const row = result.rows[0];
    const current = await resolveWorkflowEvidence(client, context, {
      evidenceRef, patientId, encounterId
    });
    if (
      current.source_sha256 !== row.source_sha256 ||
      current.source_version !== row.source_version ||
      current.source_state !== row.source_state ||
      current.source_resource_id !== row.source_resource_id ||
      current.source_subresource_key !== row.source_subresource_key ||
      current.evidence_type !== row.evidence_type ||
      current.source_reviewed_by_issuer !== row.source_reviewed_by_issuer ||
      current.source_reviewed_by_subject !== row.source_reviewed_by_subject ||
      iso(current.source_reviewed_at) !== iso(row.source_reviewed_at)
    ) {
      fail(409, "CLINICAL_EVIDENCE_SOURCE_CHANGED", "Evidence no longer matches its reviewed source snapshot");
    }
    evidence.push({
      taskEvidenceId: row.id,
      evidenceRef,
      evidenceType: row.evidence_type,
      sourceResourceId: row.source_resource_id,
      sourceSubresourceKey: row.source_subresource_key,
      sourceSha256: row.source_sha256,
      sourceVersion: row.source_version
    });
  }

  const manifest = evidence.map(item => ({
    evidence_ref: item.evidenceRef,
    evidence_type: item.evidenceType,
    source_resource_id: item.sourceResourceId,
    source_subresource_key: item.sourceSubresourceKey,
    source_sha256: item.sourceSha256,
    source_version: item.sourceVersion
  }));
  return {
    evidence,
    manifest,
    manifestSha256: sha256Canonical(manifest)
  };
}

async function revalidateRevisionEvidence(client, context, document, revisionNumber) {
  const rows = await client.query(
    `SELECT de.evidence_ref, de.task_evidence_id, de.source_sha256, de.source_version
       FROM clinical.document_evidence de
      WHERE de.tenant_id=$1 AND de.facility_id=$2 AND de.purpose_code=$3
        AND de.document_id=$4 AND de.revision_number=$5
      ORDER BY de.evidence_ref`,
    [context.tenantId, context.facilityId, context.purposeCode, document.id, revisionNumber]
  );
  const resolved = await resolveEvidenceSet(client, context, {
    evidenceRefs: rows.rows.map(row => row.evidence_ref),
    patientId: document.patient_id,
    encounterId: document.encounter_id
  });
  if (resolved.evidence.length !== rows.rowCount) {
    fail(409, "CLINICAL_EVIDENCE_MANIFEST_MISMATCH", "Clinical document evidence manifest is incomplete");
  }
  for (const current of resolved.evidence) {
    const stored = rows.rows.find(row => row.evidence_ref === current.evidenceRef);
    if (!stored || stored.source_sha256 !== current.sourceSha256 || stored.source_version !== current.sourceVersion) {
      fail(409, "CLINICAL_EVIDENCE_SOURCE_CHANGED", "Clinical document evidence has changed since this revision was authored");
    }
  }
  return resolved;
}

async function writeRevision(client, context, {
  document, revisionNumber, supersedesRevisionNumber, normalizedDraft, revisionReasonCode, correlationId
}) {
  const resolved = await resolveEvidenceSet(client, context, {
    evidenceRefs: normalizedDraft.evidenceRefs,
    patientId: document.patient_id,
    encounterId: document.encounter_id
  });
  const authoredSources = (normalizedDraft.clinicalEvolution?.authored_sections ?? []).map(section => {
    const id = randomUUID();
    const capturedAt = new Date();
    const clientId = typeof context.clientId === "string" && context.clientId.length > 0
      ? context.clientId.slice(0, 256)
      : null;
    const assertionSha256 = sha256Canonical({
      document_id: document.id,
      revision_number: revisionNumber,
      section_code: section.section_code,
      input_mode: section.input_mode,
      content: section.content,
      authored_by_issuer: context.actorIssuer,
      authored_by_subject: context.actorSubject,
      client_id: clientId,
      captured_at: capturedAt.toISOString()
    });
    return {
      id,
      documentId: document.id,
      revisionNumber,
      sectionCode: section.section_code,
      inputMode: section.input_mode,
      assertionSha256,
      sourceRef: `urn:medflow:clinical-document-authored:${id}:${assertionSha256}`,
      authoredByIssuer: context.actorIssuer,
      authoredBySubject: context.actorSubject,
      clientId,
      capturedAt
    };
  });
  const revisionContent = structuredClone(normalizedDraft.content);
  if (normalizedDraft.clinicalEvolution) {
    const evolution = normalizedDraft.clinicalEvolution.snapshot;
    const configurationResolution = await resolveClinicalDocumentConfiguration(client, context, {
      templateRef: evolution.template_ref,
      templateVersion: evolution.template_version,
      policyRef: evolution.policy_ref,
      documentType: normalizedDraft.noteDocumentType,
      clinicalEvolution: normalizedDraft.clinicalEvolution
    });
    revisionContent.clinical_evolution.template_policy_resolution = "resolved";
    revisionContent.clinical_evolution.configuration_resolution = configurationResolution;
  }
  if (authoredSources.length > 0) {
    revisionContent.clinical_evolution.authored_sources = authoredSources.map(source => ({
      source_ref: source.sourceRef,
      section_code: source.sectionCode,
      input_mode: source.inputMode,
      assertion_kind: "clinician_authored_assertion",
      assertion_sha256: source.assertionSha256,
      authored_by_issuer: source.authoredByIssuer,
      authored_by_subject: source.authoredBySubject,
      client_id: source.clientId,
      captured_at: source.capturedAt.toISOString()
    }));
  }
  const contentSha256 = sha256Canonical(revisionContent);
  await client.query(
    `INSERT INTO clinical.document_revisions (
       tenant_id, facility_id, purpose_code, document_id, revision_number,
       supersedes_revision_number, revision_reason_code, content, content_sha256, evidence_manifest_sha256,
       authored_by_issuer, authored_by_subject, synthetic_only
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,true)`,
    [
      context.tenantId, context.facilityId, context.purposeCode, document.id,
      revisionNumber, supersedesRevisionNumber, revisionReasonCode, JSON.stringify(revisionContent),
      contentSha256, resolved.manifestSha256, context.actorIssuer, context.actorSubject
    ]
  );

  for (const source of authoredSources) {
    await client.query(
      `INSERT INTO clinical.document_authored_sources (
         tenant_id, facility_id, purpose_code, id, document_id, revision_number,
         section_code, input_mode, assertion_kind, source_ref, assertion_sha256,
         contract_version, authored_by_issuer, authored_by_subject, client_id, captured_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'clinician_authored_assertion',$9,$10,2,$11,$12,$13,$14)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, source.id,
        source.documentId, source.revisionNumber, source.sectionCode, source.inputMode,
        source.sourceRef, source.assertionSha256, source.authoredByIssuer,
        source.authoredBySubject, source.clientId, source.capturedAt
      ]
    );
  }

  for (const item of resolved.evidence) {
    await client.query(
      `INSERT INTO clinical.document_evidence (
         tenant_id, facility_id, purpose_code, document_id, revision_number,
         task_evidence_id, evidence_ref, source_sha256, source_version,
         attached_by_issuer, attached_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, document.id,
        revisionNumber, item.taskEvidenceId, item.evidenceRef, item.sourceSha256,
        item.sourceVersion, context.actorIssuer, context.actorSubject
      ]
    );
  }

  await writeAudit(client, context, {
    action: "create", resourceType: "clinical_document_revision",
    resourceId: document.id, correlationId
  });
  return {
    revision_number: revisionNumber,
    content_sha256: contentSha256,
    evidence_manifest_sha256: resolved.manifestSha256,
    evidence_count: resolved.evidence.length
  };
}

async function publishDocumentEvent(client, context, document, eventType, correlationId) {
  const event = createDomainEvent(context, {
    aggregateType: "clinical_document",
    aggregateId: document.id,
    aggregateVersion: document.record_version,
    eventType,
    correlationId
  });
  await appendOutboxEvent(client, context, event);
  return event;
}

async function getDocumentSnapshot(client, context, documentId) {
  const document = await loadDocument(client, context, documentId);
  const revisions = await client.query(
    `SELECT id, revision_number, supersedes_revision_number, revision_reason_code, content, content_sha256,
        evidence_manifest_sha256, authored_by_issuer, authored_by_subject, authored_at
       FROM clinical.document_revisions
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND document_id=$4
      ORDER BY revision_number`,
    [context.tenantId, context.facilityId, context.purposeCode, documentId]
  );
  const evidence = await client.query(
    `SELECT revision_number, evidence_ref, source_sha256, source_version, attached_by_issuer,
        attached_by_subject, attached_at
       FROM clinical.document_evidence
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND document_id=$4
      ORDER BY revision_number, evidence_ref`,
    [context.tenantId, context.facilityId, context.purposeCode, documentId]
  );
  const authoredSources = await client.query(
    `SELECT revision_number, section_code, input_mode, assertion_kind, source_ref,
        assertion_sha256, contract_version, authored_by_issuer, authored_by_subject,
        client_id, captured_at
       FROM clinical.document_authored_sources
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND document_id=$4
      ORDER BY revision_number, section_code`,
    [context.tenantId, context.facilityId, context.purposeCode, documentId]
  );
  const reviews = await client.query(
    `SELECT revision_number, decision, reason_code, reviewed_content_sha256,
        reviewer_issuer, reviewer_subject, reviewed_at
       FROM clinical.document_reviews
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND document_id=$4
      ORDER BY reviewed_at, id`,
    [context.tenantId, context.facilityId, context.purposeCode, documentId]
  );
  const signatures = await client.query(
    `SELECT revision_number, signer_issuer, signer_subject, credential_ref, provider_code,
        attestation_ref, signed_content_sha256, evidence_manifest_sha256,
        verification_status, verified_at
       FROM clinical.document_signatures
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND document_id=$4
      ORDER BY verified_at, id`,
    [context.tenantId, context.facilityId, context.purposeCode, documentId]
  );
  return {
    document,
    revisions: revisions.rows,
    evidence: evidence.rows,
    authored_sources: authoredSources.rows,
    reviews: reviews.rows,
    signatures: signatures.rows
  };
}

export async function createClinicalDocument(pool, context, {
  encounterId, command, idempotencyKey, correlationId
}) {
  if (context.permissionCode !== "clinical.document.create") {
    fail(403, "AUTHORIZATION_DENIED", "Clinical-document create permission is required");
  }
  assertUuid("encounter_id", encounterId);
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  const draft = assertClinicalDocumentDraft(command);
  const requestSha = sha256Canonical({ encounterId, draft });
  const commandType = "clinical.document.create";

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, commandType, idempotencyKey, requestSha);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    const encounter = await client.query(
      `SELECT patient_id, status, record_version
         FROM patient_administration.encounters
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND purpose_code=$4`,
      [context.tenantId, context.facilityId, encounterId, context.purposeCode]
    );
    if (encounter.rowCount !== 1) fail(404, "ENCOUNTER_NOT_FOUND", "Encounter was not found in this authorized scope");
    if (draft.clinicalEvolution) {
      assertClinicalEvolutionContext(draft.clinicalEvolution, {
        patientId: encounter.rows[0].patient_id,
        encounterId,
        encounterVersion: encounter.rows[0].record_version
      });
    }
    if (!["registered", "in_progress", "on_hold"].includes(encounter.rows[0].status)) {
      fail(409, "ENCOUNTER_NOT_ACTIVE", "A new clinical document cannot be created for a terminal encounter");
    }

    const documentId = randomUUID();
    await client.query(
      `INSERT INTO clinical.documents (
         tenant_id, facility_id, purpose_code, id, patient_id, encounter_id,
         document_type, title, status, current_revision_number, record_version,
         created_by_issuer, created_by_subject, updated_by_issuer, updated_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',1,1,$9,$10,$9,$10)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, documentId,
        encounter.rows[0].patient_id, encounterId, draft.documentType, draft.title,
        context.actorIssuer, context.actorSubject
      ]
    );
    const document = {
      id: documentId,
      patient_id: encounter.rows[0].patient_id,
      encounter_id: encounterId,
      record_version: 1
    };
    const revision = await writeRevision(client, context, {
      document, revisionNumber: 1, supersedesRevisionNumber: null,
      normalizedDraft: draft, revisionReasonCode: "initial_draft", correlationId
    });
    await writeAudit(client, context, {
      action: "create", resourceType: "clinical_document", resourceId: documentId, correlationId
    });
    const event = await publishDocumentEvent(client, context, document, "com.medflow.clinical-document.created.v1", correlationId);
    const response = { document_id: documentId, status: "draft", record_version: 1, revision, event_id: event.id };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function getClinicalDocument(pool, context, {
  documentId, correlationId = randomUUID()
}) {
  if (!context.permissionCode.startsWith("clinical.document.")) {
    fail(403, "AUTHORIZATION_DENIED", "Clinical-document read permission is required");
  }
  assertUuid("document_id", documentId);
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const snapshot = await getDocumentSnapshot(client, context, documentId);
    await writeAudit(client, context, {
      action: "read", resourceType: "clinical_document", resourceId: documentId, correlationId
    });
    return snapshot;
  });
}

async function changeDocumentRevision(pool, context, {
  documentId, command, expectedVersion, reasonCode, idempotencyKey, correlationId, mode
}) {
  const permission = mode === "amend" ? "clinical.document.amend" : "clinical.document.revise";
  const commandType = mode === "amend" ? "clinical.document.amend" : "clinical.document.revise";
  assertPermission(context, permission);
  assertUuid("document_id", documentId);
  assertCorrelationId(correlationId);
  assertIdempotencyKey(idempotencyKey);
  assertExpectedVersion(expectedVersion);
  const draft = assertClinicalDocumentDraft(command, { allowDocumentType: false });
  const revisionReasonCode = mode === "amend"
    ? assertClinicalReasonCode(reasonCode)
    : (reasonCode ? assertClinicalReasonCode(reasonCode) : "author_revision");
  const requestSha = sha256Canonical({ documentId, expectedVersion, draft, mode, revisionReasonCode });

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, commandType, idempotencyKey, requestSha);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };
    const document = await loadDocument(client, context, documentId, { lock: true });
    if (document.record_version !== expectedVersion) fail(409, "VERSION_CONFLICT", "Clinical document version is stale");
    const previousRevision = await client.query(
      `SELECT content
         FROM clinical.document_revisions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND document_id=$4 AND revision_number=$5`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId, document.current_revision_number]
    );
    if (previousRevision.rowCount !== 1) throw new Error("Current clinical-document revision is missing");
    const previousClinicalEvolution = previousRevision.rows[0].content?.clinical_evolution;
    if (previousClinicalEvolution && !draft.clinicalEvolution) {
      fail(409, "CLINICAL_EVOLUTION_SNAPSHOT_REQUIRED",
        "A revision must preserve the existing clinical-evolution contract snapshot");
    }
    if (draft.clinicalEvolution) {
      const encounter = await client.query(
        `SELECT record_version
           FROM patient_administration.encounters
          WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND purpose_code=$4`,
        [context.tenantId, context.facilityId, document.encounter_id, context.purposeCode]
      );
      if (encounter.rowCount !== 1) fail(404, "ENCOUNTER_NOT_FOUND", "Document encounter is no longer available in this authorized scope");
      assertClinicalEvolutionContext(draft.clinicalEvolution, {
        patientId: document.patient_id,
        encounterId: document.encounter_id,
        encounterVersion: encounter.rows[0].record_version
      });
      if (draft.noteDocumentType !== document.document_type) {
        fail(409, "CLINICAL_DOCUMENT_TYPE_MISMATCH",
          "The revised clinical-evolution note type does not match the persisted document type");
      }
    }
    if (mode === "revise" && !["draft", "changes_requested"].includes(document.status)) {
      fail(409, "DOCUMENT_NOT_EDITABLE", "Only draft or changes-requested documents may be revised");
    }
    if (mode === "amend" && document.status !== "signed") {
      fail(409, "DOCUMENT_NOT_AMENDABLE", "Only signed documents may be amended");
    }
    const revisionNumber = document.current_revision_number + 1;
    const revision = await writeRevision(client, context, {
      document, revisionNumber,
      supersedesRevisionNumber: document.current_revision_number,
      normalizedDraft: draft, revisionReasonCode, correlationId
    });
    const nextStatus = mode === "amend" ? "amended" : "draft";
    const updated = await client.query(
      `UPDATE clinical.documents
          SET status=$5, current_revision_number=$6, record_version=record_version+1,
              updated_by_issuer=$7, updated_by_subject=$8, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING status, record_version, current_revision_number`,
      [
        context.tenantId, context.facilityId, context.purposeCode, documentId,
        nextStatus, revisionNumber, context.actorIssuer, context.actorSubject
      ]
    );
    await writeAudit(client, context, {
      action: "update",
      resourceType: "clinical_document", resourceId: documentId, correlationId
    });
    const event = await publishDocumentEvent(client, context, {
      id: documentId, record_version: updated.rows[0].record_version
    }, mode === "amend" ? "com.medflow.clinical-document.amended.v1" : "com.medflow.clinical-document.revised.v1", correlationId);
    const response = {
      document_id: documentId,
      status: updated.rows[0].status,
      record_version: updated.rows[0].record_version,
      revision,
      event_id: event.id
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function reviseClinicalDocument(pool, context, args) {
  return changeDocumentRevision(pool, context, { ...args, mode: "revise" });
}

export async function amendClinicalDocument(pool, context, args) {
  return changeDocumentRevision(pool, context, { ...args, mode: "amend" });
}

export async function submitClinicalDocument(pool, context, {
  documentId, expectedVersion, idempotencyKey, correlationId
}) {
  assertPermission(context, "clinical.document.submit");
  assertUuid("document_id", documentId);
  assertExpectedVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const requestSha = sha256Canonical({ documentId, expectedVersion });
  const commandType = "clinical.document.submit";

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, commandType, idempotencyKey, requestSha);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };
    const document = await loadDocument(client, context, documentId, { lock: true });
    if (document.record_version !== expectedVersion) fail(409, "VERSION_CONFLICT", "Clinical document version is stale");
    if (!["draft", "amended"].includes(document.status)) fail(409, "DOCUMENT_NOT_SUBMITTABLE", "Only a draft or amended document may be submitted");
    const revision = await client.query(
      `SELECT content_sha256, evidence_manifest_sha256 FROM clinical.document_revisions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND document_id=$4 AND revision_number=$5`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId, document.current_revision_number]
    );
    if (revision.rowCount !== 1) throw new Error("Current clinical-document revision is missing");
    await revalidateRevisionEvidence(client, context, document, document.current_revision_number);
    const updated = await client.query(
      `UPDATE clinical.documents
          SET status='in_review', record_version=record_version+1,
              updated_by_issuer=$5, updated_by_subject=$6, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING status, record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId, context.actorIssuer, context.actorSubject]
    );
    await writeAudit(client, context, {
      action: "update", resourceType: "clinical_document", resourceId: documentId, correlationId
    });
    const event = await publishDocumentEvent(client, context, {
      id: documentId, record_version: updated.rows[0].record_version
    }, "com.medflow.clinical-document.submitted.v1", correlationId);
    const response = { document_id: documentId, status: "in_review", record_version: updated.rows[0].record_version, event_id: event.id };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function reviewClinicalDocument(pool, context, {
  documentId, expectedVersion, decision, reasonCode, idempotencyKey, correlationId
}) {
  assertPermission(context, "clinical.document.review");
  assertUuid("document_id", documentId);
  assertExpectedVersion(expectedVersion);
  assertClinicalReasonCode(reasonCode);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  if (!["approve", "request_changes"].includes(decision)) fail(400, "INVALID_REVIEW_DECISION", "Review decision must be approve or request_changes");
  const requestSha = sha256Canonical({ documentId, expectedVersion, decision, reasonCode });
  const commandType = "clinical.document.review";

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, commandType, idempotencyKey, requestSha);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };
    const document = await loadDocument(client, context, documentId, { lock: true });
    if (document.record_version !== expectedVersion) fail(409, "VERSION_CONFLICT", "Clinical document version is stale");
    if (document.status !== "in_review") fail(409, "DOCUMENT_NOT_IN_REVIEW", "Only an in-review document may be reviewed");
    const revisionResult = await client.query(
      `SELECT content_sha256, authored_by_issuer, authored_by_subject FROM clinical.document_revisions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND document_id=$4 AND revision_number=$5`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId, document.current_revision_number]
    );
    if (revisionResult.rowCount !== 1) throw new Error("Current clinical-document revision is missing");
    if (
      revisionResult.rows[0].authored_by_issuer === context.actorIssuer &&
      revisionResult.rows[0].authored_by_subject === context.actorSubject
    ) {
      fail(409, "SELF_REVIEW_FORBIDDEN", "The current revision author cannot review their own clinical-document revision");
    }
    await revalidateRevisionEvidence(client, context, document, document.current_revision_number);
    const contentSha = revisionResult.rows[0].content_sha256;
    await client.query(
      `INSERT INTO clinical.document_reviews (
         tenant_id, facility_id, purpose_code, document_id, revision_number,
         decision, reason_code, reviewed_content_sha256, reviewer_issuer, reviewer_subject, correlation_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, documentId,
        document.current_revision_number, decision, reasonCode, contentSha,
        context.actorIssuer, context.actorSubject, correlationId
      ]
    );
    const status = decision === "approve" ? "approved" : "changes_requested";
    const updated = await client.query(
      `UPDATE clinical.documents
          SET status=$5, record_version=record_version+1,
              updated_by_issuer=$6, updated_by_subject=$7, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING status, record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId,
        status, context.actorIssuer, context.actorSubject]
    );
    await writeAudit(client, context, {
      action: decision === "approve" ? "approve" : "reject",
      resourceType: "clinical_document_review", resourceId: documentId, correlationId
    });
    const event = await publishDocumentEvent(client, context, {
      id: documentId, record_version: updated.rows[0].record_version
    }, decision === "approve" ? "com.medflow.clinical-document.approved.v1" : "com.medflow.clinical-document.changes-requested.v1", correlationId);
    const response = {
      document_id: documentId, decision, status,
      revision_number: document.current_revision_number,
      reviewed_content_sha256: contentSha, record_version: updated.rows[0].record_version,
      event_id: event.id
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function signClinicalDocument(pool, context, {
  documentId, expectedVersion, credentialRef, attestationRef,
  verifyClinicalAttestation, idempotencyKey, correlationId
}) {
  assertPermission(context, "clinical.document.sign");
  assertUuid("document_id", documentId);
  assertExpectedVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const refs = assertAttestationReferences({ credentialRef, attestationRef });
  if (typeof verifyClinicalAttestation !== "function") {
    fail(503, "CLINICAL_ATTESTATION_NOT_CONFIGURED", "A trusted institutional clinical-attestation verifier is not configured");
  }
  const requestSha = sha256Canonical({ documentId, expectedVersion, ...refs });
  const commandType = "clinical.document.sign";

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginCommand(client, context, commandType, idempotencyKey, requestSha);
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };
    const document = await loadDocument(client, context, documentId, { lock: true });
    if (document.record_version !== expectedVersion) fail(409, "VERSION_CONFLICT", "Clinical document version is stale");
    if (document.status !== "approved") fail(409, "DOCUMENT_NOT_APPROVED", "Only an approved revision may be signed");

    const revisionResult = await client.query(
      `SELECT content_sha256, evidence_manifest_sha256 FROM clinical.document_revisions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND document_id=$4 AND revision_number=$5`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId, document.current_revision_number]
    );
    if (revisionResult.rowCount !== 1) throw new Error("Current clinical-document revision is missing");
    const revision = revisionResult.rows[0];
    const evidence = await revalidateRevisionEvidence(client, context, document, document.current_revision_number);
    if (evidence.manifestSha256 !== revision.evidence_manifest_sha256) {
      fail(409, "CLINICAL_EVIDENCE_MANIFEST_MISMATCH", "Evidence manifest differs from the approved revision");
    }

    let attestation;
    try {
      attestation = await verifyClinicalAttestation({
        actor: { issuer: context.actorIssuer, subject: context.actorSubject },
        tenantId: context.tenantId,
        facilityId: context.facilityId,
        purposeCode: context.purposeCode,
        documentId,
        revisionNumber: document.current_revision_number,
        contentSha256: revision.content_sha256,
        evidenceManifestSha256: revision.evidence_manifest_sha256,
        credentialRef: refs.credentialRef,
        attestationRef: refs.attestationRef,
        correlationId
      });
    } catch {
      fail(403, "CLINICAL_ATTESTATION_REJECTED", "Institutional clinical attestation could not be verified");
    }
    if (
      !attestation || attestation.verified !== true ||
      attestation.signerIssuer !== context.actorIssuer ||
      attestation.signerSubject !== context.actorSubject ||
      attestation.credentialRef !== refs.credentialRef ||
      attestation.attestationRef !== refs.attestationRef ||
      typeof attestation.providerCode !== "string" ||
      !/^[a-z][a-z0-9._-]{1,63}$/.test(attestation.providerCode) ||
      !Number.isFinite(Date.parse(attestation.verifiedAt)) ||
      attestation.contentSha256 !== revision.content_sha256 ||
      attestation.evidenceManifestSha256 !== revision.evidence_manifest_sha256
    ) {
      fail(403, "CLINICAL_ATTESTATION_REJECTED", "Institutional attestation does not match the actor and exact revision snapshot");
    }

    await client.query(
      `INSERT INTO clinical.document_signatures (
         tenant_id, facility_id, purpose_code, document_id, revision_number,
         signer_issuer, signer_subject, credential_ref, provider_code, attestation_ref,
         signed_content_sha256, evidence_manifest_sha256, verification_status,
         verified_at, correlation_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'verified',$13,$14)`,
      [
        context.tenantId, context.facilityId, context.purposeCode, documentId,
        document.current_revision_number, context.actorIssuer, context.actorSubject,
        refs.credentialRef, attestation.providerCode, refs.attestationRef,
        revision.content_sha256, revision.evidence_manifest_sha256,
        new Date(attestation.verifiedAt), correlationId
      ]
    );
    const updated = await client.query(
      `UPDATE clinical.documents
          SET status='signed', record_version=record_version+1,
              updated_by_issuer=$5, updated_by_subject=$6, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING status, record_version`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId,
        context.actorIssuer, context.actorSubject]
    );
    await writeAudit(client, context, {
      action: "sign", resourceType: "clinical_document_signature", resourceId: documentId, correlationId
    });
    const event = await publishDocumentEvent(client, context, {
      id: documentId, record_version: updated.rows[0].record_version
    }, "com.medflow.clinical-document.signed.v1", correlationId);
    const response = {
      document_id: documentId, status: "signed",
      revision_number: document.current_revision_number,
      signed_content_sha256: revision.content_sha256,
      evidence_manifest_sha256: revision.evidence_manifest_sha256,
      provider_code: attestation.providerCode,
      verified_at: iso(attestation.verifiedAt),
      record_version: updated.rows[0].record_version,
      event_id: event.id
    };
    await finishCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

