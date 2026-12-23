import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import { withAuthorizedTransaction } from "../../infrastructure/postgres/transaction.js";
import { validateSandboxConnector } from "./connector-contract.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const PROTECTED_REFERENCE = /^urn:medflow:protected-reference:partner-resource:[A-Za-z0-9._:-]{8,180}$/;
const ERROR_CODE = /^[A-Z0-9_]{1,64}$/;
const OPERATIONS = "operations";
const PARTNER_POLL_SERVICE_CODE = "partner_sandbox_poll";
const DEFAULT_PARTNER_POLL_MAX_CONCURRENT = 8;
const DEFAULT_PARTNER_POLL_MAX_PER_FACILITY = 4;
const DEFAULT_PARTNER_POLL_MAX_JOB_ADMISSIONS_PER_MINUTE = 60;
const partnerProfileSchema = JSON.parse(await readFile(
  new URL("../../../contracts/partners/synthetic-his/v1/partner-profile.schema.json", import.meta.url),
  "utf8"
));
const profileValidator = new Ajv2020({ allErrors: true, strict: true }).compile(partnerProfileSchema);

function repoError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function assertScope(context, permission) {
  if (!context || context.permissionCode !== permission || context.purposeCode !== OPERATIONS) {
    throw repoError(403, "AUTHORIZATION_DENIED", "The required partner-sandbox permission and operations purpose are required");
  }
}

function assertUuid(value, name) {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw repoError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}

function assertCorrelationId(value) {
  assertUuid(value, "correlation_id");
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

function validateActorIdentity(context) {
  if (typeof context.actorIssuer !== "string" || !context.actorIssuer ||
      typeof context.actorSubject !== "string" || !context.actorSubject) {
    throw repoError(403, "INVALID_WORKER_IDENTITY", "A verified institutional service or operator identity is required");
  }
}

async function audit(client, context, { action, resourceType, resourceId, correlationId, outcome = "allowed" }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id, facility_id, actor_issuer, actor_subject, purpose_code,
       permission_code, action, resource_type, resource_id, outcome,
       policy_version, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      context.tenantId, context.facilityId, context.actorIssuer, context.actorSubject,
      context.purposeCode, context.permissionCode, action, resourceType, resourceId,
      outcome, context.policyVersion, correlationId
    ]
  );
}

async function appendTransition(client, context, {
  jobId, fromStatus, toStatus, attemptCount, leaseGeneration, reasonCode, correlationId
}) {
  await client.query(
    `INSERT INTO integration.partner_poll_job_transitions (
       tenant_id, facility_id, job_id, from_status, to_status,
       attempt_count, lease_generation, actor_issuer, actor_subject,
       reason_code, correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      context.tenantId, context.facilityId, jobId, fromStatus, toStatus,
      attemptCount, leaseGeneration, context.actorIssuer, context.actorSubject,
      reasonCode, correlationId
    ]
  );
}

async function acquirePartnerWorkerCapacityLock(client, context) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    ["medflow.partner-worker-capacity.v1:" + context.tenantId + ":" + PARTNER_POLL_SERVICE_CODE]
  );
}

async function lockPartnerWorkerCapacityPolicy(client, context) {
  // Transaction-scoped advisory lock avoids granting workers UPDATE access to the policy row.
  await acquirePartnerWorkerCapacityLock(client, context);
  const inserted = await client.query(
    `INSERT INTO integration.partner_worker_capacity_policies (
       tenant_id, service_code, max_concurrent, max_per_facility
     ) VALUES ($1,$2,$3,$4)
     ON CONFLICT (tenant_id, service_code) DO NOTHING
     RETURNING service_code`,
    [
      context.tenantId, PARTNER_POLL_SERVICE_CODE,
      DEFAULT_PARTNER_POLL_MAX_CONCURRENT, DEFAULT_PARTNER_POLL_MAX_PER_FACILITY
    ]
  );
  if (inserted.rowCount === 1) {
    await audit(client, context, {
      action: "create",
      resourceType: "partner_worker_capacity_policy",
      resourceId: context.tenantId,
      correlationId: randomUUID()
    });
  }
  const result = await client.query(
    `SELECT max_concurrent, max_per_facility, max_job_admissions_per_minute,
            LEAST(
              max_job_admissions_per_minute::numeric,
              admission_tokens + GREATEST(
                0,
                EXTRACT(EPOCH FROM (clock_timestamp() - admission_refilled_at))
                  * max_job_admissions_per_minute::numeric / 60.0
              )
            ) AS available_job_admissions
       FROM integration.partner_worker_capacity_policies
      WHERE tenant_id=$1 AND service_code=$2`,
    [context.tenantId, PARTNER_POLL_SERVICE_CODE]
  );
  if (result.rowCount !== 1) {
    throw repoError(503, "PARTNER_WORKER_CAPACITY_POLICY_UNAVAILABLE", "The institution-wide partner worker capacity policy could not be locked");
  }
  return result.rows[0];
}

export async function configurePartnerWorkerCapacityPolicy(pool, context, {
  maxConcurrent,
  maxPerFacility,
  maxJobAdmissionsPerMinute = DEFAULT_PARTNER_POLL_MAX_JOB_ADMISSIONS_PER_MINUTE,
  correlationId = randomUUID()
}) {
  assertScope(context, "integration.partner.sandbox.capacity.manage");
  validateActorIdentity(context);
  if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1 || maxConcurrent > 256 ||
      !Number.isInteger(maxPerFacility) || maxPerFacility < 1 || maxPerFacility > 50 ||
      maxPerFacility > maxConcurrent ||
      !Number.isInteger(maxJobAdmissionsPerMinute) ||
      maxJobAdmissionsPerMinute < 1 || maxJobAdmissionsPerMinute > 3600) {
    throw repoError(400, "INVALID_PARTNER_WORKER_CAPACITY", "maxConcurrent must be 1-256, maxPerFacility must be 1-50 and no greater than maxConcurrent, and maxJobAdmissionsPerMinute must be 1-3600");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    await acquirePartnerWorkerCapacityLock(client, context);
    let result = await client.query(
      `UPDATE integration.partner_worker_capacity_policies
          SET max_concurrent=$3,
              max_per_facility=$4,
              max_job_admissions_per_minute=$5::integer,
              admission_tokens=LEAST(admission_tokens,$5::numeric),
              admission_refilled_at=clock_timestamp(),
              updated_by_issuer=$6,
              updated_by_subject=$7,
              updated_at=clock_timestamp()
        WHERE tenant_id=$1 AND service_code=$2
        RETURNING service_code, max_concurrent, max_per_facility,
                  max_job_admissions_per_minute, updated_at`,
      [
        context.tenantId, PARTNER_POLL_SERVICE_CODE, maxConcurrent, maxPerFacility,
        maxJobAdmissionsPerMinute, context.actorIssuer, context.actorSubject
      ]
    );
    if (result.rowCount === 0) {
      result = await client.query(
        `INSERT INTO integration.partner_worker_capacity_policies (
           tenant_id, service_code, max_concurrent, max_per_facility,
           max_job_admissions_per_minute, admission_tokens, admission_refilled_at,
           updated_by_issuer, updated_by_subject, updated_at
         ) VALUES ($1,$2,$3,$4,$5::integer,$5::numeric,clock_timestamp(),$6,$7,clock_timestamp())
         RETURNING service_code, max_concurrent, max_per_facility,
                   max_job_admissions_per_minute, updated_at`,
        [
          context.tenantId, PARTNER_POLL_SERVICE_CODE, maxConcurrent, maxPerFacility,
          maxJobAdmissionsPerMinute, context.actorIssuer, context.actorSubject
        ]
      );
    }
    if (result.rowCount !== 1) {
      throw repoError(503, "PARTNER_WORKER_CAPACITY_POLICY_WRITE_FAILED", "The institutional capacity policy could not be updated or created");
    }
    await audit(client, context, {
      action: "update",
      resourceType: "partner_worker_capacity_policy",
      resourceId: context.tenantId,
      correlationId
    });
    return {
      serviceCode: result.rows[0].service_code,
      maxConcurrent: result.rows[0].max_concurrent,
      maxPerFacility: result.rows[0].max_per_facility,
      maxJobAdmissionsPerMinute: result.rows[0].max_job_admissions_per_minute,
      updatedAt: result.rows[0].updated_at
    };
  });
}

export async function registerPartnerSandboxConnector(pool, context, {
  connector,
  profile,
  correlationId = randomUUID()
}) {
  assertScope(context, "integration.partner.sandbox.manage");
  validateActorIdentity(context);
  assertCorrelationId(correlationId);
  if (!profileValidator(profile)) {
    const detail = (profileValidator.errors || []).slice(0, 6)
      .map(issue => (issue.instancePath || "/") + " " + issue.message)
      .join("; ");
    throw repoError(422, "INVALID_PARTNER_PROFILE_SCHEMA", "Partner profile does not match its closed, versioned schema: " + detail);
  }
  const validated = validateSandboxConnector(connector, profile);
  if (validated.tenantId !== context.tenantId || validated.facilityId !== context.facilityId) {
    throw repoError(403, "CONNECTOR_SCOPE_MISMATCH", "Connector tenant and facility must match the authenticated institutional scope");
  }
  const profileSha256 = sha256(canonicalize(profile));
  const connectorSha256 = sha256(canonicalize(validated));

  try {
    return await withAuthorizedTransaction(pool, context, async client => {
      const inserted = await client.query(
        `INSERT INTO integration.partner_connectors (
           tenant_id, facility_id, id, partner_id, profile_version,
           profile_sha256, connector_sha256, partner_profile_json, connector_json,
           status, created_by_issuer, created_by_subject
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,'draft',$10,$11)
         RETURNING id, partner_id, profile_version, status, profile_sha256,
                   connector_sha256, record_version, created_at`,
        [
          context.tenantId, context.facilityId, validated.connectorId,
          validated.partnerId, validated.profileVersion, profileSha256,
          connectorSha256, JSON.stringify(profile), JSON.stringify(validated),
          context.actorIssuer, context.actorSubject
        ]
      );
      await audit(client, context, {
        action: "create", resourceType: "partner_connector",
        resourceId: validated.connectorId, correlationId
      });
      return inserted.rows[0];
    });
  } catch (error) {
    if (error?.code === "23505") {
      throw repoError(409, "PARTNER_CONNECTOR_EXISTS", "A connector with this partner and profile version already exists in this facility");
    }
    throw error;
  }
}

export async function approvePartnerSandboxConnector(pool, context, connectorId, {
  correlationId = randomUUID()
} = {}) {
  assertScope(context, "integration.partner.sandbox.manage");
  validateActorIdentity(context);
  assertUuid(connectorId, "connector_id");
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const current = await client.query(
      `SELECT status, created_by_issuer, created_by_subject, record_version
         FROM integration.partner_connectors
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
        FOR UPDATE`,
      [context.tenantId, context.facilityId, connectorId]
    );
    if (current.rowCount !== 1) throw repoError(404, "PARTNER_CONNECTOR_NOT_FOUND", "Partner connector not found");
    const row = current.rows[0];
    if (row.status !== "draft") throw repoError(409, "PARTNER_CONNECTOR_STATE_CONFLICT", "Only a draft connector can be approved");
    if (row.created_by_issuer === context.actorIssuer && row.created_by_subject === context.actorSubject) {
      throw repoError(403, "FOUR_EYES_APPROVAL_REQUIRED", "The connector creator cannot approve their own connector");
    }
    const updated = await client.query(
      `UPDATE integration.partner_connectors
          SET status='approved', approved_by_issuer=$4, approved_by_subject=$5,
              approved_at=now(), record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND status='draft'
        RETURNING id, status, record_version, approved_at`,
      [context.tenantId, context.facilityId, connectorId, context.actorIssuer, context.actorSubject]
    );
    await audit(client, context, {
      action: "update", resourceType: "partner_connector",
      resourceId: connectorId, correlationId
    });
    return updated.rows[0];
  });
}

export async function activatePartnerSandboxConnector(pool, context, connectorId, {
  correlationId = randomUUID()
} = {}) {
  assertScope(context, "integration.partner.sandbox.manage");
  validateActorIdentity(context);
  assertUuid(connectorId, "connector_id");
  assertCorrelationId(correlationId);
  try {
    return await withAuthorizedTransaction(pool, context, async client => {
      const current = await client.query(
        `SELECT status, approved_by_issuer, approved_by_subject
           FROM integration.partner_connectors
          WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
          FOR UPDATE`,
        [context.tenantId, context.facilityId, connectorId]
      );
      if (current.rowCount !== 1) throw repoError(404, "PARTNER_CONNECTOR_NOT_FOUND", "Partner connector not found");
      if (current.rows[0].status !== "approved") {
        throw repoError(409, "PARTNER_CONNECTOR_STATE_CONFLICT", "Only an independently approved connector can be activated");
      }
      const updated = await client.query(
        `UPDATE integration.partner_connectors
            SET status='active', activated_by_issuer=$4, activated_by_subject=$5,
                activated_at=now(), record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND status='approved'
          RETURNING id, partner_id, profile_version, status, record_version, activated_at`,
        [context.tenantId, context.facilityId, connectorId, context.actorIssuer, context.actorSubject]
      );
      await audit(client, context, {
        action: "update", resourceType: "partner_connector",
        resourceId: connectorId, correlationId
      });
      return updated.rows[0];
    });
  } catch (error) {
    if (error?.code === "23505") {
      throw repoError(409, "ACTIVE_PARTNER_CONNECTOR_EXISTS", "An active connector for this partner already exists in this facility");
    }
    throw error;
  }
}

export async function addPartnerSandboxTarget(pool, context, connectorId, {
  sourceReferenceDigest,
  protectedReferenceRef,
  correlationId = randomUUID()
}) {
  assertScope(context, "integration.partner.sandbox.manage");
  validateActorIdentity(context);
  assertUuid(connectorId, "connector_id");
  assertCorrelationId(correlationId);
  if (typeof sourceReferenceDigest !== "string" || !SHA256.test(sourceReferenceDigest)) {
    throw repoError(400, "INVALID_SOURCE_REFERENCE_DIGEST", "sourceReferenceDigest must be an opaque 256-bit digest issued by the trusted source-reference registry");
  }
  if (typeof protectedReferenceRef !== "string" || !PROTECTED_REFERENCE.test(protectedReferenceRef)) {
    throw repoError(400, "INVALID_PROTECTED_REFERENCE", "A protected vault reference for the partner resource is required");
  }

  return withAuthorizedTransaction(pool, context, async client => {
    const connectorResult = await client.query(
      `SELECT connector_json FROM integration.partner_connectors
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND status='active'`,
      [context.tenantId, context.facilityId, connectorId]
    );
    if (connectorResult.rowCount !== 1) {
      throw repoError(409, "PARTNER_CONNECTOR_NOT_ACTIVE", "An active approved sandbox connector is required before adding targets");
    }
    const config = connectorResult.rows[0].connector_json;
    const inserted = await client.query(
      `INSERT INTO integration.partner_connector_targets (
         tenant_id, facility_id, connector_id, source_reference_digest,
         protected_reference_ref, created_by_issuer, created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (tenant_id, facility_id, connector_id, source_reference_digest) DO NOTHING
       RETURNING id, source_reference_digest, protected_reference_ref, status, created_at`,
      [
        context.tenantId, context.facilityId, connectorId, sourceReferenceDigest,
        protectedReferenceRef, context.actorIssuer, context.actorSubject
      ]
    );
    if (inserted.rowCount === 0) {
      const prior = await client.query(
        `SELECT id, source_reference_digest, protected_reference_ref, status
           FROM integration.partner_connector_targets
          WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3
            AND source_reference_digest=$4`,
        [context.tenantId, context.facilityId, connectorId, sourceReferenceDigest]
      );
      if (prior.rowCount !== 1 || prior.rows[0].protected_reference_ref !== protectedReferenceRef) {
        throw repoError(409, "PARTNER_TARGET_DIGEST_CONFLICT", "The protected target reference conflicts with an existing source digest");
      }
      return { ...prior.rows[0], alreadyExists: true };
    }

    const target = inserted.rows[0];
    const job = await client.query(
      `INSERT INTO integration.partner_poll_jobs (
         tenant_id, facility_id, connector_id, target_id, status,
         attempt_count, max_attempts, next_attempt_at,
         created_by_issuer, created_by_subject
       ) VALUES ($1,$2,$3,$4,'pending',0,$5,now(),$6,$7)
       RETURNING id, status, attempt_count, max_attempts, next_attempt_at`,
      [
        context.tenantId, context.facilityId, connectorId, target.id,
        config.retry.maxAttempts, context.actorIssuer, context.actorSubject
      ]
    );
    await client.query(
      `INSERT INTO integration.partner_poll_job_transitions (
         tenant_id, facility_id, job_id, from_status, to_status,
         attempt_count, lease_generation, actor_issuer, actor_subject,
         reason_code, correlation_id
       ) VALUES ($1,$2,$3,NULL,'pending',0,0,$4,$5,'poll_enqueued',$6)`,
      [context.tenantId, context.facilityId, job.rows[0].id,
        context.actorIssuer, context.actorSubject, correlationId]
    );
    await audit(client, context, {
      action: "create", resourceType: "partner_connector_target",
      resourceId: target.id, correlationId
    });
    return { ...target, job: job.rows[0], alreadyExists: false };
  });
}

export async function claimDuePartnerPollJobs(pool, context, {
  limit = 10,
  leaseSeconds = 120,
  correlationId = randomUUID()
} = {}) {
  assertScope(context, "integration.partner.sandbox.process");
  validateActorIdentity(context);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw repoError(400, "INVALID_BATCH_LIMIT", "Partner poll batch limit must be between 1 and 50");
  }
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 30 || leaseSeconds > 900) {
    throw repoError(400, "INVALID_LEASE_SECONDS", "Partner poll lease must be between 30 and 900 seconds");
  }
  assertCorrelationId(correlationId);

  return withAuthorizedTransaction(pool, context, async client => {
    // One tenant/service policy row serializes capacity admission across every facility and replica.
    const capacityPolicy = await lockPartnerWorkerCapacityPolicy(client, context);

    // Expired reservations are not counted. Physical cleanup is deliberately restricted to this facility.
    await client.query(
      `DELETE FROM integration.partner_worker_capacity_leases capacity
        WHERE capacity.tenant_id=$1 AND capacity.service_code=$2
          AND capacity.facility_id=$3
          AND (
            capacity.lease_until <= now()
            OR EXISTS (
              SELECT 1
                FROM integration.partner_poll_jobs job
               WHERE job.tenant_id=capacity.tenant_id
                 AND job.facility_id=capacity.facility_id
                 AND job.capacity_reservation_id=capacity.reservation_id
                 AND (job.status <> 'leased' OR job.lease_until <= now())
            )
          )`,
      [context.tenantId, PARTNER_POLL_SERVICE_CODE, context.facilityId]
    );
    const usage = await client.query(
      `SELECT
         count(*) FILTER (WHERE lease_until > now())::integer AS active_tenant,
         count(*) FILTER (WHERE facility_id=$3 AND lease_until > now())::integer AS active_facility
       FROM integration.partner_worker_capacity_leases
       WHERE tenant_id=$1 AND service_code=$2`,
      [context.tenantId, PARTNER_POLL_SERVICE_CODE, context.facilityId]
    );
    const activeTenant = usage.rows[0].active_tenant;
    const activeFacility = usage.rows[0].active_facility;
    const availableTenant = Math.max(0, capacityPolicy.max_concurrent - activeTenant);
    const availableFacility = Math.max(0, capacityPolicy.max_per_facility - activeFacility);
    const availableJobAdmissions = Math.max(0, Math.floor(Number(capacityPolicy.available_job_admissions)));
    const admissionLimit = Math.max(
      0,
      Math.min(limit, availableTenant, availableFacility, availableJobAdmissions)
    );

    const exhausted = await client.query(
      `SELECT id, attempt_count, lease_generation
         FROM integration.partner_poll_jobs
        WHERE tenant_id=$1 AND facility_id=$2 AND status='leased'
          AND lease_until <= now() AND attempt_count >= max_attempts
        ORDER BY lease_until, id
        LIMIT $3 FOR UPDATE SKIP LOCKED`,
      [context.tenantId, context.facilityId, limit]
    );
    for (const row of exhausted.rows) {
      const changed = await client.query(
        `UPDATE integration.partner_poll_jobs
            SET status='dead', lease_token=NULL, lease_owner_issuer=NULL,
                lease_owner_subject=NULL, lease_until=NULL, capacity_reservation_id=NULL,
                last_error_code=COALESCE(last_error_code,'LEASE_EXPIRED_MAX_ATTEMPTS'),
                record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
            AND status='leased' AND lease_until <= now()
          RETURNING id`,
        [context.tenantId, context.facilityId, row.id]
      );
      if (changed.rowCount !== 1) continue;
      await appendTransition(client, context, {
        jobId: row.id, fromStatus: "leased", toStatus: "dead",
        attemptCount: row.attempt_count, leaseGeneration: row.lease_generation,
        reasonCode: "retry_exhausted", correlationId
      });
      await audit(client, context, {
        action: "update", resourceType: "partner_poll_job",
        resourceId: row.id, correlationId, outcome: "denied"
      });
    }

    const due = await client.query(
      `SELECT j.id, j.connector_id, j.target_id, j.status AS prior_status,
              j.attempt_count, j.max_attempts, j.lease_generation,
              t.source_reference_digest, t.protected_reference_ref,
              c.partner_id, c.profile_version, c.partner_profile_json, c.connector_json
         FROM integration.partner_poll_jobs j
         JOIN integration.partner_connector_targets t
           ON t.tenant_id=j.tenant_id AND t.facility_id=j.facility_id
          AND t.connector_id=j.connector_id AND t.id=j.target_id
         JOIN integration.partner_connectors c
           ON c.tenant_id=j.tenant_id AND c.facility_id=j.facility_id
          AND c.id=j.connector_id
        WHERE j.tenant_id=$1 AND j.facility_id=$2
          AND c.status='active' AND t.status='active'
          AND j.attempt_count < j.max_attempts
          AND (
            (j.status='pending' AND j.next_attempt_at <= now())
            OR
            (j.status='leased' AND j.lease_until <= now())
          )
        ORDER BY j.next_attempt_at, j.created_at, j.id
        LIMIT $3
        FOR UPDATE OF j SKIP LOCKED`,
      [context.tenantId, context.facilityId, admissionLimit]
    );

    const claimed = [];
    for (const row of due.rows) {
      const leaseToken = randomUUID();
      const capacityReservationId = randomUUID();
      const priorStatus = row.prior_status;
      const changed = await client.query(
        `UPDATE integration.partner_poll_jobs
            SET status='leased', attempt_count=attempt_count+1,
                lease_generation=lease_generation+1, lease_token=$4,
                lease_owner_issuer=$5, lease_owner_subject=$6,
                lease_until=now()+($7::text||' seconds')::interval,
                capacity_reservation_id=$9,
                record_version=record_version+1, updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
            AND status=$8
          RETURNING id, attempt_count, max_attempts, lease_generation, lease_token, lease_until,
                    capacity_reservation_id`,
        [
          context.tenantId, context.facilityId, row.id, leaseToken,
          context.actorIssuer, context.actorSubject, leaseSeconds, priorStatus,
          capacityReservationId
        ]
      );
      if (changed.rowCount !== 1) continue;
      const lease = changed.rows[0];
      const reservation = await client.query(
        `INSERT INTO integration.partner_worker_capacity_leases (
           tenant_id, service_code, reservation_id, facility_id, lease_until
         )
         SELECT job.tenant_id, $2, job.capacity_reservation_id, job.facility_id, job.lease_until
           FROM integration.partner_poll_jobs job
          WHERE job.tenant_id=$1 AND job.facility_id=$3 AND job.id=$4
            AND job.status='leased'
            AND job.capacity_reservation_id=$5
            AND job.lease_token=$6
            AND job.lease_generation=$7
         RETURNING reservation_id`,
        [
          context.tenantId, PARTNER_POLL_SERVICE_CODE, context.facilityId, row.id,
          lease.capacity_reservation_id, lease.lease_token, lease.lease_generation
        ]
      );
      if (reservation.rowCount !== 1) {
        throw repoError(409, "PARTNER_WORKER_CAPACITY_LEASE_LOST", "The current partner poll job lease changed before its capacity reservation was created");
      }
      await appendTransition(client, context, {
        jobId: row.id, fromStatus: priorStatus, toStatus: "leased",
        attemptCount: lease.attempt_count, leaseGeneration: lease.lease_generation,
        reasonCode: priorStatus === "leased" ? "lease_reclaimed" : "lease_claimed",
        correlationId
      });
      await audit(client, context, {
        action: "update", resourceType: "partner_poll_job",
        resourceId: row.id, correlationId
      });
      claimed.push({
        id: row.id,
        connectorId: row.connector_id,
        targetId: row.target_id,
        sourceReferenceDigest: row.source_reference_digest,
        protectedReferenceRef: row.protected_reference_ref,
        partnerId: row.partner_id,
        profileVersion: row.profile_version,
        profile: row.partner_profile_json,
        connector: row.connector_json,
        attempt: lease.attempt_count,
        maxAttempts: lease.max_attempts,
        leaseGeneration: lease.lease_generation,
        leaseToken: lease.lease_token,
        leaseUntil: lease.lease_until
      });
    }
    return {
      claimed,
      exhaustedToDead: exhausted.rowCount,
      capacity: {
        serviceCode: PARTNER_POLL_SERVICE_CODE,
        maxConcurrent: capacityPolicy.max_concurrent,
        maxPerFacility: capacityPolicy.max_per_facility,
        maxJobAdmissionsPerMinute: capacityPolicy.max_job_admissions_per_minute,
        activeTenant: activeTenant + claimed.length,
        activeFacility: activeFacility + claimed.length,
        availableTenant: Math.max(0, availableTenant - claimed.length),
        availableFacility: Math.max(0, availableFacility - claimed.length),
        availableJobAdmissions: Math.max(0, availableJobAdmissions - claimed.length)
      }
    };
  });
}

async function lockCurrentLease(client, context, { jobId, leaseToken, leaseGeneration }) {
  const current = await client.query(
    `SELECT status, attempt_count, max_attempts, lease_generation, capacity_reservation_id
       FROM integration.partner_poll_jobs
      WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
        AND status='leased' AND lease_token=$4
        AND lease_generation=$5 AND lease_until > now()
      FOR UPDATE`,
    [context.tenantId, context.facilityId, jobId, leaseToken, leaseGeneration]
  );
  if (current.rowCount !== 1) {
    throw repoError(409, "PARTNER_POLL_LEASE_LOST", "The poll job lease expired or was superseded by another worker");
  }
  if (!current.rows[0].capacity_reservation_id) {
    throw repoError(409, "PARTNER_WORKER_CAPACITY_LEASE_LOST", "The current poll job has no distributed capacity reservation");
  }
  return current.rows[0];
}

async function releasePartnerWorkerCapacityLease(client, context, current) {
  const deleted = await client.query(
    `DELETE FROM integration.partner_worker_capacity_leases
      WHERE tenant_id=$1 AND service_code=$2 AND reservation_id=$3
        AND facility_id=$4
      RETURNING reservation_id`,
    [
      context.tenantId, PARTNER_POLL_SERVICE_CODE,
      current.capacity_reservation_id, context.facilityId
    ]
  );
  if (deleted.rowCount !== 1) {
    throw repoError(409, "PARTNER_WORKER_CAPACITY_LEASE_LOST", "The distributed capacity reservation is missing or no longer belongs to this facility");
  }
}

export async function releasePartnerPollJob(pool, context, {
  jobId, leaseToken, leaseGeneration, errorCode = "WORKER_SHUTDOWN",
  correlationId = randomUUID()
}) {
  assertScope(context, "integration.partner.sandbox.process");
  assertUuid(jobId, "job_id");
  assertUuid(leaseToken, "lease_token");
  if (!Number.isInteger(leaseGeneration) || leaseGeneration < 1 ||
      typeof errorCode !== "string" || !ERROR_CODE.test(errorCode)) {
    throw repoError(400, "INVALID_RELEASE_STATE", "A current lease and sanitized release code are required");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const current = await lockCurrentLease(client, context, { jobId, leaseToken, leaseGeneration });
    const nextAttemptCount = Math.max(0, current.attempt_count - 1);
    const changed = await client.query(
      `UPDATE integration.partner_poll_jobs
          SET status='pending', attempt_count=$6, next_attempt_at=now(),
              lease_token=NULL, lease_owner_issuer=NULL,
              lease_owner_subject=NULL, lease_until=NULL, capacity_reservation_id=NULL,
              last_error_code=$7, record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
          AND status='leased' AND lease_token=$4 AND lease_generation=$5
        RETURNING status, attempt_count, next_attempt_at, record_version`,
      [context.tenantId, context.facilityId, jobId, leaseToken, leaseGeneration,
        nextAttemptCount, errorCode]
    );
    if (changed.rowCount !== 1) {
      throw repoError(409, "PARTNER_POLL_LEASE_LOST", "The poll job lease changed before shutdown release completed");
    }
    await releasePartnerWorkerCapacityLease(client, context, current);
    await appendTransition(client, context, {
      jobId, fromStatus: "leased", toStatus: "pending",
      attemptCount: nextAttemptCount, leaseGeneration,
      reasonCode: "retry_scheduled", correlationId
    });
    await audit(client, context, {
      action: "update", resourceType: "partner_poll_job",
      resourceId: jobId, correlationId, outcome: "allowed"
    });
    return {
      id: jobId,
      status: changed.rows[0].status,
      attemptCount: changed.rows[0].attempt_count,
      nextAttemptAt: changed.rows[0].next_attempt_at,
      recordVersion: changed.rows[0].record_version
    };
  });
}

export async function completePartnerPollJob(pool, context, {
  jobId, leaseToken, leaseGeneration, pollIntervalSeconds,
  correlationId = randomUUID()
}) {
  assertScope(context, "integration.partner.sandbox.process");
  assertUuid(jobId, "job_id");
  assertUuid(leaseToken, "lease_token");
  if (!Number.isInteger(leaseGeneration) || leaseGeneration < 1) {
    throw repoError(400, "INVALID_LEASE_GENERATION", "leaseGeneration must be a positive integer");
  }
  if (!Number.isInteger(pollIntervalSeconds) || pollIntervalSeconds < 30 || pollIntervalSeconds > 86400) {
    throw repoError(400, "INVALID_POLL_INTERVAL", "pollIntervalSeconds must be between 30 and 86400");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const current = await lockCurrentLease(client, context, { jobId, leaseToken, leaseGeneration });
    const changed = await client.query(
      `UPDATE integration.partner_poll_jobs
          SET status='pending', attempt_count=0,
              next_attempt_at=now()+($6::text||' seconds')::interval,
              lease_token=NULL, lease_owner_issuer=NULL,
              lease_owner_subject=NULL, lease_until=NULL, capacity_reservation_id=NULL,
              last_error_code=NULL, record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
          AND status='leased' AND lease_token=$4 AND lease_generation=$5
        RETURNING next_attempt_at, record_version`,
      [context.tenantId, context.facilityId, jobId, leaseToken, leaseGeneration, pollIntervalSeconds]
    );
    if (changed.rowCount !== 1) {
      throw repoError(409, "PARTNER_POLL_LEASE_LOST", "The poll job lease changed before completion was committed");
    }
    await releasePartnerWorkerCapacityLease(client, context, current);
    await appendTransition(client, context, {
      jobId, fromStatus: "leased", toStatus: "pending",
      attemptCount: 0, leaseGeneration,
      reasonCode: "poll_completed", correlationId
    });
    await audit(client, context, {
      action: "update", resourceType: "partner_poll_job",
      resourceId: jobId, correlationId
    });
    return { id: jobId, status: "pending", nextAttemptAt: changed.rows[0].next_attempt_at, recordVersion: changed.rows[0].record_version, priorAttemptCount: current.attempt_count };
  });
}

export async function retryPartnerPollJob(pool, context, {
  jobId, leaseToken, leaseGeneration, delayMs, errorCode,
  correlationId = randomUUID()
}) {
  assertScope(context, "integration.partner.sandbox.process");
  assertUuid(jobId, "job_id");
  assertUuid(leaseToken, "lease_token");
  if (!Number.isInteger(leaseGeneration) || leaseGeneration < 1) {
    throw repoError(400, "INVALID_LEASE_GENERATION", "leaseGeneration must be a positive integer");
  }
  if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 300000) {
    throw repoError(400, "INVALID_RETRY_DELAY", "Retry delay must be between 0 and 300000 milliseconds");
  }
  if (typeof errorCode !== "string" || !ERROR_CODE.test(errorCode)) {
    throw repoError(400, "INVALID_PARTNER_ERROR_CODE", "errorCode must be a sanitized uppercase code");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const current = await lockCurrentLease(client, context, { jobId, leaseToken, leaseGeneration });
    const exhausted = current.attempt_count >= current.max_attempts;
    const nextStatus = exhausted ? "dead" : "pending";
    const changed = await client.query(
      `UPDATE integration.partner_poll_jobs
          SET status=$6,
              next_attempt_at=CASE WHEN $6='pending' THEN now()+($7::text||' milliseconds')::interval ELSE next_attempt_at END,
              lease_token=NULL, lease_owner_issuer=NULL,
              lease_owner_subject=NULL, lease_until=NULL, capacity_reservation_id=NULL,
              last_error_code=$8, record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
          AND status='leased' AND lease_token=$4 AND lease_generation=$5
        RETURNING status, attempt_count, next_attempt_at, record_version`,
      [context.tenantId, context.facilityId, jobId, leaseToken, leaseGeneration,
        nextStatus, delayMs, errorCode]
    );
    if (changed.rowCount !== 1) {
      throw repoError(409, "PARTNER_POLL_LEASE_LOST", "The poll job lease changed before retry was committed");
    }
    await releasePartnerWorkerCapacityLease(client, context, current);
    await appendTransition(client, context, {
      jobId, fromStatus: "leased", toStatus: nextStatus,
      attemptCount: current.attempt_count, leaseGeneration,
      reasonCode: exhausted ? "retry_exhausted" : "retry_scheduled", correlationId
    });
    await audit(client, context, {
      action: "update", resourceType: "partner_poll_job",
      resourceId: jobId, correlationId, outcome: exhausted ? "denied" : "allowed"
    });
    return {
      id: jobId, status: changed.rows[0].status,
      attemptCount: changed.rows[0].attempt_count,
      nextAttemptAt: changed.rows[0].next_attempt_at,
      recordVersion: changed.rows[0].record_version
    };
  });
}

export async function quarantinePartnerPollJob(pool, context, {
  jobId, leaseToken, leaseGeneration, errorCode,
  correlationId = randomUUID()
}) {
  assertScope(context, "integration.partner.sandbox.process");
  assertUuid(jobId, "job_id");
  assertUuid(leaseToken, "lease_token");
  if (!Number.isInteger(leaseGeneration) || leaseGeneration < 1 ||
      typeof errorCode !== "string" || !ERROR_CODE.test(errorCode)) {
    throw repoError(400, "INVALID_QUARANTINE_STATE", "A current lease and sanitized error code are required");
  }
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const current = await lockCurrentLease(client, context, { jobId, leaseToken, leaseGeneration });
    const changed = await client.query(
      `UPDATE integration.partner_poll_jobs
          SET status='quarantined', lease_token=NULL, lease_owner_issuer=NULL,
              lease_owner_subject=NULL, lease_until=NULL, capacity_reservation_id=NULL, last_error_code=$6,
              record_version=record_version+1, updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND id=$3
          AND status='leased' AND lease_token=$4 AND lease_generation=$5
        RETURNING status, record_version`,
      [context.tenantId, context.facilityId, jobId, leaseToken, leaseGeneration, errorCode]
    );
    if (changed.rowCount !== 1) {
      throw repoError(409, "PARTNER_POLL_LEASE_LOST", "The poll job lease changed before quarantine was committed");
    }
    await releasePartnerWorkerCapacityLease(client, context, current);
    await appendTransition(client, context, {
      jobId, fromStatus: "leased", toStatus: "quarantined",
      attemptCount: current.attempt_count, leaseGeneration,
      reasonCode: "poll_quarantined", correlationId
    });
    await audit(client, context, {
      action: "update", resourceType: "partner_poll_job",
      resourceId: jobId, correlationId, outcome: "denied"
    });
    return { id: jobId, status: changed.rows[0].status, recordVersion: changed.rows[0].record_version };
  });
}

export function createPartnerSandboxPersistencePorts(pool, context, {
  connectorId,
  targetId
}) {
  assertUuid(connectorId, "connector_id");
  assertUuid(targetId, "target_id");

  const cursorStore = {
    async read(readConnectorId, sourceReferenceDigest) {
      if (readConnectorId !== connectorId || !SHA256.test(sourceReferenceDigest || "")) {
        throw repoError(400, "INVALID_CURSOR_SCOPE", "Cursor scope does not match the leased partner target");
      }
      return withAuthorizedTransaction(pool, context, async client => {
        const result = await client.query(
          `SELECT revision, etag, source_version_token, source_last_updated, observation_id
             FROM integration.partner_connector_cursors
            WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3
              AND source_reference_digest=$4`,
          [context.tenantId, context.facilityId, connectorId, sourceReferenceDigest]
        );
        if (result.rowCount === 0) return null;
        return {
          revision: result.rows[0].revision,
          etag: result.rows[0].etag,
          sourceVersionToken: result.rows[0].source_version_token,
          sourceLastUpdated: result.rows[0].source_last_updated,
          observationId: result.rows[0].observation_id
        };
      });
    },
    async compareAndSwap({ connectorId: requestedConnectorId, sourceReferenceDigest, expectedRevision, nextCursor }) {
      if (requestedConnectorId !== connectorId || !SHA256.test(sourceReferenceDigest || "") ||
          !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 ||
          nextCursor?.revision !== expectedRevision + 1) {
        throw repoError(400, "INVALID_CURSOR_CAS", "Cursor compare-and-swap input is invalid or out of scope");
      }
      return withAuthorizedTransaction(pool, context, async client => {
        if (expectedRevision === 0) {
          const inserted = await client.query(
            `INSERT INTO integration.partner_connector_cursors (
               tenant_id, facility_id, connector_id, target_id, source_reference_digest,
               revision, etag, source_version_token, source_last_updated, observation_id, updated_at
             )
             VALUES ($1,$2,$3,$4,$5,1,$6,$7,$8,$9,now())
             ON CONFLICT (tenant_id, facility_id, connector_id, source_reference_digest) DO NOTHING
             RETURNING revision`,
            [
              context.tenantId, context.facilityId, connectorId, targetId, sourceReferenceDigest,
              nextCursor.etag, nextCursor.sourceVersionToken, nextCursor.sourceLastUpdated,
              nextCursor.observationId
            ]
          );
          return inserted.rowCount === 1
            ? { saved: true, revision: inserted.rows[0].revision }
            : { saved: false };
        }

        const updated = await client.query(
          `UPDATE integration.partner_connector_cursors
              SET revision=$6, etag=$7, source_version_token=$8,
                  source_last_updated=$9, observation_id=$10, updated_at=now()
            WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3
              AND source_reference_digest=$4 AND target_id=$5 AND revision=$11
            RETURNING revision`,
          [
            context.tenantId, context.facilityId, connectorId, sourceReferenceDigest,
            targetId, nextCursor.revision, nextCursor.etag, nextCursor.sourceVersionToken,
            nextCursor.sourceLastUpdated, nextCursor.observationId, expectedRevision
          ]
        );
        return updated.rowCount === 1
          ? { saved: true, revision: updated.rows[0].revision }
          : { saved: false };
      });
    }
  };

  const shadowSink = {
    async appendObservation({ observation, idempotencyKey }) {
      if (!observation || observation.connectorId !== connectorId ||
          observation.sourceReferenceDigest == null ||
          observation.idempotencyKey !== idempotencyKey ||
          !SHA256.test(idempotencyKey || "") ||
          !SHA256.test(observation.payloadDigest || "")) {
        throw repoError(400, "INVALID_SHADOW_OBSERVATION", "Shadow observation is invalid or out of connector scope");
      }
      const outcome = observation.outcome;
      return withAuthorizedTransaction(pool, context, async client => {
        const inserted = await client.query(
          `INSERT INTO integration.partner_shadow_observations (
             tenant_id, facility_id, connector_id, target_id, observation_id,
             source_reference_digest, source_version_token, source_last_updated,
             etag, outcome, reason_code, aggregate_id, location_id,
             clinical_status, occurred_at, payload_sha256, observed_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           ON CONFLICT (tenant_id, facility_id, connector_id, observation_id) DO NOTHING
           RETURNING observation_id`,
          [
            context.tenantId, context.facilityId, connectorId, targetId,
            observation.observationId, observation.sourceReferenceDigest,
            observation.sourceVersionToken, observation.sourceLastUpdated,
            observation.etag, outcome, observation.reasonCode,
            observation.aggregateId, observation.locationId,
            observation.status, observation.occurredAt,
            observation.payloadDigest, observation.observedAt
          ]
        );
        if (inserted.rowCount === 1) {
          await audit(client, context, {
            action: "create", resourceType: "partner_shadow_observation",
            resourceId: targetId, correlationId: randomUUID()
          });
          return { stored: true, duplicate: false };
        }
        const existing = await client.query(
          `SELECT source_reference_digest, source_version_token, payload_sha256,
                  outcome, aggregate_id, location_id
             FROM integration.partner_shadow_observations
            WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3 AND observation_id=$4`,
          [context.tenantId, context.facilityId, connectorId, observation.observationId]
        );
        const row = existing.rows[0];
        if (!row || row.source_reference_digest !== observation.sourceReferenceDigest ||
            row.source_version_token !== observation.sourceVersionToken ||
            row.payload_sha256 !== observation.payloadDigest ||
            row.outcome !== outcome ||
            row.aggregate_id !== observation.aggregateId ||
            row.location_id !== observation.locationId) {
          throw repoError(409, "SHADOW_OBSERVATION_CONFLICT", "A shadow observation identity was reused with divergent content");
        }
        return { stored: true, duplicate: true };
      });
    }
  };

  return Object.freeze({ cursorStore, shadowSink });
}
