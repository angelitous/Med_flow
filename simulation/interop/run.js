import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { assertSyntheticPartnerProfile } from "../../src/integration/partner-adapters/profile.js";
import { normalizeHl7AdtA03, buildHl7ApplicationAck } from "../../src/integration/partner-adapters/hl7v2-adt.js";
import { normalizeFhirR4Encounter, fhirWeakEtag } from "../../src/integration/partner-adapters/fhir-r4-encounter.js";
import { buildPartnerCloudEvent } from "../../src/integration/partner-adapters/partner-event.js";
import { reconcileEncounterProjection } from "../../src/integration/partner-adapters/reconciliation.js";

const profileUrl = new URL("../../contracts/partners/synthetic-his/v1/partner-profile.json", import.meta.url);
const schemaUrl = new URL("../../contracts/partners/synthetic-his/v1/partner-profile.schema.json", import.meta.url);
const hl7Url = new URL("./fixtures/adt-a03-v251.hl7", import.meta.url);
const fhirUrl = new URL("./fixtures/fhir-r4-encounter.json", import.meta.url);
const profile = JSON.parse(await readFile(profileUrl, "utf8"));
const profileSchema = JSON.parse(await readFile(schemaUrl, "utf8"));
const hl7 = await readFile(hl7Url, "utf8");
const fhir = JSON.parse(await readFile(fhirUrl, "utf8"));

const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
addFormats(ajv);
const validateProfile = ajv.compile(profileSchema);
assert.equal(validateProfile(profile), true, JSON.stringify(validateProfile.errors));
assertSyntheticPartnerProfile(profile);

const aggregateId = "33333333-3333-4333-8333-333333333333";
const locationId = "44444444-4444-4444-8444-444444444444";
const candidateFromHl7 = await normalizeHl7AdtA03(hl7, {
  profile,
  resolveEncounter: async input => {
    assert.equal(input.partnerId, profile.partnerId);
    assert.equal(input.patientIdentifier, "PAT-00042");
    assert.equal(input.visitIdentifier, "ENC-00042");
    return { aggregateId };
  },
  resolveLocation: async input => {
    assert.equal(input.room, "BED-12");
    return { locationId };
  }
});
assert.equal(candidateFromHl7.sourceVersionSequence, 42);
assert.equal(candidateFromHl7.sourceEventId, "SYNTH-MSG-0042");

const ack = buildHl7ApplicationAck({
  originalMessageControlId: candidateFromHl7.sourceEventId,
  responseMessageControlId: "MEDFLOW-ACK-0042",
  acknowledgementCode: "AA"
});
assert.match(ack, /MSA\|AA\|SYNTH-MSG-0042/);

const candidateFromFhir = await normalizeFhirR4Encounter(fhir, {
  profile,
  resolveEncounter: async input => {
    assert.equal(input.resourceId, "enc-synth-0042");
    assert.equal(input.subjectReference, "Patient/pat-synth-0042");
    return { aggregateId };
  },
  resolveLocation: async input => {
    assert.equal(input.locationReference, "Location/ward-bed-12");
    return { locationId };
  }
});
assert.equal(candidateFromFhir.sourceVersionToken, "opaque-v42-a");
assert.equal(candidateFromFhir.sourceVersionSequence, null);
assert.equal(fhirWeakEtag(candidateFromFhir.sourceVersionToken), 'W/"opaque-v42-a"');

const eventContext = {
  profile,
  tenantId: "11111111-1111-4111-8111-111111111111",
  facilityId: "22222222-2222-4222-8222-222222222222",
  aggregateVersion: 7,
  correlationId: "55555555-5555-4555-8555-555555555555",
  recordedAt: "2026-12-22T09:00:00-06:00",
  payloadRef: "urn:medflow:protected-payload:synthetic-hl7-payload-0042"
};
const hl7Event = buildPartnerCloudEvent(candidateFromHl7, eventContext);
const fhirEvent = buildPartnerCloudEvent(candidateFromFhir, {
  ...eventContext,
  aggregateVersion: 8,
  payloadRef: "urn:medflow:protected-payload:synthetic-fhir-payload-0042"
});
const eventSchema = JSON.parse(await readFile(
  new URL("../../contracts/v2/event-envelope.schema.json", import.meta.url), "utf8"
));
const validateEvent = ajv.compile(eventSchema);
assert.equal(validateEvent(hl7Event), true, JSON.stringify(validateEvent.errors));
assert.equal(validateEvent(fhirEvent), true, JSON.stringify(validateEvent.errors));
for (const event of [hl7Event, fhirEvent]) {
  const envelope = JSON.stringify(event);
  assert.equal(envelope.includes("PAT-00042"), false);
  assert.equal(envelope.includes("ENC-00042"), false);
  assert.equal(envelope.includes("Paciente"), false);
  assert.equal(envelope.includes("Patient/pat-synth-0042"), false);
  assert.equal(event.aggregateversion > 0, true);
}

const reconciliation = reconcileEncounterProjection(profile, candidateFromFhir, {
  partnerId: profile.partnerId,
  sourceVersionToken: "opaque-v41-z",
  status: "finished",
  locationId
});
assert.equal(reconciliation.status, "source_version_mismatch");
assert.equal(reconciliation.versionOrderingInferred, false);
assert.equal(reconciliation.automaticWritePerformed, false);

const summary = {
  result: "passed",
  profile: profile.partnerId + "@" + profile.profileVersion,
  hl7v2: {
    version: "2.5.1",
    messageType: "ADT^A03",
    sourceSequence: candidateFromHl7.sourceVersionSequence,
    ackCorrelatedToOriginalControlId: true
  },
  fhir: {
    version: "4.0.1",
    resourceType: "Encounter",
    opaqueVersionIdPreserved: candidateFromFhir.sourceVersionToken,
    etag: fhirWeakEtag(candidateFromFhir.sourceVersionToken),
    writesAttempted: false
  },
  cloudEvents: {
    schemaVersion: "MEDFLOW v2",
    validated: 2,
    patientAndExternalEncounterIdentifiersInEnvelope: 0
  },
  reconciliation: {
    scenario: reconciliation.status,
    automaticWrites: 0,
    versionOrderingInferred: false
  },
  boundaries: [
    "synthetic fixtures only",
    "HL7 v2 parsing is limited to the declared ADT^A03 subset; no MLLP transport",
    "FHIR adapter normalizes supplied R4 resources; no live HTTP client or patient search",
    "no partner endpoint, credentials, PHI, clinical write-back or automatic identity merge",
    "source-to-MEDFLOW aggregate version mapping must come from a trusted durable crosswalk"
  ]
};
process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
