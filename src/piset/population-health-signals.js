const DEFAULT_MINIMUM_HISTORY_PERIODS = 8;
const DEFAULT_MINIMUM_CELL_COUNT = 5;
const DEFAULT_ROBUST_SCORE_THRESHOLD = 3.5;
const CASE_MEASURES = new Set(["incident_cases", "incidence_rate_per_100k"]);
const isoDate = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const periodKey = row => [row.period_start, row.period_end].join("|");
const durationDays = row => {
  if (!isoDate(row.period_start) || !isoDate(row.period_end)) return null;
  const start = Date.parse(row.period_start + "T00:00:00Z");
  const end = Date.parse(row.period_end + "T00:00:00Z");
  return end >= start ? Math.round((end - start) / 86400000) + 1 : null;
};
const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const seriesKey = row => [
  row.source_code || "unknown",
  row.dataset_code || "unknown",
  row.source_version || "unknown",
  row.denominator_source_code || "unknown",
  row.geography_level || "unknown",
  row.geo_code,
  row.measure_code,
  row.dimension_code || "none",
  row.dimension_value || "all",
  row.unit_code || "unknown",
  row.case_definition_ref || "",
  row.case_definition_version || "unversioned",
  row.denominator_source_version || "unversioned",
  row.evidence_policy_version || "unversioned"
].join("|");

function validateOptions(options) {
  const minimumHistoryPeriods = options.minimumHistoryPeriods ?? DEFAULT_MINIMUM_HISTORY_PERIODS;
  const minimumCellCount = options.minimumCellCount ?? DEFAULT_MINIMUM_CELL_COUNT;
  const robustScoreThreshold = options.robustScoreThreshold ?? DEFAULT_ROBUST_SCORE_THRESHOLD;
  if (!Number.isInteger(minimumHistoryPeriods) || minimumHistoryPeriods < 6 || minimumHistoryPeriods > 60) {
    throw new TypeError("minimumHistoryPeriods must be an integer between 6 and 60");
  }
  if (!Number.isInteger(minimumCellCount) || minimumCellCount < 5 || minimumCellCount > 1000) {
    throw new TypeError("minimumCellCount must be an integer between 5 and 1000");
  }
  if (typeof robustScoreThreshold !== "number" || !Number.isFinite(robustScoreThreshold) ||
      robustScoreThreshold < 2 || robustScoreThreshold > 10) {
    throw new TypeError("robustScoreThreshold must be between 2 and 10");
  }
  return { minimumHistoryPeriods, minimumCellCount, robustScoreThreshold };
}

/**
 * Creates review-only population signals from aggregate incidence counts.
 * It deliberately does not estimate outbreak probability, causal effects or
 * clinical risk. Series are never pooled across source, geography, definition
 * or period duration.
 */
export function buildPopulationHealthSignals(observations = [], options = {}) {
  if (!Array.isArray(observations)) throw new TypeError("observations must be an array");
  if (observations.length > 50000) throw new RangeError("population signal input exceeds 50000 observations");
  const config = validateOptions(options);
  const groups = new Map();

  for (const row of observations) {
    if (!row || typeof row !== "object" || !CASE_MEASURES.has(row.measure_code)) continue;
    if (typeof row.geo_code !== "string" || !row.geo_code.trim() ||
        typeof row.source_code !== "string" || !row.source_code.trim() ||
        !isoDate(row.period_start) || !isoDate(row.period_end)) continue;

    if (row.measure_code === "incident_cases") {
      if (!Number.isSafeInteger(row.value) || row.value < config.minimumCellCount) continue;
    } else {
      if (!Number.isFinite(row.value) || row.value < 0 ||
          row.unit_code !== "cases_per_100k" ||
          !Number.isSafeInteger(row.numerator_count) || row.numerator_count < config.minimumCellCount ||
          !Number.isSafeInteger(row.denominator_value) || row.denominator_value <= 0 ||
          typeof row.case_definition_version !== "string" || !row.case_definition_version.trim() ||
          typeof row.denominator_source_code !== "string" || !row.denominator_source_code.trim() ||
          typeof row.denominator_source_version !== "string" || !row.denominator_source_version.trim() ||
          typeof row.evidence_policy_version !== "string" || !row.evidence_policy_version.trim()) continue;
      const expectedRate = (row.numerator_count / row.denominator_value) * 100000;
      if (Math.abs(row.value - expectedRate) > 0.000001) continue;
    }

    const duration = durationDays(row);
    if (duration === null) continue;
    const key = seriesKey(row);
    const series = groups.get(key) ?? [];
    series.push({ ...row, _duration: duration });
    groups.set(key, series);
  }

  const alerts = [];
  for (const series of groups.values()) {
    const byPeriod = new Map();
    for (const row of series) {
      const key = periodKey(row);
      const rows = byPeriod.get(key) ?? [];
      rows.push(row);
      byPeriod.set(key, rows);
    }
    // A duplicate period is ambiguous; do not choose or sum a numerator.
    if ([...byPeriod.values()].some(rows => rows.length !== 1)) continue;
    const ordered = [...byPeriod.values()].map(rows => rows[0])
      .sort((a, b) => a.period_end.localeCompare(b.period_end));
    const current = ordered.at(-1);
    if (!current) continue;
    const history = ordered.slice(0, -1).filter(row =>
      row.period_end < current.period_end &&
      Math.abs(row._duration - current._duration) <= 3
    ).slice(-12);
    if (history.length < config.minimumHistoryPeriods) continue;

    const values = history.map(row => row.value);
    const center = median(values);
    const deviations = values.map(value => Math.abs(value - center));
    const mad = median(deviations);
    const scale = 1.4826 * mad;
    const robustScore = scale > 0 ? (current.value - center) / scale : null;
    const exceedsZeroVarianceFloor = scale === 0 &&
      (current.measure_code === "incidence_rate_per_100k"
        ? current.value >= Math.max(center + 0.1, center * 2)
        : current.value >= Math.max(center + config.minimumCellCount, center * 2));
    const candidate = scale > 0
      ? robustScore >= config.robustScoreThreshold
      : exceedsZeroVarianceFloor;
    if (!candidate) continue;

    const isRate = current.measure_code === "incidence_rate_per_100k";
    alerts.push({
      alert_code: isRate
        ? "POP_TEMPORAL_INCIDENCE_RATE_ANOMALY_CANDIDATE"
        : "POP_TEMPORAL_COUNT_ANOMALY_CANDIDATE",
      severity: scale > 0 && robustScore >= config.robustScoreThreshold * 1.5 ? "high" : "medium",
      status: "candidate",
      title: "Cambio temporal agregado que requiere revisión epidemiológica",
      summary: isRate
        ? "La tasa de incidencia por 100,000 habitantes supera un umbral robusto descriptivo de su propia serie histórica comparable. Es una señal para revisión, no una declaración de brote, diagnóstico ni inferencia causal."
        : "El conteo de incidencia supera un umbral robusto descriptivo de su propia serie histórica comparable. Es una señal para revisión, no una declaración de brote, diagnóstico ni inferencia causal.",
      geography_code: current.geo_code,
      geography_label: current.geo_label || current.geo_code,
      geography_level: current.geography_level || "unknown",
      measure_code: current.measure_code,
      as_of: current.period_end,
      evidence: {
        algorithm_version: "median_mad_screen_v2_count_rate",
        robust_score_threshold: config.robustScoreThreshold,
        minimum_history_periods: config.minimumHistoryPeriods,
        minimum_cell_count: config.minimumCellCount,
        source_code: current.source_code,
        dataset_code: current.dataset_code || "unknown",
        source_version: current.source_version || "unknown",
        denominator_source_code: current.denominator_source_code || null,
        dimension_code: current.dimension_code || "none",
        dimension_value: current.dimension_value || "all",
        unit_code: current.unit_code || "unknown",
        geography_level: current.geography_level || "unknown",
        period_start: current.period_start,
        period_end: current.period_end,
        ...(isRate
          ? { current_rate_per_100k: current.value, numerator_count: current.numerator_count, denominator_value: current.denominator_value, denominator_source_version: current.denominator_source_version, evidence_policy_version: current.evidence_policy_version }
          : { current_count: current.value }),
        historical_median: Number(center.toFixed(6)),
        historical_mad: Number(mad.toFixed(6)),
        robust_score: robustScore === null ? null : Number(robustScore.toFixed(3)),
        baseline_periods: history.length,
        case_definition_ref: current.case_definition_ref || null,
        case_definition_version: current.case_definition_version || null,
        denominator_source_version: current.denominator_source_version || null,
        evidence_policy_version: current.evidence_policy_version || null
      },
      limitations: [
        "Regla de cribado descriptivo; no estima probabilidad de brote ni causalidad",
        "La tasa ajusta el conteo por el denominador poblacional declarado, pero no corrige estacionalidad, rezago de notificación ni cambios de cobertura",
        "Verificar definición de caso, denominador, completitud, rezago y duplicados antes de interpretar",
        "La señal requiere revisión por epidemiología y decisión institucional independiente"
      ]
    });
  }
  return alerts;
}
