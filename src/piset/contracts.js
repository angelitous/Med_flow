const SOURCES = new Set(["INEGI_EIC", "INEGI_CSSSM", "INEGI_ENIGH", "INEGI_DEFUNCIONES", "DGIS_SINBA", "SINAVE_SUIVE", "RHOVE", "CLUES", "CONAPO", "INSTITUTION_AGGREGATE", "DEMO_SYNTHETIC"]);
const DATASETS = {
  population: new Set(["population"]),
  disease_cases: new Set(["incident_cases", "prevalent_cases", "disease_cases", "incidence_rate_per_100k"]),
  disease_deaths: new Set(["disease_deaths"]),
  capacity: new Set(["available_beds", "staff_fte", "equipment_units", "service_capacity"]),
  economic_cost: new Set(["cost_mxn", "budget_mxn", "expenditure_mxn", "tariff_mxn", "compensation_mxn"]),
  pharmacy_stock: new Set(["stock_units", "dispensed_units", "prescribed_units"]),
  access: new Set(["population_travel_time_gt_30m", "accessible_population", "travel_time_minutes"])
};
const GEO_LEVELS = new Set(["national", "state", "municipality", "locality", "facility"]);
const UNITS = new Set(["person", "case", "death", "bed", "fte", "equipment", "service_unit", "MXN", "unit", "minutes", "cases_per_100k"]);
const DIMENSIONS = new Set(["none", "condition_code", "age_band", "sex", "service_code", "resource_type", "cost_center_code", "medication_class"]);
const FORBIDDEN_KEY = /(patient|person_id|curp|name|address|phone|email|birth|record_id|encounter|clinical_note|free_text|identifier)/i;
const MINIMUM_AGGREGATE_CELL_SIZE = 5;
const PRIVACY_SENSITIVE_COUNT_MEASURES = new Set(["population","accessible_population","population_travel_time_gt_30m","incident_cases","prevalent_cases","disease_cases","disease_deaths","available_beds","equipment_units","stock_units","dispensed_units","prescribed_units"]);
const INTEGER_COUNT_MEASURES = new Set(["population","accessible_population","population_travel_time_gt_30m","incident_cases","prevalent_cases","disease_cases","disease_deaths","available_beds","equipment_units","stock_units","dispensed_units","prescribed_units"]);
const RATE_MEASURE = "incidence_rate_per_100k";
const CASE_REFERENCE_STANDARDS = new Set(["histopathology","microbiology","validated_imaging_criteria","operative_finding","independent_expert_panel"]);
const SOURCE_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$/;
const VERSION_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function fail(status, code, message) { const error = new Error(message); error.status = status; error.code = code; throw error; }
function exactKeys(value, allowed, label) {
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEY.test(key)) fail(422, "PHI_FIELD_FORBIDDEN", label + " contains a field that may identify a person");
    if (!allowed.includes(key)) fail(400, "UNKNOWN_FIELD", label + " contains unsupported field: " + key);
  }
}
function date(value, name) {
  const parsed = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + "T00:00:00Z") : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    fail(400, "INVALID_" + name.toUpperCase(), name + " must be a real ISO calendar date (YYYY-MM-DD)");
  }
}
function text(value, name, max = 120) {
  if (typeof value !== "string" || !value.trim() || value.length > max) fail(400, "INVALID_" + name.toUpperCase(), name + " is required and must be <= " + max + " characters");
  return value.trim();
}
function assertNoPersonalIdentifier(value,label) {
  const textValue=String(value || "");
  const containsEmail=/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(textValue);
  const containsCurp=/\b[A-Z][AEIOU][A-Z]{2}\d{6}[HM][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d\b/i.test(textValue);
  const containsPhone=/(?:\+?52[\s-]?)?(?:\d[\s-]?){10,12}/.test(textValue);
  if(containsEmail || containsCurp || containsPhone) fail(422,"PERSONAL_IDENTIFIER_IN_AGGREGATE","Potential personal identifier is not allowed in "+label);
}

const LICENSE_CODES = new Set(["PUBLIC_OFFICIAL","CC_BY_4_0","INSTITUTIONAL_AUTHORIZED","LICENSE_REVIEW_REQUIRED","DEMO_SYNTHETIC"]);
function dateTime(value,name) {
  if(typeof value!=="string")fail(400,"INVALID_"+name.toUpperCase(),name+" must be an ISO-8601 timestamp with timezone");
  const match=value.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if(!match || !/(Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(Date.parse(value))) {
    fail(400,"INVALID_"+name.toUpperCase(),name+" must be an ISO-8601 timestamp with timezone");
  }
  const year=match[1],month=match[2],day=match[3];
  const calendarDate=new Date(Date.UTC(Number(year),Number(month)-1,Number(day)));
  if(calendarDate.getUTCFullYear()!==Number(year) || calendarDate.getUTCMonth()!==Number(month)-1 || calendarDate.getUTCDate()!==Number(day)) {
    fail(400,"INVALID_"+name.toUpperCase(),name+" contains an invalid calendar date");
  }
}
function assertSourceMetadata(metadata,{allowSynthetic=false}={}) {
  if(metadata===undefined && allowSynthetic)return null;
  if(!metadata || typeof metadata!=="object" || Array.isArray(metadata))fail(422,"SOURCE_METADATA_REQUIRED","Source metadata is required for non-synthetic imports");
  exactKeys(metadata,["source_version","published_at","extracted_at","license_code","methodology_ref","coverage_note"],"Source metadata");
  const sourceVersion=text(metadata.source_version,"source_version",100);
  if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{1,99}$/.test(sourceVersion))fail(400,"INVALID_SOURCE_VERSION","source_version must be a coded version identifier");
  dateTime(metadata.extracted_at,"extracted_at");
  const publishedAt=metadata.published_at??null;
  if(publishedAt!==null)dateTime(publishedAt,"published_at");
  if(!LICENSE_CODES.has(metadata.license_code) || metadata.license_code==="LICENSE_REVIEW_REQUIRED" || metadata.license_code==="DEMO_SYNTHETIC") {
    fail(422,"LICENSE_NOT_APPROVED","The source license must be approved before institutional import");
  }
  const methodologyRef=text(metadata.methodology_ref,"methodology_ref",512);
  const coverageNote=text(metadata.coverage_note,"coverage_note",500);
  assertNoPersonalIdentifier(methodologyRef,"methodology_ref");
  assertNoPersonalIdentifier(coverageNote,"coverage_note");
  return {source_version:sourceVersion,published_at:publishedAt,extracted_at:metadata.extracted_at,
    license_code:metadata.license_code,methodology_ref:methodologyRef,coverage_note:coverageNote};
}
function expectedUnit(measureCode, fallback) {
  if (["population","accessible_population","population_travel_time_gt_30m"].includes(measureCode)) return "person";
  if (["incident_cases","prevalent_cases","disease_cases"].includes(measureCode)) return "case";
  if (measureCode === "disease_deaths") return "death";
  if (measureCode === "available_beds") return "bed";
  if (measureCode === "staff_fte") return "fte";
  if (measureCode === "equipment_units") return "equipment";
  if (["cost_mxn","budget_mxn","expenditure_mxn","tariff_mxn","compensation_mxn"].includes(measureCode)) return "MXN";
  if (measureCode === "travel_time_minutes") return "minutes";
  if (["stock_units","dispensed_units","prescribed_units"].includes(measureCode)) return "unit";
  if (measureCode === "service_capacity") return "service_unit";
  if (measureCode === RATE_MEASURE) return "cases_per_100k";
  return fallback;
}

export function assertAggregateImport(command, { allowSynthetic = false } = {}) {
  if (!command || typeof command !== "object" || Array.isArray(command)) fail(400, "INVALID_IMPORT", "A JSON object is required");
  exactKeys(command, ["source_code", "dataset_code", "source_metadata", "period_start", "period_end", "geography_level", "rows"], "Import");
  const sourceCode = text(command.source_code, "source_code", 48);
  const datasetCode = text(command.dataset_code, "dataset_code", 48);
  if (!SOURCES.has(sourceCode) || (sourceCode === "DEMO_SYNTHETIC" && !allowSynthetic)) fail(422, "SOURCE_NOT_ALLOWLISTED", "source_code is not permitted in this runtime or is not in the PISET source registry");
  const sourceMetadata=assertSourceMetadata(command.source_metadata,{allowSynthetic:allowSynthetic && sourceCode==="DEMO_SYNTHETIC"});
  if (!DATASETS[datasetCode]) fail(422, "DATASET_NOT_SUPPORTED", "dataset_code is not supported");
  date(command.period_start, "period_start");
  date(command.period_end, "period_end");
  if (command.period_end < command.period_start) fail(400, "INVALID_PERIOD", "period_end must not precede period_start");
  if (!GEO_LEVELS.has(command.geography_level)) fail(400, "INVALID_GEOGRAPHY_LEVEL", "geography_level is not supported");
  if (!Array.isArray(command.rows) || command.rows.length < 1 || command.rows.length > 10000) fail(400, "INVALID_ROWS", "rows must contain between 1 and 10000 aggregate rows");
  const seen = new Set();
  const rows = command.rows.map((row, index) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) fail(400, "INVALID_ROW", "Row " + index + " must be an object");
    exactKeys(row, ["geo_code", "geo_label", "measure_code", "dimension_code", "dimension_value", "value", "unit_code", "case_definition_ref", "denominator_source_code", "numerator_count", "denominator_value", "case_definition_version", "denominator_source_version", "evidence_policy_version", "authorization_ref", "authorization_expires_at", "privacy_assessment_ref", "privacy_expires_at", "case_definition_approved_by", "case_definition_approved_at", "reference_standard", "reference_verdict", "source_watermark_at", "evidence_policy_approved_by", "evidence_policy_approved_at"], "Row " + index);
    const geoCode = text(row.geo_code, "geo_code", 80);
    const geoLabel = text(row.geo_label, "geo_label", 120);
    assertNoPersonalIdentifier(geoLabel,"geo_label");
    const measureCode = text(row.measure_code, "measure_code", 48);
    if (!DATASETS[datasetCode].has(measureCode)) fail(422, "MEASURE_DATASET_MISMATCH", "Measure " + measureCode + " is not permitted for dataset " + datasetCode);
    const dimensionCode = row.dimension_code ?? "none";
    const dimensionValue = row.dimension_value ?? "all";
    if (!DIMENSIONS.has(dimensionCode)) fail(400, "INVALID_DIMENSION", "dimension_code is not supported");
    if (typeof dimensionValue !== "string" || !dimensionValue.trim() || dimensionValue.length > 100) fail(400, "INVALID_DIMENSION_VALUE", "dimension_value must be a short coded value");
    if (!Number.isFinite(row.value) || row.value < 0 || row.value > 1e12) fail(400, "INVALID_VALUE", "value must be a finite non-negative number");
    if (measureCode !== RATE_MEASURE && PRIVACY_SENSITIVE_COUNT_MEASURES.has(measureCode) && row.value > 0 && row.value < MINIMUM_AGGREGATE_CELL_SIZE) {
      fail(422, "SMALL_CELL_SUPPRESSION_REQUIRED", "Counts below the minimum cell size of " + MINIMUM_AGGREGATE_CELL_SIZE + " must be suppressed before import");
    }
    if (!UNITS.has(row.unit_code)) fail(400, "INVALID_UNIT", "unit_code is not supported");
    if (row.unit_code !== expectedUnit(measureCode, row.unit_code)) fail(422, "MEASURE_UNIT_MISMATCH", "unit_code does not match measure_code");
    if (INTEGER_COUNT_MEASURES.has(measureCode) && !Number.isInteger(row.value)) fail(422, "NON_INTEGER_COUNT", "Population, case, death, bed and equipment counts must be integers");
    let denominatorSourceCode=null;
    let rateProvenance=null;
    if (["incident_cases","prevalent_cases","disease_cases","disease_deaths"].includes(measureCode)) {
      if (dimensionCode !== "condition_code") fail(422, "DISEASE_DIMENSION_REQUIRED", "Disease measures require a coded condition_code dimension");
      if (typeof row.case_definition_ref !== "string" || !/^[a-z0-9][a-z0-9._:-]{2,99}$/i.test(row.case_definition_ref)) {
        fail(422, "CASE_DEFINITION_REQUIRED", "Disease counts require a coded case_definition_ref; registry approval remains a commissioning gate");
      }
      if(typeof row.denominator_source_code!=="string" || !row.denominator_source_code.trim()) fail(422,"DENOMINATOR_SOURCE_REQUIRED","Disease counts require an explicit population denominator source");
      denominatorSourceCode=text(row.denominator_source_code,"denominator_source_code",48);
      if(!SOURCES.has(denominatorSourceCode) || (denominatorSourceCode==="DEMO_SYNTHETIC" && !(allowSynthetic && sourceCode==="DEMO_SYNTHETIC"))){
        fail(422,"DENOMINATOR_SOURCE_NOT_ALLOWLISTED","denominator_source_code must identify an approved source registered for population denominators");
      }
      if (["numerator_count","denominator_value","case_definition_version","denominator_source_version","evidence_policy_version","authorization_ref","authorization_expires_at","privacy_assessment_ref","privacy_expires_at","case_definition_approved_by","case_definition_approved_at","reference_standard","reference_verdict","source_watermark_at","evidence_policy_approved_by","evidence_policy_approved_at"].some(key=>row[key]!==undefined)) {
        fail(422,"RATE_PROVENANCE_NOT_APPLICABLE","Rate-only provenance fields are not permitted on disease count observations");
      }
    } else if (measureCode === RATE_MEASURE) {
      if (!sourceMetadata) fail(422,"SOURCE_METADATA_REQUIRED","Incidence-rate imports require approved source metadata");
      if (dimensionCode !== "condition_code" || typeof row.dimension_value !== "string" || !row.dimension_value.trim()) {
        fail(422,"DISEASE_DIMENSION_REQUIRED","Incidence rates require an explicit coded condition_code dimension");
      }
      if (typeof row.case_definition_ref !== "string" || !/^[a-z0-9][a-z0-9._:-]{2,99}$/i.test(row.case_definition_ref)) {
        fail(422,"CASE_DEFINITION_REQUIRED","Incidence rates require a coded case_definition_ref");
      }
      if (typeof row.case_definition_version !== "string" || !VERSION_REFERENCE.test(row.case_definition_version)) {
        fail(422,"CASE_DEFINITION_VERSION_REQUIRED","Incidence rates require a coded case_definition_version");
      }
      if (typeof row.denominator_source_code !== "string" || !row.denominator_source_code.trim()) fail(422,"DENOMINATOR_SOURCE_REQUIRED","Incidence rates require an explicit population denominator source");
      denominatorSourceCode=text(row.denominator_source_code,"denominator_source_code",48);
      if(!SOURCES.has(denominatorSourceCode) || (denominatorSourceCode==="DEMO_SYNTHETIC" && !(allowSynthetic && sourceCode==="DEMO_SYNTHETIC"))){
        fail(422,"DENOMINATOR_SOURCE_NOT_ALLOWLISTED","denominator_source_code must identify an approved source registered for population denominators");
      }
      if (!Number.isSafeInteger(row.numerator_count) || row.numerator_count < MINIMUM_AGGREGATE_CELL_SIZE) {
        fail(422,"SMALL_CELL_SUPPRESSION_REQUIRED","Incidence-rate numerators below the minimum privacy cell size of five must be suppressed before import");
      }
      if (!Number.isSafeInteger(row.denominator_value) || row.denominator_value <= 0) {
        fail(422,"INVALID_POPULATION_DENOMINATOR","Incidence rates require a positive integer population denominator");
      }
      const expectedRate=(row.numerator_count/row.denominator_value)*100000;
      if (Math.abs(row.value-expectedRate)>0.000001) {
        fail(422,"INCIDENCE_RATE_MISMATCH","value must equal numerator_count / denominator_value × 100000");
      }
      const requireRef=(value,name)=>{ if(typeof value!=="string" || !SOURCE_REFERENCE.test(value)) fail(422,"INVALID_RATE_PROVENANCE",name+" must be a bounded opaque reference"); return value; };
      const requireVersion=(value,name)=>{ if(typeof value!=="string" || !VERSION_REFERENCE.test(value)) fail(422,"INVALID_RATE_PROVENANCE",name+" must be a coded version identifier"); return value; };
      const approvedBy=requireVersion(row.case_definition_approved_by,"case_definition_approved_by");
      const policyApprovedBy=requireVersion(row.evidence_policy_approved_by,"evidence_policy_approved_by");
      if(row.reference_verdict!=="confirmed_against_reference") fail(422,"REFERENCE_ADJUDICATION_REQUIRED","Incidence rates require an explicitly reference-confirmed numerator");
      if(!CASE_REFERENCE_STANDARDS.has(row.reference_standard)) fail(422,"INVALID_REFERENCE_STANDARD","Incidence rates require a reference-confirmed case standard");
      dateTime(row.case_definition_approved_at,"case_definition_approved_at");
      dateTime(row.evidence_policy_approved_at,"evidence_policy_approved_at");
      dateTime(row.authorization_expires_at,"authorization_expires_at");
      dateTime(row.privacy_expires_at,"privacy_expires_at");
      dateTime(row.source_watermark_at,"source_watermark_at");
      const denominatorSourceVersion=requireVersion(row.denominator_source_version,"denominator_source_version");
      const evidencePolicyVersion=requireVersion(row.evidence_policy_version,"evidence_policy_version");
      const authorizationRef=requireRef(row.authorization_ref,"authorization_ref");
      const privacyAssessmentRef=requireRef(row.privacy_assessment_ref,"privacy_assessment_ref");
      const extractedAt=Date.parse(sourceMetadata.extracted_at);
      const approvedAt=Date.parse(row.case_definition_approved_at);
      const policyApprovedAt=Date.parse(row.evidence_policy_approved_at);
      const authorizationExpiresAt=Date.parse(row.authorization_expires_at);
      const privacyExpiresAt=Date.parse(row.privacy_expires_at);
      const sourceWatermarkAt=Date.parse(row.source_watermark_at);
      if (approvedAt>extractedAt || policyApprovedAt>extractedAt || sourceWatermarkAt>extractedAt || authorizationExpiresAt<=extractedAt || privacyExpiresAt<=extractedAt) {
        fail(422,"RATE_PROVENANCE_TEMPORAL_CONFLICT","Case definition approval, source watermark, authorization and privacy timestamps must be valid at the source extraction time");
      }
      rateProvenance={numerator_count:row.numerator_count,denominator_value:row.denominator_value,
        case_definition_version:row.case_definition_version,
        denominator_source_version:denominatorSourceVersion,
        evidence_policy_version:evidencePolicyVersion,
        authorization_ref:authorizationRef,authorization_expires_at:row.authorization_expires_at,
        privacy_assessment_ref:privacyAssessmentRef,privacy_expires_at:row.privacy_expires_at,
        case_definition_approved_by:approvedBy,case_definition_approved_at:row.case_definition_approved_at,
        reference_standard:row.reference_standard,reference_verdict:row.reference_verdict,source_watermark_at:row.source_watermark_at,
        evidence_policy_approved_by:policyApprovedBy,evidence_policy_approved_at:row.evidence_policy_approved_at};
    } else if (row.denominator_source_code !== undefined && row.denominator_source_code !== null) {
      fail(422,"DENOMINATOR_SOURCE_NOT_APPLICABLE","denominator_source_code is permitted only on disease-count or incidence-rate observations");
    } else if (["numerator_count","denominator_value","case_definition_version","denominator_source_version","evidence_policy_version","authorization_ref","authorization_expires_at","privacy_assessment_ref","privacy_expires_at","case_definition_approved_by","case_definition_approved_at","reference_standard","reference_verdict","source_watermark_at","evidence_policy_approved_by","evidence_policy_approved_at"].some(key=>row[key]!==undefined)) {
      fail(422,"RATE_PROVENANCE_NOT_APPLICABLE","Rate provenance fields are permitted only on incidence-rate observations");
    }
    if (dimensionValue.includes(" ") || !/^[A-Za-z0-9._:-]{1,100}$/.test(dimensionValue.trim())) {
      fail(422, "DIMENSION_VALUE_MUST_BE_CODED", "dimension_value must be a coded value, not free text");
    }
    const uniqueKey = [geoCode, measureCode, dimensionCode, dimensionValue, row.case_definition_ref || "", rateProvenance?.case_definition_version || ""].join("|");
    if (seen.has(uniqueKey)) fail(422, "DUPLICATE_AGGREGATE_ROW", "The import contains duplicate geography/measure/dimension rows");
    seen.add(uniqueKey);
    return { geo_code:geoCode, geo_label:geoLabel, measure_code:measureCode, dimension_code:dimensionCode,
      dimension_value:dimensionValue.trim(), value:row.value, unit_code:row.unit_code,
      case_definition_ref:row.case_definition_ref ?? null, denominator_source_code:denominatorSourceCode,
      ...(rateProvenance || {}) };
  });
  return { source_code:sourceCode,dataset_code:datasetCode,source_metadata:sourceMetadata,period_start:command.period_start,
    period_end:command.period_end,geography_level:command.geography_level,rows };
}

export function assertAlertReview(command) {
  if (!command || typeof command !== "object" || Array.isArray(command)) fail(400, "INVALID_ALERT_REVIEW", "A JSON object is required");
  exactKeys(command, ["decision", "expected_version", "reason_code", "notes"], "Alert review");
  if (!["accept_for_action", "false_positive", "defer"].includes(command.decision)) fail(400, "INVALID_DECISION", "Unsupported alert review decision");
  if (!Number.isInteger(command.expected_version) || command.expected_version < 1) fail(400, "INVALID_VERSION", "expected_version must be a positive integer");
  if (typeof command.reason_code !== "string" || !/^[a-z][a-z0-9_-]{2,63}$/.test(command.reason_code)) fail(400, "INVALID_REASON_CODE", "reason_code must be a coded value");
  const notes = command.notes ?? "";
  if (typeof notes !== "string" || notes.length > 500) fail(400, "INVALID_NOTES", "notes must be <= 500 characters");
  assertNoPersonalIdentifier(notes,"review notes");
  return { ...command, notes: notes.trim() };
}
