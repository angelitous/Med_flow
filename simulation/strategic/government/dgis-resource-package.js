import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { parseCsvRecords } from "../../../src/data-sources/versioned-dataset.js";
import { getDataSourceDefinition } from "../../../src/data-sources/catalog.js";
import {
  extractZipArchiveEntryBuffer,
  inspectXlsxWorkbookBuffer,
  inspectZipArchiveBuffer,
  parseXlsxWorksheetBuffer
} from "./xlsx-worksheet.js";
import { getMunicipalPopulationEIC2025 } from "./queretaro-reference.js";

const DGIS_RESOURCE_SOURCES = new Set([
  "dgis_resources_sectorial_2025",
  "dgis_resources_ssa_imb_2025"
]);
const RESOURCE_FAMILIES = new Set([
  "physical_resources",
  "human_resources",
  "material_resources",
  "medical_equipment",
  "financial_resources"
]);
const MUNICIPALITIES = getMunicipalPopulationEIC2025();
const MUNICIPALITY_BY_CODE = new Map(MUNICIPALITIES.map(item => [item.code, item]));
const MAX_SELECTIONS = 100;
const MAX_ROWS_PER_PACKAGE = 2_000_000;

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

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ":" + canonicalJson(value[key])
  ).join(",") + "}";
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function writeCsv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

function parseNumeric(value, fieldName) {
  const raw = normalizeText(value).replaceAll(",", "");
  if (!raw) fail("RESOURCE_QUANTITY_MISSING", fieldName + " is empty");
  const number = Number(raw);
  if (!Number.isFinite(number) || number < 0) {
    fail("RESOURCE_QUANTITY_INVALID", fieldName + " must be a finite non-negative number");
  }
  return number;
}

function parseYear(value, fixedYear) {
  const year = fixedYear ?? Number(normalizeText(value));
  if (!Number.isInteger(year) || year < 1990 || year > 2100) {
    fail("RESOURCE_YEAR_INVALID", "Resource reference year must be an integer between 1990 and 2100");
  }
  return year;
}

function resolveQuerétaroGeography(entityValue, municipalityValue) {
  const rawEntity = normalizeText(entityValue);
  const digits = rawEntity.replace(/\.0+$/, "").replace(/\D/g, "");
  let entityCode = digits;
  let rawMunicipality = normalizeText(municipalityValue).replace(/\.0+$/, "").replace(/\D/g, "");

  if (!entityCode && rawEntity && ["QUERETARO", "QUERÉTARO"].includes(normalizeKey(rawEntity))) {
    entityCode = "22";
  }
  if (entityCode.length === 5) {
    const embeddedEntityCode = entityCode.slice(0, 2);
    const embeddedMunicipalityCode = entityCode.slice(2);
    if (rawMunicipality) {
      const municipalityMatches = /^\d{5}$/.test(rawMunicipality)
        ? rawMunicipality === entityCode
        : /^\d{1,3}$/.test(rawMunicipality) && rawMunicipality.padStart(3, "0") === embeddedMunicipalityCode;
      if (!municipalityMatches) {
        fail("RESOURCE_GEOGRAPHY_MISMATCH", "Five-digit entity/municipality key does not agree with the separate municipality field");
      }
    }
    rawMunicipality = rawMunicipality || embeddedMunicipalityCode;
    entityCode = embeddedEntityCode;
  }
  if (!entityCode && /^\d{5}$/.test(rawMunicipality)) {
    entityCode = rawMunicipality.slice(0, 2);
  }
  if (!entityCode) fail("RESOURCE_ENTITY_CODE_MISSING", "Resource row is missing its entity code");
  if (entityCode.length > 2) entityCode = entityCode.slice(0, 2);

  if (entityCode !== "22") {
    return { outsideState: true, geographyLevel: null, entityCode: entityCode || null };
  }
  if (!rawMunicipality) {
    return {
      outsideState: false,
      geographyLevel: "state",
      entityCode: "22",
      municipalityCode: null,
      municipality: null
    };
  }

  let municipalityCode;
  if (/^\d{5}$/.test(rawMunicipality)) {
    municipalityCode = rawMunicipality;
    if (municipalityCode.slice(0, 2) !== "22") {
      fail("RESOURCE_GEOGRAPHY_MISMATCH", "Five-digit municipality key does not belong to Querétaro");
    }
  } else if (/^\d{1,3}$/.test(rawMunicipality)) {
    municipalityCode = "22" + rawMunicipality.padStart(3, "0");
  } else {
    fail("RESOURCE_MUNICIPALITY_CODE_INVALID", "Municipal code must be a three-digit key or five-digit geo-statistical key");
  }

  const municipality = MUNICIPALITY_BY_CODE.get(municipalityCode);
  if (!municipality) fail("RESOURCE_MUNICIPALITY_UNKNOWN", "Municipal key is not present in the pinned Querétaro reference");
  return {
    outsideState: false,
    geographyLevel: "municipality",
    entityCode: "22",
    municipalityCode,
    municipality: municipality.name
  };
}

function validateSelection(selection) {
  if (!selection || typeof selection !== "object" || Array.isArray(selection)) {
    fail("RESOURCE_SELECTION_INVALID", "Each resource workbook selection must be an object");
  }
  const allowed = new Set([
    "entry", "sheetName", "headerRow", "entityCode", "municipalityCode",
    "year", "fixedYear", "institution", "fixedInstitution", "resourceFamily",
    "fixedResourceFamily", "resourceName", "quantity", "unit", "fixedUnit",
    "status", "facilityId"
  ]);
  for (const key of Object.keys(selection)) {
    if (!allowed.has(key)) fail("RESOURCE_SELECTION_FIELD_UNSUPPORTED", "Unsupported resource selection field: " + key);
  }
  if (typeof selection.entry !== "string" || !selection.entry.trim()) {
    fail("RESOURCE_ENTRY_REQUIRED", "Each selection must specify an exact archive entry path");
  }
  if (!Number.isInteger(selection.headerRow) || selection.headerRow < 1 || selection.headerRow > 200) {
    fail("RESOURCE_HEADER_ROW_REQUIRED", "Each selection must specify headerRow between 1 and 200");
  }
  for (const key of ["entityCode", "resourceName", "quantity"]) {
    if (typeof selection[key] !== "string" || !selection[key].trim()) {
      fail("RESOURCE_MAPPING_INCOMPLETE", "Missing required source column mapping: " + key);
    }
  }
  if (Boolean(selection.year) === Boolean(selection.fixedYear)) {
    fail("RESOURCE_YEAR_MAPPING_REQUIRED", "Specify exactly one of year column mapping or fixedYear");
  }
  if (selection.year && typeof selection.year !== "string") {
    fail("RESOURCE_MAPPING_INVALID", "year must be an exact source header name");
  }
  if (selection.fixedYear !== undefined && (!Number.isInteger(selection.fixedYear) || selection.fixedYear < 1990 || selection.fixedYear > 2100)) {
    fail("RESOURCE_YEAR_INVALID", "fixedYear must be an integer between 1990 and 2100");
  }
  if (Boolean(selection.institution) === Boolean(selection.fixedInstitution)) {
    fail("RESOURCE_INSTITUTION_MAPPING_REQUIRED", "Specify exactly one of institution column mapping or fixedInstitution");
  }
  if (selection.institution && typeof selection.institution !== "string") {
    fail("RESOURCE_MAPPING_INVALID", "institution must be an exact source header name");
  }
  if (selection.fixedInstitution !== undefined &&
      (typeof selection.fixedInstitution !== "string" || !selection.fixedInstitution.trim())) {
    fail("RESOURCE_INSTITUTION_INVALID", "fixedInstitution must be a non-empty explicit label");
  }
  if (Boolean(selection.resourceFamily) === Boolean(selection.fixedResourceFamily)) {
    fail("RESOURCE_FAMILY_MAPPING_REQUIRED", "Specify exactly one of resourceFamily column mapping or fixedResourceFamily");
  }
  if (selection.fixedResourceFamily !== undefined && !RESOURCE_FAMILIES.has(selection.fixedResourceFamily)) {
    fail("RESOURCE_FAMILY_INVALID", "fixedResourceFamily must be one of the five documented resource families");
  }
  if (selection.resourceFamily && typeof selection.resourceFamily !== "string") {
    fail("RESOURCE_MAPPING_INVALID", "resourceFamily must be an exact source header name");
  }
  if (Boolean(selection.unit) === Boolean(selection.fixedUnit)) {
    fail("RESOURCE_UNIT_MAPPING_REQUIRED", "Specify exactly one of unit column mapping or fixedUnit");
  }
  if (selection.unit && typeof selection.unit !== "string") {
    fail("RESOURCE_MAPPING_INVALID", "unit must be an exact source header name");
  }
  if (selection.fixedUnit !== undefined && (typeof selection.fixedUnit !== "string" || !selection.fixedUnit.trim())) {
    fail("RESOURCE_UNIT_INVALID", "fixedUnit must be a non-empty explicit label");
  }
  for (const key of ["municipalityCode", "status", "facilityId", "sheetName"]) {
    if (selection[key] !== undefined && (typeof selection[key] !== "string" || !selection[key].trim())) {
      fail("RESOURCE_MAPPING_INVALID", key + " must be a non-empty exact header or sheet name");
    }
  }
}

function resolveHeaderIndexes(headers, selection) {
  const indexByHeader = new Map(headers.map((header, index) => [normalizeKey(header), index]));
  const result = {};
  const mappedFields = [
    "entityCode", "municipalityCode", "year", "institution", "resourceFamily",
    "resourceName", "quantity", "unit", "status", "facilityId"
  ];
  for (const field of mappedFields) {
    const header = selection[field];
    if (!header) continue;
    const index = indexByHeader.get(normalizeKey(header));
    if (index === undefined) fail("RESOURCE_MAPPED_COLUMN_NOT_FOUND", "Mapped source header was not found: " + header);
    result[field] = index;
  }
  return result;
}

function aggregateRows(rows) {
  const sorted = [...rows.values()].sort((a, b) => {
    const left = [
      a.geographyLevel, a.municipalityCode ?? "", a.year, a.institution,
      a.resourceFamily, a.resourceName, a.unit, a.status, a.sourceEntry, a.sourceSheet
    ].join("|");
    const right = [
      b.geographyLevel, b.municipalityCode ?? "", b.year, b.institution,
      b.resourceFamily, b.resourceName, b.unit, b.status, b.sourceEntry, b.sourceSheet
    ].join("|");
    return left.localeCompare(right, "en");
  });
  return sorted;
}

async function assertPackageInput({ sourceId, inputPath, sourceVersion }) {
  const source = getDataSourceDefinition(sourceId);
  if (!source || !DGIS_RESOURCE_SOURCES.has(sourceId)) {
    fail("DGIS_RESOURCE_SOURCE_UNSUPPORTED", "Only the two pinned 2025 DGIS resource packages are supported");
  }
  if (typeof inputPath !== "string" || !inputPath.trim() || !inputPath.toLowerCase().endsWith(".zip")) {
    fail("DGIS_RESOURCE_ZIP_REQUIRED", "A local .zip file is required; downloads are intentionally outside this importer");
  }
  if (typeof sourceVersion !== "string" || sourceVersion !== source.latestKnownPublicationRevision) {
    fail("DGIS_RESOURCE_VERSION_MISMATCH", "sourceVersion must match the exact revision registered for this DGIS resource package");
  }
  const stat = await lstat(inputPath);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("DGIS_RESOURCE_INPUT_NOT_REGULAR", "Input must be a regular local ZIP file");
  if (stat.size < 1 || stat.size > source.maxPackageBytes) {
    fail("DGIS_RESOURCE_PACKAGE_SIZE", "DGIS resource ZIP is empty or exceeds the registered package size limit");
  }
  return { source, stat };
}

function buildPackageManifest({ source, sourceVersion, archiveHash, stat, mapping, selectionMetadata, includedRows, excludedRows, outputRows, outputCsv, extractedAt }) {
  const municipalityCodes = [...new Set(outputRows
    .filter(row => row.geographyLevel === "municipality")
    .map(row => row.municipalityCode))].sort();
  const geographyLevels = [...new Set(outputRows.map(row => row.geographyLevel))].sort();
  const resourceFamilies = [...new Set(outputRows.map(row => row.resourceFamily))].sort();
  return {
    schemaVersion: "medflow.dgis-resource-evidence-manifest.v1",
    source: {
      id: source.id,
      name: source.name,
      provider: source.provider,
      sourceVersion,
      latestKnownPublicationRevision: source.latestKnownPublicationRevision,
      referencePeriod: source.referencePeriod,
      institutionalUniverse: source.institutionalUniverse,
      sourceUrl: source.sourceUrl,
      documentationUrl: source.documentationUrl,
      publishedLicense: source.publishedLicense,
      licenseReviewStatus: source.licenseReviewStatus,
      dataPlane: source.dataPlane
    },
    provenance: {
      extractedAt,
      archiveSha256: archiveHash,
      archiveBytes: stat.size,
      mappingSha256: sha256(canonicalJson(mapping)),
      mappingType: "explicit_per_workbook_and_sheet_column_mapping_no_header_guessing",
      selectedTableCount: selectionMetadata.length,
      selectedTables: selectionMetadata,
      includedQuerétaroRowCount: includedRows,
      excludedOtherEntityRowCount: excludedRows,
      outputRowCount: outputRows.length
    },
    coverage: {
      stateCode: "22",
      geographyLevels,
      municipalityCount: municipalityCodes.length,
      municipalityCodes,
      completeEighteenMunicipalityCoverage: municipalityCodes.length === MUNICIPALITIES.length,
      missingMunicipalityCodes: MUNICIPALITIES.map(item => item.code).filter(code => !municipalityCodes.includes(code)),
      stateLevelAggregateRows: outputRows.filter(row => row.geographyLevel === "state").length,
      warning: "Municipal coverage describes only keys represented in selected source rows; it does not prove complete establishment or institution coverage."
    },
    evidence: {
      evidenceClass: "official_dgis_resource_statistics_aggregated_from_selected_tables",
      resourceFamilies,
      dimensions: ["geography", "year", "institution", "resource_family", "resource_name", "unit", "status"],
      noMunicipalAllocationOfStateRows: true,
      noFacilityIdentifiersRetained: true,
      noPersonalContactFieldsRetained: true
    },
    governance: {
      requiredPlane: "RESEARCH_STAGING",
      rawPackageCopiedToOutput: false,
      rawRowsRetained: false,
      facilityIdentifiersRetained: false,
      personalContactFieldsRetained: false,
      institutionalImportAllowed: false,
      clinicalCoreWritebackAllowed: false,
      modelTrainingStatus: "NOT_ASSESSED",
      redistributionAllowed: false,
      licenseAndAttributionReviewRequired: true,
      independentCoverageAndQualityReviewRequired: true
    },
    limitations: [
      ...source.limitations,
      "The source package structure and workbook definitions must be reviewed against the DGIS catalogues and descriptors before analytical use.",
      "The importer only reads explicitly selected workbook entries and sheets. It does not infer resource definitions, denominators, full-time equivalents, operability or service availability.",
      "Sector-wide and SSA/IMSS-Bienestar institutional universes remain separate. No longitudinal crosswalk or CLUES transfer reconciliation is performed.",
      "State-level figures are never allocated to the 18 municipalities by this importer.",
      "The selected data remain research aggregates and do not establish current staffed capacity, functional equipment or available beds."
    ],
    outputs: [{
      fileName: "dgis-resources-queretaro-aggregates.csv",
      rowCount: outputRows.length,
      sha256: sha256(outputCsv)
    }]
  };
}

export async function inspectDgisResourcePackage({ sourceId, inputPath, sourceVersion, extractedAt = new Date().toISOString() }) {
  const { source, stat } = await assertPackageInput({ sourceId, inputPath, sourceVersion });
  if (typeof extractedAt !== "string" || Number.isNaN(Date.parse(extractedAt)) ||
      !/^\d{4}-\d{2}-\d{2}T/.test(extractedAt) || !/(Z|[+-]\d{2}:\d{2})$/.test(extractedAt)) {
    fail("DGIS_RESOURCE_TIMESTAMP_INVALID", "extractedAt must be an ISO-8601 timestamp with timezone");
  }
  const buffer = await readFile(inputPath);
  const archiveHash = sha256(buffer);
  const entries = inspectZipArchiveBuffer(buffer).filter(entry => !entry.name.endsWith("/"));
  const inventory = [];
  for (const entry of entries) {
    const extension = entry.name.split(".").pop().toLocaleLowerCase("en-US");
    const item = { ...entry, extension, workbook: null, csvHeaders: null };
    if (extension === "xlsx") {
      const workbookBuffer = extractZipArchiveEntryBuffer(buffer, entry.name);
      item.sha256 = sha256(workbookBuffer);
      item.workbook = {
        visibleSheets: inspectXlsxWorkbookBuffer(workbookBuffer),
        sheetSelectionAndHeaderMappingRequired: true
      };
    } else if (extension === "csv") {
      const csvBuffer = extractZipArchiveEntryBuffer(buffer, entry.name);
      item.sha256 = sha256(csvBuffer);
      const iterator = parseCsvRecords(Readable.from([csvBuffer]));
      const first = await iterator.next();
      if (!first.done) item.csvHeaders = first.value;
      if (!item.csvHeaders?.length) fail("DGIS_RESOURCE_CSV_HEADER_MISSING", "An archive CSV entry does not contain a header row: " + entry.name);
    }
    inventory.push(item);
  }
  return {
    schemaVersion: "medflow.dgis-resource-package-inspection.v1",
    status: "PACKAGE_INSPECTED_NOT_IMPORTED",
    source: {
      id: source.id,
      name: source.name,
      sourceVersion,
      institutionalUniverse: source.institutionalUniverse,
      sourceUrl: source.sourceUrl,
      referencePeriod: source.referencePeriod
    },
    provenance: {
      extractedAt,
      archiveSha256: archiveHash,
      archiveBytes: stat.size,
      fileCount: inventory.length,
      workbookCount: inventory.filter(item => item.extension === "xlsx").length,
      csvCount: inventory.filter(item => item.extension === "csv").length
    },
    inventory,
    governance: {
      dataPlane: "RESEARCH_STAGING",
      dataRowsImported: false,
      sourceValuesRetained: false,
      institutionalImportAllowed: false,
      clinicalCoreWritebackAllowed: false,
      modelTrainingStatus: "NOT_ASSESSED"
    },
    limitations: [
      ...source.limitations,
      "Inspection is structural only. Workbook names and sheet dimensions are not interpreted as clinical or operational resource definitions.",
      "Use the DGIS catalogue and descriptor files to verify units, years, geography and institutional coverage before creating an import mapping."
    ]
  };
}

export async function importDgisResourcePackage({
  sourceId,
  inputPath,
  sourceVersion,
  mapping,
  extractedAt = new Date().toISOString()
}) {
  const { source, stat } = await assertPackageInput({ sourceId, inputPath, sourceVersion });
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping) ||
      Object.keys(mapping).some(key => key !== "selections") ||
      !Array.isArray(mapping.selections) || mapping.selections.length < 1 ||
      mapping.selections.length > MAX_SELECTIONS) {
    fail("DGIS_RESOURCE_MAPPING_REQUIRED", "mapping.selections must contain 1-100 explicitly selected workbook/sheet mappings");
  }
  if (typeof extractedAt !== "string" || Number.isNaN(Date.parse(extractedAt)) ||
      !/^\d{4}-\d{2}-\d{2}T/.test(extractedAt) || !/(Z|[+-]\d{2}:\d{2})$/.test(extractedAt)) {
    fail("DGIS_RESOURCE_TIMESTAMP_INVALID", "extractedAt must be an ISO-8601 timestamp with timezone");
  }
  mapping.selections.forEach(validateSelection);
  const selectionKeys = mapping.selections.map(item => item.entry + "|" + (item.sheetName ?? ""));
  if (new Set(selectionKeys).size !== selectionKeys.length) {
    fail("DGIS_RESOURCE_DUPLICATE_SELECTION", "The same archive entry and sheet cannot be selected twice");
  }

  const buffer = await readFile(inputPath);
  const archiveHash = sha256(buffer);
  const packageInventory = new Map(inspectZipArchiveBuffer(buffer).map(item => [item.name, item]));
  const aggregates = new Map();
  const duplicateRecords = new Set();
  const selectionMetadata = [];
  let includedRows = 0;
  let excludedRows = 0;
  let totalReadRows = 0;

  for (const selection of mapping.selections) {
    const archiveEntry = packageInventory.get(selection.entry);
    if (!archiveEntry || selection.entry.endsWith("/") ||
        !["xlsx", "csv"].includes(selection.entry.split(".").pop().toLocaleLowerCase("en-US"))) {
      fail("DGIS_RESOURCE_ENTRY_UNSUPPORTED", "Selected archive entry must exist and be an XLSX or CSV file");
    }
    const extension = selection.entry.split(".").pop().toLocaleLowerCase("en-US");
    let records;
    let headerRow;
    let workbookSheetName = null;
    let csvIndexes = null;
    let csvHeaderWidth = null;
    const entryBuffer = extractZipArchiveEntryBuffer(buffer, selection.entry);
    const entryHash = sha256(entryBuffer);
    if (extension === "xlsx") {
      const workbookResult = parseXlsxWorksheetBuffer(entryBuffer, {
        sheetName: selection.sheetName,
        headerRow: selection.headerRow
      });
      records = workbookResult.records;
      headerRow = selection.headerRow;
      workbookSheetName = workbookResult.sheetName;
    } else {
      if (selection.sheetName) fail("DGIS_RESOURCE_CSV_SHEET_NOT_ALLOWED", "CSV selections cannot specify sheetName");
      if (selection.headerRow !== 1) fail("DGIS_RESOURCE_CSV_HEADER_ROW", "CSV resource selections must use headerRow=1");
      const iterator = parseCsvRecords(Readable.from([entryBuffer]));
      let header = null;
      const generator = (async function* () {
        for await (const cells of iterator) {
          if (header === null) {
            header = cells.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "").trim() : value.trim());
            if (!header.length || header.some(value => !value) ||
                new Set(header.map(normalizeKey)).size !== header.length) {
              fail("DGIS_RESOURCE_CSV_HEADER_INVALID", "Selected CSV has empty or duplicate headers");
            }
            csvHeaderWidth = header.length;
            const indexes = resolveHeaderIndexes(header, selection);
            yield { __header: true, indexes };
          } else {
            yield cells;
          }
        }
      })();
      const first = await generator.next();
      if (first.done || !first.value.__header) fail("DGIS_RESOURCE_CSV_HEADER_MISSING", "Selected CSV does not contain a header");
      csvIndexes = first.value.indexes;
      records = (async function* () {
        while (true) {
          const next = await generator.next();
          if (next.done) break;
          yield next.value;
        }
      })();
      headerRow = 1;
      selectionMetadata.push({
        archiveEntry: selection.entry,
        sheetName: null,
        headerRow,
        inputFormat: "CSV",
        entrySha256: entryHash,
        entryBytes: entryBuffer.length
      });
      // Preserve the exact header indexes outside the streaming row iterator.
    }

    if (extension === "xlsx") {
      const workbookInfo = inspectXlsxWorkbookBuffer(entryBuffer);
      const sheet = workbookInfo.find(item => item.name === workbookSheetName);
      selectionMetadata.push({
        archiveEntry: selection.entry,
        sheetName: workbookSheetName,
        headerRow,
        inputFormat: "XLSX",
        worksheetPath: sheet?.worksheetPath ?? null,
        worksheetDimension: sheet?.dimension ?? null,
        worksheetRowCount: sheet?.rowCount ?? null,
        entrySha256: entryHash,
        entryBytes: entryBuffer.length
      });
    }

    let headers = null;
    let indexes = extension === "csv" ? csvIndexes : null;
    let rowCount = 0;
    const facilityKeys = new Set();

    for await (const cells of records) {
      if (extension === "csv" && cells.length !== csvHeaderWidth) {
        fail("DGIS_RESOURCE_CSV_ROW_WIDTH", "Selected CSV row width does not match its header");
      }
      if (headers === null && extension === "xlsx") {
        headers = cells.map((value, index) => index === 0 ? String(value).replace(/^\uFEFF/, "").trim() : String(value).trim());
        if (!headers.length || headers.some(value => !value) ||
            new Set(headers.map(normalizeKey)).size !== headers.length) {
          fail("DGIS_RESOURCE_HEADER_INVALID", "Selected worksheet contains empty or duplicate headers");
        }
        indexes = resolveHeaderIndexes(headers, selection);
        continue;
      }
      rowCount += 1;
      totalReadRows += 1;
      if (totalReadRows > MAX_ROWS_PER_PACKAGE) fail("DGIS_RESOURCE_ROW_LIMIT", "Selected DGIS tables exceed the total row limit");

      const entityValue = normalizeText(cells[indexes.entityCode]);
      const municipalityValue = indexes.municipalityCode === undefined ? "" : normalizeText(cells[indexes.municipalityCode]);
      const geography = resolveQuerétaroGeography(entityValue, municipalityValue);
      if (geography.outsideState) {
        excludedRows += 1;
        continue;
      }

      const year = parseYear(indexes.year === undefined ? "" : cells[indexes.year], selection.fixedYear);
      const institution = selection.fixedInstitution ?? normalizeText(cells[indexes.institution]);
      const resourceFamily = selection.fixedResourceFamily ?? normalizeKey(cells[indexes.resourceFamily]).toLocaleLowerCase("en-US");
      const resourceName = getMappedValue(cells, indexes, "resourceName");
      const quantity = parseNumeric(cells[indexes.quantity], "quantity");
      const unit = selection.fixedUnit ?? getMappedValue(cells, indexes, "unit");
      const status = indexes.status === undefined ? "NOT_REPORTED" : getMappedValue(cells, indexes, "status");
      if (!institution) fail("RESOURCE_INSTITUTION_MISSING", "Resource row has no institution value and no fixedInstitution mapping");
      if (!RESOURCE_FAMILIES.has(resourceFamily)) {
        fail("RESOURCE_FAMILY_INVALID", "Resource family value is not one of the five supported normalized families");
      }
      if (!resourceName) fail("RESOURCE_NAME_MISSING", "Resource row has no resourceName");
      if (!unit) fail("RESOURCE_UNIT_MISSING", "Resource row has no unit");
      const facilityId = indexes.facilityId === undefined ? "" : getMappedValue(cells, indexes, "facilityId");
      if (facilityId) {
        const facilityKey = [
          selection.entry, workbookSheetName ?? "", facilityId, year,
          institution, resourceFamily, resourceName, unit, status
        ].join("|");
        if (facilityKeys.has(facilityKey)) {
          fail("DGIS_RESOURCE_DUPLICATE_FACILITY_MEASURE", "A facility/resource/year measurement appears more than once in the selected table");
        }
        facilityKeys.add(facilityKey);
      }
      const recordFingerprint = [
        selection.entry, workbookSheetName ?? "", geography.geographyLevel,
        geography.municipalityCode ?? "", year, institution, resourceFamily,
        resourceName, quantity, unit, status, facilityId
      ].join("|");
      if (duplicateRecords.has(recordFingerprint)) {
        fail("DGIS_RESOURCE_DUPLICATE_ROW", "A duplicate selected resource record was detected");
      }
      duplicateRecords.add(recordFingerprint);

      const key = [
        geography.geographyLevel, geography.municipalityCode ?? "", year,
        institution, resourceFamily, resourceName, unit, status,
        selection.entry, workbookSheetName ?? ""
      ].join("|");
      const aggregate = aggregates.get(key) ?? {
        sourceId,
        institutionalUniverse: source.institutionalUniverse,
        geographyLevel: geography.geographyLevel,
        entityCode: geography.entityCode,
        municipalityCode: geography.municipalityCode,
        municipality: geography.municipality,
        year,
        institution,
        resourceFamily,
        resourceName,
        quantity: 0,
        unit,
        status,
        sourceEntry: selection.entry,
        sourceSheet: workbookSheetName ?? "",
        sourceRecordCount: 0,
        facilityIdMapped: indexes.facilityId !== undefined,
        establishmentIds: new Set()
      };
      aggregate.quantity += quantity;
      aggregate.sourceRecordCount += 1;
      if (facilityId) aggregate.establishmentIds.add(facilityId);
      aggregates.set(key, aggregate);
      includedRows += 1;
    }

    if (extension === "xlsx" && headers === null) {
      fail("DGIS_RESOURCE_WORKSHEET_EMPTY", "Selected workbook worksheet contains no data records after the configured header");
    }
    if (rowCount < 1) fail("DGIS_RESOURCE_SELECTION_EMPTY", "Selected DGIS workbook/sheet contains no data records");
    const metadata = selectionMetadata.find(item => item.archiveEntry === selection.entry &&
      item.sheetName === (workbookSheetName ?? null));
    if (metadata) metadata.sourceRowsRead = rowCount;
  }

  if (includedRows < 1) fail("DGIS_RESOURCE_NO_QUERETARO_ROWS", "No Querétaro records were found in the selected DGIS resource tables");
  const outputRows = aggregateRows(aggregates).map(row => ({
    ...row,
    uniqueEstablishmentCount: row.facilityIdMapped ? row.establishmentIds.size : null
  }));
  const outputHeaders = [
    "source_id", "institutional_universe", "geography_level", "entity_code",
    "municipality_code", "municipality", "year", "institution", "resource_family",
    "resource_name", "quantity", "unit", "status", "source_entry", "source_sheet",
    "source_record_count", "unique_establishment_count"
  ];
  const outputCsv = writeCsv(outputHeaders, outputRows.map(row => [
    row.sourceId, row.institutionalUniverse, row.geographyLevel, row.entityCode,
    row.municipalityCode, row.municipality, row.year, row.institution, row.resourceFamily,
    row.resourceName, row.quantity, row.unit, row.status, row.sourceEntry, row.sourceSheet,
    row.sourceRecordCount, row.uniqueEstablishmentCount
  ]));
  const manifest = buildPackageManifest({
    source, sourceVersion, archiveHash, stat, mapping, selectionMetadata,
    includedRows, excludedRows, outputRows, outputCsv, extractedAt
  });
  return {
    outputName: "dgis-resources-queretaro-aggregates.csv",
    outputCsv,
    manifest
  };
}

function getMappedValue(cells, indexes, field) {
  if (indexes[field] === undefined) return "";
  return normalizeText(cells[indexes[field]]);
}
