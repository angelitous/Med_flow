import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  iterateMiniBatches,
  readVersionedDatasetManifest
} from "../data-sources/versioned-dataset.js";
import {
  RESEARCH_EXPERIMENT_CONTRACT_SCHEMA,
  validateResearchExperiment
} from "./experiment-contract.js";

const MAX_AUDIT_ROWS = 2_000_000;
const SUPPORTED_ANALYSIS_UNITS = new Set([
  "PATIENT",
  "HOSPITAL_ADMISSION",
  "ICU_STAY",
  "PATIENT_UNIT_STAY",
  "EMERGENCY_VISIT"
]);

function fail(code, message, details = undefined) {
  const error = new Error(message);
  error.code = code;
  if (details !== undefined) error.details = details;
  throw error;
}

function isMissing(value) {
  return value === null || value === undefined || value === "";
}

function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort()
    .map(key => JSON.stringify(key) + ":" + canonicalJson(value[key]))
    .join(",") + "}";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function expectedRowTemporalBasis(sourceId) {
  return sourceId === "mimic_iv"
    ? "SOURCE_TIMESTAMP_WITHOUT_TIME_ZONE"
    : "SOURCE_RELATIVE_MINUTES_FROM_UNIT_ADMISSION";
}

/**
 * Creates an explicitly non-clinical, source-shaped cohort audit contract.
 * This template audits data mechanics only and cannot authorize model fitting.
 */
export function createSyntheticCohortAuditExperiment(datasetManifest) {
  if (datasetManifest?.classification !== "SYNTHETIC_ONLY") {
    fail("SYNTHETIC_ONLY_DATA_REQUIRED", "The built-in cohort audit template requires an explicitly synthetic dataset");
  }

  const sourceId = datasetManifest.source?.id;
  const profile = sourceId === "eicu_crd"
    ? {
      table: "eicu.patient",
      version: "2.0",
      unit: {
        type: "PATIENT_UNIT_STAY",
        keyField: "patientunitstayid",
        groupingKeyField: "uniquepid"
      },
      indexField: "hospitaladmitoffset",
      outcome: {
        name: "Synthetic hospital discharge status",
        field: "hospitaldischargestatus",
        positiveLabel: "Expired",
        negativeLabel: "Alive",
        horizon: { value: 14, unit: "days" },
        definition: "Generator-created discharge marker used only to exercise source-field and cohort-contract mechanics; not clinical ground truth.",
        ascertainment: "Locally generated eICU-shaped patient table only; no provider records.",
        missingPolicy: "EXCLUDE_FROM_COHORT"
      },
      predictors: [
        ["age", "CATEGORICAL", "Synthetic age bucket retained as a category; no population estimate is implied."],
        ["gender", "CATEGORICAL", "Synthetic fixture attribute available at generated unit-stay admission."],
        ["admissionheight", "NUMERIC", "Synthetic fixture measurement recorded at generated admission."],
        ["admissionweight", "NUMERIC", "Synthetic fixture measurement recorded at generated admission."],
        ["unittype", "CATEGORICAL", "Synthetic fixture unit descriptor available at generated unit-stay admission."],
        ["unitadmitsource", "CATEGORICAL", "Synthetic fixture admission-source category."]
      ]
    }
    : sourceId === "mimic_iv"
      ? {
        table: "hosp.admissions",
        version: "3.1",
        unit: {
          type: "HOSPITAL_ADMISSION",
          keyField: "hadm_id",
          groupingKeyField: "subject_id"
        },
        indexField: "admittime",
        outcome: {
          name: "Synthetic hospital expiration flag",
          field: "hospital_expire_flag",
          positiveLabel: "1",
          negativeLabel: "0",
          horizon: { value: 14, unit: "days" },
          definition: "Generator-created constant-negative admission marker used only to exercise source-field and cohort-contract mechanics; not clinical ground truth.",
          ascertainment: "Locally generated MIMIC-IV-shaped admissions table only; no provider records.",
          missingPolicy: "EXCLUDE_FROM_COHORT"
        },
        predictors: [
          ["admission_type", "CATEGORICAL", "Synthetic admission-type category generated at admission."],
          ["admission_location", "CATEGORICAL", "Synthetic admission-location category generated at admission."],
          ["insurance", "CATEGORICAL", "Synthetic insurance category generated at admission."],
          ["language", "CATEGORICAL", "Synthetic language category generated at admission."],
          ["marital_status", "CATEGORICAL", "Synthetic marital-status category generated at admission."]
        ]
      }
      : null;

  if (!profile || datasetManifest.source?.version !== profile.version) {
    fail("SYNTHETIC_SOURCE_PROFILE_UNSUPPORTED", "Built-in audit supports only MIMIC-IV 3.1 and eICU-CRD 2.0 synthetic fixtures");
  }

  const table = datasetManifest.tables?.find(item => item.key === profile.table);
  if (!table) {
    fail("COHORT_AUDIT_TABLE_NOT_SELECTED", "Build the versioned dataset with required table " + profile.table);
  }

  return {
    schemaVersion: RESEARCH_EXPERIMENT_CONTRACT_SCHEMA,
    experimentId: sourceId === "eicu_crd"
      ? "eicu-synthetic-cohort-contract-audit-v1"
      : "mimic-iv-synthetic-cohort-contract-audit-v1",
    purpose: "SYNTHETIC_SOFTWARE_VALIDATION",
    clinicalQuestion: "None. This is a software-only cohort and feature-contract audit.",
    population: "Locally generated source-shaped synthetic records only; not a patient population.",
    setting: "Isolated synthetic data plane; not an institutional clinical environment.",
    intendedUse: "Validate source-field availability, cohort unit, outcome mapping, grouped-patient splits, temporal metadata and source-file integrity only.",
    sourceId,
    datasetVersion: datasetManifest.datasetVersion,
    schemaSnapshotSha256: datasetManifest.schema?.snapshotSha256,
    analysisUnit: { ...profile.unit, table: profile.table },
    outcome: {
      type: "BINARY",
      table: profile.table,
      ...profile.outcome
    },
    index: {
      table: profile.table,
      field: profile.indexField,
      temporalBasis: table.timeModel,
      featureLookback: { value: 0, unit: sourceId === "eicu_crd" ? "minutes" : "hours" }
    },
    predictors: profile.predictors.map(([field, kind, rationale]) => ({
      table: profile.table,
      field,
      kind,
      availability: "AT_OR_BEFORE_INDEX_TIME",
      availabilityEvidenceRef: "synthetic-generator-profile:" + sourceId + "@" + profile.version,
      rationale
    })),
    splitPolicy: {
      unit: "PATIENT",
      algorithm: datasetManifest.split.algorithm,
      seed: datasetManifest.split.seed,
      groupingField: datasetManifest.split.grouping,
      ratios: datasetManifest.split.ratios
    },
    missingnessPolicy: {
      method: "AUDIT_ONLY_NO_IMPUTATION",
      fitScope: "TRAIN_ONLY",
      rationale: "This increment audits missingness counts only. It does not impute, transform or fit a model."
    },
    evaluationPlan: {
      metrics: ["AUROC", "AUPRC", "BRIER_SCORE", "CALIBRATION_SLOPE", "CALIBRATION_INTERCEPT"],
      thresholdSelectionSplit: "VALIDATION",
      testSetUsedForModelSelection: false
    },
    governance: {
      clinicalClaimsAllowed: false,
      clinicalDeploymentAllowed: false
    }
  };
}

/**
 * Reads every split to EOF using the immutable DataLoader and emits aggregate
 * cohort diagnostics only. It never persists source rows or calculates
 * discrimination, calibration or any other model-performance metric.
 */
export async function runResearchCohortAudit({
  manifestPath,
  sourceRoot,
  experiment = null,
  batchSize = 256,
  maxRows = MAX_AUDIT_ROWS
} = {}) {
  if (typeof manifestPath !== "string" || !manifestPath.trim()) {
    fail("DATASET_MANIFEST_PATH_REQUIRED", "A versioned dataset manifest path is required");
  }
  if (typeof sourceRoot !== "string" || !sourceRoot.trim()) {
    fail("SOURCE_ROOT_REQUIRED", "The original source root is required; source files are read in place");
  }
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 4096) {
    fail("INVALID_MINI_BATCH_SIZE", "batchSize must be an integer from 1 to 4096");
  }
  if (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > MAX_AUDIT_ROWS) {
    fail("INVALID_AUDIT_ROW_LIMIT", "maxRows must be an integer from 1 to " + MAX_AUDIT_ROWS);
  }

  const loaded = await readVersionedDatasetManifest(resolve(manifestPath));
  const manifest = loaded.manifest;
  const effectiveExperiment = experiment ?? createSyntheticCohortAuditExperiment(manifest);

  if (manifest.classification !== "SYNTHETIC_ONLY") {
    fail("COHORT_AUDIT_SYNTHETIC_ONLY", "This v0.1 runner audits explicitly synthetic fixtures only; it does not process clinical cohorts");
  }
  if (effectiveExperiment.purpose !== "SYNTHETIC_SOFTWARE_VALIDATION") {
    fail("COHORT_AUDIT_PURPOSE_PROHIBITED", "This runner cannot be used for clinical prediction research");
  }

  const gate = validateResearchExperiment({
    experiment: effectiveExperiment,
    datasetManifest: manifest
  });
  if (!gate.trainingAllowed || gate.status !== "READY_FOR_SYNTHETIC_SOFTWARE_VALIDATION") {
    fail("RESEARCH_EXPERIMENT_GATE_BLOCKED", "Experiment contract did not pass the synthetic software-validation gate", gate.issues);
  }

  const analysisUnit = effectiveExperiment.analysisUnit;
  if (!SUPPORTED_ANALYSIS_UNITS.has(analysisUnit?.type)) {
    fail("ANALYSIS_UNIT_UNSUPPORTED", "The experiment must declare a supported observational unit");
  }

  const tableKeys = new Set([
    effectiveExperiment.outcome.table,
    effectiveExperiment.index.table,
    analysisUnit.table,
    ...effectiveExperiment.predictors.map(item => item.table)
  ].map(value => String(value).toLowerCase()));
  if (tableKeys.size !== 1) {
    fail("COHORT_AUDIT_CROSS_TABLE_JOIN_UNSUPPORTED", "Cohort audit v0.1 is single-table only; it will not perform implicit joins");
  }

  const tableKey = [...tableKeys][0];
  const tableEntry = manifest.tables.find(item => item.key === tableKey);
  if (!tableEntry) fail("COHORT_AUDIT_TABLE_NOT_SELECTED", "The experiment's analysis table is absent from this immutable dataset version");
  if (tableEntry.quality?.gate === "REQUIRES_REVIEW") {
    fail("COHORT_AUDIT_TABLE_QUALITY_BLOCKED", "The selected source table has unresolved structural quality issues");
  }

  const expectedBasis = expectedRowTemporalBasis(manifest.source.id);
  const fieldNames = [
    analysisUnit.keyField,
    analysisUnit.groupingKeyField,
    effectiveExperiment.index.field,
    effectiveExperiment.outcome.field,
    ...effectiveExperiment.predictors.map(item => item.field)
  ].map(value => String(value).toLowerCase());

  const keyFields = new Set([
    analysisUnit.keyField,
    analysisUnit.groupingKeyField,
    effectiveExperiment.index.field
  ].map(value => String(value).toLowerCase()));
  for (const predictor of effectiveExperiment.predictors) {
    if (keyFields.has(String(predictor.field).toLowerCase())) {
      fail("IDENTIFIER_OR_INDEX_AS_PREDICTOR", "Analysis identifiers and index fields cannot be predictors");
    }
  }

  const personAssignments = new Map();
  const recordKeys = new Set();
  const analysisUnitKeys = new Set();
  const splitSummaries = {};
  let totalRows = 0;
  let totalOutcomeObserved = 0;
  let totalOutcomeMissing = 0;
  const featureMissingness = Object.fromEntries(
    effectiveExperiment.predictors.map(item => [
      item.field.toLowerCase(),
      { train: 0, validation: 0, test: 0 }
    ])
  );

  for (const split of ["train", "validation", "test"]) {
    const summary = {
      sourceRowsScanned: 0,
      recordsRead: 0,
      analysisUnits: 0,
      uniquePatients: 0,
      outcomeObservedRows: 0,
      outcomeMissingRows: 0,
      sourceSha256Verified: false,
      qualityIssueCount: 0
    };
    const personIds = new Set();
    let completion = null;

    for await (const event of iterateMiniBatches({
      manifestPath,
      sourceRoot,
      table: tableKey,
      split,
      batchSize
    })) {
      if (event.kind === "complete") {
        completion = event;
        summary.sourceRowsScanned = event.sourceRows;
        summary.sourceSha256Verified = event.sourceHashVerified === true;
        summary.qualityIssueCount = event.qualityIssueCount;
        if (event.selectedRows !== tableEntry.splitCounts?.[split]) {
          fail("COHORT_SPLIT_ROWCOUNT_MISMATCH", "DataLoader selected row count differs from the immutable dataset manifest", {
            table: tableKey, split, actual: event.selectedRows, expected: tableEntry.splitCounts?.[split]
          });
        }
        continue;
      }

      for (const record of event.records) {
        totalRows += 1;
        if (totalRows > maxRows) {
          fail("COHORT_AUDIT_ROW_LIMIT_EXCEEDED", "Cohort audit exceeded its bounded row limit", { maxRows });
        }
        summary.recordsRead += 1;
        if (record.datasetVersion !== manifest.datasetVersion ||
            record.source?.table !== tableEntry.table ||
            record.source?.module !== tableEntry.module) {
          fail("COHORT_RECORD_DATASET_MISMATCH", "DataLoader record does not belong to the pinned dataset/table");
        }
        if (record.split !== split) fail("COHORT_RECORD_SPLIT_MISMATCH", "DataLoader returned a record from another split");
        if (record.temporal?.basis !== expectedBasis) {
          fail("COHORT_ROW_TEMPORAL_BASIS_MISMATCH", "A row's temporal basis differs from its source-specific contract", {
            expected: expectedBasis, actual: record.temporal?.basis
          });
        }
        const indexField = String(effectiveExperiment.index.field).toLowerCase();
        if (record.temporal?.eventTimeField !== indexField ||
            String(record.temporal?.eventTimeValue ?? "") !== String(record.values?.[indexField] ?? "")) {
          fail("COHORT_INDEX_TEMPORAL_FIELD_MISMATCH", "The declared index field must match the DataLoader's source-native temporal projection");
        }

        const personId = record.entity?.id;
        if (record.entity?.type !== "PERSON" || personId === null ||
            personId === undefined || String(personId) === "") {
          fail("COHORT_PERSON_IDENTITY_UNRESOLVED", "Every cohort row must resolve to its source person grouping key");
        }
        const previousSplit = personAssignments.get(String(personId));
        if (previousSplit && previousSplit !== split) {
          fail("COHORT_PATIENT_SPLIT_LEAKAGE", "The same source person was observed in more than one split");
        }
        personAssignments.set(String(personId), split);
        personIds.add(String(personId));

        const values = record.values;
        for (const field of fieldNames) {
          if (!Object.hasOwn(values, field)) {
            fail("COHORT_SOURCE_FIELD_MISSING", "A declared analysis/index/outcome/predictor field is absent from source rows", { field });
          }
        }
        const sourceGroupingValue = values[String(analysisUnit.groupingKeyField).toLowerCase()];
        if (isMissing(sourceGroupingValue) || String(sourceGroupingValue) !== String(personId)) {
          fail("COHORT_GROUPING_KEY_MISMATCH", "Row-level source grouping key does not match the DataLoader's person identity");
        }
        const analysisUnitKey = String(values[String(analysisUnit.keyField).toLowerCase()] ?? "");
        if (isMissing(analysisUnitKey)) {
          fail("COHORT_ANALYSIS_UNIT_KEY_MISSING", "An analysis-unit source key is missing");
        }
        if (analysisUnitKeys.has(analysisUnitKey)) {
          fail("COHORT_ANALYSIS_UNIT_KEY_DUPLICATE", "Analysis unit key is duplicated across the audited source table");
        }
        analysisUnitKeys.add(analysisUnitKey);
        const sourceRecordKey = String(record.source?.recordKey ?? "");
        if (!sourceRecordKey || recordKeys.has(sourceRecordKey)) {
          fail("COHORT_SOURCE_RECORD_KEY_DUPLICATE", "Source record key is empty or duplicated across audited splits");
        }
        recordKeys.add(sourceRecordKey);

        const outcomeValue = values[String(effectiveExperiment.outcome.field).toLowerCase()];
        if (isMissing(outcomeValue)) {
          summary.outcomeMissingRows += 1;
          totalOutcomeMissing += 1;
          if (effectiveExperiment.outcome.missingPolicy !== "EXCLUDE_FROM_COHORT") {
            fail("COHORT_OUTCOME_MISSING_POLICY_UNSUPPORTED", "Missing outcomes require an explicit EXCLUDE_FROM_COHORT policy");
          }
        } else {
          const normalized = String(outcomeValue).trim();
          if (normalized !== String(effectiveExperiment.outcome.positiveLabel) &&
              normalized !== String(effectiveExperiment.outcome.negativeLabel)) {
            fail("COHORT_OUTCOME_VALUE_UNMAPPED", "Source outcome contains a value outside the experiment's explicit label mapping", {
              field: effectiveExperiment.outcome.field
            });
          }
          summary.outcomeObservedRows += 1;
          totalOutcomeObserved += 1;
        }

        for (const predictor of effectiveExperiment.predictors) {
          const field = String(predictor.field).toLowerCase();
          const value = values[field];
          if (isMissing(value)) {
            featureMissingness[field][split] += 1;
          } else if (predictor.kind === "NUMERIC" && !Number.isFinite(Number(value))) {
            fail("COHORT_NUMERIC_FEATURE_INVALID", "A declared numeric predictor contains a non-numeric source value", { field });
          }
        }
      }
    }

    if (!completion || !summary.sourceSha256Verified) {
      fail("COHORT_SOURCE_HASH_NOT_VERIFIED", "The DataLoader did not reach verified EOF for split " + split);
    }
    if (summary.qualityIssueCount !== 0) {
      fail("COHORT_STRUCTURAL_QUALITY_ISSUES", "Source rows contain unresolved DDL structural issues", {
        split, qualityIssueCount: summary.qualityIssueCount
      });
    }
    if (summary.sourceRowsScanned !== tableEntry.rowCount) {
      fail("COHORT_SOURCE_ROWCOUNT_MISMATCH", "Full source row count differs from the versioned table manifest", {
        expected: tableEntry.rowCount, actual: summary.sourceRowsScanned
      });
    }
    summary.uniquePatients = personIds.size;
    summary.analysisUnits = summary.recordsRead;
    splitSummaries[split] = summary;
  }

  if (totalOutcomeObserved === 0) {
    fail("COHORT_NO_OBSERVABLE_OUTCOMES", "No source rows contain an outcome value allowed by the experiment contract");
  }

  const report = {
    schemaVersion: "medflow.research-cohort-audit.v1",
    status: "COHORT_AUDIT_PASS_SYNTHETIC_SOFTWARE_VALIDATION_ONLY",
    experimentId: effectiveExperiment.experimentId,
    experimentContractSha256: gate.contractSha256,
    datasetVersion: manifest.datasetVersion,
    source: {
      id: manifest.source.id,
      version: manifest.source.version,
      classification: manifest.classification,
      table: tableKey,
      tableSha256: tableEntry.sha256
    },
    schemaSnapshotSha256: manifest.schema?.snapshotSha256,
    analysisUnit: {
      type: analysisUnit.type,
      table: tableKey,
      keyField: analysisUnit.keyField,
      groupingKeyField: analysisUnit.groupingKeyField
    },
    temporal: {
      datasetTimeModel: tableEntry.timeModel,
      rowTemporalBasis: expectedBasis,
      indexField: effectiveExperiment.index.field,
      featureLookback: effectiveExperiment.index.featureLookback,
      timezoneCoercion: "PROHIBITED"
    },
    outcome: {
      table: tableKey,
      field: effectiveExperiment.outcome.field,
      type: effectiveExperiment.outcome.type,
      positiveLabelConfigured: true,
      negativeLabelConfigured: true,
      missingPolicy: effectiveExperiment.outcome.missingPolicy,
      observedRows: totalOutcomeObserved,
      missingRows: totalOutcomeMissing,
      outcomeValuesAreClinicalGroundTruth: false
    },
    predictors: effectiveExperiment.predictors.map(item => ({
      table: tableKey,
      field: item.field,
      kind: item.kind,
      availability: item.availability,
      availabilityEvidenceRef: item.availabilityEvidenceRef
    })),
    featureMissingnessRows: featureMissingness,
    splitAudit: {
      algorithm: manifest.split.algorithm,
      seed: manifest.split.seed,
      ratios: manifest.split.ratios,
      grouping: manifest.split.grouping,
      patientOverlapDetected: false,
      sourceHashesVerifiedForEverySplit: true,
      splits: splitSummaries
    },
    totals: {
      rowsAudited: totalRows,
      uniquePatients: personAssignments.size,
      outcomeObservedRows: totalOutcomeObserved,
      outcomeMissingRows: totalOutcomeMissing
    },
    execution: {
      batchSize,
      maxRows,
      trainingStarted: false,
      modelFitted: false,
      performanceMetricsProduced: false,
      clinicalPredictionTrainingAllowed: false,
      clinicalClaimsAllowed: false,
      clinicalDeploymentAllowed: false,
      rawRowsPersisted: false,
      sourceFilesCopied: false
    },
    limitations: [
      "Single-table audit only; no implicit joins, encounter linkage or feature-window aggregation.",
      "Availability at index time is accepted from the reviewed experiment contract; this audit does not infer clinical availability from field names.",
      "This component validates source-shaped synthetic software fixtures only. It does not train, evaluate or validate a clinical model.",
      "Passing is not clinical evidence, a population estimate, an approved research protocol or institutional authorization."
    ]
  };

  report.auditSha256 = sha256(canonicalJson(report));
  return { status: report.status, report };
}

export async function writeResearchCohortAudit({ outputPath, report } = {}) {
  if (typeof outputPath !== "string" || !outputPath.trim()) {
    fail("COHORT_AUDIT_OUTPUT_PATH_REQUIRED", "An output path is required");
  }
  if (!report || report.schemaVersion !== "medflow.research-cohort-audit.v1") {
    fail("COHORT_AUDIT_REPORT_INVALID", "A valid cohort audit report is required");
  }
  const destination = resolve(outputPath);
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
  await writeFile(destination, JSON.stringify(report, null, 2) + "\n", {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600
  });
  return destination;
}

export async function readResearchCohortAudit(path) {
  const report = JSON.parse(await readFile(resolve(path), "utf8"));
  if (report.schemaVersion !== "medflow.research-cohort-audit.v1") {
    fail("COHORT_AUDIT_REPORT_SCHEMA_INVALID", "Unsupported cohort audit report schema");
  }
  const digest = report.auditSha256;
  const payload = { ...report };
  delete payload.auditSha256;
  if (sha256(canonicalJson(payload)) !== digest) {
    fail("COHORT_AUDIT_REPORT_HASH_INVALID", "Cohort audit report digest does not match its contents");
  }
  return report;
}
