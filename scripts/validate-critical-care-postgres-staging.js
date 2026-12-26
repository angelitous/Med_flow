import { randomUUID } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { generateSyntheticCriticalCare } from "../src/data-sources/synthetic-critical-care/generator.js";

function quoteIdentifier(value) {
  if (!/^[a-z_][a-z0-9_$]*$/i.test(value)) throw new TypeError("Unsafe SQL identifier: " + value);
  return '"' + value.replaceAll('"', '""') + '"';
}

function assertIsDisposableTestDatabase(connectionString) {
  const url = new URL(connectionString);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!["postgres:", "postgresql:"].includes(url.protocol) ||
      !["127.0.0.1", "localhost", "::1"].includes(url.hostname) ||
      database !== "medflow") {
    throw new Error("Critical-care staging integration is restricted to loopback PostgreSQL database /medflow; refusing non-disposable target.");
  }
}

export function parseCsvText(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') { field += '"'; index += 1; }
        else quoted = false;
      } else field += character;
      continue;
    }
    if (character === '"') {
      if (field.length !== 0) throw new Error("CSV quote inside unquoted field");
      quoted = true;
    } else if (character === ",") {
      row.push(field); field = "";
    } else if (character === "\n") {
      row.push(field.replace(/\r$/, ""));
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = []; field = "";
    } else field += character;
  }
  if (quoted) throw new Error("CSV contains an unterminated quoted field");
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ""));
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

async function insertCsvFile(client, schema, table, path) {
  const parsed = parseCsvText(gunzipSync(await readFile(path)).toString("utf8"));
  if (parsed.length < 1) throw new Error("CSV.GZ has no header: " + path);
  const columns = parsed[0].map(column => column.toLowerCase());
  if (columns.length === 0 || new Set(columns).size !== columns.length) throw new Error("CSV has empty/duplicate headers: " + path);
  const quotedColumns = columns.map(quoteIdentifier).join(", ");
  const target = quoteIdentifier(schema) + "." + quoteIdentifier(table.toLowerCase());
  const batchSize = 100;
  let inserted = 0;
  for (let start = 1; start < parsed.length; start += batchSize) {
    const batch = parsed.slice(start, start + batchSize);
    if (batch.some(row => row.length !== columns.length)) throw new Error("CSV column count mismatch: " + path);
    const values = [];
    const placeholders = batch.map(row => "(" + row.map(value => {
      values.push(value === "" ? null : value);
      return "$" + values.length;
    }).join(", ") + ")");
    await client.query("INSERT INTO " + target + " (" + quotedColumns + ") VALUES " + placeholders.join(", "), values);
    inserted += batch.length;
  }
  return { table, rows: inserted, expectedRows: parsed.length - 1, columns: columns.length };
}

async function importModule(client, schema, folder) {
  const files = (await readdir(folder, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith(".csv.gz"))
    .sort((left, right) => left.name.localeCompare(right.name));
  const results = [];
  for (const entry of files) {
    const table = entry.name.slice(0, -".csv.gz".length);
    const imported = await insertCsvFile(client, schema, table, join(folder, entry.name));
    if (imported.rows !== imported.expectedRows) throw new Error("Inserted row count mismatch in " + table);
    results.push(imported);
  }
  return results;
}

function replaceSchemaNames(sql, replacements) {
  let result = sql;
  for (const [source, target] of Object.entries(replacements)) {
    result = result.replace(new RegExp("\\b" + source + "\\b", "gi"), target);
  }
  return result;
}

async function verifyRows(client, schema, imported) {
  for (const item of imported) {
    const result = await client.query("SELECT count(*)::bigint AS count FROM " + quoteIdentifier(schema) + "." + quoteIdentifier(item.table));
    const actual = Number(result.rows[0].count);
    if (actual !== item.rows) throw new Error("PostgreSQL count mismatch for " + schema + "." + item.table + ": expected " + item.rows + ", got " + actual);
  }
}

async function inspectSchema(client, schemas) {
  const sql =
    "SELECT n.nspname AS schema_name, count(DISTINCT t.tablename)::integer AS table_count, " +
    "count(DISTINCT c.oid) FILTER (WHERE c.contype = 'p')::integer AS primary_keys, " +
    "count(DISTINCT c.oid) FILTER (WHERE c.contype = 'f')::integer AS foreign_keys, " +
    "count(DISTINCT c.oid) FILTER (WHERE c.contype = 'u')::integer AS unique_constraints " +
    "FROM pg_namespace n LEFT JOIN pg_tables t ON t.schemaname = n.nspname " +
    "LEFT JOIN pg_class r ON r.relnamespace = n.oid AND r.relname = t.tablename " +
    "LEFT JOIN pg_constraint c ON c.conrelid = r.oid " +
    "WHERE n.nspname = ANY($1::text[]) GROUP BY n.nspname ORDER BY n.nspname";
  const result = await client.query(sql, [schemas]);
  return result.rows;
}

export async function runCriticalCarePostgresStaging({ connectionString = process.env.MEDFLOW_TEST_ADMIN_DATABASE_URL, patients = 24 } = {}) {
  if (!connectionString) throw new Error("MEDFLOW_TEST_ADMIN_DATABASE_URL is required");
  assertIsDisposableTestDatabase(connectionString);
  if (!Number.isSafeInteger(patients) || patients < 1 || patients > 250) throw new RangeError("patients must be 1..250 for bounded disposable staging integration");

  const snapshots = resolve("research/critical-care-schema-snapshots");
  const [mimicCreate, mimicConstraints, mimicEdCreate, mimicEdConstraints, eicuCreate, eicuIndexes, eicuConstraints] = await Promise.all([
    readFile(join(snapshots, "mimiciv-3.1/create.sql"), "utf8"),
    readFile(join(snapshots, "mimiciv-3.1/constraint.sql"), "utf8"),
    readFile(join(snapshots, "mimiciv-ed-2.2/create.sql"), "utf8"),
    readFile(join(snapshots, "mimiciv-ed-2.2/constraint.sql"), "utf8"),
    readFile(join(snapshots, "eicu-crd-2.0/postgres_create_tables.sql"), "utf8"),
    readFile(join(snapshots, "eicu-crd-2.0/postgres_add_indexes.sql"), "utf8"),
    readFile(join(snapshots, "eicu-crd-2.0/postgres_add_constraints.sql"), "utf8")
  ]);

  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const stage = {
    mimicHosp: "mf_mh_" + suffix,
    mimicIcu: "mf_mi_" + suffix,
    mimicDerived: "mf_md_" + suffix,
    mimicEd: "mf_ed_" + suffix,
    eicu: "mf_eicu_" + suffix
  };
  const stageList = Object.values(stage);
  const coreReplacements = {
    mimiciv_hosp: stage.mimicHosp,
    mimiciv_icu: stage.mimicIcu,
    mimiciv_derived: stage.mimicDerived
  };
  const coreCreateSql = replaceSchemaNames(mimicCreate, coreReplacements);
  const coreConstraintSql = replaceSchemaNames(mimicConstraints, coreReplacements);
  const edCreateSql = replaceSchemaNames(mimicEdCreate, { mimiciv_ed: stage.mimicEd });
  const edConstraintSql = replaceSchemaNames(mimicEdConstraints, { mimiciv_ed: stage.mimicEd });

  const workDir = await mkdtemp(join(tmpdir(), "medflow-critical-care-stage-"));
  const pool = new Pool({ connectionString, max: 1, application_name: "medflow-critical-care-disposable-staging" });
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    await client.query("SET LOCAL statement_timeout = '120s'");
    await client.query("SET LOCAL lock_timeout = '10s'");

    await client.query(coreCreateSql);
    await client.query(edCreateSql);
    await client.query("CREATE SCHEMA " + quoteIdentifier(stage.eicu));
    await client.query("SET LOCAL search_path TO " + quoteIdentifier(stage.eicu) + ", public");
    await client.query(eicuCreate);

    const generatedRoot = join(workDir, "synthetic");
    await generateSyntheticCriticalCare({
      profile: "both",
      patients,
      seed: 20261226,
      hospitalCount: 4,
      unitCount: 8,
      periodicIntervalMinutes: 5,
      outputDir: generatedRoot
    });
    const mimicRoot = join(generatedRoot, "mimic-iv-3.1-synthetic");
    const eicuRoot = join(generatedRoot, "eicu-crd-2.0-synthetic");
    const imported = {
      mimicHosp: await importModule(client, stage.mimicHosp, join(mimicRoot, "hosp")),
      mimicIcu: await importModule(client, stage.mimicIcu, join(mimicRoot, "icu")),
      mimicEd: await importModule(client, stage.mimicEd, join(mimicRoot, "ed")),
      eicu: await importModule(client, stage.eicu, join(eicuRoot, "eicu"))
    };

    await client.query(coreConstraintSql);
    await client.query(edConstraintSql);
    await client.query("SET LOCAL search_path TO " + quoteIdentifier(stage.eicu) + ", public");
    // Follow the pinned eICU build sequence: indexes and primary keys precede foreign keys.
    await client.query(eicuIndexes);
    // The optional FK script redeclares patient PK under a different name; replace the equivalent same-column key.
    await client.query("ALTER TABLE patient DROP CONSTRAINT IF EXISTS patient_pk");
    await client.query(eicuConstraints);

    await verifyRows(client, stage.mimicHosp, imported.mimicHosp);
    await verifyRows(client, stage.mimicIcu, imported.mimicIcu);
    await verifyRows(client, stage.mimicEd, imported.mimicEd);
    await verifyRows(client, stage.eicu, imported.eicu);

    const inventory = await inspectSchema(client, stageList);
    const expectedTables = {
      [stage.mimicHosp]: 22,
      [stage.mimicIcu]: 9,
      [stage.mimicDerived]: 0,
      [stage.mimicEd]: 6,
      [stage.eicu]: 31
    };
    for (const [schema, expected] of Object.entries(expectedTables)) {
      const actual = inventory.find(item => item.schema_name === schema)?.table_count ?? 0;
      if (actual !== expected) throw new Error("Staging table inventory mismatch for " + schema + ": expected " + expected + ", got " + actual);
    }
    const report = {
      schemaVersion: "medflow.critical-care-postgres-staging.v1",
      classification: "SYNTHETIC_ONLY",
      destination: "transactional disposable loopback PostgreSQL staging schemas",
      noClinicalCoreWrite: true,
      noRestrictedRows: true,
      transaction: "ROLLBACK_REQUIRED",
      stageSchemas: stage,
      patients,
      importedTableFiles: Object.values(imported).flat().length,
      importedRows: Object.values(imported).flat().reduce((sum, item) => sum + item.rows, 0),
      importedTables: imported,
      schemaInventory: inventory.map(item => ({
        schema: item.schema_name,
        tables: item.table_count,
        primaryKeys: item.primary_keys,
        foreignKeys: item.foreign_keys,
        uniqueConstraints: item.unique_constraints
      }))
    };
    await client.query("ROLLBACK");
    transactionStarted = false;

    const residual = await client.query("SELECT nspname FROM pg_namespace WHERE nspname = ANY($1::text[])", [stageList]);
    if (residual.rowCount !== 0) throw new Error("Disposable staging schema leaked beyond rollback: " + residual.rows.map(row => row.nspname).join(","));
    report.rollbackVerified = true;
    return report;
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
    await rm(workDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const report = await runCriticalCarePostgresStaging();
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } catch (error) {
    process.stderr.write((error?.stack || error.message) + "\n");
    process.exitCode = 1;
  }
}
