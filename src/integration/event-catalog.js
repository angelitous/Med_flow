export const SUPPORTED_AGGREGATE_TYPES = Object.freeze([
  "patient",
  "encounter",
  "workforce_assignment",
  "capture_import",
  "capture_media_object",
  "workflow",
  "clinical_assessment",
  "clinical_outcome",
  "clinical_learning_governance",
  "clinical_document"
]);

export const EVENT_TYPE_PATTERN = /^com\.medflow(?:\.[a-z0-9-]+)+\.v[1-9][0-9]*$/;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CLASSIFICATIONS = new Set(["operational", "sensitive", "clinical", "restricted"]);
const ACTOR_TYPES = new Set(["user", "service", "system"]);

export function assertMedflowEventEnvelope(event) {
  const valid = event && typeof event === "object" &&
    event.specversion === "1.0" &&
    typeof event.id === "string" && event.id.length > 0 && event.id.length <= 256 &&
    typeof event.source === "string" && event.source.length > 0 && event.source.length <= 512 &&
    typeof event.type === "string" && EVENT_TYPE_PATTERN.test(event.type) &&
    typeof event.subject === "string" && event.subject.length > 0 && event.subject.length <= 512 &&
    typeof event.time === "string" && Number.isFinite(Date.parse(event.time)) &&
    event.datacontenttype === "application/json" &&
    typeof event.dataschema === "string" && event.dataschema.length > 0 &&
    UUID_PATTERN.test(event.tenantid || "") &&
    (event.facilityid === null || UUID_PATTERN.test(event.facilityid || "")) &&
    typeof event.correlationid === "string" && event.correlationid.length > 0 &&
    (event.causationid === null || (typeof event.causationid === "string" && event.causationid.length <= 256)) &&
    SUPPORTED_AGGREGATE_TYPES.includes(event.aggregatetype) &&
    UUID_PATTERN.test(event.aggregateid || "") &&
    Number.isInteger(event.aggregateversion) && event.aggregateversion >= 1 &&
    typeof event.actorid === "string" && /^[a-f0-9]{64}$/.test(event.actorid) &&
    ACTOR_TYPES.has(event.actortype) &&
    CLASSIFICATIONS.has(event.classification) &&
    typeof event.recordedat === "string" && Number.isFinite(Date.parse(event.recordedat)) &&
    event.data && typeof event.data === "object" &&
    typeof event.data.payload_ref === "string" && event.data.payload_ref.length > 0 &&
    /^[a-f0-9]{64}$/.test(event.data.sha256 || "");
  if (!valid) {
    const error = new TypeError("Invalid or unsupported MEDFLOW CloudEvents envelope");
    error.code = "INVALID_EVENT_ENVELOPE";
    error.status = 400;
    throw error;
  }
  if (event.aggregatetype === "workforce_assignment") {
    const assignment = event.data?.workforce_assignment;
    const expectedStatus = {
      "com.medflow.workforce.assignment-created.v1": "pending_approval",
      "com.medflow.workforce.assignment-approved.v1": "active",
      "com.medflow.workforce.assignment-suspended.v1": "suspended"
    }[event.type];
    const roleCodes = new Set([
      "medical_intern", "resident", "attending_physician", "nurse", "nursing_supervisor",
      "porter", "laboratory_professional", "imaging_professional", "pharmacist",
      "patient_access", "social_worker", "operations_coordinator"
    ]);
    const validFrom = Date.parse(assignment?.valid_from || "");
    const validUntil = assignment?.valid_until == null ? null : Date.parse(assignment.valid_until);
    const exactKeys = assignment && Object.keys(assignment).sort().join(",") ===
      "service_id,status,valid_from,valid_until,workforce_role_code";
    if (!expectedStatus || !exactKeys || !UUID_PATTERN.test(assignment.service_id || "") ||
        !roleCodes.has(assignment.workforce_role_code) || assignment.status !== expectedStatus ||
        !Number.isFinite(validFrom) || (validUntil !== null && !Number.isFinite(validUntil)) ||
        (validUntil !== null && validUntil <= validFrom) || event.facilityid === null) {
      const error = new TypeError("Invalid minimized Workforce event attributes");
      error.code = "INVALID_WORKFORCE_EVENT";
      error.status = 400;
      throw error;
    }
  } else if (Object.hasOwn(event.data, "workforce_assignment")) {
    const error = new TypeError("Workforce attributes are forbidden on non-Workforce events");
    error.code = "INVALID_WORKFORCE_EVENT";
    error.status = 400;
    throw error;
  }
  return true;
}

export function isSupportedAggregateType(value) {
  return SUPPORTED_AGGREGATE_TYPES.includes(value);
}
