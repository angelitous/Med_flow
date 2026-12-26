import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  buildEicuSyntheticForTests,
  buildMimicSyntheticForTests
} from "../../src/data-sources/synthetic-critical-care/generator.js";
import {
  getCriticalCareSchemaDefinitionStats,
  parseCriticalCareDdl,
  validateCriticalCareSchemaParity
} from "../../src/data-sources/critical-care/schema-parity.js";

async function loadSchemas() {
  const root = resolve("research/critical-care-schema-snapshots");
  const [mimicCreate, mimicConstraints, mimicEdCreate, mimicEdConstraints, eicuCreate, eicuIndexes, eicuConstraints] = await Promise.all([
    readFile(resolve(root, "mimiciv-3.1/create.sql"), "utf8"),
    readFile(resolve(root, "mimiciv-3.1/constraint.sql"), "utf8"),
    readFile(resolve(root, "mimiciv-ed-2.2/create.sql"), "utf8"),
    readFile(resolve(root, "mimiciv-ed-2.2/constraint.sql"), "utf8"),
    readFile(resolve(root, "eicu-crd-2.0/postgres_create_tables.sql"), "utf8"),
    readFile(resolve(root, "eicu-crd-2.0/postgres_add_indexes.sql"), "utf8"),
    readFile(resolve(root, "eicu-crd-2.0/postgres_add_constraints.sql"), "utf8")
  ]);
  return {
    mimic: parseCriticalCareDdl({ createSql: mimicCreate, constraintSql: mimicConstraints, sourceName: "MIMIC-IV 3.1" }),
    mimicEd: parseCriticalCareDdl({ createSql: mimicEdCreate, constraintSql: mimicEdConstraints, sourceName: "MIMIC-IV-ED 2.2" }),
    eicu: parseCriticalCareDdl({ createSql: eicuCreate, constraintSql: eicuIndexes + "\nALTER TABLE patient DROP CONSTRAINT IF EXISTS patient_pk;\n" + eicuConstraints, defaultSchema: "eicu", sourceName: "eICU-CRD 2.0" })
  };
}

function makeDatasets() {
  const seed = 20261226;
  return {
    mimicDataset: buildMimicSyntheticForTests({ seed, patients: 50 }),
    eicuDataset: buildEicuSyntheticForTests({
      seed,
      patients: 50,
      hospitalCount: 8,
      unitCount: 16,
      periodicIntervalMinutes: 5,
      interfaceCoverage: { lab: 1, vitalPeriodic: 1, medication: 1, intakeOutput: 1 },
      unitTransferProbability: 0
    })
  };
}

test("pinned PostgreSQL DDL parser returns expected release table and constraint inventories", async () => {
  const schemas = await loadSchemas();
  const stats = getCriticalCareSchemaDefinitionStats(schemas);
  assert.deepEqual(
    { tables: stats.mimic.tableCount, columns: stats.mimic.columnCount, notNull: stats.mimic.notNullColumnCount, pk: stats.mimic.primaryKeyCount },
    { tables: 31, columns: 342, notNull: 125, pk: 24 }
  );
  assert.deepEqual(
    { tables: stats.eicu.tableCount, columns: stats.eicu.columnCount, notNull: stats.eicu.notNullColumnCount, pk: stats.eicu.primaryKeyCount, fk: stats.eicu.foreignKeyCount },
    { tables: 31, columns: 391, notNull: 115, pk: 17, fk: 30 }
  );
  assert.equal(stats.mimicEd.tableCount, 6);
  assert.equal(stats.mimicEd.primaryKeyCount, 4);
  assert.equal(stats.mimicEd.foreignKeyCount, 5);
});

test("synthetic MIMIC-IV, MIMIC-IV-ED and eICU rows satisfy SQL type, NOT NULL, PK and FK contracts", async () => {
  const schemas = await loadSchemas();
  const datasets = makeDatasets();
  const report = validateCriticalCareSchemaParity({ ...datasets, schemas });
  assert.equal(report.valid, true, JSON.stringify(report.errors.slice(0, 30), null, 2));
  assert.equal(report.statistics["mimic-iv-3.1-synthetic"].sourceTableCount, 31);
  assert.equal(report.statistics["mimic-iv-ed-2.2-synthetic"].sourceTableCount, 6);
  assert.deepEqual(
    report.statistics["mimic-iv-ed-2.2-synthetic"].notEmittedSourceTables.sort(),
    ["mimiciv_ed.medrecon", "mimiciv_ed.pyxis"]
  );
  assert.equal(report.statistics["eicu-crd-2.0-synthetic"].sourceTableCount, 31);
});

test("schema validator rejects invalid integer values and NOT NULL violations", async () => {
  const schemas = await loadSchemas();
  const datasets = makeDatasets();
  datasets.mimicDataset.tables.hosp.patients.rows[0].subject_id = "not-an-integer";
  datasets.eicuDataset.tables.patient.rows[0].patientUnitStayID = null;
  const report = validateCriticalCareSchemaParity({ ...datasets, schemas });
  assert.ok(report.errors.some(item => item.code === "EXPECTED_INTEGER" && item.column === "subject_id"));
  assert.ok(report.errors.some(item => item.code === "PRIMARY_KEY_NULL" && item.table === "eicu.patient"));
});

test("schema validator rejects duplicate primary keys and broken foreign keys", async () => {
  const schemas = await loadSchemas();
  const datasets = makeDatasets();
  datasets.eicuDataset.tables.patient.rows.push({ ...datasets.eicuDataset.tables.patient.rows[0] });
  datasets.eicuDataset.tables.lab.rows[0].patientUnitStayID = 999999999;
  const report = validateCriticalCareSchemaParity({ ...datasets, schemas });
  assert.ok(report.errors.some(item => item.code === "PRIMARY_KEY_DUPLICATE" && item.table === "eicu.patient"));
  assert.ok(report.errors.some(item => item.code === "FOREIGN_KEY_VIOLATION" && item.table === "eicu.lab"));
});
