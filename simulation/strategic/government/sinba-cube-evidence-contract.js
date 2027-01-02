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
const REQUIRED_DIMENSION_KEYS = Object.freeze(["entityCode", "geographyCode", "institution", "year"]);
const OPTIONAL_DIMENSION_KEYS = Object.freeze([
  "month", "facilityId", "sex", "ageGroup", "diagnosis", "serviceLine",
  "serviceArea", "program", "urgencyType", "facilityType", "careLevel"
]);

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

function requireUniqueTextArray(value, name) {
  if (!Array.isArray(value) || value.length === 0) {
    fail("SINBA_CONTRACT_ARRAY_REQUIRED", name + " must be a non-empty array");
  }
  const normalized = value.map(item => requireText(item, name + "[]"));
  if (new Set(normalized).size !== normalized.length) {
    fail("SINBA_CONTRACT_ARRAY_DUPLICATE", name + " must not contain duplicate values");
  }
  return normalized;
}

function validateExpectedInstitutionCodes(value, institutionalUniverse) {
  const codes = requireUniqueTextArray(value, "expectedInstitutionCodes");
  for (const code of codes) {
    if (!/^[A-Z0-9_]{2,64}$/.test(code)) {
      fail("SINBA_CONTRACT_INSTITUTION_CODE_INVALID", "Institution codes must be canonical uppercase identifiers");
    }
  }
  const fixedUniverseCodes = {
    SSA_ONLY: ["SSA"],
    OPD_IMSS_BIENESTAR_ONLY: ["OPD_IMSS_BIENESTAR"],
    SSA_AND_OPD_IMSS_BIENESTAR: ["SSA", "OPD_IMSS_BIENESTAR"]
  };
  const requiredCodes = fixedUniverseCodes[institutionalUniverse];
  if (requiredCodes) {
    const declared = [...codes].sort();
    const expected = [...requiredCodes].sort();
    if (declared.length !== expected.length || declared.some((code, index) => code !== expected[index])) {
      fail("SINBA_CONTRACT_INSTITUTION_CODES_UNIVERSE_MISMATCH", "expectedInstitutionCodes must exactly match the declared institutionalUniverse");
    }
  }
  return codes;
}

function validateDimensionValueAllowlists(dimensions, allowlists) {
  const coreKeys = new Set(["entityCode", "geographyCode", "facilityId", "institution", "year", "month"]);
  const categoryKeys = Object.keys(dimensions).filter(key => !coreKeys.has(key)).sort();
  if (categoryKeys.length === 0) {
    if (allowlists !== undefined && allowlists !== null) {
      requireObject(allowlists, "mapping.dimensionValueAllowlist");
      if (Object.keys(allowlists).length !== 0) {
        fail("SINBA_CONTRACT_DIMENSION_ALLOWLIST_UNEXPECTED", "No category allowlists are allowed when no category dimensions are mapped");
      }
    }
    return {};
  }
  requireObject(allowlists, "mapping.dimensionValueAllowlist");
  const providedKeys = Object.keys(allowlists).sort();
  if (providedKeys.length !== categoryKeys.length ||
      providedKeys.some((key, index) => key !== categoryKeys[index])) {
    fail("SINBA_CONTRACT_DIMENSION_ALLOWLIST_REQUIRED", "Every mapped category dimension must have one exact value allowlist; extra allowlist keys are not permitted");
  }
  const output = {};
  for (const key of categoryKeys) {
    const values = requireUniqueTextArray(allowlists[key], "mapping.dimensionValueAllowlist." + key);
    if (values.length > 50000 || values.some(value => value.length > 160)) {
      fail("SINBA_CONTRACT_DIMENSION_ALLOWLIST_INVALID", "Category allowlist is too large or contains an unsafe label");
    }
    output[key] = values;
  }
  return output;
}

function validateExpectedMonths(value, cadence) {
  if (cadence !== "MONTHLY") {
    if (value !== undefined && value !== null) {
      fail("SINBA_CONTRACT_MONTH_COVERAGE_UNEXPECTED", "expectedMonths is only valid for monthly source products");
    }
    return null;
  }
  if (!Array.isArray(value) || value.length === 0) {
    fail("SINBA_CONTRACT_EXPECTED_MONTHS_REQUIRED", "Monthly source products require the explicitly observed/expected months from the source release");
  }
  const months = value.map(month => {
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      fail("SINBA_CONTRACT_EXPECTED_MONTH_INVALID", "expectedMonths must contain integer month numbers from 1 to 12");
    }
    return month;
  });
  if (new Set(months).size !== months.length) {
    fail("SINBA_CONTRACT_EXPECTED_MONTH_DUPLICATE", "expectedMonths cannot contain duplicate months");
  }
  return [...months].sort((a, b) => a - b);
}

function requireDimensionMappings(dimensions, cadence, geographyLevel) {
  requireObject(dimensions, "mapping.dimensions");
  const required = [...REQUIRED_DIMENSION_KEYS];
  if (cadence === "MONTHLY") required.push("month");
  if (geographyLevel === "MEDICAL_UNIT") required.push("facilityId");
  for (const key of required) requireText(dimensions[key], "mapping.dimensions." + key);
  for (const key of Object.keys(dimensions)) {
    if (![...REQUIRED_DIMENSION_KEYS, ...OPTIONAL_DIMENSION_KEYS].includes(key)) {
      fail("SINBA_CONTRACT_DIMENSION_UNSUPPORTED", "Unsupported mapped dimension: " + key);
    }
  }
}

function validateInstitutionAliases(aliases, expectedCodes) {
  requireObject(aliases, "mapping.institutionAliases");
  const entries = Object.entries(aliases);
  if (entries.length === 0) fail("SINBA_CONTRACT_INSTITUTION_ALIASES_REQUIRED", "Exact source-institution aliases are required");
  const expected = new Set(expectedCodes);
  for (const [sourceValue, canonicalCode] of entries) {
    if (!sourceValue.trim() || typeof canonicalCode !== "string" || !expected.has(canonicalCode)) {
      fail("SINBA_CONTRACT_INSTITUTION_ALIAS_INVALID", "Every institution alias must map to an expected canonical institution code");
    }
  }
  return Object.fromEntries(entries);
}

function validateSubtotalExclusion(measure) {
  if (measure.excludeSubtotalRows !== true) {
    fail("SINBA_CONTRACT_SUBTOTAL_POLICY_REQUIRED", "Every SINBA measure must explicitly exclude subtotal/total rows");
  }
  requireObject(measure.subtotalExclusion, "mapping.measure.subtotalExclusion");
  const column = requireText(measure.subtotalExclusion.column, "mapping.measure.subtotalExclusion.column");
  const values = requireUniqueTextArray(measure.subtotalExclusion.values, "mapping.measure.subtotalExclusion.values");
  return { column, values };
}

function validateMeasure(measure, cadence, mappedDimensionKeys, requiredRowGrainDimensions, expectedMonths) {
  requireObject(measure, "mapping.measure");
  const variableCode = requireText(measure.variableCode, "mapping.measure.variableCode");
  const unit = requireText(measure.unit, "mapping.measure.unit");
  const semanticType = requireText(measure.semanticType, "mapping.measure.semanticType");
  const aggregationRule = requireText(measure.aggregationRule, "mapping.measure.aggregationRule");
  const subtotalExclusion = validateSubtotalExclusion(measure);
  const dimensions = requireUniqueTextArray(
    measure.mutuallyExclusiveDimensions,
    "mapping.measure.mutuallyExclusiveDimensions"
  );
  for (const dimension of dimensions) {
    if (!mappedDimensionKeys.has(dimension)) {
      fail("SINBA_CONTRACT_MEASURE_DIMENSION_UNMAPPED", "Every measure grain dimension must have an exact source-header mapping");
    }
  }
  const requiredGrain = [...requiredRowGrainDimensions].sort();
  const declaredGrain = [...dimensions].sort();
  if (requiredGrain.length !== declaredGrain.length ||
      requiredGrain.some((dimension, index) => dimension !== declaredGrain[index])) {
    fail("SINBA_CONTRACT_MEASURE_GRAIN_MISMATCH", "mutuallyExclusiveDimensions must exactly match all mapped detail-row dimensions except entity and geography");
  }
  const common = {
    variableCode, unit, semanticType, aggregationRule,
    mutuallyExclusiveDimensions: dimensions,
    excludeSubtotalRows: true,
    subtotalExclusion
  };

  if (semanticType === "additive_flow") {
    if (aggregationRule !== "sum_mutually_exclusive_detail_rows") {
      fail("SINBA_CONTRACT_ADDITIVE_RULE_INVALID", "Additive flows require sum_mutually_exclusive_detail_rows");
    }
    const valueColumn = requireText(measure.valueColumn, "mapping.measure.valueColumn");
    return { ...common, valueColumn };
  }

  if (semanticType === "non_additive_snapshot") {
    if (cadence !== "MONTHLY" || aggregationRule !== "select_latest_month_in_period") {
      fail("SINBA_CONTRACT_SNAPSHOT_RULE_INVALID", "Non-additive monthly snapshots must use select_latest_month_in_period");
    }
    const snapshotMonth = measure.snapshotMonth;
    if (!Number.isInteger(snapshotMonth) || !expectedMonths?.includes(snapshotMonth)) {
      fail("SINBA_CONTRACT_SNAPSHOT_MONTH_INVALID", "snapshotMonth must be explicitly declared and included in expectedMonths");
    }
    const valueColumn = requireText(measure.valueColumn, "mapping.measure.valueColumn");
    return { ...common, valueColumn, snapshotMonth };
  }

  if (semanticType === "rate_or_ratio") {
    if (aggregationRule !== "recompute_from_numerator_denominator") {
      fail("SINBA_CONTRACT_RATIO_RULE_INVALID", "Rates and ratios must be recomputed from components, never summed");
    }
    const numeratorVariableCode = requireText(measure.numeratorVariableCode, "mapping.measure.numeratorVariableCode");
    const denominatorVariableCode = requireText(measure.denominatorVariableCode, "mapping.measure.denominatorVariableCode");
    if (numeratorVariableCode === denominatorVariableCode) {
      fail("SINBA_CONTRACT_RATIO_COMPONENTS_INVALID", "Numerator and denominator variables must be different");
    }
    const numeratorColumn = requireText(measure.numeratorColumn, "mapping.measure.numeratorColumn");
    const denominatorColumn = requireText(measure.denominatorColumn, "mapping.measure.denominatorColumn");
    if (numeratorColumn === denominatorColumn) {
      fail("SINBA_CONTRACT_RATIO_COLUMNS_INVALID", "Numerator and denominator source columns must be different");
    }
    return { ...common, numeratorVariableCode, denominatorVariableCode, numeratorColumn, denominatorColumn };
  }

  fail("SINBA_CONTRACT_MEASURE_SEMANTICS_INVALID", "semanticType must be additive_flow, non_additive_snapshot or rate_or_ratio");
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
  const sliceStatusEvidenceSha256 = requireSha256(input.sliceStatusEvidenceSha256, "sliceStatusEvidenceSha256");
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
    definition: sliceDefinition, institutionalUniverse, publicationLabel: slicePublicationLabel,
    validationStatus: sliceValidationStatus, effectiveEvidenceStatus,
    evidenceUrl: evidenceUrl.toString(), evidenceSha256: sliceStatusEvidenceSha256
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
  const expectedInstitutionCodes = validateExpectedInstitutionCodes(input.expectedInstitutionCodes, institutionalUniverse);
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
  const facilityCrosswalkSha256 = geographyLevel === "MEDICAL_UNIT"
    ? requireSha256(input.geography.facilityToMunicipalityCrosswalkSha256, "geography.facilityToMunicipalityCrosswalkSha256")
    : null;
  const facilityCrosswalkVersion = geographyLevel === "MEDICAL_UNIT"
    ? requireText(input.geography.facilityCrosswalkVersion, "geography.facilityCrosswalkVersion")
    : null;

  const cadence = source.measurementCadence ?? "ANNUAL_OR_PERIOD";
  const expectedMonths = validateExpectedMonths(input.expectedMonths, cadence);
  requireObject(input.mapping, "mapping");
  requireDimensionMappings(input.mapping.dimensions, cadence, geographyLevel);
  const institutionAliases = validateInstitutionAliases(input.mapping.institutionAliases, expectedInstitutionCodes);
  const mappingDimensions = input.mapping.dimensions;
  const dimensionValueAllowlist = validateDimensionValueAllowlists(mappingDimensions, input.mapping.dimensionValueAllowlist);
  const declaredMeasureGrain = input.mapping.measure?.mutuallyExclusiveDimensions;
  if (geographyLevel === "MEDICAL_UNIT" && Array.isArray(declaredMeasureGrain) &&
      !declaredMeasureGrain.includes("facilityId")) {
    fail("SINBA_CONTRACT_UNIT_GRAIN_REQUIRED", "Medical-unit measures must include facilityId in their declared row grain");
  }
  const mappedDimensionKeys = new Set(Object.keys(mappingDimensions));
  const requiredRowGrainDimensions = Object.keys(mappingDimensions)
    .filter(key => !["entityCode", "geographyCode"].includes(key));
  const measure = validateMeasure(
    input.mapping.measure,
    cadence,
    mappedDimensionKeys,
    requiredRowGrainDimensions,
    expectedMonths
  );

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
      id: source.id, name: source.name, sourceUrl: source.sourceUrl,
      sourceVersion, periodYear, referencePeriod: source.referencePeriod, publicationDate: source.publicationDate,
      publicationLabel: source.publicationLabel, dataValidationStatus: source.dataValidationStatus,
      statusScope: source.statusScope ?? "CUBE_RELEASE",
      statusResolutionPolicy: source.statusResolutionPolicy ?? "USE_REGISTERED_CUBE_RELEASE_STATUS",
      institutionalUniverse
    },
    sliceEvidence,
    expectedInstitutionCodes,
    expectedMonths,
    geography: {
      stateCode: "22", level: geographyLevel, codeSystem: geographyCodeSystem,
      facilityCrosswalkSha256, facilityCrosswalkVersion
    },
    mapping: {
      dimensions: structuredClone(mappingDimensions),
      dimensionValueAllowlist,
      institutionAliases,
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
      dataPlane: "RESEARCH_STAGING", dataImported: false, calibrationEligible: false,
      preliminaryDataRetainedAsPreliminary: sliceEvidence?.effectiveEvidenceStatus !== "DEFINITIVE_VALIDATION_EVIDENCE_PRESENT",
      institutionalImportAllowed: false, clinicalCoreWritebackAllowed: false,
      rawFacilityIdentifiersRetained: false, crossSourcePoolingAllowed: false
    },
    limitations: [
      "This contract validates release metadata, geography, measure semantics and explicit mappings only; it does not parse or import the source file.",
      "A source-level publication label is not a substitute for slice-level validation when a product exposes conflicting or institution-specific status declarations.",
      "Without an exact institutional slice and hashed official validation evidence, retain the slice as preliminary or unresolved.",
      "A verified institutional universe and variable dictionary are mandatory before any aggregation or cross-period comparison.",
      "Additive measures may be summed only over declared mutually exclusive detail rows after subtotal/total-row exclusion.",
      "Non-additive monthly measures select the declared snapshot month and are never summed across months; rates/ratios are recomputed from numerator and denominator components."
    ]
  };
}
