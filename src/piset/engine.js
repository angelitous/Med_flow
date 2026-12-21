const sum = values => values.reduce((total, value) => total + Number(value || 0), 0);
const CASE_MEASURES = new Set(["incident_cases", "prevalent_cases"]);
const keyOf = row => [row.geography_level || "unknown", row.geo_code].join("|");
const periodOf = row => [row.period_start || "", row.period_end || ""].join("|");
const daysInPeriod = row => {
  const start = Date.parse((row.period_start || "") + "T00:00:00Z");
  const end = Date.parse((row.period_end || "") + "T00:00:00Z");
  return Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? Math.round((end - start) / 86400000) + 1 : null;
};
function selectLatestPeriod(observations) {
  const rows = [...observations].sort((a,b) =>
    (a.period_end || "").localeCompare(b.period_end || "") ||
    (a.period_start || "").localeCompare(b.period_start || ""));
  const row = rows[rows.length - 1];
  return row ? { period_start:row.period_start || null, period_end:row.period_end || null } : null;
}

export function buildPisetOverview(observations = []) {
  const latest = selectLatestPeriod(observations);
  const current = latest ? observations.filter(row =>
    (row.period_start || null) === latest.period_start &&
    (row.period_end || null) === latest.period_end) : [];
  const levels = [...new Set(current.map(row => row.geography_level || "unknown"))];
  const aggregationState = levels.length > 1 ? "mixed_geography_levels" : current.length ? "single_geography_level" : "empty";
  const canAggregateAcrossGeography = levels.length === 1;

  const populationRowsByGeo = new Map();
  for (const row of current) {
    if (row.measure_code === "population" && row.dimension_code === "none" &&
        row.dimension_value === "all" && row.unit_code === "person") {
      const key=keyOf(row);
      const candidates=populationRowsByGeo.get(key)||[];
      candidates.push(row);
      populationRowsByGeo.set(key,candidates);
    }
  }
  const populationByGeo = new Map([...populationRowsByGeo.entries()]
    .filter(([,rows])=>rows.length===1).map(([key,rows])=>[key,Number(rows[0].value)]));
  const hasAmbiguousPopulation = [...populationRowsByGeo.values()].some(rows=>rows.length>1);

  const diseaseRates = current.filter(row => CASE_MEASURES.has(row.measure_code)).map(row => {
    const population = populationByGeo.get(keyOf(row)) ?? null;
    return {
      geography_code:row.geo_code, geography_label:row.geo_label,
      geography_level:row.geography_level || "unknown",
      condition_code:row.dimension_value, measure_code:row.measure_code,
      count:Number(row.value), population,
      rate_per_100000:population !== null && population > 0
        ? Number((Number(row.value) / population * 100000).toFixed(2)) : null,
      denominator_status:populationByGeo.has(keyOf(row))?"unique":(populationRowsByGeo.get(keyOf(row))||[]).length>1?"ambiguous":"missing",
      rate_semantics:row.measure_code === "incident_cases" ? "incidence_count_per_100000" : "period_prevalence_count_per_100000",
      period_start:row.period_start || null, period_end:row.period_end || null,
      case_definition_ref:row.case_definition_ref || null
    };
  });

  const geographyKeys = [...new Set(current.map(keyOf))];
  const geography = geographyKeys.map(key => {
    const rows = current.filter(row => keyOf(row) === key);
    const population = populationByGeo.get(key) ?? null;
    const incidentRows = rows.filter(row => row.measure_code === "incident_cases");
    const prevalentRows = rows.filter(row => row.measure_code === "prevalent_cases");
    const distinctIncidentConditions = new Set(incidentRows.map(row => row.dimension_value));
    const distinctPrevalentConditions = new Set(prevalentRows.map(row => row.dimension_value));
    return {
      geography_code:rows[0]?.geo_code,
      geography_label:rows[0]?.geo_label || rows[0]?.geo_code,
      geography_level:rows[0]?.geography_level || "unknown",
      population,
      incident_cohort_memberships:sum(incidentRows.map(row => row.value)),
      prevalent_cohort_memberships:sum(prevalentRows.map(row => row.value)),
      distinct_incident_conditions:distinctIncidentConditions.size,
      distinct_prevalent_conditions:distinctPrevalentConditions.size,
      cohort_sums_are_unique_people:false,
      capacity_beds:sum(rows.filter(row => row.measure_code === "available_beds").map(row => row.value)),
      staff_fte:sum(rows.filter(row => row.measure_code === "staff_fte").map(row => row.value)),
      cost_mxn:sum(rows.filter(row => row.measure_code === "cost_mxn").map(row => row.value)),
      budget_mxn:sum(rows.filter(row => row.measure_code === "budget_mxn").map(row => row.value)),
      expenditure_mxn:sum(rows.filter(row => row.measure_code === "expenditure_mxn").map(row => row.value))
    };
  });

  const measureCodes = ["population","available_beds","staff_fte","equipment_units","cost_mxn",
    "budget_mxn","expenditure_mxn","tariff_mxn","compensation_mxn","stock_units",
    "dispensed_units","prescribed_units","accessible_population","population_travel_time_gt_30m"];
  const measureTotals = {};
  if (canAggregateAcrossGeography) {
    for (const code of measureCodes) {
      const rows = current.filter(row => row.measure_code === code &&
        (code !== "population" || (row.dimension_code === "none" && row.dimension_value === "all")));
      if (rows.length && !(code === "population" && hasAmbiguousPopulation)) measureTotals[code] = {
        measure_code:code, value:sum(rows.map(row => row.value)),
        unit_code:rows[0].unit_code, rows:rows.length,
        geography_level:levels[0]
      };
    }
    for (const code of ["incident_cases","prevalent_cases","disease_deaths"]) {
      const rows = current.filter(row => row.measure_code === code);
      const conditions = new Set(rows.map(row => row.dimension_value));
      if (rows.length && conditions.size === 1) {
        measureTotals[code] = {measure_code:code,value:sum(rows.map(row=>row.value)),
          unit_code:rows[0].unit_code,rows:rows.length,condition_code:[...conditions][0],geography_level:levels[0]};
      }
    }
  }

  return {
    as_of:latest?.period_end || null,
    period_start:latest?.period_start || null,
    period_end:latest?.period_end || null,
    data_state:observations.length ? "available" : "empty",
    aggregation_state:aggregationState,
    geography_levels:levels,
    source_rows:observations.length,
    latest_period_rows:current.length,
    totals:{
      population:measureTotals.population?.value ?? null,
      incident_cases:measureTotals.incident_cases?.value ?? null,
      prevalent_cases:measureTotals.prevalent_cases?.value ?? null,
      disease_deaths:measureTotals.disease_deaths?.value ?? null,
      available_beds:measureTotals.available_beds?.value ?? null,
      staff_fte:measureTotals.staff_fte?.value ?? null,
      cost_mxn:measureTotals.cost_mxn?.value ?? null,
      budget_mxn:measureTotals.budget_mxn?.value ?? null,
      expenditure_mxn:measureTotals.expenditure_mxn?.value ?? null,
      tariff_mxn:measureTotals.tariff_mxn?.value ?? null,
      compensation_mxn:measureTotals.compensation_mxn?.value ?? null
    },
    measure_totals:measureTotals,
    data_quality_flags:hasAmbiguousPopulation?["POPULATION_DENOMINATOR_DUPLICATE_OR_CONFLICTING"]:[],
    disease_rates:diseaseRates,
    geography
  };
}

export function buildPisetCandidateAlerts(observations = []) {
  const overview = buildPisetOverview(observations);
  const alerts = [];
  if (!observations.length) return alerts;
  const currentRows = observations.filter(row =>
    (row.period_start || null) === overview.period_start &&
    (row.period_end || null) === overview.period_end);
  const currentDisease = currentRows.filter(row => CASE_MEASURES.has(row.measure_code));

  for (const row of currentDisease) {
    const denominators = observations.filter(item =>
      (item.period_start || null) === overview.period_start &&
      (item.period_end || null) === overview.period_end &&
      keyOf(item) === keyOf(row) &&
      item.measure_code === "population" &&
      item.dimension_code === "none" &&
      item.dimension_value === "all" &&
      item.unit_code === "person" &&
      Number(item.value) > 0
    );
    if (denominators.length !== 1) alerts.push({
      alert_code:denominators.length>1?"EPI_DENOMINATOR_AMBIGUOUS":"EPI_DENOMINATOR_MISSING",severity:"medium",status:"candidate",
      title:denominators.length>1?"Denominador poblacional duplicado o conflictivo":"Cohorte sin denominador poblacional compatible",
      summary:denominators.length>1?"Hay más de un denominador para la misma unidad geográfica y periodo. El sistema no elegirá uno automáticamente.":"El conteo no se publicará como tasa ni foco territorial hasta incorporar un denominador único del mismo nivel geográfico y periodo.",
      geography_code:row.geo_code,geography_label:row.geo_label,geography_level:row.geography_level || "unknown",
      measure_code:row.measure_code,as_of:overview.period_end,
      evidence:{count:Number(row.value),unit:row.unit_code,denominator_rows:denominators.length,case_definition_ref:row.case_definition_ref || null},
      limitations:["No permite estimar incidencia o prevalencia","La compatibilidad del universo requiere revisión epidemiológica"]
    });
  }

  for (const row of currentDisease.filter(item => item.measure_code === "incident_cases")) {
    const currentDuration = daysInPeriod(row);
    const history = observations.filter(item =>
      item.measure_code === "incident_cases" &&
      item.geography_level === row.geography_level &&
      item.geo_code === row.geo_code &&
      item.dimension_value === row.dimension_value &&
      item.case_definition_ref === row.case_definition_ref &&
      item.source_code === row.source_code &&
      item.period_end < row.period_end &&
      currentDuration !== null &&
      daysInPeriod(item) !== null &&
      Math.abs(daysInPeriod(item) - currentDuration) <= 3
    ).sort((a,b) => (a.period_end || "").localeCompare(b.period_end || ""));
    if (history.length < 6) continue;
    const values = history.slice(-12).map(item => Number(item.value));
    const mean = sum(values) / values.length;
    const variance = sum(values.map(value => (value - mean) ** 2)) / values.length;
    const sd = Math.sqrt(variance);
    if (Number(row.value) >= mean + 2 * sd && Number(row.value) >= 5) alerts.push({
      alert_code:"EPI_TEMPORAL_INCREASE_CANDIDATE",severity:"high",status:"candidate",
      title:"Aumento temporal que requiere validación",
      summary:"El conteo agregado supera la línea histórica descriptiva de la misma fuente, geografía, definición y duración de periodo. No constituye declaración de brote ni evidencia causal.",
      geography_code:row.geo_code,geography_label:row.geo_label,geography_level:row.geography_level || "unknown",
      measure_code:row.measure_code,as_of:row.period_end,
      evidence:{current_count:Number(row.value),historical_mean:Number(mean.toFixed(2)),
        historical_sd:Number(sd.toFixed(2)),observations:values.length,
        case_definition_ref:row.case_definition_ref || null,source_code:row.source_code},
      limitations:["Regla descriptiva sin ajuste estacional","Revisar cobertura y cambios de notificación",
        "Confirmar denominador, definición de caso y calidad de datos"]
    });
  }

  const currentGeoKeys = [...new Set(currentRows.map(keyOf))];
  for (const key of currentGeoKeys) {
    const rows=currentRows.filter(row=>keyOf(row)===key);
    const budget=rows.filter(row=>row.measure_code==="budget_mxn").reduce((total,row)=>total+Number(row.value),0);
    const expenditure=rows.filter(row=>row.measure_code==="expenditure_mxn").reduce((total,row)=>total+Number(row.value),0);
    if(budget>0 && expenditure>budget){
      const first=rows[0];
      alerts.push({alert_code:"ECON_EXPENDITURE_ABOVE_BUDGET_CANDIDATE",severity:"high",status:"candidate",
        title:"Gasto reportado superior al presupuesto importado",
        summary:"El importe agregado de gasto supera el presupuesto importado para el mismo ámbito y periodo. Verificar base contable, modificaciones presupuestarias, compromisos y alcance antes de concluir desviación.",
        geography_code:first.geo_code,geography_label:first.geo_label,geography_level:first.geography_level || "unknown",
        measure_code:"expenditure_mxn",as_of:overview.period_end,
        evidence:{budget_mxn:budget,expenditure_mxn:expenditure,variance_mxn:expenditure-budget},
        limitations:["No constituye hallazgo de fraude o desperdicio","Requiere conciliación con Finanzas y base contable"]
      });
    }
  }

  for(const row of currentRows.filter(item=>item.measure_code==="population_travel_time_gt_30m" && Number(item.value)>0)){
    alerts.push({alert_code:"GEO_MODELED_ACCESS_GAP_CANDIDATE",severity:"medium",status:"candidate",
      title:"Población con acceso modelado superior a 30 minutos",
      summary:"El conjunto importado reporta población por encima del umbral de viaje. Confirmar red, modo de transporte, capacidad funcional y población de referencia.",
      geography_code:row.geo_code,geography_label:row.geo_label,geography_level:row.geography_level || "unknown",
      measure_code:row.measure_code,as_of:overview.period_end,
      evidence:{population:Number(row.value),unit:row.unit_code},
      limitations:["Es un resultado modelado, no un tiempo de viaje observado","Requiere validar rutas, velocidad, barreras y oferta de servicios"]
    });
  }
  return alerts;
}

export function normalizeObservation(row,batch){
  return {...row,source_code:batch.source_code,dataset_code:batch.dataset_code,
    period_start:batch.period_start,period_end:batch.period_end,geography_level:batch.geography_level};
}
