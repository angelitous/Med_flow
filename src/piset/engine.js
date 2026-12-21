const sum = values => values.reduce((total, value) => total + Number(value || 0), 0);
const CASE_MEASURES = new Set(["incident_cases", "prevalent_cases"]);
const keyOf = row => [row.geography_level || "unknown", row.geo_code].join("|");
const sourceGeoKey = row => [row.source_code || "unknown",keyOf(row)].join("|");
const periodKey = row => [row.period_start || "", row.period_end || ""].join("|");
const groupKey = row => [row.source_code || "unknown", keyOf(row), row.measure_code,
  row.dimension_code || "none", row.dimension_value || "all", row.case_definition_ref || ""].join("|");
const daysInPeriod = row => {
  const start = Date.parse((row.period_start || "") + "T00:00:00Z");
  const end = Date.parse((row.period_end || "") + "T00:00:00Z");
  return Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? Math.round((end - start) / 86400000) + 1 : null;
};
function latestPeriod(rows) {
  return [...rows].sort((a,b) =>
    (b.period_end || "").localeCompare(a.period_end || "") ||
    (b.period_start || "").localeCompare(a.period_start || ""))[0] || null;
}
function latestRowsForMeasure(rows, measureCode) {
  const selected = rows.filter(row => row.measure_code === measureCode);
  const series = new Map();
  for(const row of selected){
    const key=[row.source_code || "unknown",keyOf(row),row.measure_code,
      row.dimension_code || "none",row.dimension_value || "all",row.case_definition_ref || ""].join("|");
    const group=series.get(key)||[];
    group.push(row);
    series.set(key,group);
  }
  return [...series.values()].flatMap(group=>{
    const latest=latestPeriod(group);
    return latest?group.filter(row=>periodKey(row)===periodKey(latest)):[];
  });
}
function sameSourceAndLevel(rows) {
  return new Set(rows.map(row => row.source_code || "unknown")).size === 1 &&
    new Set(rows.map(row => row.geography_level || "unknown")).size === 1;
}
function samePeriod(rows) {
  return new Set(rows.map(periodKey)).size === 1;
}
function denominatorRows(rows, diseaseRow) {
  return rows.filter(row =>
    row.measure_code === "population" &&
    row.dimension_code === "none" && row.dimension_value === "all" &&
    row.unit_code === "person" &&
    keyOf(row) === keyOf(diseaseRow) &&
    periodKey(row) === periodKey(diseaseRow) &&
    row.source_code === diseaseRow.denominator_source_code &&
    Number(row.value) > 0
  );
}

export function buildPisetOverview(observations = []) {
  const latest = latestPeriod(observations);
  const latestByMeasure = {};
  const measureCodes = ["population","incident_cases","prevalent_cases","disease_deaths",
    "available_beds","staff_fte","equipment_units","cost_mxn","budget_mxn","expenditure_mxn",
    "tariff_mxn","compensation_mxn","stock_units","dispensed_units","prescribed_units",
    "accessible_population","population_travel_time_gt_30m","travel_time_minutes"];
  for (const code of measureCodes) latestByMeasure[code] = latestRowsForMeasure(observations, code);

  const dataQualityFlags = new Set();
  const nonPooledMeasures = new Set();
  const measureTotals = {};
  for (const code of measureCodes) {
    let rows = latestByMeasure[code];
    if (code === "population") rows = rows.filter(row => row.dimension_code === "none" && row.dimension_value === "all");
    if (!rows.length) continue;
    if (!sameSourceAndLevel(rows) || !samePeriod(rows)) {
      dataQualityFlags.add("MIXED_SOURCE_GEOGRAPHY_OR_PERIOD:" + code);
      continue;
    }
    const dimensionKeys=new Set(rows.map(row=>[row.dimension_code||"none",row.dimension_value||"all"].join("|")));
    if(dimensionKeys.size>1 || [...dimensionKeys].some(key=>key!=="none|all")){
      nonPooledMeasures.add(code);
      continue;
    }
    const byGeo = new Map();
    for (const row of rows) {
      const uniqueGeoDimension=[keyOf(row),row.dimension_code||"none",row.dimension_value||"all"].join("|");
      const group = byGeo.get(uniqueGeoDimension) || [];
      group.push(row);
      byGeo.set(uniqueGeoDimension, group);
    }
    const duplicateGeo = [...byGeo.values()].some(group => group.length !== 1);
    if (duplicateGeo) {
      dataQualityFlags.add("DUPLICATE_OR_CONFLICTING_ROWS:" + code);
      continue;
    }
    measureTotals[code] = {
      measure_code:code,
      value:sum(rows.map(row => row.value)),
      unit_code:rows[0].unit_code,
      rows:rows.length,
      geography_level:rows[0].geography_level || "unknown",
      source_code:rows[0].source_code || "unknown",
      period_start:rows[0].period_start || null,
      period_end:rows[0].period_end || null
    };
  }

  const diseaseLatest = [
    ...latestByMeasure.incident_cases,
    ...latestByMeasure.prevalent_cases
  ];
  const numeratorCohortCounts=new Map();
  for(const row of diseaseLatest){
    const key=[row.source_code||"unknown",keyOf(row),row.measure_code,
      row.dimension_code||"none",row.dimension_value||"all",row.case_definition_ref||"",periodKey(row)].join("|");
    numeratorCohortCounts.set(key,(numeratorCohortCounts.get(key)||0)+1);
  }
  const diseaseRates = diseaseLatest.map(row => {
    const numeratorKey=[row.source_code||"unknown",keyOf(row),row.measure_code,
      row.dimension_code||"none",row.dimension_value||"all",row.case_definition_ref||"",periodKey(row)].join("|");
    const duplicateNumerator=numeratorCohortCounts.get(numeratorKey)>1;
    if(duplicateNumerator)dataQualityFlags.add("DUPLICATE_OR_CONFLICTING_DISEASE_NUMERATOR");
    const denominators = denominatorRows(observations, row);
    const population = !duplicateNumerator&&denominators.length === 1 ? Number(denominators[0].value) : null;
    const denominatorStatus = duplicateNumerator?"ambiguous_numerator":
      denominators.length === 1 ? "unique" : denominators.length > 1 ? "ambiguous" : "missing";
    return {
      geography_code:row.geo_code,
      geography_label:row.geo_label,
      geography_level:row.geography_level || "unknown",
      condition_code:row.dimension_value,
      measure_code:row.measure_code,
      count:Number(row.value),
      population,
      rate_per_100000:population !== null
        ? Number((Number(row.value) / population * 100000).toFixed(2)) : null,
      denominator_status:denominatorStatus,
      rate_semantics:row.measure_code === "incident_cases" ? "incidence_count_per_100000" : "period_prevalence_count_per_100000",
      source_code:row.source_code || "unknown",
      denominator_source_code:row.denominator_source_code || null,
      period_start:row.period_start || null,
      period_end:row.period_end || null,
      case_definition_ref:row.case_definition_ref || null
    };
  });

  const latestRows = measureCodes.flatMap(code => latestByMeasure[code]);
  const geographyKeys = [...new Set(latestRows.map(sourceGeoKey))];
  const geography = geographyKeys.map(key => {
    const rows = latestRows.filter(row => sourceGeoKey(row) === key);
    const incidentRows = rows.filter(row => row.measure_code === "incident_cases");
    const prevalentRows = rows.filter(row => row.measure_code === "prevalent_cases");
    const populationRows = rows.filter(row => row.measure_code === "population" &&
      row.dimension_code === "none" && row.dimension_value === "all");
    return {
      geography_code:rows[0]?.geo_code,
      geography_label:rows[0]?.geo_label || rows[0]?.geo_code,
      geography_level:rows[0]?.geography_level || "unknown",
      source_code:rows[0]?.source_code || "unknown",
      population:populationRows.length === 1 ? Number(populationRows[0].value) : null,
      population_period_end:populationRows.length === 1 ? populationRows[0].period_end : null,
      incident_cohort_memberships:sum(incidentRows.map(row => row.value)),
      prevalent_cohort_memberships:sum(prevalentRows.map(row => row.value)),
      incident_periods:[...new Set(incidentRows.map(row=>row.period_end))],
      prevalent_periods:[...new Set(prevalentRows.map(row=>row.period_end))],
      distinct_incident_conditions:new Set(incidentRows.map(row=>row.dimension_value)).size,
      distinct_prevalent_conditions:new Set(prevalentRows.map(row=>row.dimension_value)).size,
      cohort_sums_are_unique_people:false,
      capacity_beds:sum(rows.filter(row => row.measure_code === "available_beds").map(row => row.value)),
      staff_fte:sum(rows.filter(row => row.measure_code === "staff_fte").map(row => row.value)),
      cost_mxn:sum(rows.filter(row => row.measure_code === "cost_mxn").map(row => row.value)),
      budget_mxn:sum(rows.filter(row => row.measure_code === "budget_mxn").map(row => row.value)),
      expenditure_mxn:sum(rows.filter(row => row.measure_code === "expenditure_mxn").map(row => row.value))
    };
  });

  const diseaseTotalCodes = ["incident_cases","prevalent_cases","disease_deaths"];
  for (const code of diseaseTotalCodes) {
    const rows = latestByMeasure[code];
    if (!rows.length) continue;
    const conditions = new Set(rows.map(row=>row.dimension_value));
    if (sameSourceAndLevel(rows) && samePeriod(rows) && conditions.size === 1 &&
        new Set(rows.map(row=>row.case_definition_ref || "none")).size === 1) {
      measureTotals[code] = {
        measure_code:code,value:sum(rows.map(row=>row.value)),unit_code:rows[0].unit_code,
        rows:rows.length,condition_code:[...conditions][0],case_definition_ref:rows[0].case_definition_ref || null,
        geography_level:rows[0].geography_level || "unknown",source_code:rows[0].source_code || "unknown",
        period_start:rows[0].period_start || null,period_end:rows[0].period_end || null
      };
    } else {
      dataQualityFlags.add("NON_COMPARABLE_DISEASE_TOTAL:" + code);
    }
  }

  const resourceMeasureCodes=[
    "staff_fte","equipment_units","stock_units","dispensed_units","prescribed_units",
    "accessible_population","population_travel_time_gt_30m","travel_time_minutes"
  ];
  const resourceMeasureRowsByCode=new Map();
  for(const code of resourceMeasureCodes){
    const groups=new Map();
    for(const row of latestByMeasure[code]){
      const key=[
        row.source_code||"unknown",keyOf(row),code,
        row.dimension_code||"none",row.dimension_value||"all",
        row.case_definition_ref||"",periodKey(row)
      ].join("|");
      const group=groups.get(key)||[];
      group.push(row);groups.set(key,group);
    }
    const rowsForMeasure=[];
    for(const group of groups.values()){
      if(group.length!==1){
        dataQualityFlags.add("DUPLICATE_OR_CONFLICTING_RESOURCE_ROWS:"+code);
        continue;
      }
      const row=group[0];
      rowsForMeasure.push({
        measure_code:code,
        dimension_code:row.dimension_code||"none",
        dimension_value:row.dimension_value||"all",
        geography_code:row.geo_code,
        geography_label:row.geo_label||row.geo_code,
        geography_level:row.geography_level||"unknown",
        value:Number(row.value),
        unit_code:row.unit_code||"unknown",
        source_code:row.source_code||"unknown",
        period_start:row.period_start||null,
        period_end:row.period_end||null
      });
    }
    resourceMeasureRowsByCode.set(code,rowsForMeasure);
  }
  const resourceMeasureRowCount=[...resourceMeasureRowsByCode.values()]
    .reduce((total,rows)=>total+rows.length,0);
  const resourceMeasureRowsTruncated=resourceMeasureRowCount>200 ||
    [...resourceMeasureRowsByCode.values()].some(rows=>rows.length>25);
  // Allocate a bounded preview across domains rather than allowing one large
  // measure (for example staff FTE) to displace every other resource type.
  const visibleResourceMeasureRows=resourceMeasureCodes.flatMap(code=>
    (resourceMeasureRowsByCode.get(code)||[]).slice(0,25)
  ).slice(0,200);

  const globalPeriod = latest ? {period_start:latest.period_start || null,period_end:latest.period_end || null} : null;
  return {
    as_of:globalPeriod?.period_end || null,
    period_start:globalPeriod?.period_start || null,
    period_end:globalPeriod?.period_end || null,
    data_state:observations.length ? "available" : "empty",
    aggregation_state:dataQualityFlags.size ? "requires_data_review" : observations.length ? "available" : "empty",
    source_rows:observations.length,
    latest_period_rows:latestRows.length,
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
    non_pooled_measures:[...nonPooledMeasures],
    resource_measure_rows:visibleResourceMeasureRows,
    resource_measure_row_count:resourceMeasureRowCount,
    resource_measure_rows_truncated:resourceMeasureRowsTruncated,
    data_quality_flags:[...dataQualityFlags],
    disease_rates:diseaseRates,
    geography
  };
}

export function buildPisetCandidateAlerts(observations = []) {
  const alerts = [];
  if (!observations.length) return alerts;

  for (const row of observations.filter(item => CASE_MEASURES.has(item.measure_code))) {
    const latestRows = latestRowsForMeasure(observations, row.measure_code);
    if (!latestRows.includes(row)) continue;
    const numeratorMatches=latestRows.filter(candidate=>
      candidate.source_code===row.source_code &&
      keyOf(candidate)===keyOf(row) &&
      candidate.dimension_value===row.dimension_value &&
      candidate.case_definition_ref===row.case_definition_ref &&
      periodKey(candidate)===periodKey(row)
    );
    if(numeratorMatches.length>1){
      alerts.push({
        alert_code:"EPI_NUMERATOR_DUPLICATE_CANDIDATE",severity:"medium",status:"candidate",
        title:"Conteo epidemiológico duplicado o con denominador conflictivo",
        summary:"La misma cohorte, geografía, fuente y periodo aparece más de una vez. Se retienen los registros para conciliación y no se calcula una razón hasta resolver el duplicado.",
        geography_code:row.geo_code,geography_label:row.geo_label,geography_level:row.geography_level||"unknown",
        measure_code:row.measure_code,as_of:row.period_end,
        evidence:{count:Number(row.value),rows:numeratorMatches.length,case_definition_ref:row.case_definition_ref||null,
          source_code:row.source_code||"unknown",denominator_source_code:row.denominator_source_code||null},
        limitations:["No sumar filas duplicadas como personas distintas","Conciliar lotes, versiones y fuente de denominador"]
      });
      continue;
    }
    const denominators = denominatorRows(observations, row);
    if (denominators.length !== 1) alerts.push({
      alert_code:denominators.length>1 ? "EPI_DENOMINATOR_AMBIGUOUS" : "EPI_DENOMINATOR_MISSING",
      severity:"medium",status:"candidate",
      title:denominators.length>1 ? "Denominador poblacional duplicado o conflictivo" : "Cohorte sin denominador poblacional compatible",
      summary:denominators.length>1
        ? "Hay más de un denominador para la misma unidad geográfica y periodo. El sistema no elegirá uno automáticamente."
        : "El conteo no se publicará como tasa ni foco territorial hasta incorporar un denominador único del mismo nivel geográfico y periodo.",
      geography_code:row.geo_code,geography_label:row.geo_label,geography_level:row.geography_level || "unknown",
      measure_code:row.measure_code,as_of:row.period_end,
      evidence:{count:Number(row.value),unit:row.unit_code,denominator_rows:denominators.length,
        case_definition_ref:row.case_definition_ref || null,source_code:row.source_code || "unknown",
        denominator_source_code:row.denominator_source_code || null},
      limitations:["No permite estimar incidencia o prevalencia","La compatibilidad del universo requiere revisión epidemiológica"]
    });
  }

  for (const row of observations.filter(item => item.measure_code === "incident_cases")) {
    const latestRows = latestRowsForMeasure(observations,"incident_cases");
    if (!latestRows.includes(row)) continue;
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
    const mean = sum(values)/values.length;
    const variance = sum(values.map(value=>(value-mean)**2))/values.length;
    const sd = Math.sqrt(variance);
    if (Number(row.value) >= mean + 2*sd && Number(row.value) >= 5) alerts.push({
      alert_code:"EPI_TEMPORAL_INCREASE_CANDIDATE",severity:"high",status:"candidate",
      title:"Aumento temporal que requiere validación",
      summary:"El conteo agregado supera la línea histórica descriptiva de la misma fuente, geografía, definición y duración de periodo. No constituye declaración de brote ni evidencia causal.",
      geography_code:row.geo_code,geography_label:row.geo_label,geography_level:row.geography_level || "unknown",
      measure_code:row.measure_code,as_of:row.period_end,
      evidence:{current_count:Number(row.value),historical_mean:Number(mean.toFixed(2)),
        historical_sd:Number(sd.toFixed(2)),observations:values.length,case_definition_ref:row.case_definition_ref || null,
        source_code:row.source_code || "unknown"},
      limitations:["Regla descriptiva sin ajuste estacional","Revisar cobertura y cambios de notificación",
        "Confirmar denominador, definición de caso y calidad de datos"]
    });
  }

  const financial = observations.filter(row => ["budget_mxn","expenditure_mxn"].includes(row.measure_code));
  const latestFinancial = financial.filter(row => latestRowsForMeasure(observations,row.measure_code).includes(row));
  const financialGroups = new Map();
  for(const row of latestFinancial){
    const key=[row.source_code || "unknown",keyOf(row),periodKey(row),row.dimension_code || "none",row.dimension_value || "all"].join("|");
    const group=financialGroups.get(key)||[];
    group.push(row);financialGroups.set(key,group);
  }
  for(const rows of financialGroups.values()){
    const budgets=rows.filter(row=>row.measure_code==="budget_mxn");
    const expenditures=rows.filter(row=>row.measure_code==="expenditure_mxn");
    if(budgets.length!==1 || expenditures.length!==1)continue;
    const budget=Number(budgets[0].value),expenditure=Number(expenditures[0].value);
    if(budget>0 && expenditure>budget){
      const first=budgets[0];
      alerts.push({
        alert_code:"ECON_EXPENDITURE_ABOVE_BUDGET_CANDIDATE",severity:"high",status:"candidate",
        title:"Gasto reportado superior al presupuesto importado",
        summary:"El importe agregado de gasto supera el presupuesto para la misma fuente, geografía, dimensión y periodo. Verificar base contable, modificaciones presupuestarias, compromisos y alcance antes de concluir desviación.",
        geography_code:first.geo_code,geography_label:first.geo_label,geography_level:first.geography_level || "unknown",
        measure_code:"expenditure_mxn",as_of:first.period_end,
        evidence:{budget_mxn:budget,expenditure_mxn:expenditure,variance_mxn:expenditure-budget,
          source_code:first.source_code || "unknown",dimension_code:first.dimension_code,dimension_value:first.dimension_value},
        limitations:["No constituye hallazgo de fraude o desperdicio","Requiere conciliación con Finanzas y base contable"]
      });
    }
  }

  const accessRows=latestRowsForMeasure(observations,"population_travel_time_gt_30m");
  for(const row of accessRows.filter(item=>Number(item.value)>0)){
    alerts.push({
      alert_code:"GEO_MODELED_ACCESS_GAP_CANDIDATE",severity:"medium",status:"candidate",
      title:"Población con acceso modelado superior a 30 minutos",
      summary:"El conjunto importado reporta población por encima del umbral de viaje. Confirmar red, modo de transporte, capacidad funcional y población de referencia.",
      geography_code:row.geo_code,geography_label:row.geo_label,geography_level:row.geography_level || "unknown",
      measure_code:row.measure_code,as_of:row.period_end,
      evidence:{population:Number(row.value),unit:row.unit_code,source_code:row.source_code || "unknown"},
      limitations:["Es un resultado modelado, no un tiempo de viaje observado","Requiere validar rutas, velocidad, barreras y oferta de servicios"]
    });
  }
  return alerts;
}

export function normalizeObservation(row,batch){
  return {...row,source_code:batch.source_code,dataset_code:batch.dataset_code,
    period_start:batch.period_start,period_end:batch.period_end,geography_level:batch.geography_level};
}
