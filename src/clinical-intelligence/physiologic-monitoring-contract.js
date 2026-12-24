import { createHash } from "node:crypto";

export const PHYSIOLOGIC_OBSERVATION_SCHEMA = "medflow.physiologic-observation.v1";

const OPAQUE_REF = /^[a-z][a-z0-9_-]{1,31}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/i;
const HMAC_PATIENT_KEY = /^hmac-sha256:[a-f0-9]{64}$/;
// Wide technical plausibility limits only. These are not diagnostic cut-offs,
// alarm thresholds, treatment targets, or definitions of patient deterioration.
const MC_MED_MEASURES = Object.freeze({
  HR: Object.freeze({ code: "heart_rate", label: "Heart rate", family: "vital_sign", sourceUnit: "beats/min", unit: "beats/min", min: 1, max: 350 }),
  RR: Object.freeze({ code: "respiratory_rate", label: "Respiratory rate", family: "vital_sign", sourceUnit: "breaths/min", unit: "breaths/min", min: 1, max: 150 }),
  SpO2: Object.freeze({ code: "oxygen_saturation", label: "Peripheral oxygen saturation", family: "vital_sign", sourceUnit: "%", unit: "%", min: 0, max: 100 }),
  SBP: Object.freeze({ code: "systolic_blood_pressure", label: "Systolic blood pressure", family: "vital_sign", sourceUnit: "mmHg", unit: "mmHg", min: 1, max: 450 }),
  DBP: Object.freeze({ code: "diastolic_blood_pressure", label: "Diastolic blood pressure", family: "vital_sign", sourceUnit: "mmHg", unit: "mmHg", min: 1, max: 350 }),
  MAP: Object.freeze({ code: "mean_arterial_pressure", label: "Mean arterial pressure", family: "vital_sign", sourceUnit: "mmHg", unit: "mmHg", min: 1, max: 350 }),
  Temp: Object.freeze({ code: "body_temperature", label: "Body temperature", family: "vital_sign", sourceUnit: "degF", unit: "degC", min: 25, max: 45, convert: value => (value - 32) * 5 / 9 }),
  Perf: Object.freeze({ code: "perfusion_index", label: "Perfusion index", family: "waveform_derived", sourceUnit: "source_native", unit: "source_native", min: 0, max: Number.POSITIVE_INFINITY }),
  "1min_HRV": Object.freeze({ code: "heart_rate_variability_1min", label: "Heart-rate variability over one minute", family: "waveform_derived", sourceUnit: "source_native", unit: "source_native", min: 0, max: Number.POSITIVE_INFINITY }),
  "5min_HRV": Object.freeze({ code: "heart_rate_variability_5min", label: "Heart-rate variability over five minutes", family: "waveform_derived", sourceUnit: "source_native", unit: "source_native", min: 0, max: Number.POSITIVE_INFINITY }),
  LPM_O2: Object.freeze({ code: "supplemental_oxygen_flow", label: "Supplemental oxygen flow", family: "support_context", sourceUnit: "L/min", unit: "L/min", min: 0, max: 100 }),
  Pain: Object.freeze({ code: "pain_score", label: "Patient-reported pain score", family: "patient_reported", sourceUnit: "0-10", unit: "0-10", min: 0, max: 10 })
});

function requireOpaqueRef(value, label) {
  if (typeof value !== "string" || !OPAQUE_REF.test(value)) throw new TypeError(`${label} must be a namespaced opaque reference`);
  return value;
}

export function isStrictIsoTimestamp(value) {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText, fraction = "", zone, , offsetHourText, offsetMinuteText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText);
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  if (zone !== "Z" && (Number(offsetHourText) > 23 || Number(offsetMinuteText) > 59)) return false;
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  calendar.setUTCHours(hour, minute, second, Number((fraction + "000").slice(0, 3)));
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 ||
      calendar.getUTCDate() !== day || calendar.getUTCHours() !== hour ||
      calendar.getUTCMinutes() !== minute || calendar.getUTCSeconds() !== second) return false;
  return Number.isFinite(Date.parse(value));
}

function requireTimestamp(value, label) {
  if (!isStrictIsoTimestamp(value)) {
    throw new TypeError(`${label} must be a valid ISO-8601 timestamp with an explicit timezone`);
  }
  return new Date(value).toISOString();
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Anti-corruption adapter for MC-MED v1 numerics.csv rows.
 * The raw CSN is used only for an in-memory join check and is never returned.
 * The caller must supply institution/dataset-scoped opaque references and a
 * patient-level HMAC partition key; this function does not generate identity.
 */
export function normalizeMcMedNumericRow(row, context) {
  if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("MC-MED row must be an object");
  if (!context || typeof context !== "object") throw new TypeError("Ingestion context is required");
  const datasetRef = requireOpaqueRef(context.datasetRef ?? "dataset:mc-med-v1", "datasetRef");
  const visitRef = requireOpaqueRef(context.visitRef, "visitRef");
  const facilityRef = requireOpaqueRef(context.facilityRef, "facilityRef");
  const ingestBatchRef = requireOpaqueRef(context.ingestBatchRef, "ingestBatchRef");
  const sourceManifestRef = requireOpaqueRef(context.sourceManifestRef, "sourceManifestRef");
  if (typeof context.sourceVisitId !== "string" && typeof context.sourceVisitId !== "number") throw new TypeError("sourceVisitId is required for the transient MC-MED row join");
  if (String(row.CSN) !== String(context.sourceVisitId)) throw new Error("MC-MED visit join mismatch");
  if (typeof context.patientPartitionKey !== "string" || !HMAC_PATIENT_KEY.test(context.patientPartitionKey)) throw new TypeError("patientPartitionKey must be an HMAC-SHA256 partition key");
  if (!Number.isSafeInteger(context.rowNumber) || context.rowNumber < 1) throw new TypeError("rowNumber must be a positive safe integer");

  const definition = MC_MED_MEASURES[row.Measure];
  if (!definition) throw new TypeError(`Unsupported MC-MED measure: ${String(row.Measure)}`);
  if (row.Source !== "Monitor" && row.Source !== "Chart") throw new TypeError("MC-MED Source must be Monitor or Chart");
  if ((typeof row.Value !== "number" && typeof row.Value !== "string") || (typeof row.Value === "string" && row.Value.trim() === "")) throw new TypeError("MC-MED Value must be a non-empty number");
  const sourceValue = Number(row.Value);
  if (!Number.isFinite(sourceValue)) throw new TypeError("MC-MED Value must be finite");
  const value = definition.convert ? definition.convert(sourceValue) : sourceValue;
  if (!Number.isFinite(value) || value < definition.min || value > definition.max) throw new RangeError(`MC-MED ${row.Measure} value is outside technical plausibility bounds`);
  const observedAt = requireTimestamp(row.Time, "MC-MED Time");
  const sourceRowDigest = sha256([String(context.rowNumber), String(row.CSN), String(row.Source), String(row.Measure), String(row.Value), String(row.Time)].join("\u001f"));

  return Object.freeze({
    schemaVersion: PHYSIOLOGIC_OBSERVATION_SCHEMA,
    datasetRef, visitRef, facilityRef,
    patientPartitionKey: context.patientPartitionKey,
    ingestBatchRef, observedAt,
    measurement: Object.freeze({
      code: definition.code, label: definition.label, family: definition.family,
      value, unit: definition.unit, sourceValue, sourceUnit: definition.sourceUnit,
      temporalSemantics: "dataset_timestamp; values sampled more frequently than once per minute may be averaged over the preceding 60 seconds"
    }),
    source: Object.freeze({ system: "mc-med", file: "numerics.csv", kind: row.Source, sourceRowRef: `row:${sourceRowDigest}`, sourceManifestRef })
  });
}

export function listMcMedNumericMeasureCodes() {
  return Object.freeze(Object.entries(MC_MED_MEASURES).map(([sourceCode, definition]) => Object.freeze({
    sourceCode, code: definition.code, family: definition.family,
    sourceUnit: definition.sourceUnit, canonicalUnit: definition.unit
  })));
}
