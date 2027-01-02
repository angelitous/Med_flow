import test from "node:test";
import assert from "node:assert/strict";
import { validateSinbaCubeEvidenceContract } from "../../simulation/strategic/government/sinba-cube-evidence-contract.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);
const MONTHS = [1,2,3,4,5,6,7,8,9,10,11,12];

function validSisContract(overrides = {}) {
  return {
    sourceId: "sinba_sis_consolidated_2025",
    sourceVersion: "2026-12-15",
    publicationLabel: "PRELIMINAR",
    dataValidationStatus: "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION",
    periodYear: 2025,
    institutionalUniverse: "SSA_AND_OPD_IMSS_BIENESTAR",
    expectedInstitutionCodes: ["SSA", "OPD_IMSS_BIENESTAR"],
    expectedMonths: MONTHS,
    institutionalUniverseEvidenceSha256: HASH_A,
    geography: {
      stateCode: "22",
      level: "MEDICAL_UNIT",
      codeSystem: "CLUES_11_CHARACTER",
      facilityToMunicipalityCrosswalkSha256: HASH_C,
      facilityCrosswalkVersion: "2026-10-27"
    },
    mapping: {
      institutionAliases: {
        "SECRETARIA DE SALUD": "SSA",
        "SSA": "SSA",
        "IMSS-BIENESTAR": "OPD_IMSS_BIENESTAR",
        "OPD IMSS-BIENESTAR": "OPD_IMSS_BIENESTAR"
      },
      dimensionValueAllowlist: {
        serviceLine: ["CONSULTA GENERAL"]
      },
      dimensions: {
        entityCode: "ENTIDAD",
        geographyCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        year: "ANIO",
        month: "MES",
        serviceLine: "SERVICIO"
      },
      measure: {
        variableCode: "CONSULTA_GENERAL",
        unit: "consultas",
        semanticType: "additive_flow",
        aggregationRule: "sum_mutually_exclusive_detail_rows",
        valueColumn: "VALOR",
        mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
        excludeSubtotalRows: true,
        subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL", "TOTAL GENERAL"] }
      }
    },
    variableDictionarySha256: HASH_B,
    sourceDescriptorSha256: HASH_C,
    sourceFileSha256: HASH_A,
    sourceFileBytes: 1024,
    extractedAt: "2027-01-01T20:00:00.000Z",
    ...overrides
  };
}

test("SINBA SIS contract pins release, source file, units, exact institution universe, months and CLUES crosswalk", () => {
  const contract = validateSinbaCubeEvidenceContract(validSisContract());
  assert.equal(contract.status, "MAPPING_CONTRACT_VALIDATED_NOT_IMPORTED");
  assert.equal(contract.source.id, "sinba_sis_consolidated_2025");
  assert.equal(contract.source.publicationLabel, "PRELIMINAR");
  assert.equal(contract.source.dataValidationStatus, "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION");
  assert.deepEqual(contract.expectedInstitutionCodes, ["SSA", "OPD_IMSS_BIENESTAR"]);
  assert.deepEqual(contract.expectedMonths, MONTHS);
  assert.equal(contract.mapping.measure.valueColumn, "VALOR");
  assert.deepEqual(contract.mapping.measure.subtotalExclusion.values, ["TOTAL", "TOTAL GENERAL"]);
  assert.equal(contract.geography.facilityCrosswalkVersion, "2026-10-27");
  assert.equal(contract.governance.dataImported, false);
  assert.equal(contract.governance.calibrationEligible, false);
  assert.equal(contract.governance.crossSourcePoolingAllowed, false);
});

test("institution code set must match a fixed institutional universe", () => {
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({
    institutionalUniverse: "SSA_ONLY"
  })), { code: "SINBA_CONTRACT_INSTITUTION_CODES_UNIVERSE_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({
    institutionalUniverse: "OPD_IMSS_BIENESTAR_ONLY"
  })), { code: "SINBA_CONTRACT_INSTITUTION_CODES_UNIVERSE_MISMATCH" });
});

test("every mapped category dimension requires an exact value dictionary", () => {
  const missing = validSisContract();
  delete missing.mapping.dimensionValueAllowlist;
  assert.throws(() => validateSinbaCubeEvidenceContract(missing), { code: "SINBA_CONTRACT_OBJECT_REQUIRED" });
  const extra = validSisContract();
  extra.mapping.dimensionValueAllowlist = {
    serviceLine: ["CONSULTA GENERAL"],
    patientName: ["not allowed"]
  };
  assert.throws(() => validateSinbaCubeEvidenceContract(extra), { code: "SINBA_CONTRACT_DIMENSION_ALLOWLIST_REQUIRED" });
});

test("SINBA contract rejects release, validation, period and unresolved universe drift", () => {
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ sourceVersion: "2026-01-01" })), { code: "SINBA_CONTRACT_SOURCE_VERSION_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ publicationLabel: "DEFINITIVA" })), { code: "SINBA_CONTRACT_PUBLICATION_LABEL_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ dataValidationStatus: "VALIDATED" })), { code: "SINBA_CONTRACT_VALIDATION_STATUS_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ periodYear: 2026 })), { code: "SINBA_CONTRACT_PERIOD_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ institutionalUniverse: "RELEASE_METADATA_REQUIRED" })), { code: "SINBA_CONTRACT_INSTITUTIONAL_UNIVERSE_UNRESOLVED" });
});

test("monthly SIS requires exact month and unit dimensions plus explicit expected month coverage", () => {
  const noMonthDimension = validSisContract();
  delete noMonthDimension.mapping.dimensions.month;
  assert.throws(() => validateSinbaCubeEvidenceContract(noMonthDimension), { code: "SINBA_CONTRACT_FIELD_REQUIRED" });
  const noExpectedMonths = validSisContract({ expectedMonths: null });
  assert.throws(() => validateSinbaCubeEvidenceContract(noExpectedMonths), { code: "SINBA_CONTRACT_EXPECTED_MONTHS_REQUIRED" });
  const badMonth = validSisContract({ expectedMonths: [1, 2, 13] });
  assert.throws(() => validateSinbaCubeEvidenceContract(badMonth), { code: "SINBA_CONTRACT_EXPECTED_MONTH_INVALID" });
  const noUnitKey = validSisContract();
  delete noUnitKey.mapping.dimensions.facilityId;
  assert.throws(() => validateSinbaCubeEvidenceContract(noUnitKey), { code: "SINBA_CONTRACT_FIELD_REQUIRED" });
});

test("additive service flows require mapped grain, explicit value column and an exact subtotal exclusion rule", () => {
  const noExclusion = validSisContract();
  noExclusion.mapping.measure.subtotalExclusion = null;
  assert.throws(() => validateSinbaCubeEvidenceContract(noExclusion), { code: "SINBA_CONTRACT_OBJECT_REQUIRED" });
  const noValue = validSisContract();
  noValue.mapping.measure.valueColumn = null;
  assert.throws(() => validateSinbaCubeEvidenceContract(noValue), { code: "SINBA_CONTRACT_FIELD_REQUIRED" });
  const unmapped = validSisContract();
  unmapped.mapping.measure.mutuallyExclusiveDimensions = ["facilityId", "municipio"];
  assert.throws(() => validateSinbaCubeEvidenceContract(unmapped), { code: "SINBA_CONTRACT_MEASURE_DIMENSION_UNMAPPED" });
  const duplicate = validSisContract();
  duplicate.mapping.measure.mutuallyExclusiveDimensions = ["facilityId", "facilityId"];
  assert.throws(() => validateSinbaCubeEvidenceContract(duplicate), { code: "SINBA_CONTRACT_ARRAY_DUPLICATE" });
  const noFacilityGrain = validSisContract();
  noFacilityGrain.mapping.measure.mutuallyExclusiveDimensions = ["institution", "month", "serviceLine"];
  assert.throws(() => validateSinbaCubeEvidenceContract(noFacilityGrain), { code: "SINBA_CONTRACT_UNIT_GRAIN_REQUIRED" });
});

test("non-additive monthly snapshots select one declared latest month and never sum across months", () => {
  const input = validSisContract();
  input.mapping.measure = {
    variableCode: "DIABETES_CONTROL",
    unit: "personas en control",
    semanticType: "non_additive_snapshot",
    aggregationRule: "select_latest_month_in_period",
    valueColumn: "VALOR",
    snapshotMonth: 12,
    mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
    excludeSubtotalRows: true,
    subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL"] }
  };
  const contract = validateSinbaCubeEvidenceContract(input);
  assert.equal(contract.mapping.measure.aggregationRule, "select_latest_month_in_period");
  assert.equal(contract.mapping.measure.snapshotMonth, 12);
  input.mapping.measure.snapshotMonth = 13;
  assert.throws(() => validateSinbaCubeEvidenceContract(input), { code: "SINBA_CONTRACT_SNAPSHOT_MONTH_INVALID" });
});

test("rates require separate exact numerator and denominator columns and recomputation", () => {
  const rate = validSisContract();
  rate.mapping.measure = {
    variableCode: "CONTROL_RATE",
    unit: "%",
    semanticType: "rate_or_ratio",
    aggregationRule: "sum_mutually_exclusive_detail_rows",
    numeratorVariableCode: "CONTROLLED_CASES",
    denominatorVariableCode: "ELIGIBLE_CASES",
    numeratorColumn: "NUMERADOR",
    denominatorColumn: "DENOMINADOR",
    mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
    excludeSubtotalRows: true,
    subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL"] }
  };
  assert.throws(() => validateSinbaCubeEvidenceContract(rate), { code: "SINBA_CONTRACT_RATIO_RULE_INVALID" });
  rate.mapping.measure.aggregationRule = "recompute_from_numerator_denominator";
  const contract = validateSinbaCubeEvidenceContract(rate);
  assert.equal(contract.mapping.measure.numeratorColumn, "NUMERADOR");
  assert.equal(contract.mapping.measure.denominatorColumn, "DENOMINADOR");
});

test("medical-unit geography requires a hashed, version-pinned CLUES crosswalk", () => {
  const unit = validSisContract();
  delete unit.geography.facilityToMunicipalityCrosswalkSha256;
  assert.throws(() => validateSinbaCubeEvidenceContract(unit), { code: "SINBA_CONTRACT_HASH_INVALID" });
  const versionless = validSisContract();
  versionless.geography.facilityCrosswalkVersion = "";
  assert.throws(() => validateSinbaCubeEvidenceContract(versionless), { code: "SINBA_CONTRACT_FIELD_REQUIRED" });
});

test("SINBA contract requires all source, dictionary, descriptor and institution-universe hashes", () => {
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ sourceFileSha256: "not-a-hash" })), { code: "SINBA_CONTRACT_HASH_INVALID" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ variableDictionarySha256: null })), { code: "SINBA_CONTRACT_HASH_INVALID" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ sourceDescriptorSha256: null })), { code: "SINBA_CONTRACT_HASH_INVALID" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ institutionalUniverseEvidenceSha256: null })), { code: "SINBA_CONTRACT_HASH_INVALID" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({ sourceFileBytes: 0 })), { code: "SINBA_CONTRACT_SOURCE_FILE_SIZE_INVALID" });
});

function validEgresosSliceContract(overrides = {}) {
  return {
    sourceId: "sinba_egresos_2025",
    sourceVersion: "2026-04-01",
    publicationLabel: "DEFINITIVA",
    dataValidationStatus: "CUBE_LABEL_AND_VALIDATION_CAVEAT_CONFLICT_SLICE_LEVEL_RECONCILIATION_REQUIRED",
    periodYear: 2025,
    institutionalUniverse: "SSA_ONLY",
    expectedInstitutionCodes: ["SSA"],
    institutionalUniverseEvidenceSha256: HASH_A,
    sliceDefinition: "SSA_HOSPITAL_DISCHARGES",
    slicePublicationLabel: "DEFINITIVA",
    sliceValidationStatus: "PENDING_ENTITY_VALIDATION",
    sliceStatusEvidenceUrl: "https://sinba.salud.gob.mx/cuboEGRESOS/egresos2025",
    sliceStatusEvidenceSha256: HASH_B,
    geography: {
      stateCode: "22",
      level: "MEDICAL_UNIT",
      codeSystem: "CLUES_11_CHARACTER",
      facilityToMunicipalityCrosswalkSha256: HASH_C,
      facilityCrosswalkVersion: "2026-10-27"
    },
    mapping: {
      institutionAliases: { "SSA": "SSA" },
      dimensionValueAllowlist: {},
      dimensions: {
        entityCode: "ENTIDAD",
        geographyCode: "MUNICIPIO",
        facilityId: "CLUES",
        institution: "INSTITUCION",
        year: "ANIO"
      },
      measure: {
        variableCode: "EGRESOS",
        unit: "egresos",
        semanticType: "additive_flow",
        aggregationRule: "sum_mutually_exclusive_detail_rows",
        valueColumn: "VALOR",
        mutuallyExclusiveDimensions: ["facilityId", "institution", "year"],
        excludeSubtotalRows: true,
        subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL"] }
      }
    },
    variableDictionarySha256: HASH_C,
    sourceDescriptorSha256: HASH_A,
    sourceFileSha256: HASH_B,
    sourceFileBytes: 2048,
    extractedAt: "2027-01-02T00:00:00.000Z",
    ...overrides
  };
}

test("Egresos/Urgen­cias require institutional-slice evidence instead of inheriting a cube-wide definitive label", () => {
  const contract = validateSinbaCubeEvidenceContract(validEgresosSliceContract());
  assert.equal(contract.source.statusScope, "PRODUCT_AND_INSTITUTIONAL_SLICE");
  assert.equal(contract.sliceEvidence.effectiveEvidenceStatus, "PRELIMINARY_OR_UNRESOLVED");
  assert.equal(contract.governance.preliminaryDataRetainedAsPreliminary, true);
  const validated = validEgresosSliceContract({
    sliceValidationStatus: "ENTITY_VALIDATED",
    sliceStatusEvidenceSha256: HASH_C
  });
  const validatedContract = validateSinbaCubeEvidenceContract(validated);
  assert.equal(validatedContract.sliceEvidence.effectiveEvidenceStatus, "DEFINITIVE_VALIDATION_EVIDENCE_PRESENT");
  assert.equal(validatedContract.governance.dataImported, false);
  assert.equal(validatedContract.governance.calibrationEligible, false);
  assert.throws(() => validateSinbaCubeEvidenceContract(validEgresosSliceContract({
    sliceStatusEvidenceSha256: null
  })), { code: "SINBA_CONTRACT_HASH_INVALID" });
});

test("SINBA product slices cannot be paired with a different institutional universe", () => {
  assert.throws(() => validateSinbaCubeEvidenceContract(validEgresosSliceContract({
    sliceDefinition: "OPD_IMSS_BIENESTAR_HOSPITAL_DISCHARGES",
    institutionalUniverse: "SSA_ONLY"
  })), { code: "SINBA_CONTRACT_SLICE_UNIVERSE_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validEgresosSliceContract({
    sliceDefinition: "UNREGISTERED_SLICE"
  })), { code: "SINBA_CONTRACT_SLICE_DEFINITION_UNSUPPORTED" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validEgresosSliceContract({
    sliceStatusEvidenceUrl: "http://sinba.salud.gob.mx/cuboEGRESOS/egresos2025"
  })), { code: "SINBA_CONTRACT_SLICE_EVIDENCE_URL_INVALID" });
});

test("every SINBA measure semantic requires an exact mapped non-duplicate row grain", () => {
  const snapshot = validSisContract();
  snapshot.mapping.measure = {
    variableCode: "DIABETES_CONTROL",
    unit: "personas en control",
    semanticType: "non_additive_snapshot",
    aggregationRule: "select_latest_month_in_period",
    valueColumn: "VALOR",
    snapshotMonth: 12,
    mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
    excludeSubtotalRows: true,
    subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL"] }
  };
  const missingSnapshotGrain = structuredClone(snapshot);
  delete missingSnapshotGrain.mapping.measure.mutuallyExclusiveDimensions;
  assert.throws(() => validateSinbaCubeEvidenceContract(missingSnapshotGrain), { code: "SINBA_CONTRACT_ARRAY_REQUIRED" });
  const unmappedSnapshotGrain = structuredClone(snapshot);
  unmappedSnapshotGrain.mapping.measure.mutuallyExclusiveDimensions = ["facilityId", "unknownDimension"];
  assert.throws(() => validateSinbaCubeEvidenceContract(unmappedSnapshotGrain), { code: "SINBA_CONTRACT_MEASURE_DIMENSION_UNMAPPED" });

  const rate = validSisContract();
  rate.mapping.measure = {
    variableCode: "CONTROL_RATE",
    unit: "%",
    semanticType: "rate_or_ratio",
    aggregationRule: "recompute_from_numerator_denominator",
    numeratorVariableCode: "CONTROLLED_CASES",
    denominatorVariableCode: "ELIGIBLE_CASES",
    numeratorColumn: "NUMERADOR",
    denominatorColumn: "DENOMINADOR",
    mutuallyExclusiveDimensions: ["facilityId", "institution", "year", "month", "serviceLine"],
    excludeSubtotalRows: true,
    subtotalExclusion: { column: "TIPO_FILA", values: ["TOTAL"] }
  };
  const duplicateRateGrain = structuredClone(rate);
  duplicateRateGrain.mapping.measure.mutuallyExclusiveDimensions = ["facilityId", "facilityId"];
  assert.throws(() => validateSinbaCubeEvidenceContract(duplicateRateGrain), { code: "SINBA_CONTRACT_ARRAY_DUPLICATE" });
});

test("measure row grain must exactly match the mapped detail dimensions", () => {
  const missingYear = validSisContract();
  missingYear.mapping.measure.mutuallyExclusiveDimensions = ["facilityId", "institution", "month", "serviceLine"];
  assert.throws(() => validateSinbaCubeEvidenceContract(missingYear), { code: "SINBA_CONTRACT_MEASURE_GRAIN_MISMATCH" });
  const extraDimension = validSisContract();
  extraDimension.mapping.measure.mutuallyExclusiveDimensions = ["facilityId", "institution", "year", "month", "serviceLine", "sex"];
  assert.throws(() => validateSinbaCubeEvidenceContract(extraDimension), { code: "SINBA_CONTRACT_MEASURE_DIMENSION_UNMAPPED" });
});
