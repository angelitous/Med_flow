import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SyntheticIdentityProvider } from "../../simulation/core/identity.js";
import { InMemoryTransactionalModel } from "../../simulation/core/transaction-model.js";
import { sha256Canonical } from "../../src/integration/domain-events.js";

let Ajv2020;
let addFormats;
try {
  ({ default: Ajv2020 } = await import("ajv/dist/2020.js"));
  ({ default: addFormats } = await import("ajv-formats"));
} catch (error) {
  if (process.env.CI === "true") throw error;
}

test("simulation event validates against the repository MEDFLOW v2 Draft 2020-12 schema", { skip: !Ajv2020 || !addFormats }, async () => {
  const schema = JSON.parse(await readFile(new URL("../../contracts/v2/event-envelope.schema.json", import.meta.url), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);

  const idp = new SyntheticIdentityProvider({ identities: [
    { id: "synthetic-clinician", status: "active", tenantIds: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"], facilitiesByTenant: { "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa": ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"] }, permissions: ["patient:write"], purposes: ["treatment"] }
  ] });
  const session = idp.issueSession("synthetic-clinician", { now: 10_000, ttlMs: 60_000 });
  const principal = idp.authenticate(session.token, { now: 10_001 }).principal;
  const store = new InMemoryTransactionalModel({
    authorizeCommand: context => idp.authorize(context.principal, context)
  });
  const now = "2026-12-16T23:00:00.000Z";
  const result = store.executeCommand({
    commandId: "synthetic-command-1",
    commandType: "encounter.create",
    idempotencyKey: "synthetic-idem-0001",
    tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    facilityId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    aggregateType: "encounter",
    aggregateId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    expectedVersion: 0,
    eventType: "com.medflow.encounter.created.v1",
    payload: { state: "registered" },
    actor: "attacker-controlled-actor-field",
    principal,
    authorizationNow: 10_001,
    now
  });
  const event = store.outbox.get(result.eventId).event;
  assert.equal(validate(event), true, JSON.stringify(validate.errors));
  assert.equal(event.actorid, sha256Canonical({ issuer: principal.issuer, subject: principal.actorId }), "event actor is a one-way hash derived from the trusted principal, never from the supplied actor field");
  assert.notEqual(event.actorid, "attacker-controlled-actor-field");

  const corrupted = structuredClone(event);
  corrupted.data.sha256 = "not-a-hash";
  assert.equal(validate(corrupted), false, "invalid payload hash must be rejected by the contract schema");

  const extraField = { ...event, patientName: "synthetic only" };
  assert.equal(validate(extraField), false, "additional properties must be rejected");
});
