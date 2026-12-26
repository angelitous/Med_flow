import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { assertClinicalConfigurationDraft, assertClinicalConfigurationScope } from "./clinical-configuration-contract.js";
import { assertAuthoritySourceMatchesPolicy } from "./clinical-authority-source-contract.js";
import { getActiveClinicalAuthoritySource } from "./clinical-authority-source-repository.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9._~-]{8,128}$/;
const ALLOWED_PURPOSES = new Set(["treatment", "quality", "research"]);

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  throw error;
}
function assertPermission(context, permission) {
  if (context.permissionCode !== permission || !ALLOWED_PURPOSES.has(context.purposeCode)) {
    fail(403, "AUTHORIZATION_DENIED", permission + " permission and a clinical governance purpose are required");
  }
}
function assertUuid(value, name) {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    fail(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}
function assertVersion(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000000) {
    fail(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
  }
}
function assertIdempotencyKey(value) {
  if (typeof value !== "string" || !IDEMPOTENCY_PATTERN.test(value)) {
    fail(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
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
function requestDigest(value) {
  return sha256(canonicalize(value));
}
function expectedArtifactCode(reference, prefix, label) {
  if (typeof reference !== "string" || reference.trim().length < 3 || reference.length > 160) {
    fail(400, "INVALID_" + label.toUpperCase() + "_REFERENCE", label + " reference is required");
  }
  const value = reference.startsWith(prefix + ":") ? reference.slice(prefix.length + 1) : reference;
  if (!/^[a-z0-9][a-z0-9._-]{2,95}$/.test(value)) {
    fail(400, "INVALID_" + label.toUpperCase() + "_REFERENCE", label + " reference is not a registered MEDFLOW artifact code");
  }
  return value;
}
function revisionConflict(message = "Clinical configuration revision changed; refresh before retrying") {
  return Object.assign(new Error(message), { status: 409, code: "CLINICAL_CONFIGURATION_VERSION_CONFLICT" });
}
async function beginCommand(client, context, commandType, key, digest) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id, actor_issuer, actor_subject, command_type, idempotency_key, request_sha256
     ) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, digest]
  );
  if (inserted.rowCount === 1) return { replayed: false };
  const existing = await client.query(
    `SELECT request_sha256, response_payload
       FROM identity.command_idempotency
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5
      FOR UPDATE`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key]
  );
  if (existing.rowCount !== 1) throw new Error("Clinical configuration idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) {
    fail(409, "IDEMPOTENCY_CONFLICT", "Idempotency-Key was already used with a different clinical configuration request");
  }
  if (!existing.rows[0].response_payload) throw new Error("Clinical configuration idempotency response is missing");
  return { replayed: true, response: existing.rows[0].response_payload };
}
async function finishCommand(client, context, commandType, key, response) {
  const result = await client.query(
    `UPDATE identity.command_idempotency SET response_payload=$6::jsonb
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5`,
    [context.tenantId, context.actorIssuer, context.actorSubject, commandType, key, JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Clinical configuration idempotency response could not be persisted");
}
async function writeAudit(client, context, { action, resourceId, correlationId }) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id,facility_id,actor_issuer,actor_subject,purpose_code,permission_code,
       action,resource_type,resource_id,outcome,policy_version,correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'clinical_document_configuration',$8,'allowed',$9,$10)`,
    [context.tenantId,context.facilityId,context.actorIssuer,context.actorSubject,
      context.purposeCode,context.permissionCode,action,resourceId,context.policyVersion,correlationId]
  );
}
async function writeTransition(client, context, {
  configurationId, version, fromStatus, toStatus, reasonCode, correlationId
}) {
  await client.query(
    `INSERT INTO clinical.document_configuration_transitions (
       tenant_id,facility_id,purpose_code,configuration_id,version,from_status,to_status,
       actor_issuer,actor_subject,reason_code,correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [context.tenantId,context.facilityId,context.purposeCode,configurationId,version,
      fromStatus,toStatus,context.actorIssuer,context.actorSubject,reasonCode,correlationId]
  );
}
async function getRevision(client, context, configurationId, version) {
  const result = await client.query(
    `SELECT configuration_id,version,schema_version,content,content_sha256,authority_class,
            authority_reference,source_title,issuing_body,source_uri,effective_from,effective_until,
            status,created_by_issuer,created_by_subject,approved_by_issuer,approved_by_subject,
            approved_at,activated_by_issuer,activated_by_subject,activated_at,record_version,
            authority_source_id,authority_source_version,authority_locator
       FROM clinical.document_configuration_revisions
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
        AND configuration_id=$4 AND version=$5`,
    [context.tenantId,context.facilityId,context.purposeCode,configurationId,version]
  );
  return result.rows[0] || null;
}
function isoDate(value) {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(String(value) + "T00:00:00.000Z");
  if (!Number.isFinite(date.getTime())) throw new TypeError("Invalid persisted clinical authority publication date");
  return date.toISOString().slice(0, 10);
}
function isoTimestamp(value) {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError("Invalid persisted clinical configuration timestamp");
  return date.toISOString();
}
function normalizedConfiguration(input) {
  const config = assertClinicalConfigurationDraft(input);
  return {
    config,
    digest: sha256(canonicalize(config))
  };
}
async function assertPolicyAuthoritySource(client,context,config) {
  if(config.artifact_type!=="policy") return null;
  const source=await getActiveClinicalAuthoritySource(client,context,
    config.authority_source_id,config.authority_source_version);
  assertAuthoritySourceMatchesPolicy(source,{
    authority_class:config.authority_class,
    authority_reference:config.authority_reference,
    source_title:config.source_title,
    issuing_body:config.issuing_body,
    source_uri:config.source_uri
  });
  return source;
}
function assertManagedScope(context, config) {
  assertClinicalConfigurationScope(context, config);
  if (!ALLOWED_PURPOSES.has(context.purposeCode)) {
    fail(403, "AUTHORIZATION_DENIED", "Clinical configuration cannot be managed for this purpose");
  }
}

export async function listClinicalDocumentConfigurations(pool, context, {
  limit = 100, correlationId = randomUUID()
} = {}) {
  assertPermission(context, "clinical.configuration.read");
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) fail(400, "INVALID_LIMIT", "limit must be between 1 and 200");
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const rows = await client.query(
      `SELECT c.id,c.artifact_type,c.artifact_code,c.document_type,c.service_id,c.target_role_code,
              c.current_version,c.active_version,c.created_by_issuer,c.created_by_subject,
              c.created_at,c.updated_at,r.status AS latest_status,r.content_sha256
         FROM clinical.document_configurations c
         JOIN clinical.document_configuration_revisions r
           ON r.tenant_id=c.tenant_id AND r.facility_id=c.facility_id
          AND r.purpose_code=c.purpose_code AND r.configuration_id=c.id
          AND r.version=c.current_version
        WHERE c.tenant_id=$1 AND c.facility_id=$2 AND c.purpose_code=$3
        ORDER BY c.updated_at DESC,c.artifact_type,c.artifact_code
        LIMIT $4`,
      [context.tenantId,context.facilityId,context.purposeCode,limit]
    );
    await writeAudit(client, context, { action: "read", resourceId: null, correlationId });
    return rows.rows;
  });
}

export async function getClinicalDocumentConfiguration(pool, context, configurationId, {
  correlationId = randomUUID()
} = {}) {
  assertPermission(context, "clinical.configuration.read");
  assertUuid(configurationId, "configuration_id");
  assertCorrelationId(correlationId);
  return withAuthorizedTransaction(pool, context, async client => {
    const parent = await client.query(
      `SELECT id,artifact_type,artifact_code,document_type,service_id,target_role_code,
              current_version,active_version,created_by_issuer,created_by_subject,created_at,updated_at
         FROM clinical.document_configurations
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId]
    );
    if (parent.rowCount !== 1) fail(404, "CLINICAL_CONFIGURATION_NOT_FOUND", "Clinical configuration was not found in the authorized scope");
    const revisions = await client.query(
      `SELECT configuration_id,version,schema_version,content,content_sha256,authority_class,
              authority_reference,source_title,issuing_body,source_uri,effective_from,effective_until,
              status,created_by_issuer,created_by_subject,created_at,approved_by_issuer,
              approved_by_subject,approved_at,activated_by_issuer,activated_by_subject,
              activated_at,record_version,updated_at
         FROM clinical.document_configuration_revisions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND configuration_id=$4
        ORDER BY version DESC`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId]
    );
    const history = await client.query(
      `SELECT version,from_status,to_status,actor_issuer,actor_subject,reason_code,correlation_id,occurred_at
         FROM clinical.document_configuration_transitions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND configuration_id=$4
        ORDER BY occurred_at DESC,id DESC`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId]
    );
    await writeAudit(client, context, { action: "read", resourceId: configurationId, correlationId });
    return { ...parent.rows[0], revisions: revisions.rows, history: history.rows };
  });
}

export async function createClinicalDocumentConfiguration(pool, context, input, {
  idempotencyKey, correlationId = randomUUID()
}) {
  assertPermission(context, "clinical.configuration.create");
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const { config, digest } = normalizedConfiguration(input);
  assertManagedScope(context, config);
  return withAuthorizedTransaction(pool, context, async client => {
    const prior = await beginCommand(client, context, "clinical.configuration.create", idempotencyKey, digest);
    if (prior.replayed) return { ...prior.response, replayed: true };
    await assertPolicyAuthoritySource(client,context,config);
    const id = randomUUID();
    const inserted = await client.query(
      `INSERT INTO clinical.document_configurations (
         tenant_id,facility_id,id,purpose_code,artifact_type,artifact_code,document_type,
         service_id,target_role_code,current_version,active_version,created_by_issuer,created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,NULL,$10,$11)
       RETURNING id,artifact_type,artifact_code,document_type,service_id,target_role_code,current_version,active_version,created_at`,
      [context.tenantId,context.facilityId,id,context.purposeCode,config.artifact_type,
        config.artifact_code,config.document_type,config.service_id,config.target_role_code,
        context.actorIssuer,context.actorSubject]
    );
    await client.query(
      `INSERT INTO clinical.document_configuration_revisions (
         tenant_id,facility_id,purpose_code,configuration_id,version,schema_version,content,
         content_sha256,authority_class,authority_reference,source_title,issuing_body,source_uri,
         authority_source_id,authority_source_version,authority_locator,
         effective_from,effective_until,status,created_by_issuer,created_by_subject
       ) VALUES ($1,$2,$3,$4,1,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'draft',$18,$19)`,
      [context.tenantId,context.facilityId,context.purposeCode,id,config.schema_version,
        JSON.stringify(config.content),digest,config.authority_class ?? null,
        config.authority_reference ?? null,config.source_title ?? null,
        config.issuing_body ?? null,config.source_uri ?? null,
        config.authority_source_id ?? null,config.authority_source_version ?? null,config.authority_locator ?? null,
        config.effective_from,config.effective_until,context.actorIssuer,context.actorSubject]
    );
    await writeTransition(client, context, {
      configurationId:id,version:1,fromStatus:null,toStatus:"draft",
      reasonCode:"configuration_created",correlationId
    });
    await writeAudit(client, context, { action:"create",resourceId:id,correlationId });
    const response = { ...inserted.rows[0], version:1, status:"draft", content_sha256:digest };
    await finishCommand(client, context, "clinical.configuration.create", idempotencyKey, response);
    return { ...response, replayed:false };
  });
}

export async function reviseClinicalDocumentConfiguration(pool, context, configurationId, input, {
  expectedVersion,idempotencyKey,correlationId = randomUUID()
}) {
  assertPermission(context, "clinical.configuration.revise");
  assertUuid(configurationId,"configuration_id");
  assertVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const { config,digest } = normalizedConfiguration(input);
  assertManagedScope(context,config);
  const commandDigest = requestDigest({configurationId,expectedVersion,config});
  return withAuthorizedTransaction(pool,context,async client => {
    const prior=await beginCommand(client,context,"clinical.configuration.revise",idempotencyKey,commandDigest);
    if(prior.replayed) return {...prior.response,replayed:true};
    const parent=await client.query(
      `SELECT artifact_type,artifact_code,document_type,service_id,target_role_code,current_version
         FROM clinical.document_configurations
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
        FOR UPDATE`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_CONFIGURATION_NOT_FOUND","Clinical configuration was not found");
    if(parent.rows[0].current_version!==expectedVersion) throw revisionConflict();
    const current=await getRevision(client,context,configurationId,expectedVersion);
    if(!current||current.status!=="active") throw revisionConflict("Only the currently active version can be revised");
    if(parent.rows[0].artifact_type!==config.artifact_type||
       parent.rows[0].artifact_code!==config.artifact_code||
       parent.rows[0].document_type!==config.document_type||
       parent.rows[0].service_id!==config.service_id||
       parent.rows[0].target_role_code!==config.target_role_code) {
      fail(400,"CLINICAL_CONFIGURATION_SCOPE_IMMUTABLE","Artifact identity and context scope cannot change across revisions");
    }
    await assertPolicyAuthoritySource(client,context,config);
    const version=expectedVersion+1;
    await client.query(
      `INSERT INTO clinical.document_configuration_revisions (
         tenant_id,facility_id,purpose_code,configuration_id,version,schema_version,content,
         content_sha256,authority_class,authority_reference,source_title,issuing_body,source_uri,
         authority_source_id,authority_source_version,authority_locator,
         effective_from,effective_until,status,created_by_issuer,created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'draft',$19,$20)`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId,version,
        config.schema_version,JSON.stringify(config.content),digest,config.authority_class??null,
        config.authority_reference??null,config.source_title??null,config.issuing_body??null,
        config.source_uri??null,config.authority_source_id??null,config.authority_source_version??null,
        config.authority_locator??null,config.effective_from,config.effective_until,
        context.actorIssuer,context.actorSubject]
    );
    await client.query(
      `UPDATE clinical.document_configurations SET current_version=$5,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId,version]
    );
    await writeTransition(client,context,{
      configurationId,version,fromStatus:null,toStatus:"draft",
      reasonCode:"revision_created",correlationId
    });
    await writeAudit(client,context,{action:"update",resourceId:configurationId,correlationId});
    const response={configuration_id:configurationId,version,status:"draft",content_sha256:digest};
    await finishCommand(client,context,"clinical.configuration.revise",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

export async function approveClinicalDocumentConfiguration(pool, context, configurationId, {
  expectedVersion,idempotencyKey,correlationId = randomUUID()
}) {
  assertPermission(context,"clinical.configuration.approve");
  assertUuid(configurationId,"configuration_id");
  assertVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const digest=requestDigest({configurationId,expectedVersion});
  return withAuthorizedTransaction(pool,context,async client=>{
    const prior=await beginCommand(client,context,"clinical.configuration.approve",idempotencyKey,digest);
    if(prior.replayed) return {...prior.response,replayed:true};
    const parent=await client.query(
      `SELECT current_version FROM clinical.document_configurations
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_CONFIGURATION_NOT_FOUND","Clinical configuration was not found");
    if(parent.rows[0].current_version!==expectedVersion) throw revisionConflict();
    const revision=await getRevision(client,context,configurationId,expectedVersion);
    if(!revision||revision.status!=="draft") throw revisionConflict("Only the current draft can be approved");
    if(revision.schema_version==="medflow.clinical-document-policy.v1") {
      const source=await getActiveClinicalAuthoritySource(client,context,revision.authority_source_id,revision.authority_source_version);
      assertAuthoritySourceMatchesPolicy(source,revision);
    }
    if(revision.created_by_issuer===context.actorIssuer&&revision.created_by_subject===context.actorSubject) {
      fail(403,"INDEPENDENT_APPROVAL_REQUIRED","The author cannot approve their own clinical configuration");
    }
    const updated=await client.query(
      `UPDATE clinical.document_configuration_revisions
          SET status='approved',approved_by_issuer=$6,approved_by_subject=$7,approved_at=now(),
              record_version=record_version+1,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND configuration_id=$4 AND version=$5 AND status='draft'
        RETURNING version,status,content_sha256,approved_at,record_version`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId,expectedVersion,
        context.actorIssuer,context.actorSubject]
    );
    if(updated.rowCount!==1) throw revisionConflict();
    await writeTransition(client,context,{
      configurationId,version:expectedVersion,fromStatus:"draft",toStatus:"approved",
      reasonCode:"independent_approval",correlationId
    });
    await writeAudit(client,context,{action:"update",resourceId:configurationId,correlationId});
    const response={configuration_id:configurationId,...updated.rows[0]};
    await finishCommand(client,context,"clinical.configuration.approve",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

export async function activateClinicalDocumentConfiguration(pool, context, configurationId, {
  expectedVersion,idempotencyKey,correlationId = randomUUID()
}) {
  assertPermission(context,"clinical.configuration.activate");
  assertUuid(configurationId,"configuration_id");
  assertVersion(expectedVersion);
  assertIdempotencyKey(idempotencyKey);
  assertCorrelationId(correlationId);
  const digest=requestDigest({configurationId,expectedVersion});
  return withAuthorizedTransaction(pool,context,async client=>{
    const prior=await beginCommand(client,context,"clinical.configuration.activate",idempotencyKey,digest);
    if(prior.replayed) return {...prior.response,replayed:true};
    const parent=await client.query(
      `SELECT current_version,active_version FROM clinical.document_configurations
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_CONFIGURATION_NOT_FOUND","Clinical configuration was not found");
    if(parent.rows[0].current_version!==expectedVersion) throw revisionConflict();
    const revision=await getRevision(client,context,configurationId,expectedVersion);
    if(!revision||revision.status!=="approved") throw revisionConflict("Only the current approved revision can be activated");
    if(revision.schema_version==="medflow.clinical-document-policy.v1") {
      const source=await getActiveClinicalAuthoritySource(client,context,revision.authority_source_id,revision.authority_source_version);
      assertAuthoritySourceMatchesPolicy(source,revision);
    }
    const now=Date.now();
    if(new Date(revision.effective_from).getTime()>now||
       (revision.effective_until!==null&&new Date(revision.effective_until).getTime()<=now)) {
      fail(409,"CLINICAL_CONFIGURATION_NOT_EFFECTIVE","The approved version is not within its effective interval");
    }
    const previousVersion=parent.rows[0].active_version;
    if(previousVersion!==null) {
      const priorRevision=await client.query(
        `UPDATE clinical.document_configuration_revisions
            SET status='superseded',record_version=record_version+1,updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
            AND configuration_id=$4 AND version=$5 AND status='active'`,
        [context.tenantId,context.facilityId,context.purposeCode,configurationId,previousVersion]
      );
      if(priorRevision.rowCount!==1) throw revisionConflict("Active version pointer does not match revision history");
      await writeTransition(client,context,{
        configurationId,version:previousVersion,fromStatus:"active",toStatus:"superseded",
        reasonCode:"previous_version_superseded",correlationId
      });
    }
    const activated=await client.query(
      `UPDATE clinical.document_configuration_revisions
          SET status='active',activated_by_issuer=$6,activated_by_subject=$7,activated_at=now(),
              record_version=record_version+1,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND configuration_id=$4 AND version=$5 AND status='approved'
        RETURNING version,status,content_sha256,activated_at,record_version`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId,expectedVersion,
        context.actorIssuer,context.actorSubject]
    );
    if(activated.rowCount!==1) throw revisionConflict();
    await client.query(
      `UPDATE clinical.document_configurations SET active_version=$5,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId,context.facilityId,context.purposeCode,configurationId,expectedVersion]
    );
    await writeTransition(client,context,{
      configurationId,version:expectedVersion,fromStatus:"approved",toStatus:"active",
      reasonCode:"configuration_activated",correlationId
    });
    await writeAudit(client,context,{action:"update",resourceId:configurationId,correlationId});
    const response={configuration_id:configurationId,...activated.rows[0]};
    await finishCommand(client,context,"clinical.configuration.activate",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

async function resolveOne(client,context,{artifactType,artifactCode,documentType}) {
  const result=await client.query(
    `SELECT c.id,c.artifact_type,c.artifact_code,c.document_type,c.service_id,c.target_role_code,
            r.version,r.schema_version,r.content,r.content_sha256,r.authority_class,r.authority_reference,
            r.source_title,r.issuing_body,r.source_uri,r.effective_from,r.effective_until,
            r.authority_source_id,r.authority_source_version,r.authority_locator,
            sr.source_type AS authority_source_type,sr.jurisdiction AS authority_source_jurisdiction,
            sr.source_identifier AS authority_source_identifier,sr.title AS authority_source_title,
            sr.issuing_authority AS authority_source_issuer,sr.official_uri AS authority_source_uri,
            sr.document_register_ref AS authority_source_register_ref,
            sr.source_document_sha256 AS authority_source_sha256,sr.publication_date AS authority_source_publication_date,
            sr.effective_from AS authority_source_effective_from,sr.effective_until AS authority_source_effective_until,
            sr.verification_method AS authority_source_verification_method,
            sr.verification_evidence_ref AS authority_source_verification_evidence_ref,
            sr.verification_note AS authority_source_verification_note,
            sr.verified_by_issuer AS authority_source_verified_by_issuer,
            sr.verified_by_subject AS authority_source_verified_by_subject,sr.verified_at AS authority_source_verified_at,
            sr.activated_by_issuer AS authority_source_activated_by_issuer,
            sr.activated_by_subject AS authority_source_activated_by_subject,sr.activated_at AS authority_source_activated_at,
            r.approved_by_issuer,r.approved_by_subject,r.approved_at,
            r.activated_by_issuer,r.activated_by_subject,r.activated_at,
            ((CASE WHEN c.document_type=$5 THEN 1 ELSE 0 END) +
             (CASE WHEN c.service_id IS NOT NULL THEN 1 ELSE 0 END) +
             (CASE WHEN c.target_role_code IS NOT NULL THEN 1 ELSE 0 END)) AS specificity
       FROM clinical.document_configurations c
       JOIN clinical.document_configuration_revisions r
         ON r.tenant_id=c.tenant_id AND r.facility_id=c.facility_id
        AND r.purpose_code=c.purpose_code AND r.configuration_id=c.id
        AND r.version=c.active_version
       LEFT JOIN clinical.document_authority_sources sas
         ON sas.tenant_id=r.tenant_id AND sas.facility_id=r.facility_id
        AND sas.purpose_code=r.purpose_code AND sas.id=r.authority_source_id
        AND sas.active_version=r.authority_source_version
       LEFT JOIN clinical.document_authority_source_revisions sr
         ON sr.tenant_id=sas.tenant_id AND sr.facility_id=sas.facility_id
        AND sr.purpose_code=sas.purpose_code AND sr.source_id=sas.id
        AND sr.version=sas.active_version AND sr.status='active'
        AND sr.effective_from<=now() AND (sr.effective_until IS NULL OR sr.effective_until>now())
      WHERE c.tenant_id=$1 AND c.facility_id=$2 AND c.purpose_code=$3
        AND c.artifact_type=$4 AND c.artifact_code=$6
        AND (c.document_type IS NULL OR c.document_type=$5)
        AND (c.service_id IS NULL OR c.service_id=$7::uuid)
        AND (c.target_role_code IS NULL OR c.target_role_code=$8)
        AND c.active_version IS NOT NULL AND r.status='active'
        AND (c.artifact_type='template' OR sr.source_id IS NOT NULL)
        AND r.effective_from<=now() AND (r.effective_until IS NULL OR r.effective_until>now())
      ORDER BY specificity DESC,c.id
      LIMIT 3`,
    [context.tenantId,context.facilityId,context.purposeCode,artifactType,documentType,
      artifactCode,context.serviceId??null,context.roleCode]
  );
  if(result.rowCount===0) {
    fail(409,artifactType==="template"?"CLINICAL_TEMPLATE_NOT_RESOLVED":"CLINICAL_POLICY_NOT_RESOLVED",
      "No approved, active and currently effective " + artifactType + " matches this institution and clinical context");
  }
  if(result.rowCount>1&&result.rows[0].specificity===result.rows[1].specificity) {
    fail(409,"CLINICAL_CONFIGURATION_AMBIGUOUS",
      "More than one equally specific active " + artifactType + " matches this clinical context");
  }
  return result.rows[0];
}

function assertTemplateMatchesClinicalEvolution(template, clinicalEvolution) {
  if(template.schema_version!=="medflow.clinical-document-template.v1"||
     !template.content||!Array.isArray(template.content.sections)) {
    fail(409,"CLINICAL_TEMPLATE_SCHEMA_UNSUPPORTED","The active template uses an unsupported schema version");
  }
  const configured=new Map(template.content.sections.map(section=>[section.section_code,section]));
  const supplied=new Map(clinicalEvolution.snapshot.sections.map(section=>[section.section_code,section]));
  for(const section of clinicalEvolution.snapshot.sections) {
    const rule=configured.get(section.section_code);
    if(!rule) fail(409,"CLINICAL_TEMPLATE_SECTION_UNSUPPORTED","Section " + section.section_code + " is not allowed by the active template");
    if(!rule.allowed_states.includes(section.state)) {
      fail(409,"CLINICAL_TEMPLATE_STATE_UNSUPPORTED","Section state " + section.state + " is not allowed by the active template");
    }
    const inputMode=section.authored_input_mode ??
      (section.evidence_refs.length>0?"imported_source":null);
    if(inputMode&&!rule.input_modes.includes(inputMode)) {
      fail(409,"CLINICAL_TEMPLATE_INPUT_MODE_UNSUPPORTED","Input mode " + inputMode + " is not allowed for section " + section.section_code);
    }
  }
  for(const [code,rule] of configured) {
    if(rule.required&&!supplied.has(code)) {
      fail(409,"CLINICAL_TEMPLATE_REQUIRED_SECTION_MISSING","Required template section " + code + " is missing");
    }
  }
}

export async function resolveClinicalDocumentConfiguration(client,context,{
  templateRef,templateVersion,policyRef,documentType,clinicalEvolution
}) {
  if(!context.permissionCode.startsWith("clinical.document.")) {
    fail(403,"AUTHORIZATION_DENIED","Clinical-document permission is required to resolve configuration");
  }
  const templateCode=expectedArtifactCode(templateRef,"template","template");
  const policyCode=expectedArtifactCode(policyRef,"policy","policy");
  assertVersion(templateVersion);
  const template=await resolveOne(client,context,{
    artifactType:"template",artifactCode:templateCode,documentType
  });
  if(template.version!==templateVersion) {
    fail(409,"CLINICAL_TEMPLATE_VERSION_NOT_ACTIVE",
      "Requested template version is not the active effective version for this context");
  }
  const policy=await resolveOne(client,context,{
    artifactType:"policy",artifactCode:policyCode,documentType
  });
  if(policy.schema_version!=="medflow.clinical-document-policy.v1"||
     !policy.authority_class||!policy.authority_reference||
     !policy.source_title||!policy.issuing_body||!policy.authority_source_id||
     !policy.authority_source_version||!policy.authority_locator||!policy.authority_source_sha256) {
    fail(409,"CLINICAL_POLICY_AUTHORITY_INCOMPLETE",
      "The active policy does not carry a verified authority source binding");
  }
  assertAuthoritySourceMatchesPolicy({
    source_type:policy.authority_source_type,
    source_identifier:policy.authority_source_identifier,
    title:policy.authority_source_title,
    issuing_authority:policy.authority_source_issuer,
    official_uri:policy.authority_source_uri
  },policy);
  assertTemplateMatchesClinicalEvolution(template,clinicalEvolution);
  return {
    resolution_version:1,
    resolved_at:new Date().toISOString(),
    context:{
      tenant_id:context.tenantId,facility_id:context.facilityId,
      purpose_code:context.purposeCode,service_id:context.serviceId??null,
      role_code:context.roleCode,document_type:documentType
    },
    template:{
      id:template.id,ref:template.artifact_code,version:template.version,
      schema_version:template.schema_version,content_sha256:template.content_sha256,
      content:template.content,effective_from:isoTimestamp(template.effective_from),effective_until:isoTimestamp(template.effective_until),
      approved_by_issuer:template.approved_by_issuer,approved_by_subject:template.approved_by_subject,
      approved_at:isoTimestamp(template.approved_at),activated_by_issuer:template.activated_by_issuer,
      activated_by_subject:template.activated_by_subject,activated_at:isoTimestamp(template.activated_at)
    },
    policy:{
      id:policy.id,ref:policy.artifact_code,version:policy.version,
      schema_version:policy.schema_version,authority_class:policy.authority_class,
      authority_reference:policy.authority_reference,source_title:policy.source_title,
      issuing_body:policy.issuing_body,source_uri:policy.source_uri,
      content_sha256:policy.content_sha256,content:policy.content,
      effective_from:isoTimestamp(policy.effective_from),effective_until:isoTimestamp(policy.effective_until),
      authority_locator:policy.authority_locator,
      authority_source:{
        id:policy.authority_source_id,version:policy.authority_source_version,
        source_type:policy.authority_source_type,jurisdiction:policy.authority_source_jurisdiction,
        source_identifier:policy.authority_source_identifier,title:policy.authority_source_title,
        issuing_authority:policy.authority_source_issuer,official_uri:policy.authority_source_uri,
        document_register_ref:policy.authority_source_register_ref,
        source_document_sha256:policy.authority_source_sha256,
        publication_date:isoDate(policy.authority_source_publication_date),
        effective_from:isoTimestamp(policy.authority_source_effective_from),
        effective_until:isoTimestamp(policy.authority_source_effective_until),
        verification_method:policy.authority_source_verification_method,
        verification_evidence_ref:policy.authority_source_verification_evidence_ref,
        verification_note:policy.authority_source_verification_note,
        verified_by_issuer:policy.authority_source_verified_by_issuer,
        verified_by_subject:policy.authority_source_verified_by_subject,
        verified_at:isoTimestamp(policy.authority_source_verified_at),
        activated_by_issuer:policy.authority_source_activated_by_issuer,
        activated_by_subject:policy.authority_source_activated_by_subject,
        activated_at:isoTimestamp(policy.authority_source_activated_at)
      },
      approved_by_issuer:policy.approved_by_issuer,approved_by_subject:policy.approved_by_subject,
      approved_at:isoTimestamp(policy.approved_at),activated_by_issuer:policy.activated_by_issuer,
      activated_by_subject:policy.activated_by_subject,activated_at:isoTimestamp(policy.activated_at)
    },
    policy_execution:"not_executed_authority_reference_only"
  };
}
