import { getDataSourceDefinition } from "../../../src/data-sources/catalog.js";

const SUPPORTED_SOURCES = new Set([
  "sinba_egresos_2025",
  "sinba_urgencias_2025",
  "sinba_sis_consolidated_2025",
  "sinba_sis_consolidated_2026"
]);

const INSTITUTIONAL_UNIVERSES = new Set([
  "SSA_ONLY",
  "OPD_IMSS_BIENESTAR_ONLY",
  "SSA_AND_OPD_IMSS_BIENESTAR",
  "SECTOR_WIDE",
  "SECTOR_MORBIDITY"
]);

const HASH_PATTERN = /^[a-f0-9]{64}$/i;
const DIMENSION_KEYS = Object.freeze(["entityCode", "geographyCode", "institution", "year"]);

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}

function requireObject(value, name) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    fail("SINBA_CONTRACT_OBJECT_REQUIRED", name + " must be an object");
  }
}

function requireText(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    fail("SINBA_CONTRACT_FIELD_REQUIRED", name + " must be a non-empty string");
  }
  return value.trim();
}

function requireSha256(value, name) {
  if (typeof value !== "string" || !HASH_PATTERN.test(value)) {
    fail("SINBA_CONTRACT_HASH_INVALID", name + " must be a 64-character SHA-256 hex digest");
  }
  return value.toLowerCase();
}

function requireDimensionMappings(dimensions, cadence) {
  requireObject(dimensions, "mapping.dimensions");
  const required = cadence === "MONTHLY" ? [...DIMENSION_KEYS, "month"] : DIMENSION_KEYS;
  for (const key of required) requireText(dimensions[key], "mapping.dimensions." + key);
  for (const key of Object.keys(dimensions)) {
    if (![...DIMENSION_KEYS, "month", "sex", "ageGroup", "diagnosis", "serviceLine"].includes(key)) {
      fail("SINBA_CONTRACT_DIMENSION_UNSUPPORTED", "Unsupported mapped dimension: " + key);
    }
  }
}

function validateMeasure(measure, cadence, mappedDimensionKeys) {
  requireObject(measure, "mapping.measure");
  const variableCode = requireText(measure.variableCode, "mapping.measure.variableCode");
  const unit = requireText(measure.unit, "mapping.measure.unit");
  const semanticType = requireText(measure.semanticType, "mapping.measure.semanticType");
  const aggregationRule = requireText(measure.aggregationRule, "mapping.measure.aggregationRule");

  if (semanticType === "additive_flow") {
    if (aggregationRule !== "sum_mutually_exclusive_detail_rows") {
      fail("SINBA_CONTRACT_ADDITIVE_RULE_INVALID", "Additive flows require sum_mutually_exclusive_detail_rows");
    }
    if (measure.excludeSubtotalRows !== true || !Array.isArray(measure.mutuallyExclusiveDimensions) ||
        measure.mutuallyExclusiveDimensions.length === 0) {
      fail("SINBA_CONTRACT_ADDITIVE_DIMENSIONS_REQUIRED", "Additive measures must exclude subtotal rows and declare mutually exclusive dimensions");
    }
    const declared = new Set();
    for (const dimension of measure.mutuallyExclusiveDimensions) {
      if (typeof dimension !== "string" || !dimension.trim()) {
        fail("SINBA_CONTRACT_ADDITIVE_DIMENSIONS_INVALID", "Mutually exclusive dimensions must be non-empty strings");
      }
      if (!mappedDimensionKeys.has(dimension)) {
        fail("SINBA_CONTRACT_ADDITIVE_DIMENSION_UNMAPPED", "Every additive dimension must have an exact source-header mapping");
      }
      if (declared.has(dimension)) {
        fail("SINBA_CONTRACT_ADDITIVE_DIMENSION_DUPLICATE", "Mutually exclusive dimensions must be unique");
      }
      declared.add(dimension);
    }
  } else if (semanticType === "non_additive_snapshot") {
    if (cadence !== "MONTHLY" || aggregationRule !== "select_latest_month_in_period") {
      fail("SINBA_CONTRACT_SNAPSHOT_RULE_INVALID", "Non-additive monthly snapshots must use select_latest_month_in_period");
    }
    if (measure.excludeSubtotalRows !== true) {
      fail("SINBA_CONTRACT_SUBTOTAL_POLICY_REQUIRED", "Snapshot measures must explicitly exclude subtotal/total rows");
    }
  } else if (semanticType === "rate_or_ratio") {
    if (aggregationRule !== "recompute_from_numerator_denominator") {
      fail("SINBA_CONTRACT_RATIO_RULE_INVALID", "Rates and ratios must be recomputed from components, never summed");
    }
    requireText(measure.numeratorVariableCode, "mapping.measure.numeratorVariableCode");
    requireText(measure.denominatorVariableCode, "mapping.measure.denominatorVariableCode");
    if (measure.numeratorVariableCode === measure.denominatorVariableCode) {
      fail("SINBA_CONTRACT_RATIO_COMPONENTS_INVALID", "Numerator and denominator variables must be different");
    }
  } else {
    fail("SINBA_CONTRACT_MEASURE_SEMANTICS_INVALID", "semanticType must be additive_flow, non_additive_snapshot or rate_or_ratio");
  }

  return {
    variableCode,
    unit,
    semanticType,
    aggregationRule,
    ...(semanticType === "additive_flow" ? {
      mutuallyExclusiveDimensions: [...measure.mutuallyExclusiveDimensions],
      excludeSubtotalRows: true
    } : {}),
    ...(semanticType === "non_additive_snapshot" ? {
      excludeSubtotalRows: true
    } : {}),
    ...(semanticType === "rate_or_ratio" ? {
      numeratorVariableCode: measure.numeratorVariableCode,
      denominatorVariableCode: measure.denominatorVariableCode
    } : {})
  };
}

const SLICE_DEFINITIONS = Object.freeze({
  sinba_egresos_2025: {
    SSA_HOSPITAL_DISCHARGES: ["SSA_ONLY"],
    OPD_IMSS_BIENESTAR_HOSPITAL_DISCHARGES: ["OPD_IMSS_BIENESTAR_ONLY"],
    SECTOR_MORBIDITY: ["SECTOR_MORBIDITY", "SECTOR_WIDE"]
  },
  sinba_urgencias_2025: {
    SSA_URGENT_CARE: ["SSA_ONLY"],
    OPD_IMSS_BIENESTAR_URGENT_CARE: ["OPD_IMSS_BIENESTAR_ONLY"]
  }
});

const SLICE_VALIDATION_STATUSES = new Set([
  "PENDING_ENTITY_VALIDATION",
  "ENTITY_VALIDATED",
  "PENDING_FEDERAL_PROGRAM_VALIDATION",
  "FEDERAL_PROGRAM_VALIDATED",
  "MIXED_OR_UNRESOLVED"
]);

function validateSliceEvidence(sourceId, input, institutionalUniverse) {
  const definitions = SLICE_DEFINITIONS[sourceId];
  if (!definitions) return null;

  const sliceDefinition = requireText(input.sliceDefinition, "sliceDefinition");
  const allowedUniverses = definitions[sliceDefinition];
  if (!allowedUniverses) {
    fail("SINBA_CONTRACT_SLICE_DEFINITION_UNSUPPORTED", "sliceDefinition is not registered for this SINBA product");
  }
  if (!allowedUniverses.includes(institutionalUniverse)) {
    fail("SINBA_CONTRACT_SLICE_UNIVERSE_MISMATCH", "sliceDefinition and institutionalUniverse do not describe the same product slice");
  }

  const slicePublicationLabel = requireText(input.slicePublicationLabel, "slicePublicationLabel");
  if (!["DEFINITIVA", "PRELIMINAR"].includes(slicePublicationLabel)) {
    fail("SINBA_CONTRACT_SLICE_PUBLICATION_LABEL_INVALID", "slicePublicationLabel must be DEFINITIVA or PRELIMINAR");
  }
  const sliceValidationStatus = requireText(input.sliceValidationStatus, "sliceValidationStatus");
  if (!SLICE_VALIDATION_STATUSES.has(sliceValidationStatus)) {
    fail("SINBA_CONTRACT_SLICE_VALIDATION_STATUS_INVALID", "sliceValidationStatus is not a supported validation state");
  }
  const sliceStatusEvidenceSha256 = requireSha256(
    input.sliceStatusEvidenceSha256,
    "sliceStatusEvidenceSha256"
  );
  const sliceStatusEvidenceUrl = requireText(input.sliceStatusEvidenceUrl, "sliceStatusEvidenceUrl");
  let evidenceUrl;
  try {
    evidenceUrl = new URL(sliceStatusEvidenceUrl);
  } catch {
    fail("SINBA_CONTRACT_SLICE_EVIDENCE_URL_INVALID", "sliceStatusEvidenceUrl must be a valid official HTTPS URL");
  }
  if (evidenceUrl.protocol !== "https:" ||
      !(evidenceUrl.hostname === "sinba.salud.gob.mx" || evidenceUrl.hostname.endsWith(".gob.mx"))) {
    fail("SINBA_CONTRACT_SLICE_EVIDENCE_URL_INVALID", "sliceStatusEvidenceUrl must use an official HTTPS government domain");
  }

  const effectiveEvidenceStatus =
    slicePublicationLabel === "DEFINITIVA" &&
    ["ENTITY_VALIDATED", "FEDERAL_PROGRAM_VALIDATED"].includes(sliceValidationStatus)
      ? "DEFINITIVE_VALIDATION_EVIDENCE_PRESENT"
      : "PRELIMINARY_OR_UNRESOLVED";

  return {
    definition: sliceDefinition,
    institutionalUniverse,
    publicationLabel: slicePublicationLabel,
    validationStatus: sliceValidationStatus,
    effectiveEvidenceStatus,
    evidenceUrl: evidenceUrl.toString(),
    evidenceSha256: sliceStatusEvidenceSha256
  };
}

export function validateSinbaCubeEvidenceContract(input) {
  requireObject(input, "input");
  const sourceId = requireText(input.sourceId, "sourceId");
  if (!SUPPORTED_SOURCES.has(sourceId)) {
    fail("SINBA_CONTRACT_SOURCE_UNSUPPORTED", "Only pinned SINBA 2025/2026 Egresos, Urgencias and SIS cubes are supported");
  }
  const source = getDataSourceDefinition(sourceId);
  if (!source) fail("SINBA_CONTRACT_SOURCE_UNREGISTERED", "Source is not present in the MEDFLOW source registry");

  const sourceVersion = requireText(input.sourceVersion, "sourceVersion");
  if (sourceVersion !== source.latestKnownPublicationRevision) {
    fail("SINBA_CONTRACT_SOURCE_VERSION_MISMATCH", "sourceVersion does not match the pinned registry release");
  }
  if (input.publicationLabel !== source.publicationLabel) {
    fail("SINBA_CONTRACT_PUBLICATION_LABEL_MISMATCH", "Publication label must exactly match the pinned cube page");
  }
  if (input.dataValidationStatus !== source.dataValidationStatus) {
    fail("SINBA_CONTRACT_VALIDATION_STATUS_MISMATCH", "Data validation status must preserve the caveat registered for the exact cube");
  }

  const periodYear = input.periodYear;
  if (!Number.isInteger(periodYear) || !source.referencePeriod.startsWith(String(periodYear))) {
    fail("SINBA_CONTRACT_PERIOD_MISMATCH", "periodYear does not match the registered cube period");
  }

  const institutionalUniverse = requireText(input.institutionalUniverse, "institutionalUniverse");
  if (!INSTITUTIONAL_UNIVERSES.has(institutionalUniverse)) {
    fail("SINBA_CONTRACT_INSTITUTIONAL_UNIVERSE_UNRESOLVED", "An explicit supported institutional universe is required; do not leave RELEASE_METADATA_REQUIRED");
  }
  const institutionalUniverseEvidenceSha256 = requireSha256(
    input.institutionalUniverseEvidenceSha256,
    "institutionalUniverseEvidenceSha256"
  );
  const sliceEvidence = validateSliceEvidence(sourceId, input, institutionalUniverse);

  requireObject(input.geography, "geography");
  if (input.geography.stateCode !== "22") {
    fail("SINBA_CONTRACT_STATE_MISMATCH", "The Querétaro research contract requires state code 22");
  }
  const geographyLevel = requireText(input.geography.level, "geography.level");
  if (!["STATE", "MUNICIPALITY", "MEDICAL_UNIT"].includes(geographyLevel)) {
    fail("SINBA_CONTRACT_GEOGRAPHY_LEVEL_INVALID", "geography.level must be STATE, MUNICIPALITY or MEDICAL_UNIT");
  }
  const geographyCodeSystem = requireText(input.geography.codeSystem, "geography.codeSystem");
  if (geographyLevel === "MEDICAL_UNIT") {
    requireSha256(input.geography.facilityToMunicipalityCrosswalkSha256, "geography.facilityToMunicipalityCrosswalkSha256");
    requireText(input.geography.facilityCrosswalkVersion, "geography.facilityCrosswalkVersion");
  }

  const cadence = source.measurementCadence ?? "ANNUAL_OR_PERIOD";
  requireObject(input.mapping, "mapping");
  requireDimensionMappings(input.mapping.dimensions, cadence);
  const measure = validateMeasure(input.mapping.measure, cadence, new Set(Object.keys(input.mapping.dimensions)));

  const dictionarySha256 = requireSha256(input.variableDictionarySha256, "variableDictionarySha256");
  const descriptorSha256 = requireSha256(input.sourceDescriptorSha256, "sourceDescriptorSha256");
  const sourceFileSha256 = requireSha256(input.sourceFileSha256, "sourceFileSha256");
  if (!Number.isSafeInteger(input.sourceFileBytes) || input.sourceFileBytes < 1) {
    fail("SINBA_CONTRACT_SOURCE_FILE_SIZE_INVALID", "sourceFileBytes must be a positive safe integer");
  }
  if (typeof input.extractedAt !== "string" || Number.isNaN(Date.parse(input.extractedAt)) ||
      !/^\d{4}-\d{2}-\d{2}T/.test(input.extractedAt) || !/(Z|[+-]\d{2}:\d{2})$/.test(input.extractedAt)) {
    fail("SINBA_CONTRACT_EXTRACTION_TIMESTAMP_INVALID", "extractedAt must be an ISO-8601 timestamp with timezone");
  }

  return {
    schemaVersion: "medflow.sinba-cube-ingestion-contract.v1",
    status: "MAPPING_CONTRACT_VALIDATED_NOT_IMPORTED",
    source: {
      id: source.id,
      name: source.name,
      sourceUrl: source.sourceUrl,
      sourceVersion,
      referencePeriod: source.referencePeriod,
      publicationDate: source.publicationDate,
      publicationLabel: source.publicationLabel,
      dataValidationStatus: source.dataValidationStatus,
      statusScope: source.statusScope ?? "CUBE_RELEASE",
      statusResolutionPolicy: source.statusResolutionPolicy ?? "USE_REGISTERED_CUBE_RELEASE_STATUS",
      institutionalUniverse
    },
    sliceEvidence,
    geography: {
      stateCode: "22",
      level: geographyLevel,
      codeSystem: geographyCodeSystem,
      facilityCrosswalkSha256: geographyLevel === "MEDICAL_UNIT"
        ? input.geography.facilityToMunicipalityCrosswalkSha256.toLowerCase()
        : null
    },
    mapping: {
      dimensions: structuredClone(input.mapping.dimensions),
      measure,
      excludeUnmappedRows: true,
      sourceHeaderGuessing: false
    },
    provenance: {
      extractedAt: input.extractedAt,
      sourceFileSha256,
      sourceFileBytes: input.sourceFileBytes,
      variableDictionarySha256: dictionarySha256,
      sourceDescriptorSha256: descriptorSha256,
      institutionalUniverseEvidenceSha256
    },
    governance: {
      dataPlane: "RESEARCH_STAGING",
      dataImported: false,
      calibrationEligible: false,
      preliminaryDataRetainedAsPreliminary: sliceEvidence?.effectiveEvidenceStatus !== "DEFINITIVE_VALIDATION_EVIDENCE_PRESENT",
      institutionalImportAllowed: false,
      clinicalCoreWritebackAllowed: false,
      rawFacilityIdentifiersRetained: false,
      crossSourcePoolingAllowed: false
    },
    limitations: [
      "This contract validates release metadata, geography, measure semantics and explicit mappings only; it does not parse or import the source file.",
      "A source-level publication label is not a substitute for slice-level validation when a product exposes conflicting or institution-specific status declarations.",
"Without an exact institutional slice and hashed official validation evidence, retain the slice as preliminary or unresolved.",
      "A verified institutional universe and variable dictionary are mandatory before any aggregation or cross-period comparison.",
      "Additive measures may be summed only over declared mutually exclusive detail rows after subtotal/total-row exclusion.",
      "Non-additive monthly measures must use the latest observation in the requested period; rates and ratios must be recomputed from their numerator and denominator."
    ]
  };
}
