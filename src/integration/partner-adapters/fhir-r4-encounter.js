import { assertSyntheticPartnerProfile, assertUuid, assertIsoDateTime } from "./profile.js";
import { sha256Canonical } from "../domain-events.js";

const OPAQUE_VERSION_ID = /^[A-Za-z0-9.-]{1,64}$/;
const RESOURCE_ID = /^[A-Za-z0-9.-]{1,64}$/;

function fhirError(message, code = "INVALID_FHIR_ENCOUNTER") {
  const error = new TypeError(message);
  error.code = code;
  error.status = 400;
  return error;
}

/**
 * Normalizes one read Encounter from the partner's FHIR R4 server.
 * It does not perform HTTP requests, search patients, update resources or
 * interpret opaque meta.versionId values as sortable integers.
 */
export async function normalizeFhirR4Encounter(resource, {
  profile,
  resolveEncounter,
  resolveLocation
}) {
  assertSyntheticPartnerProfile(profile);
  if (!profile.fhir) throw new TypeError("The partner profile does not enable FHIR");
  if (typeof resolveEncounter !== "function" || typeof resolveLocation !== "function") {
    throw new TypeError("Trusted encounter and location crosswalk ports are required");
  }
  if (!resource || resource.resourceType !== "Encounter" ||
      !RESOURCE_ID.test(resource.id || "") ||
      !OPAQUE_VERSION_ID.test(resource.meta?.versionId || "")) {
    throw fhirError("A FHIR R4 Encounter with id and opaque meta.versionId is required");
  }
  assertIsoDateTime(resource.meta.lastUpdated, "Encounter.meta.lastUpdated");

  if (resource.status !== profile.fhir.dischargeStatus) {
    return Object.freeze({
      kind: "not_discharge",
      partnerId: profile.partnerId,
      protocol: "fhir-r4",
      resourceType: "Encounter",
      reason: "status_not_finished"
    });
  }

  const classMatches = Array.isArray(resource.class?.coding) && resource.class.coding.some(coding =>
    coding?.system === profile.fhir.inpatientClass.system &&
    coding?.code === profile.fhir.inpatientClass.code
  );
  if (!classMatches) throw fhirError("The Encounter class is not an approved inpatient class");
  assertIsoDateTime(resource.period?.end, "Encounter.period.end");

  const subjectReference = resource.subject?.reference;
  if (typeof subjectReference !== "string" || !/^Patient\/[A-Za-z0-9.-]{1,64}$/.test(subjectReference)) {
    throw fhirError("Encounter.subject must be a resolvable Patient reference");
  }

  const resolved = await resolveEncounter({
    partnerId: profile.partnerId,
    resourceId: resource.id,
    subjectReference
  });
  const aggregateId = assertUuid(resolved?.aggregateId, "Resolved encounter aggregate id");

  const completedLocation = Array.isArray(resource.location)
    ? resource.location.find(item => item?.status === "completed" && typeof item.location?.reference === "string")
    : null;
  let locationId = null;
  if (completedLocation) {
    const resolvedLocation = await resolveLocation({
      partnerId: profile.partnerId,
      locationReference: completedLocation.location.reference
    });
    locationId = resolvedLocation?.locationId == null
      ? null
      : assertUuid(resolvedLocation.locationId, "Resolved location id");
  }

  return Object.freeze({
    kind: "encounter_discharge_candidate",
    partnerId: profile.partnerId,
    protocol: "fhir-r4",
    profileVersion: profile.profileVersion,
    sourceEventId: `Encounter/${resource.id}/_history/${resource.meta.versionId}`,
    sourceVersionToken: resource.meta.versionId,
    sourceVersionSequence: null,
    sourceLastUpdated: resource.meta.lastUpdated,
    aggregateId,
    locationId,
    status: "finished",
    occurredAt: resource.period.end,
    payloadDigest: sha256Canonical(resource)
  });
}

export function fhirWeakEtag(versionId) {
  if (typeof versionId !== "string" || !OPAQUE_VERSION_ID.test(versionId)) {
    throw new TypeError("FHIR versionId must be an opaque, bounded token");
  }
  return `W/"${versionId}"`;
}
