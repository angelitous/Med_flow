const IDENTIFIER = /^(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))/;

function unquoteIdentifier(value) {
  const trimmed = value.trim();
  const match = trimmed.match(IDENTIFIER);
  if (!match) throw new TypeError("Unsupported SQL identifier: " + value);
  return (match[1] ?? match[2]).toLowerCase();
}

function stripSqlComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/^\s*--.*$/gm, "");
}

function splitTopLevel(value) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (character === quote) {
        if (value[index + 1] === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (character === "," && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  const tail = value.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

function readBalancedParentheses(sql, openIndex) {
  let depth = 0;
  let quote = null;
  for (let index = openIndex; index < sql.length; index += 1) {
    const character = sql[index];
    if (quote) {
      if (character === quote) {
        if (sql[index + 1] === quote) index += 1;
        else quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "(") depth += 1;
    else if (character === ")") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new TypeError("Unterminated SQL parenthesized clause");
}

function parseTableIdentifier(identifier, defaultSchema) {
  const components = identifier.split(".");
  if (components.length === 1) return { schema: defaultSchema, table: unquoteIdentifier(components[0]) };
  if (components.length === 2) return { schema: unquoteIdentifier(components[0]), table: unquoteIdentifier(components[1]) };
  throw new TypeError("Unsupported qualified table identifier: " + identifier);
}

function parseSqlType(declaration) {
  const match = declaration.trim().match(/^(DOUBLE\s+PRECISION|CHARACTER\s+VARYING|TIMESTAMP(?:\s+WITH(?:OUT)?\s+TIME\s+ZONE)?|TIME(?:\s+WITH(?:OUT)?\s+TIME\s+ZONE)?|[A-Z][A-Z0-9_]*)(?:\s*\(([^)]*)\))?/i);
  if (!match) throw new TypeError("Unsupported PostgreSQL column type: " + declaration);
  let type = match[1].replace(/\s+/g, " ").toLowerCase();
  const args = match[2] === undefined ? [] : match[2].split(",").map(item => Number(item.trim()));
  if (type === "int" || type === "int4" || type === "serial") type = "integer";
  if (type === "int2" || type === "smallserial") type = "smallint";
  if (type === "int8" || type === "bigserial") type = "bigint";
  if (type === "float8" || type === "double precision" || type === "float") type = "double precision";
  if (type === "float4" || type === "real") type = "real";
  if (type === "character varying") type = "varchar";
  if (type === "decimal") type = "numeric";
  if (type === "bool") type = "boolean";
  return { type, args };
}

function parseColumnDefinition(fragment) {
  const match = fragment.trim().match(/^("(?:""|[^"])*"|[A-Za-z_][A-Za-z0-9_$]*)\s+([\s\S]+)$/);
  if (!match) return null;
  const name = unquoteIdentifier(match[1]);
  const declaration = match[2].trim();
  const parsedType = parseSqlType(declaration);
  const tail = declaration.slice(declaration.match(/^(DOUBLE\s+PRECISION|CHARACTER\s+VARYING|TIMESTAMP(?:\s+WITH(?:OUT)?\s+TIME\s+ZONE)?|TIME(?:\s+WITH(?:OUT)?\s+TIME\s+ZONE)?|[A-Z][A-Z0-9_]*)(?:\s*\([^)]*\))?/i)[0].length);
  return {
    name,
    type: parsedType.type,
    args: parsedType.args,
    notNull: /\bNOT\s+NULL\b/i.test(tail)
  };
}

function parseCreateTables(sql, defaultSchema) {
  const source = stripSqlComments(sql);
  const tables = new Map();
  const createPattern = /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([^\s(]+)\s*\(/gi;
  for (const match of source.matchAll(createPattern)) {
    const openIndex = match.index + match[0].lastIndexOf("(");
    const closeIndex = readBalancedParentheses(source, openIndex);
    const qualified = parseTableIdentifier(match[1], defaultSchema);
    const key = qualified.schema + "." + qualified.table;
    const definition = source.slice(openIndex + 1, closeIndex);
    const columns = [];
    for (const fragment of splitTopLevel(definition)) {
      if (/^(?:CONSTRAINT|PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK)\b/i.test(fragment)) continue;
      const column = parseColumnDefinition(fragment);
      if (!column) throw new TypeError("Unable to parse column in " + key + ": " + fragment);
      columns.push(column);
    }
    if (tables.has(key)) throw new TypeError("Duplicate CREATE TABLE: " + key);
    tables.set(key, { ...qualified, key, columns, primaryKeys: [], foreignKeys: [], uniqueKeys: [], checks: [] });
  }
  return tables;
}

function parseColumnList(value) {
  return splitTopLevel(value).map(unquoteIdentifier);
}

function removeNamedConstraint(table, name) {
  table.primaryKeys = table.primaryKeys.filter(item => item.name !== name);
  table.foreignKeys = table.foreignKeys.filter(item => item.name !== name);
  table.uniqueKeys = table.uniqueKeys.filter(item => item.name !== name);
  table.checks = table.checks.filter(item => item.name !== name);
}

function parseConstraints(sql, tables, defaultSchema) {
  const source = stripSqlComments(sql);
  for (const statement of source.split(";")) {
    const tableMatch = statement.match(/\bALTER\s+TABLE\s+(?:ONLY\s+)?([^\s]+)/i);
    if (!tableMatch) continue;
    const qualified = parseTableIdentifier(tableMatch[1], defaultSchema);
    const table = tables.get(qualified.schema + "." + qualified.table);
    if (!table) continue;

    const drop = statement.match(/\bDROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?([^\s;]+)/i);
    if (drop) {
      removeNamedConstraint(table, unquoteIdentifier(drop[1]));
      continue;
    }

    const alter = statement.match(/\bADD\s+CONSTRAINT\s+([^\s]+)\s+([\s\S]+)$/i);
    if (!alter) continue;
    const constraintName = unquoteIdentifier(alter[1]);
    const body = alter[2].trim();
    removeNamedConstraint(table, constraintName);
    let match = body.match(/^PRIMARY\s+KEY\s*\(([^)]*)\)/i);
    if (match) {
      table.primaryKeys.push({ name: constraintName, columns: parseColumnList(match[1]) });
      continue;
    }
    match = body.match(/^FOREIGN\s+KEY\s*\(([^)]*)\)\s+REFERENCES\s+([^\s(]+)\s*\(([^)]*)\)/i);
    if (match) {
      const target = parseTableIdentifier(match[2], defaultSchema);
      table.foreignKeys.push({
        name: constraintName,
        columns: parseColumnList(match[1]),
        target: target.schema + "." + target.table,
        targetColumns: parseColumnList(match[3])
      });
      continue;
    }
    match = body.match(/^UNIQUE\s*\(([^)]*)\)/i);
    if (match) {
      table.uniqueKeys.push({ name: constraintName, columns: parseColumnList(match[1]) });
      continue;
    }
    match = body.match(/^CHECK\s*\(([\s\S]*)\)/i);
    if (match) table.checks.push({ name: constraintName, expression: match[1] });
  }
}

export function parseCriticalCareDdl({ createSql, constraintSql = "", defaultSchema = "public", sourceName = "unknown" }) {
  const tables = parseCreateTables(createSql, defaultSchema);
  parseConstraints(constraintSql, tables, defaultSchema);
  return {
    sourceName,
    tables,
    summary: {
      tableCount: tables.size,
      columnCount: [...tables.values()].reduce((sum, table) => sum + table.columns.length, 0),
      notNullColumnCount: [...tables.values()].reduce((sum, table) => sum + table.columns.filter(column => column.notNull).length, 0),
      primaryKeyCount: [...tables.values()].reduce((sum, table) => sum + table.primaryKeys.length, 0),
      foreignKeyCount: [...tables.values()].reduce((sum, table) => sum + table.foreignKeys.length, 0),
      uniqueConstraintCount: [...tables.values()].reduce((sum, table) => sum + table.uniqueKeys.length, 0),
      checkConstraintCount: [...tables.values()].reduce((sum, table) => sum + table.checks.length, 0)
    }
  };
}

function isNull(value) {
  return value === null || value === undefined || value === "";
}

function validateValue(value, column) {
  if (isNull(value)) return null;
  const label = column.type;
  const string = String(value);
  if (["smallint", "integer", "bigint"].includes(label)) {
    if (!/^[+-]?\d+$/.test(string)) return "EXPECTED_INTEGER";
    const number = Number(string);
    if (!Number.isSafeInteger(number)) return "INTEGER_OUT_OF_SAFE_RANGE";
    const bounds = label === "smallint" ? [-32768, 32767]
      : label === "integer" ? [-2147483648, 2147483647]
        : [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
    if (number < bounds[0] || number > bounds[1]) return "INTEGER_OUT_OF_RANGE";
    return null;
  }
  if (["real", "double precision", "numeric"].includes(label)) {
    const number = Number(string);
    if (!Number.isFinite(number)) return "EXPECTED_FINITE_NUMBER";
    if (label === "numeric" && column.args.length === 2) {
      const [precision, scale] = column.args;
      const fixed = Math.abs(number).toFixed(Math.min(scale, 20));
      const integerDigits = fixed.split(".")[0].replace(/^0+/, "").length;
      if (integerDigits > precision - scale) return "NUMERIC_PRECISION_EXCEEDED";
    }
    return null;
  }
  if (["varchar", "char", "text"].includes(label)) {
    if (label !== "text" && column.args.length && string.length > column.args[0]) return "STRING_LENGTH_EXCEEDED";
    return null;
  }
  if (label === "date") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(string)) return "INVALID_DATE_FORMAT";
    const date = new Date(string + "T00:00:00.000Z");
    if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== string) return "INVALID_DATE_VALUE";
    return null;
  }
  if (label.startsWith("timestamp") || label.startsWith("time")) {
    if (Number.isNaN(Date.parse(string.replace(" ", "T")))) return "INVALID_TEMPORAL_VALUE";
    return null;
  }
  if (label === "boolean") {
    if (![true, false, "true", "false", "t", "f", "TRUE", "FALSE", "1", "0"].includes(value)) return "EXPECTED_BOOLEAN";
    return null;
  }
  if (label === "bytea") return typeof value === "string" ? null : "EXPECTED_BYTEA_TEXT";
  return "UNSUPPORTED_VALIDATOR_TYPE";
}

function rowValue(row, columnName) {
  if (Object.hasOwn(row, columnName)) return row[columnName];
  const wanted = columnName.toLowerCase();
  const match = Object.keys(row).find(key => key.toLowerCase() === wanted);
  return match === undefined ? undefined : row[match];
}

function keyFor(row, columns) {
  return columns.map(column => String(rowValue(row, column))).join("\u001f");
}

function validateOneDataset({ ddl, moduleMap, profileName, errors, statistics }) {
  const sourceKeys = new Set();
  const emittedKeys = new Set();
  const context = { profile: profileName, tables: [] };
  for (const [moduleName, sourceTables] of Object.entries(moduleMap)) {
    for (const [tableName, data] of Object.entries(sourceTables)) {
      const schema = moduleName === "hosp" ? "mimiciv_hosp"
        : moduleName === "icu" ? "mimiciv_icu"
          : moduleName === "ed" ? "mimiciv_ed"
            : "eicu";
      const key = schema + "." + tableName.toLowerCase();
      emittedKeys.add(key);
      const table = ddl.tables.get(key);
      if (!table) {
        errors.push({ profile: profileName, table: key, code: "TABLE_NOT_IN_SOURCE_DDL" });
        continue;
      }
      sourceKeys.add(key);
      const expected = table.columns.map(column => column.name);
      const actual = data.columns.map(column => column.toLowerCase());
      if (expected.length !== actual.length || expected.some((column, index) => column !== actual[index])) {
        errors.push({ profile: profileName, table: key, code: "COLUMN_ORDER_OR_NAME_MISMATCH", expected, actual });
      }
      const tableStats = {
        table: key,
        columns: table.columns.length,
        rows: data.rows.length,
        typeChecks: 0,
        notNullChecks: 0,
        primaryKeyRows: 0,
        foreignKeyRows: 0
      };
      for (const [rowIndex, row] of data.rows.entries()) {
        for (const column of table.columns) {
          const value = rowValue(row, column.name);
          if (column.notNull && isNull(value)) {
            errors.push({ profile: profileName, table: key, row: rowIndex + 1, column: column.name, code: "NOT_NULL_VIOLATION" });
          }
          if (column.notNull) tableStats.notNullChecks += 1;
          if (!isNull(value)) {
            const problem = validateValue(value, column);
            if (problem) errors.push({ profile: profileName, table: key, row: rowIndex + 1, column: column.name, type: column.type, code: problem });
          }
          tableStats.typeChecks += 1;
        }
      }
      for (const constraint of table.primaryKeys) {
        const keys = new Set();
        for (const [rowIndex, row] of data.rows.entries()) {
          const values = constraint.columns.map(column => rowValue(row, column));
          if (values.some(isNull)) {
            errors.push({ profile: profileName, table: key, row: rowIndex + 1, constraint: constraint.name, code: "PRIMARY_KEY_NULL" });
            continue;
          }
          const fingerprint = keyFor(row, constraint.columns);
          if (keys.has(fingerprint)) errors.push({ profile: profileName, table: key, row: rowIndex + 1, constraint: constraint.name, code: "PRIMARY_KEY_DUPLICATE" });
          keys.add(fingerprint);
          tableStats.primaryKeyRows += 1;
        }
      }
      context.tables.push({ ...tableStats, constraints: {
        primaryKeys: table.primaryKeys.length,
        foreignKeys: table.foreignKeys.length,
        uniqueKeys: table.uniqueKeys.length,
        checks: table.checks.length
      } });
    }
  }

  for (const [moduleName, sourceTables] of Object.entries(moduleMap)) {
    for (const [tableName, data] of Object.entries(sourceTables)) {
      const schema = moduleName === "hosp" ? "mimiciv_hosp"
        : moduleName === "icu" ? "mimiciv_icu"
          : moduleName === "ed" ? "mimiciv_ed"
            : "eicu";
      const key = schema + "." + tableName.toLowerCase();
      const table = ddl.tables.get(key);
      if (!table) continue;
      for (const constraint of table.foreignKeys) {
        const targetData = findModuleTable(moduleMap, constraint.target);
        if (!targetData) {
          errors.push({ profile: profileName, table: key, constraint: constraint.name, target: constraint.target, code: "FOREIGN_KEY_TARGET_NOT_EMITTED" });
          continue;
        }
        const targetKeys = new Set(targetData.rows
          .filter(row => constraint.targetColumns.every(column => !isNull(rowValue(row, column))))
          .map(row => keyFor(row, constraint.targetColumns)));
        for (const [rowIndex, row] of data.rows.entries()) {
          const values = constraint.columns.map(column => rowValue(row, column));
          if (values.some(isNull)) continue;
          if (!targetKeys.has(keyFor(row, constraint.columns))) {
            errors.push({ profile: profileName, table: key, row: rowIndex + 1, constraint: constraint.name, target: constraint.target, code: "FOREIGN_KEY_VIOLATION" });
          }
        }
      }
    }
  }
  statistics[profileName] = {
    sourceTableCount: ddl.tables.size,
    emittedTableCount: emittedKeys.size,
    notEmittedSourceTables: [...ddl.tables.keys()].filter(key => !emittedKeys.has(key)),
    tables: context.tables,
    rowCount: context.tables.reduce((sum, table) => sum + table.rows, 0),
    columnCount: context.tables.reduce((sum, table) => sum + table.columns, 0),
    typeChecks: context.tables.reduce((sum, table) => sum + table.typeChecks, 0),
    notNullChecks: context.tables.reduce((sum, table) => sum + table.notNullChecks, 0),
    primaryKeyCount: [...ddl.tables.values()].reduce((sum, table) => sum + table.primaryKeys.length, 0),
    foreignKeyCount: [...ddl.tables.values()].reduce((sum, table) => sum + table.foreignKeys.length, 0)
  };
}

function findModuleTable(moduleMap, qualifiedKey) {
  const [schema, name] = qualifiedKey.split(".");
  const moduleName = schema === "mimiciv_hosp" ? "hosp"
    : schema === "mimiciv_icu" ? "icu"
      : schema === "mimiciv_ed" ? "ed"
        : "eicu";
  return moduleMap[moduleName]?.[name];
}

export function validateCriticalCareSchemaParity({ mimicDataset, eicuDataset, schemas }) {
  const errors = [];
  const statistics = {};
  const mimicMap = mimicDataset ? mimicDataset.tables : {};
  const eicuMap = eicuDataset ? { eicu: eicuDataset.tables } : {};
  if (mimicDataset) {
    validateOneDataset({ ddl: schemas.mimic, moduleMap: { hosp: mimicMap.hosp, icu: mimicMap.icu }, profileName: "mimic-iv-3.1-synthetic", errors, statistics });
    validateOneDataset({ ddl: schemas.mimicEd, moduleMap: { ed: mimicMap.ed }, profileName: "mimic-iv-ed-2.2-synthetic", errors, statistics });
  }
  if (eicuDataset) {
    validateOneDataset({ ddl: schemas.eicu, moduleMap: eicuMap, profileName: "eicu-crd-2.0-synthetic", errors, statistics });
  }
  return {
    schemaVersion: "medflow.critical-care-ddl-parity-report.v1",
    valid: errors.length === 0,
    errors,
    statistics
  };
}

export function getCriticalCareSchemaDefinitionStats(schemas) {
  return Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, schema.summary]));
}
