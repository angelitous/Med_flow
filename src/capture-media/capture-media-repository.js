import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { lockCaptureMediaObject } from "../infrastructure/postgres/advisory-locks.js";
import { IdempotencyConflictError } from "../infrastructure/identity/errors.js";
import { createDomainEvent, appendOutboxEvent } from "../integration/domain-events.js";
import { assertMalwareScannerPort, assertMalwareScanResult } from "./malware-scanner-port.js";
import { MEDIA_ALLOWED_TYPES } from "./media-object-store-port.js";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const SYNTHETIC_FIXTURE_MARKER = Buffer.from("MEDFLOW-SYNTHETIC-FIXTURE-V1", "ascii");

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertCommandContext(context, permissionCode) {
  if (context?.permissionCode !== permissionCode) {
    throw httpError(403, "AUTHORIZATION_DENIED", `${permissionCode} permission is required`);
  }
}

function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(value)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}

function assertCorrelationId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw httpError(400, "INVALID_CORRELATION_ID", "A valid correlation identifier is required");
  }
}

function assertMediaId(value) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw httpError(400, "INVALID_MEDIA_OBJECT_ID", "media_object_id must be a UUID");
  }
}

function digest(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function mediaEvent(context, mediaId, version, eventType, correlationId) {
  return createDomainEvent(context, {
    aggregateType: "capture_media_object",
    aggregateId: mediaId,
    aggregateVersion: version,
    eventType,
    correlationId
  });
}

async function beginIdempotentCommand(client, context, commandType, key, requestDigest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, requestDigest]
  );
  if (inserted.rowCount === 1) return { replayed: false };

  const existing = await client.query(
    `SELECT request_sha256, response_payload
       FROM identity.command_idempotency
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5
      FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key]
  );
  if (existing.rowCount !== 1) throw new Error("Media idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestDigest) throw new IdempotencyConflictError();
  if (!existing.rows[0].response_payload) throw new Error("Committed media idempotency record has no response payload");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishIdempotentCommand(client, context, commandType, key, response) {
  const result = await client.query(
    `UPDATE identity.command_idempotency SET response_payload = $6::jsonb
      WHERE tenant_id = $1 AND actor_issuer = $2 AND actor_subject = $3
        AND command_type = $4 AND idempotency_key = $5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Media idempotency response could not be committed");
}

async function writeAccessEvent(client, context, { action, resourceId, correlationId }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome,
       policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'capture_media_object', $8, 'allowed', $9, $10)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceId,
      context.policyVersion, correlationId
    ]
  );
}

async function selectMediaObject(client, context, mediaId, { forUpdate = false } = {}) {
  const result = await client.query(
    `SELECT id, import_id, storage_provider, storage_version, sha256, byte_size,
            media_type, encryption_key_id, storage_state, scan_status, scan_engine,
            scan_engine_version, scan_sha256, scanned_at, review_status,
            reviewed_by_issuer, reviewed_by_subject, reviewed_at,
            retention_policy_code, retain_until, legal_hold, legal_hold_reason,
            record_version, created_at, updated_at, deleted_at
       FROM capture.media_objects
      WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
      ${forUpdate ? "FOR UPDATE" : ""}`,
    [context.tenantId, context.facilityId, mediaId]
  );
  if (result.rowCount !== 1) {
    throw httpError(404, "MEDIA_OBJECT_NOT_FOUND", "Media object is not visible in this facility and purpose scope");
  }
  return result.rows[0];
}

function publicMediaRecord(row) {
  return Object.freeze({
    id: row.id,
    import_id: row.import_id,
    sha256: row.sha256,
    evidence_ref: row.storage_state === "available" && row.scan_status === "clean" &&
      row.review_status === "approved" && row.scan_sha256 === row.sha256
      ? `urn:medflow:evidence:capture-media:${row.id}:${row.sha256}`
      : null,
    byte_size: Number(row.byte_size),
    media_type: row.media_type,
    storage_provider: row.storage_provider,
    storage_version: row.storage_version,
    storage_state: row.storage_state,
    scan_status: row.scan_status,
    scan_engine: row.scan_engine,
    scan_engine_version: row.scan_engine_version,
    scanned_at: row.scanned_at,
    review_status: row.review_status,
    reviewed_by: row.reviewed_by_issuer
      ? { issuer: row.reviewed_by_issuer, subject: row.reviewed_by_subject }
      : null,
    reviewed_at: row.reviewed_at,
    retention_policy_code: row.retention_policy_code,
    retain_until: row.retain_until,
    legal_hold: row.legal_hold,
    record_version: row.record_version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted_at: row.deleted_at
  });
}

function assertSyntheticFixture(bytes, synthetic) {
  if (synthetic !== true || !bytes.includes(SYNTHETIC_FIXTURE_MARKER)) {
    throw httpError(
      400,
      "SYNTHETIC_FIXTURE_REQUIRED",
      "This development-only Capture path accepts only explicitly marked synthetic fixtures"
    );
  }
}

function assertStorageReceipt(receipt, { mediaId, sha256, byteSize, mediaType, store }) {
  if (
    !receipt || receipt.object_id !== mediaId ||
    receipt.sha256 !== sha256 || receipt.byte_size !== byteSize ||
    receipt.media_type !== mediaType ||
    receipt.storage_provider !== store.provider ||
    receipt.storage_version !== store.storageVersion ||
    typeof receipt.encryption_key_id !== "string"
  ) {
    throw httpError(500, "MEDIA_STORAGE_RECEIPT_MISMATCH", "Encrypted storage receipt did not match the upload intent");
  }
}

export async function createCaptureMediaObject(pool, context, {
  importId, bytes: suppliedBytes, mediaType, synthetic,
  idempotencyKey, correlationId = randomUUID()
}, { store, scanner } = {}) {
  assertCommandContext(context, "capture.media.create");
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  if (typeof importId !== "string" || !UUID_PATTERN.test(importId)) {
    throw httpError(400, "INVALID_IMPORT_ID", "import_id must be a UUID");
  }
  if (!Buffer.isBuffer(suppliedBytes) && !(suppliedBytes instanceof Uint8Array)) {
    throw httpError(400, "INVALID_MEDIA_BYTES", "Media content must be supplied as bytes");
  }
  const bytes = Buffer.from(suppliedBytes);
  assertSyntheticFixture(bytes, synthetic);
  if (!MEDIA_ALLOWED_TYPES.includes(mediaType)) {
    throw httpError(415, "UNSUPPORTED_MEDIA_TYPE", "Only PDF, JPEG and PNG media types are accepted");
  }

  // Both dependencies are mandatory. A missing scanner must never fall back to an allow-all implementation.
  if (!store || typeof store.put !== "function" || typeof store.get !== "function") {
    throw httpError(503, "MEDIA_STORAGE_NOT_CONFIGURED", "An institution-managed encrypted media store is required");
  }
  assertMalwareScannerPort(scanner);

  if (typeof store.provider !== "string" || !/^[a-z][a-z0-9._-]{1,63}$/.test(store.provider)) {
    throw httpError(503, "MEDIA_STORAGE_NOT_CONFIGURED", "Media storage provider metadata is invalid");
  }
  if (!Number.isInteger(store.storageVersion) || store.storageVersion < 1) {
    throw httpError(503, "MEDIA_STORAGE_NOT_CONFIGURED", "Media storage format version is invalid");
  }
  if (bytes.length < 1 || bytes.length > store.maxBytes) {
    throw httpError(bytes.length > (store.maxBytes || 0) ? 413 : 400,
      bytes.length > (store.maxBytes || 0) ? "MEDIA_OBJECT_TOO_LARGE" : "EMPTY_MEDIA_OBJECT",
      "Media object size is outside the configured bounds");
  }

  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const byteSize = bytes.length;
  const requestDigest = digest({ importId, sha256, byteSize, mediaType, synthetic: true });
  const commandType = "capture.media.create";

  const intent = await withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, requestDigest
    );
    if (idempotency.replayed) {
      const row = await selectMediaObject(client, context, idempotency.response.id);
      return { mediaId: row.id, row, replayed: true };
    }

    const importResult = await client.query(
      `SELECT id FROM capture.intake_imports
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
          AND purpose_code = $4 AND synthetic_only = true`,
      [context.tenantId, context.facilityId, importId, context.purposeCode]
    );
    if (importResult.rowCount !== 1) {
      throw httpError(404, "INTAKE_IMPORT_NOT_FOUND", "Synthetic intake import is not visible in this facility and purpose scope");
    }

    const mediaId = randomUUID();
    await client.query(
      `INSERT INTO capture.media_objects (
         tenant_id, facility_id, id, import_id, purpose_code,
         storage_provider, storage_version, sha256, byte_size, media_type,
         storage_state, scan_status, review_status, synthetic_only,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
                 'upload_pending', 'not_scanned', 'pending', true, $11, $12)`,
      [
        context.tenantId, context.facilityId, mediaId, importId, context.purposeCode,
        store.provider, store.storageVersion, sha256, byteSize, mediaType,
        context.actorIssuer, context.actorSubject
      ]
    );

    const response = {
      id: mediaId, import_id: importId, storage_state: "upload_pending",
      sha256, byte_size: byteSize, media_type: mediaType, record_version: 1
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    await writeAccessEvent(client, context, {
      action: "create", resourceId: mediaId, correlationId
    });
    const event = mediaEvent(
      context, mediaId, 1, "com.medflow.capture.media-upload-intended.v1", correlationId
    );
    await appendOutboxEvent(client, context, event);
    return { mediaId, row: { id: mediaId, storage_state: "upload_pending" }, replayed: false };
  });

  if (intent.row.storage_state !== "upload_pending") {
    return { ...publicMediaRecord(intent.row), replayed: intent.replayed };
  }

  // Object storage and PostgreSQL cannot share a transaction. The durable upload_pending
  // manifest is the reconciliation anchor if the process stops between these steps.
  const receipt = await store.put({
    objectId: intent.mediaId,
    bytes,
    mediaType,
    expectedSha256: sha256
  });
  assertStorageReceipt(receipt, { mediaId: intent.mediaId, sha256, byteSize, mediaType, store });

  const stored = await store.get(intent.mediaId);
  assertStorageReceipt(stored.metadata, { mediaId: intent.mediaId, sha256, byteSize, mediaType, store });
  if (!stored.bytes.equals(bytes)) {
    throw httpError(500, "MEDIA_STORAGE_READBACK_MISMATCH", "Stored encrypted object did not reproduce the uploaded bytes");
  }

  let scan;
  try {
    const result = await scanner.scan({
      bytes: stored.bytes,
      sha256,
      byteSize,
      mediaType,
      objectId: intent.mediaId
    });
    scan = assertMalwareScanResult(result, sha256, mediaType);
  } catch {
    scan = Object.freeze({
      verdict: "error",
      engine: null,
      engine_version: null,
      scanned_sha256: null,
      media_type: mediaType
    });
  }

  const nextState = scan.verdict === "infected" ? "rejected" : "quarantined";
  const finalized = await withAuthorizedTransaction(pool, context, async client => {
    await lockCaptureMediaObject(client, intent.mediaId);
    const row = await selectMediaObject(client, context, intent.mediaId, { forUpdate: true });
    if (row.storage_state !== "upload_pending") return row;

    const result = await client.query(
      `UPDATE capture.media_objects
          SET encryption_key_id = $4,
              storage_state = $5,
              scan_status = $6,
              scan_engine = $7,
              scan_engine_version = $8,
              scan_sha256 = $9,
              review_status = $10,
              scanned_at = now(),
              record_version = record_version + 1,
              updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
        RETURNING id, import_id, storage_provider, storage_version, sha256, byte_size,
                  media_type, encryption_key_id, storage_state, scan_status, scan_engine,
                  scan_engine_version, scan_sha256, scanned_at, review_status,
                  reviewed_by_issuer, reviewed_by_subject, reviewed_at,
                  record_version, created_at, updated_at, deleted_at`,
      [
        context.tenantId, context.facilityId, intent.mediaId,
        receipt.encryption_key_id, nextState, scan.verdict,
        scan.engine, scan.engine_version, scan.scanned_sha256,
        scan.verdict === "infected" ? "not_required" : "pending"
      ]
    );
    if (result.rowCount !== 1) throw httpError(409, "MEDIA_OBJECT_STATE_CONFLICT", "Media upload state changed concurrently");

    await writeAccessEvent(client, context, {
      action: "update", resourceId: intent.mediaId, correlationId
    });
    const saved = result.rows[0];
    const event = mediaEvent(
      context, intent.mediaId, saved.record_version,
      scan.verdict === "infected"
        ? "com.medflow.capture.media-scan-rejected.v1"
        : "com.medflow.capture.media-quarantined.v1",
      correlationId
    );
    await appendOutboxEvent(client, context, event);

    const response = publicMediaRecord(saved);
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, {
      ...response,
      event_id: event.id
    });
    return saved;
  });

  return { ...publicMediaRecord(finalized), replayed: intent.replayed };
}

export async function getCaptureMediaObject(pool, context, mediaId, {
  correlationId = randomUUID()
} = {}) {
  assertCommandContext(context, "capture.media.read");
  assertMediaId(mediaId);
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const row = await selectMediaObject(client, context, mediaId);
    await writeAccessEvent(client, context, {
      action: "read", resourceId: mediaId, correlationId
    });
    return publicMediaRecord(row);
  });
}

export async function readApprovedCaptureMediaObject(pool, context, store, mediaId, {
  correlationId = randomUUID()
} = {}) {
  assertCommandContext(context, "capture.media.read");
  assertMediaId(mediaId);
  assertCorrelationId(correlationId);
  if (!store || typeof store.get !== "function") {
    throw httpError(503, "MEDIA_STORAGE_NOT_CONFIGURED", "An institution-managed media store is required");
  }
  const row = await withAuthorizedTransaction(pool, context, async client => {
    const record = await selectMediaObject(client, context, mediaId);
    if (record.storage_state !== "available" || record.review_status !== "approved" ||
        record.scan_status !== "clean" || record.scan_sha256 !== record.sha256) {
      throw httpError(409, "MEDIA_OBJECT_NOT_APPROVED", "Media bytes are unavailable until a clean scan and authorized human approval are recorded");
    }
    await writeAccessEvent(client, context, {
      action: "read", resourceId: mediaId, correlationId
    });
    return record;
  });

  const stored = await store.get(mediaId);
  assertStorageReceipt(stored.metadata, {
    mediaId,
    sha256: row.sha256,
    byteSize: Number(row.byte_size),
    mediaType: row.media_type,
    store
  });
  return Object.freeze({
    metadata: publicMediaRecord(row),
    bytes: stored.bytes
  });
}

export async function reviewCaptureMediaObject(pool, context, {
  mediaId, decision, expectedVersion, idempotencyKey,
  correlationId = randomUUID()
}) {
  assertCommandContext(context, "capture.media.review");
  assertMediaId(mediaId);
  if (!["approve", "reject"].includes(decision)) {
    throw httpError(400, "INVALID_MEDIA_REVIEW_DECISION", "Media review decision must be approve or reject");
  }
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const commandType = "capture.media.review";
  const requestDigest = digest({ mediaId, decision, expectedVersion });

  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, requestDigest
    );
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    await lockCaptureMediaObject(client, mediaId);
    const row = await selectMediaObject(client, context, mediaId, { forUpdate: true });
    if (row.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Media object changed; refresh before reviewing");
    }
    if (
      row.storage_state !== "quarantined" ||
      row.scan_status !== "clean" ||
      row.scan_sha256 !== row.sha256 ||
      row.review_status !== "pending"
    ) {
      throw httpError(409, "MEDIA_OBJECT_NOT_REVIEWABLE", "Only clean, quarantined media objects can be approved or rejected");
    }

    const storageState = decision === "approve" ? "available" : "rejected";
    const reviewStatus = decision === "approve" ? "approved" : "rejected";
    const result = await client.query(
      `UPDATE capture.media_objects
          SET storage_state = $4, review_status = $5,
              reviewed_by_issuer = $6, reviewed_by_subject = $7, reviewed_at = now(),
              record_version = record_version + 1, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
        RETURNING record_version, storage_state, review_status, updated_at`,
      [
        context.tenantId, context.facilityId, mediaId, storageState,
        reviewStatus, context.actorIssuer, context.actorSubject
      ]
    );
    await writeAccessEvent(client, context, {
      action: "update", resourceId: mediaId, correlationId
    });
    const event = mediaEvent(
      context, mediaId, result.rows[0].record_version,
      decision === "approve"
        ? "com.medflow.capture.media-approved.v1"
        : "com.medflow.capture.media-human-rejected.v1",
      correlationId
    );
    await appendOutboxEvent(client, context, event);

    const response = {
      id: mediaId,
      storage_state: result.rows[0].storage_state,
      review_status: result.rows[0].review_status,
      record_version: result.rows[0].record_version,
      updated_at: result.rows[0].updated_at,
      event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function deleteCaptureMediaObject(pool, context, store, {
  mediaId, expectedVersion, idempotencyKey,
  correlationId = randomUUID()
}) {
  assertCommandContext(context, "capture.media.delete");
  assertMediaId(mediaId);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  if (!store || typeof store.delete !== "function") {
    throw httpError(503, "MEDIA_STORAGE_NOT_CONFIGURED", "An institution-managed media store is required");
  }

  const commandType = "capture.media.delete";
  const requestDigest = digest({ mediaId, expectedVersion });
  const intent = await withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, requestDigest
    );
    if (idempotency.replayed && idempotency.response.storage_state === "deleted") {
      return { done: true, response: idempotency.response };
    }

    await lockCaptureMediaObject(client, mediaId);
    const row = await selectMediaObject(client, context, mediaId, { forUpdate: true });
    if (row.storage_provider !== store.provider) {
      throw httpError(503, "MEDIA_STORAGE_PROVIDER_MISMATCH", "Configured media store does not match the recorded custody provider");
    }
    if (row.legal_hold) {
      throw httpError(409, "MEDIA_OBJECT_LEGAL_HOLD", "Legal hold prevents deletion of this media object");
    }
    if (row.storage_state === "deleted") {
      const response = { id: mediaId, storage_state: "deleted", record_version: row.record_version };
      await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
      return { done: true, response };
    }

    if (row.storage_state !== "delete_pending") {
      if (row.record_version !== expectedVersion) {
        throw httpError(409, "VERSION_CONFLICT", "Media object changed; refresh before deletion");
      }
      if (!["quarantined", "available", "rejected"].includes(row.storage_state)) {
        throw httpError(409, "MEDIA_OBJECT_NOT_DELETABLE", "Media object is not in a deletable state");
      }
      const updated = await client.query(
        `UPDATE capture.media_objects
            SET storage_state = 'delete_pending',
                record_version = record_version + 1, updated_at = now()
          WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
          RETURNING record_version`,
        [context.tenantId, context.facilityId, mediaId]
      );
      await writeAccessEvent(client, context, {
        action: "update", resourceId: mediaId, correlationId
      });
      const event = mediaEvent(
        context, mediaId, updated.rows[0].record_version,
        "com.medflow.capture.media-deletion-requested.v1", correlationId
      );
      await appendOutboxEvent(client, context, event);
    }

    await finishIdempotentCommand(client, context, commandType, idempotencyKey, {
      id: mediaId, storage_state: "delete_pending"
    });
    return { done: false };
  });

  if (intent.done) return { ...intent.response, replayed: true };

  try {
    await store.delete(mediaId);
  } catch (error) {
    if (error.code !== "MEDIA_OBJECT_NOT_FOUND" && error.code !== "NOT_FOUND") throw error;
  }

  return withAuthorizedTransaction(pool, context, async client => {
    await lockCaptureMediaObject(client, mediaId);
    const row = await selectMediaObject(client, context, mediaId, { forUpdate: true });
    if (row.storage_state === "deleted") {
      return { id: mediaId, storage_state: "deleted", record_version: row.record_version, replayed: true };
    }
    if (row.storage_state !== "delete_pending") {
      throw httpError(409, "MEDIA_DELETE_STATE_CONFLICT", "Media object is not awaiting deletion");
    }
    const result = await client.query(
      `UPDATE capture.media_objects
          SET storage_state = 'deleted', deleted_at = now(),
              record_version = record_version + 1, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
        RETURNING record_version, deleted_at`,
      [context.tenantId, context.facilityId, mediaId]
    );
    await writeAccessEvent(client, context, {
      action: "update", resourceId: mediaId, correlationId
    });
    const event = mediaEvent(
      context, mediaId, result.rows[0].record_version,
      "com.medflow.capture.media-deleted.v1", correlationId
    );
    await appendOutboxEvent(client, context, event);
    const response = {
      id: mediaId,
      storage_state: "deleted",
      record_version: result.rows[0].record_version,
      deleted_at: result.rows[0].deleted_at,
      event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}



/**
 * Set institution-governed retention and legal-hold metadata.
 * A legal hold is actor-attributed and blocks both manual and automatic disposition.
 */
export async function setCaptureMediaRetention(pool, context, {
  mediaId, retentionPolicyCode = null, retainUntil = null,
  legalHold = false, legalHoldReason = null, expectedVersion,
  idempotencyKey, correlationId = randomUUID()
}) {
  assertCommandContext(context, "capture.media.retention");
  assertMediaId(mediaId);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  if (typeof legalHold !== "boolean") {
    throw httpError(400, "INVALID_LEGAL_HOLD", "legal_hold must be a boolean");
  }
  if (retentionPolicyCode !== null &&
      (typeof retentionPolicyCode !== "string" || !/^[a-z][a-z0-9._-]{1,63}$/.test(retentionPolicyCode))) {
    throw httpError(400, "INVALID_RETENTION_POLICY", "retention_policy_code is invalid");
  }
  let normalizedRetainUntil = null;
  if (retainUntil !== null) {
    if (typeof retainUntil !== "string" ||
        !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(retainUntil) ||
        !Number.isFinite(Date.parse(retainUntil))) {
      throw httpError(400, "INVALID_RETENTION_DATE", "retain_until must be an ISO-8601 timestamp with an explicit timezone");
    }
    normalizedRetainUntil = new Date(retainUntil).toISOString();
  }
  const reason = legalHold ? String(legalHoldReason ?? "").trim() : null;
  if (legalHold && (reason.length < 10 || reason.length > 500)) {
    throw httpError(400, "LEGAL_HOLD_REASON_REQUIRED", "A legal-hold reason of 10 to 500 characters is required");
  }
  if (!legalHold && legalHoldReason !== null) {
    throw httpError(400, "UNEXPECTED_LEGAL_HOLD_REASON", "legal_hold_reason is accepted only when legal_hold is true");
  }

  const commandType = "capture.media.retention";
  const request = {
    mediaId, retentionPolicyCode, retainUntil: normalizedRetainUntil,
    legalHold, legalHoldReason: reason, expectedVersion
  };
  return withAuthorizedTransaction(pool, context, async client => {
    const idempotency = await beginIdempotentCommand(
      client, context, commandType, idempotencyKey, digest(request)
    );
    if (idempotency.replayed) return { ...idempotency.response, replayed: true };

    await lockCaptureMediaObject(client, mediaId);
    const row = await selectMediaObject(client, context, mediaId, { forUpdate: true });
    if (row.record_version !== expectedVersion) {
      throw httpError(409, "VERSION_CONFLICT", "Media object changed; refresh before changing retention");
    }
    if (["delete_pending", "deleted"].includes(row.storage_state)) {
      throw httpError(409, "MEDIA_DISPOSITION_ALREADY_STARTED", "Retention cannot change after deletion disposition has started");
    }

    const result = await client.query(
      `UPDATE capture.media_objects
          SET retention_policy_code = $4,
              retain_until = $5,
              legal_hold = $6,
              legal_hold_reason = $7,
              legal_hold_by_issuer = $8,
              legal_hold_by_subject = $9,
              legal_hold_at = CASE WHEN $6 THEN now() ELSE NULL END,
              record_version = record_version + 1,
              updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
        RETURNING id, retention_policy_code, retain_until, legal_hold,
                  legal_hold_reason, record_version, updated_at`,
      [
        context.tenantId, context.facilityId, mediaId, retentionPolicyCode,
        normalizedRetainUntil, legalHold, reason,
        legalHold ? context.actorIssuer : null,
        legalHold ? context.actorSubject : null
      ]
    );
    if (result.rowCount !== 1) throw httpError(409, "MEDIA_OBJECT_STATE_CONFLICT", "Media retention state changed concurrently");

    await writeAccessEvent(client, context, {
      action: "update", resourceId: mediaId, correlationId
    });
    const event = mediaEvent(
      context, mediaId, result.rows[0].record_version,
      legalHold
        ? "com.medflow.capture.media-legal-hold-set.v1"
        : "com.medflow.capture.media-retention-updated.v1",
      correlationId
    );
    await appendOutboxEvent(client, context, event);
    const response = {
      id: mediaId,
      retention_policy_code: result.rows[0].retention_policy_code,
      retain_until: result.rows[0].retain_until,
      legal_hold: result.rows[0].legal_hold,
      legal_hold_reason: result.rows[0].legal_hold_reason,
      record_version: result.rows[0].record_version,
      updated_at: result.rows[0].updated_at,
      event_id: event.id
    };
    await finishIdempotentCommand(client, context, commandType, idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

function scannerErrorResult(mediaType) {
  return Object.freeze({
    verdict: "error",
    engine: null,
    engine_version: null,
    scanned_sha256: null,
    media_type: mediaType
  });
}

/**
 * Reconcile upload/delete sagas and perform due retention dispositions.
 * External storage operations are idempotent; every manifest transition is committed
 * with audit and outbox. Only a server-resolved capture.media.reconcile context may run it.
 */
export async function reconcileCaptureMediaObjects(pool, context, {
  store, scanner, limit = 20, correlationId = randomUUID()
} = {}) {
  assertCommandContext(context, "capture.media.reconcile");
  assertCorrelationId(correlationId);
  if (!store || typeof store.get !== "function" || typeof store.delete !== "function" ||
      typeof store.provider !== "string") {
    throw httpError(503, "MEDIA_STORAGE_NOT_CONFIGURED", "The recorded institution media store is required");
  }
  assertMalwareScannerPort(scanner);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw httpError(400, "INVALID_RECONCILIATION_LIMIT", "limit must be between 1 and 100");
  }

  const candidates = await withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT id
         FROM capture.media_objects
        WHERE storage_state IN ('upload_pending', 'delete_pending')
           OR (storage_state = 'quarantined' AND scan_status = 'error')
           OR (storage_state IN ('quarantined', 'available', 'rejected')
               AND legal_hold = false AND retain_until IS NOT NULL AND retain_until <= now())
        ORDER BY updated_at ASC
        LIMIT $1`,
      [limit]
    );
    return result.rows.map(row => row.id);
  });

  const summary = {
    examined: candidates.length,
    upload_reconciled: 0,
    upload_retryable: 0,
    retention_disposition_started: 0,
    deleted: 0,
    retryable: 0,
    skipped: 0,
    failures: []
  };

  for (const mediaId of candidates) {
    try {
      const action = await withAuthorizedTransaction(pool, context, async client => {
        await lockCaptureMediaObject(client, mediaId);
        const row = await selectMediaObject(client, context, mediaId, { forUpdate: true });
        if (row.storage_provider !== store.provider) {
          throw httpError(503, "MEDIA_STORAGE_PROVIDER_MISMATCH", "Configured store does not match the recorded custody provider");
        }

        if (row.storage_state === "delete_pending") {
          return { kind: "delete", retention: false };
        }

        const shouldDispose = ["quarantined", "available", "rejected"].includes(row.storage_state) &&
          !row.legal_hold && row.retain_until && new Date(row.retain_until).getTime() <= Date.now();
        if (shouldDispose) {
          const updated = await client.query(
            `UPDATE capture.media_objects
                SET storage_state = 'delete_pending',
                    record_version = record_version + 1,
                    updated_at = now()
              WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
              RETURNING record_version`,
            [context.tenantId, context.facilityId, mediaId]
          );
          await writeAccessEvent(client, context, {
            action: "update", resourceId: mediaId, correlationId
          });
          const event = mediaEvent(
            context, mediaId, updated.rows[0].record_version,
            "com.medflow.capture.media-retention-disposition-started.v1",
            correlationId
          );
          await appendOutboxEvent(client, context, event);
          return { kind: "delete", retention: true };
        }

        const needsUploadRecovery = row.storage_state === "upload_pending" ||
          (row.storage_state === "quarantined" && row.scan_status === "error");
        if (!needsUploadRecovery) return { kind: "skip" };

        const stored = await store.get(mediaId);
        assertStorageReceipt(stored.metadata, {
          mediaId,
          sha256: row.sha256,
          byteSize: Number(row.byte_size),
          mediaType: row.media_type,
          store
        });
        if (!Buffer.isBuffer(stored.bytes) ||
            createHash("sha256").update(stored.bytes).digest("hex") !== row.sha256) {
          throw httpError(500, "MEDIA_RECONCILIATION_INTEGRITY_FAILED", "Recovered bytes do not match the immutable manifest digest");
        }

        let scan;
        try {
          const result = await scanner.scan({
            bytes: stored.bytes,
            sha256: row.sha256,
            byteSize: Number(row.byte_size),
            mediaType: row.media_type,
            objectId: mediaId
          });
          scan = assertMalwareScanResult(result, row.sha256, row.media_type);
        } catch {
          scan = scannerErrorResult(row.media_type);
        }

        const nextState = scan.verdict === "infected" ? "rejected" : "quarantined";
        const result = await client.query(
          `UPDATE capture.media_objects
              SET encryption_key_id = $4,
                  storage_state = $5,
                  scan_status = $6,
                  scan_engine = $7,
                  scan_engine_version = $8,
                  scan_sha256 = $9,
                  review_status = $10,
                  scanned_at = now(),
                  record_version = record_version + 1,
                  updated_at = now()
            WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
            RETURNING record_version`,
          [
            context.tenantId, context.facilityId, mediaId,
            stored.metadata.encryption_key_id, nextState, scan.verdict,
            scan.engine, scan.engine_version, scan.scanned_sha256,
            scan.verdict === "infected" ? "not_required" : "pending"
          ]
        );
        await writeAccessEvent(client, context, {
          action: "update", resourceId: mediaId, correlationId
        });
        const event = mediaEvent(
          context, mediaId, result.rows[0].record_version,
          scan.verdict === "infected"
            ? "com.medflow.capture.media-reconciliation-rejected.v1"
            : "com.medflow.capture.media-upload-reconciled.v1",
          correlationId
        );
        await appendOutboxEvent(client, context, event);
        return { kind: "upload", verdict: scan.verdict };
      });

      if (action.kind === "skip") {
        summary.skipped += 1;
        continue;
      }
      if (action.kind === "upload") {
        if (action.verdict === "error") summary.upload_retryable += 1;
        else summary.upload_reconciled += 1;
        continue;
      }

      // A durable delete_pending state is committed before the external object is removed.
      if (action.retention) summary.retention_disposition_started += 1;
      try {
        await store.delete(mediaId);
      } catch (error) {
        if (error.code !== "MEDIA_OBJECT_NOT_FOUND" && error.code !== "NOT_FOUND") throw error;
      }
      const deleted = await withAuthorizedTransaction(pool, context, async client => {
        await lockCaptureMediaObject(client, mediaId);
    const row = await selectMediaObject(client, context, mediaId, { forUpdate: true });
        if (row.storage_state === "deleted") return false;
        if (row.storage_state !== "delete_pending") {
          throw httpError(409, "MEDIA_DELETE_STATE_CONFLICT", "Media object is not awaiting reconciliation deletion");
        }
        const result = await client.query(
          `UPDATE capture.media_objects
              SET storage_state = 'deleted', deleted_at = now(),
                  record_version = record_version + 1, updated_at = now()
            WHERE tenant_id = $1 AND facility_id = $2 AND id = $3
            RETURNING record_version`,
          [context.tenantId, context.facilityId, mediaId]
        );
        await writeAccessEvent(client, context, {
          action: "update", resourceId: mediaId, correlationId
        });
        const event = mediaEvent(
          context, mediaId, result.rows[0].record_version,
          "com.medflow.capture.media-reconciled-deleted.v1",
          correlationId
        );
        await appendOutboxEvent(client, context, event);
        return true;
      });
      if (deleted) summary.deleted += 1;
      else summary.skipped += 1;
    } catch (error) {
      summary.retryable += 1;
      summary.failures.push({
        media_object_id: mediaId,
        code: typeof error.code === "string" ? error.code : "MEDIA_RECONCILIATION_FAILED"
      });
    }
  }
  return Object.freeze(summary);
}
