import { createHash } from "node:crypto";
import { sha256Canonical } from "../../src/integration/domain-events.js";

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const clone = value => structuredClone(value);
const scopedRecordKey = (tenantId, aggregateType, aggregateId) => `${tenantId}\u0000${aggregateType}\u0000${aggregateId}`;
const idempotencyScopeKey = (tenantId, actorId, commandType, key) => `${tenantId}\u0000${actorId}\u0000${commandType}\u0000${key}`;
const inboxKey = event => `${event.source}\u0000${event.id}`;

export class SimulationConflict extends Error {
  constructor(code, details = {}) {
    super(code);
    this.name = "SimulationConflict";
    this.code = code;
    this.details = details;
  }
}

/**
 * In-memory executable model for transaction/outbox/inbox behavior.
 * It deliberately does not emulate PostgreSQL isolation, WAL, fsync or crash recovery.
 */
export class InMemoryTransactionalModel {
  records = new Map();
  outbox = new Map();
  commandResults = new Map();
  commandIds = new Map();
  inbox = new Set();
  aggregateVersions = new Map();
  businessEffects = new Map();
  deadLetters = [];
  deliveryQueue = [];
  audit = [];

  constructor({ source = "urn:medflow:simulation:core", maxQueueDepth = 100, maxRetries = 3, authorizeCommand = () => false, authorizeEvent = () => false } = {}) {
    if (!Number.isInteger(maxQueueDepth) || maxQueueDepth < 1) throw new TypeError("maxQueueDepth must be positive");
    if (!Number.isInteger(maxRetries) || maxRetries < 0) throw new TypeError("maxRetries must be non-negative");
    this.source = source;
    this.maxQueueDepth = maxQueueDepth;
    this.maxRetries = maxRetries;
    if (typeof authorizeCommand !== "function" || typeof authorizeEvent !== "function") {
      throw new TypeError("authorization ports must be functions");
    }
    // These are server-side ports injected by the trusted composition root.
    // Neither a command nor an event can supply its own authorization boolean.
    this.authorizeCommand = authorizeCommand;
    this.authorizeEvent = authorizeEvent;
  }

  executeCommand({
    commandId,
    commandType,
    idempotencyKey,
    tenantId,
    facilityId,
    aggregateType,
    aggregateId,
    expectedVersion,
    eventType,
    payload,
    actor,
    principal,
    authorizationPurpose = "treatment",
    authorizationPermission = "patient:write",
    authorizationNow,
    now = "2026-01-01T00:00:00.000Z",
    failureAt = null
  }) {
    if (!Number.isFinite(authorizationNow)) throw new TypeError("authorizationNow must be a finite numeric clock value");
    const authorization = this.authorizeCommand({ principal, tenantId, facilityId, aggregateType, aggregateId, permission: authorizationPermission, purpose: authorizationPurpose, now: authorizationNow });
    if (authorization !== true && authorization?.allowed !== true) {
      throw new SimulationConflict("authorization_denied", { reason: authorization?.reason ?? "not_authorized" });
    }
    const actorId = principal?.actorId;
    const actorType = principal?.actorType ?? "user";
    if (typeof actorId !== "string" || !actorId || !["user", "service", "system"].includes(actorType)) {
      throw new SimulationConflict("trusted_actor_context_missing");
    }
    for (const [key, value] of Object.entries({ commandId, commandType, idempotencyKey, tenantId, facilityId, aggregateType, aggregateId, eventType })) {
      if (typeof value !== "string" || !value.trim()) throw new TypeError(`${key} is required`);
    }
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) throw new TypeError("expectedVersion must be a non-negative integer");
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new TypeError("payload must be an object");

    if (typeof idempotencyKey !== "string" || idempotencyKey.length < 8 || idempotencyKey.length > 128 || !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey)) {
      throw new TypeError("idempotencyKey must be 8-128 permitted characters");
    }
    const scopedIdempotencyKey = idempotencyScopeKey(tenantId, actorId, commandType, idempotencyKey);
    const requestHash = digest({ tenantId, actorId, commandType, facilityId, aggregateType, aggregateId, expectedVersion, eventType, payload });
    const previous = this.commandResults.get(scopedIdempotencyKey);
    if (previous) {
      if (previous.requestHash !== requestHash) throw new SimulationConflict("idempotency_payload_conflict", { idempotencyKey });
      return { ...clone(previous.result), replayed: true };
    }

    const commandOwner = this.commandIds.get(commandId);
    if (commandOwner && commandOwner.idempotencyScopeKey !== scopedIdempotencyKey) {
      throw new SimulationConflict("duplicate_command_id", { commandId });
    }

    const key = scopedRecordKey(tenantId, aggregateType, aggregateId);
    const current = this.records.get(key);
    if (current && current.facilityId !== facilityId) throw new SimulationConflict("facility_ownership_conflict");
    const actualVersion = current?.version ?? 0;
    if (actualVersion !== expectedVersion) {
      throw new SimulationConflict("stale_version", { expectedVersion, actualVersion });
    }

    const nextVersion = actualVersion + 1;
    const record = {
      tenantId, facilityId, aggregateType, aggregateId, version: nextVersion,
      value: { ...(current?.value ?? {}), ...clone(payload) }, updatedAt: now, updatedBy: actorId
    };
    const event = {
      specversion: "1.0", id: `${commandId}:event:${nextVersion}`, source: this.source,
      type: eventType, subject: `${aggregateType}/${aggregateId}`, time: now,
      datacontenttype: "application/json", dataschema: "urn:medflow:schema:event-payload:1.0.0",
      tenantid: tenantId, facilityid: facilityId,
      correlationid: commandId, causationid: null,
      aggregatetype: aggregateType, aggregateid: aggregateId, aggregateversion: nextVersion,
      actorid: sha256Canonical({ issuer: principal.issuer, subject: actorId }), actortype: actorType, classification: "operational", recordedat: now,
      data: { payload_ref: `sim://payload/${commandId}/${nextVersion}`, sha256: requestHash }
    };
    const result = { status: "committed", aggregateId, version: nextVersion, eventId: event.id, replayed: false };

    // A pre-commit crash must leave all modeled durable state unchanged.
    if (failureAt === "before_commit") return { status: "rolled_back", reason: "simulated_crash_before_commit" };

    // These writes represent one atomic database transaction in the model.
    this.records.set(key, record);
    this.outbox.set(event.id, { event, status: "pending", attempts: 0, publishedAt: null });
    this.commandResults.set(scopedIdempotencyKey, { requestHash, result: clone(result) });
    this.commandIds.set(commandId, { idempotencyScopeKey: scopedIdempotencyKey, requestHash });
    this.audit.push({ action: "aggregate_committed", aggregateId, tenantId, version: nextVersion, actor: actorId, at: now });

    // The process can die after commit but before the caller receives its ACK.
    if (failureAt === "after_commit_before_ack") return { ...result, status: "committed_ack_lost" };
    return result;
  }

  dispatch(eventId, { crashAfterPublish = false } = {}) {
    const item = this.outbox.get(eventId);
    if (!item) throw new SimulationConflict("outbox_event_not_found", { eventId });
    if (this.deliveryQueue.length >= this.maxQueueDepth) throw new SimulationConflict("delivery_queue_saturated");
    if (item.status === "published") return { status: "already_published" };

    // At-least-once: publish may succeed while the relay dies before marking the row.
    this.deliveryQueue.push(clone(item.event));
    item.attempts += 1;
    if (crashAfterPublish) return { status: "published_ack_lost", duplicatePossible: true };
    item.status = "published";
    item.publishedAt = "simulated";
    return { status: "published", attempts: item.attempts };
  }

  consume(event, { principal, fail = false, now = 0 } = {}) {
    const valid = event && event.specversion === "1.0" &&
      typeof event.id === "string" && event.id.length > 0 &&
      typeof event.source === "string" && event.source.length > 0 &&
      typeof event.type === "string" && /^com\.medflow(?:\.[a-z0-9-]+)+\.v[1-9][0-9]*$/.test(event.type) &&
      typeof event.subject === "string" && event.subject.length > 0 &&
      Number.isFinite(Date.parse(event.time)) && Number.isFinite(Date.parse(event.recordedat)) &&
      event.datacontenttype === "application/json" && typeof event.dataschema === "string" && event.dataschema.includes(":") &&
      typeof event.tenantid === "string" && event.tenantid.length > 0 &&
      (typeof event.facilityid === "string" || event.facilityid === null) &&
      typeof event.correlationid === "string" && event.correlationid.length > 0 &&
      (typeof event.causationid === "string" || event.causationid === null) &&
      typeof event.aggregatetype === "string" && typeof event.aggregateid === "string" &&
      Number.isInteger(event.aggregateversion) && event.aggregateversion > 0 &&
      typeof event.actorid === "string" && ["user", "service", "system"].includes(event.actortype) &&
      ["operational", "sensitive", "clinical", "restricted"].includes(event.classification) &&
      event.data && typeof event.data.payload_ref === "string" && /^[a-f0-9]{64}$/.test(event.data.sha256 ?? "");
    if (!valid) throw new SimulationConflict("invalid_event_envelope");

    const authorization = this.authorizeEvent({ principal, event, tenantId: event.tenantid, facilityId: event.facilityid, permission: "event:consume", purpose: "operations", now });
    if (authorization !== true && authorization?.allowed !== true) throw new SimulationConflict("event_authorization_denied", { reason: authorization?.reason ?? "not_authorized" });

    const key = inboxKey(event);
    if (this.inbox.has(key)) return { status: "duplicate_suppressed", effectApplied: false };
    if (fail) {
      const previous = this.outbox.get(event.id);
      const attempts = (previous?.consumerAttempts ?? 0) + 1;
      if (previous) previous.consumerAttempts = attempts;
      if (attempts > this.maxRetries) {
        this.deadLetters.push({ eventId: event.id, source: event.source, reason: "retry_budget_exhausted", attempts });
        return { status: "dead_lettered", effectApplied: false };
      }
      return { status: "retryable_failure", effectApplied: false, attempts };
    }

    const aggregateKey = scopedRecordKey(event.tenantid, event.aggregatetype, event.aggregateid);
    const lastVersion = this.aggregateVersions.get(aggregateKey) ?? 0;
    if (event.aggregateversion <= lastVersion) return { status: "stale_event_rejected", effectApplied: false, lastVersion };
    if (event.aggregateversion !== lastVersion + 1) return { status: "deferred_version_gap", effectApplied: false, lastVersion };

    // Inbox insert and business effect are one atomic operation in this model.
    this.inbox.add(key);
    this.aggregateVersions.set(aggregateKey, event.aggregateversion);
    this.businessEffects.set(key, (this.businessEffects.get(key) ?? 0) + 1);
    this.audit.push({ action: "event_consumed", eventId: event.id, tenantId: event.tenantid, aggregateVersion: event.aggregateversion });
    return { status: "processed", effectApplied: true };
  }

  takeNextDelivery() {
    return this.deliveryQueue.shift() ?? null;
  }

  snapshot() {
    return {
      records: [...this.records.values()].map(clone),
      outbox: [...this.outbox.values()].map(clone),
      commandResults: [...this.commandResults.entries()].map(([key, value]) => [key, clone(value)]),
      commandIds: [...this.commandIds.entries()].map(([key, value]) => [key, clone(value)]),
      inbox: [...this.inbox],
      effects: [...this.businessEffects.entries()],
      deadLetters: clone(this.deadLetters),
      audit: clone(this.audit)
    };
  }
}

export { digest as simulationDigest };
