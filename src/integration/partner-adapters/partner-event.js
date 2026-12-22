import { sha256Canonical } from "../domain-events.js";
import { assertSyntheticPartnerProfile, assertUuid, assertIsoDateTime } from "./profile.js";

const DIGEST = /^[a-f0-9]{64}$/;
const SOURCE_EVENT_ID = /^[A-Za-z0-9._:/-]{1,180}$/;

export function buildPartnerCloudEvent(candidate, trustedContext) {
  if (!candidate || candidate.kind !== "encounter_discharge_candidate" ||
      candidate.status !== "finished") {
    throw new TypeError("Only a validated encounter-discharge candidate can become an inbound event");
  }
  const profile = assertSyntheticPartnerProfile(trustedContext?.profile);
  if (candidate.partnerId !== profile.partnerId || candidate.profileVersion !== profile.profileVersion) {
    throw new Error("The candidate does not match the selected partner profile");
  }
  if (!SOURCE_EVENT_ID.test(candidate.sourceEventId || "") || !DIGEST.test(candidate.payloadDigest || "")) {
    throw new TypeError("Partner event identity or source payload digest is invalid");
  }
  const tenantId = assertUuid(trustedContext.tenantId, "Trusted tenant id");
  const facilityId = assertUuid(trustedContext.facilityId, "Trusted facility id");
  const aggregateId = assertUuid(candidate.aggregateId, "Resolved encounter aggregate id");
  if (!Number.isSafeInteger(trustedContext.aggregateVersion) || trustedContext.aggregateVersion < 1) {
    throw new TypeError("aggregateVersion must be resolved by the durable MEDFLOW source crosswalk");
  }
  const correlationId = assertUuid(trustedContext.correlationId, "Server-generated correlation id");
  const recordedAt = assertIsoDateTime(trustedContext.recordedAt, "recordedAt");
  const payloadRef = trustedContext.payloadRef;
  if (typeof payloadRef !== "string" ||
      !/^urn:medflow:protected-payload:[A-Za-z0-9._:-]{8,180}$/.test(payloadRef)) {
    throw new TypeError("payloadRef must be returned by the protected payload-storage port");
  }

  const event = Object.freeze({
    specversion: "1.0",
    id: sha256Canonical({ partnerId: profile.partnerId, sourceEventId: candidate.sourceEventId }),
    source: `urn:medflow:partner:${profile.partnerId}`,
    type: "com.medflow.patient-administration.encounter-discharge-candidate-received.v1",
    subject: `encounter/${aggregateId}`,
    time: assertIsoDateTime(candidate.occurredAt, "source event time"),
    datacontenttype: "application/json",
    dataschema: "urn:medflow:schema:opaque-reference:1.0.0",
    tenantid: tenantId,
    facilityid: facilityId,
    correlationid: correlationId,
    causationid: null,
    aggregatetype: "encounter",
    aggregateid: aggregateId,
    aggregateversion: trustedContext.aggregateVersion,
    actorid: sha256Canonical({ partnerId: profile.partnerId }),
    actortype: "system",
    classification: "clinical",
    recordedat: recordedAt,
    data: {
      payload_ref: payloadRef,
      sha256: candidate.payloadDigest
    }
  });

  return event;
}
