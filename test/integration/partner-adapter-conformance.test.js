import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { assertSyntheticPartnerProfile } from "../../src/integration/partner-adapters/profile.js";
import { normalizeHl7AdtA03, buildHl7ApplicationAck } from "../../src/integration/partner-adapters/hl7v2-adt.js";
import { normalizeFhirR4Encounter, fhirWeakEtag } from "../../src/integration/partner-adapters/fhir-r4-encounter.js";
import { buildPartnerCloudEvent } from "../../src/integration/partner-adapters/partner-event.js";
import { reconcileEncounterProjection } from "../../src/integration/partner-adapters/reconciliation.js";

const profile = JSON.parse(await readFile(
  new URL("../../contracts/partners/synthetic-his/v1/partner-profile.json", import.meta.url), "utf8"
));
const profileSchema = JSON.parse(await readFile(
  new URL("../../contracts/partners/synthetic-his/v1/partner-profile.schema.json", import.meta.url), "utf8"
));
const hl7Fixture = await readFile(
  new URL("../../simulation/interop/fixtures/adt-a03-v251.hl7", import.meta.url), "utf8"
);
const fhirFixture = JSON.parse(await readFile(
  new URL("../../simulation/interop/fixtures/fhir-r4-encounter.json", import.meta.url), "utf8"
));
const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
addFormats(ajv);
const validateProfile = ajv.compile(profileSchema);
const eventSchema = JSON.parse(await readFile(
  new URL("../../contracts/v2/event-envelope.schema.json", import.meta.url), "utf8"
));
const validateEvent = ajv.compile(eventSchema);
const AGGREGATE_ID = "33333333-3333-4333-8333-333333333333";
const LOCATION_ID = "44444444-4444-4444-8444-444444444444";
const TRUSTED_CONTEXT = {
  profile,
  tenantId: "11111111-1111-4111-8111-111111111111",
  facilityId: "22222222-2222-4222-8222-222222222222",
  aggregateVersion: 7,
  correlationId: "55555555-5555-4555-8555-555555555555",
  recordedAt: "2026-12-22T09:00:00-06:00",
  payloadRef: "urn:medflow:protected-payload:synthetic-hl7-payload-0042"
};

function hl7Resolvers() {
  return {
    resolveEncounter: async input => {
      assert.equal(input.partnerId, profile.partnerId);
      assert.equal(input.patientIdentifier, "PAT-00042");
      assert.equal(input.patientAssigningAuthority, "SYNTH_HIS");
      assert.equal(input.visitIdentifier, "ENC-00042");
      assert.equal(input.visitAssigningAuthority, "SYNTH_HIS");
      return { aggregateId: AGGREGATE_ID };
    },
    resolveLocation: async input => {
      assert.equal(input.pointOfCare, "WARD");
      assert.equal(input.room, "BED-12");
      assert.equal(input.assigningAuthority, "SYNTH_FAC");
      return { locationId: LOCATION_ID };
    }
  };
}

function fhirResolvers() {
  return {
    resolveEncounter: async input => {
      assert.equal(input.partnerId, profile.partnerId);
      assert.equal(input.resourceId, "enc-synth-0042");
      assert.equal(input.subjectReference, "Patient/pat-synth-0042");
      return { aggregateId: AGGREGATE_ID };
    },
    resolveLocation: async input => {
      assert.equal(input.partnerId, profile.partnerId);
      assert.equal(input.locationReference, "Location/ward-bed-12");
      return { locationId: LOCATION_ID };
    }
  };
}

test("synthetic partner profile conforms to a closed JSON Schema and declares no write-back", () => {
  assert.equal(validateProfile(profile), true, JSON.stringify(validateProfile.errors));
  assert.doesNotThrow(() => assertSyntheticPartnerProfile(profile));
  assert.equal(profile.writeBack, false);
  assert.equal(profile.direction, "inbound");
  assert.deepEqual(profile.fhir.allowedInteractions, ["read", "vread"]);
  assert.equal("endpoint" in profile, false);
});

test("profile validation blocks write-back and caller-supplied network endpoints", () => {
  assert.throws(() => assertSyntheticPartnerProfile({ ...profile, writeBack: true }), /inbound-only/);
  assert.throws(() => assertSyntheticPartnerProfile({ ...profile, endpointUrl: "https://untrusted.example" }), /Network endpoints/);
  const withUpdate = structuredClone(profile);
  withUpdate.fhir.allowedInteractions.push("update");
  assert.equal(validateProfile(withUpdate), false);
});

test("HL7 v2.5.1 ADT^A03 normalizes source IDs through trusted crosswalks and keeps them out of the candidate", async () => {
  const candidate = await normalizeHl7AdtA03(hl7Fixture, {
    profile,
    ...hl7Resolvers()
  });
  assert.equal(candidate.kind, "encounter_discharge_candidate");
  assert.equal(candidate.sourceEventId, "SYNTH-MSG-0042");
  assert.equal(candidate.sourceVersionToken, "42");
  assert.equal(candidate.sourceVersionSequence, 42);
  assert.equal(candidate.aggregateId, AGGREGATE_ID);
  assert.equal(candidate.locationId, LOCATION_ID);
  assert.equal(candidate.status, "finished");
  assert.equal(candidate.occurredAt, "2026-12-22T08:58:00-06:00");
  const candidateJson = JSON.stringify(candidate);
  assert.equal(candidateJson.includes("PAT-00042"), false);
  assert.equal(candidateJson.includes("ENC-00042"), false);
  assert.equal(candidateJson.includes("Paciente"), false);
});

test("HL7 parser rejects sender or receiver application/facility identities not bound to the partner", async () => {
  await assert.rejects(
    () => normalizeHl7AdtA03(hl7Fixture.replace("SYNTH_HIS|SYNTH_FAC", "ATTACKER|SYNTH_FAC"), {
      profile,
      ...hl7Resolvers()
    }),
    /MSH-3 through MSH-6/
  );
  await assert.rejects(
    () => normalizeHl7AdtA03(hl7Fixture.replace("MEDFLOW_FAC|2026", "OTHER_FAC|2026"), {
      profile,
      ...hl7Resolvers()
    }),
    /MSH-3 through MSH-6/
  );
});

test("HL7 parser rejects production processing ID, wrong standard version, malformed sequence and wrong trigger", async () => {
  await assert.rejects(
    () => normalizeHl7AdtA03(hl7Fixture.replace("|T|2.5.1", "|P|2.5.1"), { profile, ...hl7Resolvers() }),
    /synthetic test mode/
  );
  await assert.rejects(
    () => normalizeHl7AdtA03(hl7Fixture.replace("|T|2.5.1", "|T|2.3"), { profile, ...hl7Resolvers() }),
    /version is not supported/
  );
  await assert.rejects(
    () => normalizeHl7AdtA03(hl7Fixture.replace("ZMF|42", "ZMF|not-a-number"), { profile, ...hl7Resolvers() }),
    /positive safe integer/
  );
  await assert.rejects(
    () => normalizeHl7AdtA03(hl7Fixture.replace("ADT^A03^ADT_A03", "ADT^A01^ADT_A01"), { profile, ...hl7Resolvers() }),
    /MSH-9/
  );
});

test("HL7 application ACK uses a fresh response MSH-10 and echoes the original MSH-10 in MSA-2", async () => {
  const candidate = await normalizeHl7AdtA03(hl7Fixture, { profile, ...hl7Resolvers() });
  const ack = buildHl7ApplicationAck({
    originalMessageControlId: candidate.sourceEventId,
    responseMessageControlId: "MEDFLOW-ACK-0042",
    acknowledgementCode: "AA"
  });
  const segments = ack.split("\r");
  assert.match(segments[0], /\|ACK\^A03\^ACK\|MEDFLOW-ACK-0042\|T\|2\.5\.1$/);
  assert.equal(segments[1], "MSA|AA|SYNTH-MSG-0042");
  assert.throws(() => buildHl7ApplicationAck({
    originalMessageControlId: candidate.sourceEventId,
    responseMessageControlId: "MEDFLOW-ACK-0042",
    acknowledgementCode: "CA"
  }), /must be AA, AE or AR/);
});

test("FHIR R4 Encounter maps only finished inpatient encounters and preserves opaque meta.versionId", async () => {
  const candidate = await normalizeFhirR4Encounter(fhirFixture, {
    profile,
    ...fhirResolvers()
  });
  assert.equal(candidate.kind, "encounter_discharge_candidate");
  assert.equal(candidate.protocol, "fhir-r4");
  assert.equal(candidate.sourceVersionToken, "opaque-v42-a");
  assert.equal(candidate.sourceVersionSequence, null);
  assert.equal(candidate.aggregateId, AGGREGATE_ID);
  assert.equal(candidate.locationId, LOCATION_ID);
  assert.equal(candidate.occurredAt, "2026-12-22T08:58:00-06:00");
  assert.equal(fhirWeakEtag(candidate.sourceVersionToken), 'W/"opaque-v42-a"');
  assert.equal(JSON.stringify(candidate).includes("pat-synth-0042"), false);
});

test("FHIR R4 does not infer discharge from in-progress or outpatient Encounter", async () => {
  const inProgress = structuredClone(fhirFixture);
  inProgress.status = "in-progress";
  assert.deepEqual(await normalizeFhirR4Encounter(inProgress, {
    profile,
    ...fhirResolvers()
  }), {
    kind: "not_discharge",
    partnerId: "synthetic-his",
    protocol: "fhir-r4",
    resourceType: "Encounter",
    reason: "status_not_finished"
  });

  const outpatient = structuredClone(fhirFixture);
  outpatient.class.code = "AMB";
  await assert.rejects(
    () => normalizeFhirR4Encounter(outpatient, { profile, ...fhirResolvers() }),
    /not an approved inpatient class/
  );
});

test("FHIR R4 rejects missing version lineage, missing discharge time and invalid resource identity", async () => {
  const noVersion = structuredClone(fhirFixture);
  delete noVersion.meta.versionId;
  await assert.rejects(
    () => normalizeFhirR4Encounter(noVersion, { profile, ...fhirResolvers() }),
    /opaque meta.versionId/
  );
  const noEnd = structuredClone(fhirFixture);
  delete noEnd.period.end;
  await assert.rejects(
    () => normalizeFhirR4Encounter(noEnd, { profile, ...fhirResolvers() }),
    /Encounter.period.end/
  );
  const wrongResource = structuredClone(fhirFixture);
  wrongResource.resourceType = "Patient";
  await assert.rejects(
    () => normalizeFhirR4Encounter(wrongResource, { profile, ...fhirResolvers() }),
    /Encounter with id/
  );
  assert.throws(() => fhirWeakEtag('bad"version'), /opaque, bounded token/);
});

test("partner adapters produce CloudEvents v2 with opaque protected payload refs and MEDFLOW aggregate versions", async () => {
  const hl7Candidate = await normalizeHl7AdtA03(hl7Fixture, { profile, ...hl7Resolvers() });
  const event = buildPartnerCloudEvent(hl7Candidate, TRUSTED_CONTEXT);
  assert.equal(validateEvent(event), true, JSON.stringify(validateEvent.errors));
  assert.equal(event.source, "urn:medflow:partner:synthetic-his");
  assert.match(event.id, /^[a-f0-9]{64}$/);
  assert.equal(event.type, "com.medflow.patient-administration.encounter-discharge-candidate-received.v1");
  assert.equal(event.aggregateversion, 7);
  assert.notEqual(event.aggregateversion, hl7Candidate.sourceVersionSequence);
  assert.equal(event.data.payload_ref, TRUSTED_CONTEXT.payloadRef);
  assert.equal(event.data.sha256, hl7Candidate.payloadDigest);
  const envelope = JSON.stringify(event);
  for (const sensitiveFixtureValue of ["PAT-00042", "ENC-00042", "Paciente", "SYNTH-MSG-0042"]) {
    assert.equal(envelope.includes(sensitiveFixtureValue), false);
  }
});

test("same partner message identity is stable while payload mutation remains detectable", async () => {
  const first = await normalizeHl7AdtA03(hl7Fixture, { profile, ...hl7Resolvers() });
  const replay = await normalizeHl7AdtA03(hl7Fixture, { profile, ...hl7Resolvers() });
  const changedPayload = await normalizeHl7AdtA03(
    hl7Fixture.replace("Paciente^Prueba", "Paciente^Modificado"),
    { profile, ...hl7Resolvers() }
  );
  const firstEvent = buildPartnerCloudEvent(first, TRUSTED_CONTEXT);
  const replayEvent = buildPartnerCloudEvent(replay, TRUSTED_CONTEXT);
  const changedEvent = buildPartnerCloudEvent(changedPayload, TRUSTED_CONTEXT);
  assert.equal(firstEvent.source, replayEvent.source);
  assert.equal(firstEvent.id, replayEvent.id);
  assert.equal(firstEvent.data.sha256, replayEvent.data.sha256);
  assert.equal(firstEvent.id, changedEvent.id);
  assert.notEqual(firstEvent.data.sha256, changedEvent.data.sha256);
  // The durable integration.inbox_messages key (consumer, source, id) will suppress
  // the identical redelivery and reject this same-ID/different-digest collision.
});

test("partner event builder rejects untrusted authority context, unknown payload refs and non-resolved versions", async () => {
  const candidate = await normalizeHl7AdtA03(hl7Fixture, { profile, ...hl7Resolvers() });
  assert.throws(() => buildPartnerCloudEvent(candidate, {
    ...TRUSTED_CONTEXT,
    tenantId: "tenant-from-message"
  }), /Trusted tenant id/);
  assert.throws(() => buildPartnerCloudEvent(candidate, {
    ...TRUSTED_CONTEXT,
    payloadRef: "https://attacker.example/payload"
  }), /protected payload-storage port/);
  assert.throws(() => buildPartnerCloudEvent(candidate, {
    ...TRUSTED_CONTEXT,
    aggregateVersion: Number.NaN
  }), /durable MEDFLOW source crosswalk/);
});

test("reconciliation reports a consistent projection without mutation", async () => {
  const source = await normalizeFhirR4Encounter(fhirFixture, { profile, ...fhirResolvers() });
  const before = structuredClone(source);
  const result = reconcileEncounterProjection(profile, source, {
    partnerId: profile.partnerId,
    sourceVersionToken: source.sourceVersionToken,
    status: source.status,
    locationId: source.locationId
  });
  assert.equal(result.status, "consistent");
  assert.equal(result.automaticWritePerformed, false);
  assert.deepEqual(source, before);
});

test("reconciliation identifies a changed opaque version without attempting to order it", async () => {
  const source = await normalizeFhirR4Encounter(fhirFixture, { profile, ...fhirResolvers() });
  const result = reconcileEncounterProjection(profile, source, {
    partnerId: profile.partnerId,
    sourceVersionToken: "opaque-v41-z",
    status: "finished",
    locationId: source.locationId
  });
  assert.equal(result.status, "source_version_mismatch");
  assert.equal(result.versionOrderingInferred, false);
  assert.equal(result.automaticWritePerformed, false);
});

test("reconciliation quarantines same-version content divergence and flags missing projections", async () => {
  const source = await normalizeFhirR4Encounter(fhirFixture, { profile, ...fhirResolvers() });
  const divergent = reconcileEncounterProjection(profile, source, {
    partnerId: profile.partnerId,
    sourceVersionToken: source.sourceVersionToken,
    status: "in-progress",
    locationId: "66666666-6666-4666-8666-666666666666"
  });
  assert.equal(divergent.status, "same_version_divergence");
  assert.deepEqual(divergent.discrepancyCodes.sort(), [
    "LOCATION_DIFFERS_AT_SAME_SOURCE_VERSION",
    "STATUS_DIFFERS_AT_SAME_SOURCE_VERSION"
  ]);
  assert.equal(divergent.disposition, "quarantine_for_operator_review");
  assert.equal(divergent.automaticWritePerformed, false);

  const missing = reconcileEncounterProjection(profile, source, null);
  assert.equal(missing.status, "projection_missing");
  assert.equal(missing.automaticWritePerformed, false);
});

test("reconciliation fails closed when the projection claims a different authoritative partner", async () => {
  const source = await normalizeFhirR4Encounter(fhirFixture, { profile, ...fhirResolvers() });
  const result = reconcileEncounterProjection(profile, source, {
    partnerId: "other-his",
    sourceVersionToken: source.sourceVersionToken,
    status: source.status,
    locationId: source.locationId
  });
  assert.equal(result.status, "authority_mismatch");
  assert.equal(result.automaticWritePerformed, false);
});
