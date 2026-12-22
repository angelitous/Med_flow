import { constants } from "node:fs";
import { access, readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseYamlObjectList } from "./architecture-conformance.mjs";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const DEFAULT_ROOT = resolve(dirname(SCRIPT_PATH), "..");

async function walkFiles(root) {
  const output = [];
  async function visit(path) {
    let entries;
    try { entries = await readdir(path, { withFileTypes: true }); }
    catch (error) { if (error.code === "ENOENT") return; throw error; }
    for (const entry of entries) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile()) output.push(child);
    }
  }
  await visit(root);
  return output.sort();
}

function normalizePath(path) {
  return path.replaceAll("\\", "/").replace(/^\.\//, "");
}
function normalizeTableName(value) {
  return value.replaceAll('"', "").replaceAll(/\s+/g, "").toLowerCase();
}
function addError(errors, message) { errors.push(message); }
function addWarning(warnings, message) { warnings.push(message); }

function matchModule(sourcePath, modules) {
  const matches = [];
  for (const module of modules) for (const candidate of module.paths ?? []) {
    const normalized = normalizePath(candidate);
    if (sourcePath === normalized || sourcePath.startsWith(normalized + "/")) {
      matches.push({ module, specificity: normalized.length });
    }
  }
  matches.sort((a, b) => b.specificity - a.specificity);
  return matches[0]?.module ?? null;
}

function collectModuleSpecifiers(source) {
  const output = [];
  const patterns = [
    /\b(?:import|export)\s+(?:[^;]*?\s+from\s+)?(["'])([^"']+)\1/g,
    /\bimport\s*\(\s*(["'])([^"']+)\1\s*\)/g
  ];
  for (const pattern of patterns) for (const match of source.matchAll(pattern)) {
    output.push({ specifier: match[2], index: match.index });
  }
  return output;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
}

function collectJsStringFragments(source) {
  const fragments = [];
  let index = 0;
  while (index < source.length) {
    if (source.startsWith("//", index)) {
      const end = source.indexOf("\n", index + 2);
      index = end === -1 ? source.length : end + 1;
      continue;
    }
    if (source.startsWith("/*", index)) {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 2;
      continue;
    }

    const quote = source[index];
    if (quote !== "`" && quote !== "'" && quote !== '"') {
      index += 1;
      continue;
    }

    const start = index;
    index += 1;
    let value = "";
    while (index < source.length) {
      const character = source[index];
      if (character === "\\") {
        value += source.slice(index, index + 2);
        index += 2;
        continue;
      }
      if (character === quote) {
        index += 1;
        break;
      }
      value += character;
      index += 1;
    }
    fragments.push({ value, index: start });
  }
  return fragments;
}

export function collectSqlWriteTargets(source) {
  const output = [];
  const pattern = /^\\s*(?:(?:--[^\\n]*\\n)\\s*)*(INSERT\\s+INTO|UPDATE|DELETE\\s+FROM|MERGE\\s+INTO)\\s+((?:"[^"]+"|[a-z_][a-z0-9_$]*)(?:\\s*\\.\\s*(?:"[^"]+"|[a-z_][a-z0-9_$]*))?)/i;
  for (const fragment of collectJsStringFragments(source)) {
    const match = pattern.exec(fragment.value);
    if (!match) continue;
    const operationText = match[1].toUpperCase();
    const operation = operationText.startsWith("INSERT") ? "INSERT"
      : operationText.startsWith("DELETE") ? "DELETE"
      : operationText.startsWith("MERGE") ? "MERGE" : "UPDATE";
    output.push({
      operation,
      table: normalizeTableName(match[2]),
      line: source.slice(0, fragment.index).split("\\n").length
    });
  }
  return output;
}
function collectMigrationDdlTargets(source) {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*--.*$/gm, " ");
  const output = [];
  const pattern = /\b(CREATE\s+TABLE|ALTER\s+TABLE|DROP\s+TABLE)\s+(?:(?:IF\s+NOT\s+EXISTS|IF\s+EXISTS)\s+)?(?:ONLY\s+)?((?:"[^"]+"|[a-z_][a-z0-9_$]*)(?:\s*\.\s*(?:"[^"]+"|[a-z_][a-z0-9_$]*|%[a-z]))?)/gi;
  for (const match of withoutComments.matchAll(pattern)) {
    const raw = match[2];
    if (raw.includes("%")) continue;
    const statement = match[1].toUpperCase().startsWith("CREATE") ? "CREATE"
      : match[1].toUpperCase().startsWith("DROP") ? "DROP" : "ALTER";
    output.push({
      statement,
      table: normalizeTableName(raw),
      line: withoutComments.slice(0, match.index).split("\n").length
    });
  }
  return output;
}

function hasExplicitRls(migrationText, tableName, mode) {
  if (mode === "dynamic_schema") {
    const schema = tableName.split(".")[0];
    const enable = new RegExp("ALTER\\s+TABLE\\s+" + escapeRegExp(schema) + "\\.%I\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY", "i");
    const force = new RegExp("ALTER\\s+TABLE\\s+" + escapeRegExp(schema) + "\\.%I\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY", "i");
    return enable.test(migrationText) && force.test(migrationText);
  }
  const escaped = escapeRegExp(tableName);
  const enable = new RegExp("\\bALTER\\s+TABLE\\s+" + escaped + "\\s+ENABLE\\s+ROW\\s+LEVEL\\s+SECURITY\\b", "i");
  const force = new RegExp("\\bALTER\\s+TABLE\\s+" + escaped + "\\s+FORCE\\s+ROW\\s+LEVEL\\s+SECURITY\\b", "i");
  return enable.test(migrationText) && force.test(migrationText);
}

export function inspectSourceAndSqlOwnership({ sourcePath, sourceModule, source, tables, sqlExceptions }) {
  const errors = [];
  const warnings = [];
  if (!sourceModule || sourceModule.kind === "test_support") return { errors, warnings, writes: 0 };

  const byName = new Map(tables.map(table => [table.name, table]));
  const usedExceptions = new Set();
  const writes = collectSqlWriteTargets(source);
  for (const write of writes) {
    if (!write.table.includes(".")) {
      addError(errors, sourcePath + ":" + write.line + " uses unqualified SQL write target " + write.table + ".");
      continue;
    }
    const table = byName.get(write.table);
    if (!table) {
      addError(errors, sourcePath + ":" + write.line + " writes to unmapped table " + write.table + ".");
      continue;
    }

    if (table.owner_context === "platform_shared" && table.shared_write_surface === true) {
      if (["domain", "platform"].includes(sourceModule.kind)) continue;
      addError(errors, sourcePath + ":" + write.line + " (" + sourceModule.kind +
        ") writes directly to shared infrastructure table " + write.table +
        "; inbound/composition/outbound adapters must use an owning application port.");
      continue;
    }

    if (["domain", "outbound_adapter"].includes(sourceModule.kind) &&
        sourceModule.context === table.owner_context) continue;

    const exceptionIndex = sourceModule.kind === "domain" ? sqlExceptions.findIndex(exception =>
      exception.source_path === sourcePath &&
      exception.operation === write.operation &&
      exception.table === write.table &&
      exception.from_context === sourceModule.context &&
      exception.to_context === table.owner_context
    ) : -1;
    if (exceptionIndex >= 0) {
      usedExceptions.add(exceptionIndex);
      addWarning(warnings, "TRANSITIONAL SQL WRITE: " + sourcePath + ":" + write.line + " " +
        write.operation + " " + write.table + " — " + sqlExceptions[exceptionIndex].reason);
    } else {
      const moduleLabel = sourceModule.context ?? sourceModule.kind;
      addError(errors, sourcePath + ":" + write.line + " " + write.operation + " " + write.table +
        " violates table ownership; module owner is " + moduleLabel +
        " but table owner is " + table.owner_context + ".");
    }
  }

  sqlExceptions.forEach((exception, index) => {
    if (exception.source_path === sourcePath && !usedExceptions.has(index)) {
      addError(errors, "Stale SQL ownership exception is no longer exercised: " +
        exception.source_path + " " + exception.operation + " " + exception.table + ".");
    }
  });
  return { errors, warnings, writes: writes.length };
}
export function inspectModuleImportBoundary({
  sourcePath,
  targetPath,
  sourceModule,
  targetModule,
  contextIndex,
  importExceptions
}) {
  const errors = [];
  const warnings = [];
  const usedExceptionIndices = [];

  if (targetModule.kind === "test_support" &&
      !["test_support", "composition_root"].includes(sourceModule.kind)) {
    addError(errors, sourcePath + " imports test-support module " + targetModule.id + " (" + targetPath + ").");
    return { errors, warnings, usedExceptionIndices };
  }

  if (sourceModule.kind === "domain" &&
      ["inbound_adapter", "outbound_adapter"].includes(targetModule.kind)) {
    addError(errors, "Domain module " + sourceModule.id + " must depend on ports/contracts, not adapter implementation " +
      targetModule.id + " (" + targetPath + ").");
    return { errors, warnings, usedExceptionIndices };
  }

  if (["test_support", "composition_root", "inbound_adapter"].includes(sourceModule.kind)) {
    return { errors, warnings, usedExceptionIndices };
  }

  if (sourceModule.kind === "outbound_adapter") {
    if (targetModule.kind === "domain" && sourceModule.context !== targetModule.context) {
      addError(errors, "Outbound adapter " + sourceModule.id + " may only depend on its owning domain's ports; found " +
        targetModule.id + " (" + targetPath + ").");
    }
    return { errors, warnings, usedExceptionIndices };
  }

  if (sourceModule.kind === "platform" && targetModule.kind === "domain") {
    addError(errors, "Platform module " + sourceModule.id + " must not depend on domain module " +
      targetModule.id + " (" + targetPath + ").");
    return { errors, warnings, usedExceptionIndices };
  }

  if (sourceModule.kind !== "domain" || targetModule.kind !== "domain") {
    return { errors, warnings, usedExceptionIndices };
  }

  if (sourceModule.context === targetModule.context) {
    return { errors, warnings, usedExceptionIndices };
  }

  const allowedDependencies = contextIndex.get(sourceModule.context)?.dependencies ?? [];
  if (allowedDependencies.includes(targetModule.context)) {
    return { errors, warnings, usedExceptionIndices };
  }

  const exceptionIndex = importExceptions.findIndex(exception =>
    exception.source_path === sourcePath &&
    exception.target_path === targetPath &&
    exception.from_context === sourceModule.context &&
    exception.to_context === targetModule.context
  );
  if (exceptionIndex >= 0) {
    usedExceptionIndices.push(exceptionIndex);
    addWarning(warnings, "TRANSITIONAL MODULE IMPORT: " + sourcePath + " -> " + targetPath +
      " — " + importExceptions[exceptionIndex].reason);
  } else {
    addError(errors, "Undeclared cross-context import: " + sourcePath + " (" + sourceModule.context +
      ") -> " + targetPath + " (" + targetModule.context + ").");
  }
  return { errors, warnings, usedExceptionIndices };
}

export async function runBoundaryConformance(root = DEFAULT_ROOT) {
  const errors = [];
  const warnings = [];
  const read = path => readFile(join(root, path), "utf8");
  const registry = JSON.parse(await read("docs/architecture/module-and-table-ownership.json"));
  const capabilityMap = await read("docs/architecture/enterprise-capability-map.yaml");
  const contexts = parseYamlObjectList(capabilityMap, "bounded_contexts") ?? [];
  const contextIndex = new Map(contexts.map(context => [context.id, context]));
  const modules = registry.source_modules ?? [];
  const tables = registry.tables ?? [];
  const sqlExceptions = registry.legacy_sql_write_exceptions ?? [];
  const importExceptions = registry.legacy_import_exceptions ?? [];

  const moduleIds = new Set();
  const declaredPaths = new Set();
  for (const module of modules) {
    if (!module.id || moduleIds.has(module.id)) addError(errors, "Source module id is missing or duplicated: " + module.id);
    moduleIds.add(module.id);
    if (!["domain", "platform", "inbound_adapter", "outbound_adapter", "test_support", "composition_root"].includes(module.kind)) {
      addError(errors, "Source module " + module.id + " has invalid kind " + module.kind + ".");
    }
    if (module.kind === "domain" && !contextIndex.has(module.context)) {
      addError(errors, "Source module " + module.id + " references unknown bounded context " + module.context + ".");
    }
    for (const path of module.paths ?? []) {
      const normalized = normalizePath(path);
      if (declaredPaths.has(normalized)) addError(errors, "Source path is assigned more than once: " + normalized + ".");
      declaredPaths.add(normalized);
      try { await access(resolve(root, normalized), constants.R_OK); }
      catch { addError(errors, "Declared source ownership path does not exist: " + normalized + "."); }
    }
  }

  const jsFiles = (await walkFiles(join(root, "src"))).filter(path => path.endsWith(".js"));
  const sourceRecords = [];
  for (const absolutePath of jsFiles) {
    const sourcePath = normalizePath(relative(root, absolutePath));
    const module = matchModule(sourcePath, modules);
    if (!module) {
      addError(errors, "Unassigned first-party source file: " + sourcePath + ".");
      continue;
    }
    sourceRecords.push({ absolutePath, sourcePath, module, source: await readFile(absolutePath, "utf8") });
  }

  const usedImportExceptions = new Set();
  let importCount = 0;
  const srcRoot = resolve(root, "src");
  for (const record of sourceRecords) {
    for (const item of collectModuleSpecifiers(record.source)) {
      if (!item.specifier.startsWith(".")) continue;
      const absoluteTarget = resolve(dirname(record.absolutePath), item.specifier);
      const relativeTarget = relative(srcRoot, absoluteTarget);
      if (relativeTarget === ".." || relativeTarget.startsWith("../")) continue;
      const targetPath = normalizePath(relative(root, absoluteTarget));
      const targetModule = matchModule(targetPath, modules);
      if (!targetModule) {
        addError(errors, record.sourcePath + " imports unassigned source path " + targetPath + ".");
        continue;
      }
      importCount += 1;
      const boundary = inspectModuleImportBoundary({
        sourcePath: record.sourcePath,
        targetPath,
        sourceModule: record.module,
        targetModule,
        contextIndex,
        importExceptions
      });
      errors.push(...boundary.errors);
      warnings.push(...boundary.warnings);
      boundary.usedExceptionIndices.forEach(index => {
        usedImportExceptions.add(index);
      });
    }
  }

  importExceptions.forEach((exception, index) => {
    if (!usedImportExceptions.has(index)) addError(errors, "Stale module import exception is no longer exercised: " +
      exception.source_path + " -> " + exception.target_path + ".");
  });

  const tableNames = new Set();
  for (const table of tables) {
    if (!table.name || tableNames.has(table.name)) addError(errors, "Database table name is missing or duplicated: " + table.name);
    tableNames.add(table.name);
    if (table.owner_context !== "platform_shared" && !contextIndex.has(table.owner_context)) {
      addError(errors, "Table " + table.name + " references unknown owner context " + table.owner_context + ".");
    }
    if (table.tenant_scoped !== true) addError(errors, "Table " + table.name + " must explicitly declare tenant_scoped: true.");
    if (!["explicit", "dynamic_schema"].includes(table.rls_mode)) addError(errors, "Table " + table.name + " must declare a supported RLS verification mode.");
    if (table.owner_context === "platform_shared" && table.shared_write_surface !== true) {
      addError(errors, "Platform-shared table " + table.name + " must explicitly declare shared_write_surface: true.");
    }
  }

  const migrationFiles = (await walkFiles(join(root, "db/migrations"))).filter(path => path.endsWith(".sql"));
  const migrationText = [];
  const createdTables = new Map();
  let ddlReferenceCount = 0;
  for (const absolutePath of migrationFiles) {
    const migrationPath = normalizePath(relative(root, absolutePath));
    const source = await readFile(absolutePath, "utf8");
    migrationText.push(source);
    for (const target of collectMigrationDdlTargets(source)) {
      ddlReferenceCount += 1;
      if (!target.table.includes(".")) {
        addError(errors, migrationPath + ":" + target.line + " uses unqualified " + target.statement + " TABLE target " + target.table + ".");
        continue;
      }
      if (!tableNames.has(target.table)) {
        addError(errors, migrationPath + ":" + target.line + " references unmapped DDL table " + target.table + ".");
        continue;
      }
      if (target.statement === "CREATE") {
        if (createdTables.has(target.table)) addError(errors, "Table " + target.table + " is created more than once (" +
          createdTables.get(target.table) + " and " + migrationPath + ").");
        else createdTables.set(target.table, migrationPath);
      }
    }
  }

  const allMigrations = migrationText.join("\n");
  for (const table of tables) {
    if (!createdTables.has(table.name)) {
      addError(errors, "Owned table " + table.name + " has no static CREATE TABLE migration in db/migrations/.");
      continue;
    }
    if (table.tenant_scoped && !hasExplicitRls(allMigrations, table.name, table.rls_mode)) {
      addError(errors, "Tenant-scoped table " + table.name + " is missing verifiable ENABLE and FORCE ROW LEVEL SECURITY statements.");
    }
  }

  for (const record of sourceRecords) {
    const result = inspectSourceAndSqlOwnership({
      sourcePath: record.sourcePath,
      sourceModule: record.module,
      source: record.source,
      tables,
      sqlExceptions
    });
    errors.push(...result.errors);
    warnings.push(...result.warnings);
  }

  return {
    errors,
    warnings: [...new Set(warnings)],
    counts: {
      sourceFiles: jsFiles.length,
      mappedSourceFiles: sourceRecords.length,
      sourceImports: importCount,
      databaseTables: tables.length,
      createdDatabaseTables: createdTables.size,
      migrationFiles: migrationFiles.length,
      migrationDdlReferences: ddlReferenceCount
    }
  };
}

async function main() {
  const result = await runBoundaryConformance();
  if (result.errors.length) {
    process.stderr.write("MEDFLOW MODULE / SQL OWNERSHIP CONFORMANCE: FAIL\n");
    for (const error of result.errors) process.stderr.write("- " + error + "\n");
    process.stderr.write("\nChecked " + result.counts.sourceFiles + " source files, " +
      result.counts.databaseTables + " table ownership records and " +
      result.counts.migrationFiles + " migrations.\n");
    process.exitCode = 1;
    return;
  }
  process.stdout.write("MEDFLOW MODULE / SQL OWNERSHIP CONFORMANCE: PASS\n" +
    "- mapped source modules: " + result.counts.mappedSourceFiles + "\n" +
    "- internal source imports: " + result.counts.sourceImports + "\n" +
    "- owned PostgreSQL tables: " + result.counts.databaseTables + "\n" +
    "- migration files: " + result.counts.migrationFiles + "\n" +
    "- migration DDL references: " + result.counts.migrationDdlReferences + "\n");
  for (const warning of result.warnings) process.stdout.write("WARN " + warning + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT_PATH) {
  main().catch(error => {
    process.stderr.write("MEDFLOW MODULE / SQL OWNERSHIP CONFORMANCE: ERROR\n" +
      (error.stack ?? error.message) + "\n");
    process.exitCode = 1;
  });
}
