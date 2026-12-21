const sum = values => values.reduce((total, value) => total + Number(value || 0), 0);
const latestPeriod = rows => rows.reduce((latest, row) => !latest || row.period_end > latest ? row.period_end : latest, null);

export function buildPisetOverview(observations = []) {
  const latest = latestPeriod(observations);
  const current = observations.filter(row => row.period_end === latest);
  const byMeasure = new Map();
  for (const row of current) {
    const entry = byMeasure.get(row.measure_code) || { measure_code: row.measure_code, value: 0, unit_code: row.unit_code, rows: 0 };
    entry.value += Number(row.value); entry.rows += 1; byMeasure.set(row.measure_code, entry);
  }
  const measureTotals = Object.fromEntries([...byMeasure.entries()].map(([code, value]) => [code, value]));
  const populationRows = current.filter(row => row.measure_code === "population");
  const populationByGeo = new Map(populationRows.map(row => [row.geo_code, Number(row.value)]));
  const caseRows = current.filter(row => row.measure_code === "disease_cases");
  const diseaseRates = caseRows.map(row => ({
    geography_code: row.geo_code, geography_label: row.geo_label,
    condition_code: row.dimension_value, cases: Number(row.value),
    population: populationByGeo.get(row.geo_code) ?? null,
    rate_per_100000: populationByGeo.has(row.geo_code) && populationByGeo.get(row.geo_code) > 0
      ? Number((Number(row.value) / populationByGeo.get(row.geo_code) * 100000).toFixed(2)) : null,
    period_end: row.period_end, case_definition_ref: row.case_definition_ref || null
  }));
  const geography = [...new Set(current.map(row => row.geo_code))].map(code => {
    const rows = current.filter(row => row.geo_code === code);
    const pop = populationByGeo.get(code) ?? null;
    const cases = sum(rows.filter(row => row.measure_code === "disease_cases").map(row => row.value));
    return { geography_code: code, geography_label: rows[0]?.geo_label || code, population: pop,
      cases, case_rate_per_100000: pop > 0 ? Number((cases / pop * 100000).toFixed(2)) : null,
      capacity_beds: sum(rows.filter(row => row.measure_code === "available_beds").map(row => row.value)),
      cost_mxn: sum(rows.filter(row => row.measure_code === "cost_mxn").map(row => row.value)) };
  });
  return {
    as_of: latest, data_state: observations.length ? "available" : "empty",
    source_rows: observations.length, latest_period_rows: current.length,
    totals: { population: measureTotals.population?.value ?? null,
      disease_cases: measureTotals.disease_cases?.value ?? null,
      disease_deaths: measureTotals.disease_deaths?.value ?? null,
      available_beds: measureTotals.available_beds?.value ?? null,
      cost_mxn: measureTotals.cost_mxn?.value ?? null },
    measure_totals: measureTotals, disease_rates: diseaseRates, geography
  };
}

export function buildPisetCandidateAlerts(observations = []) {
  const overview = buildPisetOverview(observations);
  const alerts = [];
  if (!observations.length) return alerts;
  const currentPeriod = overview.as_of;
  const currentCases = observations.filter(row => row.period_end === currentPeriod && row.measure_code === "disease_cases");
  for (const row of currentCases) {
    const hasDenominator = observations.some(item => item.period_end === currentPeriod &&
      item.geo_code === row.geo_code && item.measure_code === "population" && Number(item.value) > 0);
    if (!hasDenominator) alerts.push({
      alert_code: "EPI_DENOMINATOR_MISSING", severity: "medium", status: "candidate",
      title: "Cohorte sin denominador poblacional compatible",
      summary: "El conteo no se publicará como tasa ni foco territorial hasta incorporar un denominador válido.",
      geography_code: row.geo_code, geography_label: row.geo_label, measure_code: row.measure_code,
      as_of: currentPeriod, evidence: { count: Number(row.value), unit: row.unit_code },
      limitations: ["No permite estimar incidencia o prevalencia", "Requiere revisión epidemiológica"]
    });
  }
  for (const row of currentCases) {
    const history = observations.filter(item => item.geo_code === row.geo_code &&
      item.measure_code === "disease_cases" && item.dimension_value === row.dimension_value &&
      item.period_end < currentPeriod).sort((a,b) => a.period_end.localeCompare(b.period_end));
    if (history.length < 6) continue;
    const historicalValues = history.slice(-12).map(item => Number(item.value));
    const mean = sum(historicalValues) / historicalValues.length;
    const variance = sum(historicalValues.map(value => (value - mean) ** 2)) / historicalValues.length;
    const sd = Math.sqrt(variance);
    if (Number(row.value) >= mean + 2 * sd && Number(row.value) >= 5) alerts.push({
      alert_code: "EPI_TEMPORAL_INCREASE_CANDIDATE", severity: "high", status: "candidate",
      title: "Aumento temporal que requiere validación",
      summary: "El conteo agregado supera la línea descriptiva histórica. No constituye declaración de brote ni evidencia causal.",
      geography_code: row.geo_code, geography_label: row.geo_label, measure_code: row.measure_code,
      as_of: currentPeriod, evidence: { current_count: Number(row.value), historical_mean: Number(mean.toFixed(2)),
        historical_sd: Number(sd.toFixed(2)), observations: historicalValues.length, case_definition_ref: row.case_definition_ref || null },
      limitations: ["Regla descriptiva sin ajuste estacional", "Revisar cobertura y cambios de notificación",
        "Confirmar denominador, definición de caso y calidad de datos"]
    });
  }
  return alerts;
}

export function normalizeObservation(row, batch) {
  return { ...row, source_code: batch.source_code, dataset_code: batch.dataset_code,
    period_start: batch.period_start, period_end: batch.period_end, geography_level: batch.geography_level };
}
