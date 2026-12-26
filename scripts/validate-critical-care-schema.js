import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  buildEicuSyntheticForTests,
  buildMimicSyntheticForTests
} from "../src/data-sources/synthetic-critical-care/generator.js";
import {
  getCriticalCareSchemaDefinitionStats,
  parseCriticalCareDdl,
  validateCriticalCareSchemaParity
} from "../src/data-sources/critical-care/schema-parity.js";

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

const schemas = {
  mimic: parseCriticalCareDdl({
    createSql: mimicCreate,
    constraintSql: mimicConstraints,
    sourceName: "MIMIC-IV 3.1 / pinned MIT-LCP PostgreSQL DDL"
  }),
  mimicEd: parseCriticalCareDdl({
    createSql: mimicEdCreate,
    constraintSql: mimicEdConstraints,
    sourceName: "MIMIC-IV-ED 2.2 / pinned MIT-LCP PostgreSQL DDL"
  }),
  eicu: parseCriticalCareDdl({
    createSql: eicuCreate,
    constraintSql: eicuIndexes + "\nALTER TABLE patient DROP CONSTRAINT IF EXISTS patient_pk;\n" + eicuConstraints,
    defaultSchema: "eicu",
    sourceName: "eICU-CRD 2.0 / pinned MIT-LCP PostgreSQL DDL"
  })
};

const patients = Number(process.env.MEDFLOW_SCHEMA_AUDIT_PATIENTS || 100);
const seed = Number(process.env.MEDFLOW_SCHEMA_AUDIT_SEED || 20261226);
const mimic = buildMimicSyntheticForTests({ seed, patients });
const eicu = buildEicuSyntheticForTests({
  seed,
  patients,
  hospitalCount: Math.min(8, patients),
  unitCount: Math.min(16, Math.max(8, patients)),
  periodicIntervalMinutes: 5,
  unitTransferProbability: 0
});
const report = validateCriticalCareSchemaParity({ mimicDataset: mimic, eicuDataset: eicu, schemas });
const output = {
  schemaVersion: "medflow.critical-care-schema-audit.v1",
  generatedAt: new Date().toISOString(),
  classification: "SYNTHETIC_ONLY",
  sourceSnapshot: {
    mimic: "ce13daa43868abe47202168072c609c1c93960e7",
    eicu: "34cece8c70771a3fab48da84d4c47f0e133ca021"
  },
  sourceDdl: getCriticalCareSchemaDefinitionStats(schemas),
  syntheticDataset: { patients, seed },
  validation: report
};
process.stdout.write(JSON.stringify(output, null, 2) + "\n");
if (!report.valid) {
  process.exitCode = 1;
}
