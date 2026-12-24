import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";
import { seedSyntheticOperations } from "../src/synthetic-operations/seed.js";

await loadFileSecrets(process.env);
const connectionString=process.env.MEDFLOW_SYNTHETIC_DEMO_MIGRATION_DATABASE_URL;
if(!connectionString) throw new Error("MEDFLOW_SYNTHETIC_DEMO_MIGRATION_DATABASE_URL is required");
if(process.env.MEDFLOW_DATABASE_URL && connectionString === process.env.MEDFLOW_DATABASE_URL) throw new Error("Synthetic migration must use its own administrative connection, never the clinical runtime credentials");
if(connectionString === process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL) throw new Error("Synthetic schema migrations must not use the restricted synthetic application login");
const pool=new Pool({connectionString,max:1,connectionTimeoutMillis:5000,statement_timeout:30000,application_name:"medflow-synthetic-demo-migration"});
const here=dirname(fileURLToPath(import.meta.url));
const directory=resolve(here,"../db/synthetic-demo-migrations");
try {
  await pool.query("CREATE SCHEMA IF NOT EXISTS synthetic_demo_meta");
  await pool.query("CREATE TABLE IF NOT EXISTS synthetic_demo_meta.schema_migrations (version text PRIMARY KEY,sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),applied_at timestamptz NOT NULL DEFAULT now(),applied_by text NOT NULL)");
  const files=(await readdir(directory)).filter(name=>/^\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort();
  for(const file of files) {
    const sql=await readFile(resolve(directory,file),"utf8");
    const version=file.slice(0,-4);
    const checksum=createHash("sha256").update(sql).digest("hex");
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('medflow.synthetic_demo.migrations'))");
      const applied=await client.query("SELECT sha256 FROM synthetic_demo_meta.schema_migrations WHERE version=$1",[version]);
      if(applied.rowCount===1) {
        if(applied.rows[0].sha256!==checksum) throw new Error("Applied synthetic migration was modified; add a forward migration");
        await client.query("COMMIT"); continue;
      }
      await client.query("SET LOCAL ROLE medflow_synthetic_demo_owner");
      await client.query(sql);
      await client.query("RESET ROLE");
      await client.query("INSERT INTO synthetic_demo_meta.schema_migrations(version,sha256,applied_by) VALUES($1,$2,current_user)",[version,checksum]);
      await client.query("COMMIT");
    } catch(error) {
      try{await client.query("ROLLBACK");}catch{}
      throw error;
    } finally { client.release(); }
  }
  const seeded=await seedSyntheticOperations(pool);
  process.stdout.write("Synthetic operations registry seeded: "+seeded.hospitalCount+" hospitals, "+seeded.bedCount+" beds ("+seeded.classification+").\n");
} finally { await pool.end(); }
