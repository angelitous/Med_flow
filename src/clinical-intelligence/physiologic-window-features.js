import { isStrictIsoTimestamp, PHYSIOLOGIC_OBSERVATION_SCHEMA } from "./physiologic-monitoring-contract.js";

function parseWindowTimestamp(value, label) {
  if (!isStrictIsoTimestamp(value)) throw new TypeError(`${label} must be a valid ISO-8601 timestamp with an explicit timezone`);
  return Date.parse(value);
}
function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function slopePerHour(points) {
  if (points.length < 2) return null;
  const origin = points[0].time;
  const xs = points.map(point => (point.time - origin) / 3_600_000);
  const meanX = xs.reduce((sum, value) => sum + value, 0) / xs.length;
  const meanY = points.reduce((sum, point) => sum + point.value, 0) / points.length;
  let numerator = 0;
  let denominator = 0;
  for (let index = 0; index < points.length; index += 1) {
    numerator += (xs[index] - meanX) * (points[index].value - meanY);
    denominator += (xs[index] - meanX) ** 2;
  }
  return denominator === 0 ? null : numerator / denominator;
}

/** Descriptive source-separated features for [windowStart, windowEnd); no alerts or diagnosis. */
export function aggregatePhysiologicWindow(observations, { windowStart, windowEnd } = {}) {
  if (!Array.isArray(observations)) throw new TypeError("observations must be an array");
  const start = parseWindowTimestamp(windowStart, "windowStart");
  const end = parseWindowTimestamp(windowEnd, "windowEnd");
  if (end <= start) throw new RangeError("windowEnd must be later than windowStart");
  const groups = new Map();
  let scope = null;
  for (const observation of observations) {
    if (!observation || observation.schemaVersion !== PHYSIOLOGIC_OBSERVATION_SCHEMA) throw new TypeError("Unsupported physiologic observation schema");
    const candidateScope = {
      datasetRef: observation.datasetRef,
      facilityRef: observation.facilityRef,
      visitRef: observation.visitRef,
      patientPartitionKey: observation.patientPartitionKey
    };
    if (Object.values(candidateScope).some(value => typeof value !== "string" || value.length === 0)) {
      throw new TypeError("Physiologic observation is missing required patient/visit/dataset scope");
    }
    if (scope === null) scope = candidateScope;
    else if (Object.keys(scope).some(key => scope[key] !== candidateScope[key])) {
      throw new Error("Physiologic window cannot mix patient, visit, facility or dataset scopes");
    }
    const timestamp = parseWindowTimestamp(observation.observedAt, "observation.observedAt");
    if (timestamp < start || timestamp >= end) continue;
    const measure = observation.measurement;
    const sourceKind = observation.source?.kind;
    if (!measure || typeof measure.code !== "string" || !Number.isFinite(measure.value) || (sourceKind !== "Monitor" && sourceKind !== "Chart")) throw new TypeError("Observation is missing a valid measurement or source kind");
    const key = `${measure.code}|${sourceKind}`;
    if (!groups.has(key)) groups.set(key, { measureCode: measure.code, sourceKind, timestamps: new Map(), exactDuplicateCount: 0 });
    const group = groups.get(key);
    if (!group.timestamps.has(timestamp)) group.timestamps.set(timestamp, new Set());
    const values = group.timestamps.get(timestamp);
    if (values.has(measure.value)) group.exactDuplicateCount += 1;
    values.add(measure.value);
  }
  const summaries = [];
  for (const group of groups.values()) {
    const conflictingTimestampCount = [...group.timestamps.values()].filter(values => values.size > 1).length;
    const points = [];
    for (const [time, values] of group.timestamps.entries()) if (values.size === 1) points.push({ time, value: values.values().next().value });
    points.sort((left, right) => left.time - right.time);
    const values = points.map(point => point.value);
    if (!values.length) {
      summaries.push(Object.freeze({ measureCode: group.measureCode, sourceKind: group.sourceKind, observationCount: 0, exactDuplicateCount: group.exactDuplicateCount, conflictingTimestampCount, features: null }));
      continue;
    }
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    summaries.push(Object.freeze({
      measureCode: group.measureCode, sourceKind: group.sourceKind,
      observationCount: values.length, exactDuplicateCount: group.exactDuplicateCount, conflictingTimestampCount,
      firstObservedAt: new Date(points[0].time).toISOString(), lastObservedAt: new Date(points.at(-1).time).toISOString(),
      features: Object.freeze({
        min: Math.min(...values), max: Math.max(...values), mean, median: median(values),
        standardDeviation: Math.sqrt(variance), first: values[0], last: values.at(-1),
        delta: values.at(-1) - values[0], slopePerHour: slopePerHour(points),
        spanSeconds: (points.at(-1).time - points[0].time) / 1000,
        staleAgeAtWindowEndSeconds: (end - points.at(-1).time) / 1000
      })
    }));
  }
  summaries.sort((left, right) => left.measureCode.localeCompare(right.measureCode) || left.sourceKind.localeCompare(right.sourceKind));
  return Object.freeze({
    schemaVersion: "medflow.physiologic-window-features.v1",
    scope: scope ? Object.freeze({ ...scope }) : null,
    windowStart: new Date(start).toISOString(),
    windowEndExclusive: new Date(end).toISOString(),
    groups: Object.freeze(summaries)
  });
}
