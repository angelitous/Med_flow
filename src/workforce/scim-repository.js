import {randomUUID} from "node:crypto";
import {sha256Canonical} from "../integration/domain-events.js";
import {inTransaction,withAuthorizedTransaction} from "../infrastructure/postgres/transaction.js";

function fail(code,message,status=409){throw Object.assign(new Error(message),{code,status});}
function pageLimit(value,maximum=200){const n=Number(value??100);if(!Number.isInteger(n)||n<1||n>maximum)fail("INVALID_LIMIT","limit must be between 1 and "+maximum,400);return n;}
function idemKey(value){
  if(value==null||value==="")return null;
  if(typeof value!=="string"||value.length<16||value.length>128||!/^[A-Za-z0-9._:-]+$/.test(value))fail("INVALID_IDEMPOTENCY_KEY","Idempotency-Key must be 16 to 128 safe characters",400);
  return value;
}
function scimTransaction(pool,connector,callback){
  return inTransaction(pool,async client=>{
    await client.query(
      "SELECT set_config('medflow.tenant_id',$1,true),set_config('medflow.facility_id',$2,true),"+
      "set_config('medflow.scim_connector_id',$3,true),set_config('medflow.permission_code','workforce.scim.ingest',true)",
      [connector.tenantId,connector.facilityId,connector.id]
    );
    return callback(client);
  });
}
async function lockWorkforceLifecycleProfile(client,tenantId,facilityId,profileId){
  // Serialize HR writes, human review and reinstatement without granting
  // UPDATE on the HR profile to a reinstatement actor.
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2 || ':' || $3,0))",
    [tenantId,facilityId,profileId]
  );
}
async function audit(client,context,action,resourceType,resourceId,correlationId){
  await client.query(
    "INSERT INTO audit.access_events (tenant_id,facility_id,actor_issuer,actor_subject,purpose_code,permission_code,action,resource_type,resource_id,outcome,policy_version,correlation_id) "+
    "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'allowed',$10,$11)",
    [context.tenantId,context.facilityId,context.actorIssuer,context.actorSubject,context.purposeCode,context.permissionCode,action,resourceType,resourceId,context.policyVersion,correlationId]
  );
}
const PROFILE_COLUMNS="id,tenant_id,facility_id,connector_id,external_id,user_name,display_name,given_name,family_name,job_title,department,employment_active,source_version,last_payload_sha256,last_request_sha256,record_version,reviewed_version,reviewed_by_issuer,reviewed_by_subject,reviewed_at,created_at,updated_at";
async function idempotentEvent(client,connector,key,requestHash){
  if(!key)return null;
  const prior=await client.query(
    "SELECT profile_id,request_sha256 FROM identity.workforce_lifecycle_ingest_events "+
    "WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3 AND idempotency_key=$4",
    [connector.tenantId,connector.facilityId,connector.id,key]
  );
  if(!prior.rowCount)return null;
  if(prior.rows[0].request_sha256!==requestHash)fail("IDEMPOTENCY_KEY_REUSED","Idempotency-Key was reused with a different request",409);
  const profile=await client.query(
    "SELECT "+PROFILE_COLUMNS+" FROM identity.workforce_lifecycle_profiles WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
    [connector.tenantId,connector.facilityId,prior.rows[0].profile_id]
  );
  if(!profile.rowCount)fail("SCIM_REPLAY_RESOURCE_MISSING","Previously ingested SCIM resource is unavailable",409);
  return {...profile.rows[0],replayed:true};
}
async function appendEvent(client,connector,profile,operation,requestHash,payloadHash,key){
  await client.query(
    "INSERT INTO identity.workforce_lifecycle_ingest_events (tenant_id,facility_id,profile_id,connector_id,operation,request_sha256,payload_sha256,idempotency_key) "+
    "VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [connector.tenantId,connector.facilityId,profile.id,connector.id,operation,requestHash,payloadHash,key]
  );
}
async function applyEmploymentBlock(client,connector,profile){
  if(profile.employment_active)return null;
  const link=await client.query(
    "SELECT issuer,subject FROM identity.workforce_external_identity_links "+
    "WHERE tenant_id=$1 AND facility_id=$2 AND profile_id=$3 AND connector_id=$4",
    [connector.tenantId,connector.facilityId,profile.id,connector.id]
  );
  if(!link.rowCount)return null;
  const {issuer,subject}=link.rows[0];
  const inserted=await client.query(
    "INSERT INTO identity.workforce_access_blocks "+
    "(tenant_id,facility_id,issuer,subject,profile_id,connector_id,external_id,reason_code) "+
    "VALUES ($1,$2,$3,$4,$5,$6,$7,'employment_inactive') "+
    "ON CONFLICT (tenant_id,facility_id,issuer,subject) WHERE status='active' DO NOTHING "+
    "RETURNING id",
    [connector.tenantId,connector.facilityId,issuer,subject,profile.id,connector.id,profile.external_id]
  );
  return inserted.rows[0]?.id??null;
}
function canonicalProfile(value){
  return {
    externalId:value.externalId,userName:value.userName,displayName:value.displayName??null,
    givenName:value.givenName??null,familyName:value.familyName??null,
    jobTitle:value.jobTitle??null,department:value.department??null,
    employmentActive:value.employmentActive===true
  };
}
async function getProfileByExternalId(client,connector,externalId,{forUpdate=false}={}){
  const result=await client.query(
    "SELECT "+PROFILE_COLUMNS+" FROM identity.workforce_lifecycle_profiles "+
    "WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3 AND external_id=$4"+(forUpdate?" FOR UPDATE":""),
    [connector.tenantId,connector.facilityId,connector.id,externalId]
  );
  return result.rows[0]??null;
}
async function getProfileById(client,connector,profileId,{forUpdate=false}={}){
  const result=await client.query(
    "SELECT "+PROFILE_COLUMNS+" FROM identity.workforce_lifecycle_profiles "+
    "WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3 AND id=$4"+(forUpdate?" FOR UPDATE":""),
    [connector.tenantId,connector.facilityId,connector.id,profileId]
  );
  return result.rows[0]??null;
}

export async function createScimUser(pool,connector,command,{idempotencyKey}={}){
  const key=idemKey(idempotencyKey),requestHash=sha256Canonical({operation:"create",command}),payloadHash=sha256Canonical(canonicalProfile(command));
  return scimTransaction(pool,connector,async client=>{
    const replay=await idempotentEvent(client,connector,key,requestHash);
    if(replay)return replay;
    const inserted=await client.query(
      "INSERT INTO identity.workforce_lifecycle_profiles "+
      "(tenant_id,facility_id,connector_id,external_id,user_name,display_name,given_name,family_name,job_title,department,employment_active,last_payload_sha256,last_request_sha256) "+
      "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) "+
      "ON CONFLICT (tenant_id,facility_id,connector_id,external_id) DO NOTHING RETURNING "+PROFILE_COLUMNS,
      [connector.tenantId,connector.facilityId,connector.id,command.externalId,command.userName,command.displayName,command.givenName,command.familyName,command.jobTitle,command.department,command.employmentActive,payloadHash,requestHash]
    );
    if(!inserted.rowCount){
      const prior=await getProfileByExternalId(client,connector,command.externalId,{forUpdate:true});
      if(prior?.last_request_sha256===requestHash)return {...prior,replayed:true};
      fail("SCIM_EXTERNAL_ID_CONFLICT","A workforce profile with this externalId already exists",409);
    }
    const profile=inserted.rows[0];
    await appendEvent(client,connector,profile,"create",requestHash,payloadHash,key);
    await applyEmploymentBlock(client,connector,profile);
    return {...profile,replayed:false};
  });
}

export async function getScimUser(pool,connector,profileId){
  return scimTransaction(pool,connector,async client=>{
    const profile=await getProfileById(client,connector,profileId);
    if(!profile)fail("SCIM_USER_NOT_FOUND","SCIM User not found",404);
    return profile;
  });
}

export async function listScimUsers(pool,connector,{filter=null,startIndex=1,count=100}={}){
  const limit=pageLimit(count,200);
  const start=Number(startIndex);
  if(!Number.isInteger(start)||start<1||start>100000)fail("INVALID_START_INDEX","startIndex must be between 1 and 100000",400);
  return scimTransaction(pool,connector,async client=>{
    const values=[connector.tenantId,connector.facilityId,connector.id];
    let where="tenant_id=$1 AND facility_id=$2 AND connector_id=$3";
    if(filter){
      values.push(filter.value);
      where+=" AND "+(filter.attribute==="external_id"?"external_id=$4":"lower(user_name)=lower($4)");
    }
    const total=await client.query("SELECT count(*)::integer AS total FROM identity.workforce_lifecycle_profiles WHERE "+where,values);
    values.push(limit,start-1);
    const rows=await client.query(
      "SELECT "+PROFILE_COLUMNS+" FROM identity.workforce_lifecycle_profiles WHERE "+where+
      " ORDER BY created_at,id LIMIT $"+(values.length-1)+" OFFSET $"+values.length,
      values
    );
    return {totalResults:total.rows[0].total,startIndex:start,itemsPerPage:rows.rowCount,Resources:rows.rows};
  });
}

export async function patchScimUser(pool,connector,profileId,next,{requestBody,idempotencyKey,ifMatch=null}={}){
  const key=idemKey(idempotencyKey),requestHash=sha256Canonical({operation:"patch",profileId,requestBody}),payloadHash=sha256Canonical(canonicalProfile(next));
  return scimTransaction(pool,connector,async client=>{
    await lockWorkforceLifecycleProfile(client,connector.tenantId,connector.facilityId,profileId);
    const replay=await idempotentEvent(client,connector,key,requestHash);
    if(replay)return replay;
    const current=await getProfileById(client,connector,profileId,{forUpdate:true});
    if(!current)fail("SCIM_USER_NOT_FOUND","SCIM User not found",404);
    const currentEtag='"'+current.record_version+"-"+String(current.last_payload_sha256).slice(0,12)+'"';
    if(ifMatch&&ifMatch!=="*"&&ifMatch!==currentEtag)fail("SCIM_PRECONDITION_FAILED","If-Match does not match the current SCIM resource version",412);
    if(current.last_request_sha256===requestHash)return {...current,replayed:true};
    const updated=await client.query(
      "UPDATE identity.workforce_lifecycle_profiles SET user_name=$5,display_name=$6,given_name=$7,family_name=$8,job_title=$9,department=$10,employment_active=$11,source_version=$12,last_payload_sha256=$13,last_request_sha256=$14,record_version=record_version+1,updated_at=now() "+
      "WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3 AND id=$4 RETURNING "+PROFILE_COLUMNS,
      [connector.tenantId,connector.facilityId,connector.id,profileId,next.userName,next.displayName,next.givenName,next.familyName,next.jobTitle,next.department,next.employmentActive,next.sourceVersion??current.source_version??null,payloadHash,requestHash]
    );
    const profile=updated.rows[0];
    await appendEvent(client,connector,profile,"patch",requestHash,payloadHash,key);
    await applyEmploymentBlock(client,connector,profile);
    return {...profile,replayed:false};
  });
}

export async function deleteScimUser(pool,connector,profileId,{idempotencyKey,ifMatch=null}={}){
  return scimTransaction(pool,connector,async client=>{
    await lockWorkforceLifecycleProfile(client,connector.tenantId,connector.facilityId,profileId);
    const current=await getProfileById(client,connector,profileId,{forUpdate:true});
    if(!current)fail("SCIM_USER_NOT_FOUND","SCIM User not found",404);
    const requestHash=sha256Canonical({operation:"delete",profileId});
    const key=idemKey(idempotencyKey);
    const replay=await idempotentEvent(client,connector,key,requestHash);
    if(replay)return {...replay,replayed:true};
    const currentEtag='"'+current.record_version+"-"+String(current.last_payload_sha256).slice(0,12)+'"';
    if(ifMatch&&ifMatch!=="*"&&ifMatch!==currentEtag)fail("SCIM_PRECONDITION_FAILED","If-Match does not match the current SCIM resource version",412);
    if(!current.employment_active&&current.last_request_sha256===requestHash)return {...current,replayed:true};
    const next=canonicalProfile({
      externalId:current.external_id,userName:current.user_name,displayName:current.display_name,
      givenName:current.given_name,familyName:current.family_name,jobTitle:current.job_title,
      department:current.department,employmentActive:false
    });
    const payloadHash=sha256Canonical(next);
    const updated=await client.query(
      "UPDATE identity.workforce_lifecycle_profiles SET employment_active=false,last_payload_sha256=$5,last_request_sha256=$6,record_version=record_version+1,updated_at=now() "+
      "WHERE tenant_id=$1 AND facility_id=$2 AND connector_id=$3 AND id=$4 RETURNING "+PROFILE_COLUMNS,
      [connector.tenantId,connector.facilityId,connector.id,profileId,payloadHash,requestHash]
    );
    const profile=updated.rows[0];
    await appendEvent(client,connector,profile,"delete",requestHash,payloadHash,key);
    await applyEmploymentBlock(client,connector,profile);
    return {...profile,replayed:false};
  });
}

export async function listWorkforceLifecycleProfiles(pool,context,{limit:pageSize=100}={}){
  return withAuthorizedTransaction(pool,context,async client=>{
    const result=await client.query(
      "SELECT p.id,p.connector_id,p.external_id,p.user_name,p.display_name,p.given_name,p.family_name,p.job_title,p.department,p.employment_active,p.source_version,p.record_version,p.reviewed_version,p.reviewed_by_issuer,p.reviewed_by_subject,p.reviewed_at,p.created_at,p.updated_at, "+
      "l.issuer AS linked_issuer,l.subject AS linked_subject, "+
      "CASE WHEN EXISTS (SELECT 1 FROM identity.workforce_access_blocks b WHERE b.tenant_id=p.tenant_id AND b.facility_id=p.facility_id AND b.profile_id=p.id AND b.status='active') THEN 'access_blocked' "+
      "WHEN p.reviewed_version<p.record_version THEN 'pending_review' ELSE 'reviewed' END AS lifecycle_status "+
      "FROM identity.workforce_lifecycle_profiles p LEFT JOIN identity.workforce_external_identity_links l "+
      "ON l.tenant_id=p.tenant_id AND l.facility_id=p.facility_id AND l.profile_id=p.id "+
      "WHERE p.tenant_id=$1 AND p.facility_id=$2 ORDER BY p.updated_at DESC LIMIT $3",
      [context.tenantId,context.facilityId,pageLimit(pageSize)]
    );
    return result.rows;
  });
}

export async function listWorkforceAccessBlocks(pool,context,{limit:pageSize=100}={}){
  return withAuthorizedTransaction(pool,context,async client=>{
    const result=await client.query(
      "SELECT b.id,b.profile_id,b.issuer,b.subject,b.connector_id,b.external_id,b.reason_code,b.status,b.record_version,b.blocked_at,p.user_name,p.display_name,p.department,p.employment_active,p.reviewed_version,p.record_version AS profile_version "+
      "FROM identity.workforce_access_blocks b JOIN identity.workforce_lifecycle_profiles p "+
      "ON p.tenant_id=b.tenant_id AND p.facility_id=b.facility_id AND p.id=b.profile_id "+
      "WHERE b.tenant_id=$1 AND b.facility_id=$2 AND b.status='active' ORDER BY b.blocked_at DESC LIMIT $3",
      [context.tenantId,context.facilityId,pageLimit(pageSize)]
    );
    return result.rows;
  });
}

export async function reviewWorkforceLifecycleProfile(pool,context,{profileId,expectedVersion,issuer,subject,correlationId=randomUUID()}){
  return withAuthorizedTransaction(pool,context,async client=>{
    await lockWorkforceLifecycleProfile(client,context.tenantId,context.facilityId,profileId);
    const locked=await client.query(
      "SELECT "+PROFILE_COLUMNS+" FROM identity.workforce_lifecycle_profiles WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 FOR UPDATE",
      [context.tenantId,context.facilityId,profileId]
    );
    if(!locked.rowCount)fail("WORKFORCE_LIFECYCLE_PROFILE_NOT_FOUND","Workforce lifecycle profile not found",404);
    const profile=locked.rows[0];
    if(profile.record_version!==expectedVersion)fail("VERSION_CONFLICT","Workforce lifecycle profile changed");
    if(profile.reviewed_version<profile.record_version&&profile.reviewed_by_issuer===context.actorIssuer&&profile.reviewed_by_subject===context.actorSubject){
      fail("SEPARATION_OF_DUTIES_REQUIRED","A different reviewer must review a new HR version",403);
    }
    const target=await client.query(
      "SELECT 1 FROM identity.principals p "+
      "JOIN identity.tenant_memberships tm ON tm.issuer=p.issuer AND tm.subject=p.subject AND tm.tenant_id=$3 AND tm.status='active' "+
      "JOIN identity.facility_memberships fm ON fm.tenant_id=tm.tenant_id AND fm.issuer=tm.issuer AND fm.subject=tm.subject AND fm.facility_id=$4 AND fm.status='active' "+
      "WHERE p.issuer=$1 AND p.subject=$2 AND p.status='active'",
      [issuer,subject,context.tenantId,context.facilityId]
    );
    if(!target.rowCount)fail("WORKFORCE_TARGET_NOT_ELIGIBLE","OIDC identity must already have an active principal and facility membership",422);
    const linked=await client.query(
      "SELECT issuer,subject,linked_by_issuer,linked_by_subject FROM identity.workforce_external_identity_links "+
      "WHERE tenant_id=$1 AND facility_id=$2 AND profile_id=$3",
      [context.tenantId,context.facilityId,profileId]
    );
    const identityOwner=await client.query(
      "SELECT profile_id FROM identity.workforce_external_identity_links "+
      "WHERE tenant_id=$1 AND facility_id=$2 AND issuer=$3 AND subject=$4",
      [context.tenantId,context.facilityId,issuer,subject]
    );
    if(identityOwner.rowCount&&identityOwner.rows[0].profile_id!==profileId){
      fail("WORKFORCE_IDENTITY_ALREADY_LINKED","OIDC identity is already linked to another HR record in this facility",409);
    }
    if(linked.rowCount&&(linked.rows[0].issuer!==issuer||linked.rows[0].subject!==subject)){
      fail("WORKFORCE_IDENTITY_LINK_CONFLICT","This employment record is already linked to a different OIDC identity",409);
    }
    if(!linked.rowCount){
      const insertedLink=await client.query(
        "INSERT INTO identity.workforce_external_identity_links "+
        "(tenant_id,facility_id,profile_id,connector_id,external_id,issuer,subject,linked_by_issuer,linked_by_subject) "+
        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING profile_id",
        [context.tenantId,context.facilityId,profileId,profile.connector_id,profile.external_id,issuer,subject,context.actorIssuer,context.actorSubject]
      );
      if(!insertedLink.rowCount){
        const owner=await client.query(
          "SELECT profile_id FROM identity.workforce_external_identity_links "+
          "WHERE tenant_id=$1 AND facility_id=$2 AND issuer=$3 AND subject=$4",
          [context.tenantId,context.facilityId,issuer,subject]
        );
        if(owner.rowCount&&owner.rows[0].profile_id!==profileId){
          fail("WORKFORCE_IDENTITY_ALREADY_LINKED","OIDC identity was linked concurrently to another HR record in this facility",409);
        }
        fail("WORKFORCE_IDENTITY_LINK_CONFLICT","HR record acquired a concurrent identity link",409);
      }
    }
    const updated=await client.query(
      "UPDATE identity.workforce_lifecycle_profiles SET reviewed_version=record_version,reviewed_by_issuer=$4,reviewed_by_subject=$5,reviewed_at=now(),updated_at=now() "+
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 RETURNING id,record_version,reviewed_version,employment_active,reviewed_at",
      [context.tenantId,context.facilityId,profileId,context.actorIssuer,context.actorSubject]
    );
    let block=null;
    if(!profile.employment_active){
      const inserted=await client.query(
        "INSERT INTO identity.workforce_access_blocks (tenant_id,facility_id,issuer,subject,profile_id,connector_id,external_id,reason_code) "+
        "VALUES ($1,$2,$3,$4,$5,$6,$7,'employment_inactive') "+
        "ON CONFLICT (tenant_id,facility_id,issuer,subject) WHERE status='active' DO NOTHING RETURNING id",
        [context.tenantId,context.facilityId,issuer,subject,profileId,profile.connector_id,profile.external_id]
      );
      block=inserted.rows[0]?.id??null;
    }
    await audit(client,context,"update","workforce_lifecycle_profile",profileId,correlationId);
    return {...updated.rows[0],identity_linked:true,access_block_created:Boolean(block),access_block_id:block};
  });
}

export async function reinstateWorkforceAccess(pool,context,{blockId,expectedVersion,reasonCode,correlationId=randomUUID()}){
  return withAuthorizedTransaction(pool,context,async client=>{
    const target=await client.query(
      "SELECT profile_id FROM identity.workforce_access_blocks WHERE tenant_id=$1 AND facility_id=$2 AND id=$3",
      [context.tenantId,context.facilityId,blockId]
    );
    if(!target.rowCount)fail("WORKFORCE_ACCESS_BLOCK_NOT_FOUND","Workforce access block not found",404);
    await lockWorkforceLifecycleProfile(client,context.tenantId,context.facilityId,target.rows[0].profile_id);
    const locked=await client.query(
      "SELECT b.id,b.issuer,b.subject,b.profile_id,b.record_version,b.status,l.linked_by_issuer,l.linked_by_subject,p.employment_active,p.record_version AS profile_version,p.reviewed_version,p.reviewed_by_issuer,p.reviewed_by_subject "+
      "FROM identity.workforce_access_blocks b JOIN identity.workforce_lifecycle_profiles p "+
      "ON p.tenant_id=b.tenant_id AND p.facility_id=b.facility_id AND p.id=b.profile_id "+
      "JOIN identity.workforce_external_identity_links l "+
      "ON l.tenant_id=b.tenant_id AND l.facility_id=b.facility_id AND l.profile_id=b.profile_id "+
      "WHERE b.tenant_id=$1 AND b.facility_id=$2 AND b.id=$3 FOR UPDATE OF b",
      [context.tenantId,context.facilityId,blockId]
    );
    if(!locked.rowCount)fail("WORKFORCE_ACCESS_BLOCK_NOT_FOUND","Workforce access block not found",404);
    const block=locked.rows[0];
    if(block.record_version!==expectedVersion)fail("VERSION_CONFLICT","Workforce access block version changed");
    if(block.status!=="active")fail("INVALID_BLOCK_TRANSITION","Only active access blocks can be reinstated");
    if(block.linked_by_issuer===context.actorIssuer&&block.linked_by_subject===context.actorSubject){
      fail("SEPARATION_OF_DUTIES_REQUIRED","A different actor must reinstate this identity",403);
    }
    if(block.reviewed_by_issuer===context.actorIssuer&&block.reviewed_by_subject===context.actorSubject){
      fail("SEPARATION_OF_DUTIES_REQUIRED","The actor who reviewed the latest HR version cannot reinstate the access block",403);
    }
    if(!block.employment_active||block.reviewed_version!==block.profile_version){
      fail("HR_REVIEW_REQUIRED","The latest SCIM employment record must be active and independently reviewed",422);
    }
    const activeRole=await client.query(
      "SELECT 1 FROM identity.role_bindings WHERE tenant_id=$1 AND facility_id=$2 AND issuer=$3 AND subject=$4 AND status='active' AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",
      [context.tenantId,context.facilityId,block.issuer,block.subject]
    );
    const activeAssignment=await client.query(
      "SELECT 1 FROM identity.workforce_assignments WHERE tenant_id=$1 AND facility_id=$2 AND issuer=$3 AND subject=$4 AND status='active' AND valid_from<=now() AND (valid_until IS NULL OR valid_until>now()) LIMIT 1",
      [context.tenantId,context.facilityId,block.issuer,block.subject]
    );
    if(activeRole.rowCount||activeAssignment.rowCount){
      fail("ACCESS_REINSTATEMENT_REQUIRES_ROLE_REPROVISIONING","Suspend or end all previous role bindings and workforce assignments before clearing the HR block",409);
    }
    const updated=await client.query(
      "UPDATE identity.workforce_access_blocks SET status='cleared',cleared_by_issuer=$4,cleared_by_subject=$5,cleared_at=now(),clearance_reason_code=$6,record_version=record_version+1 "+
      "WHERE tenant_id=$1 AND facility_id=$2 AND id=$3 AND record_version=$7 RETURNING id,issuer,subject,status,clearance_reason_code,record_version,cleared_at",
      [context.tenantId,context.facilityId,blockId,context.actorIssuer,context.actorSubject,reasonCode,expectedVersion]
    );
    if(!updated.rowCount)fail("VERSION_CONFLICT","Access block changed during reinstatement");
    await audit(client,context,"update","workforce_access_block",blockId,correlationId);
    return updated.rows[0];
  });
}
