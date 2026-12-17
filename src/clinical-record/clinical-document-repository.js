import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { createDomainEvent, appendOutboxEvent } from "../integration/domain-events.js";
import { obtainVerifiedClinicalAttestation } from "./clinical-document-attestation-provider.js";
import { assertClinicalDocumentPayloadStorePort } from "./clinical-document-payload-store.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const REASON_PATTERN = /^[a-z][a-z0-9_-]{2,63}$/;
const DOCUMENT_TYPES = new Set([
  "clinical_note", "progress_note", "consultation_note", "procedure_note",
  "nursing_note", "discharge_summary", "consent_record",
  "medication_reconciliation", "diagnostic_report", "other"
]);
const SOURCE_REF_PATTERN = /^urn:medflow:capture-media:([0-9a-f]{8}-[0-9a-f-]{27})$/i;
const COMMANDS = Object.freeze({
  create: "clinical.document.create",
  submit: "clinical.document.submit_review",
  review: "clinical.document.review",
  sign: "clinical.document.sign",
  amend: "clinical.document.amend",
  void: "clinical.document.void"
});

function clinicalError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertUuid(value, field) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw clinicalError(400, "INVALID_" + field.toUpperCase(), field + " must be a UUID");
  }
}

function assertCommandHeaders(idempotencyKey, correlationId) {
  if (typeof idempotencyKey !== "string" || !IDEMPOTENCY_PATTERN.test(idempotencyKey)) {
    throw clinicalError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
  assertUuid(correlationId, "correlation_id");
}

function assertExpectedVersion(value) {
  if (!Number.isInteger(value) || value < 1) {
    throw clinicalError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
}

function requestDigest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function validatePayloadContent(content) {
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    throw clinicalError(400, "INVALID_CLINICAL_DOCUMENT_CONTENT", "Clinical document content must be an object");
  }
  if (
    content.synthetic_fixture !== true ||
    typeof content.fixture_id !== "string" ||
    !/^MEDFLOW-SYNTHETIC-[A-Z0-9-]{3,80}$/.test(content.fixture_id) ||
    !content.document || typeof content.document !== "object" ||
    Array.isArray(content.document) ||
    !Array.isArray(content.document.sections) ||
    content.document.sections.length < 1 || content.document.sections.length > 32
  ) {
    throw clinicalError(400, "SYNTHETIC_CLINICAL_CONTENT_REQUIRED",
      "This development Core accepts only explicitly identified synthetic clinical fixtures");
  }
  const sections = new Set();
  for (const section of content.document.sections) {
    if (
      !section || typeof section !== "object" || Array.isArray(section) ||
      typeof section.code !== "string" || !/^[a-z][a-z0-9_-]{1,40}$/.test(section.code) ||
      typeof section.text !== "string" || section.text.length < 1 || section.text.length > 4000 ||
      (section.source_refs !== undefined &&
        (!Array.isArray(section.source_refs) || section.source_refs.length > 20))
    ) {
      throw clinicalError(400, "INVALID_CLINICAL_DOCUMENT_SECTION", "Document sections must use bounded structured fields");
    }
    if (sections.has(section.code)) {
      throw clinicalError(400, "DUPLICATE_CLINICAL_DOCUMENT_SECTION", "Document section codes must be unique");
    }
    sections.add(section.code);
  }
  return content;
}

function normalizeSourceRefs(value) {
  if (!Array.isArray(value) || value.length > 20) {
    throw clinicalError(400, "INVALID_CLINICAL_SOURCE_REFERENCES", "source_refs must be an array with at most 20 entries");
  }
  const refs = value.map(ref => {
    if (typeof ref !== "string" || ref.length > 128 || !SOURCE_REF_PATTERN.test(ref)) {
      throw clinicalError(400, "INVALID_CLINICAL_SOURCE_REFERENCE",
        "Clinical sources must be opaque MEDFLOW Capture media URNs");
    }
    return ref.toLowerCase();
  });
  if (new Set(refs).size !== refs.length) {
    throw clinicalError(400, "DUPLICATE_CLINICAL_SOURCE_REFERENCE", "Clinical source references must be unique");
  }
  return refs;
}

function sourceMediaIds(refs) {
  return refs.map(ref => ref.match(SOURCE_REF_PATTERN)[1].toLowerCase());
}

async function assertApprovedSources(client, context, { patientId, encounterId, sourceRefs }) {
  const ids = sourceMediaIds(sourceRefs);
  if (ids.length === 0) return;
  const result = await client.query(
    `SELECT m.id
       FROM capture.media_objects m
       JOIN capture.intake_imports i
         ON i.tenant_id = m.tenant_id AND i.facility_id = m.facility_id
        AND i.id = m.import_id AND i.purpose_code = m.purpose_code
      WHERE m.tenant_id = $1 AND m.facility_id = $2 AND m.purpose_code = $3
        AND m.id = ANY($4::uuid[])
        AND m.storage_state = 'available'
        AND m.scan_status = 'clean'
        AND m.review_status = 'approved'
        AND i.patient_id = $5
        AND (i.encounter_id = $6 OR i.encounter_id IS NULL)`,
    [context.tenantId, context.facilityId, context.purposeCode, ids, patientId, encounterId]
  );
  if (result.rowCount !== ids.length) {
    throw clinicalError(409, "CLINICAL_SOURCE_NOT_APPROVED",
      "Every linked Capture source must be available, malware-scanned, human-approved and in the same patient/encounter/purpose scope");
  }
}

async function beginCommand(client, context, commandType, idempotencyKey, digest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, digest]
  );
  if (inserted.rowCount === 1) return { replayed: false };
  const existing = await client.query(
    `SELECT request_sha256, response_payload FROM identity.command_idempotency
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5 FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Clinical document idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) {
    throw clinicalError(409, "COMMAND_IN_PROGRESS", "The same clinical document command is still in progress");
  }
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishCommand(client, context, commandType, idempotencyKey, response) {
  const result = await client.query(
    `UPDATE identity.command_idempotency SET response_payload = $6::jsonb
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, idempotencyKey, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Clinical document idempotency response could not be committed");
}

async function writeAudit(client, context, { action, resourceType, resourceId, correlationId }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome, policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'allowed', $10, $11)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      context.policyVersion, correlationId
    ]
  );
}

async function appendDocumentEvent(client, context, { documentId, version, eventType, correlationId }) {
  const event = createDomainEvent(context, {
    aggregateType: "clinical_document",
    aggregateId: documentId,
    aggregateVersion: version,
    eventType,
    correlationId
  });
  await appendOutboxEvent(client, context, event);
  return event;
}

function publicDocument(row) {
  return {
    id: row.id,
    patient_id: row.patient_id,
    encounter_id: row.encounter_id,
    document_type: row.document_type,
    status: row.status,
    current_revision: row.current_revision,
    record_version: row.record_version,
    synthetic_only: row.synthetic_only,
    created_at: row.created_at,
    updated_at: row.updated_at,
    created_by_issuer: row.created_by_issuer,
    created_by_subject: row.created_by_subject
  };
}

async function getDocumentRevisionForCommand(pool, context, documentId, correlationId) {
  return withAuthorizedTransaction(pool, context, async client => {
    const document = await client.query(
      `SELECT id, patient_id, encounter_id, document_type, status, current_revision, record_version,
          synthetic_only, created_by_issuer, created_by_subject, created_at, updated_at
         FROM clinical_record.documents
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId]
    );
    if (document.rowCount !== 1) {
      throw clinicalError(404, "CLINICAL_DOCUMENT_NOT_FOUND", "Clinical document is not visible in this facility and purpose scope");
    }
    const revision = await client.query(
      `SELECT id, revision_number, payload_object_id, payload_storage_provider,
          payload_storage_version, payload_encryption_key_id, payload_sha256, payload_size,
          payload_content_type, source_refs, author_issuer, author_subject, payload_state, created_at
         FROM clinical_record.revisions
        WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3
          AND document_id = $4 AND revision_number = $5`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId, document.rows[0].current_revision]
    );
    if (revision.rowCount !== 1) throw new Error("Clinical document active revision is missing");
    await writeAudit(client, context, {
      action: "read", resourceType: "clinical_document", resourceId: documentId, correlationId
    });
    return { document: document.rows[0], revision: revision.rows[0] };
  });
}

async function storePayload(payloadStore, content, objectId = randomUUID()) {
  const store = assertClinicalDocumentPayloadStorePort(payloadStore);
  validatePayloadContent(content);
  const bytes = Buffer.from(JSON.stringify(content), "utf8");
  const receipt = await store.put({ objectId, bytes });
  if (
    receipt.object_id !== objectId ||
    receipt.media_type !== "application/json" ||
    receipt.storage_provider !== store.provider ||
    receipt.storage_version !== store.storageVersion ||
    !/^[a-f0-9]{64}$/.test(receipt.sha256) ||
    !Number.isInteger(receipt.byte_size) || receipt.byte_size !== bytes.length ||
    typeof receipt.encryption_key_id !== "string"
  ) {
    await store.delete(objectId).catch(() => {});
    throw clinicalError(503, "CLINICAL_PAYLOAD_RECEIPT_INVALID", "Clinical payload store returned an invalid encrypted-object receipt");
  }
  return { receipt, bytes };
}

async function deletePayloadBestEffort(payloadStore, objectId) {
  try { await payloadStore.delete(objectId); } catch { /* orphan cleanup is handled by the storage operator */ }
}

export async function createClinicalDocument(pool, context, {
  encounterId, documentType, content, sourceRefs = [],
  idempotencyKey, correlationId = randomUUID(), payloadStore
}) {
  if (context.permissionCode !== COMMANDS.create) {
    throw clinicalError(403, "AUTHORIZATION_DENIED", "Clinical document create permission is required");
  }
  assertUuid(encounterId, "encounter_id");
  assertCommandHeaders(idempotencyKey, correlationId);
  if (!DOCUMENT_TYPES.has(documentType)) {
    throw clinicalError(400, "INVALID_CLINICAL_DOCUMENT_TYPE", "Unsupported clinical document type");
  }
  const refs = normalizeSourceRefs(sourceRefs);
  const stored = await storePayload(payloadStore, content);
  const { receipt } = stored;
  const digest = requestDigest({
    encounterId, documentType, contentSha256: receipt.sha256, sourceRefs: refs
  });
  try {
    const result = await withAuthorizedTransaction(pool, context, async client => {
      const command = await beginCommand(client, context, COMMANDS.create, idempotencyKey, digest);
      if (command.replayed) return { ...command.response, replayed: true };
      const encounter = await client.query(
        `SELECT id, patient_id, status FROM patient_administration.encounters
          WHERE tenant_id = $1 AND facility_id = $2 AND purpose_code = $3 AND id = $4 FOR UPDATE`,
        [context.tenantId, context.facilityId, context.purposeCode, encounterId]
      );
      if (encounter.rowCount !== 1 || !["registered", "in_progress", "on_hold"].includes(encounter.rows[0].status)) {
        throw clinicalError(404, "ACTIVE_ENCOUNTER_NOT_FOUND", "An active encounter in this purpose scope is required");
      }
      const patientId = encounter.rows[0].patient_id;
      await assertApprovedSources(client, context, { patientId, encounterId, sourceRefs: refs });
      const doc = await client.query(
        `INSERT INTO clinical_record.documents (
           tenant_id, facility_id, purpose_code, patient_id, encounter_id,
           document_type, status, current_revision, record_version, synthetic_only,
           created_by_issuer, created_by_subject
         ) VALUES ($1, $2, $3, $4, $5, $6, 'draft', 1, 1, true, $7, $8)
         RETURNING id, patient_id, encounter_id, document_type, status, current_revision,
           record_version, synthetic_only, created_by_issuer, created_by_subject, created_at, updated_at`,
        [context.tenantId, context.facilityId, context.purposeCode, patientId, encounterId,
          documentType, context.actorIssuer, context.actorSubject]
      );
      const document = doc.rows[0];
      await client.query(
        `INSERT INTO clinical_record.revisions (
           tenant_id, facility_id, purpose_code, document_id, revision_number,
           payload_object_id, payload_storage_provider, payload_storage_version,
           payload_encryption_key_id, payload_sha256, payload_size, payload_content_type,
           source_refs, author_issuer, author_subject, payload_state
         ) VALUES ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10, 'application/json',
           $11::jsonb, $12, $13, 'available')`,
        [context.tenantId, context.facilityId, context.purposeCode, document.id,
          receipt.object_id, receipt.storage_provider, receipt.storage_version,
          receipt.encryption_key_id, receipt.sha256, receipt.byte_size,
          JSON.stringify(refs), context.actorIssuer, context.actorSubject]
      );
      await writeAudit(client, context, {
        action: "create", resourceType: "clinical_document", resourceId: document.id, correlationId
      });
      const event = await appendDocumentEvent(client, context, {
        documentId: document.id, version: 1,
        eventType: "com.medflow.clinical-record.document-created.v1", correlationId
      });
      const response = { document: publicDocument(document), event_id: event.id, replayed: false };
      await finishCommand(client, context, COMMANDS.create, idempotencyKey, response);
      return response;
    });
    if (result.replayed) await deletePayloadBestEffort(payloadStore, receipt.object_id);
    return result;
  } catch (error) {
    await deletePayloadBestEffort(payloadStore, receipt.object_id);
    throw error;
  }
}

export async function getClinicalDocument(pool, context, {
  documentId, correlationId = randomUUID(), payloadStore
}) {
  if (context.permissionCode !== "clinical.document.read") {
    throw clinicalError(403, "AUTHORIZATION_DENIED", "Clinical document read permission is required");
  }
  assertUuid(documentId, "document_id");
  assertUuid(correlationId, "correlation_id");
  const { document, revision } = await getDocumentRevisionForCommand(pool, context, documentId, correlationId);
  if (revision.payload_state !== "available") {
    throw clinicalError(503, "CLINICAL_DOCUMENT_PAYLOAD_UNAVAILABLE", "Clinical document content is unavailable");
  }
  const store = assertClinicalDocumentPayloadStorePort(payloadStore);
  const object = await store.get(revision.payload_object_id);
  if (
    object.metadata.storage_provider !== revision.payload_storage_provider ||
    object.metadata.storage_version !== revision.payload_storage_version ||
    object.metadata.encryption_key_id !== revision.payload_encryption_key_id ||
    object.metadata.sha256 !== revision.payload_sha256 ||
    object.metadata.byte_size !== revision.payload_size
  ) {
    throw clinicalError(500, "CLINICAL_DOCUMENT_PAYLOAD_INTEGRITY_FAILURE", "Clinical document payload does not match its immutable manifest");
  }
  const content = JSON.parse(object.bytes.toString("utf8"));
  return {
    document: publicDocument(document),
    revision: {
      id: revision.id, revision_number: revision.revision_number,
      payload_sha256: revision.payload_sha256, payload_size: revision.payload_size,
      payload_content_type: revision.payload_content_type, source_refs: revision.source_refs,
      author_issuer: revision.author_issuer, author_subject: revision.author_subject,
      created_at: revision.created_at
    },
    content
  };
}

export async function submitClinicalDocumentForReview(pool, context, {
  documentId, expectedVersion, idempotencyKey, correlationId = randomUUID()
}) {
  if (context.permissionCode !== COMMANDS.submit) {
    throw clinicalError(403, "AUTHORIZATION_DENIED", "Clinical document submit-review permission is required");
  }
  assertUuid(documentId, "document_id");
  assertExpectedVersion(expectedVersion);
  assertCommandHeaders(idempotencyKey, correlationId);
  const digest = requestDigest({ documentId, expectedVersion });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, COMMANDS.submit, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };
    const current = await client.query(
      `SELECT d.id, d.status, d.current_revision, d.record_version, r.payload_state
         FROM clinical_record.documents d
         JOIN clinical_record.revisions r
           ON r.tenant_id=d.tenant_id AND r.facility_id=d.facility_id
          AND r.purpose_code=d.purpose_code AND r.document_id=d.id
          AND r.revision_number=d.current_revision
        WHERE d.tenant_id=$1 AND d.facility_id=$2 AND d.purpose_code=$3 AND d.id=$4
        FOR UPDATE OF d`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId]
    );
    if (current.rowCount !== 1) throw clinicalError(404, "CLINICAL_DOCUMENT_NOT_FOUND", "Clinical document was not found");
    if (current.rows[0].record_version !== expectedVersion) throw clinicalError(409, "VERSION_CONFLICT", "Clinical document changed; reload before submitting");
    if (current.rows[0].status !== "draft" || current.rows[0].payload_state !== "available") {
      throw clinicalError(409, "CLINICAL_DOCUMENT_NOT_SUBMITTABLE", "Only a draft with an available encrypted payload can enter review");
    }
    const updated = await client.query(
      `UPDATE clinical_record.documents SET status='in_review',
          record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING id, patient_id, encounter_id, document_type, status, current_revision,
          record_version, synthetic_only, created_by_issuer, created_by_subject, created_at, updated_at`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId]
    );
    await writeAudit(client, context, { action: "update", resourceType: "clinical_document", resourceId: documentId, correlationId });
    const event = await appendDocumentEvent(client, context, {
      documentId, version: updated.rows[0].record_version,
      eventType: "com.medflow.clinical-record.document-submitted-for-review.v1", correlationId
    });
    const response = { document: publicDocument(updated.rows[0]), event_id: event.id, replayed: false };
    await finishCommand(client, context, COMMANDS.submit, idempotencyKey, response);
    return response;
  });
}

export async function reviewClinicalDocument(pool, context, {
  documentId, expectedVersion, decision, reasonCode, idempotencyKey, correlationId = randomUUID()
}) {
  if (context.permissionCode !== COMMANDS.review) {
    throw clinicalError(403, "AUTHORIZATION_DENIED", "Clinical document review permission is required");
  }
  assertUuid(documentId, "document_id");
  assertExpectedVersion(expectedVersion);
  assertCommandHeaders(idempotencyKey, correlationId);
  if (!["approved_for_signature", "rejected"].includes(decision) || !REASON_PATTERN.test(reasonCode || "")) {
    throw clinicalError(400, "INVALID_CLINICAL_REVIEW", "A supported review decision and reason_code are required");
  }
  const digest = requestDigest({ documentId, expectedVersion, decision, reasonCode });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, COMMANDS.review, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };
    const current = await client.query(
      `SELECT id, status, current_revision, record_version
         FROM clinical_record.documents
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        FOR UPDATE`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId]
    );
    if (current.rowCount !== 1) throw clinicalError(404, "CLINICAL_DOCUMENT_NOT_FOUND", "Clinical document was not found");
    const row = current.rows[0];
    if (row.record_version !== expectedVersion) throw clinicalError(409, "VERSION_CONFLICT", "Clinical document changed; reload before review");
    if (row.status !== "in_review") throw clinicalError(409, "CLINICAL_DOCUMENT_NOT_IN_REVIEW", "Only an in-review document can be reviewed");
    await client.query(
      `INSERT INTO clinical_record.reviews (
         tenant_id, facility_id, purpose_code, document_id, revision_number,
         decision, reason_code, reviewer_issuer, reviewer_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId,
        row.current_revision, decision, reasonCode, context.actorIssuer, context.actorSubject]
    );
    const status = decision === "approved_for_signature" ? "reviewed" : "draft";
    const updated = await client.query(
      `UPDATE clinical_record.documents SET status=$5,
          record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING id, patient_id, encounter_id, document_type, status, current_revision,
          record_version, synthetic_only, created_by_issuer, created_by_subject, created_at, updated_at`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId, status]
    );
    await writeAudit(client, context, { action: "update", resourceType: "clinical_document", resourceId: documentId, correlationId });
    const event = await appendDocumentEvent(client, context, {
      documentId, version: updated.rows[0].record_version,
      eventType: decision === "approved_for_signature"
        ? "com.medflow.clinical-record.document-review-approved.v1"
        : "com.medflow.clinical-record.document-review-rejected.v1",
      correlationId
    });
    const response = { document: publicDocument(updated.rows[0]), decision, event_id: event.id, replayed: false };
    await finishCommand(client, context, COMMANDS.review, idempotencyKey, response);
    return response;
  });
}

export async function signClinicalDocument(pool, context, {
  documentId, expectedVersion, idempotencyKey, correlationId = randomUUID(),
  attestationProvider
}) {
  if (context.permissionCode !== COMMANDS.sign) {
    throw clinicalError(403, "AUTHORIZATION_DENIED", "Clinical document sign permission is required");
  }
  assertUuid(documentId, "document_id");
  assertExpectedVersion(expectedVersion);
  assertCommandHeaders(idempotencyKey, correlationId);
  const initial = await getDocumentRevisionForCommand(pool, context, documentId, correlationId);
  if (initial.document.status !== "reviewed" || initial.document.record_version !== expectedVersion) {
    throw clinicalError(409, "CLINICAL_DOCUMENT_NOT_READY_TO_SIGN", "A reviewed current revision and matching expected version are required");
  }
  const attestation = await obtainVerifiedClinicalAttestation(attestationProvider, {
    documentId, revisionId: initial.revision.id, revisionNumber: initial.revision.revision_number,
    revisionSha256: initial.revision.payload_sha256,
    actorIssuer: context.actorIssuer, actorSubject: context.actorSubject,
    purposeCode: context.purposeCode, facilityId: context.facilityId, tenantId: context.tenantId
  });
  const digest = requestDigest({
    documentId, expectedVersion, revisionSha256: initial.revision.payload_sha256,
    providerCode: attestation.providerCode, receiptSha256: attestation.receiptSha256
  });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, COMMANDS.sign, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };
    const current = await client.query(
      `SELECT id, status, current_revision, record_version
         FROM clinical_record.documents
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId]
    );
    if (current.rowCount !== 1) throw clinicalError(404, "CLINICAL_DOCUMENT_NOT_FOUND", "Clinical document was not found");
    const row = current.rows[0];
    if (row.status !== "reviewed" || row.record_version !== expectedVersion ||
        row.current_revision !== initial.revision.revision_number) {
      throw clinicalError(409, "CLINICAL_DOCUMENT_CHANGED_DURING_SIGNATURE", "Document changed while the attestation provider was signing; the receipt was not attached");
    }
    await client.query(
      `INSERT INTO clinical_record.attestations (
         tenant_id, facility_id, purpose_code, document_id, revision_number,
         provider_code, provider_receipt_ref, provider_key_id, credential_ref,
         revision_sha256, receipt_sha256, attested_by_issuer, attested_by_subject,
         signed_at, verified_at, verification_status
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'verified')`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId,
        initial.revision.revision_number, attestation.providerCode, attestation.receiptRef,
        attestation.providerKeyId, attestation.credentialRef, initial.revision.payload_sha256,
        attestation.receiptSha256, context.actorIssuer, context.actorSubject,
        attestation.signedAt, attestation.verifiedAt]
    );
    const updated = await client.query(
      `UPDATE clinical_record.documents SET status='signed',
          record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING id, patient_id, encounter_id, document_type, status, current_revision,
          record_version, synthetic_only, created_by_issuer, created_by_subject, created_at, updated_at`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId]
    );
    await writeAudit(client, context, {
      action: "sign", resourceType: "clinical_document_attestation", resourceId: documentId, correlationId
    });
    const event = await appendDocumentEvent(client, context, {
      documentId, version: updated.rows[0].record_version,
      eventType: "com.medflow.clinical-record.document-signed.v1", correlationId
    });
    const response = {
      document: publicDocument(updated.rows[0]),
      attestation: {
        provider_code: attestation.providerCode,
        provider_receipt_ref: attestation.receiptRef,
        provider_key_id: attestation.providerKeyId,
        credential_ref: attestation.credentialRef,
        revision_sha256: initial.revision.payload_sha256,
        receipt_sha256: attestation.receiptSha256,
        signed_at: attestation.signedAt.toISOString(),
        verified_at: attestation.verifiedAt.toISOString()
      },
      event_id: event.id, replayed: false
    };
    await finishCommand(client, context, COMMANDS.sign, idempotencyKey, response);
    return response;
  });
}

export async function amendClinicalDocument(pool, context, {
  documentId, expectedVersion, content, sourceRefs = [],
  idempotencyKey, correlationId = randomUUID(), payloadStore
}) {
  if (context.permissionCode !== COMMANDS.amend) {
    throw clinicalError(403, "AUTHORIZATION_DENIED", "Clinical document amend permission is required");
  }
  assertUuid(documentId, "document_id");
  assertExpectedVersion(expectedVersion);
  assertCommandHeaders(idempotencyKey, correlationId);
  const refs = normalizeSourceRefs(sourceRefs);
  const stored = await storePayload(payloadStore, content);
  const receipt = stored.receipt;
  const digest = requestDigest({
    documentId, expectedVersion, contentSha256: receipt.sha256, sourceRefs: refs
  });
  try {
    const result = await withAuthorizedTransaction(pool, context, async client => {
      const command = await beginCommand(client, context, COMMANDS.amend, idempotencyKey, digest);
      if (command.replayed) return { ...command.response, replayed: true };
      const current = await client.query(
        `SELECT id, patient_id, encounter_id, status, current_revision, record_version
           FROM clinical_record.documents
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
        [context.tenantId, context.facilityId, context.purposeCode, documentId]
      );
      if (current.rowCount !== 1) throw clinicalError(404, "CLINICAL_DOCUMENT_NOT_FOUND", "Clinical document was not found");
      const row = current.rows[0];
      if (row.record_version !== expectedVersion) throw clinicalError(409, "VERSION_CONFLICT", "Clinical document changed; reload before amendment");
      if (row.status !== "signed") throw clinicalError(409, "CLINICAL_DOCUMENT_NOT_SIGNED", "Only a signed clinical document can be amended");
      await assertApprovedSources(client, context, {
        patientId: row.patient_id, encounterId: row.encounter_id, sourceRefs: refs
      });
      const previous = await client.query(
        `SELECT id FROM clinical_record.revisions
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
            AND document_id=$4 AND revision_number=$5`,
        [context.tenantId, context.facilityId, context.purposeCode, documentId, row.current_revision]
      );
      if (previous.rowCount !== 1) throw new Error("Signed clinical document revision is missing");
      const nextRevision = row.current_revision + 1;
      await client.query(
        `INSERT INTO clinical_record.revisions (
           tenant_id, facility_id, purpose_code, document_id, revision_number, parent_revision_id,
           payload_object_id, payload_storage_provider, payload_storage_version,
           payload_encryption_key_id, payload_sha256, payload_size, payload_content_type,
           source_refs, author_issuer, author_subject, payload_state
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'application/json',
           $13::jsonb,$14,$15,'available')`,
        [context.tenantId, context.facilityId, context.purposeCode, documentId, nextRevision,
          previous.rows[0].id, receipt.object_id, receipt.storage_provider, receipt.storage_version,
          receipt.encryption_key_id, receipt.sha256, receipt.byte_size, JSON.stringify(refs),
          context.actorIssuer, context.actorSubject]
      );
      const updated = await client.query(
        `UPDATE clinical_record.documents SET status='draft', current_revision=$5,
            record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
          RETURNING id, patient_id, encounter_id, document_type, status, current_revision,
            record_version, synthetic_only, created_by_issuer, created_by_subject, created_at, updated_at`,
        [context.tenantId, context.facilityId, context.purposeCode, documentId, nextRevision]
      );
      await writeAudit(client, context, { action: "update", resourceType: "clinical_document_revision", resourceId: documentId, correlationId });
      const event = await appendDocumentEvent(client, context, {
        documentId, version: updated.rows[0].record_version,
        eventType: "com.medflow.clinical-record.document-amended.v1", correlationId
      });
      const response = {
        document: publicDocument(updated.rows[0]), supersedes_revision: row.current_revision,
        event_id: event.id, replayed: false
      };
      await finishCommand(client, context, COMMANDS.amend, idempotencyKey, response);
      return response;
    });
    if (result.replayed) await deletePayloadBestEffort(payloadStore, receipt.object_id);
    return result;
  } catch (error) {
    await deletePayloadBestEffort(payloadStore, receipt.object_id);
    throw error;
  }
}

export async function enterClinicalDocumentInError(pool, context, {
  documentId, expectedVersion, reasonCode, idempotencyKey, correlationId = randomUUID()
}) {
  if (context.permissionCode !== COMMANDS.void) {
    throw clinicalError(403, "AUTHORIZATION_DENIED", "Clinical document void permission is required");
  }
  assertUuid(documentId, "document_id");
  assertExpectedVersion(expectedVersion);
  assertCommandHeaders(idempotencyKey, correlationId);
  if (typeof reasonCode !== "string" || reasonCode.trim().length < 10 || reasonCode.length > 128) {
    throw clinicalError(400, "INVALID_VOID_REASON", "A reason between 10 and 128 characters is required");
  }
  const digest = requestDigest({ documentId, expectedVersion, reasonCode });
  return withAuthorizedTransaction(pool, context, async client => {
    const command = await beginCommand(client, context, COMMANDS.void, idempotencyKey, digest);
    if (command.replayed) return { ...command.response, replayed: true };
    const current = await client.query(
      `SELECT id, status, current_revision, record_version FROM clinical_record.documents
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId]
    );
    if (current.rowCount !== 1) throw clinicalError(404, "CLINICAL_DOCUMENT_NOT_FOUND", "Clinical document was not found");
    if (current.rows[0].record_version !== expectedVersion) throw clinicalError(409, "VERSION_CONFLICT", "Clinical document changed; reload before correction");
    if (["entered_in_error", "archived"].includes(current.rows[0].status)) {
      throw clinicalError(409, "CLINICAL_DOCUMENT_TERMINAL", "Clinical document is already in a terminal state");
    }
    const updated = await client.query(
      `UPDATE clinical_record.documents SET status='entered_in_error',
          void_reason_code=$5, voided_by_issuer=$6, voided_by_subject=$7, voided_at=now(),
          record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        RETURNING id, patient_id, encounter_id, document_type, status, current_revision,
          record_version, synthetic_only, created_by_issuer, created_by_subject, created_at, updated_at`,
      [context.tenantId, context.facilityId, context.purposeCode, documentId,
        reasonCode.trim(), context.actorIssuer, context.actorSubject]
    );
    await writeAudit(client, context, { action: "update", resourceType: "clinical_document", resourceId: documentId, correlationId });
    const event = await appendDocumentEvent(client, context, {
      documentId, version: updated.rows[0].record_version,
      eventType: "com.medflow.clinical-record.document-entered-in-error.v1", correlationId
    });
    const response = { document: publicDocument(updated.rows[0]), event_id: event.id, replayed: false };
    await finishCommand(client, context, COMMANDS.void, idempotencyKey, response);
    return response;
  });
}
