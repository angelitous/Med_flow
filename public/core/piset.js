import { createPkceAuthorizationUrl, redeemPkceAuthorizationCode } from "./oidc-pkce-client.js";

(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  let mode="unknown", config=null, accessToken=null, tokenExpiresAt=0, overview=null, alerts=[], sources=null, selectedAlert=null;
  const demoRole=()=>$("#demo-role").value;
  const money=value=>value==null?"—":new Intl.NumberFormat("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:0}).format(value);
  const number=value=>value==null?"—":new Intl.NumberFormat("es-MX",{maximumFractionDigits:1}).format(value);
  function feedback(message,kind=""){const node=$("#feedback");node.textContent=message||"";node.className="feedback"+(kind?" "+kind:"");node.hidden=!message;}
  function modeMessage(message,kind=""){const node=$("#mode-banner");node.textContent=message;node.className="mode-banner"+(kind?" "+kind:"");}
  function safeEndpoint(value,label){
    const url=new URL(value);
    const loopback=url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname);
    if((url.protocol!=="https:"&&!loopback)||url.username||url.password||url.hash)throw new Error("Configuración OIDC inválida: "+label);
    return url;
  }
  async function loadConfig(){
    const response=await fetch("/core/piset/config",{cache:"no-store",credentials:"omit"});
    const payload=await response.json();
    if(!response.ok)throw new Error(payload.error?.message||"No fue posible consultar el modo PISET.");
    mode=payload.mode;
    if(mode==="demo"){
      $("#auth-panel").hidden=true;$("#workspace").hidden=false;$("#demo-role-wrap").hidden=false;$("#demo-samples").hidden=false;
      modeMessage("ENTORNO SINTÉTICO DE DEMOSTRACIÓN. Los registros, tasas, costos y alertas son ficticios y no representan Querétaro ni una institución real.","");
      await refreshAll();return;
    }
    if(mode!=="institutional")throw new Error("Modo de ejecución no reconocido.");
    config=payload.oidc;
    if(!config)throw new Error("Proveedor OIDC de PISET no configurado.");
    const callback=new URL(config.redirect_uri);
    if(callback.origin!==window.location.origin||callback.pathname!==window.location.pathname||callback.search||callback.hash)throw new Error("El URI de retorno OIDC no coincide con esta pantalla.");
    safeEndpoint(config.authorization_endpoint,"authorization endpoint");safeEndpoint(config.token_endpoint,"token endpoint");
    $("#auth-panel").hidden=false;$("#workspace").hidden=true;$("#demo-samples").hidden=true;
    modeMessage("ENTORNO INSTITUCIONAL. Los datos y las acciones están limitados por la institución, unidad, finalidad y permisos del usuario.","institutional");
    $("#config-status").textContent="Proveedor institucional configurado. Se utilizará Authorization Code + PKCE.";
    $("#login").disabled=false;
    await completeLogin();
  }
  async function beginLogin(){
    if(!config)throw new Error("La configuración institucional no está disponible.");
    const url=await createPkceAuthorizationUrl(config,{storage:window.sessionStorage,cryptoApi:window.crypto});
    window.location.assign(url);
  }
  async function completeLogin(){
    const callback=new URL(window.location.href);
    if(!callback.searchParams.has("code")&&!callback.searchParams.has("error"))return false;
    window.history.replaceState({},document.title,window.location.pathname);
    const session=await redeemPkceAuthorizationCode({callbackUrl:callback.toString(),config,storage:window.sessionStorage,fetchImpl:window.fetch.bind(window)});
    if(!session)return false;
    accessToken=session.accessToken;tokenExpiresAt=session.expiresAt;
    $("#auth-panel").hidden=true;$("#workspace").hidden=false;$("#logout").hidden=false;
    feedback("Sesión de identidad establecida. El Core verificará permisos en cada operación.","success");
    return true;
  }
  function scopeHeaders(){
    const tenantId=$("#tenant-id").value.trim(),facilityId=$("#facility-id").value.trim(),purpose=$("#purpose").value;
    if(!UUID.test(tenantId)||!UUID.test(facilityId))throw new Error("Tenant ID y Facility ID deben ser UUID institucionales.");
    if(!["operations","quality","research"].includes(purpose))throw new Error("Finalidad PISET no válida.");
    return {"x-medflow-tenant-id":tenantId,"x-medflow-facility-id":facilityId,"x-medflow-purpose":purpose};
  }
  function ensureToken(){
    if(!accessToken||Date.now()>=tokenExpiresAt-5000){
      accessToken=null;tokenExpiresAt=0;$("#workspace").hidden=true;$("#auth-panel").hidden=false;$("#logout").hidden=true;
      throw new Error("La sesión de acceso expiró. Inicia sesión nuevamente.");
    }
  }
  async function api(path,options={}){
    if(mode==="demo"){
      const response=await fetch(path,{method:options.method||"GET",headers:{"content-type":"application/json","x-demo-role":demoRole(),...(options.headers||{})},body:options.body?JSON.stringify(options.body):undefined,cache:"no-store",credentials:"omit"});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error?.message||"La solicitud PISET falló.");
      return payload.data;
    }
    ensureToken();
    const headers={...(options.headers||{}),...scopeHeaders(),authorization:"Bearer "+accessToken};
    if(options.body)headers["content-type"]="application/json";
    const response=await fetch(path,{method:options.method||"GET",headers,body:options.body?JSON.stringify(options.body):undefined,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});
    const payload=await response.json().catch(()=>({}));
    if(!response.ok){
      const error=new Error(payload.error?.message||"La solicitud PISET falló.");error.status=response.status;error.code=payload.error?.code||"REQUEST_FAILED";
      if(response.status===401){accessToken=null;tokenExpiresAt=0;$("#workspace").hidden=true;$("#auth-panel").hidden=false;$("#logout").hidden=true;}
      throw error;
    }
    return payload.data;
  }
  function el(tag,className,text){
    const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined&&text!==null)node.textContent=String(text);return node;
  }
  function metricText(selector,value){$(selector).textContent=value;}
  function renderOverview(payload){
    overview=payload.overview;
    const totals=overview?.totals||{};
    metricText("#m-population",number(totals.population));
    metricText("#m-cases",number(totals.incident_cases));
    metricText("#m-prevalence",number(totals.prevalent_cases));
    metricText("#m-beds",number(totals.available_beds));
    metricText("#m-cost",money(totals.cost_mxn));
    metricText("#m-budget",money(totals.budget_mxn));
    const measures=overview?.measure_totals||{};
    const periodLabel=code=>measures[code] ? ("Corte "+(measures[code].period_end||"ND")+" · "+(measures[code].source_code||"fuente no indicada")) : "Sin observaciones para este indicador";
    $("#m-population-meta").textContent=periodLabel("population")+" · no es padrón nominal";
    $("#m-cases-meta").textContent=periodLabel("incident_cases")+" · requiere definición aprobada";
    $("#m-prevalence-meta").textContent=periodLabel("prevalent_cases")+" · cohorte separada";
    $("#m-beds-meta").textContent=periodLabel("available_beds")+" · importación agregada, no ocupación en vivo";
    $("#m-cost-meta").textContent=periodLabel("cost_mxn")+" · MXN; validar método y año";
    $("#m-budget-meta").textContent=periodLabel("budget_mxn")+" · no equivale a gasto pagado";
    renderOperationalCapacity(payload.operational_capacity||null);
    renderResourceIntegrations(payload.resource_integrations||[],payload.operational_workforce||null);
    renderEconomicBreakdown(measures);
    renderImportedResources(overview?.resource_measure_rows||[],overview?.resource_measure_row_count??0,overview?.resource_measure_rows_truncated===true);
    $("#geo-period").textContent=overview?.as_of||"Sin periodo";
    renderGeography(overview?.geography||[]);
    renderDiseaseRates(overview?.disease_rates||[]);
  }
  function renderOperationalCapacity(snapshot){
    const statusNode=$("#capacity-status"),root=$("#capacity-metrics"),watermark=$("#capacity-watermark");
    root.replaceChildren();watermark.textContent="";
    const status=snapshot?.status||"not_connected";
    const label={
      available:"Conectado · proyección agregada del ledger de camas.",
      not_provisioned:"El adaptador está instalado, pero esta instalación aún no tiene inventario de camas provisionado.",
      suppressed_small_cell:"Los conteos se omitieron porque al menos una celda está entre 1 y 4. No se publican totales parciales.",
      reconciliation_required:"Se detectó una asignación activa sobre una cama bloqueada o en mantenimiento. Requiere conciliación antes de mostrar totales.",
      purpose_restricted:"La consulta operativa solo está disponible bajo finalidad institucional de operaciones.",
      demo_synthetic_only:"La demostración contiene datos ficticios y no consulta el ledger hospitalario.",
      unavailable:"La fuente operativa no está disponible."
    }[status]||"Estado de capacidad no reconocido: "+status;
    statusNode.textContent=label;
    statusNode.className="capacity-status "+(status==="available"?"success":["not_provisioned","suppressed_small_cell","reconciliation_required","purpose_restricted","demo_synthetic_only"].includes(status)?"warning":"error");
    if(status==="available"&&snapshot.totals){
      const metrics=[
        ["Total de camas",snapshot.totals.total_beds],
        ["Funcionales",snapshot.totals.functional_beds],
        ["Ocupadas",snapshot.totals.occupied_beds],
        ["Disponibles",snapshot.totals.available_beds],
        ["Bloqueadas",snapshot.totals.blocked_beds],
        ["Mantenimiento",snapshot.totals.maintenance_beds]
      ];
      for(const [label,value] of metrics){
        const node=el("div","capacity-metric");node.append(el("span","",label),el("strong","",number(value)));root.append(node);
      }
      watermark.textContent="Fuente: "+(snapshot.source_code||"MEDFLOW_BED_LEDGER")+
        " · Corte de origen: "+(snapshot.source_watermark?new Date(snapshot.source_watermark).toLocaleString("es-MX"):"no disponible")+
        " · Observado: "+(snapshot.observed_at?new Date(snapshot.observed_at).toLocaleString("es-MX"):"no disponible")+
        " · Granularidad: instalación completa; sin desgloses de unidades en esta versión.";
    }else if(status==="available"){
      root.append(el("div","empty-state","El snapshot no contiene un bloque de totales válido."));
    }else if(status==="not_provisioned"){
      root.append(el("div","empty-state","Pendiente de alta institucional de unidades, habitaciones y camas."));
    }else if(status==="suppressed_small_cell"){
      root.append(el("div","empty-state","Supresión complementaria aplicada a todos los totales de la instalación."));
      watermark.textContent="Umbral de supresión mínimo: 5. La institución puede exigir un umbral mayor.";
    }else if(status==="reconciliation_required"){
      root.append(el("div","empty-state","No se muestran ocupación ni disponibilidad hasta conciliar asignaciones."));
    }else{
      root.append(el("div","empty-state","No se publican cifras operativas para este contexto."));
    }
  }
  function renderResourceIntegrations(rows,workforceSnapshot=null){
    const root=$("#resource-integrations");root.replaceChildren();
    const names={
      bed_capacity:"Camas y ocupación",
      workforce:"Personal y asignaciones activas",
      pharmacy_inventory:"Farmacia e inventario",
      diagnostics_equipment:"Equipo diagnóstico",
      financial_ledger:"Contabilidad y costos"
    };
    const labels={
      connected_live_aggregate:["Lectura viva · agregada","connected"],
      adapter_connected_source_not_provisioned:["Adaptador listo · inventario pendiente","warning"],
      not_provisioned:["Sin inventario institucional","warning"],
      suppressed_small_cell:["Cifras suprimidas","warning"],
      reconciliation_required:["Requiere conciliación","warning"],
      not_implemented:["No implementado","warning"],
      aggregate_import_only:["Solo importación agregada","warning"],
      purpose_restricted:["Restringido por finalidad","warning"],
      demo_synthetic_only:["Solo datos sintéticos","warning"]
    };
    for(const item of rows){
      const row=el("div","resource-integration"),left=el("div");
      let detail=(item.source_code||"Sin fuente registrada")+" · "+(item.mode||"sin adaptador");
      if(item.domain==="workforce"&&workforceSnapshot?.status==="available"){
        const examples=(workforceSnapshot.groups||[]).slice(0,3).map(group=>
          group.service_code+"/"+group.workforce_role_code+": "+number(group.active_assignments)
        ).join(" · ");
        detail=number(workforceSnapshot.total_active_assignments)+" asignaciones activas · "+
          (workforceSnapshot.scope==="service"?"servicio":"instalación")+" · corte "+
          new Date(workforceSnapshot.observed_at).toLocaleString("es-MX")+
          (examples?" · "+examples:"")+
          " · No equivale a personas únicas, FTE ni cobertura de turnos.";
      }
      left.append(el("div","resource-integration-name",names[item.domain]||item.domain),
        el("div","resource-integration-detail",detail));
      const [textLabel,kind]=labels[item.state]||[item.state||"Sin estado","warning"];
      row.append(left,el("span","resource-integration-state "+kind,textLabel));root.append(row);
    }
    if(!rows.length)root.append(el("div","empty-state","No hay contratos de integración declarados."));
  }
  function renderImportedResources(rows,totalCount=rows.length,truncated=false){
    const root=$("#resource-measures"),status=$("#resource-measures-status");root.replaceChildren();
    const domainByMeasure={
      staff_fte:"Personal",equipment_units:"Equipo diagnóstico",
      stock_units:"Farmacia",dispensed_units:"Farmacia",prescribed_units:"Farmacia",
      accessible_population:"Acceso territorial",population_travel_time_gt_30m:"Acceso territorial",
      travel_time_minutes:"Acceso territorial"
    };
    const measureLabel={
      staff_fte:"FTE",equipment_units:"Unidades de equipo",stock_units:"Existencias",
      dispensed_units:"Dispensadas",prescribed_units:"Prescritas",
      accessible_population:"Población accesible",population_travel_time_gt_30m:"Población >30 min",
      travel_time_minutes:"Tiempo de viaje"
    };
    const maxRows=200,visible=rows.slice(0,maxRows);
    for(const item of visible){
      const tr=el("tr");
      const dimension=item.dimension_code==="none"&&item.dimension_value==="all"
        ?"Total agregado":(item.dimension_code||"dimensión")+": "+(item.dimension_value||"all");
      const sourcePeriod=(item.source_code||"fuente no indicada")+" · "+(item.period_start||"ND")+" a "+(item.period_end||"ND");
      tr.append(
        el("td","",(domainByMeasure[item.measure_code]||"Otro")+" · "+(measureLabel[item.measure_code]||item.measure_code)),
        el("td","",(item.geography_label||item.geography_code||"ND")+" ("+(item.geography_level||"ND")+")"),
        el("td","",dimension),
        el("td","",number(item.value)),
        el("td","",item.unit_code||"ND"),
        el("td","",sourcePeriod)
      );
      root.append(tr);
    }
    if(!visible.length){
      const tr=el("tr"),td=el("td","empty-state","Sin snapshots agregados de personal, farmacia, equipo o acceso.");
      td.colSpan=6;tr.append(td);root.append(tr);
      status.textContent="No hay observaciones agregadas de estos dominios para los periodos consultados.";
    }else if(truncated){
      status.textContent="Mostrando "+number(visible.length)+" de "+number(totalCount)+" observaciones. La respuesta está acotada; la vista conserva geografía y dimensión y no mezcla categorías incompatibles.";
    }else{
      status.textContent=number(totalCount)+" observaciones agregadas. No constituyen inventario transaccional ni conexión en vivo al sistema fuente.";
    }
  }
  function renderEconomicBreakdown(measures){
    const root=$("#economic-breakdown");root.replaceChildren();
    const items=[["Costo real","cost_mxn","Costo de recursos observado; no es tarifa."],["Presupuesto","budget_mxn","Autorizado/modificado según la fuente."],["Gasto ejercido","expenditure_mxn","Conservar base contable: devengado o pagado."],["Tarifa","tariff_mxn","Monto reconocido por servicio, no costo real."],["Compensación","compensation_mxn","Importe de liquidación interinstitucional reportado."]];
    let count=0;for(const [label,code,description] of items){if(!measures[code])continue;const row=el("tr");row.append(el("td","",label),el("td","",money(measures[code].value)),el("td","",description));root.append(row);count++;}
    if(!count){const row=el("tr"),cell=el("td","empty-state","No hay componentes económicos cargados.");cell.colSpan=3;row.append(cell);root.append(row);}
  }
  function renderGeography(rows){
    const root=$("#geography");root.replaceChildren();
    if(!rows.length){root.append(el("div","empty-state","No hay observaciones agregadas. Importa un conjunto o revisa el alcance."));return;}
    const max=Math.max(1,...rows.map(row=>Number(row.incident_cohort_memberships)||0));
    for(const row of rows){
      const item=el("div","geo-row");const top=el("div","geo-top");
      top.append(el("span","geo-name",(row.geography_level||"nivel desconocido")+" · "+row.geography_label),el("span","geo-stats",(Number(row.incident_cohort_memberships)||0)?number(row.incident_cohort_memberships)+" registros de cohorte":"Sin cohorte incidente"));
      const width=Math.min(100,Math.max(1,Math.round((Number(row.incident_cohort_memberships||0)/max)*100)));
      const bar=el("div","geo-bar"),fill=el("span","width-"+width);bar.append(fill);
      item.append(top,bar,el("div","geo-foot","Población: "+number(row.population)+" · Membresías de cohorte incidente: "+number(row.incident_cohort_memberships)+" · Camas reportadas: "+number(row.capacity_beds)+" · Costo agregado: "+money(row.cost_mxn)));
      root.append(item);
    }
  }
  function renderDiseaseRates(rows){
    const root=$("#disease-rates");root.replaceChildren();
    if(!rows.length){const tr=el("tr");const td=el("td","empty-state","Sin cohortes epidemiológicas agregadas.");td.colSpan=6;tr.append(td);root.append(tr);return;}
    for(const row of rows){
      const tr=el("tr");
      const sources=(row.source_code||"ND")+" / "+(row.denominator_source_code||"no declarado");
      tr.append(el("td","",row.geography_label),el("td","",row.measure_code+" · "+row.condition_code),
        el("td","",number(row.count)),el("td","",row.rate_per_100000==null?"ND":number(row.rate_per_100000)),
        el("td","",sources),el("td","",row.period_end||"ND"));
      root.append(tr);
    }
  }
  function statusLabel(status){return ({candidate:"Candidata",accepted:"Aceptada para revisión",false_positive:"Falso positivo",deferred:"Aplazada"})[status]||status;}
  function renderAlerts(rows){
    alerts=rows;const root=$("#alerts");root.replaceChildren();$("#review-panel").hidden=true;selectedAlert=null;
    if(!rows.length){root.append(el("div","empty-state","No hay alertas persistidas. Importa datos y ejecuta la revisión de calidad."));return;}
    for(const item of rows){
      const row=el("article","alert-row");const marker=el("span","alert-severity "+(item.severity||"low"));
      const content=el("div","alert-content");content.append(el("div","alert-title",item.title||item.alert_code));
      content.append(el("div","alert-meta",[item.alert_code,item.geography_label||item.geography_code||"Ámbito no especificado",item.as_of||"Periodo no disponible"].filter(Boolean).join(" · ")));
      content.append(el("div","alert-summary",item.summary||"Señal agregada pendiente de validación."));
      const limitations=Array.isArray(item.limitations)?item.limitations:[];
      if(limitations.length)content.append(el("div","alert-meta","Limitaciones: "+limitations.join("; ")));
      const actions=el("div","alert-actions");
      if(item.status==="candidate"){
        const button=el("button","mini-button","Revisar alerta");button.type="button";
        button.addEventListener("click",()=>selectAlert(item));actions.append(button);
      }
      content.append(actions);
      row.append(marker,content,el("span","alert-status "+(item.status||"candidate"),statusLabel(item.status)));
      root.append(row);
    }
  }
  function selectAlert(item){
    selectedAlert=item;$("#review-panel").hidden=false;$("#selected-alert-id").textContent=item.id;
    $("#review-reason").value=item.alert_code?.startsWith("EPI")?"epidemiology_review":"operational_review";
    $("#review-notes").value="";
    $("#review-panel").scrollIntoView({behavior:"smooth",block:"center"});
  }
  function renderSources(payload){
    sources=payload;const root=$("#sources");root.replaceChildren();
    const registered=payload.registered||[];
    for(const code of registered){
      const row=el("div","source-row");const left=el("div");left.append(el("div","source-name",code));
      const imported=(payload.imports||payload.batches||[]).filter(item=>item.source_code===code);
      const live=(payload.connected||[]).find(item=>item.source_code===code);
      const detail=imported.length?imported.map(item=>item.dataset_code+" · "+number(item.row_count||item.rows)+" filas"+(item.source_version?" · "+item.source_version:"")+(item.extracted_at?" · extracción "+String(item.extracted_at).slice(0,10):"")).join(" | "):
        live?"Adaptador "+(live.mode||"conectado")+" · "+(live.status==="purpose_restricted"?"restringido por finalidad":live.status||"sin estado"):"Registrado · sin lote ni adaptador conectado";
      const connectionState=imported.length?"Con importaciones":live?.status==="live_adapter"?"Adaptador":live?"Restringido":"No conectado";
      left.append(el("div","source-sub",detail));
      row.append(left,el("span","source-state",connectionState));root.append(row);
    }
    if(!registered.length)root.append(el("div","empty-state","El catálogo de fuentes está vacío."));
  }
  async function refreshAll(){
    try{
      feedback("Actualizando indicadores, alertas y linaje…");
      const [overviewData,alertData,sourceData]=await Promise.all([
        api(mode==="demo"?"/api/piset/overview":"/core/v1/piset/overview"),
        api(mode==="demo"?"/api/piset/alerts":"/core/v1/piset/alerts"),
        api(mode==="demo"?"/api/piset/sources":"/core/v1/piset/sources")
      ]);
      renderOverview(overviewData);renderAlerts(alertData);renderSources(sourceData);
      const aggregation=overviewData.overview?.aggregation_state;
      const flags=overviewData.overview?.data_quality_flags||[];
      const suffix=aggregation==="requires_data_review"?" Se requiere revisión de comparabilidad; se omitieron totales agregados no válidos ("+flags.length+" bandera(s)).":"";
      feedback("PISET actualizado. Periodo analítico: "+(overviewData.overview?.as_of||"sin datos")+"."+suffix,aggregation==="requires_data_review"?"warning":"success");
    }catch(error){feedback(error.message,"error");}
  }
  async function importFile(){
    const file=$("#import-file").files?.[0];if(!file)throw new Error("Selecciona un archivo JSON.");
    if(file.size>2097152)throw new Error("El archivo excede 2 MB.");
    const text=await file.text();let command;
    try{command=JSON.parse(text);}catch{throw new Error("El archivo no contiene JSON válido.");}
    const headers=mode==="demo"?{}:{"idempotency-key":window.crypto.randomUUID()};
    const result=await api(mode==="demo"?"/api/piset/imports":"/core/v1/piset/imports",{method:"POST",headers,body:command});
    $("#import-result").hidden=false;$("#import-result").textContent=JSON.stringify(result,null,2);
    await refreshAll();
    return result;
  }
  async function reviewSelected(event){
    event.preventDefault();if(!selectedAlert)throw new Error("Selecciona una alerta candidata.");
    const command={decision:$("#review-decision").value,expected_version:selectedAlert.record_version||1,
      reason_code:$("#review-reason").value.trim(),notes:$("#review-notes").value.trim()};
    const headers=mode==="demo"?{}:{"idempotency-key":window.crypto.randomUUID()};
    await api(mode==="demo"?"/api/piset/alerts/"+encodeURIComponent(selectedAlert.id)+"/reviews":"/core/v1/piset/alerts/"+encodeURIComponent(selectedAlert.id)+"/reviews",
      {method:"POST",headers,body:command});
    feedback("La revisión quedó registrada. No se ejecutó ninguna acción clínica ni operativa automáticamente.","success");
    await refreshAll();
  }
  function bind(){
    $("#login").addEventListener("click",()=>beginLogin().catch(error=>feedback(error.message,"error")));
    $("#logout").addEventListener("click",()=>{accessToken=null;tokenExpiresAt=0;window.location.assign("/core/piset.html");});
    $("#scope-form").addEventListener("submit",event=>{event.preventDefault();refreshAll();});
    $("#demo-role").addEventListener("change",()=>{refreshAll();});
    $("#refresh-alerts").addEventListener("click",()=>refreshAll());
    $("#import-file").addEventListener("change",()=>{$("#file-name").textContent=$("#import-file").files?.[0]?.name||"Ningún archivo seleccionado.";$("#import-button").disabled=!$("#import-file").files?.length;});
    $("#import-button").addEventListener("click",()=>importFile().catch(error=>feedback(error.message,"error")));
    $("#review-form").addEventListener("submit",event=>reviewSelected(event).catch(error=>feedback(error.message,"error")));
  }
  bind();
  loadConfig().catch(error=>{modeMessage(error.message,"error");feedback(error.message,"error");});
})();
