import { sha256Canonical } from "../integration/domain-events.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const FIELD_KEYS = new Set(["name", "age", "sex", "encounter", "service"]);

function iso(value) {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "string" ? value : new Date(value).toISOString();
}

function invalidEvidence(message = "Evidence reference is invalid or not verifiable") {
  const error = new Error(message);
  error.code = "WORKFLOW_EVIDENCE_NOT_VERIFIED";
  error.status = 409;
  return error;
}

function verifiedRecord({
  evidenceRef, evidenceType, sourceResourceId, sourceSubresourceKey = null,
  sourceSha256, sourceVersion, sourceState, reviewedByIssuer,
  reviewedBySubject, reviewedAt
}) {
  if (!SHA256_PATTERN.test(sourceSha256 || "") ||
      !Number.isInteger(sourceVersion) || sourceVersion < 1 ||
      typeof reviewedByIssuer !== "string" || typeof reviewedBySubject !== "string" ||
      !reviewedAt) {
    throw invalidEvidence("Evidence source is missing a valid hash, version or human review attestation");
  }
  return Object.freeze({
    evidence_ref: evidenceRef,
    evidence_type: evidenceType,
    source_resource_id: sourceResourceId,
    source_subresource_key: sourceSubresourceKey,
    source_sha256: sourceSha256,
    source_version: sourceVersion,
    source_state: sourceState,
    source_reviewed_by_issuer: reviewedByIssuer,
    source_reviewed_by_subject: reviewedBySubject,
    source_reviewed_at: reviewedAt
  });
}

function parseEvidenceRef(evidenceRef) {
  if (typeof evidenceRef !== "string" || evidenceRef.length > 512) throw invalidEvidence();
  let match = evidenceRef.match(/^urn:medflow:evidence:capture-media:([0-9a-f-]{36}):([a-f0-9]{64})$/i);
  if (match) {
    if (!UUID_PATTERN.test(match[1])) throw invalidEvidence();
    return { type: "capture_media", resourceId: match[1].toLowerCase(), expectedSha256: match[2].toLowerCase() };
  }
  match = evidenceRef.match(/^urn:medflow:evidence:capture-field:([0-9a-f-]{36}):([a-z]+)$/i);
  if (match) {
    if (!UUID_PATTERN.test(match[1]) || !FIELD_KEYS.has(match[2])) throw invalidEvidence();
    return { type: "capture_field", resourceId: match[1].toLowerCase(), subresourceKey: match[2] };
  }
  match = evidenceRef.match(/^urn:medflow:evidence:identity-decision:([0-9a-f-]{36}):([0-9a-f-]{36})$/i);
  if (match) {
    if (!UUID_PATTERN.test(match[1]) || !UUID_PATTERN.test(match[2])) throw invalidEvidence();
    return {
      type: "identity_decision",
      resourceId: match[1].toLowerCase(),
      subresourceKey: match[2].toLowerCase()
    };
  }
  throw invalidEvidence("Only verified Capture media, accepted Capture fields and adjudicated identity decisions may satisfy workflow evidence");
}

export async function resolveWorkflowEvidence(client, context, {
  evidenceRef, patientId, encounterId
}) {
  const parsed = parseEvidenceRef(evidenceRef);

  if (parsed.type === "capture_media") {
    const result = await client.query(
      `SELECT m.id, m.sha256, m.byte_size, m.media_type, m.storage_version,
          m.storage_state, m.scan_status, m.scan_engine, m.scan_engine_version,
          m.scan_sha256, m.scanned_at, m.review_status,
          m.reviewed_by_issuer, m.reviewed_by_subject, m.reviewed_at, m.record_version,
          m.synthetic_only, i.patient_id, i.encounter_id, i.synthetic_only AS import_synthetic_only
         FROM capture.media_objects m
         JOIN capture.intake_imports i
           ON i.tenant_id=m.tenant_id AND i.facility_id=m.facility_id AND i.id=m.import_id
          AND i.purpose_code=m.purpose_code
        WHERE m.tenant_id=$1 AND m.facility_id=$2 AND m.purpose_code=$3 AND m.id=$4
        FOR SHARE OF m`,
      [context.tenantId, context.facilityId, context.purposeCode, parsed.resourceId]
    );
    if (result.rowCount !== 1) throw invalidEvidence("Capture media object is not visible in this encounter's authorized scope");
    const row = result.rows[0];
    if (
      row.synthetic_only !== true || row.import_synthetic_only !== true ||
      row.patient_id !== patientId || row.encounter_id !== encounterId ||
      row.storage_state !== "available" || row.scan_status !== "clean" ||
      row.review_status !== "approved" || row.scan_sha256 !== row.sha256 ||
      row.sha256 !== parsed.expectedSha256
    ) {
      throw invalidEvidence("Capture media must belong to this encounter, be clean, human-approved and match its immutable SHA-256");
    }
    return verifiedRecord({
      evidenceRef, evidenceType: "capture_media", sourceResourceId: row.id,
      sourceSha256: sha256Canonical({
        id: row.id, sha256: row.sha256, byte_size: Number(row.byte_size),
        media_type: row.media_type, storage_version: row.storage_version,
        record_version: row.record_version, storage_state: row.storage_state,
        scan_status: row.scan_status, scan_engine: row.scan_engine,
        scan_engine_version: row.scan_engine_version, scan_sha256: row.scan_sha256,
        scanned_at: iso(row.scanned_at), review_status: row.review_status,
        reviewed_by_issuer: row.reviewed_by_issuer,
        reviewed_by_subject: row.reviewed_by_subject,
        reviewed_at: iso(row.reviewed_at)
      }),
      sourceVersion: row.record_version, sourceState: "available",
      reviewedByIssuer: row.reviewed_by_issuer,
      reviewedBySubject: row.reviewed_by_subject,
      reviewedAt: row.reviewed_at
    });
  }

  if (parsed.type === "capture_field") {
    // Lock the parent import before the candidate, matching the write path's import -> candidate lock order.
    // This keeps a concurrent review/update from changing source provenance during task completion or stage advancement.
    const sourceImport = await client.query(
      `SELECT patient_id, encounter_id, review_state,
          record_version AS import_record_version, synthetic_only
         FROM capture.intake_imports
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        FOR SHARE`,
      [context.tenantId, context.facilityId, context.purposeCode, parsed.resourceId]
    );
    if (sourceImport.rowCount !== 1) {
      throw invalidEvidence("Capture import is not visible in this encounter's authorized scope");
    }
    const candidate = await client.query(
      `SELECT import_id, field_key, candidate_value, source_system,
          source_record_id, source_record_version, source_observed_at,
          review_status, reviewed_by_issuer, reviewed_by_subject, reviewed_at
         FROM capture.intake_candidates
        WHERE tenant_id=$1 AND facility_id=$2 AND import_id=$3 AND field_key=$4
        FOR SHARE`,
      [context.tenantId, context.facilityId, parsed.resourceId, parsed.subresourceKey]
    );
    if (candidate.rowCount !== 1) {
      throw invalidEvidence("Capture field candidate is not visible in this encounter's authorized scope");
    }
    const row = { ...candidate.rows[0], ...sourceImport.rows[0] };
    if (
      row.synthetic_only !== true || row.patient_id !== patientId ||
      row.encounter_id !== encounterId || row.review_status !== "accepted" ||
      !row.reviewed_by_issuer || !row.reviewed_by_subject || !row.reviewed_at
    ) {
      throw invalidEvidence("Capture field must belong to this encounter and have an accepted human review");
    }
    return verifiedRecord({
      evidenceRef, evidenceType: "capture_field", sourceResourceId: row.import_id,
      sourceSubresourceKey: row.field_key,
      sourceSha256: sha256Canonical({
        import_id: row.import_id, patient_id: row.patient_id, encounter_id: row.encounter_id,
        field_key: row.field_key, candidate_value: row.candidate_value,
        source_system: row.source_system, source_record_id: row.source_record_id,
        source_record_version: row.source_record_version,
        source_observed_at: iso(row.source_observed_at),
        review_status: row.review_status, reviewed_by_issuer: row.reviewed_by_issuer,
        reviewed_by_subject: row.reviewed_by_subject, reviewed_at: iso(row.reviewed_at)
      }),
      sourceVersion: 1, sourceState: "accepted",
      reviewedByIssuer: row.reviewed_by_issuer,
      reviewedBySubject: row.reviewed_by_subject,
      reviewedAt: row.reviewed_at
    });
  }

  const decision = await client.query(
    `SELECT c.id AS case_id, c.patient_id, c.facility_id, c.purpose_code,
        c.status AS case_status, c.match_state, c.created_by_issuer,
        c.created_by_subject, c.record_version AS case_record_version,
        d.id AS decision_id, d.case_version, d.decision, d.reason_code,
        d.decided_by_issuer, d.decided_by_subject, d.decided_at
       FROM patient_administration.identity_match_cases c
       JOIN patient_administration.identity_match_decisions d
         ON d.tenant_id=c.tenant_id AND d.case_id=c.id
       WHERE c.tenant_id=$1 AND c.facility_id=$2 AND c.purpose_code=$3
         AND c.id=$4 AND d.id=$5
       FOR SHARE OF c, d`,
    [context.tenantId, context.facilityId, context.purposeCode, parsed.resourceId, parsed.subresourceKey]
  );
  if (decision.rowCount !== 1) throw invalidEvidence("Identity decision is not visible in this encounter's authorized patient scope");
  const row = decision.rows[0];
  if (
    row.patient_id !== patientId || row.case_status !== "accepted" ||
    row.match_state !== "unmatched" || row.decision !== "accept_identifier" ||
    (row.created_by_issuer === row.decided_by_issuer &&
      row.created_by_subject === row.decided_by_subject)
  ) {
    throw invalidEvidence("Identity evidence must be a distinct-reviewer accepted identifier decision for this patient");
  }
  return verifiedRecord({
    evidenceRef, evidenceType: "identity_decision", sourceResourceId: row.case_id,
    sourceSubresourceKey: row.decision_id,
    sourceSha256: sha256Canonical({
      case_id: row.case_id, patient_id: row.patient_id, case_status: row.case_status,
      match_state: row.match_state, case_record_version: row.case_record_version,
      decision_id: row.decision_id, case_version: row.case_version,
      decision: row.decision, reason_code: row.reason_code,
      decided_by_issuer: row.decided_by_issuer,
      decided_by_subject: row.decided_by_subject, decided_at: iso(row.decided_at)
    }),
    sourceVersion: row.case_version, sourceState: "accepted",
    reviewedByIssuer: row.decided_by_issuer,
    reviewedBySubject: row.decided_by_subject,
    reviewedAt: row.decided_at
  });
}

export async function assertPersistedWorkflowEvidence(client, context, {
  taskId, patientId, encounterId, evidenceRefs
}) {
  if (!Array.isArray(evidenceRefs)) throw new TypeError("evidenceRefs must be an array");
  const existing = await client.query(
    `SELECT evidence_ref, evidence_type, source_resource_id, source_subresource_key,
        source_sha256, source_version, source_state, source_reviewed_by_issuer,
        source_reviewed_by_subject, source_reviewed_at
       FROM workflow.task_evidence
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND task_id=$4`,
    [context.tenantId, context.facilityId, context.purposeCode, taskId]
  );
  const byRef = new Map(existing.rows.map(row => [row.evidence_ref, row]));
  if (byRef.size !== evidenceRefs.length || evidenceRefs.some(ref => !byRef.has(ref))) {
    throw invalidEvidence("Task evidence references do not exactly match verified immutable evidence records");
  }
  for (const evidenceRef of evidenceRefs) {
    const current = await resolveWorkflowEvidence(client, context, { evidenceRef, patientId, encounterId });
    const persisted = byRef.get(evidenceRef);
    if (
      current.source_sha256 !== persisted.source_sha256 ||
      current.source_version !== persisted.source_version ||
      current.source_state !== persisted.source_state ||
      current.source_resource_id !== persisted.source_resource_id ||
      current.source_subresource_key !== persisted.source_subresource_key ||
      current.evidence_type !== persisted.evidence_type ||
      current.source_reviewed_by_issuer !== persisted.source_reviewed_by_issuer ||
      current.source_reviewed_by_subject !== persisted.source_reviewed_by_subject ||
      iso(current.source_reviewed_at) !== iso(persisted.source_reviewed_at)
    ) {
      throw invalidEvidence("A previously attached evidence source changed or is no longer approved");
    }
  }
  return existing.rows;
}
