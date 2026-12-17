import { Pool } from "pg";

function boundedInteger(value, fallback, minimum, maximum, name) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new TypeError(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return parsed;
}

export function createPostgresPool(env = process.env, { applicationName = "medflow-core" } = {}) {
  const connectionString = env.MEDFLOW_DATABASE_URL;
  if (!connectionString) {
    throw new Error("MEDFLOW_DATABASE_URL is required; do not use the migration-owner connection for runtime");
  }

  const pool = new Pool({
    connectionString,
    max: boundedInteger(env.MEDFLOW_DB_POOL_MAX, 10, 1, 20, "MEDFLOW_DB_POOL_MAX"),
    connectionTimeoutMillis: boundedInteger(env.MEDFLOW_DB_CONNECT_TIMEOUT_MS, 3000, 250, 30000, "MEDFLOW_DB_CONNECT_TIMEOUT_MS"),
    idleTimeoutMillis: boundedInteger(env.MEDFLOW_DB_IDLE_TIMEOUT_MS, 30000, 1000, 120000, "MEDFLOW_DB_IDLE_TIMEOUT_MS"),
    statement_timeout: boundedInteger(env.MEDFLOW_DB_STATEMENT_TIMEOUT_MS, 10000, 250, 120000, "MEDFLOW_DB_STATEMENT_TIMEOUT_MS"),
    application_name: applicationName
  });

  pool.on("error", () => {
    // Deliberately omit connection details and SQL parameters from logs.
    process.stderr.write("MEDFLOW PostgreSQL pool reported an idle-client error.\n");
  });

  return pool;
}
