import { createHash, randomUUID } from "node:crypto";
import { assertMedflowEventEnvelope, EVENT_TYPE_PATTERN, isSupportedAggregateType, UUID_PATTERN } from "./event-catalog.js";

function canonicalize(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalize).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalize(value[key])).join(",") + "}";
}

export function sha256Canonical(value) {
  return createHash("sha256").update(canonicalize(value)).digest("hex");
}

export function createDomainEvent(context, {
  aggregateType,
  aggregateId,
  aggregateVersion,
  eventType,
  correlationId,
  occurredAt = new Date().toISOString(),
  actorType = "user"
}) {
  if (!isSupportedAggregateType(aggregateType)) {
    throw new TypeError("Unsupported domain event aggregate type");
  }
  if (!UUID_PATTERN.test(context?.tenantId || "") ||
      !(context.facilityId === null || UUID_PATTERN.test(context.facilityId || ""))) {
    throw new TypeError("Domain event tenant and facility context must use UUID identifiers");
  }
  if (!UUID_PATTERN.test(aggregateId || "")) {
    throw new TypeError("aggregateId must be a UUID");
  }
  if (typeof eventType !== "string" || !EVENT_TYPE_PATTERN.test(eventType)) {
    throw new TypeError("eventType must be a versioned MEDFLOW event type");
  }
  if (typeof correlationId !== "string" || !correlationId || correlationId.length > 256) {
    throw new TypeError("correlationId is required and must be at most 256 characters");
  }
  if (!Number.isInteger(aggregateVersion) || aggregateVersion < 1) {
    throw new TypeError("aggregateVersion must be a positive integer");
  }
  if (!["user", "service", "system"].includes(actorType)) {
    throw new TypeError("Unsupported domain event actor type");
  }
  if (typeof occurredAt !== "string" || !Number.isFinite(Date.parse(occurredAt))) {
    throw new TypeError("occurredAt must be a valid timestamp");
  }
  const eventId = randomUUID();
  const payloadRef = [
    "urn:medflow:protected-reference",
    context.tenantId,
    context.facilityId,
    aggregateType,
    aggregateId
  ].join(":");
  const data = {
    payload_ref: payloadRef,
    sha256: sha256Canonical({
      tenantid: context.tenantId,
      facilityid: context.facilityId,
      aggregatetype: aggregateType,
      aggregateid: aggregateId,
      aggregateversion: aggregateVersion,
      payload_ref: payloadRef
    })
  };
  const actorId = sha256Canonical({
    issuer: context.actorIssuer,
    subject: context.actorSubject
  });

  return Object.freeze({
    specversion: "1.0",
    id: eventId,
    source: aggregateType === "capture_import" || aggregateType === "capture_media_object"
      ? "urn:medflow:core:capture"
      : aggregateType === "workflow" ? "urn:medflow:core:workflow"
      : aggregateType === "workforce_assignment" ? "urn:medflow:core:workforce"
      : aggregateType === "clinical_assessment" || aggregateType === "clinical_outcome" || aggregateType === "clinical_learning_governance"
        ? "urn:medflow:core:clinical-intelligence"
        : "urn:medflow:core:patient-administration",
    type: eventType,
    subject: aggregateType + "/" + aggregateId,
    time: occurredAt,
    datacontenttype: "application/json",
    dataschema: "urn:medflow:schema:opaque-reference:1.0.0",
    tenantid: context.tenantId,
    facilityid: context.facilityId,
    correlationid: correlationId,
    causationid: null,
    aggregatetype: aggregateType,
    aggregateid: aggregateId,
    aggregateversion: aggregateVersion,
    actorid: actorId,
    actortype: actorType,
    classification: ["clinical_assessment", "clinical_outcome", "clinical_learning_governance"].includes(aggregateType)
      ? "clinical" : "operational",
    recordedat: new Date().toISOString(),
    data
  });
}

export async function appendOutboxEvent(client, context, event) {
  assertMedflowEventEnvelope(event);
  const envelopeSha256 = sha256Canonical(event);
  await client.query(
    "INSERT INTO integration.outbox_events (" +
    "id, tenant_id, facility_id, aggregate_type, aggregate_id, " +
    "aggregate_version, event_type, envelope, envelope_sha256" +
    ") VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)",
    [
      event.id,
      context.tenantId,
      context.facilityId,
      event.aggregatetype,
      event.aggregateid,
      event.aggregateversion,
      event.type,
      JSON.stringify(event),
      envelopeSha256
    ]
  );
  return event;
}
