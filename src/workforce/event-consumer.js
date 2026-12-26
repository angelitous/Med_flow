import { processInboxEvent } from "../integration/inbox-consumer.js";

export const WORKFORCE_PROJECTION_CONSUMER_ID = "workforce-operations-projection-v1";
const EVENT_STATUS = Object.freeze({
  "com.medflow.workforce.assignment-created.v1":"pending_approval",
  "com.medflow.workforce.assignment-approved.v1":"active",
  "com.medflow.workforce.assignment-suspended.v1":"suspended"
});
function consumerError(code,message,permanent=false) {
  return Object.assign(new Error(message),{code,permanent});
}
export async function consumeWorkforceAssignmentEvent(pool,event) {
  try {
    return await processInboxEvent(pool,{
    consumerId:WORKFORCE_PROJECTION_CONSUMER_ID,
    purposeCode:"operations",
    event,
    authorizeEvent:async (_client,candidate)=>{
      const expectedStatus=EVENT_STATUS[candidate.type];
      return candidate.source==="urn:medflow:core:workforce" &&
        candidate.aggregatetype==="workforce_assignment" && candidate.facilityid!==null &&
        candidate.classification==="operational" && expectedStatus!==undefined &&
        candidate.data?.workforce_assignment?.status===expectedStatus;
    },
    applyEffect:async (client,candidate)=>{
      const a=candidate.data.workforce_assignment;
      const result=await client.query(
        `INSERT INTO workforce.assignment_event_projection (
          tenant_id,facility_id,purpose_code,consumer_id,assignment_id,aggregate_version,event_id,
          service_id,workforce_role_code,assignment_status,valid_from,valid_until
        ) VALUES ($1,$2,'operations',$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (tenant_id,facility_id,purpose_code,consumer_id,assignment_id)
        DO UPDATE SET aggregate_version=EXCLUDED.aggregate_version,event_id=EXCLUDED.event_id,
          service_id=EXCLUDED.service_id,workforce_role_code=EXCLUDED.workforce_role_code,
          assignment_status=EXCLUDED.assignment_status,valid_from=EXCLUDED.valid_from,
          valid_until=EXCLUDED.valid_until,projected_at=clock_timestamp()
        WHERE workforce.assignment_event_projection.aggregate_version=EXCLUDED.aggregate_version-1
        RETURNING aggregate_version`,
        [candidate.tenantid,candidate.facilityid,WORKFORCE_PROJECTION_CONSUMER_ID,candidate.aggregateid,
          candidate.aggregateversion,candidate.id,a.service_id,a.workforce_role_code,a.status,a.valid_from,a.valid_until]
      );
      if(result.rowCount!==1) throw consumerError(
        "WORKFORCE_PROJECTION_VERSION_CONFLICT",
        "The durable Workforce projection could not advance exactly one aggregate version"
      );
    }
    });
  } catch (error) {
    const permanentCodes = new Set([
      "INVALID_EVENT_ENVELOPE",
      "INVALID_WORKFORCE_EVENT",
      "EVENT_AUTHORIZATION_DENIED",
      "EVENT_ID_PAYLOAD_CONFLICT",
      "WORKFORCE_PROJECTION_VERSION_CONFLICT"
    ]);
    if (permanentCodes.has(error?.code) || error?.status === 400 || error?.status === 403) {
      error.permanent = true;
    }
    throw error;
  }
}
