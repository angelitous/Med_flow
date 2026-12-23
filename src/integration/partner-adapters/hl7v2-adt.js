import { createHash } from "node:crypto";
import { assertSyntheticPartnerProfile, assertUuid, assertIsoDateTime } from "./profile.js";

const MAX_MESSAGE_BYTES = 64 * 1024;
const CONTROL_ID = /^[A-Za-z0-9._:-]{1,199}$/;

function segmentFields(line, expectedName) {
  const fields = line.split("|");
  if (fields[0] !== expectedName) return null;
  return fields;
}

function parseHl7Timestamp(value, name) {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.\d{1,4})?([+-])(\d{2})(\d{2})$/.exec(value || "");
  if (!match) throw new TypeError(name + " must include seconds and an explicit HL7 timezone offset");
  const [, year, month, day, hour, minute, second, sign, offsetHour, offsetMinute] = match;
  const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}${sign}${offsetHour}:${offsetMinute}`;
  assertIsoDateTime(iso, name);
  return iso;
}

function parseCx(value, name) {
  const parts = String(value || "").split("^");
  const identifier = parts[0];
  const assigningAuthority = parts[3];
  if (!identifier || !assigningAuthority) {
    throw new TypeError(name + " must contain an identifier and assigning authority");
  }
  return { identifier, assigningAuthority };
}

function parsePl(value) {
  const parts = String(value || "").split("^");
  if (!parts[0] || !parts[1] || !parts[3]) {
    throw new TypeError("PV1-3 must identify a location and assigning authority");
  }
  return { pointOfCare: parts[0], room: parts[1], assigningAuthority: parts[3] };
}

function digest(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function invalidMessage(message) {
  const error = new TypeError(message);
  error.code = "INVALID_HL7_MESSAGE";
  error.status = 400;
  return error;
}

/**
 * Parses the deliberately narrow MEDFLOW synthetic partner profile:
 * HL7 v2.5.1 / ADT^A03 / original-mode test traffic / ZMF-1 sequence.
 * This function is not a general HL7 v2 parser and does not implement MLLP.
 */
export async function normalizeHl7AdtA03(message, {
  profile,
  resolveEncounter,
  resolveLocation
}) {
  assertSyntheticPartnerProfile(profile);
  if (!profile.hl7v2) throw new TypeError("The partner profile does not enable HL7 v2");
  if (typeof message !== "string" || Buffer.byteLength(message, "utf8") > MAX_MESSAGE_BYTES ||
      message.includes("\0") || message.includes("\n")) {
    throw invalidMessage("HL7 input must be a bounded CR-delimited message without NUL or LF characters");
  }
  if (typeof resolveEncounter !== "function" || typeof resolveLocation !== "function") {
    throw new TypeError("Trusted encounter and location crosswalk ports are required");
  }

  const lines = message.split("\r").filter(Boolean);
  if (lines.length < 5) throw invalidMessage("The HL7 message is incomplete");
  const msh = segmentFields(lines[0], "MSH");
  if (!msh || msh.length < 12 || msh[1] !== "^~\\&") throw invalidMessage("MSH must use the declared field and encoding separators");

  const messageType = (msh[8] || "").split("^").slice(0, 2).join("^");
  const identities = profile.hl7v2Identities;
  if (msh[2] !== identities.sendingApplication || msh[3] !== identities.sendingFacility ||
      msh[4] !== identities.receivingApplication || msh[5] !== identities.receivingFacility) {
    throw invalidMessage("MSH-3 through MSH-6 do not match the configured partner application/facility identities");
  }
  const messageControlId = msh[9] || "";
  if (messageType !== profile.hl7v2.messageType || !CONTROL_ID.test(messageControlId)) {
    throw invalidMessage("MSH-9 or MSH-10 does not match the partner profile");
  }
  if (msh[10] !== profile.hl7v2.processingId) throw invalidMessage("MSH-11 processing mode is not the synthetic test mode");
  if (msh[11] !== profile.hl7v2.version) throw invalidMessage("MSH-12 HL7 version is not supported by this profile");

  const segments = new Map();
  for (const line of lines.slice(1)) {
    const name = line.slice(0, 3);
    if (!/^[A-Z0-9]{3}$/.test(name)) throw invalidMessage("The message contains an invalid segment identifier");
    if (!segments.has(name)) segments.set(name, []);
    segments.get(name).push(line.split("|"));
  }

  const evn = segments.get("EVN")?.[0];
  const pid = segments.get("PID")?.[0];
  const pv1 = segments.get("PV1")?.[0];
  const sequence = segments.get(profile.hl7v2.sequenceExtension.segment)?.[0];
  if (!evn || !pid || !pv1 || !sequence) {
    throw invalidMessage("ADT^A03 requires EVN, PID, PV1 and the profile-specific source sequence extension");
  }
  if (evn[1] !== "A03") throw invalidMessage("EVN-1 does not match ADT^A03");
  if (pv1[2] !== "I") throw invalidMessage("This partner profile accepts inpatient encounters only");

  const occurredAt = parseHl7Timestamp(evn[2], "EVN-2");
  const patient = parseCx(pid[3], "PID-3");
  const visit = parseCx(pv1[19], "PV1-19");
  const location = parsePl(pv1[3]);
  const sourceSequence = Number(sequence[profile.hl7v2.sequenceExtension.field]);
  if (!Number.isSafeInteger(sourceSequence) || sourceSequence < 1) {
    throw invalidMessage("The profile-specific ZMF-1 source sequence must be a positive safe integer");
  }

  const encounter = await resolveEncounter({
    partnerId: profile.partnerId,
    patientIdentifier: patient.identifier,
    patientAssigningAuthority: patient.assigningAuthority,
    visitIdentifier: visit.identifier,
    visitAssigningAuthority: visit.assigningAuthority
  });
  const encounterId = assertUuid(encounter?.aggregateId, "Resolved encounter aggregate id");
  const bed = await resolveLocation({
    partnerId: profile.partnerId,
    pointOfCare: location.pointOfCare,
    room: location.room,
    assigningAuthority: location.assigningAuthority
  });
  const locationId = bed?.locationId == null ? null : assertUuid(bed.locationId, "Resolved location id");

  return Object.freeze({
    kind: "encounter_discharge_candidate",
    partnerId: profile.partnerId,
    protocol: "hl7v2",
    profileVersion: profile.profileVersion,
    sourceEventId: messageControlId,
    sourceVersionToken: String(sourceSequence),
    sourceVersionSequence: sourceSequence,
    aggregateId: encounterId,
    locationId,
    status: "finished",
    occurredAt,
    payloadDigest: digest(message)
  });
}

/**
 * Builds an original-mode application ACK. MSA-2 correlates to the inbound
 * MSH-10; the response MSH-10 is a new message identifier.
 */
export function buildHl7ApplicationAck({
  originalMessageControlId,
  responseMessageControlId,
  acknowledgementCode = "AA",
  senderApplication = "MEDFLOW",
  senderFacility = "MEDFLOW",
  receiverApplication = "SYNTH_HIS",
  receiverFacility = "SYNTH_FAC",
  timestamp = "20261222090000-0600"
}) {
  if (!CONTROL_ID.test(originalMessageControlId || "") || !CONTROL_ID.test(responseMessageControlId || "")) {
    throw new TypeError("Both inbound and response message control IDs are required");
  }
  if (!["AA", "AE", "AR"].includes(acknowledgementCode)) {
    throw new TypeError("Original-mode application acknowledgement must be AA, AE or AR");
  }
  parseHl7Timestamp(timestamp, "ACK MSH-7");
  for (const value of [senderApplication, senderFacility, receiverApplication, receiverFacility]) {
    if (typeof value !== "string" || !/^[A-Za-z0-9._-]{1,64}$/.test(value)) {
      throw new TypeError("ACK application and facility names must be bounded identifiers");
    }
  }
  return [
    `MSH|^~\\&|${senderApplication}|${senderFacility}|${receiverApplication}|${receiverFacility}|${timestamp}||ACK^A03^ACK|${responseMessageControlId}|T|2.5.1`,
    `MSA|${acknowledgementCode}|${originalMessageControlId}`,
    ""
  ].join("\r");
}
