import test from "node:test";
import assert from "node:assert/strict";
import { validateSinbaCubeEvidenceContract } from "../../simulation/strategic/government/sinba-cube-evidence-contract.js";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const HASH_C = "c".repeat(64);

function validSisContract(overrides = {}) {
  return {
    sourceId: "sinba_sis_consolidated_2025",
    sourceVersion: "2026-12-15",
    publicationLabel: "PRELIMINAR",
    dataValidationStatus: "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION",
    periodYear: 2025,
    institutionalUniverse: "SSA_AND_OPD_IMSS_BIENESTAR",
    institutionalUniverseEvidenceSha256: HASH_A,
    geography: {
      stateCode: "22",
      level: "MUNICIPALITY",
      codeSystem: "INEGI_MUNICIPAL_5_DIGIT"
    },
    mapping: {
      dimensions: {
        entityCode: "ENTIDAD",
        geographyCode: "MUNICIPIO",
        institution: "INSTITUCION",
        year: "ANIO",
        month: "MES"
      },
      measure: {
        variableCode: "CONSULTA_GENERAL",
        unit: "consultas",
        semanticType: "additive_flow",
        aggregationRule: "sum_mutually_exclusive_detail_rows",
        mutuallyExclusiveDimensions: ["geographyCode", "institution", "month"],
        excludeSubtotalRows: true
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

test("SINBA SIS pre-ingestion contract pins source period, preliminary status, universe, units and dictionary hashes", () => {
  const contract = validateSinbaCubeEvidenceContract(validSisContract());
  assert.equal(contract.status, "MAPPING_CONTRACT_VALIDATED_NOT_IMPORTED");
  assert.equal(contract.source.id, "sinba_sis_consolidated_2025");
  assert.equal(contract.source.publicationLabel, "PRELIMINAR");
  assert.equal(contract.source.dataValidationStatus, "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION");
  assert.equal(contract.source.institutionalUniverse, "SSA_AND_OPD_IMSS_BIENESTAR");
  assert.equal(contract.mapping.measure.unit, "consultas");
  assert.deepEqual(contract.mapping.measure.mutuallyExclusiveDimensions, ["geographyCode", "institution", "month"]);
  assert.equal(contract.mapping.measure.excludeSubtotalRows, true);
  assert.equal(contract.governance.dataImported, false);
  assert.equal(contract.governance.calibrationEligible, false);
  assert.equal(contract.governance.crossSourcePoolingAllowed, false);
});

test("SINBA contract rejects release, validation, period and institutional-universe drift", () => {
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({
    sourceVersion: "2026-01-01"
  })), { code: "SINBA_CONTRACT_SOURCE_VERSION_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({
    publicationLabel: "DEFINITIVA"
  })), { code: "SINBA_CONTRACT_PUBLICATION_LABEL_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({
    dataValidationStatus: "VALIDATED"
  })), { code: "SINBA_CONTRACT_VALIDATION_STATUS_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({
    periodYear: 2026
  })), { code: "SINBA_CONTRACT_PERIOD_MISMATCH" });
  assert.throws(() => validateSinbaCubeEvidenceContract(validSisContract({
    institutionalUniverse: "RELEASE_METADATA_REQUIRED"
  })), { code: "SINBA_CONTRACT_INSTITUTIONAL_UNIVERSE_UNRESOLVED" });
});

test("monthly SIS requires an exact month dimension and explicit geography", () => {
  const input = validSisContract();
  delete input.mapping.dimensions.month;
  assert.throws(() => validateSinbaCubeEvidenceContract(input), { code: "SINBA_CONTRACT_FIELD_REQUIRED" });
  const badState = validSisContract({ geography: { stateCode: "21", level: "MUNICIPALITY", codeSystem: "INEGI" } });
  assert.throws(() => validateSinbaCubeEvidenceContract(badState), { code: "SINBA_CONTRACT_STATE_MISMATCH" });
});

test("additive service flows cannot sum unless subtotal rows are excluded and dimensions are declared", () => {
  const input = validSisContract();
  input.mapping.measure.excludeSubtotalRows = false;
  assert.throws(() => validateSinbaCubeEvidenceContract(input), { code: "SINBA_CONTRACT_ADDITIVE_DIMENSIONS_REQUIRED" });
  const missingDimensions = validSisContract();
  missingDimensions.mapping.measure.mutuallyExclusiveDimensions = [];
  assert.throws(() => validateSinbaCubeEvidenceContract(missingDimensions), { code: "SINBA_CONTRACT_ADDITIVE_DIMENSIONS_REQUIRED" });
});

test("non-additive monthly snapshots use the last month rather than monthly summation", () => {
  const input = validSisContract();
  input.mapping.measure = {
    variableCode: "DIABETES_CONTROL",
    unit: "personas en control",
    semanticType: "non_additive_snapshot",
    aggregationRule: "select_latest_month_in_period",
    excludeSubtotalRows: true
  };
  const contract = validateSinbaCubeEvidenceContract(input);
  assert.equal(contract.mapping.measure.aggregationRule, "select_latest_month_in_period");
  input.mapping.measure.aggregationRule = "sum_mutually_exclusive_detail_rows";
  assert.throws(() => validateSinbaCubeEvidenceContract(input), { code: "SINBA_CONTRACT_SNAPSHOT_RULE_INVALID" });
});

test("rates require numerator/denominator recomputation and medical-unit data require a crosswalk hash", () => {
  const rate = validSisContract();
  rate.mapping.measure = {
    variableCode: "CONTROL_RATE",
    unit: "%",
    semanticType: "rate_or_ratio",
    aggregationRule: "sum_mutually_exclusive_detail_rows"
  };
  assert.throws(() => validateSinbaCubeEvidenceContract(rate), { code: "SINBA_CONTRACT_RATIO_RULE_INVALID" });

  const unit = validSisContract();
  unit.geography.level = "MEDICAL_UNIT";
  assert.throws(() => validateSinbaCubeEvidenceContract(unit), { code: "SINBA_CONTRACT_HASH_INVALID" });
  unit.geography.facilityToMunicipalityCrosswalkSha256 = HASH_C;
  unit.geography.facilityCrosswalkVersion = "CLUES-2026-11";
  const contract = validateSinbaCubeEvidenceContract(unit);
  assert.equal(contract.geography.facilityCrosswalkSha256, HASH_C);
  rate.mapping.measure.aggregationRule = "recompute_from_numerator_denominator";
  rate.mapping.measure.numeratorVariableCode = "CONTROLLED_CASES";
  rate.mapping.measure.denominatorVariableCode = "ELIGIBLE_CASES";
  const ratioContract = validateSinbaCubeEvidenceContract(rate);
  assert.equal(ratioContract.mapping.measure.numeratorVariableCode, "CONTROLLED_CASES");
  assert.equal(ratioContract.mapping.measure.denominatorVariableCode, "ELIGIBLE_CASES");
});

test("SINBA contract requires source file and descriptor provenance before qualification", () => {
  const badHash = validSisContract({ sourceFileSha256: "not-a-hash" });
  assert.throws(() => validateSinbaCubeEvidenceContract(badHash), { code: "SINBA_CONTRACT_HASH_INVALID" });
  const noDictionary = validSisContract({ variableDictionarySha256: null });
  assert.throws(() => validateSinbaCubeEvidenceContract(noDictionary), { code: "SINBA_CONTRACT_HASH_INVALID" });
  const noBytes = validSisContract({ sourceFileBytes: 0 });
  assert.throws(() => validateSinbaCubeEvidenceContract(noBytes), { code: "SINBA_CONTRACT_SOURCE_FILE_SIZE_INVALID" });
});

function validEgresosSliceContract(overrides = {}) {
  return {
    sourceId: "sinba_egresos_2025",
    sourceVersion: "2026-04-01",
    publicationLabel: "DEFINITIVA",
    dataValidationStatus: "CUBE_LABEL_AND_VALIDATION_CAVEAT_CONFLICT_SLICE_LEVEL_RECONCILIATION_REQUIRED",
    periodYear: 2025,
    institutionalUniverse: "SSA_ONLY",
    institutionalUniverseEvidenceSha256: HASH_A,
    sliceDefinition: "SSA_HOSPITAL_DISCHARGES",
    slicePublicationLabel: "DEFINITIVA",
    sliceValidationStatus: "PENDING_ENTITY_VALIDATION",
    sliceStatusEvidenceUrl: "https://sinba.salud.gob.mx/cuboEGRESOS/egresos2025",
    sliceStatusEvidenceSha256: HASH_B,
    geography: {
      stateCode: "22",
      level: "MUNICIPALITY",
      codeSystem: "INEGI_MUNICIPAL_5_DIGIT"
    },
    mapping: {
      dimensions: {
        entityCode: "ENTIDAD",
        geographyCode: "MUNICIPIO",
        institution: "INSTITUCION",
        year: "ANIO"
      },
      measure: {
        variableCode: "EGRESOS",
        unit: "egresos",
        semanticType: "additive_flow",
        aggregationRule: "sum_mutually_exclusive_detail_rows",
        mutuallyExclusiveDimensions: ["geographyCode", "institution"],
        excludeSubtotalRows: true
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

test("Egresos and Urgencias require institutional-slice status evidence instead of inheriting a cube-wide definitive label", () => {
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

test("SINBA slice definitions cannot be combined with a different institutional universe", () => {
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

test("additive measures cannot claim dimensions that are not present in the exact source mapping", () => {
  const unmapped = validSisContract();
  unmapped.mapping.measure.mutuallyExclusiveDimensions = ["municipio", "institution"];
  assert.throws(() => validateSinbaCubeEvidenceContract(unmapped), { code: "SINBA_CONTRACT_ADDITIVE_DIMENSION_UNMAPPED" });
  const duplicate = validSisContract();
  duplicate.mapping.measure.mutuallyExclusiveDimensions = ["geographyCode", "geographyCode"];
  assert.throws(() => validateSinbaCubeEvidenceContract(duplicate), { code: "SINBA_CONTRACT_ADDITIVE_DIMENSION_DUPLICATE" });
});

