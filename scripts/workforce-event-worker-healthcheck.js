import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import {
  createOutboxRelayPool,
  createInboxConsumerPool
} from "../src/infrastructure/postgres/pool.js";

await loadFileSecrets(process.env);
const relay = createOutboxRelayPool(process.env);
const consumer = createInboxConsumerPool(process.env);

async function checkAsRole(pool, role, statements) {
  let client;
  let inTransaction = false;
  try {
    client = await pool.connect();
    await client.query("BEGIN");
    inTransaction = true;
    await client.query("SET LOCAL ROLE " + role);
    for (const statement of statements) await client.query(statement);
    await client.query("COMMIT");
    inTransaction = false;
    return true;
  } catch {
    if (client && inTransaction) await client.query("ROLLBACK").catch(() => {});
    return false;
  } finally {
    client?.release();
  }
}

const relayHealthy = await checkAsRole(relay, "medflow_relay", [
  "SELECT 1 FROM integration.outbox_events LIMIT 0"
]);
const consumerHealthy = await checkAsRole(consumer, "medflow_consumer", [
  "SELECT 1 FROM integration.inbox_messages LIMIT 0",
  "SELECT 1 FROM integration.consumer_aggregate_positions LIMIT 0",
  "SELECT 1 FROM workforce.assignment_event_projection LIMIT 0"
]);
await Promise.all([relay.end(), consumer.end()]);
if (!relayHealthy || !consumerHealthy) process.exitCode = 1;
