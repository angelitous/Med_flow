import { createHash } from "node:crypto";

const EVENT_TYPES = new Set(["DISCHARGE_CONFIRMED", "BED_AVAILABLE_READBACK"]);
const ALLOWED_FIELDS = new Set([
  "tenantId", "facilityId", "sourceSystemId", "eventId", "aggregateId",
  "aggregateVersion", "type", "occurredAt", "patientRef", "encounterRef", "bedRef"
]);

function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + stable(value[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function digest(value) {
  return createHash("sha256").update(stable(value)).digest("hex");
}

function fail(status, code) {
  return { status, code, accepted: false };
}

export class BedTurnoverSimulation {
  constructor({ tenantId = "SYNTH-TENANT-01", facilityId = "SYNTH-FACILITY-01", sourceSystemId = "SYNTH-HIS-ADT", maxPending = 100 } = {}) {
    this.tenantId = tenantId;
    this.facilityId = facilityId;
    this.sourceSystemId = sourceSystemId;
    this.maxPending = maxPending;
    this.events = new Map();
    this.revisions = new Map();
    this.positions = new Map();
    this.cases = new Map();
    this.pending = new Map();
    this.commands = new Map();
    this.metrics = { accepted: 0, duplicates: 0, stale: 0, deferred: 0, quarantined: 0, rejected: 0, commands: 0 };
  }

  ingest(event) {
    if (!event || typeof event !== "object" || Array.isArray(event)) return this.#reject("INVALID_EVENT");
    if (Object.keys(event).some(key => !ALLOWED_FIELDS.has(key))) return this.#reject("UNSUPPORTED_EVENT_FIELDS");
    if (event.tenantId !== this.tenantId || event.facilityId !== this.facilityId) return this.#reject("SCOPE_MISMATCH");
    if (event.sourceSystemId !== this.sourceSystemId) return this.#reject("SOURCE_AUTHORITY_DENIED");
    if (!EVENT_TYPES.has(event.type)) return this.#reject("UNSUPPORTED_EVENT_TYPE");
    if (!/^SYNTH-[A-Z0-9-]{3,80}$/.test(event.aggregateId || "") ||
        !/^SYNTH-[A-Z0-9-]{3,80}$/.test(event.patientRef || "") ||
        !/^SYNTH-[A-Z0-9-]{3,80}$/.test(event.encounterRef || "") ||
        !/^SYNTH-[A-Z0-9-]{3,80}$/.test(event.bedRef || "")) return this.#reject("INVALID_SYNTHETIC_REFERENCE");
    if (typeof event.eventId !== "string" || !/^SYNTH-EVT-[A-Z0-9-]{3,80}$/.test(event.eventId) ||
        !Number.isInteger(event.aggregateVersion) || event.aggregateVersion < 1 ||
        !Number.isFinite(Date.parse(event.occurredAt))) return this.#reject("INVALID_EVENT_METADATA");

    const hash = digest(event);
    const previous = this.events.get(event.eventId);
    if (previous) {
      if (previous !== hash) {
        this.metrics.quarantined++;
        return fail("quarantined", "EVENT_ID_PAYLOAD_CONFLICT");
      }
      this.metrics.duplicates++;
      return { status: "duplicate_suppressed", accepted: true, effectApplied: false };
    }

    const position = this.positions.get(event.aggregateId) || 0;
    if (event.aggregateVersion <= position) {
      this.events.set(event.eventId, hash);
      this.metrics.stale++;
      return fail("stale_rejected", "STALE_SOURCE_REVISION");
    }

    const revisionKey = event.aggregateId + ":" + event.aggregateVersion;
    const knownRevision = this.revisions.get(revisionKey);
    if (knownRevision) {
      this.events.set(event.eventId, hash);
      this.metrics.quarantined++;
      return fail("quarantined", "SOURCE_REVISION_CONFLICT");
    }
    if (event.aggregateVersion !== position + 1) {
      if (this.pending.size >= this.maxPending) return this.#reject("BACKPRESSURE_PENDING_QUEUE_FULL");
      this.pending.set(event.eventId, { event: structuredClone(event), hash });
      this.revisions.set(revisionKey, hash);
      this.events.set(event.eventId, hash);
      this.metrics.deferred++;
      return { status: "deferred_version_gap", accepted: true, effectApplied: false, expectedVersion: position + 1 };
    }

    const applied = this.#apply(event);
    if (applied.status === "processed") {
      this.revisions.set(revisionKey, hash);
      this.events.set(event.eventId, hash);
      this.positions.set(event.aggregateId, event.aggregateVersion);
      this.metrics.accepted++;
      this.#replay(event.aggregateId);
    }
    return applied;
  }

  acknowledgeCleaning({ caseId, actor, evidenceRef, completedAt, idempotencyKey, expectedVersion }) {
    if (!actor || actor.purpose !== "operations" || actor.role !== "housekeeping" || actor.authorized !== true) {
      return fail("rejected", "ACTOR_AUTHORIZATION_DENIED");
    }
    if (!/^SYNTH-EVIDENCE-[A-Z0-9-]{3,80}$/.test(evidenceRef || "") || !Number.isFinite(Date.parse(completedAt))) {
      return fail("rejected", "INVALID_CLEANING_EVIDENCE");
    }
    if (typeof idempotencyKey !== "string" || !/^SYNTH-CMD-[A-Z0-9-]{3,80}$/.test(idempotencyKey)) {
      return fail("rejected", "INVALID_IDEMPOTENCY_KEY");
    }
    const commandHash = digest({ caseId, evidenceRef, completedAt, actorId: actor.actorId });
    const replay = this.commands.get(idempotencyKey);
    if (replay) return replay.hash === commandHash
      ? { ...replay.result, status: "duplicate_command_suppressed" }
      : fail("rejected", "IDEMPOTENCY_PAYLOAD_CONFLICT");

    const record = this.cases.get(caseId);
    if (!record) return fail("rejected", "CASE_NOT_FOUND");
    if (record.version !== expectedVersion) return fail("stale_rejected", "CASE_VERSION_CONFLICT");
    if (!record.dischargeAt || Date.parse(completedAt) < Date.parse(record.dischargeAt)) {
      return fail("rejected", "CLEANING_PRECEDES_DISCHARGE");
    }
    if (record.cleaningEvidenceRef) return fail("rejected", "CLEANING_ALREADY_ATTESTED");

    record.cleaningEvidenceRef = evidenceRef;
    record.cleaningActor = actor.actorId;
    record.cleaningAt = completedAt;
    record.version++;
    record.status = record.bedAvailableAt ? "resolved" : "awaiting_bed_readback";
    this.metrics.commands++;
    const result = { status: "accepted", caseStatus: record.status, version: record.version };
    this.commands.set(idempotencyKey, { hash: commandHash, result });
    return result;
  }

  getCase(caseId) {
    const record = this.cases.get(caseId);
    return record ? structuredClone(record) : null;
  }

  summary() {
    const statuses = {};
    for (const record of this.cases.values()) statuses[record.status] = (statuses[record.status] || 0) + 1;
    return { cases: this.cases.size, pendingEvents: this.pending.size, statuses, metrics: { ...this.metrics } };
  }

  #apply(event) {
    const record = this.cases.get(event.aggregateId);
    if (event.type === "DISCHARGE_CONFIRMED") {
      if (record) return fail("quarantined", "DUPLICATE_DISCHARGE_FOR_AGGREGATE");
      this.cases.set(event.aggregateId, {
        caseId: event.aggregateId,
        tenantId: event.tenantId,
        facilityId: event.facilityId,
        patientRef: event.patientRef,
        encounterRef: event.encounterRef,
        bedRef: event.bedRef,
        sourceSystemId: event.sourceSystemId,
        sourceVersion: event.aggregateVersion,
        dischargeAt: event.occurredAt,
        cleaningEvidenceRef: null,
        cleaningActor: null,
        cleaningAt: null,
        bedAvailableAt: null,
        status: "awaiting_cleaning",
        version: 1
      });
      return { status: "processed", accepted: true, caseStatus: "awaiting_cleaning" };
    }
    if (!record) return fail("quarantined", "BED_READBACK_WITHOUT_DISCHARGE_CASE");
    if (Date.parse(event.occurredAt) < Date.parse(record.dischargeAt)) return fail("quarantined", "BED_READBACK_PRECEDES_DISCHARGE");
    if (record.bedAvailableAt) return fail("quarantined", "CONFLICTING_BED_READBACK");
    record.bedAvailableAt = event.occurredAt;
    record.sourceVersion = event.aggregateVersion;
    record.version++;
    record.status = record.cleaningEvidenceRef ? "resolved" : "awaiting_cleaning_evidence";
    return { status: "processed", accepted: true, caseStatus: record.status };
  }

  #replay(aggregateId) {
    let next = (this.positions.get(aggregateId) || 0) + 1;
    while (true) {
      const candidate = [...this.pending.entries()].find(([, value]) => value.event.aggregateId === aggregateId && value.event.aggregateVersion === next);
      if (!candidate) break;
      const [eventId, value] = candidate;
      const result = this.#apply(value.event);
      if (result.status !== "processed") {
        this.pending.delete(eventId);
        this.metrics.quarantined++;
        break;
      }
      this.pending.delete(eventId);
      this.positions.set(aggregateId, next);
      this.metrics.accepted++;
      next++;
    }
  }

  #reject(code) {
    this.metrics.rejected++;
    return fail("rejected", code);
  }
}