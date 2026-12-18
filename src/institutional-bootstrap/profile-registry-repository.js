import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { validateInstitutionProfile, createBootstrapReport } from "./profile.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const OPERATIONS_PURPOSE = "operations";

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertPermission(context, expected) {
  if (context.permissionCode !== expected || context.purposeCode !== OPERATIONS_PURPOSE) {
    throw httpError(403, "AUTHORIZATION_DENIED", "Institution profile permission and operations purpose are required");
  }
}

function assertUuid(value, name) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertVersion(value) {
  if (!Number.isInteger(value) || value < 1 || value > 1000000) {
    throw httpError(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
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

function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function validateProfile(profile) {
  const result = validateInstitutionProfile(profile);
  if (!result.valid) {
    throw httpError(422, "INVALID_INSTITUTION_PROFILE", "Institution profile failed schema or semantic validation: " +
      result.issues.slice(0, 8).map(issue => issue.path + " " + issue.message).join("; "));
  }
  return {
    profile,
    schemaVersion: profile.schema_version,
    contentSha256: sha256(canonicalize(profile))
  };
}

async function beginIdempotent(client, context, operation, key, requestDigest) {
  const inserted = await client.query(
    `INSERT INTO organization.institution_profile_idempotency (
       tenant_id, facility_id, actor_issuer, actor_subject,
       operation_code, idempotency_key, request_sha256
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject, operation, key, requestDigest]
  );
  if (inserted.rowCount === 1) return { replayed: false };
  const existing = await client.query(
    `SELECT request_sha256, response_payload
       FROM organization.institution_profile_idempotency
      WHERE tenant_id = $1 AND facility_id = $2 AND actor_issuer = $3
        AND actor_subject = $4 AND operation_code = $5 AND idempotency_key = $6
      FOR UPDATE`,
    [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject, operation, key]
  );
  if (existing.rowCount !== 1) throw new Error("Profile idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestDigest) {
    throw httpError(409, "IDEMPOTENCY_CONFLICT", "Idempotency-Key was already used with a different request");
  }
  if (!existing.rows[0].response_payload) throw new Error("Profile idempotency result is incomplete");
  return { replayed: true, response: existing.rows[0].response_payload };
}

async function finishIdempotent(client, context, operation, key, response) {
  const result = await client.query(
    `UPDATE organization.institution_profile_idempotency
        SET response_payload = $7::jsonb
      WHERE tenant_id = $1 AND facility_id = $2 AND actor_issuer = $3
        AND actor_subject = $4 AND operation_code = $5 AND idempotency_key = $6`,
    [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject, operation, key, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Profile idempotency response could not be persisted");
}

async function audit(client, context, { action, profileId, correlationId }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome,
       policy_version, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'institution_profile', $8, 'allowed', $9, $10)`,
    [context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, profileId, context.policyVersion, correlationId]
  );
}

async function transition(client, context, { profileId, version, fromStatus, toStatus, reasonCode, correlationId }) {
  await client.query(
    `INSERT INTO organization.institution_profile_transitions (
       tenant_id, facility_id, profile_id, version, from_status, to_status,
       actor_issuer, actor_subject, reason_code, correlation_id
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [context.tenantId, context.facilityId, profileId, version, fromStatus,
      toStatus, context.actorIssuer, context.actorSubject, reasonCode, correlationId]
  );
}

async function getRevision(client, context, profileId, version) {
  const result = await client.query(
    `SELECT profile_id, version, schema_version, profile_json, content_sha256,
            status, created_by_issuer, created_by_subject, created_at,
            approved_by_issuer, approved_by_subject, approved_at,
            activated_by_issuer, activated_by_subject, activated_at,
            record_version, updated_at
       FROM organization.institution_profile_revisions
      WHERE tenant_id = $1 AND facility_id = $2 AND profile_id = $3 AND version = $4`,
    [context.tenantId, context.facilityId, profileId, version]
  );
  return result.rows[0] || null;
}

function revisionConflict(message = "Profile revision changed; refresh before retrying") {
  return httpError(409, "PROFILE_VERSION_CONFLICT", message);
}

export async function validateInstitutionProfileCommand(profile) {
  const result = validateInstitutionProfile(profile);
  if (!result.valid) {
    return { valid: false, issues: result.issues, report: null };
  }
  return {
    valid: true,
    issues: [],
    report: createBootstrapReport(profile, process.env)
  };
}

export async function listInstitutionProfiles(pool, context, { limit = 100, correlationId = randomUUID() } = {}) {
  assertPermission(context, "organization.profile.read");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw httpError(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const result = await client.query(
      `SELECT p.id, p.profile_key, p.current_version, p.active_version,
              p.created_by_issuer, p.created_by_subject, p.created_at, p.updated_at,
              latest.status AS latest_status, latest.content_sha256
         FROM organization.institution_profiles p
         JOIN organization.institution_profile_revisions latest
           ON latest.tenant_id = p.tenant_id AND latest.facility_id = p.facility_id
          AND latest.profile_id = p.id AND latest.version = p.current_version
        WHERE p.tenant_id = $1 AND p.facility_id = $2
        ORDER BY p.updated_at DESC, p.id
        LIMIT $3`,
      [context.tenantId, context.facilityId, limit]
    );
    await audit(client, context, { action: "read", profileId: null, correlationId });
    return result.rows;
  });
}

export async function getInstitutionProfile(pool, context, profileId, { correlationId = randomUUID() } = {}) {
  assertPermission(context, "organization.profile.read");
  assertUuid(profileId, "profile_id");
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const parent = await client.query(
      `SELECT id, profile_key, current_version, active_version, created_by_issuer,
              created_by_subject, created_at, updated_at
         FROM organization.institution_profiles
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3`,
      [context.tenantId, context.facilityId, profileId]
    );
    if (parent.rowCount !== 1) throw httpError(404, "INSTITUTION_PROFILE_NOT_FOUND", "Institution profile not found");
    const revisions = await client.query(
      `SELECT profile_id, version, schema_version, profile_json, content_sha256,
              status, created_by_issuer, created_by_subject, created_at,
              approved_by_issuer, approved_by_subject, approved_at,
              activated_by_issuer, activated_by_subject, activated_at,
              record_version, updated_at
         FROM organization.institution_profile_revisions
        WHERE tenant_id = $1 AND facility_id = $2 AND profile_id = $3
        ORDER BY version DESC`,
      [context.tenantId, context.facilityId, profileId]
    );
    const history = await client.query(
      `SELECT version, from_status, to_status, actor_issuer, actor_subject,
              reason_code, correlation_id, occurred_at
         FROM organization.institution_profile_transitions
        WHERE tenant_id = $1 AND facility_id = $2 AND profile_id = $3
        ORDER BY occurred_at DESC, id DESC`,
      [context.tenantId, context.facilityId, profileId]
    );
    await audit(client, context, { action: "read", profileId, correlationId });
    return { ...parent.rows[0], revisions: revisions.rows, history: history.rows };
  });
}

export async function createInstitutionProfile(pool, context, { profile, idempotencyKey, correlationId = randomUUID() }) {
  assertPermission(context, "organization.profile.create");
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const validated = validateProfile(profile);
  const requestDigest = sha256(canonicalize({ profile: validated.profile }));
  return withAuthorizedTransaction(pool, context, async client => {
    const prior = await beginIdempotent(client, context, "create", idempotencyKey, requestDigest);
    if (prior.replayed) return { ...prior.response, replayed: true };

    const profileId = randomUUID();
    const created = await client.query(
      `INSERT INTO organization.institution_profiles (
         tenant_id, facility_id, id, profile_key, current_version,
         created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, $4, 1, $5, $6)
       RETURNING id, profile_key, current_version, active_version, created_at, updated_at`,
      [context.tenantId, context.facilityId, profileId, profile.profile_id, context.actorIssuer, context.actorSubject]
    );
    await client.query(
      `INSERT INTO organization.institution_profile_revisions (
         tenant_id, facility_id, profile_id, version, schema_version,
         profile_json, content_sha256, status, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, 1, $4, $5::jsonb, $6, 'draft', $7, $8)`,
      [context.tenantId, context.facilityId, profileId, validated.schemaVersion,
        JSON.stringify(validated.profile), validated.contentSha256, context.actorIssuer, context.actorSubject]
    );
    await transition(client, context, {
      profileId, version: 1, fromStatus: null, toStatus: "draft",
      reasonCode: "profile_created", correlationId
    });
    await audit(client, context, { action: "create", profileId, correlationId });
    const response = { ...created.rows[0], status: "draft", content_sha256: validated.contentSha256 };
    await finishIdempotent(client, context, "create", idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function createInstitutionProfileRevision(pool, context, profileId, {
  profile, expectedVersion, idempotencyKey, correlationId = randomUUID()
}) {
  assertPermission(context, "organization.profile.revise");
  assertUuid(profileId, "profile_id");
  assertVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const validated = validateProfile(profile);
  const requestDigest = sha256(canonicalize({ profileId, expectedVersion, profile: validated.profile }));
  return withAuthorizedTransaction(pool, context, async client => {
    const prior = await beginIdempotent(client, context, "revise", idempotencyKey, requestDigest);
    if (prior.replayed) return { ...prior.response, replayed: true };

    const parent = await client.query(
      `SELECT profile_key, current_version FROM organization.institution_profiles
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 FOR UPDATE`,
      [context.tenantId, context.facilityId, profileId]
    );
    if (parent.rowCount !== 1) throw httpError(404, "INSTITUTION_PROFILE_NOT_FOUND", "Institution profile not found");
    if (parent.rows[0].current_version !== expectedVersion) throw revisionConflict();
    const currentRevision = await getRevision(client, context, profileId, expectedVersion);
    if (!currentRevision || currentRevision.status !== "active") {
      throw revisionConflict("Activate the current approved revision before creating another profile revision");
    }
    if (parent.rows[0].profile_key !== profile.profile_id) {
      throw httpError(400, "PROFILE_KEY_IMMUTABLE", "profile_id cannot change across revisions");
    }
    const version = expectedVersion + 1;
    const inserted = await client.query(
      `INSERT INTO organization.institution_profile_revisions (
         tenant_id, facility_id, profile_id, version, schema_version,
         profile_json, content_sha256, status, created_by_issuer, created_by_subject
       ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, 'draft', $8, $9)
       RETURNING version, status, content_sha256, created_at`,
      [context.tenantId, context.facilityId, profileId, version, validated.schemaVersion,
        JSON.stringify(validated.profile), validated.contentSha256, context.actorIssuer, context.actorSubject]
    );
    await client.query(
      `UPDATE organization.institution_profiles
          SET current_version = $4, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3`,
      [context.tenantId, context.facilityId, profileId, version]
    );
    await transition(client, context, {
      profileId, version, fromStatus: null, toStatus: "draft",
      reasonCode: "revision_created", correlationId
    });
    await audit(client, context, { action: "update", profileId, correlationId });
    const response = { profile_id: profileId, profile_key: profile.profile_id, ...inserted.rows[0] };
    await finishIdempotent(client, context, "revise", idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function approveInstitutionProfile(pool, context, profileId, {
  expectedVersion, idempotencyKey, correlationId = randomUUID()
}) {
  assertPermission(context, "organization.profile.approve");
  assertUuid(profileId, "profile_id");
  assertVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const requestDigest = sha256(canonicalize({ profileId, expectedVersion }));
  return withAuthorizedTransaction(pool, context, async client => {
    const prior = await beginIdempotent(client, context, "approve", idempotencyKey, requestDigest);
    if (prior.replayed) return { ...prior.response, replayed: true };

    const parent = await client.query(
      `SELECT current_version FROM organization.institution_profiles
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 FOR UPDATE`,
      [context.tenantId, context.facilityId, profileId]
    );
    if (parent.rowCount !== 1) throw httpError(404, "INSTITUTION_PROFILE_NOT_FOUND", "Institution profile not found");
    if (parent.rows[0].current_version !== expectedVersion) throw revisionConflict();
    const revision = await getRevision(client, context, profileId, expectedVersion);
    if (!revision || revision.status !== "draft") throw revisionConflict("Only the current draft revision can be approved");
    if (revision.created_by_issuer === context.actorIssuer && revision.created_by_subject === context.actorSubject) {
      throw httpError(403, "INDEPENDENT_APPROVAL_REQUIRED", "The author cannot approve their own institution profile revision");
    }

    const approved = await client.query(
      `UPDATE organization.institution_profile_revisions
          SET status = 'approved', approved_by_issuer = $5, approved_by_subject = $6,
              approved_at = now(), record_version = record_version + 1, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND profile_id = $3 AND version = $4
        RETURNING version, status, content_sha256, approved_at, record_version`,
      [context.tenantId, context.facilityId, profileId, expectedVersion, context.actorIssuer, context.actorSubject]
    );
    if (approved.rowCount !== 1) throw revisionConflict();
    await transition(client, context, {
      profileId, version: expectedVersion, fromStatus: "draft", toStatus: "approved",
      reasonCode: "independent_approval", correlationId
    });
    await audit(client, context, { action: "update", profileId, correlationId });
    const response = { profile_id: profileId, ...approved.rows[0] };
    await finishIdempotent(client, context, "approve", idempotencyKey, response);
    return { ...response, replayed: false };
  });
}

export async function activateInstitutionProfile(pool, context, profileId, {
  expectedVersion, idempotencyKey, correlationId = randomUUID()
}) {
  assertPermission(context, "organization.profile.activate");
  assertUuid(profileId, "profile_id");
  assertVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const requestDigest = sha256(canonicalize({ profileId, expectedVersion }));
  return withAuthorizedTransaction(pool, context, async client => {
    const prior = await beginIdempotent(client, context, "activate", idempotencyKey, requestDigest);
    if (prior.replayed) return { ...prior.response, replayed: true };

    const parent = await client.query(
      `SELECT profile_key, current_version, active_version
         FROM organization.institution_profiles
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3 FOR UPDATE`,
      [context.tenantId, context.facilityId, profileId]
    );
    if (parent.rowCount !== 1) throw httpError(404, "INSTITUTION_PROFILE_NOT_FOUND", "Institution profile not found");
    if (parent.rows[0].current_version !== expectedVersion) throw revisionConflict();
    const revision = await getRevision(client, context, profileId, expectedVersion);
    if (!revision || revision.status !== "approved") throw revisionConflict("Only the current independently approved revision can be activated");

    if (revision.profile_json?.deployment?.environment === "production") {
      throw httpError(409, "PRODUCTION_COMMISSIONING_NOT_IMPLEMENTED",
        "Production profile activation is blocked until institutional security, backup, identity and integration commissioning gates are implemented");
    }

    const previousVersion = parent.rows[0].active_version;
    if (previousVersion !== null) {
      const superseded = await client.query(
        `UPDATE organization.institution_profile_revisions
            SET status = 'superseded', record_version = record_version + 1, updated_at = now()
          WHERE tenant_id = $1 AND facility_id = $2 AND profile_id = $3
            AND version = $4 AND status = 'active'`,
        [context.tenantId, context.facilityId, profileId, previousVersion]
      );
      if (superseded.rowCount !== 1) throw revisionConflict("Active profile pointer is inconsistent with revision history");
      await transition(client, context, {
        profileId, version: previousVersion, fromStatus: "active", toStatus: "superseded",
        reasonCode: "previous_version_superseded", correlationId
      });
    }

    const activated = await client.query(
      `UPDATE organization.institution_profile_revisions
          SET status = 'active', activated_by_issuer = $5, activated_by_subject = $6,
              activated_at = now(), record_version = record_version + 1, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND profile_id = $3
          AND version = $4 AND status = 'approved'
        RETURNING version, status, content_sha256, activated_at, record_version`,
      [context.tenantId, context.facilityId, profileId, expectedVersion, context.actorIssuer, context.actorSubject]
    );
    if (activated.rowCount !== 1) throw revisionConflict();
    await client.query(
      `UPDATE organization.institution_profiles
          SET active_version = $4, updated_at = now()
        WHERE tenant_id = $1 AND facility_id = $2 AND id = $3`,
      [context.tenantId, context.facilityId, profileId, expectedVersion]
    );
    await transition(client, context, {
      profileId, version: expectedVersion, fromStatus: "approved", toStatus: "active",
      reasonCode: "profile_activated", correlationId
    });
    await audit(client, context, { action: "update", profileId, correlationId });
    const response = {
      profile_id: profileId,
      ...activated.rows[0],
      registry_activation_only: true,
      modules_activated: false,
      integrations_activated: false
    };
    await finishIdempotent(client, context, "activate", idempotencyKey, response);
    return { ...response, replayed: false };
  });
}
