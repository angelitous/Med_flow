import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import {
  createOutboxRelayPool,
  createInboxConsumerPool
} from "../src/infrastructure/postgres/pool.js";

await loadFileSecrets(process.env);
const relay = createOutboxRelayPool(process.env);
const consumer = createInboxConsumerPool(process.env);
let healthy = true;
try {
  await relay.query("SELECT 1 FROM integration.outbox_events LIMIT 0");
  await consumer.query("SELECT 1 FROM integration.inbox_messages LIMIT 0");
  await consumer.query("SELECT 1 FROM integration.consumer_aggregate_positions LIMIT 0");
  await consumer.query("SELECT 1 FROM workforce.assignment_event_projection LIMIT 0");
} catch {
  healthy = false;
} finally {
  await Promise.all([relay.end(), consumer.end()]);
}
if (!healthy) process.exitCode = 1;
