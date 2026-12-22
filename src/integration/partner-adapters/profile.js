const PARTNER_ID = /^[a-z][a-z0-9-]{1,62}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertSyntheticPartnerProfile(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    throw new TypeError("A versioned partner profile is required");
  }
  if (!PARTNER_ID.test(profile.partnerId || "") ||
      !/^\d+\.\d+\.\d+$/.test(profile.profileVersion || "") ||
      profile.environment !== "synthetic" ||
      profile.direction !== "inbound" ||
      profile.writeBack !== false) {
    throw new TypeError("Only a versioned, inbound-only synthetic partner profile is accepted by this harness");
  }
  if (Object.keys(profile).some(key => /^(?:url|baseUrl|endpoint|endpointUrl|authorizationEndpoint|tokenEndpoint)$/i.test(key))) {
    throw new TypeError("Network endpoints and credentials must be supplied by the institutional connector registry, not a partner fixture");
  }
  if (profile.authorities?.encounter !== "partner" || profile.authorities?.bedLocation !== "partner") {
    throw new TypeError("The synthetic profile must declare the partner authoritative for encounter and bed/location state");
  }

  const hl7 = profile.hl7v2;
  if (hl7 && (
    profile.hl7v2Identities?.sendingApplication !== "SYNTH_HIS" ||
    profile.hl7v2Identities?.sendingFacility !== "SYNTH_FAC" ||
    profile.hl7v2Identities?.receivingApplication !== "MEDFLOW" ||
    profile.hl7v2Identities?.receivingFacility !== "MEDFLOW_FAC" ||

    hl7.version !== "2.5.1" ||
    hl7.processingId !== "T" ||
    hl7.messageType !== "ADT^A03" ||
    hl7.sequenceExtension?.segment !== "ZMF" ||
    hl7.sequenceExtension?.field !== 1
  )) {
    throw new TypeError("Unsupported HL7 v2 partner contract; expected the declared synthetic v2.5.1 ADT^A03 profile");
  }

  const fhir = profile.fhir;
  if (fhir && (
    fhir.version !== "4.0.1" ||
    fhir.resourceType !== "Encounter" ||
    fhir.readOnly !== true ||
    fhir.dischargeStatus !== "finished" ||
    fhir.inpatientClass?.code !== "IMP" ||
    typeof fhir.inpatientClass?.system !== "string"
  )) {
    throw new TypeError("Unsupported FHIR partner contract; expected a read-only FHIR R4 Encounter profile");
  }

  if (!hl7 && !fhir) throw new TypeError("The partner profile declares no supported protocol");
  return profile;
}

export function assertUuid(value, name) {
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new TypeError(name + " must be a UUID resolved by trusted institutional configuration");
  }
  return value;
}

export function assertIsoDateTime(value, name) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
      !Number.isFinite(Date.parse(value))) {
    throw new TypeError(name + " must be an ISO 8601 date-time with an explicit timezone");
  }
  return value;
}
