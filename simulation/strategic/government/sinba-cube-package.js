import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import { parseCsvRecords } from "../../../src/data-sources/versioned-dataset.js";
import { parseXlsxWorksheetRecords } from "./xlsx-worksheet.js";
import { getDataSourceDefinition } from "../../../src/data-sources/catalog.js";
import { getMunicipalPopulationEIC2025 } from "./queretaro-reference.js";
import { validateSinbaCubeEvidenceContract } from "./sinba-cube-evidence-contract.js";

const CLUES_SOURCE_ID = "clues_official_catalog_2026_09";
const MUNICIPALITIES = getMunicipalPopulationEIC2025();
const MUNICIPALITY_BY_CODE = new Map(MUNICIPALITIES.map(item => [item.code, item]));
const SMALL_CELL_SUPPRESSION_THRESHOLD = 5;

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function normalizeText(value) {
  return String(value ?? "").trim().normalize("NFC");
}

function normalizeKey(value) {
  return normalizeText(value).toLocaleUpperCase("en-US");
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ":" + canonicalJson(value[key])
  ).join(",") + "}";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function hashFile(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function fileInfo(path, maxBytes, label) {
  if (typeof path !== "string" || !path.trim()) fail("SINBA_PACKAGE_FILE_REQUIRED", label + " file path is required");
  const stat = await lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("SINBA_PACKAGE_FILE_NOT_REGULAR", label + " must be a regular local file, not a symlink");
  if (stat.size < 1 || stat.size > maxBytes) fail("SINBA_PACKAGE_FILE_SIZE_INVALID", label + " is empty or exceeds its registered size limit");
  return { bytes: stat.size, sha256: await hashFile(path) };
}

function hashReadable(path, hash) {
  return (async function* generate() {
    for await (const chunk of createReadStream(path)) {
      hash.update(chunk);
      yield chunk;
    }
  })();
}

function normalizeMunicipality(entityValue, municipalityValue) {
  const entity = normalizeKey(entityValue).replace(/^0+/, "");
  if (entity !== "22" && entity !== "QUERETARO" && entity !== "QUERÉTARO") {
    return { outsideState: true, municipality: null };
  }
  const raw = normalizeText(municipalityValue).replace(/\D/g, "");
  let code = null;
  if (/^22\d{3}$/.test(raw)) code = raw;
  else if (/^\d{1,3}$/.test(raw)) code = "22" + raw.padStart(3, "0");
  if (!code) fail("SINBA_MUNICIPALITY_KEY_INVALID", "Querétaro municipality key must be a 3-digit code or INEGI five-digit key");
  const municipality = MUNICIPALITY_BY_CODE.get(code);
  if (!municipality) fail("SINBA_MUNICIPALITY_KEY_UNKNOWN", "Municipality key is not present in the pinned Querétaro reference");
  return { outsideState: false, municipality };
}

function parseNumber(value, name) {
  const raw = normalizeText(value).replaceAll(",", "");
  if (!raw) fail("SINBA_MEASURE_VALUE_MISSING", name + " is missing");
  const number = Number(raw);
  if (!Number.isFinite(number) || number < 0) {
    fail("SINBA_MEASURE_VALUE_INVALID", name + " must be a finite non-negative number");
  }
  return number;
}

function parseYear(value, expectedYear) {
  const year = Number(normalizeText(value));
  if (!Number.isInteger(year) || year !== expectedYear) {
    fail("SINBA_PERIOD_YEAR_MISMATCH", "A row year does not match the pinned source period");
  }
  return year;
}

function parseMonth(value) {
  const raw = normalizeText(value);
  const month = /^\d{1,2}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    fail("SINBA_PERIOD_MONTH_INVALID", "Monthly source rows require a numeric month from 1 to 12");
  }
  return month;
}

function buildAliasMap(aliases, name) {
  if (!aliases || typeof aliases !== "object" || Array.isArray(aliases)) {
    fail("SINBA_INSTITUTION_ALIASES_REQUIRED", name + " must be an explicit JSON object");
  }
  return new Map(Object.entries(aliases).map(([key, value]) => [normalizeKey(key), value]));
}

function mapInstitution(rawValue, aliases, expectedCodes, name) {
  const canonical = aliases.get(normalizeKey(rawValue));
  if (typeof canonical !== "string" || !expectedCodes.has(canonical)) {
    fail("SINBA_INSTITUTION_UNMAPPED", name + " contains an institution value absent from the pinned alias/universe mapping");
  }
  return canonical;
}

function headerIndexes(header, label) {
  if (!Array.isArray(header) || !header.length) fail("SINBA_HEADER_EMPTY", label + " contains no header");
  const normalized = header.map(value => normalizeKey(value));
  if (normalized.some(value => !value) || new Set(normalized).size !== normalized.length) {
    fail("SINBA_HEADER_INVALID", label + " contains blank or duplicate headers");
  }
  const indexes = new Map(normalized.map((value, index) => [value, index]));
  const resolve = (column, semanticName) => {
    if (typeof column !== "string" || !column.trim()) fail("SINBA_COLUMN_MAPPING_REQUIRED", semanticName + " requires an exact source header");
    const index = indexes.get(normalizeKey(column));
    if (index === undefined) fail("SINBA_MAPPED_COLUMN_NOT_FOUND", semanticName + " header was not present: " + column);
    return index;
  };
  return { resolve, width: header.length };
}

function getCell(row, index, name) {
  if (!Number.isInteger(index) || index < 0 || index >= row.length) {
    fail("SINBA_ROW_WIDTH_MISMATCH", "A source row does not contain mapped column " + name);
  }
  return normalizeText(row[index]);
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function writeCsv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

function validateCluesMapping(mapping) {
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
    fail("SINBA_CLUES_MAPPING_REQUIRED", "A separate explicit CLUES workbook mapping is required");
  }
  const allowed = new Set([
    "sheetName", "headerRow", "entityCode", "municipalityCode",
    "facilityId", "institution", "institutionAliases", "facilityPrefixAliases"
  ]);
  for (const key of Object.keys(mapping)) {
    if (!allowed.has(key)) fail("SINBA_CLUES_MAPPING_FIELD_UNSUPPORTED", "Unsupported CLUES mapping field: " + key);
  }
  if (typeof mapping.sheetName !== "string" || !mapping.sheetName.trim()) {
    fail("SINBA_CLUES_SHEET_REQUIRED", "CLUES mapping must provide the exact visible sheetName");
  }
  if (!Number.isInteger(mapping.headerRow) || mapping.headerRow < 1 || mapping.headerRow > 200) {
    fail("SINBA_CLUES_HEADER_ROW_REQUIRED", "CLUES mapping must provide an exact headerRow from 1 to 200");
  }
  for (const key of ["entityCode", "municipalityCode", "facilityId", "institution"]) {
    if (typeof mapping[key] !== "string" || !mapping[key].trim()) {
      fail("SINBA_CLUES_COLUMN_REQUIRED", "CLUES mapping must include the exact " + key + " source header");
    }
  }
  if (!mapping.facilityPrefixAliases || typeof mapping.facilityPrefixAliases !== "object" ||
      Array.isArray(mapping.facilityPrefixAliases) || Object.keys(mapping.facilityPrefixAliases).length === 0) {
    fail("SINBA_CLUES_PREFIX_ALIASES_REQUIRED", "CLUES first-five-character institutional aliases are required");
  }
  return {
    ...mapping,
    institutionAliases: buildAliasMap(mapping.institutionAliases, "CLUES institution aliases"),
    facilityPrefixAliases: new Map(Object.entries(mapping.facilityPrefixAliases).map(([key, value]) => [normalizeKey(key), value]))
  };
}

async function readCluesCrosswalk({ cluesPath, cluesMapping, contract }) {
  const source = getDataSourceDefinition(CLUES_SOURCE_ID);
  if (!source) fail("SINBA_CLUES_SOURCE_NOT_REGISTERED", "The pinned official CLUES source is not registered");
  if (contract.geography.level !== "MEDICAL_UNIT") {
    fail("SINBA_CLUES_MEDICAL_UNIT_REQUIRED", "SINBA cube intake currently requires medical-unit geography so every facility row can be reconciled to CLUES");
  }
  if (contract.geography.facilityCrosswalkVersion !== source.latestKnownPublicationRevision) {
    fail("SINBA_CLUES_VERSION_MISMATCH", "CLUES crosswalk version must match the exact registered official workbook revision");
  }
  if (!cluesPath.toLowerCase().endsWith(".xlsx")) {
    fail("SINBA_CLUES_XLSX_REQUIRED", "Official September 2026 CLUES crosswalk must be an XLSX workbook");
  }
  const file = await fileInfo(cluesPath, source.maxPackageBytes, "CLUES crosswalk");
  if (file.sha256 !== contract.geography.facilityCrosswalkSha256) {
    fail("SINBA_CLUES_CHECKSUM_MISMATCH", "CLUES crosswalk SHA-256 does not match the intake contract");
  }

  const mapping = validateCluesMapping(cluesMapping);
  const workbook = await parseXlsxWorksheetRecords(cluesPath, {
    sheetName: mapping.sheetName,
    headerRow: mapping.headerRow
  });
  if (workbook.sha256 !== file.sha256) fail("SINBA_CLUES_CHANGED_DURING_READ", "CLUES workbook changed between checksum validation and parsing");
  const map = new Map();
  const records = workbook.records;
  let indexes = null;
  let sourceRows = 0;
  let excludedOtherEntity = 0;

  for await (const row of records) {
    if (indexes === null) {
      indexes = headerIndexes(row, "CLUES crosswalk");
      mapping._indexes = {
        entityCode: indexes.resolve(mapping.entityCode, "CLUES entityCode"),
        municipalityCode: indexes.resolve(mapping.municipalityCode, "CLUES municipalityCode"),
        facilityId: indexes.resolve(mapping.facilityId, "CLUES facilityId"),
        institution: indexes.resolve(mapping.institution, "CLUES institution")
      };
      continue;
    }
    if (row.length !== indexes.width) fail("SINBA_CLUES_ROW_WIDTH_MISMATCH", "CLUES workbook data row width differs from its header");
    sourceRows += 1;
    const entity = getCell(row, mapping._indexes.entityCode, mapping.entityCode);
    if (normalizeKey(entity).replace(/^0+/, "") !== "22") {
      excludedOtherEntity += 1;
      continue;
    }
    const facilityId = normalizeKey(getCell(row, mapping._indexes.facilityId, mapping.facilityId));
    if (!/^22[A-Z0-9]{9}$/.test(facilityId)) {
      fail("SINBA_CLUES_KEY_INVALID", "Querétaro CLUES value must be an 11-character key beginning with 22");
    }
    const municipality = normalizeMunicipality(entity, getCell(row, mapping._indexes.municipalityCode, mapping.municipalityCode));
    const prefixCode = facilityId.slice(0, 5);
    const prefixInstitution = mapping.facilityPrefixAliases.get(prefixCode);
    if (typeof prefixInstitution !== "string" || !prefixInstitution.trim()) {
      fail("SINBA_CLUES_PREFIX_UNMAPPED", "CLUES first-five-character institution prefix lacks an exact alias");
    }
    const registeredInstitution = mapInstitution(
      getCell(row, mapping._indexes.institution, mapping.institution),
      mapping.institutionAliases,
      new Set([prefixInstitution]),
      "CLUES institution"
    );
    if (registeredInstitution !== prefixInstitution) {
      fail("SINBA_CLUES_PREFIX_INSTITUTION_CONFLICT", "CLUES first-five-character prefix and institution column disagree");
    }
    if (map.has(facilityId)) fail("SINBA_CLUES_DUPLICATE_KEY", "CLUES crosswalk contains a duplicated facility key");
    map.set(facilityId, {
      municipalityCode: municipality.municipality.code,
      municipality: municipality.municipality.name,
      institutionCode: registeredInstitution
    });
  }

  if (indexes === null || sourceRows === 0 || map.size === 0) {
    fail("SINBA_CLUES_CROSSWALK_EMPTY", "CLUES crosswalk contains no usable Querétaro medical units");
  }
  return {
    map,
    provenance: {
      sourceId: source.id,
      sourceVersion: source.latestKnownPublicationRevision,
      sourceUrl: source.sourceUrl,
      sourceSha256: file.sha256,
      sourceBytes: file.bytes,
      workbookSha256: workbook.sha256,
      workbookSheetName: workbook.sheetName,
      workbookHeaderRow: workbook.headerRow,
      sourceRowCount: sourceRows,
      queretaroFacilityKeys: map.size,
      excludedOtherEntityRows: excludedOtherEntity
    }
  };
}

async function buildSourceRows({ sourceRows, contract, crosswalk, indexes, mapping }) {
  const expectedInstitutions = new Set(contract.expectedInstitutionCodes);
  const sourceInstitutionAliases = buildAliasMap(mapping.institutionAliases, "SINBA institution aliases");
  const dimensions = contract.mapping.dimensions;
  const mappedCategoryKeys = Object.keys(dimensions).filter(key =>
    !["entityCode", "geographyCode", "facilityId", "institution", "year", "month"].includes(key)
  );
  const categoryIndexes = Object.fromEntries(mappedCategoryKeys.map(key => [
    key, indexes.resolve(dimensions[key], "dimension " + key)
  ]));
  const categoryValueSets = Object.fromEntries(mappedCategoryKeys.map(key => [
    key, new Set((contract.mapping.dimensionValueAllowlist[key] ?? []).map(normalizeText))
  ]));
  const sourceIndexes = {
    entityCode: indexes.resolve(dimensions.entityCode, "dimension entityCode"),
    geographyCode: indexes.resolve(dimensions.geographyCode, "dimension geographyCode"),
    facilityId: indexes.resolve(dimensions.facilityId, "dimension facilityId"),
    institution: indexes.resolve(dimensions.institution, "dimension institution"),
    year: indexes.resolve(dimensions.year, "dimension year"),
    ...(dimensions.month ? { month: indexes.resolve(dimensions.month, "dimension month") } : {}),
    ...categoryIndexes
  };
  const measure = contract.mapping.measure;
  const valueIndex = measure.valueColumn ? indexes.resolve(measure.valueColumn, "measure valueColumn") : null;
  const numeratorIndex = measure.numeratorColumn ? indexes.resolve(measure.numeratorColumn, "measure numeratorColumn") : null;
  const denominatorIndex = measure.denominatorColumn ? indexes.resolve(measure.denominatorColumn, "measure denominatorColumn") : null;
  const subtotalIndex = indexes.resolve(measure.subtotalExclusion.column, "subtotal exclusion column");
  const subtotalValues = new Set(measure.subtotalExclusion.values.map(normalizeKey));
  const aliases = sourceInstitutionAliases;
  const expectedMonths = new Set(contract.expectedMonths ?? []);
  const snapshotMonth = measure.snapshotMonth ?? null;
  const duplicateRows = new Set();
  const aggregates = new Map();
  const observedMonths = new Set();
  const observedInstitutions = new Set();
  const observedMunicipalities = new Set();
  const matchedFacilities = new Set();

  let sourceRowCount = 0;
  let excludedOtherEntityRows = 0;
  let excludedSubtotalRows = 0;
  let excludedOlderSnapshotRows = 0;
  let includedUnitRows = 0;

  for await (const row of sourceRows) {
    sourceRowCount += 1;
    if (row.length !== indexes.width) fail("SINBA_SOURCE_ROW_WIDTH_MISMATCH", "SINBA source row width differs from the explicit header mapping");

    if (subtotalValues.has(normalizeKey(getCell(row, subtotalIndex, measure.subtotalExclusion.column)))) {
      excludedSubtotalRows += 1;
      continue;
    }

    const entityValue = getCell(row, sourceIndexes.entityCode, dimensions.entityCode);
    if (normalizeKey(entityValue).replace(/^0+/, "") !== "22") {
      excludedOtherEntityRows += 1;
      continue;
    }

    const facilityId = normalizeKey(getCell(row, sourceIndexes.facilityId, dimensions.facilityId));
    const facility = crosswalk.map.get(facilityId);
    if (!facility) fail("SINBA_CLUES_KEY_NOT_FOUND", "A Querétaro SINBA facility key is absent from the pinned CLUES crosswalk");
    const sourceInstitution = mapInstitution(
      getCell(row, sourceIndexes.institution, dimensions.institution),
      aliases,
      expectedInstitutions,
      "SINBA source"
    );
    if (sourceInstitution !== facility.institutionCode) {
      fail("SINBA_CLUES_INSTITUTION_MISMATCH", "SINBA institution and CLUES institution/prefix disagree for a facility");
    }

    const sourceMunicipality = normalizeMunicipality(
      entityValue,
      getCell(row, sourceIndexes.geographyCode, dimensions.geographyCode)
    ).municipality;
    if (sourceMunicipality.code !== facility.municipalityCode) {
      fail("SINBA_CLUES_MUNICIPALITY_MISMATCH", "SINBA municipality and CLUES facility crosswalk disagree");
    }

    const year = parseYear(getCell(row, sourceIndexes.year, dimensions.year), contract.source.periodYear);
    let month = null;
    if (sourceIndexes.month !== undefined) {
      month = parseMonth(getCell(row, sourceIndexes.month, dimensions.month));
      if (!expectedMonths.has(month)) {
        fail("SINBA_MONTH_OUTSIDE_DECLARED_COVERAGE", "Source contains a month outside the explicit expectedMonths release coverage");
      }
      observedMonths.add(month);
    }

    const categories = {};
    for (const key of mappedCategoryKeys) {
      const value = getCell(row, sourceIndexes[key], dimensions[key]);
      if (!value) fail("SINBA_CATEGORY_VALUE_MISSING", "Mapped category dimension " + key + " is empty");
      if (value.length > 160) fail("SINBA_CATEGORY_VALUE_TOO_LONG", "Mapped category dimension " + key + " exceeds the safe label length");
      if (!categoryValueSets[key].has(value)) {
        fail("SINBA_CATEGORY_VALUE_NOT_IN_DICTIONARY", "Source category value is not present in the exact dictionary allowlist");
      }
      categories[key] = value;
    }

    const rowKeyParts = [facilityId, sourceInstitution, year, month ?? ""];
    for (const key of mappedCategoryKeys) rowKeyParts.push(categories[key]);
    const rowKey = rowKeyParts.join("|");
    if (duplicateRows.has(rowKey)) {
      fail("SINBA_DUPLICATE_DETAIL_ROW", "Source contains duplicate medical-unit/month/category detail rows");
    }
    duplicateRows.add(rowKey);

    if (measure.semanticType === "non_additive_snapshot" && month !== snapshotMonth) {
      excludedOlderSnapshotRows += 1;
      continue;
    }

    const groupParts = [facility.municipalityCode, sourceInstitution, year];
    if (contract.expectedMonths && measure.semanticType !== "non_additive_snapshot") groupParts.push(month);
    for (const key of mappedCategoryKeys) groupParts.push(categories[key]);
    const groupKey = groupParts.join("|");
    const aggregate = aggregates.get(groupKey) ?? {
      municipalityCode: facility.municipalityCode,
      municipality: facility.municipality,
      institutionCode: sourceInstitution,
      year,
      month: measure.semanticType === "non_additive_snapshot" ? snapshotMonth : month,
      categories,
      value: 0,
      numerator: 0,
      denominator: 0
    };

    if (measure.semanticType === "rate_or_ratio") {
      aggregate.numerator += parseNumber(getCell(row, numeratorIndex, measure.numeratorColumn), measure.numeratorColumn);
      aggregate.denominator += parseNumber(getCell(row, denominatorIndex, measure.denominatorColumn), measure.denominatorColumn);
    } else {
      aggregate.value += parseNumber(getCell(row, valueIndex, measure.valueColumn), measure.valueColumn);
    }
    aggregates.set(groupKey, aggregate);
    includedUnitRows += 1;
    matchedFacilities.add(facilityId);
    observedInstitutions.add(sourceInstitution);
    observedMunicipalities.add(facility.municipalityCode);
  }

  if (sourceRowCount === 0) fail("SINBA_SOURCE_DATA_EMPTY", "SINBA source export contains no detail rows");
  if (aggregates.size === 0) fail("SINBA_NO_QUERETARO_DETAIL_ROWS", "No Querétaro detail rows remained after geography, subtotal and snapshot selection");

  if (measure.semanticType === "non_additive_snapshot" && !observedMonths.has(snapshotMonth)) {
    fail("SINBA_SNAPSHOT_MONTH_NOT_FOUND", "The declared non-additive snapshot month is not present in the source export");
  }

  const missingMonths = (contract.expectedMonths ?? []).filter(month => !observedMonths.has(month));
  const missingInstitutions = contract.expectedInstitutionCodes.filter(code => !observedInstitutions.has(code));
  const sortedAggregates = [...aggregates.values()].sort((left, right) => {
    const keys = ["municipalityCode", "institutionCode", "year", "month"];
    for (const key of keys) {
      const comparison = String(left[key] ?? "").localeCompare(String(right[key] ?? ""), "en");
      if (comparison) return comparison;
    }
    for (const key of mappedCategoryKeys) {
      const comparison = String(left.categories[key] ?? "").localeCompare(String(right.categories[key] ?? ""), "en");
      if (comparison) return comparison;
    }
    return 0;
  });

  const outputRows = sortedAggregates.map(aggregate => {
    const numerator = measure.semanticType === "rate_or_ratio" ? aggregate.numerator : null;
    const denominator = measure.semanticType === "rate_or_ratio" ? aggregate.denominator : null;
    let value = measure.semanticType === "rate_or_ratio"
      ? (aggregate.denominator > 0 ? aggregate.numerator / aggregate.denominator : null)
      : aggregate.value;
    if (measure.semanticType === "rate_or_ratio" && value === null) {
      fail("SINBA_RATIO_DENOMINATOR_ZERO", "Aggregated ratio denominator is zero");
    }
    if (measure.semanticType === "rate_or_ratio" && ["%", "percent", "percentage"].includes(normalizeKey(measure.unit))) {
      value *= 100;
    }
    const suppress = measure.semanticType === "rate_or_ratio"
      ? ((aggregate.numerator > 0 && aggregate.numerator <= SMALL_CELL_SUPPRESSION_THRESHOLD) ||
        (aggregate.denominator > 0 && aggregate.denominator <= SMALL_CELL_SUPPRESSION_THRESHOLD))
      : value > 0 && value <= SMALL_CELL_SUPPRESSION_THRESHOLD;
    return {
      municipalityCode: aggregate.municipalityCode,
      municipality: aggregate.municipality,
      institutionCode: aggregate.institutionCode,
      year: aggregate.year,
      month: aggregate.month ?? "",
      categories: aggregate.categories,
      value: suppress ? "" : value,
      numerator: suppress || numerator === null ? "" : numerator,
      denominator: suppress || denominator === null ? "" : denominator,
      suppressionStatus: suppress ? "SUPPRESSED_SMALL_CELL_LE_5" : "NOT_SUPPRESSED"
    };
  });

  const headers = [
    "municipality_code", "municipality", "institution_code", "year", "month",
    ...mappedCategoryKeys.map(key => key.toLowerCase()),
    "variable_code", "value", "numerator", "denominator", "unit", "suppression_status"
  ];
  const csvRows = outputRows.map(row => [
    row.municipalityCode, row.municipality, row.institutionCode, row.year, row.month,
    ...mappedCategoryKeys.map(key => row.categories[key]),
    measure.variableCode, row.value, row.numerator, row.denominator, measure.unit, row.suppressionStatus
  ]);
  const outputCsv = writeCsv(headers, csvRows);

  return {
    outputCsv,
    rowCount: outputRows.length,
    sourceRowCount,
    excludedOtherEntityRows,
    excludedSubtotalRows,
    excludedOlderSnapshotRows,
    includedUnitRows,
    matchedFacilityCount: matchedFacilities.size,
    municipalityCodes: [...observedMunicipalities].sort(),
    observedMonths: [...observedMonths].sort((a, b) => a - b),
    missingMonths,
    observedInstitutions: [...observedInstitutions].sort(),
    missingInstitutions,
    suppressedCellCount: outputRows.filter(row => row.suppressionStatus !== "NOT_SUPPRESSED").length,
    measure
  };
}

async function readSourceRows({ sourcePath, mapping, inputInfo }) {
  const suffix = sourcePath.toLowerCase().split(".").pop();
  if (!["csv", "xlsx"].includes(suffix)) {
    fail("SINBA_SOURCE_FORMAT_UNSUPPORTED", "SINBA intake accepts only explicitly exported CSV or XLSX files");
  }
  let records;
  let workbook = null;
  let sourceStreamHash = null;
  if (suffix === "xlsx") {
    if (typeof mapping.sheetName !== "string" || !mapping.sheetName.trim() ||
        !Number.isInteger(mapping.headerRow) || mapping.headerRow < 1 || mapping.headerRow > 200) {
      fail("SINBA_XLSX_MAPPING_REQUIRED", "XLSX source requires an exact visible sheetName and headerRow");
    }
    workbook = await parseXlsxWorksheetRecords(sourcePath, {
      sheetName: mapping.sheetName,
      headerRow: mapping.headerRow
    });
    records = workbook.records;
  } else {
    sourceStreamHash = createHash("sha256");
    records = parseCsvRecords(hashReadable(sourcePath, sourceStreamHash));
  }

  const iterator = records[Symbol.asyncIterator]();
  const headerResult = await iterator.next();
  if (headerResult.done) fail("SINBA_SOURCE_DATA_EMPTY", "SINBA source export must contain a header and at least one data row");
  const indexes = headerIndexes(headerResult.value, "SINBA cube source");
  const requiredColumns = [
    ...Object.values(mapping.dimensions),
    mapping.measure.subtotalExclusion.column,
    ...(mapping.measure.valueColumn ? [mapping.measure.valueColumn] : []),
    ...(mapping.measure.numeratorColumn ? [mapping.measure.numeratorColumn] : []),
    ...(mapping.measure.denominatorColumn ? [mapping.measure.denominatorColumn] : [])
  ];
  for (const column of requiredColumns) indexes.resolve(column, "mapped source column");
  const dataRows = {
    async *[Symbol.asyncIterator]() {
      let rowCount = 0;
      for (;;) {
        const result = await iterator.next();
        if (result.done) break;
        rowCount += 1;
        yield result.value;
      }
      if (rowCount === 0) fail("SINBA_SOURCE_DATA_EMPTY", "SINBA source export must contain at least one data row");
      const parsedSha256 = workbook ? workbook.sha256 : sourceStreamHash.digest("hex");
      if (parsedSha256 !== inputInfo.sha256) {
        fail("SINBA_SOURCE_CHANGED_DURING_READ", "SINBA source changed between checksum validation and parsing");
      }
    }
  };
  return { dataRows, indexes, workbook, inputFormat: suffix.toUpperCase() };
}

export async function importSinbaCubePackage({
  contract,
  sourcePath,
  dictionaryPath,
  descriptorPath,
  institutionalUniverseEvidencePath,
  cluesPath,
  cluesMapping
}) {
  if (!contract || typeof contract !== "object" || Array.isArray(contract)) {
    fail("SINBA_CONTRACT_REQUIRED", "A versioned SINBA intake contract object is required");
  }
  const source = getDataSourceDefinition(contract.sourceId);
  if (!source) fail("SINBA_SOURCE_NOT_REGISTERED", "SINBA source id is not present in the MEDFLOW source registry");

  const [sourceInfo, dictionaryInfo, descriptorInfo, universeInfo] = await Promise.all([
    fileInfo(sourcePath, source.maxPackageBytes, "SINBA source export"),
    fileInfo(dictionaryPath, 64 * 1024 * 1024, "variable dictionary"),
    fileInfo(descriptorPath, 64 * 1024 * 1024, "source descriptor"),
    fileInfo(institutionalUniverseEvidencePath, 64 * 1024 * 1024, "institution-universe evidence")
  ]);
  if (sourceInfo.sha256 !== contract.sourceFileSha256 || sourceInfo.bytes !== contract.sourceFileBytes) {
    fail("SINBA_SOURCE_CHECKSUM_MISMATCH", "SINBA source SHA-256 or byte count differs from the signed intake contract");
  }
  if (dictionaryInfo.sha256 !== contract.variableDictionarySha256) {
    fail("SINBA_DICTIONARY_CHECKSUM_MISMATCH", "Variable dictionary SHA-256 differs from the intake contract");
  }
  if (descriptorInfo.sha256 !== contract.sourceDescriptorSha256) {
    fail("SINBA_DESCRIPTOR_CHECKSUM_MISMATCH", "Source descriptor SHA-256 differs from the intake contract");
  }
  if (universeInfo.sha256 !== contract.institutionalUniverseEvidenceSha256) {
    fail("SINBA_UNIVERSE_EVIDENCE_CHECKSUM_MISMATCH", "Institution-universe evidence SHA-256 differs from the intake contract");
  }

  const validatedContract = validateSinbaCubeEvidenceContract(contract);
  const crosswalk = await readCluesCrosswalk({ cluesPath, cluesMapping, contract: validatedContract });
  const sourceRows = await readSourceRows({
    sourcePath, mapping: contract.mapping, inputInfo: sourceInfo
  });
  const transformed = await buildSourceRows({
    sourceRows: sourceRows.dataRows,
    contract: validatedContract,
    crosswalk,
    indexes: sourceRows.indexes,
    mapping: contract.mapping
  });

  const outputName = "sinba-queretaro-" + contract.sourceId.replaceAll("_", "-") + "-aggregates.csv";
  const outputSha256 = sha256(transformed.outputCsv);
  const mappingSha256 = sha256(canonicalJson({
    sourceMapping: contract.mapping,
    cluesMapping: {
      ...cluesMapping,
      institutionAliases: cluesMapping.institutionAliases,
      facilityPrefixAliases: cluesMapping.facilityPrefixAliases
    }
  }));
  const monthCoverageComplete = transformed.missingMonths.length === 0;
  const institutionCoverageComplete = transformed.missingInstitutions.length === 0;
  const municipalityCoverageComplete = transformed.municipalityCodes.length === MUNICIPALITIES.length;
  const qualityStatus = monthCoverageComplete && institutionCoverageComplete && municipalityCoverageComplete
    ? "STRUCTURE_AND_DECLARED_COVERAGE_VALIDATED"
    : "STAGED_REVIEW_REQUIRED_COVERAGE_GAPS";
  const manifest = {
    schemaVersion: "medflow.sinba-cube-import-manifest.v1",
    status: "RESEARCH_STAGING_AGGREGATES_CREATED",
    source: {
      id: validatedContract.source.id,
      name: validatedContract.source.name,
      sourceVersion: validatedContract.source.sourceVersion,
      referencePeriod: validatedContract.source.referencePeriod,
      publicationLabel: validatedContract.source.publicationLabel,
      dataValidationStatus: validatedContract.source.dataValidationStatus,
      institutionalUniverse: validatedContract.source.institutionalUniverse,
      sliceEvidence: validatedContract.sliceEvidence
    },
    provenance: {
      extractedAt: contract.extractedAt,
      sourceFileSha256: sourceInfo.sha256,
      sourceFileBytes: sourceInfo.bytes,
      sourceInputFormat: sourceRows.inputFormat,
      ...(sourceRows.workbook ? {
        sourceWorkbookSheetName: sourceRows.workbook.sheetName,
        sourceWorkbookHeaderRow: sourceRows.workbook.headerRow
      } : {}),
      variableDictionarySha256: dictionaryInfo.sha256,
      sourceDescriptorSha256: descriptorInfo.sha256,
      institutionalUniverseEvidenceSha256: universeInfo.sha256,
      mappingSha256,
      crosswalk: crosswalk.provenance
    },
    coverage: {
      stateCode: "22",
      municipalityCountObserved: transformed.municipalityCodes.length,
      municipalityCodesObserved: transformed.municipalityCodes,
      allStateMunicipalitiesRepresented: transformed.municipalityCodes.length === MUNICIPALITIES.length,
      missingMunicipalityCodes: MUNICIPALITIES.map(item => item.code).filter(code => !transformed.municipalityCodes.includes(code)),
      expectedMonths: validatedContract.expectedMonths,
      observedMonths: transformed.observedMonths,
      missingExpectedMonths: transformed.missingMonths,
      temporalCoverageComplete: monthCoverageComplete,
      expectedInstitutionCodes: validatedContract.expectedInstitutionCodes,
      observedInstitutionCodes: transformed.observedInstitutions,
      missingExpectedInstitutionCodes: transformed.missingInstitutions,
      institutionalCoverageComplete: institutionCoverageComplete,
      uniqueCluesFacilitiesMatched: transformed.matchedFacilityCount
    },
    quality: {
      status: qualityStatus,
      sourceRows: transformed.sourceRowCount,
      includedUnitRows: transformed.includedUnitRows,
      excludedOtherEntityRows: transformed.excludedOtherEntityRows,
      excludedSubtotalRows: transformed.excludedSubtotalRows,
      excludedNonSnapshotMonths: transformed.excludedOlderSnapshotRows,
      duplicateDetailRows: 0,
      unmatchedCluesKeys: 0,
      institutionMismatches: 0,
      municipalityMismatches: 0,
      suppressedSmallCells: transformed.suppressedCellCount,
      municipalityCoverageComplete,
      issues: [
        ...(!monthCoverageComplete ? ["EXPECTED_MONTHS_MISSING:" + transformed.missingMonths.join(",")] : []),
        ...(!institutionCoverageComplete ? ["EXPECTED_INSTITUTIONS_NOT_OBSERVED:" + transformed.missingInstitutions.join(",")] : []),
        ...(!municipalityCoverageComplete ? ["MUNICIPALITY_ROWS_NOT_PRESENT_FOR_ALL_18_KEYS; absence is not interpreted as zero demand"] : [])
      ]
    },
    measure: {
      variableCode: transformed.measure.variableCode,
      unit: transformed.measure.unit,
      semanticType: transformed.measure.semanticType,
      aggregationRule: transformed.measure.aggregationRule,
      smallCellSuppressionThreshold: SMALL_CELL_SUPPRESSION_THRESHOLD
    },
    governance: {
      dataPlane: "RESEARCH_STAGING",
      aggregateFileCreated: true,
      databaseImportPerformed: false,
      rawSourceRowsRetained: false,
      rawCluesIdentifiersRetained: false,
      facilityNamesAddressesAndContactsRetained: false,
      patientLevelDataAccepted: false,
      calibrationEligible: false,
      institutionalImportAllowed: false,
      clinicalCoreWritebackAllowed: false,
      crossSourcePoolingAllowed: false,
      independentDataOwnerReviewRequired: true,
      licenseAndAttributionReviewRequired: true
    },
    limitations: [
      "This intake validates the exact export, variable dictionary, descriptor, institution universe and CLUES reconciliation; it does not establish clinical validity, causal interpretation or institutional acceptance.",
      "The local CLUES workbook and SINBA source export are not copied into the output. Facility keys exist only in memory during the join and are not included in the aggregate CSV or manifest.",
      "A CLUES establishment record does not prove that services, staffed beds, equipment or clinical capacity were operational during the SINBA reporting period.",
      "The aggregate CSV is a research-staging artifact only. It is not written into MEDFLOW's clinical Core, simulation calibration tables or a production database.",
      "Missing municipalities or institutions are reported as missing coverage, never converted to zero demand.",
      "Small cells with positive counts five or fewer are suppressed; suppressed values must not be reconstructed from other published cells.",
      "No source file was included in the PR. All automated tests use synthetic fixtures; a real import is evidenced only by a local operator-supplied official export and its checksums."
    ],
    outputs: [{
      fileName: outputName,
      rowCount: transformed.rowCount,
      sha256: outputSha256
    }]
  };
  return {
    outputName,
    outputCsv: transformed.outputCsv,
    manifest,
    qualityReport: {
      status: qualityStatus,
      coverage: manifest.coverage,
      quality: manifest.quality,
      governance: manifest.governance
    }
  };
}
