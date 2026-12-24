export const SUPPORTED_AGGREGATE_TYPES = Object.freeze([
  "patient",
  "encounter",
  "workforce_assignment",
  "capture_import",
  "capture_media_object",
  "workflow",
  "clinical_assessment",
  "clinical_outcome",
  "clinical_learning_governance"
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
  return true;
}

export function isSupportedAggregateType(value) {
  return SUPPORTED_AGGREGATE_TYPES.includes(value);
}
