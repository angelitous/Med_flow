import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import {
  assertClinicalAuthoritySource,
  assertClinicalAuthoritySourceScope,
  assertClinicalAuthoritySourceVerification
} from "./clinical-authority-source-contract.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY = /^[A-Za-z0-9._~-]{8,128}$/;
const PURPOSES = new Set(["treatment", "quality", "research"]);

function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}
function permission(context, expected) {
  if (context?.permissionCode !== expected || !PURPOSES.has(context.purposeCode)) {
    fail(403, "AUTHORIZATION_DENIED", expected + " permission and a clinical governance purpose are required");
  }
}
function uuid(value, name) {
  if (typeof value !== "string" || !UUID.test(value)) fail(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
}
function version(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000000) fail(400, "INVALID_EXPECTED_VERSION", "expected_version must be a positive integer");
}
function key(value) {
  if (typeof value !== "string" || !IDEMPOTENCY.test(value)) fail(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
}
function correlation(value) {
  uuid(value, "correlation_id");
}
function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonicalize(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function digest(value) {
  return createHash("sha256").update(canonicalize(value)).digest("hex");
}
async function beginCommand(client, context, commandType, idempotencyKey, requestSha) {
  const inserted = await client.query(
    `INSERT INTO identity.command_idempotency (
       tenant_id,actor_issuer,actor_subject,command_type,idempotency_key,request_sha256
     ) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId,context.actorIssuer,context.actorSubject,commandType,idempotencyKey,requestSha]
  );
  if (inserted.rowCount === 1) return { replayed:false };
  const existing = await client.query(
    `SELECT request_sha256,response_payload FROM identity.command_idempotency
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5 FOR UPDATE`,
    [context.tenantId,context.actorIssuer,context.actorSubject,commandType,idempotencyKey]
  );
  if (existing.rowCount !== 1) throw new Error("Authority source idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== requestSha) fail(409,"IDEMPOTENCY_CONFLICT","Idempotency-Key was reused with a different authority source command");
  if (!existing.rows[0].response_payload) throw new Error("Authority source idempotency response is missing");
  return { replayed:true,response:existing.rows[0].response_payload };
}
async function finishCommand(client,context,commandType,idempotencyKey,response) {
  const result = await client.query(
    `UPDATE identity.command_idempotency SET response_payload=$6::jsonb
      WHERE tenant_id=$1 AND actor_issuer=$2 AND actor_subject=$3
        AND command_type=$4 AND idempotency_key=$5`,
    [context.tenantId,context.actorIssuer,context.actorSubject,commandType,idempotencyKey,JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("Authority source idempotency response could not be persisted");
}
async function audit(client,context,{action,sourceId,correlationId}) {
  await client.query(
    `INSERT INTO audit.access_events (
       tenant_id,facility_id,actor_issuer,actor_subject,purpose_code,permission_code,
       action,resource_type,resource_id,outcome,policy_version,correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'clinical_document_authority_source',$8,'allowed',$9,$10)`,
    [context.tenantId,context.facilityId,context.actorIssuer,context.actorSubject,
      context.purposeCode,context.permissionCode,action,sourceId,context.policyVersion,correlationId]
  );
}
async function transition(client,context,{sourceId,sourceVersion,fromStatus,toStatus,reasonCode,correlationId}) {
  await client.query(
    `INSERT INTO clinical.document_authority_source_transitions (
       tenant_id,facility_id,purpose_code,source_id,version,from_status,to_status,
       actor_issuer,actor_subject,reason_code,correlation_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [context.tenantId,context.facilityId,context.purposeCode,sourceId,sourceVersion,
      fromStatus,toStatus,context.actorIssuer,context.actorSubject,reasonCode,correlationId]
  );
}
async function readRevision(client,context,sourceId,sourceVersion) {
  const result=await client.query(
    `SELECT source_id,version,source_type,jurisdiction,source_identifier,title,issuing_authority,
            official_uri,document_register_ref,source_document_sha256,publication_date,
            effective_from,effective_until,default_locator,status,created_by_issuer,created_by_subject,
            verification_method,verification_evidence_ref,verification_note,verified_by_issuer,
            verified_by_subject,verified_at,activated_by_issuer,activated_by_subject,activated_at,
            suspension_reason,record_version
       FROM clinical.document_authority_source_revisions
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND source_id=$4 AND version=$5`,
    [context.tenantId,context.facilityId,context.purposeCode,sourceId,sourceVersion]
  );
  return result.rows[0] || null;
}
function assertGovernmentRegistryMethod(source, verification) {
  if (!["official_registry","official_gazette"].includes(verification.verificationMethod)) return;
  const host = new URL(source.official_uri).hostname.toLowerCase();
  const governmentHost = host === "gob.mx" || host.endsWith(".gob.mx");
  if (!governmentHost) {
    fail(409,"AUTHORITY_SOURCE_NOT_GOVERNMENT_HOST",
      "Official registry/gazette verification requires a government-controlled .gob.mx publication host");
  }
}

export async function listClinicalAuthoritySources(pool,context,{limit=100,correlationId=randomUUID()}={}) {
  permission(context,"clinical.configuration.source.read");
  if (!Number.isInteger(Number(limit)) || Number(limit)<1 || Number(limit)>200) fail(400,"INVALID_LIMIT","limit must be between 1 and 200");
  correlation(correlationId);
  return withAuthorizedTransaction(pool,context,async client=>{
    const rows=await client.query(
      `SELECT s.id,s.source_code,s.current_version,s.active_version,s.created_by_issuer,
              s.created_by_subject,s.created_at,s.updated_at,
              r.status AS current_status,r.source_type,r.jurisdiction,r.source_identifier,
              r.title,r.issuing_authority,r.official_uri,r.source_document_sha256,
              r.effective_from,r.effective_until,r.verified_by_issuer,r.verified_by_subject,r.verified_at
         FROM clinical.document_authority_sources s
         JOIN clinical.document_authority_source_revisions r
           ON r.tenant_id=s.tenant_id AND r.facility_id=s.facility_id
          AND r.purpose_code=s.purpose_code AND r.source_id=s.id AND r.version=s.current_version
        WHERE s.tenant_id=$1 AND s.facility_id=$2 AND s.purpose_code=$3
        ORDER BY s.updated_at DESC,s.source_code LIMIT $4`,
      [context.tenantId,context.facilityId,context.purposeCode,Number(limit)]
    );
    await audit(client,context,{action:"read",sourceId:null,correlationId});
    return rows.rows;
  });
}

export async function getClinicalAuthoritySource(pool,context,sourceId,{correlationId=randomUUID()}={}) {
  permission(context,"clinical.configuration.source.read");
  uuid(sourceId,"source_id"); correlation(correlationId);
  return withAuthorizedTransaction(pool,context,async client=>{
    const parent=await client.query(
      `SELECT id,source_code,current_version,active_version,created_by_issuer,
              created_by_subject,created_at,updated_at
         FROM clinical.document_authority_sources
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_AUTHORITY_SOURCE_NOT_FOUND","Authority source was not found in the authorized scope");
    const revisions=await client.query(
      `SELECT source_id,version,source_type,jurisdiction,source_identifier,title,issuing_authority,
              official_uri,document_register_ref,source_document_sha256,publication_date,
              effective_from,effective_until,default_locator,status,created_by_issuer,created_by_subject,
              created_at,verification_method,verification_evidence_ref,verification_note,
              verified_by_issuer,verified_by_subject,verified_at,activated_by_issuer,
              activated_by_subject,activated_at,suspension_reason,record_version,updated_at
         FROM clinical.document_authority_source_revisions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND source_id=$4
        ORDER BY version DESC`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    const history=await client.query(
      `SELECT version,from_status,to_status,actor_issuer,actor_subject,reason_code,
              correlation_id,occurred_at
         FROM clinical.document_authority_source_transitions
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND source_id=$4
        ORDER BY occurred_at DESC,id DESC`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    await audit(client,context,{action:"read",sourceId,correlationId});
    return {...parent.rows[0],revisions:revisions.rows,history:history.rows};
  });
}

export async function createClinicalAuthoritySource(pool,context,input,{
  idempotencyKey,correlationId=randomUUID()
}) {
  permission(context,"clinical.configuration.source.create");
  key(idempotencyKey); correlation(correlationId);
  const source=assertClinicalAuthoritySource(input);
  assertClinicalAuthoritySourceScope(context,source);
  const requestSha=digest(source);
  return withAuthorizedTransaction(pool,context,async client=>{
    const prior=await beginCommand(client,context,"clinical.configuration.source.create",idempotencyKey,requestSha);
    if(prior.replayed) return {...prior.response,replayed:true};
    const sourceId=randomUUID();
    const parent=await client.query(
      `INSERT INTO clinical.document_authority_sources (
         tenant_id,facility_id,purpose_code,id,source_code,current_version,active_version,
         created_by_issuer,created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,1,NULL,$6,$7)
       RETURNING id,source_code,current_version,active_version,created_at`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,source.source_code,
        context.actorIssuer,context.actorSubject]
    );
    await client.query(
      `INSERT INTO clinical.document_authority_source_revisions (
         tenant_id,facility_id,purpose_code,source_id,version,source_type,jurisdiction,
         source_identifier,title,issuing_authority,official_uri,document_register_ref,
         source_document_sha256,publication_date,effective_from,effective_until,default_locator,
         status,created_by_issuer,created_by_subject
       ) VALUES ($1,$2,$3,$4,1,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'draft',$17,$18)`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,source.source_type,
        source.jurisdiction,source.source_identifier,source.title,source.issuing_authority,
        source.official_uri,source.document_register_ref,source.source_document_sha256,
        source.publication_date,source.effective_from,source.effective_until,source.default_locator??null,
        context.actorIssuer,context.actorSubject]
    );
    await transition(client,context,{sourceId,sourceVersion:1,fromStatus:null,toStatus:"draft",reasonCode:"source_registered",correlationId});
    await audit(client,context,{action:"create",sourceId,correlationId});
    const response={...parent.rows[0],version:1,status:"draft",source_document_sha256:source.source_document_sha256};
    await finishCommand(client,context,"clinical.configuration.source.create",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

export async function reviseClinicalAuthoritySource(pool,context,sourceId,input,{
  expectedVersion,idempotencyKey,correlationId=randomUUID()
}) {
  permission(context,"clinical.configuration.source.revise");
  uuid(sourceId,"source_id"); version(expectedVersion); key(idempotencyKey); correlation(correlationId);
  const source=assertClinicalAuthoritySource(input); assertClinicalAuthoritySourceScope(context,source);
  const requestSha=digest({sourceId,expectedVersion,source});
  return withAuthorizedTransaction(pool,context,async client=>{
    const prior=await beginCommand(client,context,"clinical.configuration.source.revise",idempotencyKey,requestSha);
    if(prior.replayed) return {...prior.response,replayed:true};
    const parent=await client.query(
      `SELECT source_code,current_version FROM clinical.document_authority_sources
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_AUTHORITY_SOURCE_NOT_FOUND","Authority source was not found");
    if(parent.rows[0].current_version!==expectedVersion) fail(409,"AUTHORITY_SOURCE_VERSION_CONFLICT","Authority source version changed; refresh before retrying");
    if(parent.rows[0].source_code!==source.source_code) fail(400,"AUTHORITY_SOURCE_IDENTITY_IMMUTABLE","source_code cannot change across source revisions");
    const current=await readRevision(client,context,sourceId,expectedVersion);
    if(!current||current.status!=="active") fail(409,"AUTHORITY_SOURCE_NOT_ACTIVE","Only the active source revision can be revised");
    const nextVersion=expectedVersion+1;
    await client.query(
      `INSERT INTO clinical.document_authority_source_revisions (
         tenant_id,facility_id,purpose_code,source_id,version,source_type,jurisdiction,
         source_identifier,title,issuing_authority,official_uri,document_register_ref,
         source_document_sha256,publication_date,effective_from,effective_until,default_locator,
         status,created_by_issuer,created_by_subject
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'draft',$18,$19)`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,nextVersion,source.source_type,
        source.jurisdiction,source.source_identifier,source.title,source.issuing_authority,
        source.official_uri,source.document_register_ref,source.source_document_sha256,
        source.publication_date,source.effective_from,source.effective_until,source.default_locator??null,
        context.actorIssuer,context.actorSubject]
    );
    await client.query(
      `UPDATE clinical.document_authority_sources SET current_version=$5,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,nextVersion]
    );
    await transition(client,context,{sourceId,sourceVersion:nextVersion,fromStatus:null,toStatus:"draft",reasonCode:"source_revision_created",correlationId});
    await audit(client,context,{action:"update",sourceId,correlationId});
    const response={source_id:sourceId,source_code:source.source_code,version:nextVersion,status:"draft",source_document_sha256:source.source_document_sha256};
    await finishCommand(client,context,"clinical.configuration.source.revise",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

export async function verifyClinicalAuthoritySource(pool,context,sourceId,{
  expectedVersion,verification,idempotencyKey,correlationId=randomUUID()
}) {
  permission(context,"clinical.configuration.source.verify");
  uuid(sourceId,"source_id"); version(expectedVersion); key(idempotencyKey); correlation(correlationId);
  const checked=assertClinicalAuthoritySourceVerification(verification);
  const requestSha=digest({sourceId,expectedVersion,checked});
  return withAuthorizedTransaction(pool,context,async client=>{
    const prior=await beginCommand(client,context,"clinical.configuration.source.verify",idempotencyKey,requestSha);
    if(prior.replayed) return {...prior.response,replayed:true};
    const parent=await client.query(
      `SELECT current_version FROM clinical.document_authority_sources
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_AUTHORITY_SOURCE_NOT_FOUND","Authority source was not found");
    if(parent.rows[0].current_version!==expectedVersion) fail(409,"AUTHORITY_SOURCE_VERSION_CONFLICT","Authority source version changed");
    const current=await readRevision(client,context,sourceId,expectedVersion);
    if(!current||current.status!=="draft") fail(409,"AUTHORITY_SOURCE_NOT_DRAFT","Only the current draft source can be verified");
    if(current.created_by_issuer===context.actorIssuer&&current.created_by_subject===context.actorSubject) {
      fail(403,"INDEPENDENT_SOURCE_VERIFICATION_REQUIRED","The source author cannot verify their own source");
    }
    assertGovernmentRegistryMethod(current,checked);
    const updated=await client.query(
      `UPDATE clinical.document_authority_source_revisions
          SET status='verified',verification_method=$6,verification_evidence_ref=$7,
              verification_note=$8,verified_by_issuer=$9,verified_by_subject=$10,
              verified_at=now(),record_version=record_version+1,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND source_id=$4 AND version=$5 AND status='draft'
        RETURNING version,status,source_document_sha256,verified_at,record_version`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,expectedVersion,
        checked.verificationMethod,checked.verificationEvidenceRef,checked.verificationNote,
        context.actorIssuer,context.actorSubject]
    );
    if(updated.rowCount!==1) fail(409,"AUTHORITY_SOURCE_VERSION_CONFLICT","Authority source changed during verification");
    await transition(client,context,{sourceId,sourceVersion:expectedVersion,fromStatus:"draft",toStatus:"verified",reasonCode:"source_independently_verified",correlationId});
    await audit(client,context,{action:"update",sourceId,correlationId});
    const response={source_id:sourceId,...updated.rows[0]};
    await finishCommand(client,context,"clinical.configuration.source.verify",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

export async function activateClinicalAuthoritySource(pool,context,sourceId,{
  expectedVersion,idempotencyKey,correlationId=randomUUID()
}) {
  permission(context,"clinical.configuration.source.activate");
  uuid(sourceId,"source_id"); version(expectedVersion); key(idempotencyKey); correlation(correlationId);
  const requestSha=digest({sourceId,expectedVersion});
  return withAuthorizedTransaction(pool,context,async client=>{
    const prior=await beginCommand(client,context,"clinical.configuration.source.activate",idempotencyKey,requestSha);
    if(prior.replayed) return {...prior.response,replayed:true};
    const parent=await client.query(
      `SELECT current_version,active_version FROM clinical.document_authority_sources
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_AUTHORITY_SOURCE_NOT_FOUND","Authority source was not found");
    if(parent.rows[0].current_version!==expectedVersion) fail(409,"AUTHORITY_SOURCE_VERSION_CONFLICT","Only the current source version can be activated");
    const revision=await readRevision(client,context,sourceId,expectedVersion);
    if(!revision||revision.status!=="verified") fail(409,"AUTHORITY_SOURCE_NOT_VERIFIED","Source must be independently verified before activation");
    const now=Date.now();
    if(new Date(revision.effective_from).getTime()>now||
       (revision.effective_until!==null&&new Date(revision.effective_until).getTime()<=now)) {
      fail(409,"AUTHORITY_SOURCE_NOT_EFFECTIVE","Source is not currently within its effective interval");
    }
    const previous=parent.rows[0].active_version;
    if(previous!==null) {
      const superseded=await client.query(
        `UPDATE clinical.document_authority_source_revisions
            SET status='superseded',record_version=record_version+1,updated_at=now()
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
            AND source_id=$4 AND version=$5 AND status='active'`,
        [context.tenantId,context.facilityId,context.purposeCode,sourceId,previous]
      );
      if(superseded.rowCount!==1) fail(409,"AUTHORITY_SOURCE_POINTER_MISMATCH","Active source pointer does not match its revision history");
      await transition(client,context,{sourceId,sourceVersion:previous,fromStatus:"active",toStatus:"superseded",reasonCode:"previous_source_version_superseded",correlationId});
    }
    const activated=await client.query(
      `UPDATE clinical.document_authority_source_revisions
          SET status='active',activated_by_issuer=$6,activated_by_subject=$7,
              activated_at=now(),record_version=record_version+1,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND source_id=$4 AND version=$5 AND status='verified'
        RETURNING version,status,source_document_sha256,verified_at,activated_at,record_version`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,expectedVersion,
        context.actorIssuer,context.actorSubject]
    );
    if(activated.rowCount!==1) fail(409,"AUTHORITY_SOURCE_VERSION_CONFLICT","Source version changed during activation");
    await client.query(
      `UPDATE clinical.document_authority_sources SET active_version=$5,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,expectedVersion]
    );
    await transition(client,context,{sourceId,sourceVersion:expectedVersion,fromStatus:"verified",toStatus:"active",reasonCode:"source_activated",correlationId});
    await audit(client,context,{action:"update",sourceId,correlationId});
    const response={source_id:sourceId,...activated.rows[0]};
    await finishCommand(client,context,"clinical.configuration.source.activate",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

export async function suspendClinicalAuthoritySource(pool,context,sourceId,{
  expectedVersion,status="suspended",reason,idempotencyKey,correlationId=randomUUID()
}) {
  permission(context,"clinical.configuration.source.suspend");
  uuid(sourceId,"source_id"); version(expectedVersion); key(idempotencyKey); correlation(correlationId);
  if(!["suspended","withdrawn"].includes(status)||typeof reason!=="string"||reason.trim().length<12||reason.length>500) {
    fail(400,"INVALID_AUTHORITY_SOURCE_SUSPENSION","A supported status and documented reason are required");
  }
  const requestSha=digest({sourceId,expectedVersion,status,reason:reason.trim()});
  return withAuthorizedTransaction(pool,context,async client=>{
    const prior=await beginCommand(client,context,"clinical.configuration.source.suspend",idempotencyKey,requestSha);
    if(prior.replayed) return {...prior.response,replayed:true};
    const parent=await client.query(
      `SELECT current_version,active_version FROM clinical.document_authority_sources
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4 FOR UPDATE`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    if(parent.rowCount!==1) fail(404,"CLINICAL_AUTHORITY_SOURCE_NOT_FOUND","Authority source was not found");
    if(parent.rows[0].active_version!==expectedVersion) fail(409,"AUTHORITY_SOURCE_VERSION_CONFLICT","Only the active source version can be suspended or withdrawn");
    const updated=await client.query(
      `UPDATE clinical.document_authority_source_revisions
          SET status=$6,suspension_reason=$7,record_version=record_version+1,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
          AND source_id=$4 AND version=$5 AND status='active'
        RETURNING version,status,source_document_sha256,record_version`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId,expectedVersion,status,reason.trim()]
    );
    if(updated.rowCount!==1) fail(409,"AUTHORITY_SOURCE_VERSION_CONFLICT","Authority source is no longer active");
    await client.query(
      `UPDATE clinical.document_authority_sources SET active_version=NULL,updated_at=now()
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
      [context.tenantId,context.facilityId,context.purposeCode,sourceId]
    );
    await transition(client,context,{sourceId,sourceVersion:expectedVersion,fromStatus:"active",toStatus:status,reasonCode:status==="withdrawn"?"source_withdrawn":"source_suspended",correlationId});
    await audit(client,context,{action:"update",sourceId,correlationId});
    const response={source_id:sourceId,...updated.rows[0]};
    await finishCommand(client,context,"clinical.configuration.source.suspend",idempotencyKey,response);
    return {...response,replayed:false};
  });
}

export async function getActiveClinicalAuthoritySource(client,context,sourceId,sourceVersion) {
  uuid(sourceId,"authority_source_id"); version(sourceVersion);
  const result=await client.query(
    `SELECT s.id,s.source_code,s.active_version,r.source_id,r.version,r.source_type,r.jurisdiction,
            r.source_identifier,r.title,r.issuing_authority,r.official_uri,r.document_register_ref,
            r.source_document_sha256,r.publication_date,r.effective_from,r.effective_until,
            r.default_locator,r.verification_method,r.verification_evidence_ref,
            r.verification_note,r.verified_by_issuer,r.verified_by_subject,r.verified_at,
            r.activated_by_issuer,r.activated_by_subject,r.activated_at,r.status
       FROM clinical.document_authority_sources s
       JOIN clinical.document_authority_source_revisions r
         ON r.tenant_id=s.tenant_id AND r.facility_id=s.facility_id
        AND r.purpose_code=s.purpose_code AND r.source_id=s.id AND r.version=s.active_version
      WHERE s.tenant_id=$1 AND s.facility_id=$2 AND s.purpose_code=$3
        AND s.id=$4 AND s.active_version=$5 AND r.status='active'
        AND r.effective_from<=now() AND (r.effective_until IS NULL OR r.effective_until>now())`,
    [context.tenantId,context.facilityId,context.purposeCode,sourceId,sourceVersion]
  );
  if(result.rowCount!==1) fail(409,"CLINICAL_AUTHORITY_SOURCE_NOT_ACTIVE",
    "Policy requires a verified, active and currently effective authority source version");
  return result.rows[0];
}
