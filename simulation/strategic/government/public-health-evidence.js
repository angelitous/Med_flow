import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import { parseCsvRecords } from "../../../src/data-sources/versioned-dataset.js";
import { parseXlsxWorksheetRecords } from "./xlsx-worksheet.js";
import { getDataSourceDefinition } from "../../../src/data-sources/catalog.js";
import { getMunicipalPopulationEIC2025 } from "./queretaro-reference.js";

const XLSX_EVIDENCE_SOURCES = new Set([
  "clues_monthly_2026_11",
  "clues_official_catalog_2026_09"
]);
const SUPPORTED_EVIDENCE_SOURCES = new Set([
  "conapo_municipal_projections_2020_2040",
  "clues_annual_2025",
  ...XLSX_EVIDENCE_SOURCES
]);
const CONAPO_AGE_GROUPS = Object.freeze([
  "00-04", "05-09", "10-14", "15-19", "20-24", "25-29",
  "30-34", "35-39", "40-44", "45-49", "50-54", "55-59",
  "60-64", "65-69", "70-74", "75-79", "80-84", "85+"
]);
const MUNICIPALITIES = getMunicipalPopulationEIC2025();
const MUNICIPALITY_BY_CODE = new Map(MUNICIPALITIES.map(item => [item.code, item]));

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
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

async function* hashReadable(path, hash) {
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    yield chunk;
  }
}

function normalizeText(value) {
  return String(value ?? "").trim().normalize("NFC");
}

function normalizeKey(value) {
  return normalizeText(value).toLocaleUpperCase("en-US");
}

function resolveMunicipality(entityValue, municipalityValue) {
  const raw = normalizeText(municipalityValue).replace(/\D/g, "");
  let entity = normalizeKey(entityValue).replace(/^0+/, "");
  let code;
  if (/^\d{5}$/.test(raw)) {
    code = raw;
    const entityFromMunicipalKey = raw.slice(0, 2);
    if (entity && entity !== entityFromMunicipalKey) {
      fail("GEOGRAPHIC_KEY_MISMATCH", "Entity code and five-digit municipal key do not agree");
    }
    entity = entity || entityFromMunicipalKey;
  } else if (/^\d{1,3}$/.test(raw)) {
    if (!entity) fail("MISSING_ENTITY_CODE", "A three-digit municipal key requires an entity code");
    if (entity === "QUERETARO" || entity === "QUERÉTARO") entity = "22";
    code = entity === "22" ? "22" + raw.padStart(3, "0") : null;
  } else {
    fail("INVALID_MUNICIPALITY_CODE", "Public-health row contains an invalid municipal key");
  }

  if (!entity) fail("MISSING_ENTITY_CODE", "A public-health row is missing its entity code");
  if (entity !== "22" && entity !== "QUERETARO" && entity !== "QUERÉTARO") {
    return { outsideState: true, municipality: null };
  }
  if (!code) fail("INVALID_MUNICIPALITY_CODE", "Querétaro row could not be mapped to a five-digit municipal key");
  const municipality = MUNICIPALITY_BY_CODE.get(code);
  if (!municipality) fail("UNKNOWN_QUERETARO_MUNICIPALITY", "Input contains a municipal key not present in the pinned Querétaro reference");
  return { outsideState: false, municipality };
}

function assertMapping(mapping, requiredKeys, sourceId) {
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
    fail("COLUMN_MAPPING_REQUIRED", "A JSON column mapping is required; the importer never guesses source headers");
  }
  const allowedKeys = sourceId === "conapo_municipal_projections_2020_2040"
    ? ["entityCode", "municipalityCode", "year", "sex", "totalPopulation", "ageColumns", "populationUnit"]
    : [
        ...requiredKeys,
        "operationalValues",
        ...(XLSX_EVIDENCE_SOURCES.has(sourceId) ? ["sheetName", "headerRow"] : [])
      ];
  for (const key of Object.keys(mapping)) {
    if (!allowedKeys.includes(key)) fail("UNSUPPORTED_MAPPING_FIELD", "Unsupported mapping field: " + key);
  }
  for (const key of requiredKeys) {
    if (key === "entityCode" && sourceId === "conapo_municipal_projections_2020_2040") continue;
    if (typeof mapping[key] !== "string" || !mapping[key].trim()) {
      fail("COLUMN_MAPPING_INCOMPLETE", "Missing source column mapping: " + key);
    }
  }

  if (sourceId === "conapo_municipal_projections_2020_2040") {
    if (!["persons", "thousands"].includes(mapping.populationUnit)) {
      fail("POPULATION_UNIT_REQUIRED", "CONAPO populationUnit must explicitly be persons or thousands");
    }
    if (!mapping.ageColumns || typeof mapping.ageColumns !== "object" || Array.isArray(mapping.ageColumns)) {
      fail("AGE_GROUP_MAPPING_REQUIRED", "CONAPO mapping must explicitly identify all 18 quinquennial age columns");
    }
    const mappedGroups = Object.keys(mapping.ageColumns).sort();
    if (mappedGroups.length !== CONAPO_AGE_GROUPS.length ||
        CONAPO_AGE_GROUPS.some(group => !mappedGroups.includes(group))) {
      fail("INCOMPLETE_AGE_GROUP_MAPPING", "CONAPO mapping must include exactly the 18 age groups from 00-04 through 85+");
    }
    for (const [ageGroup, column] of Object.entries(mapping.ageColumns)) {
      if (typeof column !== "string" || !column.trim()) {
        fail("INVALID_AGE_GROUP_COLUMN", "Age group " + ageGroup + " must map to an exact CSV header");
      }
    }
  } else if (!Array.isArray(mapping.operationalValues) || mapping.operationalValues.length === 0 ||
      mapping.operationalValues.some(value => typeof value !== "string" || !value.trim())) {
    fail("OPERATIONAL_STATUS_VALUES_REQUIRED", "CLUES mapping must explicitly list the exact values treated as operational");
  }
}

function parseNumber(value, fieldName) {
  const normalized = normalizeText(value).replaceAll(",", "");
  if (!normalized) fail("MISSING_NUMERIC_VALUE", fieldName + " is missing");
  const number = Number(normalized);
  if (!Number.isFinite(number) || number < 0) fail("INVALID_NUMERIC_VALUE", fieldName + " must be a finite non-negative number");
  return number;
}

function parseYear(value) {
  const year = Number(normalizeText(value));
  if (!Number.isInteger(year) || year < 1990 || year > 2040) {
    fail("INVALID_PROJECTION_YEAR", "CONAPO year must be an integer between 1990 and 2040");
  }
  return year;
}

function resolveHeaders(header, mapping, sourceId) {
  const indexes = new Map(header.map((value, index) => [normalizeKey(value), index]));
  const result = {};
  for (const [semanticKey, sourceColumn] of Object.entries(mapping)) {
    if (["populationUnit", "operationalValues", "ageColumns", "sheetName", "headerRow"].includes(semanticKey) ||
        (semanticKey === "entityCode" && !sourceColumn)) continue;
    const index = indexes.get(normalizeKey(sourceColumn));
    if (index === undefined) fail("MAPPED_COLUMN_NOT_FOUND", "Mapped source column was not present in the CSV header: " + sourceColumn);
    result[semanticKey] = index;
  }
  if (sourceId === "conapo_municipal_projections_2020_2040") {
    result.ageColumns = Object.fromEntries(Object.entries(mapping.ageColumns).map(([ageGroup, sourceColumn]) => {
      const index = indexes.get(normalizeKey(sourceColumn));
      if (index === undefined) fail("MAPPED_COLUMN_NOT_FOUND", "Mapped CONAPO age-group column was not present: " + sourceColumn);
      return [ageGroup, index];
    }));
  }
  return result;
}

function getValue(cells, indexes, semanticKey) {
  return normalizeText(cells[indexes[semanticKey]]);
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function writeCsv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

function sortRows(rows, keys) {
  return [...rows].sort((left, right) => {
    for (const key of keys) {
      const comparison = String(left[key]).localeCompare(String(right[key]), "en");
      if (comparison) return comparison;
    }
    return 0;
  });
}

async function readAndAggregate({ sourceId, inputPath, sourceVersion, mapping, extractedAt }) {
  const source = getDataSourceDefinition(sourceId);
  if (!source || !SUPPORTED_EVIDENCE_SOURCES.has(sourceId)) {
    fail("UNSUPPORTED_PUBLIC_EVIDENCE_SOURCE", "This importer supports the pinned CONAPO and CLUES public CSV/XLSX releases only");
  }
  if (typeof inputPath !== "string" || !inputPath.trim()) fail("INPUT_FILE_REQUIRED", "A local source file path is required");
  if (typeof sourceVersion !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,99}$/.test(sourceVersion)) {
    fail("INVALID_SOURCE_VERSION", "sourceVersion must be a pinned, coded release identifier");
  }
  if (XLSX_EVIDENCE_SOURCES.has(sourceId) && sourceVersion !== source.latestKnownPublicationRevision) {
    fail("SOURCE_VERSION_MISMATCH", "The CLUES XLSX sourceVersion must match the exact registered workbook revision");
  }
  if (typeof extractedAt !== "string" || Number.isNaN(Date.parse(extractedAt)) ||
      !/^\d{4}-\d{2}-\d{2}T/.test(extractedAt) || !/(Z|[+-]\d{2}:\d{2})$/.test(extractedAt)) {
    fail("INVALID_EXTRACTION_TIMESTAMP", "extractedAt must be an ISO-8601 timestamp with timezone");
  }

  const stat = await lstat(inputPath);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("INPUT_MUST_BE_REGULAR_FILE", "Input must be a regular local file, not a symlink");
  if (stat.size < 1 || stat.size > source.maxPackageBytes) fail("INPUT_SIZE_OUT_OF_RANGE", "Input size is empty or exceeds the source-specific limit");
  const isXlsxSource = XLSX_EVIDENCE_SOURCES.has(sourceId);
  if (isXlsxSource && !inputPath.toLowerCase().endsWith(".xlsx")) {
    fail("XLSX_INPUT_REQUIRED", "The selected CLUES source must be supplied as an XLSX workbook");
  }
  if (!isXlsxSource && !inputPath.toLowerCase().endsWith(".csv")) {
    fail("CSV_INPUT_REQUIRED", "This evidence source must be supplied as a CSV file");
  }

  const requiredKeys = sourceId === "conapo_municipal_projections_2020_2040"
    ? ["municipalityCode", "year", "sex", "totalPopulation"]
    : ["entityCode", "municipalityCode", "facilityId", "institution", "facilityType", "operationStatus"];
  assertMapping(mapping, requiredKeys, sourceId);
  if (isXlsxSource && (!Number.isInteger(mapping.headerRow) || mapping.headerRow < 1 || mapping.headerRow > 200)) {
    fail("XLSX_HEADER_ROW_REQUIRED", "Monthly CLUES mapping must specify the exact headerRow (1-200)");
  }

  const inputHash = createHash("sha256");
  const xlsxInput = isXlsxSource
    ? await parseXlsxWorksheetRecords(inputPath, { sheetName: mapping.sheetName, headerRow: mapping.headerRow })
    : null;
  const inputRecords = isXlsxSource
    ? xlsxInput.records
    : parseCsvRecords(hashReadable(inputPath, inputHash));
  const records = new Map();
  const facilityIds = sourceId !== "conapo_municipal_projections_2020_2040" ? new Set() : null;
  let headerIndexes = null;
  let expectedRowWidth = 0;
  let sourceRowCount = 0;
  let includedRowCount = 0;
  let excludedOtherEntityRowCount = 0;
  let populationTotalReconciliationCount = 0;

  for await (const cells of inputRecords) {
    if (headerIndexes === null) {
      const header = cells.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "").trim() : value.trim());
      if (!header.length || header.some(value => !value) ||
          new Set(header.map(normalizeKey)).size !== header.length) {
        fail("INVALID_CSV_HEADER", "CSV contains empty or duplicate headers");
      }
      headerIndexes = resolveHeaders(header, mapping, sourceId);
      expectedRowWidth = header.length;
      continue;
    }

    sourceRowCount += 1;
    if (cells.length !== expectedRowWidth) {
      fail("CSV_ROW_WIDTH_MISMATCH", "A source row has a different number of fields than its header");
    }

    const entityValue = headerIndexes.entityCode === undefined
      ? ""
      : getValue(cells, headerIndexes, "entityCode");
    const { outsideState, municipality } = resolveMunicipality(
      entityValue,
      getValue(cells, headerIndexes, "municipalityCode")
    );
    if (outsideState) {
      excludedOtherEntityRowCount += 1;
      continue;
    }

    if (sourceId === "conapo_municipal_projections_2020_2040") {
      const year = parseYear(getValue(cells, headerIndexes, "year"));
      const sex = getValue(cells, headerIndexes, "sex");
      if (!sex) fail("MISSING_DEMOGRAPHIC_DIMENSION", "CONAPO sex dimension cannot be empty");
      const key = [municipality.code, year, normalizeKey(sex)].join("|");
      if (records.has(key)) fail("DUPLICATE_DEMOGRAPHIC_CELL", "CONAPO contains a duplicate municipality/year/sex record");
      const multiplier = mapping.populationUnit === "thousands" ? 1000 : 1;
      const totalPopulation = parseNumber(getValue(cells, headerIndexes, "totalPopulation"), "totalPopulation") * multiplier;
      const cohorts = CONAPO_AGE_GROUPS.map(ageGroup => ({
        ageGroup,
        population: parseNumber(cells[headerIndexes.ageColumns[ageGroup]], "population " + ageGroup) * multiplier
      }));
      const cohortTotal = cohorts.reduce((sum, cohort) => sum + cohort.population, 0);
      const tolerance = Math.max(0.000001, totalPopulation * 0.000001);
      if (Math.abs(cohortTotal - totalPopulation) > tolerance) {
        fail("DEMOGRAPHIC_TOTAL_MISMATCH", "CONAPO quinquennial age groups do not reconcile to the reported total population");
      }
      populationTotalReconciliationCount += 1;
      records.set(key, {
        municipalityCode: municipality.code,
        municipality: municipality.name,
        economicRegion: municipality.economicRegion,
        year,
        sex,
        totalPopulation,
        cohorts
      });
    } else {
      const facilityId = getValue(cells, headerIndexes, "facilityId");
      if (!facilityId) fail("MISSING_FACILITY_IDENTIFIER", "CLUES row is missing its facility key");
      if (facilityIds.has(facilityId)) fail("DUPLICATE_FACILITY_IDENTIFIER", "CLUES annual file contains a duplicate facility key");
      facilityIds.add(facilityId);

      const institution = getValue(cells, headerIndexes, "institution") || "UNKNOWN";
      const facilityType = getValue(cells, headerIndexes, "facilityType") || "UNKNOWN";
      const operationStatus = getValue(cells, headerIndexes, "operationStatus") || "UNKNOWN";
      const operationalValues = new Set(mapping.operationalValues.map(normalizeKey));
      const isOperational = operationalValues.has(normalizeKey(operationStatus));
      const key = [municipality.code, normalizeKey(institution), normalizeKey(facilityType), normalizeKey(operationStatus)].join("|");
      const existing = records.get(key) ?? {
        municipalityCode: municipality.code,
        municipality: municipality.name,
        economicRegion: municipality.economicRegion,
        institution,
        facilityType,
        operationStatus,
        facilityCount: 0,
        operationalFacilityCount: 0
      };
      existing.facilityCount += 1;
      if (isOperational) existing.operationalFacilityCount += 1;
      records.set(key, existing);
    }
    includedRowCount += 1;
  }

  if (headerIndexes === null || sourceRowCount === 0) fail("EMPTY_CSV_DATASET", "CSV must include a header and at least one data row");
  if (includedRowCount === 0) fail("NO_QUERETARO_RECORDS", "The selected dataset contains no rows for Querétaro (state code 22)");
  let rows;
  let outputHeaders;
  if (sourceId === "conapo_municipal_projections_2020_2040") {
    rows = sortRows([...records.values()], ["municipalityCode", "year", "sex"])
      .flatMap(record => record.cohorts.map(cohort => ({
        municipalityCode: record.municipalityCode,
        municipality: record.municipality,
        economicRegion: record.economicRegion,
        year: record.year,
        sex: record.sex,
        ageGroup: cohort.ageGroup,
        population: cohort.population,
        totalPopulation: record.totalPopulation,
        evidenceType: record.year <= 2020 ? "historical_demographic_reconstruction" : "official_demographic_projection"
      })));
    outputHeaders = ["municipality_code", "municipality", "economic_region", "year", "sex", "age_group", "population", "reported_total_population", "evidence_type"];
  } else {
    rows = sortRows([...records.values()], ["municipalityCode", "institution", "facilityType", "operationStatus"]);
    outputHeaders = ["municipality_code", "municipality", "economic_region", "institution", "facility_type", "operation_status", "facility_count", "operational_facility_count"];
  }
  const outputCsv = writeCsv(outputHeaders, rows.map(row => sourceId === "conapo_municipal_projections_2020_2040"
    ? [row.municipalityCode, row.municipality, row.economicRegion, row.year, row.sex, row.ageGroup, row.population, row.totalPopulation, row.evidenceType]
    : [row.municipalityCode, row.municipality, row.economicRegion, row.institution, row.facilityType, row.operationStatus, row.facilityCount, row.operationalFacilityCount]));
  const outputName = sourceId === "conapo_municipal_projections_2020_2040"
    ? "conapo-municipal-age-sex-projections.csv"
    : sourceId === "clues_monthly_2026_11"
      ? "clues-municipal-establishment-counts-2026-11.csv"
      : sourceId === "clues_official_catalog_2026_09"
        ? "clues-municipal-establishment-counts-2026-09.csv"
        : "clues-municipal-establishment-counts-2025.csv";
  const outputSha256 = sha256(outputCsv);
  const municipalityCodes = [...new Set(rows.map(row => row.municipalityCode))].sort();
  const manifest = {
    schemaVersion: "medflow.public-health-evidence-manifest.v1",
    source: {
      id: source.id,
      name: source.name,
      provider: source.provider,
      sourceVersion,
      sourceUrl: source.sourceUrl,
      documentationUrl: source.documentationUrl,
      accessClass: source.accessClass,
      dataPlane: source.dataPlane,
      licenseReviewStatus: source.licenseReviewStatus,
      publishedLicense: source.publishedLicense
    },
    provenance: {
      extractedAt,
      inputSha256: isXlsxSource ? xlsxInput.sha256 : inputHash.digest("hex"),
      inputBytes: stat.size,
      inputFormat: isXlsxSource ? "XLSX" : "CSV",
      ...(isXlsxSource ? { workbookSheetName: xlsxInput.sheetName, workbookHeaderRow: xlsxInput.headerRow } : {}),
      mappingSha256: sha256(canonicalJson(mapping)),
      mappingType: "explicit_operator_supplied_column_mapping_no_header_guessing",
      sourceRowCount,
      includedQuerétaroRowCount: includedRowCount,
      excludedOtherEntityRowCount,
      outputRowCount: rows.length
    },
    coverage: {
      stateCode: "22",
      municipalityCount: municipalityCodes.length,
      municipalityCodes,
      completeEighteenMunicipalityCoverage: municipalityCodes.length === MUNICIPALITIES.length,
      missingMunicipalityCodes: MUNICIPALITIES.map(item => item.code).filter(code => !municipalityCodes.includes(code))
    },
    evidence: sourceId === "conapo_municipal_projections_2020_2040"
      ? {
          evidenceClass: "official_municipal_demographic_reconstruction_and_projection",
          historicalReconstructionYears: [1990, 2020],
          projectionYears: [2021, 2040],
          populationUnit: mapping.populationUnit,
          reconciledMunicipalityYearSexRecords: populationTotalReconciliationCount,
          ageGroups: [...CONAPO_AGE_GROUPS],
          outputDimensions: ["municipality", "year", "sex", "quinquennial_age_group"],
          populationUniverse: "CONAPO municipal reconstruction/projection universe; not substituted for INEGI EIC 2025 private-dwelling estimates"
        }
      : {
          evidenceClass: "public_nominal_facility_registry_aggregated_to_municipality",
          referencePeriod: source.referencePeriod ?? "2025 annual establishment closing",
          ...(isXlsxSource ? { workbookSheetName: xlsxInput.sheetName, workbookHeaderRow: xlsxInput.headerRow } : {}),
          catalogueRevision: source.latestKnownPublicationRevision ?? sourceVersion,
          outputDimensions: ["municipality", "institution", "facility_type", "operation_status"],
          uniqueFacilityKeysObserved: facilityIds.size,
          rowLevelFacilityIdentifiersRetained: false,
          contactFieldsRetained: false,
          addressFieldsRetained: false,
          operationalStatusRule: "Explicit operator-supplied operationalValues; all other status categories remain separate and are not silently counted as operational"
        },
    governance: {
      requiredPlane: "RESEARCH_STAGING",
      rawInputCopiedToOutput: false,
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
      "The actual source file was not included in this code change; this importer was tested against synthetic fixtures only. The manifest generated from an operator-supplied source file is the evidence of a real import.",
      ...(isXlsxSource ? ["XLSX support accepts ordinary non-ZIP64 OOXML workbooks with one selected visible worksheet; formulas, external relationships, encrypted parts and unsafe ZIP layouts are rejected."] : []),
      "A complete municipal key count does not establish completeness of all establishments, institutions or service lines in the state."
    ],
    outputs: [{
      fileName: outputName,
      rowCount: rows.length,
      sha256: outputSha256
    }]
  };
  return { outputName, outputCsv, manifest };
}

export async function importQueretaroPublicHealthEvidence({
  sourceId,
  inputPath,
  sourceVersion,
  mapping,
  outputDir,
  extractedAt = new Date().toISOString()
}) {
  if (typeof outputDir !== "string" || !outputDir.trim()) fail("OUTPUT_DIRECTORY_REQUIRED", "A separate output directory is required");
  const result = await readAndAggregate({ sourceId, inputPath, sourceVersion, mapping, extractedAt });
  return {
    outputName: result.outputName,
    outputCsv: result.outputCsv,
    manifest: result.manifest,
    outputDir
  };
}
