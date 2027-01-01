import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import { parseCsvRecords } from "../../../src/data-sources/versioned-dataset.js";
import { getDataSourceDefinition } from "../../../src/data-sources/catalog.js";
import { getMunicipalPopulationEIC2025 } from "./queretaro-reference.js";

const SUPPORTED_EVIDENCE_SOURCES = new Set([
  "conapo_municipal_projections_2020_2040",
  "clues_annual_2025"
]);
const HASH_RE = /^[a-f0-9]{64}$/;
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
  const entity = normalizeKey(entityValue).replace(/^0+/, "");
  if (!entity) fail("MISSING_ENTITY_CODE", "A public-health record is missing its entity code");
  if (entity !== "22" && entity !== "QUERETARO" && entity !== "QUERÉTARO") {
    return { outsideState: true, municipality: null };
  }

  const raw = normalizeText(municipalityValue).replace(/\D/g, "");
  let code;
  if (/^22\d{3}$/.test(raw)) code = raw;
  else if (/^\d{1,3}$/.test(raw)) code = "22" + raw.padStart(3, "0");
  else fail("INVALID_MUNICIPALITY_CODE", "Querétaro row contains an invalid municipal key");

  const municipality = MUNICIPALITY_BY_CODE.get(code);
  if (!municipality) fail("UNKNOWN_QUERETARO_MUNICIPALITY", "Input contains a municipal key not present in the pinned Querétaro reference");
  return { outsideState: false, municipality };
}

function assertMapping(mapping, requiredKeys, sourceId) {
  if (!mapping || typeof mapping !== "object" || Array.isArray(mapping)) {
    fail("COLUMN_MAPPING_REQUIRED", "A JSON column mapping is required; the importer never guesses source headers");
  }
  for (const key of Object.keys(mapping)) {
    if (!requiredKeys.includes(key) && key !== "populationUnit" && key !== "operationalValues") {
      fail("UNSUPPORTED_MAPPING_FIELD", "Unsupported mapping field: " + key);
    }
  }
  for (const key of requiredKeys) {
    if (typeof mapping[key] !== "string" || !mapping[key].trim()) {
      fail("COLUMN_MAPPING_INCOMPLETE", "Missing source column mapping: " + key);
    }
  }
  if (sourceId === "conapo_municipal_projections_2020_2040" &&
      !["persons", "thousands"].includes(mapping.populationUnit)) {
    fail("POPULATION_UNIT_REQUIRED", "CONAPO populationUnit must be explicitly set to persons or thousands");
  }
  if (sourceId === "clues_annual_2025" &&
      (!Array.isArray(mapping.operationalValues) || mapping.operationalValues.length === 0 ||
       mapping.operationalValues.some(value => typeof value !== "string" || !value.trim()))) {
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

function resolveHeaders(header, mapping) {
  const indexes = new Map(header.map((value, index) => [normalizeKey(value), index]));
  const result = {};
  for (const [semanticKey, sourceColumn] of Object.entries(mapping)) {
    if (semanticKey === "populationUnit" || semanticKey === "operationalValues") continue;
    const index = indexes.get(normalizeKey(sourceColumn));
    if (index === undefined) fail("MAPPED_COLUMN_NOT_FOUND", "Mapped source column was not present in the CSV header: " + sourceColumn);
    result[semanticKey] = index;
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
    fail("UNSUPPORTED_PUBLIC_EVIDENCE_SOURCE", "This importer supports the pinned CONAPO municipal CSV and CLUES annual 2025 CSV sources only");
  }
  if (typeof inputPath !== "string" || !inputPath.trim()) fail("INPUT_FILE_REQUIRED", "A local CSV file path is required");
  if (typeof sourceVersion !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{1,99}$/.test(sourceVersion)) {
    fail("INVALID_SOURCE_VERSION", "sourceVersion must be a pinned, coded release identifier");
  }
  if (typeof extractedAt !== "string" || Number.isNaN(Date.parse(extractedAt)) || !/(Z|[+-]\d{2}:\d{2})$/.test(extractedAt)) {
    fail("INVALID_EXTRACTION_TIMESTAMP", "extractedAt must be an ISO-8601 timestamp with timezone");
  }

  const stat = await lstat(inputPath);
  if (!stat.isFile() || stat.isSymbolicLink()) fail("INPUT_MUST_BE_REGULAR_FILE", "Input must be a regular local file, not a symlink");
  if (stat.size < 1 || stat.size > source.maxPackageBytes) fail("INPUT_SIZE_OUT_OF_RANGE", "Input size is empty or exceeds the source-specific limit");
  if (!inputPath.toLowerCase().endsWith(".csv")) fail("CSV_INPUT_REQUIRED", "This first evidence importer accepts CSV files only");

  const requiredKeys = sourceId === "conapo_municipal_projections_2020_2040"
    ? ["entityCode", "municipalityCode", "year", "sex", "ageGroup", "population"]
    : ["entityCode", "municipalityCode", "facilityId", "institution", "facilityType", "operationStatus"];
  assertMapping(mapping, requiredKeys, sourceId);

  const inputHash = createHash("sha256");
  const records = new Map();
  const facilityIds = sourceId === "clues_annual_2025" ? new Set() : null;
  let headerIndexes = null;
  let expectedRowWidth = 0;
  let sourceRowCount = 0;
  let includedRowCount = 0;
  let excludedOtherEntityRowCount = 0;

  for await (const cells of parseCsvRecords(hashReadable(inputPath, inputHash))) {
    if (headerIndexes === null) {
      const header = cells.map((value, index) => index === 0 ? value.replace(/^\uFEFF/, "").trim() : value.trim());
      if (!header.length || header.some(value => !value) ||
          new Set(header.map(normalizeKey)).size !== header.length) {
        fail("INVALID_CSV_HEADER", "CSV contains empty or duplicate headers");
      }
      headerIndexes = resolveHeaders(header, mapping);
      expectedRowWidth = header.length;
      continue;
    }

    sourceRowCount += 1;
    if (cells.length !== expectedRowWidth) {
      fail("CSV_ROW_WIDTH_MISMATCH", "A source row has fewer fields than its selected header mapping");
    }

    const { outsideState, municipality } = resolveMunicipality(
      getValue(cells, headerIndexes, "entityCode"),
      getValue(cells, headerIndexes, "municipalityCode")
    );
    if (outsideState) {
      excludedOtherEntityRowCount += 1;
      continue;
    }

    if (sourceId === "conapo_municipal_projections_2020_2040") {
      const year = parseYear(getValue(cells, headerIndexes, "year"));
      const sex = getValue(cells, headerIndexes, "sex");
      const ageGroup = getValue(cells, headerIndexes, "ageGroup");
      if (!sex || !ageGroup) fail("MISSING_DEMOGRAPHIC_DIMENSION", "CONAPO sex and age-group dimensions cannot be empty");
      const multiplier = mapping.populationUnit === "thousands" ? 1000 : 1;
      const population = parseNumber(getValue(cells, headerIndexes, "population"), "population") * multiplier;
      const key = [municipality.code, year, normalizeKey(sex), normalizeKey(ageGroup)].join("|");
      if (records.has(key)) fail("DUPLICATE_DEMOGRAPHIC_CELL", "CONAPO contains a duplicate municipality/year/sex/age-group cell");
      records.set(key, {
        municipalityCode: municipality.code,
        municipality: municipality.name,
        economicRegion: municipality.economicRegion,
        year,
        sex,
        ageGroup,
        population,
        evidenceType: year <= 2020 ? "historical_demographic_reconstruction" : "official_demographic_projection"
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
  const rows = sourceId === "conapo_municipal_projections_2020_2040"
    ? sortRows([...records.values()], ["municipalityCode", "year", "sex", "ageGroup"])
    : sortRows([...records.values()], ["municipalityCode", "institution", "facilityType", "operationStatus"]);
  const outputHeaders = sourceId === "conapo_municipal_projections_2020_2040"
    ? ["municipality_code", "municipality", "economic_region", "year", "sex", "age_group", "population", "evidence_type"]
    : ["municipality_code", "municipality", "economic_region", "institution", "facility_type", "operation_status", "facility_count", "operational_facility_count"];
  const outputCsv = writeCsv(outputHeaders, rows.map(row => sourceId === "conapo_municipal_projections_2020_2040"
    ? [row.municipalityCode, row.municipality, row.economicRegion, row.year, row.sex, row.ageGroup, row.population, row.evidenceType]
    : [row.municipalityCode, row.municipality, row.economicRegion, row.institution, row.facilityType, row.operationStatus, row.facilityCount, row.operationalFacilityCount]));
  const outputName = sourceId === "conapo_municipal_projections_2020_2040"
    ? "conapo-municipal-age-sex-projections.csv"
    : "clues-municipal-establishment-counts.csv";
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
      inputSha256: inputHash.digest("hex"),
      inputBytes: stat.size,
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
          outputDimensions: ["municipality", "year", "sex", "quinquennial_age_group"],
          populationUniverse: "CONAPO municipal reconstruction/projection universe; not substituted for INEGI EIC 2025 private-dwelling estimates"
        }
      : {
          evidenceClass: "public_nominal_facility_registry_aggregated_to_municipality",
          referencePeriod: "2025 annual establishment closing",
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
  const manifest = {
    ...result.manifest,
    outputs: [
      ...result.manifest.outputs,
      { fileName: "public-health-evidence-manifest.json", sha256: sha256(JSON.stringify(result.manifest)) }
    ]
  };
  return {
    outputName: result.outputName,
    outputCsv: result.outputCsv,
    manifest,
    outputDir
  };
}
