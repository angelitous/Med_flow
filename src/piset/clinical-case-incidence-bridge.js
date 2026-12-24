import { assertAggregateImport } from "./contracts.js";

const ALLOWED_REFERENCE_STANDARDS = new Set([
  "histopathology", "microbiology", "validated_imaging_criteria",
  "operative_finding", "independent_expert_panel"
]);
const ALLOWED_PURPOSES = new Set(["quality", "research"]);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ALLOWED_FIELDS = new Set([
  "source_code", "dataset_code", "source_version", "denominator_source_code", "denominator_source_version", "condition_code",
  "geography_level", "geo_code", "geo_label", "period_start", "period_end",
  "case_definition_ref", "case_definition_version", "case_definition_status",
  "case_definition_approved_by", "case_definition_approved_at",
  "incident_case_count", "population_denominator", "authorization_purpose",
  "authorization_status", "authorization_ref", "authorization_expires_at",
  "privacy_status", "privacy_assessment_ref", "privacy_expires_at",
  "reference_verdict", "reference_standard", "source_quality_status",
  "source_watermark_at"
]);

function isIsoDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTimestamp(value) {
  if (typeof value !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function assertRef(value, name) {
  if (typeof value !== "string" || !REF.test(value)) {
    throw new TypeError(name + " must be a bounded opaque reference");
  }
}

function validatePolicy(policy, asOfMs) {
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
    throw new TypeError("An approved case-rate policy is required");
  }
  for (const key of ["version", "approvedBy"]) {
    if (typeof policy[key] !== "string" || !policy[key].trim()) {
      throw new TypeError("policy." + key + " is required");
    }
  }
  if (!ALLOWED_PURPOSES.has(policy.purposeCode)) {
    throw new TypeError("policy.purposeCode must be quality or research");
  }
  const approvedAt = validTimestamp(policy.approvedAt);
  if (approvedAt === null || approvedAt > asOfMs) {
    throw new TypeError("policy.approvedAt must be valid and no later than asOf");
  }
  const minimumCellCount = policy.minimumCellCount ?? 5;
  const maxSourceAgeDays = policy.maxSourceAgeDays ?? 45;
  if (!Number.isInteger(minimumCellCount) || minimumCellCount < 5 || minimumCellCount > 1000) {
    throw new TypeError("minimumCellCount must be an integer from 5 to 1000");
  }
  if (!Number.isInteger(maxSourceAgeDays) || maxSourceAgeDays < 1 || maxSourceAgeDays > 730) {
    throw new TypeError("maxSourceAgeDays must be an integer from 1 to 730");
  }
  return { minimumCellCount, maxSourceAgeDays };
}

function validateSourceRow(row, index, asOfMs, config, policy) {
  const purposeCode = policy.purposeCode;
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new TypeError("aggregate row " + index + " must be an object");
  }
  const unknown = Object.keys(row).filter(key => !ALLOWED_FIELDS.has(key));
  if (unknown.length) {
    throw new TypeError("aggregate row " + index + " contains unsupported fields");
  }
  for (const key of [
    "source_code", "dataset_code", "source_version", "denominator_source_code",
    "geography_level", "geo_code", "case_definition_ref"
  ]) assertRef(row[key], "row." + key);
  if (typeof row.case_definition_version !== "string" || !VERSION.test(row.case_definition_version)) {
    throw new TypeError("case_definition_version is invalid");
  }

  if (row.case_definition_status !== "approved") {
    throw new TypeError("case definition is not institution-approved");
  }
  if (typeof row.case_definition_approved_by !== "string" || !row.case_definition_approved_by.trim()) {
    throw new TypeError("case definition approver is required");
  }
  const definitionApprovedAt = validTimestamp(row.case_definition_approved_at);
  if (definitionApprovedAt === null || definitionApprovedAt > asOfMs) {
    throw new TypeError("case definition approval time is invalid");
  }
  if (!isIsoDate(row.period_start) || !isIsoDate(row.period_end) || row.period_end < row.period_start) {
    throw new TypeError("aggregate period must contain valid ordered ISO dates");
  }
  if (typeof row.geo_label !== "string" ||
      !/^[\p{L}\p{N}\s.'()-]{1,160}$/u.test(row.geo_label)) {
    throw new TypeError("geography label is invalid or contains disallowed characters");
  }
  if (!Number.isSafeInteger(row.incident_case_count) || row.incident_case_count < 0) {
    throw new TypeError("incident_case_count must be a non-negative safe integer");
  }
  if (!Number.isSafeInteger(row.population_denominator) || row.population_denominator <= 0) {
    throw new TypeError("population_denominator must be a positive safe integer");
  }
  if (row.authorization_purpose !== purposeCode || row.authorization_status !== "approved") {
    throw new TypeError("secondary-use authorization is missing or has the wrong purpose");
  }
  assertRef(row.authorization_ref, "authorization_ref");
  const authorizationExpiry = validTimestamp(row.authorization_expires_at);
  if (authorizationExpiry === null || authorizationExpiry <= asOfMs) {
    throw new TypeError("secondary-use authorization is expired");
  }
  if (row.privacy_status !== "approved") throw new TypeError("privacy assessment is not approved");
  assertRef(row.privacy_assessment_ref, "privacy_assessment_ref");
  const privacyExpiry = validTimestamp(row.privacy_expires_at);
  if (privacyExpiry === null || privacyExpiry <= asOfMs) {
    throw new TypeError("privacy assessment is expired");
  }
  if (row.reference_verdict !== "confirmed_against_reference" ||
      !ALLOWED_REFERENCE_STANDARDS.has(row.reference_standard)) {
    throw new TypeError("case numerator lacks an acceptable reference-confirmed case standard");
  }
  if (row.source_quality_status !== "validated") {
    throw new TypeError("source quality is not validated");
  }
  const watermark = validTimestamp(row.source_watermark_at);
  if (watermark === null || watermark > asOfMs ||
      asOfMs - watermark > config.maxSourceAgeDays * 86400000) {
    throw new TypeError("source watermark is stale, future-dated or invalid");
  }

  assertRef(row.condition_code, "condition_code");
  assertRef(row.denominator_source_version, "denominator_source_version");
  const startMs = Date.parse(row.period_start + "T00:00:00.000Z");
  const endMs = Date.parse(row.period_end + "T00:00:00.000Z");
  return {
    source_code: row.source_code,
    dataset_code: row.dataset_code,
    source_version: row.source_version,
    denominator_source_code: row.denominator_source_code,
    geography_level: row.geography_level,
    geo_code: row.geo_code,
    geo_label: row.geo_label,
    measure_code: "incidence_rate_per_100k",
    period_start: row.period_start,
    period_end: row.period_end,
    value: Number(((row.incident_case_count / row.population_denominator) * 100000).toFixed(6)),
    numerator_count: row.incident_case_count,
    denominator_value: row.population_denominator,
    case_definition_ref: row.case_definition_ref,
    case_definition_version: row.case_definition_version,
    reference_verdict: row.reference_verdict,
    evidence_policy_version: policy.version,
    evidence_policy_approved_by: policy.approvedBy,
    evidence_policy_approved_at: policy.approvedAt,
    dimension_code: "condition_code",
    dimension_value: row.condition_code,
    denominator_source_version: row.denominator_source_version,
    authorization_ref: row.authorization_ref,
    authorization_expires_at: row.authorization_expires_at,
    privacy_assessment_ref: row.privacy_assessment_ref,
    privacy_expires_at: row.privacy_expires_at,
    case_definition_approved_by: row.case_definition_approved_by,
    case_definition_approved_at: row.case_definition_approved_at,
    reference_standard: row.reference_standard,
    source_watermark_at: row.source_watermark_at,
    unit_code: "cases_per_100k"
  };
}

/** Aggregate-only projection. It does not accept patient-level records or free text. */
export function projectAuthorizedClinicalCaseRates(rows, { policy, asOf } = {}) {
  if (!Array.isArray(rows) || rows.length > 50000) {
    throw new RangeError("rows must be an array containing at most 50000 aggregate records");
  }
  const asOfMs = validTimestamp(asOf);
  if (asOfMs === null) throw new TypeError("asOf must be an ISO timestamp with timezone");
  const config = validatePolicy(policy, asOfMs);
  const observations = [];
  const rejected = [];
  let suppressed = 0;

  for (let index = 0; index < rows.length; index += 1) {
    try {
      const observation = validateSourceRow(rows[index], index, asOfMs, config, policy);
      if (observation.numerator_count < config.minimumCellCount) {
        suppressed += 1;
        continue;
      }
      observations.push(observation);
    } catch (error) {
      rejected.push({
        rowIndex: index,
        reason: typeof error?.message === "string" ? error.message.slice(0, 240) : "invalid_aggregate_record"
      });
    }
  }

  return Object.freeze({
    schemaVersion: "medflow.piset-clinical-case-rate.v1",
    policyVersion: policy.version,
    asOf,
    acceptedCount: observations.length,
    suppressedCount: suppressed,
    rejectedCount: rejected.length,
    observations: Object.freeze(observations.map(item => Object.freeze(item))),
    rejected: Object.freeze(rejected.map(item => Object.freeze(item))),
    boundary: "Aggregate, review-only rate projection; not an individual diagnosis, outbreak declaration or autonomous public-health action."
  });
}


/**
 * Builds one validated PISET import command from a homogeneous aggregate rate batch.
 * The existing PISET import endpoint/repository remains the only persistence path.
 */
export function buildAuthorizedClinicalCaseRateImportCommand(rows, {
  policy, asOf, sourceMetadata
} = {}) {
  const projection = projectAuthorizedClinicalCaseRates(rows, { policy, asOf });
  if (projection.rejectedCount > 0) {
    const error = new TypeError("Clinical case-rate batch contains rejected aggregate evidence; no import command was created");
    error.code = "CLINICAL_CASE_RATE_SOURCE_REJECTED";
    error.rejectedCount = projection.rejectedCount;
    throw error;
  }
  if (projection.acceptedCount === 0) {
    return { projection, command: null };
  }

  const first = projection.observations[0];
  const homogeneous = projection.observations.every(item =>
    item.source_code === first.source_code &&
    item.dataset_code === first.dataset_code &&
    item.source_version === first.source_version &&
    item.geography_level === first.geography_level &&
    item.period_start === first.period_start &&
    item.period_end === first.period_end
  );
  if (!homogeneous) {
    throw new TypeError("A PISET clinical case-rate import must contain one source/version, geography level and reporting period");
  }
  if (!sourceMetadata || sourceMetadata.source_version !== first.source_version) {
    throw new TypeError("sourceMetadata.source_version must match the aggregate numerator source version");
  }

  const command = {
    source_code: first.source_code,
    dataset_code: first.dataset_code,
    source_metadata: sourceMetadata,
    period_start: first.period_start,
    period_end: first.period_end,
    geography_level: first.geography_level,
    rows: projection.observations.map(item => ({
      geo_code: item.geo_code,
      geo_label: item.geo_label,
      measure_code: item.measure_code,
      dimension_code: item.dimension_code,
      dimension_value: item.dimension_value,
      value: item.value,
      unit_code: item.unit_code,
      case_definition_ref: item.case_definition_ref,
      case_definition_version: item.case_definition_version,
      denominator_source_code: item.denominator_source_code,
      numerator_count: item.numerator_count,
      denominator_value: item.denominator_value,
      denominator_source_version: item.denominator_source_version,
      evidence_policy_version: item.evidence_policy_version,
      authorization_ref: item.authorization_ref,
      authorization_expires_at: item.authorization_expires_at,
      privacy_assessment_ref: item.privacy_assessment_ref,
      privacy_expires_at: item.privacy_expires_at,
      case_definition_approved_by: item.case_definition_approved_by,
      case_definition_approved_at: item.case_definition_approved_at,
      reference_standard: item.reference_standard,
      reference_verdict: item.reference_verdict,
      source_watermark_at: item.source_watermark_at,
      evidence_policy_approved_by: item.evidence_policy_approved_by,
      evidence_policy_approved_at: item.evidence_policy_approved_at
    }))
  };

  return { projection, command: assertAggregateImport(command) };
}
