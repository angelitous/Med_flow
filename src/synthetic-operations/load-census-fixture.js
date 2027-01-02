import { createHash } from "node:crypto";

const UUID_NAMESPACE = Buffer.from("6ba7b8109dad11d180b400c04fd430c8", "hex");

export function deterministicFixtureUuid(name) {
  if (typeof name !== "string" || name.length < 1 || name.length > 240) {
    throw new TypeError("A bounded deterministic fixture identifier is required.");
  }
  const digest = createHash("sha1").update(UUID_NAMESPACE).update(name, "utf8").digest();
  const bytes = Buffer.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" +
    hex.slice(16, 20) + "-" + hex.slice(20, 32);
}

function compareText(left, right) {
  return String(left).localeCompare(String(right), "en");
}

export function buildActiveCensusFixturePlan(profiles, beds) {
  if (!Array.isArray(profiles) || profiles.length === 0 || !Array.isArray(beds)) {
    throw new TypeError("Hospital profiles and bed inventory are required to build the load fixture.");
  }
  const uniqueBeds = new Set();
  for (const bed of beds) {
    if (!bed || typeof bed.bed_id !== "string" || typeof bed.hospital_id !== "string" ||
        typeof bed.service_id !== "string" || typeof bed.bed_code !== "string") {
      throw new TypeError("Every synthetic bed must expose its database identifiers and code.");
    }
    if (uniqueBeds.has(bed.bed_id)) throw new Error("Duplicate synthetic bed ID in load fixture input.");
    uniqueBeds.add(bed.bed_id);
  }

  const plan = [];
  const summary = [];
  for (const profile of profiles) {
    const capacity = profile?.capacity?.censableBeds;
    const occupancy = profile?.initialOccupancy;
    if (!Number.isSafeInteger(capacity) || capacity < 1 ||
        typeof occupancy !== "number" || !Number.isFinite(occupancy) || occupancy < 0 || occupancy > 1 ||
        typeof profile.id !== "string" || typeof profile.providerCode !== "string") {
      throw new TypeError("A hospital profile has invalid census capacity or occupancy assumptions.");
    }
    const hospitalBeds = beds.filter(bed => bed.hospital_id === profile.id);
    if (hospitalBeds.length !== capacity) {
      throw new Error("Synthetic bed inventory does not match the modeled capacity for " + profile.providerCode +
        ": expected " + capacity + ", found " + hospitalBeds.length + ".");
    }
    const target = Math.round(capacity * occupancy);
    const byService = new Map();
    for (const bed of hospitalBeds) {
      if (!byService.has(bed.service_id)) byService.set(bed.service_id, []);
      byService.get(bed.service_id).push(bed);
    }
    const groups = [...byService.entries()].map(([serviceId, rows]) => {
      const exact = target * rows.length / capacity;
      return { serviceId, rows: rows.sort((a, b) =>
        compareText(a.bed_code, b.bed_code) || compareText(a.bed_id, b.bed_id)),
        count: Math.floor(exact), remainder: exact - Math.floor(exact) };
    });
    let unallocated = target - groups.reduce((total, group) => total + group.count, 0);
    groups.sort((a, b) => b.remainder - a.remainder || compareText(a.serviceId, b.serviceId));
    for (let index = 0; index < groups.length && unallocated > 0; index++, unallocated--) {
      groups[index].count += 1;
    }
    if (unallocated !== 0) throw new Error("Could not allocate the synthetic occupied-bed target.");

    const selected = groups.flatMap(group => group.rows.slice(0, group.count))
      .sort((a, b) => compareText(a.service_id, b.service_id) ||
        compareText(a.bed_code, b.bed_code) || compareText(a.bed_id, b.bed_id));
    if (selected.length !== target) {
      throw new Error("Synthetic census allocation does not match its target for " + profile.providerCode + ".");
    }
    selected.forEach((bed, offset) => {
      const sequence = offset + 1;
      const patientReference = "LOAD-CENSUS-" + profile.providerCode + "-" + String(sequence).padStart(4, "0");
      const patientId = deterministicFixtureUuid("patient:" + patientReference);
      const encounterId = deterministicFixtureUuid("encounter:" + patientReference);
      plan.push(Object.freeze({
        hospitalId: profile.id,
        providerCode: profile.providerCode,
        serviceId: bed.service_id,
        bedId: bed.bed_id,
        bedCode: bed.bed_code,
        sequence,
        patientReference,
        patientId,
        encounterId,
        assignmentId: deterministicFixtureUuid("assignment:" + patientReference),
        patientEventId: deterministicFixtureUuid("event:patient-registered:" + patientReference),
        encounterEventId: deterministicFixtureUuid("event:encounter-admitted:" + patientReference),
        ageYears: 18 + ((sequence * 17) % 73),
        sexAtRegistration: sequence % 2 === 0 ? "F" : "M",
        triageAcuity: 1 + (sequence % 5)
      }));
    });
    summary.push(Object.freeze({
      hospitalId: profile.id,
      providerCode: profile.providerCode,
      capacityBeds: capacity,
      occupancyAssumption: occupancy,
      targetActiveEncounters: target
    }));
  }

  return Object.freeze({
    classification: "SYNTHETIC_ONLY",
    fixtureVersion: "medflow.load-census.v1",
    totalActiveEncounters: plan.length,
    hospitals: Object.freeze(summary),
    encounters: Object.freeze(plan)
  });
}
