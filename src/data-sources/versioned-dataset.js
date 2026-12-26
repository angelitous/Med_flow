import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  lstat, mkdir, readFile, rename, rm, stat, writeFile
} from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createGunzip, createGzip } from "node:zlib";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { StringDecoder } from "node:string_decoder";
import { getDataSourceDefinition } from "./catalog.js";
import { parseCriticalCareDdl } from "./critical-care/schema-parity.js";

export const VERSIONED_DATASET_PIPELINE_VERSION = "medflow-streaming-dataset-pipeline.v0.1.0";
export const CANONICAL_ROW_SCHEMA = "medflow.canonical-research-row.v1";
export const DATASET_MANIFEST_SCHEMA = "medflow.versioned-research-dataset.v1";

const HASH_RE = /^[a-f0-9]{64}$/;
const DEFAULT_SPLIT = Object.freeze({ train: 0.8, validation: 0.1, test: 0.1 });
const MAX_BATCH_SIZE = 4096;
const MAX_IDENTITY_INDEX_ENTRIES = 2_000_000;
const SOURCE_ROOT_NAMES = {
  mimic_iv: "mimic-iv-3.1-synthetic",
  eicu_crd: "eicu-crd-2.0-synthetic",
  eicu_demo: "eicu-crd-2.0-synthetic"
};

function fail(code, message, details = undefined) {
  const error = new Error(message);
  error.code = code;
  if (details !== undefined) error.details = details;
  throw error;
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function sha256File(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function lowerObject(header, cells) {
  const object = {};
  for (let index = 0; index < header.length; index += 1) {
    object[header[index].toLowerCase()] = cells[index] === "" ? null : cells[index];
  }
  return object;
}

/** RFC-4180-compatible streaming CSV record parser with quoted newlines. */
export async function* parseCsvRecords(readable) {
  const decoder = new StringDecoder("utf8");
  let field = "";
  let row = [];
  let quoted = false;
  let quotePending = false;
  let sawAny = false;

  const consume = async function* (text) {
    for (let index = 0; index < text.length; index += 1) {
      const character = text[index];
      let reprocess = true;
      while (reprocess) {
        reprocess = false;
        if (quoted) {
          if (quotePending) {
            if (character === '"') {
              field += '"';
              quotePending = false;
              continue;
            }
            quoted = false;
            quotePending = false;
            reprocess = true;
            continue;
          }
          if (character === '"') {
            quotePending = true;
            continue;
          }
          field += character;
          sawAny = true;
          continue;
        }
        if (character === '"') {
          if (field.length !== 0) fail("CSV_QUOTE_IN_UNQUOTED_FIELD", "CSV contains a quote inside an unquoted field");
          quoted = true;
          sawAny = true;
        } else if (character === ",") {
          row.push(field);
          field = "";
          sawAny = true;
        } else if (character === "\n") {
          row.push(field.replace(/\r$/, ""));
          if (row.length > 1 || row[0] !== "" || sawAny) yield row;
          row = [];
          field = "";
          sawAny = false;
        } else {
          field += character;
          sawAny = true;
        }
      }
    }
  };

  for await (const chunk of readable) {
    const text = Buffer.isBuffer(chunk) ? decoder.write(chunk) : String(chunk);
    yield* consume(text);
  }
  const remainder = decoder.end();
  if (remainder) yield* consume(remainder);
  if (quotePending) {
    quotePending = false;
    quoted = false;
  }
  if (quoted) fail("CSV_UNTERMINATED_QUOTE", "CSV contains an unterminated quoted field");
  if (field.length || row.length || sawAny) {
    row.push(field.replace(/\r$/, ""));
    if (row.length > 1 || row[0] !== "" || sawAny) yield row;
  }
}

function createHashedCsvStream(path) {
  const hash = createHash("sha256");
  let byteCount = 0;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      hash.update(chunk);
      byteCount += chunk.length;
      callback(null, chunk);
    }
  });
  const raw = createReadStream(path);
  let decoded = raw.pipe(meter);
  if (path.toLowerCase().endsWith(".gz")) decoded = decoded.pipe(createGunzip());
  return {
    readable: decoded,
    get sha256() { return hash.digest("hex"); },
    get bytes() { return byteCount; }
  };
}

/** Streams one source CSV/CSV.GZ once, hashing original compressed bytes as it reads. */
async function scanCsvFile(path, onHeader, onRow) {
  const file = createHashedCsvStream(path);
  let header = null;
  let rowNumber = 0;
  for await (const cells of parseCsvRecords(file.readable)) {
    if (header === null) {
      header = cells.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "").trim() : value.trim());
      if (!header.length || header.some(value => !value) || new Set(header.map(value => value.toLowerCase())).size !== header.length) {
        fail("CSV_INVALID_HEADER", "CSV contains empty or duplicate column names: " + path);
      }
      await onHeader(header);
      continue;
    }
    rowNumber += 1;
    if (cells.length !== header.length) {
      fail("CSV_ROW_WIDTH_MISMATCH", "CSV row has a different number of fields than its header", {
        path, rowNumber, expected: header.length, actual: cells.length
      });
    }
    await onRow(lowerObject(header, cells), rowNumber, header);
  }
  if (header === null) fail("CSV_EMPTY_FILE", "CSV file does not contain a header: " + path);
  const digest = file.sha256;
  const byteCount = file.bytes;
  return { header, rowCount: rowNumber, sha256: digest, sizeBytes: byteCount };
}

function repositoryRoot() {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../..");
}

async function readSchemaSnapshot(path) {
  const absolute = join(repositoryRoot(), path);
  const content = await readFile(absolute, "utf8");
  return { content, sha256: sha256(content) };
}

async function loadSourceSchema(sourceId) {
  if (sourceId === "mimic_iv") {
    const [create, constraints] = await Promise.all([
      readSchemaSnapshot("research/critical-care-schema-snapshots/mimiciv-3.1/create.sql"),
      readSchemaSnapshot("research/critical-care-schema-snapshots/mimiciv-3.1/constraint.sql")
    ]);
    return {
      sourceSchemaVersion: "MIMIC-IV-3.1",
      schemas: {
        mimic: parseCriticalCareDdl({
          createSql: create.content,
          constraintSql: constraints.content,
          defaultSchema: "public",
          sourceName: "MIMIC-IV 3.1"
        })
      },
      snapshots: { create: create.sha256, constraints: constraints.sha256 }
    };
  }
  if (sourceId === "eicu_crd" || sourceId === "eicu_demo") {
    const [create, indexes, constraints] = await Promise.all([
      readSchemaSnapshot("research/critical-care-schema-snapshots/eicu-crd-2.0/postgres_create_tables.sql"),
      readSchemaSnapshot("research/critical-care-schema-snapshots/eicu-crd-2.0/postgres_add_indexes.sql"),
      readSchemaSnapshot("research/critical-care-schema-snapshots/eicu-crd-2.0/postgres_add_constraints.sql")
    ]);
    return {
      sourceSchemaVersion: "eICU-CRD-2.0",
      schemas: {
        eicu: parseCriticalCareDdl({
          createSql: create.content,
          constraintSql: indexes.content + "\n" + constraints.content,
          defaultSchema: "eicu",
          sourceName: "eICU-CRD 2.0"
        })
      },
      snapshots: { create: create.sha256, indexes: indexes.sha256, constraints: constraints.sha256 }
    };
  }
  fail("UNSUPPORTED_VERSIONED_DATASET_SOURCE", "The streaming research pipeline currently supports MIMIC-IV 3.1 and eICU-CRD 2.0/2.0.1 only");
}

function schemaTable(schemas, sourceId, moduleName, tableName) {
  if (sourceId === "mimic_iv") {
    const schema = moduleName === "hosp" ? "mimiciv_hosp" : moduleName === "icu" ? "mimiciv_icu" : null;
    if (!schema) fail("UNSUPPORTED_SOURCE_MODULE", "MIMIC-IV module must be hosp or icu: " + moduleName);
    return schemas.mimic.tables.get(schema + "." + tableName);
  }
  if (moduleName !== "eicu") fail("UNSUPPORTED_SOURCE_MODULE", "eICU module must be eicu");
  return schemas.eicu.tables.get("eicu." + tableName);
}

function normalizeTableSelection(sourceId, tables) {
  if (!Array.isArray(tables) || tables.length === 0) fail("DATASET_TABLES_REQUIRED", "Select at least one table explicitly; the pipeline never guesses the modeling cohort");
  const normalized = [];
  for (const value of tables) {
    if (typeof value !== "string" || !value.trim()) {
      fail("INVALID_DATASET_TABLE", "Table selections must be non-empty module.table strings");
    }
    const parts = value.toLowerCase().split(".");
    if (sourceId === "mimic_iv") {
      if (parts.length !== 2 || !["hosp", "icu"].includes(parts[0])) {
        fail("INVALID_DATASET_TABLE", "MIMIC-IV selections must use hosp.table or icu.table");
      }
      normalized.push({ key: parts.join("."), module: parts[0], table: parts[1] });
      continue;
    }
    if (parts.length === 1) {
      normalized.push({ key: "eicu." + parts[0], module: "eicu", table: parts[0] });
      continue;
    }
    if (parts.length === 2 && parts[0] === "eicu") {
      normalized.push({ key: parts.join("."), module: "eicu", table: parts[1] });
      continue;
    }
    fail("INVALID_DATASET_TABLE", "eICU selections must use eicu.table or table");
  }
  const seen = new Set();
  for (const item of normalized) {
    if (seen.has(item.key)) fail("DUPLICATE_DATASET_TABLE", "A source table was selected more than once: " + item.key);
    seen.add(item.key);
  }
  return normalized.sort((left, right) => left.key.localeCompare(right.key));
}

async function resolveSourceRoot(sourceRoot, sourceId) {
  const supplied = resolve(sourceRoot);
  const rootStat = await lstat(supplied);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) fail("SOURCE_ROOT_NOT_DIRECTORY", "Source path must be a real local directory");
  const profileName = SOURCE_ROOT_NAMES[sourceId];
  if (profileName) {
    const candidate = join(supplied, profileName);
    try {
      const candidateStat = await lstat(candidate);
      if (!candidateStat.isSymbolicLink() && candidateStat.isDirectory()) return candidate;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return supplied;
}

async function findSourceFile(root, moduleName, tableName) {
  const candidates = [
    join(root, moduleName, tableName + ".csv.gz"),
    join(root, moduleName, tableName + ".csv"),
    join(root, tableName + ".csv.gz"),
    join(root, tableName + ".csv")
  ];
  for (const candidate of candidates) {
    try {
      const entry = await lstat(candidate);
      if (entry.isSymbolicLink() || !entry.isFile()) fail("SOURCE_FILE_NOT_REGULAR", "Source table file must be a regular file: " + candidate);
      const path = resolve(candidate);
      const rel = relative(root, path);
      if (rel === ".." || rel.startsWith(".." + sep)) fail("SOURCE_PATH_ESCAPE", "Source table path escaped its selected root");
      return { path, relativePath: rel, sizeBytes: entry.size };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  fail("SOURCE_TABLE_FILE_MISSING", "No CSV or CSV.GZ file was found for " + moduleName + "." + tableName);
}

function splitForEntity(entityId, seed, split = DEFAULT_SPLIT) {
  if (!entityId) return "context";
  const value = Number.parseInt(sha256(String(seed) + "\u0000" + entityId).slice(0, 8), 16) / 0x100000000;
  if (value < split.train) return "train";
  if (value < split.train + split.validation) return "validation";
  return "test";
}

function validateType(value, column) {
  if (value === null || value === undefined || value === "") return null;
  const type = column.type;
  if (["smallint", "integer", "bigint"].includes(type)) {
    return /^[+-]?\d+$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? null : "INVALID_INTEGER";
  }
  if (["numeric", "real", "double precision"].includes(type)) {
    return Number.isFinite(Number(value)) ? null : "INVALID_NUMERIC";
  }
  if (type === "boolean") {
    return ["true", "false", "t", "f", "1", "0"].includes(String(value).toLowerCase()) ? null : "INVALID_BOOLEAN";
  }
  if (type === "date") {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? null : "INVALID_DATE";
  }
  if (type.startsWith("timestamp") || type.startsWith("time")) {
    return Number.isNaN(Date.parse(String(value).replace(" ", "T"))) ? "INVALID_TEMPORAL_TEXT" : null;
  }
  if (["varchar", "char"].includes(type) && column.args?.length && String(value).length > column.args[0]) return "STRING_TOO_LONG";
  return null;
}

function addQualityIssue(quality, code, rowNumber, columnName, maximumSamples = 25) {
  quality.issueCounts[code] = (quality.issueCounts[code] ?? 0) + 1;
  if (quality.samples.length < maximumSamples) quality.samples.push({ code, rowNumber, column: columnName ?? null });
}

function rowPrimaryKey(row, tableDefinition, rowNumber) {
  const constraint = tableDefinition.primaryKeys?.[0];
  if (!constraint?.columns?.length) {
    return { value: "row:" + rowNumber, columns: [], method: "SOURCE_FILE_ROW_ORDINAL" };
  }
  const values = {};
  for (const column of constraint.columns) {
    const value = row[column];
    if (value === null || value === undefined || value === "") {
      fail("SOURCE_PRIMARY_KEY_NULL", "A source primary-key component is empty", { rowNumber, column });
    }
    values[column] = String(value);
  }
  return { value: canonicalJson(values), columns: constraint.columns, method: "SOURCE_DDL_PRIMARY_KEY" };
}

function resolvePersonEntity(sourceId, row, indexes) {
  if (sourceId === "mimic_iv") {
    if (row.subject_id !== null && row.subject_id !== undefined) return { id: String(row.subject_id), method: "MIMIC_SUBJECT_ID" };
    if (row.hadm_id !== null && row.hadm_id !== undefined) {
      const person = indexes.hadmToPerson.get(String(row.hadm_id));
      if (person) return { id: person, method: "MIMIC_HADM_TO_SUBJECT_LOOKUP" };
    }
    if (row.stay_id !== null && row.stay_id !== undefined) {
      const person = indexes.stayToPerson.get(String(row.stay_id));
      if (person) return { id: person, method: "MIMIC_STAY_TO_SUBJECT_LOOKUP" };
    }
    return { id: null, method: "NO_PATIENT_GROUP_KEY" };
  }
  if (row.uniquepid !== null && row.uniquepid !== undefined) return { id: String(row.uniquepid), method: "EICU_UNIQUE_PID" };
  if (row.patientunitstayid !== null && row.patientunitstayid !== undefined) {
    const person = indexes.unitStayToPerson.get(String(row.patientunitstayid));
    if (person) return { id: person, method: "EICU_UNIT_STAY_TO_UNIQUE_PID_LOOKUP" };
  }
  return { id: null, method: "NO_PATIENT_GROUP_KEY" };
}

async function buildIdentityIndexes(sourceId, root, maxEntries, selectedTables, schemas) {
  const indexes = {
    hadmToPerson: new Map(),
    stayToPerson: new Map(),
    unitStayToPerson: new Map()
  };
  const inputFiles = [];
  const indexStats = { entries: 0, sourceTables: [] };
  async function readIndexTable(moduleName, tableName, processRow) {
    let file;
    try {
      file = await findSourceFile(root, moduleName, tableName);
    } catch (error) {
      if (error.code === "SOURCE_TABLE_FILE_MISSING") return false;
      throw error;
    }
    const stats = await scanCsvFile(file.path, header => {
      const wanted = tableName === "patient" ? ["patientunitstayid", "uniquepid"]
        : tableName === "admissions" ? ["hadm_id", "subject_id"]
          : ["stay_id", "subject_id"];
      if (wanted.some(name => !header.map(value => value.toLowerCase()).includes(name))) {
        fail("IDENTITY_INDEX_COLUMNS_MISSING", "Identity source table is missing required columns", { tableName, wanted });
      }
    }, row => {
      processRow(row);
    });
    inputFiles.push({ module: moduleName, table: tableName, relativePath: file.relativePath, sha256: stats.sha256, sizeBytes: stats.sizeBytes });
    indexStats.sourceTables.push(moduleName + "." + tableName);
    return true;
  }

  if (sourceId === "mimic_iv") {
    const needsHadm = selectedTables.some(item => {
      const definition = schemaTable(schemas, sourceId, item.module, item.table);
      const columns = new Set(definition.columns.map(column => column.name));
      return !columns.has("subject_id") && columns.has("hadm_id");
    });
    const needsStay = selectedTables.some(item => {
      const definition = schemaTable(schemas, sourceId, item.module, item.table);
      const columns = new Set(definition.columns.map(column => column.name));
      return !columns.has("subject_id") && columns.has("stay_id");
    });
    if (needsHadm) {
      const present = await readIndexTable("hosp", "admissions", row => {
        if (row.hadm_id != null && row.subject_id != null) indexes.hadmToPerson.set(String(row.hadm_id), String(row.subject_id));
      });
      if (!present) fail("MIMIC_ADMISSIONS_IDENTITY_TABLE_REQUIRED", "admissions.csv[.gz] is required to resolve patient grouping for hadm_id-only tables");
    }
    if (needsStay) {
      const present = await readIndexTable("icu", "icustays", row => {
        if (row.stay_id != null && row.subject_id != null) indexes.stayToPerson.set(String(row.stay_id), String(row.subject_id));
      });
      if (!present) fail("MIMIC_ICUSTAYS_IDENTITY_TABLE_REQUIRED", "icustays.csv[.gz] is required to resolve patient grouping for stay_id-only tables");
    }
    indexStats.entries = indexes.hadmToPerson.size + indexes.stayToPerson.size;
  } else {
    const needsMap = selectedTables.some(item => {
      const definition = schemaTable(schemas, sourceId, item.module, item.table);
      const columns = new Set(definition.columns.map(column => column.name));
      return !columns.has("uniquepid") && columns.has("patientunitstayid");
    });
    if (needsMap) {
      const present = await readIndexTable("eicu", "patient", row => {
        if (row.patientunitstayid != null && row.uniquepid != null) {
          indexes.unitStayToPerson.set(String(row.patientunitstayid), String(row.uniquepid));
        }
      });
      if (!present) fail("EICU_PATIENT_IDENTITY_TABLE_REQUIRED", "eICU patient.csv[.gz] is required to group unit stays by uniquePid and prevent patient leakage across splits");
    }
    indexStats.entries = indexes.unitStayToPerson.size;
  }
  if (indexStats.entries > maxEntries) {
    fail("IDENTITY_INDEX_LIMIT_EXCEEDED", "Patient grouping index exceeds the configured bounded entry limit", {
      entries: indexStats.entries, maxEntries
    });
  }
  return { indexes, inputFiles, indexStats };
}

async function* identityIndexRows(indexes) {
  for (const [kind, map] of [
    ["hadmToPerson", indexes.hadmToPerson],
    ["stayToPerson", indexes.stayToPerson],
    ["unitStayToPerson", indexes.unitStayToPerson]
  ]) {
    for (const [key, value] of map) {
      yield JSON.stringify({ kind, key, value }) + "\n";
    }
  }
}

async function writeIdentityIndex(path, indexes) {
  await mkdir(dirname(path), { recursive: true });
  await pipeline(
    Readable.from(identityIndexRows(indexes)),
    createGzip({ level: 9 }),
    createWriteStream(path, { flags: "wx", mode: 0o600 })
  );
  const file = await stat(path);
  return { path, sizeBytes: file.size, sha256: await sha256File(path) };
}

async function loadIdentityIndex(path, expectedSha256, maxEntries = MAX_IDENTITY_INDEX_ENTRIES) {
  const actual = await sha256File(path);
  if (actual !== expectedSha256) fail("IDENTITY_INDEX_SHA256_MISMATCH", "Local patient grouping index failed SHA-256 verification");
  const indexes = {
    hadmToPerson: new Map(),
    stayToPerson: new Map(),
    unitStayToPerson: new Map()
  };
  const stream = createReadStream(path).pipe(createGunzip());
  const decoder = new StringDecoder("utf8");
  let pending = "";
  let entries = 0;
  const consume = line => {
    if (!line) return;
    const item = JSON.parse(line);
    const map = indexes[item.kind];
    if (!map || typeof item.key !== "string" || typeof item.value !== "string") {
      fail("IDENTITY_INDEX_INVALID", "Patient grouping index contains an invalid row");
    }
    map.set(item.key, item.value);
    entries += 1;
    if (entries > maxEntries) fail("IDENTITY_INDEX_LIMIT_EXCEEDED", "Patient grouping index exceeds loader memory limits");
  };
  for await (const chunk of stream) {
    pending += decoder.write(chunk);
    while (true) {
      const newline = pending.indexOf("\n");
      if (newline < 0) break;
      consume(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
    }
  }
  pending += decoder.end();
  if (pending) consume(pending);
  return { indexes, entries };
}

function temporalProjection(sourceId, tableName, row) {
  const values = Object.fromEntries(Object.entries(row).filter(([key, value]) =>
    value !== null && /(?:time|date|offset)$/i.test(key)
  ));
  if (sourceId === "mimic_iv") {
    const preferred = ({
      admissions: ["admittime", "edregtime"],
      transfers: ["intime"],
      icustays: ["intime"],
      chartevents: ["charttime"],
      labevents: ["charttime"],
      inputevents: ["starttime"],
      outputevents: ["charttime"],
      datetimeevents: ["charttime"],
      procedureevents: ["starttime"],
      emar: ["charttime"]
    })[tableName] ?? [];
    const field = preferred.find(name => row[name] !== null && row[name] !== undefined);
    return {
      basis: "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE",
      timezone: "UNSPECIFIED_SOURCE",
      eventTimeField: field ?? null,
      eventTimeValue: field ? row[field] : null,
      fields: values
    };
  }
  const preferred = ({
    lab: ["labresultoffset"],
    vitalperiodic: ["observationoffset"],
    vitalaperiodic: ["observationoffset"],
    medication: ["drugorderoffset"],
    infusiondrug: ["infusionoffset"],
    intakeoutput: ["intakeoutputoffset"],
    note: ["noteoffset"],
    admissiondx: ["diagnosisoffset"],
    microlab: ["culturetakenoffset"]
  })[tableName] ?? [];
  const field = preferred.find(name => row[name] !== null && row[name] !== undefined) ??
    Object.keys(values).find(name => name.endsWith("offset") && !/(entered|entry|revised|saved|save|end|stop|start)/.test(name));
  return {
    basis: "SOURCE_RELATIVE_MINUTES_FROM_UNIT_ADMISSION",
    unit: "minutes",
    originKey: "patientUnitStayID",
    originId: row.patientunitstayid === null || row.patientunitstayid === undefined ? null : String(row.patientunitstayid),
    eventTimeField: field ?? null,
    eventTimeValue: field ? row[field] : null,
    fields: values
  };
}

function sourceRecordIdentity(row, tableDefinition, rowNumber) {
  const primaryKey = rowPrimaryKey(row, tableDefinition, rowNumber);
  return {
    sourceRecordKey: primaryKey.value,
    primaryKeyColumns: primaryKey.columns,
    identityMethod: primaryKey.method
  };
}

function validateRow(row, tableDefinition, rowNumber, quality) {
  for (const column of tableDefinition.columns) {
    const value = row[column.name];
    if (column.notNull && (value === null || value === undefined || value === "")) {
      addQualityIssue(quality, "NOT_NULL_VIOLATION", rowNumber, column.name);
      continue;
    }
    const typeIssue = validateType(value, column);
    if (typeIssue) addQualityIssue(quality, typeIssue, rowNumber, column.name);
  }
}

function sourceProfileGovernance(sourceId, syntheticOnly, sourceManifest) {
  const source = getDataSourceDefinition(sourceId);
  if (!source) fail("UNKNOWN_DATA_SOURCE", "Unknown source identifier: " + sourceId);
  if (syntheticOnly) {
    return {
      classification: "SYNTHETIC_ONLY",
      accessClass: "SYNTHETIC_ONLY",
      authorizationStatus: "NOT_APPLICABLE_SYNTHETIC",
      trainingEligibility: "SOFTWARE_PIPELINE_TEST_ONLY_NOT_CLINICAL_TRAINING"
    };
  }
  if (!sourceManifest || sourceManifest.source?.id !== sourceId ||
      sourceManifest.governance?.clinicalCoreWritebackAllowed !== false ||
      sourceManifest.governance?.institutionalImportAllowed !== false) {
    fail("SOURCE_STAGING_MANIFEST_REQUIRED", "Non-synthetic sources require their existing local staging manifest and both clinical write gates must remain false");
  }
  if (sourceManifest.source?.sourceVersion === undefined || !sourceManifest.package?.packageSha256 ||
      !["OPERATOR_ATTESTED_NOT_PROVIDER_VERIFIED", "NOT_REQUIRED"].includes(sourceManifest.provenance?.authorizationStatus)) {
    fail("SOURCE_STAGING_MANIFEST_INVALID", "Staging manifest lacks a pinned source package digest or required operator authorization state");
  }
  if (source.accessClass === "CREDENTIALLED_RESEARCH" &&
      sourceManifest.provenance.authorizationStatus !== "OPERATOR_ATTESTED_NOT_PROVIDER_VERIFIED") {
    fail("RESTRICTED_SOURCE_ATTESTATION_REQUIRED", "Credentialled research data must have the individual operator access attestation recorded at staging");
  }
  return {
    classification: source.dataPlane,
    accessClass: source.accessClass,
    authorizationStatus: sourceManifest.provenance.authorizationStatus,
    trainingEligibility: source.accessClass === "CREDENTIALLED_RESEARCH"
      ? "RESEARCH_TRAINING_SUBJECT_TO_DUA_PROTOCOL_AND_INSTITUTIONAL_REVIEW"
      : "RESEARCH_TRAINING_SUBJECT_TO_SOURCE_RIGHTS_AND_INSTITUTIONAL_REVIEW"
  };
}

async function readSyntheticManifest(root) {
  const path = join(root, "synthetic-manifest.json");
  let manifest;
  try {
    manifest = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    fail("SYNTHETIC_SOURCE_MANIFEST_REQUIRED", "Synthetic-only dataset build requires the generator's synthetic-manifest.json", { cause: error.message });
  }
  if (manifest.classification !== "SYNTHETIC_ONLY" ||
      manifest.containsRealPatientData !== false ||
      manifest.derivedFromRestrictedRows !== false) {
    fail("SYNTHETIC_SOURCE_GOVERNANCE_INVALID", "Synthetic input manifest does not declare a synthetic-only package");
  }
  return { path, manifest, sha256: await sha256File(path) };
}

function validateSplit(split) {
  const value = split ?? DEFAULT_SPLIT;
  for (const key of ["train", "validation", "test"]) {
    if (typeof value[key] !== "number" || !Number.isFinite(value[key]) || value[key] < 0 || value[key] > 1) {
      fail("INVALID_SPLIT_RATIO", "Split proportions must be finite numbers from 0 to 1");
    }
  }
  const sum = value.train + value.validation + value.test;
  if (Math.abs(sum - 1) > 1e-9) fail("INVALID_SPLIT_RATIO", "Train, validation and test proportions must sum to one");
  return { train: value.train, validation: value.validation, test: value.test };
}

async function validateSourceManifestFiles(sourceManifest, selectedFiles) {
  if (!sourceManifest) return;
  const staged = new Set((sourceManifest.provenance?.artifactLineage ?? []).map(item => item.sourceFileSha256));
  if (staged.size === 0) fail("SOURCE_STAGING_LINEAGE_MISSING", "Staging manifest has no original-file SHA-256 lineage entries");
  for (const file of selectedFiles) {
    if (!staged.has(file.sha256)) fail("SOURCE_FILE_NOT_IN_STAGED_PACKAGE", "Selected source file SHA-256 does not occur in the staging manifest", {
      relativePath: file.relativePath, sha256: file.sha256
    });
  }
}

export async function buildVersionedDataset({
  sourceId,
  sourceVersion,
  sourceRoot,
  tables,
  datasetOutputRoot = ".local/medflow-datasets",
  seed = 20261226,
  split = DEFAULT_SPLIT,
  stagingManifestPath = null,
  syntheticOnly = false,
  maxIdentityIndexEntries = MAX_IDENTITY_INDEX_ENTRIES
} = {}) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) fail("INVALID_SPLIT_SEED", "seed must be an unsigned 32-bit integer");
  if (!Number.isSafeInteger(maxIdentityIndexEntries) || maxIdentityIndexEntries < 1 || maxIdentityIndexEntries > MAX_IDENTITY_INDEX_ENTRIES) {
    fail("INVALID_IDENTITY_INDEX_LIMIT", "Identity index limit must be 1..2,000,000 entries");
  }
  if (typeof sourceVersion !== "string" || !sourceVersion.trim()) fail("SOURCE_VERSION_REQUIRED", "Pin the exact dataset version");
  const source = getDataSourceDefinition(sourceId);
  if (!source) fail("UNKNOWN_DATA_SOURCE", "Unknown source identifier: " + sourceId);
  const effectiveRoot = await resolveSourceRoot(sourceRoot, sourceId);
  const selectedTables = normalizeTableSelection(sourceId, tables);
  const versionSplit = validateSplit(split);
  const sourceSchema = await loadSourceSchema(sourceId);
  let stagingManifest = null;
  let sourceManifestDigest = null;
  let syntheticManifestDigest = null;
  let governance;

  if (syntheticOnly) {
    const synthetic = await readSyntheticManifest(effectiveRoot);
    stagingManifest = synthetic.manifest;
    syntheticManifestDigest = synthetic.sha256;
    governance = sourceProfileGovernance(sourceId, true, null);
  } else {
    if (!stagingManifestPath) fail("SOURCE_STAGING_MANIFEST_REQUIRED", "A local source staging manifest is required before building a versioned research dataset");
    const absoluteManifest = resolve(stagingManifestPath);
    stagingManifest = JSON.parse(await readFile(absoluteManifest, "utf8"));
    sourceManifestDigest = await sha256File(absoluteManifest);
    if (stagingManifest.source?.sourceVersion !== sourceVersion) fail("SOURCE_VERSION_MISMATCH", "Selected version does not match the pinned staging manifest");
    governance = sourceProfileGovernance(sourceId, false, stagingManifest);
  }

  const indexBuild = await buildIdentityIndexes(sourceId, effectiveRoot, maxIdentityIndexEntries, selectedTables, sourceSchema.schemas);
  const tableStats = [];
  const selectedFileInputs = [];
  for (const selected of selectedTables) {
    const definition = schemaTable(sourceSchema.schemas, sourceId, selected.module, selected.table);
    if (!definition) fail("SOURCE_TABLE_NOT_IN_PINNED_DDL", "Selected table does not exist in the pinned source schema", selected);
    const file = await findSourceFile(effectiveRoot, selected.module, selected.table);
    const quality = { issueCounts: {}, samples: [] };
    const primaryKeyColumns = definition.primaryKeys?.[0]?.columns ?? [];
    let groupSplitCounts = { train: 0, validation: 0, test: 0, context: 0 };
    const scan = await scanCsvFile(file.path, header => {
      const normalizedHeader = header.map(value => value.toLowerCase());
      const expectedColumns = definition.columns.map(column => column.name);
      if (normalizedHeader.length !== expectedColumns.length ||
          expectedColumns.some((value, index) => value !== normalizedHeader[index])) {
        fail("SOURCE_HEADER_DDL_MISMATCH", "CSV column names/order differ from the pinned source DDL", {
          table: selected.key, expectedColumns, actualColumns: normalizedHeader
        });
      }
    }, (row, rowNumber) => {
      sourceRecordIdentity(row, definition, rowNumber);
      const person = resolvePersonEntity(sourceId, row, indexBuild.indexes);
      const assigned = splitForEntity(person.id, seed, versionSplit);
      groupSplitCounts[assigned] += 1;
      validateRow(row, definition, rowNumber, quality);
    });
    const after = await stat(file.path);
    if (after.size !== scan.sizeBytes) fail("SOURCE_FILE_CHANGED_DURING_BUILD", "Source table size changed while the streaming dataset was being built");
    const fileEntry = {
      module: selected.module,
      table: selected.table,
      key: selected.key,
      relativePath: file.relativePath,
      sha256: scan.sha256,
      sizeBytes: scan.sizeBytes,
      rowCount: scan.rowCount
    };
    selectedFileInputs.push(fileEntry);
    tableStats.push({
      ...fileEntry,
      columnCount: scan.header.length,
      primaryKeyColumns,
      sourcePrimaryKeyDeclared: primaryKeyColumns.length > 0,
      identityMethod: primaryKeyColumns.length ? "SOURCE_DDL_PRIMARY_KEY" : "SOURCE_FILE_ROW_ORDINAL",
      groupKeyPolicy: sourceId === "mimic_iv"
        ? "subject_id; fallback hadm_id/stay_id lookup; unlinked dimension rows=CONTEXT"
        : "uniquePid; patientUnitStayID lookup to patient.uniquePid; unlinked dimension rows=CONTEXT",
      splitCounts: groupSplitCounts,
      quality: {
        gate: Object.values(quality.issueCounts).length ? "REQUIRES_REVIEW" : "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED",
        issueCounts: quality.issueCounts,
        samples: quality.samples,
        globalPrimaryKeyUniqueness: "NOT_CHECKED_IN_STREAMING_V0_1",
        foreignKeys: "NOT_CHECKED_IN_STREAMING_V0_1"
      },
      timeModel: sourceId === "mimic_iv"
        ? "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE"
        : "SOURCE_RELATIVE_MINUTES_FROM_PATIENT_UNIT_STAY_ADMISSION"
    });
  }
  await validateSourceManifestFiles(syntheticOnly ? null : stagingManifest, [...selectedFileInputs, ...indexBuild.inputFiles]);

  const identityInputFiles = indexBuild.inputFiles.map(({ module, table, relativePath, sha256: digest, sizeBytes }) => ({
    module, table, relativePath, sha256: digest, sizeBytes
  })).sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  const sourceFileInputs = [...selectedFileInputs.map(item => ({
    module: item.module, table: item.table, relativePath: item.relativePath, sha256: item.sha256, sizeBytes: item.sizeBytes
  })), ...identityInputFiles]
    .filter((item, index, all) => all.findIndex(other => other.relativePath === item.relativePath) === index)
    .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  const versionInputs = {
    pipelineVersion: VERSIONED_DATASET_PIPELINE_VERSION,
    canonicalRowSchema: CANONICAL_ROW_SCHEMA,
    sourceId,
    sourceVersion,
    sourcePackageSha256: stagingManifest.package?.packageSha256 ?? null,
    sourceSchemaVersion: sourceSchema.sourceSchemaVersion,
    schemaSnapshots: sourceSchema.snapshots,
    sourceFiles: sourceFileInputs,
    tables: selectedTables.map(item => item.key),
    splitAlgorithm: "SHA256_GROUPED_PATIENT_V1",
    splitSeed: seed,
    splitRatios: versionSplit
  };
  const datasetVersion = sha256(canonicalJson(versionInputs));
  const outputRoot = resolve(datasetOutputRoot);
  await mkdir(outputRoot, { recursive: true });
  const finalDir = join(outputRoot, datasetVersion);
  try {
    const existing = JSON.parse(await readFile(join(finalDir, "dataset-manifest.json"), "utf8"));
    if (existing.datasetVersion !== datasetVersion) fail("DATASET_VERSION_DIRECTORY_CONFLICT", "Existing dataset directory does not match its content-addressed version");
    return { status: "ALREADY_BUILT", datasetVersion, datasetDirectory: finalDir, manifest: existing };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const temporaryDir = finalDir + ".tmp-" + process.pid + "-" + Date.now();
  await mkdir(join(temporaryDir, "indexes"), { recursive: true });
  try {
    const indexPath = join(temporaryDir, "indexes", "entity-index.jsonl.gz");
    const identityIndex = await writeIdentityIndex(indexPath, indexBuild.indexes);
    const manifest = {
      schemaVersion: DATASET_MANIFEST_SCHEMA,
      datasetVersion,
      generatedAt: new Date().toISOString(),
      classification: governance.classification,
      source: {
        id: sourceId,
        name: source.name,
        version: sourceVersion,
        accessClass: source.accessClass,
        dataPlane: source.dataPlane,
        sourcePackageSha256: stagingManifest.package?.packageSha256 ?? null,
        stagingManifestSha256: sourceManifestDigest,
        syntheticSourceManifestSha256: syntheticManifestDigest
      },
      canonical: {
        rowSchema: CANONICAL_ROW_SCHEMA,
        rowValueEncoding: "SOURCE_TEXT_PRESERVED_NULLABLE_STRINGS",
        eventLabels: "NOT_INFERRED",
        sourceTemporalSemantics: sourceId === "mimic_iv"
          ? "De-identified source timestamps without timezone; never coerced to UTC."
          : "Minute offsets remain relative to patientUnitStayID; offsets from different unit stays are not compared."
      },
      split: {
        algorithm: "SHA256_GROUPED_PATIENT_V1",
        seed,
        ratios: versionSplit,
        grouping: sourceId === "mimic_iv" ? "subject_id" : "uniquePid",
        guarantee: "All rows resolved to the same source person identifier are assigned to one split across selected tables."
      },
      schema: {
        sourceSchemaVersion: sourceSchema.sourceSchemaVersion,
        snapshotSha256: sourceSchema.snapshots
      },
      identityIndex: {
        relativePath: "indexes/entity-index.jsonl.gz",
        sha256: identityIndex.sha256,
        sizeBytes: identityIndex.sizeBytes,
        entries: indexBuild.indexStats.entries,
        sourceTables: indexBuild.indexStats.sourceTables,
        sourceFiles: identityInputFiles
      },
      tables: tableStats,
      quality: {
        status: tableStats.some(item => item.quality.gate === "REQUIRES_REVIEW")
          ? "REQUIRES_REVIEW"
          : "STRUCTURAL_PASS_RELATIONAL_VALIDATION_REQUIRED",
        checks: ["PINNED_DDL_HEADER_ORDER", "CSV_ROW_WIDTH", "DDL_NOT_NULL", "DDL_BASIC_TYPE_FORMAT", "PRIMARY_KEY_PRESENCE", "SOURCE_SHA256"],
        notChecked: ["GLOBAL_PRIMARY_KEY_DUPLICATES", "CROSS_TABLE_FOREIGN_KEYS", "CLINICAL_CORRECTNESS", "CLINICAL_LABEL_VALIDITY", "OUTCOME_LEAKAGE_REVIEW"]
      },
      governance: {
        ...governance,
        institutionalImportAllowed: false,
        clinicalCoreWritebackAllowed: false,
        modelTrainingStatus: "NOT_ASSESSED",
        clinicalPredictionTrainingAllowed: false,
        labelMappingStatus: "NOT_CONFIGURED",
        researchProtocolAndInstitutionalApprovalRequired: true
      },
      storage: {
        originalSourceFilesCopied: false,
        canonicalRowsMaterialized: false,
        onlyDerivedArtifact: "PATIENT_IDENTITY_LOOKUP_INDEX",
        identityIndexBytes: identityIndex.sizeBytes,
        sourceFilesAreReadDirectlyByDataLoader: true
      },
      versionInputs
    };
    await writeFile(join(temporaryDir, "dataset-manifest.json"), JSON.stringify(manifest, null, 2) + "\n", {
      encoding: "utf8", flag: "wx", mode: 0o600
    });
    await rename(temporaryDir, finalDir);
    return { status: "BUILT", datasetVersion, datasetDirectory: finalDir, manifest };
  } catch (error) {
    await rm(temporaryDir, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export async function readVersionedDatasetManifest(manifestPath) {
  const absolute = resolve(manifestPath);
  const manifest = JSON.parse(await readFile(absolute, "utf8"));
  if (manifest.schemaVersion !== DATASET_MANIFEST_SCHEMA ||
      !HASH_RE.test(manifest.datasetVersion || "") ||
      !manifest.versionInputs || sha256(canonicalJson(manifest.versionInputs)) !== manifest.datasetVersion) {
    fail("DATASET_MANIFEST_VERSION_INVALID", "Dataset manifest schema or content-addressed version is invalid");
  }
  return { absolutePath: absolute, datasetDirectory: dirname(absolute), manifest };
}

function validateBatchSize(batchSize) {
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
    fail("INVALID_MINI_BATCH_SIZE", "Mini-batch size must be an integer from 1 to " + MAX_BATCH_SIZE);
  }
}

export async function* iterateMiniBatches({
  manifestPath,
  sourceRoot,
  table,
  split = "train",
  batchSize = 128,
  allowQualityFailures = false,
  maxIdentityIndexEntries = MAX_IDENTITY_INDEX_ENTRIES
} = {}) {
  validateBatchSize(batchSize);
  if (!["train", "validation", "test", "context"].includes(split)) fail("INVALID_DATASET_SPLIT", "Split must be train, validation, test or context");
  const loaded = await readVersionedDatasetManifest(manifestPath);
  const manifest = loaded.manifest;
  if (manifest.quality.status === "REQUIRES_REVIEW" && !allowQualityFailures) {
    const issues = manifest.tables.filter(item => item.quality?.gate === "REQUIRES_REVIEW").map(item => ({
      table: item.key, issueCounts: item.quality.issueCounts, samples: item.quality.samples
    }));
    fail("DATASET_QUALITY_GATE_BLOCKED", "Dataset contains DDL/type/nullability issues: " + JSON.stringify(issues), issues);
  }
  const tableEntry = manifest.tables.find(item => item.key === String(table).toLowerCase());
  if (!tableEntry) fail("DATASET_TABLE_NOT_SELECTED", "Requested table is not part of this immutable dataset version");
  const root = await resolveSourceRoot(sourceRoot, manifest.source.id);
  const sourcePath = resolve(root, tableEntry.relativePath);
  const relativePath = relative(root, sourcePath);
  if (relativePath === ".." || relativePath.startsWith(".." + sep)) fail("SOURCE_PATH_ESCAPE", "Dataset table path escapes the provided source root");
  const indexPath = resolve(loaded.datasetDirectory, manifest.identityIndex.relativePath);
  const loadedIndex = await loadIdentityIndex(indexPath, manifest.identityIndex.sha256, maxIdentityIndexEntries);
  const definition = await loadSourceSchema(manifest.source.id);
  const tableDef = schemaTable(definition.schemas, manifest.source.id, tableEntry.module, tableEntry.table);
  if (!tableDef) fail("DATASET_DDL_TABLE_MISSING", "Pinned source DDL no longer contains the dataset table");
  let batch = [];
  let batchNumber = 0;
  let sourceRows = 0;
  let selectedRows = 0;
  const quality = { issueCounts: {}, samples: [] };
  const file = createHashedCsvStream(sourcePath);
  let header = null;
  for await (const cells of parseCsvRecords(file.readable)) {
    if (header === null) {
      header = cells.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "").trim().toLowerCase() : value.trim().toLowerCase());
      const expected = tableDef.columns.map(column => column.name);
      if (header.length !== expected.length || expected.some((value, index) => value !== header[index])) {
        fail("SOURCE_HEADER_DDL_MISMATCH", "Source header does not match the versioned dataset's pinned DDL order");
      }
      continue;
    }
    sourceRows += 1;
    if (cells.length !== header.length) fail("CSV_ROW_WIDTH_MISMATCH", "Source row width changed after dataset versioning", { rowNumber: sourceRows });
    const row = lowerObject(header, cells);
    const identity = sourceRecordIdentity(row, tableDef, sourceRows);
    const person = resolvePersonEntity(manifest.source.id, row, loadedIndex.indexes);
    const rowSplit = splitForEntity(person.id, manifest.split.seed, manifest.split.ratios);
    validateRow(row, tableDef, sourceRows, quality);
    if (rowSplit !== split) continue;
    selectedRows += 1;
    const temporal = temporalProjection(manifest.source.id, tableEntry.table, row);
    const recordId = sha256([
      manifest.datasetVersion, tableEntry.key, tableEntry.sha256,
      identity.sourceRecordKey, String(sourceRows)
    ].join("\u001f"));
    batch.push({
      schemaVersion: CANONICAL_ROW_SCHEMA,
      recordId,
      datasetVersion: manifest.datasetVersion,
      source: {
        id: manifest.source.id,
        version: manifest.source.version,
        module: tableEntry.module,
        table: tableEntry.table,
        recordKey: identity.sourceRecordKey,
        primaryKeyColumns: identity.primaryKeyColumns,
        identityMethod: identity.identityMethod
      },
      entity: { type: person.id === null ? "UNASSIGNED" : "PERSON", id: person.id, resolution: person.method },
      split: rowSplit,
      temporal,
      values: row,
      supervision: { status: "NOT_CONFIGURED", targetFields: [] },
      provenance: {
        sourceFileRelativePath: tableEntry.relativePath,
        sourceFileSha256: tableEntry.sha256,
        sourceRowNumber: sourceRows
      }
    });
    if (batch.length === batchSize) {
      batchNumber += 1;
      yield {
        kind: "batch",
        datasetVersion: manifest.datasetVersion,
        sourceTable: tableEntry.key,
        split,
        batchNumber,
        recordCount: batch.length,
        records: batch,
        sourceHashVerified: false
      };
      batch = [];
    }
  }
  const finalDigest = file.sha256;
  const finalBytes = file.bytes;
  if (finalDigest !== tableEntry.sha256 || finalBytes !== tableEntry.sizeBytes) {
    fail("SOURCE_FILE_SHA256_MISMATCH", "Source table bytes no longer match the immutable dataset version");
  }
  if (batch.length) {
    batchNumber += 1;
    yield {
      kind: "batch",
      datasetVersion: manifest.datasetVersion,
      sourceTable: tableEntry.key,
      split,
      batchNumber,
      recordCount: batch.length,
      records: batch,
      sourceHashVerified: true
    };
  }
  const qualityIssueCount = Object.values(quality.issueCounts).reduce((sum, count) => sum + count, 0);
  yield {
    kind: "complete",
    datasetVersion: manifest.datasetVersion,
    sourceTable: tableEntry.key,
    split,
    batches: batchNumber,
    selectedRows,
    sourceRows,
    qualityIssueCount,
    sourceHashVerified: true
  };
}

export async function runDatasetBatchAudit(options) {
  let batches = 0;
  let rows = 0;
  let completion = null;
  let firstRecord = null;
  let maxRecordsInBatch = 0;
  for await (const item of iterateMiniBatches(options)) {
    if (item.kind === "complete") {
      completion = item;
      continue;
    }
    batches += 1;
    rows += item.recordCount;
    maxRecordsInBatch = Math.max(maxRecordsInBatch, item.recordCount);
    if (!firstRecord && item.records.length) firstRecord = item.records[0];
  }
  return {
    datasetVersion: completion?.datasetVersion ?? null,
    sourceTable: completion?.sourceTable ?? null,
    split: completion?.split ?? null,
    batches,
    rows,
    maxRecordsInBatch,
    sourceRowsScanned: completion?.sourceRows ?? 0,
    sourceSha256Verified: completion?.sourceHashVerified ?? false,
    temporalSemantics: firstRecord?.temporal?.basis ?? null,
    supervision: "NOT_CONFIGURED_NO_LABELS_INFERRED"
  };
}
