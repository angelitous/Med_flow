import { createHash, randomUUID } from "node:crypto";
import { withAuthorizedTransaction } from "../infrastructure/postgres/transaction.js";
import { buildPisetOverview, buildPisetCandidateAlerts } from "./engine.js";
import { buildPopulationHealthSignals } from "./population-health-signals.js";
import { buildAuthorizedClinicalCaseRateImportCommand } from "./clinical-case-incidence-bridge.js";
import { resolvePisetClinicalCaseRateGovernance } from "./governance-registry.js";

function httpError(status, code, message) {
  const error = new Error(message); error.status = status; error.code = code; return error;
}

export const PISET_ANALYTICS_OBSERVATION_LIMIT = 50000;
export function assertPisetClinicalCaseRatePurpose(rows, purposeCode) {
  if (!Array.isArray(rows)) throw new TypeError("PISET import rows must be an array");
  if (rows.some(row => row?.measure_code === "incidence_rate_per_100k") &&
      !["quality", "research"].includes(purposeCode)) {
    throw httpError(403, "CLINICAL_CASE_RATE_PURPOSE_DENIED",
      "Reference-confirmed clinical case rates require quality or research purpose authorization");
  }
  return true;
}
export function assertPisetAnalyticsObservationLimit(rows, limit = PISET_ANALYTICS_OBSERVATION_LIMIT) {
  if (!Array.isArray(rows) || !Number.isInteger(limit) || limit < 1) {
    throw new TypeError("PISET observation limit requires an array and a positive integer limit");
  }
  if (rows.length > limit) {
    throw httpError(503,"ANALYTICS_ROW_LIMIT_EXCEEDED",
      "This PISET calculation exceeds the configured " + limit + " observation limit. Partition or pre-aggregate the dataset before retrying; partial indicators are never returned.");
  }
  return rows;
}
function assertPermission(context, permission) {
  if (!context || context.permissionCode !== permission ||
      !["operations", "quality", "research"].includes(context.purposeCode)) {
    throw httpError(403, "AUTHORIZATION_DENIED", "PISET permission and approved purpose are required");
  }
}
function canonicalize(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
  return JSON.stringify(value);
}
function sha256(value) { return createHash("sha256").update(value).digest("hex"); }

export function buildPisetAlertFingerprint(candidate) {
  const evidence = candidate?.evidence || {};
  return sha256(canonicalize({
    alert_code:candidate?.alert_code || null,
    source_code:evidence.source_code || null,
    dataset_code:evidence.dataset_code || null,
    source_version:evidence.source_version || null,
    geography_code:candidate?.geography_code || null,
    geography_level:evidence.geography_level || candidate?.geography_level || null,
    measure_code:candidate?.measure_code || null,
    unit_code:evidence.unit_code || null,
    period_start:evidence.period_start || null,
    period_end:evidence.period_end || candidate?.as_of || null,
    dimension_code:evidence.dimension_code || null,
    dimension_value:evidence.dimension_value || null,
    case_definition_ref:evidence.case_definition_ref || null,
    case_definition_version:evidence.case_definition_version || null,
    denominator_source_code:evidence.denominator_source_code || null,
    denominator_source_version:evidence.denominator_source_version || null,
    evidence_policy_version:evidence.evidence_policy_version || null
  }));
}
function assertIdempotency(key) {
  if (typeof key !== "string" || !/^[A-Za-z0-9._~-]{8,128}$/.test(key)) {
    throw httpError(400, "INVALID_IDEMPOTENCY_KEY", "A valid Idempotency-Key header is required");
  }
}
function assertUuid(value, name) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw httpError(400, "INVALID_" + name.toUpperCase(), name + " must be a UUID");
  }
}
async function beginIdempotent(client, context, operation, key, digest) {
  const inserted = await client.query(
    `INSERT INTO intelligence.piset_idempotency (
       tenant_id,facility_id,purpose_code,actor_issuer,actor_subject,operation_code,idempotency_key,request_sha256
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING idempotency_key`,
    [context.tenantId,context.facilityId,context.purposeCode,context.actorIssuer,context.actorSubject,operation,key,digest]
  );
  if (inserted.rowCount === 1) return { replayed:false };
  const existing = await client.query(
    `SELECT request_sha256,response_payload FROM intelligence.piset_idempotency
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND actor_issuer=$4
        AND actor_subject=$5 AND operation_code=$6 AND idempotency_key=$7 FOR UPDATE`,
    [context.tenantId,context.facilityId,context.purposeCode,context.actorIssuer,context.actorSubject,operation,key]
  );
  if (existing.rowCount !== 1) throw new Error("PISET idempotency state could not be reconciled");
  if (existing.rows[0].request_sha256 !== digest) throw httpError(409,"IDEMPOTENCY_CONFLICT","Idempotency-Key was used with a different request");
  if (!existing.rows[0].response_payload) throw new Error("PISET idempotency response is incomplete");
  return { replayed:true,response:existing.rows[0].response_payload };
}
async function finishIdempotent(client, context, operation, key, response) {
  const result = await client.query(
    `UPDATE intelligence.piset_idempotency SET response_payload=$8::jsonb
      WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND actor_issuer=$4
        AND actor_subject=$5 AND operation_code=$6 AND idempotency_key=$7`,
    [context.tenantId,context.facilityId,context.purposeCode,context.actorIssuer,context.actorSubject,operation,key,JSON.stringify(response)]
  );
  if (result.rowCount !== 1) throw new Error("PISET idempotency response could not be persisted");
}
async function audit(client, context, { action, resourceType, resourceId, correlationId }) {
  await client.query(
    `INSERT INTO audit.access_events (
      tenant_id,facility_id,actor_issuer,actor_subject,purpose_code,permission_code,
      action,resource_type,resource_id,outcome,policy_version,correlation_id
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'allowed',$10,$11)`,
    [context.tenantId,context.facilityId,context.actorIssuer,context.actorSubject,
      context.purposeCode,context.permissionCode,action,resourceType,resourceId,context.policyVersion,correlationId]
  );
}
async function selectObservations(client, context, limit = PISET_ANALYTICS_OBSERVATION_LIMIT) {
  const result = await client.query(
    `SELECT b.source_code,b.dataset_code,b.source_version,
            o.geography_code AS geo_code,o.geography_label AS geo_label,o.geography_level,
            o.measure_code,o.dimension_code,o.dimension_value,o.value_numeric::float8 AS value,
            o.unit_code,o.case_definition_ref,o.case_definition_version,
            o.numerator_value::double precision AS numerator_count,o.denominator_value::double precision AS denominator_value,
            o.denominator_source_code,o.denominator_source_version,o.evidence_policy_version,
            o.authorization_ref,o.authorization_expires_at,o.privacy_assessment_ref,o.privacy_expires_at,
            o.case_definition_approved_by,o.case_definition_approved_at,o.reference_standard,o.reference_verdict,o.source_watermark_at,
            o.evidence_policy_approved_by,o.evidence_policy_approved_at,
            o.period_start::text,o.period_end::text
       FROM intelligence.piset_observations o
       JOIN intelligence.piset_import_batches b
         ON b.tenant_id=o.tenant_id AND b.facility_id=o.facility_id
        AND b.purpose_code=o.purpose_code AND b.id=o.batch_id
      WHERE o.tenant_id=$1 AND o.facility_id=$2 AND o.purpose_code=$3
      ORDER BY o.period_end DESC,o.created_at DESC LIMIT $4`,
    [context.tenantId,context.facilityId,context.purposeCode,limit+1]
  );
  return assertPisetAnalyticsObservationLimit(result.rows,limit);
}
async function persistCandidateAlerts(client, context, observations, correlationId) {
  const candidates = [...buildPisetCandidateAlerts(observations), ...buildPopulationHealthSignals(observations)];
  let created = 0;
  for (const candidate of candidates) {
    const fingerprint = buildPisetAlertFingerprint(candidate);
    const inserted = await client.query(
      `INSERT INTO intelligence.piset_alerts (
        tenant_id,facility_id,purpose_code,alert_fingerprint,alert_code,severity,status,payload,
        created_by_issuer,created_by_subject
      ) VALUES ($1,$2,$3,$4,$5,$6,'candidate',$7::jsonb,$8,$9)
      ON CONFLICT (tenant_id,facility_id,purpose_code,alert_fingerprint) DO NOTHING
      RETURNING id`,
      [context.tenantId,context.facilityId,context.purposeCode,fingerprint,candidate.alert_code,
        candidate.severity,JSON.stringify(candidate),context.actorIssuer,context.actorSubject]
    );
    if (inserted.rowCount) {
      created += 1;
      await audit(client,context,{action:"create",resourceType:"piset_alert",resourceId:inserted.rows[0].id,correlationId});
    }
  }
  return created;
}

async function persistPisetAggregateImport(client, context, command, {
  idempotencyKey, correlationId
}) {
  const digest = sha256(canonicalize(command));
  const idem = await beginIdempotent(client,context,"aggregate_import",idempotencyKey,digest);
  if (idem.replayed) return { ...idem.response,replayed:true };
  const batchId = randomUUID();
  await client.query(
    `INSERT INTO intelligence.piset_import_batches (
      tenant_id,facility_id,purpose_code,id,source_code,dataset_code,source_version,published_at,
      extracted_at,license_code,methodology_ref,coverage_note,period_start,period_end,
      geography_level,row_count,content_sha256,created_by_issuer,created_by_subject
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
    [context.tenantId,context.facilityId,context.purposeCode,batchId,command.source_code,
      command.dataset_code,command.source_metadata.source_version,command.source_metadata.published_at,
      command.source_metadata.extracted_at,command.source_metadata.license_code,command.source_metadata.methodology_ref,
      command.source_metadata.coverage_note,command.period_start,command.period_end,command.geography_level,
      command.rows.length,digest,context.actorIssuer,context.actorSubject]
  );
  const rows = command.rows.map((row,index)=>({
    row_number:index+1, geography_level:command.geography_level,
    geography_code:row.geo_code, geography_label:row.geo_label,
    measure_code:row.measure_code,dimension_code:row.dimension_code,
    dimension_value:row.dimension_value,value_numeric:row.value,unit_code:row.unit_code,
    case_definition_ref:row.case_definition_ref ?? null,case_definition_version:row.case_definition_version ?? null,
    denominator_source_code:row.denominator_source_code ?? null,numerator_value:row.numerator_count ?? null,
    denominator_value:row.denominator_value ?? null,denominator_source_version:row.denominator_source_version ?? null,
    evidence_policy_version:row.evidence_policy_version ?? null,authorization_ref:row.authorization_ref ?? null,
    authorization_expires_at:row.authorization_expires_at ?? null,privacy_assessment_ref:row.privacy_assessment_ref ?? null,
    privacy_expires_at:row.privacy_expires_at ?? null,case_definition_approved_by:row.case_definition_approved_by ?? null,
    case_definition_approved_at:row.case_definition_approved_at ?? null,reference_standard:row.reference_standard ?? null,
    reference_verdict:row.reference_verdict ?? null,source_watermark_at:row.source_watermark_at ?? null,
    evidence_policy_approved_by:row.evidence_policy_approved_by ?? null,evidence_policy_approved_at:row.evidence_policy_approved_at ?? null,
    period_start:command.period_start,period_end:command.period_end
  }));
  await client.query(
    `INSERT INTO intelligence.piset_observations (
      tenant_id,facility_id,purpose_code,batch_id,row_number,geography_level,geography_code,geography_label,
      measure_code,dimension_code,dimension_value,value_numeric,unit_code,case_definition_ref,case_definition_version,
      denominator_source_code,numerator_value,denominator_value,denominator_source_version,evidence_policy_version,
      authorization_ref,authorization_expires_at,privacy_assessment_ref,privacy_expires_at,
      case_definition_approved_by,case_definition_approved_at,reference_standard,reference_verdict,source_watermark_at,evidence_policy_approved_by,evidence_policy_approved_at,period_start,period_end
    )
    SELECT $1,$2,$3,$4,r.row_number,r.geography_level,r.geography_code,r.geography_label,
      r.measure_code,r.dimension_code,r.dimension_value,r.value_numeric,r.unit_code,r.case_definition_ref,r.case_definition_version,
      r.denominator_source_code,r.numerator_value,r.denominator_value,r.denominator_source_version,r.evidence_policy_version,
      r.authorization_ref,r.authorization_expires_at,r.privacy_assessment_ref,r.privacy_expires_at,
      r.case_definition_approved_by,r.case_definition_approved_at,r.reference_standard,r.reference_verdict,r.source_watermark_at,
      r.evidence_policy_approved_by,r.evidence_policy_approved_at,r.period_start::date,r.period_end::date
    FROM jsonb_to_recordset($5::jsonb) AS r(
      row_number integer,geography_level text,geography_code text,geography_label text,
      measure_code text,dimension_code text,dimension_value text,value_numeric numeric,unit_code text,
      case_definition_ref text,case_definition_version text,denominator_source_code text,numerator_value bigint,
      denominator_value bigint,denominator_source_version text,evidence_policy_version text,
      authorization_ref text,authorization_expires_at timestamptz,privacy_assessment_ref text,privacy_expires_at timestamptz,
      case_definition_approved_by text,case_definition_approved_at timestamptz,reference_standard text,reference_verdict text,
      source_watermark_at timestamptz,evidence_policy_approved_by text,evidence_policy_approved_at timestamptz,
      period_start text,period_end text
    )`,
    [context.tenantId,context.facilityId,context.purposeCode,batchId,JSON.stringify(rows)]
  );
  const observations = await selectObservations(client,context);
  const candidateAlertsCreated = await persistCandidateAlerts(client,context,observations,correlationId);
  const response = {
    batch:{id:batchId,source_code:command.source_code,dataset_code:command.dataset_code,
      source_metadata:command.source_metadata,period_start:command.period_start,period_end:command.period_end,
      geography_level:command.geography_level,row_count:command.rows.length,status:"accepted"},
    observations_imported:command.rows.length,candidate_alerts_created:candidateAlertsCreated,replayed:false
  };
  await audit(client,context,{action:"create",resourceType:"piset_import_batch",resourceId:batchId,correlationId});
  await finishIdempotent(client,context,"aggregate_import",idempotencyKey,response);
  return response;
}

export async function createPisetAggregateImport(pool, context, command, {
  idempotencyKey, correlationId, allowClinicalCaseRateProjection = false
}) {
  assertPermission(context,"piset.aggregate.import");
  if (command?.rows?.some(row => row?.measure_code === "incidence_rate_per_100k") &&
      allowClinicalCaseRateProjection !== true) {
    throw httpError(403, "CLINICAL_CASE_RATE_PROJECTION_REQUIRED",
      "Incidence-rate observations must be created by the governed clinical case-rate projection adapter");
  }
  assertPisetClinicalCaseRatePurpose(command?.rows,context.purposeCode);
  assertIdempotency(idempotencyKey); assertUuid(correlationId,"correlation_id");
  return withAuthorizedTransaction(pool,context,client =>
    persistPisetAggregateImport(client,context,command,{idempotencyKey,correlationId})
  );
}

/**
 * Internal aggregate ingestion adapter: project adjudicated incidence evidence,
 * validate one homogeneous rate batch, and persist through the canonical PISET
 * import path (RLS, purpose partitioning, idempotency and audit are unchanged).
 */
export async function createPisetClinicalCaseRateImport(pool, context, {
  rows, policy, asOf, sourceMetadata, idempotencyKey, correlationId = randomUUID()
}) {
  assertPermission(context, "piset.aggregate.import");
  if (![ "quality", "research" ].includes(context.purposeCode) ||
      (policy?.purposeCode && policy.purposeCode !== context.purposeCode)) {
    throw httpError(403, "CLINICAL_CASE_RATE_PURPOSE_DENIED",
      "Clinical case-rate imports require a matching quality or research authorization context");
  }
  assertIdempotency(idempotencyKey);
  assertUuid(correlationId,"correlation_id");
  return withAuthorizedTransaction(pool,context,async client => {
    const governed = await resolvePisetClinicalCaseRateGovernance(client,context,{
      rows,policyVersion:policy?.version,sourceMetadata,asOf,correlationId
    });
    const built = buildAuthorizedClinicalCaseRateImportCommand(governed.rows,{
      policy:governed.policy,asOf,sourceMetadata
    });
    if (!built.command) {
      return {
        imported:false,
        projection:{
          acceptedCount:built.projection.acceptedCount,
          suppressedCount:built.projection.suppressedCount,
          rejectedCount:built.projection.rejectedCount,
          policyVersion:built.projection.policyVersion
        },
        batch:null
      };
    }
    assertPisetClinicalCaseRatePurpose(built.command.rows,context.purposeCode);
    const result = await persistPisetAggregateImport(client,context,built.command,{
      idempotencyKey,correlationId
    });
    return {
      imported:true,
      projection:{
        acceptedCount:built.projection.acceptedCount,
        suppressedCount:built.projection.suppressedCount,
        rejectedCount:built.projection.rejectedCount,
        policyVersion:built.projection.policyVersion
      },
      batch:result
    };
  });
}

export async function getPisetOverview(pool,context,{correlationId=randomUUID()}={}) {
  assertPermission(context,"piset.read"); assertUuid(correlationId,"correlation_id");
  return withAuthorizedTransaction(pool,context,async client=>{
    const observations=await selectObservations(client,context);
    const overview=buildPisetOverview(observations);
    const batches=await client.query(
      `SELECT id,source_code,dataset_code,source_version,published_at,extracted_at,license_code,methodology_ref,coverage_note,
              period_start,period_end,geography_level,row_count,status,created_at
         FROM intelligence.piset_import_batches
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
        ORDER BY created_at DESC LIMIT 20`,
      [context.tenantId,context.facilityId,context.purposeCode]
    );
    const alertCounts=await client.query(
      `SELECT status,count(*)::int AS count FROM intelligence.piset_alerts
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 GROUP BY status`,
      [context.tenantId,context.facilityId,context.purposeCode]
    );
    let operationalCapacity={
      source_code:"MEDFLOW_BED_LEDGER",
      scope:"facility",
      status:"purpose_restricted",
      totals:null,
      observed_at:new Date().toISOString()
    };
    if(context.purposeCode==="operations"){
      const capacityResult=await client.query(
        "SELECT patient_administration.piset_bed_capacity_snapshot() AS snapshot"
      );
      operationalCapacity=capacityResult.rows[0]?.snapshot||{
        source_code:"MEDFLOW_BED_LEDGER",scope:"facility",status:"unavailable",totals:null
      };
      await audit(client,context,{action:"read",resourceType:"piset_operational_capacity",resourceId:null,correlationId});
    }
    const resourceIntegrations=[
      {domain:"bed_capacity",state:operationalCapacity.status==="available"?"connected_live_aggregate":
        operationalCapacity.status==="not_provisioned"?"adapter_connected_source_not_provisioned":operationalCapacity.status,
        source_code:"MEDFLOW_BED_LEDGER",mode:"read_only_facility_aggregate"},
      {domain:"workforce",state:"aggregate_import_only",source_code:"INSTITUTION_AGGREGATE",mode:"staff_fte_snapshot_only_no_HR_or_shift_connector"},
      {domain:"pharmacy_inventory",state:"aggregate_import_only",source_code:"INSTITUTION_AGGREGATE",mode:"aggregate_stock_dispense_counts_only_no_lot_or_expiry_connector"},
      {domain:"diagnostics_equipment",state:"aggregate_import_only",source_code:"INSTITUTION_AGGREGATE",mode:"equipment_unit_counts_only_no_CMMS_or_functional_state_connector"},
      {domain:"financial_ledger",state:"aggregate_import_only",source_code:"INSTITUTION_AGGREGATE",mode:"aggregate_values_only_no_ERP_reconciliation"}
    ];
    await audit(client,context,{action:"read",resourceType:"piset_import_batch",resourceId:null,correlationId});
    return {mode:"institutional",overview,batches:batches.rows,operational_capacity:operationalCapacity,
      resource_integrations:resourceIntegrations,
      alerts_summary:Object.fromEntries(alertCounts.rows.map(row=>[row.status,row.count]))};
  });
}

export async function listPisetAlerts(pool,context,{limit=100,correlationId=randomUUID()}={}) {
  assertPermission(context,"piset.read"); assertUuid(correlationId,"correlation_id");
  if(!Number.isInteger(limit)||limit<1||limit>200)throw httpError(400,"INVALID_LIMIT","limit must be between 1 and 200");
  return withAuthorizedTransaction(pool,context,async client=>{
    const result=await client.query(
      `SELECT id,alert_code,severity,status,payload,record_version,created_at,reviewed_at
         FROM intelligence.piset_alerts
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
        ORDER BY CASE severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 WHEN 'low' THEN 4 ELSE 5 END,
          created_at DESC LIMIT $4`,
      [context.tenantId,context.facilityId,context.purposeCode,limit]
    );
    await audit(client,context,{action:"read",resourceType:"piset_alert",resourceId:null,correlationId});
    return result.rows.map(row=>({...row.payload,id:row.id,alert_code:row.alert_code,severity:row.severity,
      status:row.status,record_version:row.record_version,created_at:row.created_at,reviewed_at:row.reviewed_at}));
  });
}

export async function listPisetSources(pool,context,{limit=100,correlationId=randomUUID()}={}) {
  assertPermission(context,"piset.read"); assertUuid(correlationId,"correlation_id");
  if(!Number.isInteger(limit)||limit<1||limit>200)throw httpError(400,"INVALID_LIMIT","limit must be between 1 and 200");
  return withAuthorizedTransaction(pool,context,async client=>{
    const result=await client.query(
      `SELECT source_code,dataset_code,count(*)::int AS batches,
              sum(row_count)::int AS rows,max(created_at) AS last_import
         FROM intelligence.piset_import_batches
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
        GROUP BY source_code,dataset_code ORDER BY last_import DESC LIMIT $4`,
      [context.tenantId,context.facilityId,context.purposeCode,limit]
    );
    const batches=await client.query(
      `SELECT id,source_code,dataset_code,source_version,published_at,extracted_at,license_code,
              methodology_ref,coverage_note,period_start,period_end,row_count,created_at
         FROM intelligence.piset_import_batches
        WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3
        ORDER BY created_at DESC LIMIT $4`,
      [context.tenantId,context.facilityId,context.purposeCode,limit]
    );
    await audit(client,context,{action:"read",resourceType:"piset_import_batch",resourceId:null,correlationId});
    const internalAdapter={
      source_code:"MEDFLOW_BED_LEDGER",dataset_code:"capacity",
      mode:"read_only_facility_aggregate",
      status:context.purposeCode==="operations"?"live_adapter":"purpose_restricted"
    };
    return {registered:["INEGI_EIC","INEGI_CSSSM","INEGI_ENIGH","INEGI_DEFUNCIONES","DGIS_SINBA",
      "SINAVE_SUIVE","RHOVE","CLUES","CONAPO","INSTITUTION_AGGREGATE","MEDFLOW_BED_LEDGER"],
      connected:[internalAdapter],import_summary:result.rows,imports:batches.rows};
  });
}

export async function reviewPisetAlert(pool,context,{alertId,command,idempotencyKey,correlationId}) {
  assertPermission(context,"piset.alert.review"); assertUuid(alertId,"alert_id");
  assertIdempotency(idempotencyKey); assertUuid(correlationId,"correlation_id");
  const digest=sha256(canonicalize({alertId,command}));
  return withAuthorizedTransaction(pool,context,async client=>{
    const idem=await beginIdempotent(client,context,"alert_review",idempotencyKey,digest);
    if(idem.replayed)return {...idem.response,replayed:true};
    const toStatus=command.decision==="accept_for_action"?"accepted":command.decision==="false_positive"?"false_positive":"deferred";
    const updated=await client.query(
      `UPDATE intelligence.piset_alerts SET status=$5,record_version=record_version+1,
        reviewed_by_issuer=$6,reviewed_by_subject=$7,reviewed_at=now()
       WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4
         AND record_version=$8 AND status='candidate'
       RETURNING id,alert_code,severity,status,payload,record_version,reviewed_at`,
      [context.tenantId,context.facilityId,context.purposeCode,alertId,toStatus,
        context.actorIssuer,context.actorSubject,command.expected_version]
    );
    if(updated.rowCount!==1){
      const exists=await client.query(
        `SELECT record_version FROM intelligence.piset_alerts
          WHERE tenant_id=$1 AND facility_id=$2 AND purpose_code=$3 AND id=$4`,
        [context.tenantId,context.facilityId,context.purposeCode,alertId]
      );
      if(!exists.rowCount)throw httpError(404,"ALERT_NOT_FOUND","PISET alert not found");
      throw httpError(409,"ALERT_VERSION_CONFLICT","Alert changed or is no longer a candidate");
    }
    await client.query(
      `INSERT INTO intelligence.piset_alert_reviews (
        tenant_id,facility_id,purpose_code,alert_id,from_status,to_status,reason_code,notes,
        actor_issuer,actor_subject,correlation_id
      ) VALUES ($1,$2,$3,$4,'candidate',$5,$6,$7,$8,$9,$10)`,
      [context.tenantId,context.facilityId,context.purposeCode,alertId,toStatus,command.reason_code,
        command.notes,context.actorIssuer,context.actorSubject,correlationId]
    );
    await audit(client,context,{action:"update",resourceType:"piset_alert",resourceId:alertId,correlationId});
    const response={alert:{...updated.rows[0].payload,id:updated.rows[0].id,
      alert_code:updated.rows[0].alert_code,severity:updated.rows[0].severity,
      status:updated.rows[0].status,record_version:updated.rows[0].record_version},
      review:{decision:command.decision,reason_code:command.reason_code,created_at:updated.rows[0].reviewed_at},replayed:false};
    await finishIdempotent(client,context,"alert_review",idempotencyKey,response);
    return response;
  });
}
