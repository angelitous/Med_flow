const sum = values => values.reduce((total, value) => total + Number(value || 0), 0);
const latestPeriod = rows => rows.reduce((latest, row) => !latest || row.period_end > latest ? row.period_end : latest, null);
const CASE_MEASURES = new Set(["incident_cases", "prevalent_cases"]);

export function buildPisetOverview(observations = []) {
  const latest = latestPeriod(observations);
  const current = observations.filter(row => row.period_end === latest);
  const populationRows = current.filter(row => row.measure_code === "population" &&
    row.dimension_code === "none" && row.dimension_value === "all");
  const populationByGeo = new Map(populationRows.map(row => [row.geo_code, Number(row.value)]));
  const measureCodes = ["population","incident_cases","prevalent_cases","disease_deaths",
    "available_beds","staff_fte","equipment_units","cost_mxn","budget_mxn","expenditure_mxn","tariff_mxn","compensation_mxn"];
  const measureTotals = {};
  for (const code of measureCodes) {
    const rows = current.filter(row => row.measure_code === code &&
      (code !== "population" || (row.dimension_code === "none" && row.dimension_value === "all")));
    if (rows.length) measureTotals[code] = {measure_code:code,value:sum(rows.map(row=>row.value)),unit_code:rows[0].unit_code,rows:rows.length};
  }
  const diseaseRates = current.filter(row => CASE_MEASURES.has(row.measure_code)).map(row => ({
    geography_code:row.geo_code,geography_label:row.geo_label,condition_code:row.dimension_value,
    measure_code:row.measure_code,count:Number(row.value),population:populationByGeo.get(row.geo_code)??null,
    rate_per_100000:populationByGeo.has(row.geo_code)&&populationByGeo.get(row.geo_code)>0
      ? Number((Number(row.value)/populationByGeo.get(row.geo_code)*100000).toFixed(2)):null,
    period_end:row.period_end,case_definition_ref:row.case_definition_ref||null
  }));
  const geography = [...new Set(current.map(row=>row.geo_code))].map(code=>{
    const rows=current.filter(row=>row.geo_code===code);
    const pop=populationByGeo.get(code)??null;
    const incidents=sum(rows.filter(row=>row.measure_code==="incident_cases").map(row=>row.value));
    const prevalent=sum(rows.filter(row=>row.measure_code==="prevalent_cases").map(row=>row.value));
    return {geography_code:code,geography_label:rows[0]?.geo_label||code,population:pop,
      incident_cases:incidents,prevalent_cases:prevalent,
      incident_rate_per_100000:pop>0?Number((incidents/pop*100000).toFixed(2)):null,
      capacity_beds:sum(rows.filter(row=>row.measure_code==="available_beds").map(row=>row.value)),
      cost_mxn:sum(rows.filter(row=>row.measure_code==="cost_mxn").map(row=>row.value)),
      budget_mxn:sum(rows.filter(row=>row.measure_code==="budget_mxn").map(row=>row.value)),
      expenditure_mxn:sum(rows.filter(row=>row.measure_code==="expenditure_mxn").map(row=>row.value))};
  });
  return {as_of:latest,data_state:observations.length?"available":"empty",source_rows:observations.length,
    latest_period_rows:current.length,
    totals:{population:measureTotals.population?.value??null,incident_cases:measureTotals.incident_cases?.value??null,
      prevalent_cases:measureTotals.prevalent_cases?.value??null,disease_deaths:measureTotals.disease_deaths?.value??null,
      available_beds:measureTotals.available_beds?.value??null,staff_fte:measureTotals.staff_fte?.value??null,
      cost_mxn:measureTotals.cost_mxn?.value??null,budget_mxn:measureTotals.budget_mxn?.value??null,
      expenditure_mxn:measureTotals.expenditure_mxn?.value??null,tariff_mxn:measureTotals.tariff_mxn?.value??null,
      compensation_mxn:measureTotals.compensation_mxn?.value??null},
    measure_totals:measureTotals,disease_rates:diseaseRates,geography};
}

export function buildPisetCandidateAlerts(observations = []) {
  const overview=buildPisetOverview(observations);
  const alerts=[];
  if(!observations.length)return alerts;
  const currentPeriod=overview.as_of;
  const currentDisease=observations.filter(row=>row.period_end===currentPeriod&&CASE_MEASURES.has(row.measure_code));
  for(const row of currentDisease){
    const hasDenominator=observations.some(item=>item.period_end===currentPeriod&&item.geo_code===row.geo_code&&
      item.measure_code==="population"&&item.dimension_code==="none"&&item.dimension_value==="all"&&Number(item.value)>0);
    if(!hasDenominator)alerts.push({alert_code:"EPI_DENOMINATOR_MISSING",severity:"medium",status:"candidate",
      title:"Cohorte sin denominador poblacional compatible",
      summary:"El conteo no se publicará como tasa ni foco territorial hasta incorporar un denominador válido.",
      geography_code:row.geo_code,geography_label:row.geo_label,measure_code:row.measure_code,as_of:currentPeriod,
      evidence:{count:Number(row.value),unit:row.unit_code,case_definition_ref:row.case_definition_ref||null},
      limitations:["No permite estimar incidencia o prevalencia","Requiere revisión epidemiológica"]});
  }
  for(const row of currentDisease.filter(item=>item.measure_code==="incident_cases")){
    const history=observations.filter(item=>item.geo_code===row.geo_code&&item.measure_code==="incident_cases"&&
      item.dimension_value===row.dimension_value&&item.period_end<currentPeriod).sort((a,b)=>a.period_end.localeCompare(b.period_end));
    if(history.length<6)continue;
    const values=history.slice(-12).map(item=>Number(item.value));
    const mean=sum(values)/values.length;
    const variance=sum(values.map(value=>(value-mean)**2))/values.length;
    const sd=Math.sqrt(variance);
    if(Number(row.value)>=mean+2*sd&&Number(row.value)>=5)alerts.push({
      alert_code:"EPI_TEMPORAL_INCREASE_CANDIDATE",severity:"high",status:"candidate",
      title:"Aumento temporal que requiere validación",
      summary:"El conteo agregado supera la línea descriptiva histórica. No constituye declaración de brote ni evidencia causal.",
      geography_code:row.geo_code,geography_label:row.geo_label,measure_code:row.measure_code,as_of:currentPeriod,
      evidence:{current_count:Number(row.value),historical_mean:Number(mean.toFixed(2)),historical_sd:Number(sd.toFixed(2)),
        observations:values.length,case_definition_ref:row.case_definition_ref||null},
      limitations:["Regla descriptiva sin ajuste estacional","Revisar cobertura y cambios de notificación",
        "Confirmar denominador, definición de caso y calidad de datos"]});
  }
  return alerts;
}
export function normalizeObservation(row,batch){
  return {...row,source_code:batch.source_code,dataset_code:batch.dataset_code,
    period_start:batch.period_start,period_end:batch.period_end,geography_level:batch.geography_level};
}
