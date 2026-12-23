import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";

await loadFileSecrets(process.env);

const here = dirname(fileURLToPath(import.meta.url));
const migrationDirectory = resolve(here, "../db/migrations");
const connectionString = process.env.MEDFLOW_MIGRATION_DATABASE_URL;

if (!connectionString) {
  throw new Error("MEDFLOW_MIGRATION_DATABASE_URL is required; migrations must not run with the application role");
}

const pool = new Pool({
  connectionString, max: 1, connectionTimeoutMillis: 5000,
  statement_timeout: 30000, application_name: "medflow-migrations"
});

try {
  await pool.query("CREATE SCHEMA IF NOT EXISTS medflow_meta");
  await pool.query(
    "CREATE TABLE IF NOT EXISTS medflow_meta.schema_migrations (" +
    "version text PRIMARY KEY, sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'), " +
    "applied_at timestamptz NOT NULL DEFAULT now(), applied_by text NOT NULL)"
  );

  const files = (await readdir(migrationDirectory))
    .filter(name => /^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    .sort();

  for (const file of files) {
    const sql = await readFile(resolve(migrationDirectory, file), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const version = file.slice(0, -4);
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('medflow.schema_migrations'))");
      const applied = await client.query(
        "SELECT sha256 FROM medflow_meta.schema_migrations WHERE version = $1", [version]
      );

      if (applied.rowCount === 1) {
        if (applied.rows[0].sha256 !== checksum) {
          throw new Error("Applied migration " + version + " was modified; create a forward migration instead");
        }
        await client.query("COMMIT");
        process.stdout.write("skip " + version + " (checksum verified)\n");
        continue;
      }

      await client.query(sql);
      await client.query(
        "INSERT INTO medflow_meta.schema_migrations (version, sha256, applied_by) VALUES ($1, $2, current_user)",
        [version, checksum]
      );
      await client.query("COMMIT");
      process.stdout.write("applied " + version + "\n");
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  process.stdout.write("Migration check complete: " + files.length + " files inspected.\n");
} finally {
  await pool.end();
}
