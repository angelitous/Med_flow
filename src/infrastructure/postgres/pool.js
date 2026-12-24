import { Pool } from "pg";

function boundedInteger(value, fallback, minimum, maximum, name) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new TypeError(name + " must be an integer between " + minimum + " and " + maximum);
  }
  return parsed;
}

function buildPool(connectionString, env, applicationName) {
  if (!connectionString) throw new Error("A dedicated MEDFLOW database URL is required");
  const pool = new Pool({
    connectionString,
    max: boundedInteger(env.MEDFLOW_DB_POOL_MAX, 10, 1, 20, "MEDFLOW_DB_POOL_MAX"),
    connectionTimeoutMillis: boundedInteger(env.MEDFLOW_DB_CONNECT_TIMEOUT_MS, 3000, 250, 30000, "MEDFLOW_DB_CONNECT_TIMEOUT_MS"),
    idleTimeoutMillis: boundedInteger(env.MEDFLOW_DB_IDLE_TIMEOUT_MS, 30000, 1000, 120000, "MEDFLOW_DB_IDLE_TIMEOUT_MS"),
    statement_timeout: boundedInteger(env.MEDFLOW_DB_STATEMENT_TIMEOUT_MS, 10000, 250, 120000, "MEDFLOW_DB_STATEMENT_TIMEOUT_MS"),
    application_name: applicationName
  });
  pool.on("error", () => {
    process.stderr.write("MEDFLOW " + applicationName + " PostgreSQL pool reported an idle-client error.\n");
  });
  return pool;
}

export function createPostgresPool(env = process.env, { applicationName = "medflow-core" } = {}) {
  return buildPool(env.MEDFLOW_DATABASE_URL, env, applicationName);
}

export function createOutboxRelayPool(env = process.env) {
  return buildPool(env.MEDFLOW_RELAY_DATABASE_URL, env, "medflow-outbox-relay");
}

export function createInboxConsumerPool(env = process.env) {
  return buildPool(env.MEDFLOW_CONSUMER_DATABASE_URL, env, "medflow-inbox-consumer");
}

export function createSyntheticDemoPool(env = process.env) {
  return buildPool(env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL, env, "medflow-synthetic-demo");
}
