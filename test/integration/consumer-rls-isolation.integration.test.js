import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createInboxConsumerPool } from "../../src/infrastructure/postgres/pool.js";
import { WORKFORCE_PROJECTION_CONSUMER_ID } from "../../src/workforce/event-consumer.js";

const adminUrl = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL;
const consumerUrl = process.env.MEDFLOW_CONSUMER_DATABASE_URL;

test("durable consumer inbox and aggregate positions enforce tenant and facility RLS isolation", {
  skip: !adminUrl || !consumerUrl
    ? "requires disposable PostgreSQL admin and consumer URLs"
    : false
}, async () => {
  const admin = new Pool({
    connectionString: adminUrl,
    max: 2,
    application_name: "medflow-consumer-isolation-admin-test"
  });
  const consumer = createInboxConsumerPool({
    ...process.env,
    MEDFLOW_CONSUMER_DATABASE_URL: consumerUrl
  });
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const facilityA = randomUUID();
  const facilityB = randomUUID();
  const facilityC = randomUUID();
  const consumerId = WORKFORCE_PROJECTION_CONSUMER_ID;
  const scopes = [
    { tenantId: tenantA, facilityId: facilityA, code: "A" },
    { tenantId: tenantA, facilityId: facilityB, code: "B" },
    { tenantId: tenantB, facilityId: facilityC, code: "C" }
  ];
  const fixtures = [];

  try {
    for (const [index, scope] of scopes.entries()) {
      if (!fixtures.some(item => item.tenantId === scope.tenantId)) {
        await admin.query(
          "INSERT INTO organization.tenants (id, code, name) VALUES ($1, $2, $3)",
          [scope.tenantId, "consumer-isolation-" + suffix + "-" + scope.code, "Synthetic consumer isolation tenant " + scope.code]
        );
      }
      await admin.query(
        "INSERT INTO organization.facilities (tenant_id, id, code, name) VALUES ($1, $2, $3, $4)",
        [scope.tenantId, scope.facilityId, "isolation-" + suffix + "-" + scope.code, "Synthetic isolation facility " + scope.code]
      );

      const aggregateId = randomUUID();
      const eventId = randomUUID();
      const source = "urn:medflow:test:consumer-isolation";
      await admin.query(
        "INSERT INTO integration.inbox_messages (" +
          "consumer_id, source, event_id, tenant_id, facility_id, aggregate_type, aggregate_id, " +
          "aggregate_version, event_sha256, status" +
        ") VALUES ($1, $2, $3, $4, $5, 'workforce_assignment', $6, 1, $7, 'processed')",
        [consumerId, source, eventId, scope.tenantId, scope.facilityId, aggregateId, "a".repeat(64)]
      );
      await admin.query(
        "INSERT INTO integration.consumer_aggregate_positions (" +
          "consumer_id, tenant_id, facility_id, aggregate_type, aggregate_id, aggregate_version" +
        ") VALUES ($1, $2, $3, 'workforce_assignment', $4, 1)",
        [consumerId, scope.tenantId, scope.facilityId, aggregateId]
      );
      fixtures.push({ ...scope, aggregateId, eventId, source, index });
    }

    async function readUnderScope(scope) {
      const client = await consumer.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE medflow_consumer");
        await client.query(
          "SELECT set_config('medflow.tenant_id', $1, true), " +
            "set_config('medflow.facility_id', $2, true), " +
            "set_config('medflow.purpose_code', 'operations', true), " +
            "set_config('medflow.consumer_id', $3, true)",
          [scope.tenantId, scope.facilityId, consumerId]
        );
        const inbox = await client.query(
          "SELECT tenant_id, facility_id FROM integration.inbox_messages WHERE consumer_id = $1 ORDER BY facility_id",
          [consumerId]
        );
        const positions = await client.query(
          "SELECT tenant_id, facility_id FROM integration.consumer_aggregate_positions WHERE consumer_id = $1 ORDER BY facility_id",
          [consumerId]
        );
        await client.query("COMMIT");
        return { inbox: inbox.rows, positions: positions.rows };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    }

    for (const fixture of fixtures) {
      const visible = await readUnderScope(fixture);
      const expected = [{ tenant_id: fixture.tenantId, facility_id: fixture.facilityId }];
      assert.deepEqual(visible.inbox, expected, "inbox must expose only the active tenant/facility scope");
      assert.deepEqual(visible.positions, expected, "aggregate positions must expose only the active tenant/facility scope");
    }

    async function assertOutOfScopeInsertDenied(scope, target, table) {
      const client = await consumer.connect();
      const eventId = randomUUID();
      const aggregateId = randomUUID();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL ROLE medflow_consumer");
        await client.query(
          "SELECT set_config('medflow.tenant_id', $1, true), " +
            "set_config('medflow.facility_id', $2, true), " +
            "set_config('medflow.purpose_code', 'operations', true), " +
            "set_config('medflow.consumer_id', $3, true)",
          [scope.tenantId, scope.facilityId, consumerId]
        );

        if (table === "inbox") {
          await assert.rejects(
            client.query(
              "INSERT INTO integration.inbox_messages (" +
                "consumer_id, source, event_id, tenant_id, facility_id, aggregate_type, aggregate_id, " +
                "aggregate_version, event_sha256, status" +
              ") VALUES ($1, 'urn:medflow:test:out-of-scope', $2, $3, $4, 'workforce_assignment', $5, 1, $6, 'processed')",
              [consumerId, eventId, target.tenantId, target.facilityId, aggregateId, "b".repeat(64)]
            ),
            error => error.code === "42501"
          );
        } else {
          await assert.rejects(
            client.query(
              "INSERT INTO integration.consumer_aggregate_positions (" +
                "consumer_id, tenant_id, facility_id, aggregate_type, aggregate_id, aggregate_version" +
              ") VALUES ($1, $2, $3, 'workforce_assignment', $4, 1)",
              [consumerId, target.tenantId, target.facilityId, aggregateId]
            ),
            error => error.code === "42501"
          );
        }
      } finally {
        await client.query("ROLLBACK").catch(() => {});
        client.release();
      }
    }

    await assertOutOfScopeInsertDenied(fixtures[0], fixtures[1], "inbox");
    await assertOutOfScopeInsertDenied(fixtures[0], fixtures[2], "positions");
  } finally {
    await admin.query(
      "DELETE FROM integration.inbox_messages WHERE consumer_id = $1 AND tenant_id = ANY($2::uuid[])",
      [consumerId, [tenantA, tenantB]]
    ).catch(() => {});
    await admin.query(
      "DELETE FROM integration.consumer_aggregate_positions WHERE consumer_id = $1 AND tenant_id = ANY($2::uuid[])",
      [consumerId, [tenantA, tenantB]]
    ).catch(() => {});
    await admin.query("DELETE FROM organization.facilities WHERE tenant_id = ANY($1::uuid[])", [[tenantA, tenantB]]).catch(() => {});
    await admin.query("DELETE FROM organization.tenants WHERE id = ANY($1::uuid[])", [[tenantA, tenantB]]).catch(() => {});
    await consumer.end();
    await admin.end();
  }
});
