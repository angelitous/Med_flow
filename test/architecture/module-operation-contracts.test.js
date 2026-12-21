import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({ allErrors: true, strict: true, validateFormats: true });
addFormats(ajv);

async function readJson(relativePath) {
  return JSON.parse(await readFile(new URL(relativePath, import.meta.url), "utf8"));
}
async function readText(repositoryPath) {
  return readFile(new URL("../../" + repositoryPath, import.meta.url), "utf8");
}
async function assertRepoFileExists(repositoryPath) {
  const info = await stat(new URL("../../" + repositoryPath, import.meta.url));
  assert.ok(info.isFile(), repositoryPath + " must exist");
}

test("Core API operation registry compiles and every route maps to a real module and permission", async () => {
  const schema = await readJson("../../contracts/architecture/v1/module-operation-contracts.schema.json");
  const registry = await readJson("../../docs/architecture/module-operation-contracts.v1.json");
  const moduleRegistry = await readJson("../../docs/architecture/module-boundary-registry.v1.json");
  const validate = ajv.compile(schema);
  assert.equal(validate(registry), true, JSON.stringify(validate.errors));

  const moduleMap = new Map(moduleRegistry.modules.map(item => [item.module_id, item]));
  const router = await readText(registry.source_router);
  const operationIds = new Set();
  const routes = new Set();

  for (const operation of registry.operations) {
    assert.equal(operationIds.has(operation.operation_id), false, "duplicate operation ID: " + operation.operation_id);
    operationIds.add(operation.operation_id);
    const routeKey = operation.method + " " + operation.path_template;
    assert.equal(routes.has(routeKey), false, "duplicate route contract: " + routeKey);
    routes.add(routeKey);

    const owner = moduleMap.get(operation.module_id);
    assert.ok(owner, operation.operation_id + " must have a module owner");
    assert.equal(owner.lifecycle_state, "partial",
      operation.operation_id + " cannot be exposed by a planned module");

    assert.ok(router.includes(operation.route_anchor),
      operation.operation_id + " route-to-permission mapping drifted from core-v1-router.js");
    assert.ok(operation.route_anchor.includes(operation.permission_code),
      operation.operation_id + " route anchor must name its server-resolved permission");
    if (operation.path_anchor) {
      assert.ok(router.includes(operation.path_anchor),
        operation.operation_id + " path matcher drifted from core-v1-router.js");
    }

    const requestSource = operation.request_validator_path
      ? await readText(operation.request_validator_path)
      : router;
    if (operation.request_validator_path) await assertRepoFileExists(operation.request_validator_path);
    if (operation.request_validator !== "none") {
      assert.ok(requestSource.includes(operation.request_validator),
        operation.operation_id + " validator must exist at its declared validation boundary");
    }
    for (const field of operation.request_fields) {
      assert.ok(requestSource.includes(field),
        operation.operation_id + " request field must be present at its declared validation boundary: " + field);
    }

    if (operation.repository_path) {
      await assertRepoFileExists(operation.repository_path);
      const source = await readText(operation.repository_path);
      if (operation.transaction_boundary === "authorized_postgres_transaction") {
        assert.ok(source.includes("withAuthorizedTransaction"),
          operation.operation_id + " must pass through the authorized transaction boundary");
      }
      if (operation.audit_mode === "same_transaction") {
        assert.ok(source.includes("INSERT INTO audit.access_events"),
          operation.operation_id + " must retain its transactional audit write");
      }
      if (operation.idempotency_header_required) {
        assert.ok(source.toLowerCase().includes("idempotency"),
          operation.operation_id + " repository must implement command idempotency");
        assert.ok(router.toLowerCase().includes("idempotency-key"),
          "Core API must forward the Idempotency-Key header");
      }
      if (operation.expected_version_field) {
        assert.ok(operation.request_fields.includes(operation.expected_version_field),
          operation.operation_id + " must declare its optimistic-concurrency field");
      }
      for (const eventType of operation.outbox_event_types) {
        assert.ok(source.includes(eventType),
          operation.operation_id + " declares an event not found in its owner repository: " + eventType);
      }
    } else {
      assert.equal(operation.transaction_boundary, "none");
      assert.equal(operation.audit_mode, "none");
      assert.equal(operation.idempotency_header_required, false);
    }
  }

  assert.ok(registry.operations.length >= 35,
    "the operation registry must cover the existing Core API, not a hand-picked subset");
});

test("CloudEvents catalogue matches the event producers and opaque-reference delivery policy", async () => {
  const registry = await readJson("../../docs/architecture/module-operation-contracts.v1.json");
  const eventIds = new Set();
  for (const event of registry.event_contracts) {
    const key = event.module_id + "|" + event.event_type;
    assert.equal(eventIds.has(key), false, "duplicate event contract: " + key);
    eventIds.add(key);
    await assertRepoFileExists(event.source_path);
    const source = await readText(event.source_path);
    assert.ok(source.includes(event.event_type), "event contract has no producer: " + event.event_type);
    assert.ok(source.includes("appendOutboxEvent"), event.module_id + " must append events to the durable outbox");
  }

  const eventRuntime = await readText("src/integration/domain-events.js");
  assert.ok(eventRuntime.includes('specversion: "1.0"'));
  assert.ok(eventRuntime.includes("payload_ref"));
  assert.ok(eventRuntime.includes('classification: "operational"'));
});
