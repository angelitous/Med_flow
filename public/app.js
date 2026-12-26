const $=s=>document.querySelector(s);
const roleLabels={director:"Dirección hospitalaria",doctor:"Médico",nurse:"Enfermería",admissions:"Admisión",medical_records:"Archivo clínico",quality:"Calidad y seguridad",pharmacy:"Farmacia",it_admin:"Administración TI"};
const navItems=[["overview","▦","Centro de mando"],["patient-flow","⇄","Flujo de pacientes"],["clinical","▤","Espacio clínico"],["beds","▥","Camas y capacidad"],["tasks","☷","Tareas y pendientes"],["governance","◇","Gobernanza y trazabilidad"],["diagnostics","⌁","Diagnóstico y laboratorio"],["pharmacy","✚","Farmacia y medicamentos"],["workforce","♙","Personal y cobertura"],["supply","▧","Abasto y suministros"],["finance","＄","Finanzas"],["facilities","⌂","Infraestructura y biomédica"],["intelligence","◈","Inteligencia institucional"]];
const pages={
overview:["Centro de mando","VISIÓN INSTITUCIONAL","Visibilidad operativa coordinada de la institución."],
"patient-flow":["Flujo de pacientes","OPERACIÓN ASISTENCIAL","Seguimiento de admisión, estancia, traslado y egreso."],
clinical:["Espacio clínico","DOCUMENTACIÓN Y CONTINUIDAD","Captura estructurada, revisión y trazabilidad documental."],
beds:["Camas y capacidad","GESTIÓN DE RECURSOS","Disponibilidad y estado operativo de camas."],
tasks:["Tareas y pendientes","ORQUESTACIÓN DE WORKFLOWS","Responsables, prioridades y resolución de pendientes."],
governance:["Gobernanza y trazabilidad","CONTROL INSTITUCIONAL","Procedencia de datos, integraciones y controles."],
diagnostics:["Diagnóstico y laboratorio","APOYO DIAGNÓSTICO","Seguimiento de solicitudes, estudios y resultados."],
pharmacy:["Farmacia y medicamentos","GESTIÓN FARMACÉUTICA","Conciliación, dispensación e inventario; sin prescripción automática."],
workforce:["Personal y cobertura","GESTIÓN DEL PERSONAL","Cobertura operativa y asignaciones por servicio."],
supply:["Abasto y suministros","CADENA DE SUMINISTRO","Inventario, disponibilidad y reposición."],
finance:["Finanzas y ciclo de ingresos","GESTIÓN ADMINISTRATIVA","Procesos administrativos y conciliación."],
facilities:["Infraestructura y biomédica","SERVICIOS GENERALES","Mantenimiento y disponibilidad de activos."],
intelligence:["Inteligencia institucional","ANALÍTICA GOBERNADA","Indicadores descriptivos y trazabilidad de métricas."]
};
let role="director",page="overview",session=null,admissionPatientId="DEMO-003",admissionNotice=null,intakePreview=null;
async function api(path,options={}){const r=await fetch(path,{...options,headers:{"content-type":"application/json","x-demo-role":role,...options.headers}});const j=await r.json();if(!r.ok)throw new Error(j.error?.message||"Error de servicio");return j.data;}
function esc(v=""){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function widthClass(value){const number=Number(value);const bounded=Number.isFinite(number)?Math.min(100,Math.max(0,number)):0;return "width-"+Math.round(bounded);}
function status(s){const map={open:["Pendiente","amber"],in_progress:["En proceso","blue"],blocked:["Bloqueada","red"],completed:["Completada","green"],occupied:["Ocupada","blue"],available:["Disponible","green"],cleaning:["Limpieza","amber"],reserved:["Reservada","purple"]};const x=map[s]||[s,"gray"];return `<span class="pill ${x[1]}">${x[0]}</span>`;}
function metric(label,value,detail,icon){return `<article class="metric"><div class="metric-top"><span>${label}</span><i>${icon}</i></div><strong>${value}</strong><small>${detail}</small></article>`;}
function taskRows(tasks){return tasks.map(t=>{const canManage=(["director","it_admin"].includes(role)||t.assignedRole===role)&&!["completed","cancelled"].includes(t.status);return `<tr><td><b>${esc(t.title)}</b><small class="subline">${esc(t.taskKey)} · ${esc(t.kind)}</small></td><td>${esc(t.patient)}<small class="subline">${esc(t.hospitalShortName)} · ${esc(t.serviceName||"Servicio no especificado")}</small>${t.encounterId?`<small class="subline">Encuentro enlazado · ${esc(t.encounterId)}</small>`:""}</td><td>${esc(t.owner)}</td><td><span class="priority ${t.priority==="Crítica"?"critical":t.priority==="Alta"?"high":"normal"}">${esc(t.priority)}</span></td><td>${status(t.status)}</td><td><button class="mini-btn" data-task="${esc(t.id)}" ${canManage?"":"disabled"}>${["completed","cancelled"].includes(t.status)?"Cerrada":canManage?"Gestionar":"Sin permiso"}</button></td></tr>`;}).join("");}
function patientRows(patients){return patients.map(p=>`<tr><td><b>${esc(p.patient_reference)}</b><small class="subline">${esc(p.encounter_id)}</small></td><td>${esc(p.hospital_short_name)}</td><td>${esc(p.service_name||"Sin servicio")}</td><td>${esc(p.bed_code||"—")}</td><td>${status(p.status)}</td><td>${esc(p.triage_acuity??"—")}</td></tr>`).join("");}
function admissionWorkspace(patients,beds){
const pending=patients.filter(p=>p.status==="Admisión pendiente"&&p.bed==="—");
if(admissionNotice)return `<section class="panel admission-panel"><div class="panel-head"><div><h2>Admisión asistida</h2><p>Registro operativo del entorno de demostración</p></div><span class="pill green">Registrada</span></div><div class="admission-success"><b>✓ ${esc(admissionNotice)}</b><p>El censo DEMO se actualizó en memoria. No se creó ni modificó un expediente clínico real.</p><button class="mini-btn" id="admission-reset">Registrar otra admisión</button></div></section>`;
if(!pending.length)return `<section class="panel admission-panel"><div class="panel-head"><div><h2>Admisión asistida</h2><p>Autollenado desde el padrón institucional sintético</p></div><span class="pill gray">Sin pendientes</span></div><div class="empty-state">No hay registros pendientes de admisión en esta muestra.</div></section>`;
let selected=pending.find(p=>p.id===admissionPatientId)||pending[0];
admissionPatientId=selected.id;
const availableBeds=beds.filter(b=>b.status==="available"&&b.unit===selected.unit);
return `
<section class="panel admission-panel">
<div class="panel-head"><div><h2>Admisión asistida</h2><p>Autollenado del expediente administrativo desde un registro existente</p></div><span class="autofill-status"><i></i> FUENTE DEMO DISPONIBLE</span></div>
<div class="autofill-intro"><div><span class="eyebrow">AUTOLLENADO CONTROLADO</span><h3>Recupera los datos conocidos y revisa lo que falta</h3><p>Selecciona una referencia del padrón. MEDFLOW completa los campos disponibles y muestra su origen; no inventa ni infiere información clínica.</p></div><div class="autofill-count"><strong>6</strong><span>campos de origen</span></div></div>
<form id="admission-form" class="admission-form">
<div class="form-section-head"><span class="step-number">01</span><div><b>Identidad y episodio</b><small>Datos recuperados automáticamente · solo lectura</small></div><span class="source-chip">Padrón institucional DEMO</span></div>
<div class="form-grid one-field"><label class="form-field"><span>Selecciona un registro pendiente</span><select id="admission-patient" name="patient_id">${pending.map(p=>`<option value="${esc(p.id)}" ${p.id===selected.id?"selected":""}>${esc(p.id)} · ${esc(p.name)}</option>`).join("")}</select><small>La selección determina el origen de los demás campos.</small></label></div>
<div class="autofill-fields">
<div class="autofill-field"><small>Referencia del paciente</small><strong>${esc(selected.id)}</strong><span>Autollenado · Padrón DEMO</span></div>
<div class="autofill-field"><small>Nombre registrado</small><strong>${esc(selected.name)}</strong><span>Autollenado · Padrón DEMO</span></div>
<div class="autofill-field"><small>Edad registrada</small><strong>${esc(selected.age)} años</strong><span>Autollenado · Padrón DEMO</span></div>
<div class="autofill-field"><small>Sexo registrado</small><strong>${selected.sex==="F"?"Femenino":selected.sex==="M"?"Masculino":"No especificado"}</strong><span>Autollenado · Padrón DEMO</span></div>
<div class="autofill-field"><small>Episodio / encuentro</small><strong>${esc(selected.encounter)}</strong><span>Autollenado · ADT DEMO</span></div>
<div class="autofill-field"><small>Servicio actual</small><strong>${esc(selected.unit)}</strong><span>Autollenado · Padrón DEMO</span></div>
</div>
<label class="review-check"><input type="checkbox" name="identity_confirmed" required><span>He cotejado la identidad contra la fuente institucional disponible. El autollenado no sustituye esta revisión.</span></label>
<div class="form-divider"></div>
<div class="form-section-head"><span class="step-number">02</span><div><b>Datos administrativos de ingreso</b><small>Selecciona o confirma los datos que no existen en el registro recuperado</small></div><span class="manual-chip">Revisión manual</span></div>
<div class="form-grid">
<label class="form-field"><span>Tipo de admisión</span><select name="admission_type" required><option value="" disabled selected>Selecciona el tipo</option><option value="urgent">Urgente</option><option value="scheduled">Programada</option></select></label>
<label class="form-field"><span>Procedencia</span><select name="origin" required><option value="" disabled selected>Selecciona la procedencia</option><option value="emergency">Urgencias</option><option value="outpatient">Consulta externa</option></select></label>
</div>
<div class="review-box"><label class="review-check"><input type="checkbox" name="administrative_data_confirmed" required><span>Confirmo que el tipo de admisión y la procedencia fueron revisados.</span></label></div>
<div class="form-divider"></div>
<div class="form-section-head"><span class="step-number">03</span><div><b>Destino y disponibilidad</b><small>La cama se filtra por el servicio actual del episodio</small></div><span class="manual-chip">Confirmación requerida</span></div>
<div class="destination-summary"><span>Servicio de destino propuesto</span><strong>${esc(selected.unit)}</strong><small>Una cama de otro servicio requiere un flujo de traslado; no se asignará desde este formulario.</small></div>
<div class="form-grid one-field"><label class="form-field"><span>Cama disponible</span><select name="bed_id" required ${availableBeds.length?"":"disabled"}>${availableBeds.length?'<option value="" disabled selected>Selecciona una cama disponible</option>':''}${availableBeds.map(b=>`<option value="${esc(b.id)}">${esc(b.id)} · ${esc(b.unit)} · Disponible</option>`).join("")||'<option value="">No hay camas disponibles en este servicio</option>'}</select><small>${availableBeds.length?availableBeds.length+" cama(s) disponible(s) en el servicio.": "Actualiza inventario o gestiona el traslado mediante el proceso autorizado."}</small></label></div>
<label class="review-check"><input type="checkbox" name="destination_confirmed" required><span>He verificado el destino y la disponibilidad antes de asignar la cama.</span></label>
<div class="form-actions"><div><b>Antes de registrar</b><small>Los tres bloques de revisión son obligatorios. La operación solo modifica el entorno DEMO.</small></div><button class="primary-btn" type="submit" ${availableBeds.length?"":"disabled"}>Registrar admisión <span>→</span></button></div>
<div id="admission-feedback" class="admission-feedback" aria-live="polite"></div>
</form>
<div class="provenance-note"><b>Procedencia y límites del autollenado</b><p>Identidad, edad, sexo, referencia y episodio provienen del padrón sintético. Tipo de admisión, procedencia y cama requieren selección y confirmación humana. Esta versión no lee documentos, no usa OCR/IA y no consulta un HIS/EHR externo.</p></div>
${structuredSourceImportWorkspace()}
</section>`;
}
function structuredSourceImportWorkspace(){
const labels={name:"Nombre",age:"Edad",sex:"Sexo registrado",encounter:"Episodio",service:"Servicio"};
const fields=(intakePreview?.fields||[]).map(item=>{
const state=item.comparison==="match"?"match":"discrepancy";
const stateLabel=item.comparison==="match"?"Coincide con el padrón DEMO":"Discrepancia · requiere conciliación";
return '<article class="source-result '+state+'"><div class="source-result-head"><b>'+esc(labels[item.field]||item.field)+'</b><span class="source-state">'+stateLabel+'</span></div><div class="source-value-grid"><div><small>Valor candidato</small><strong>'+esc(item.candidate_value)+'</strong></div><div><small>Valor actual</small><strong>'+esc(item.current_value)+'</strong></div></div><div class="source-meta"><span>'+esc(item.provenance.source_system)+'</span><span>'+esc(item.provenance.source_record_id)+'</span><span>Versión '+esc(item.provenance.source_record_version)+'</span><span>'+esc(item.provenance.retrieved_at)+'</span></div><small class="candidate-state">Estado: candidato · pendiente de revisión humana</small></article>';
}).join("");
const preview=intakePreview?'<div class="source-preview"><div class="source-preview-head"><b>Resultado de comparación</b><span class="source-pending">Pendiente de revisión</span></div><p>Referencia '+esc(intakePreview.patient_reference)+' · '+fields.length+' campo(s) recibidos. Ningún valor se aplicó al registro.</p><div class="source-results">'+fields+'</div></div>':'<div class="source-empty">Carga el JSON sintético de ejemplo para comparar valores y procedencia por campo.</div>';
return '<section class="source-import-panel"><div class="source-import-heading"><div><span class="eyebrow">ADAPTADOR ESTRUCTURADO · DEMO</span><h3>Comparar una fuente externa estructurada</h3><p>Importación JSON sintética con procedencia individual por campo. No es una conexión HIS/EHR activa.</p></div><a class="source-sample-link" href="/sample-intake-source.json" download>Descargar JSON de ejemplo ↓</a></div><div class="source-import-controls"><label class="source-file-label">Paquete JSON<input id="structured-source-file" type="file" accept=".json,application/json"></label><button id="analyze-structured-source" class="mini-btn" type="button">Analizar y comparar</button></div><div id="source-import-feedback" class="source-import-feedback" aria-live="polite"></div>'+preview+'<p class="source-import-boundary">Solo datos DEMO · máximo 8 KiB · no se guarda el archivo · no se actualiza el expediente · coincidencia no equivale a identidad verificada.</p></section>';
}
function table(title,sub,headers,rows){return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2><p>${sub}</p></div><span class="panel-count">${rows.length} registros</span></div><div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")||`<tr><td colspan="${headers.length}" class="empty">Sin registros disponibles</td></tr>`}</tbody></table></div></section>`;}
function demoIntegrationPanel(manifest){
const operations=manifest.workspaces.hospitalOperations;
const campus=manifest.workspaces.syntheticHospital;
const canReset=["director","it_admin"].includes(role);
return `<section class="panel"><div class="panel-head"><div><h2>Entorno MEDFLOW integrado</h2><p>Los dos espacios DEMO originales siguen en memoria; Operación hospitalaria durable usa PostgreSQL en un esquema sintético aislado.</p></div><span class="live-tag">SERVIDOR COMPARTIDO</span></div><div class="two-col"><section class="callout"><b>Centro de operaciones hospitalarias</b><p>${esc(operations.institution)} · ${esc(operations.patientRecords)} referencias sintéticas · ${esc(operations.bedRecordsInSample)} registros de cama en muestra · ${esc(operations.activeTasks)} tareas activas.</p><p><a class="mini-btn" href="/">Abrir centro de mando</a></p></section><section class="callout"><b>Campus y simulación 2.5D</b><p>${esc(campus.institution)} · ${esc(campus.modeledBeds)} camas modeladas · ${esc(campus.trackedSyntheticPatients)} pacientes sintéticos · ${esc(campus.buildings)} edificios · ${esc(campus.networkSites)} nodos de red.</p><p><a class="mini-btn" href="/synthetic-hospital.html">Abrir hospital sintético ↗</a></p></section></div><div class="control-row"><span class="check">✓</span> El centro de mando y el campus comparten el proceso y el reinicio base; Operación sintética durable conserva sus encuentros en PostgreSQL.</div><div class="control-row"><span class="check">✓</span> Los conjuntos históricos del centro de mando y campus no se sincronizan automáticamente con el esquema operativo persistido; la vista de PostgreSQL se muestra por separado.</div><div class="control-row"><span class="check">✓</span> Sin escritura al Core clínico PostgreSQL ni a sistemas hospitalarios externos.</div>${canReset?`<div class="callout"><b>Control de demostración</b><p>Restablece solo el centro de mando y el campus DEMO en memoria. No elimina encuentros ni camas del módulo Operación sintética durable.</p><button id="demo-reset-environment" class="mini-btn" type="button">Reiniciar espacios base</button><span id="demo-reset-feedback" role="status"></span></div>`:""}</section>`;
}
function syntheticOperationsPanel(data){
if(!data)return `<section class="panel"><div class="panel-head"><div><h2>Censo operativo persistido</h2><p>La fuente PostgreSQL aislada no está disponible en este modo de ejecución.</p></div><span class="pill amber">NO CONFIGURADO</span></div><div class="callout"><b>Sin cifras operativas disponibles</b><p>El centro de mando no sustituye este censo con registros de memoria. Configura el esquema synthetic_demo para mostrar camas, encuentros y traslados persistidos.</p><p><a class="mini-btn" href="/synthetic-operations.html">Abrir operación sintética ↗</a></p></div></section>`;
const totals=data.totals||{};
const provenance=data.provenance||{};
const reconciliation=data.reconciliation||{};
const snapshot=provenance.period?.snapshotAt?new Date(provenance.period.snapshotAt).toLocaleString("es-MX"):"No disponible";
const discrepancies=Number(reconciliation.bedStatusDiscrepancies??-1);
const consistency=discrepancies===0&&Number(reconciliation.occupiedBeds)===Number(reconciliation.activeBedAssignments)
  ? "Inventario y asignaciones conciliados"
  : "Conciliación pendiente: revisar cama y asignación antes de interpretar el censo";
const sourceTables=Array.isArray(provenance.sourceTables)?provenance.sourceTables.join(", "):"synthetic_demo";
return `<section class="panel"><div class="panel-head"><div><h2>Censo operativo persistido</h2><p>Fuente canónica de demostración para camas, encuentros activos y traslados de los tres hospitales.</p></div><span class="live-tag">POSTGRESQL · SYNTHETIC_ONLY</span></div>
<div class="metric-grid compact">
${metric("Hospitales",totals.hospitals??0,"Perfiles persistidos","▦")}
${metric("Camas de inventario",totals.inventoryBeds??0,"Registros de synthetic_demo.beds","▥")}
${metric("Camas ocupadas",totals.occupiedBeds??0,"Estado persistido","●")}
${metric("Camas disponibles",totals.availableBeds??0,"Estado persistido","＋")}
${metric("Encuentros activos",totals.activeEncounters??0,"Excluye egresados y cancelados","⇄")}
${metric("Traslados únicos",totals.transfers??0,"Una fila por traslado","↗")}
</div><div class="callout"><b>Procedencia y conciliación</b><p>${esc(consistency)} · ${discrepancies<0?"sin reporte":discrepancies+" discrepancia(s) de cama"}.</p><p>Proyección: ${esc(provenance.projectionVersion||"synthetic-operations-overview.v1")} · corte: ${esc(snapshot)} · tablas: ${esc(sourceTables)}.</p><p>Los 501 cupos de referencia describen perfiles sintéticos y no equivalen a una observación de capacidad institucional. El esquema no consulta ni escribe en el Core clínico.</p><p><a class="mini-btn" href="/synthetic-operations.html">Abrir el flujo hospitalario persistido ↗</a></p></div></section>`;
}
function syntheticNetworkPanel(data){
const hospitals=Array.isArray(data?.hospitals)?data.hospitals:[];
const network=data?.network||{};
const capacity=data?.capacity||{};
const cards=hospitals.map(h=>{
const referenceBeds=Number(h.capacity?.censableBeds??h.infrastructure?.censableBeds??0);
const inventory=h.bedInventory||{};
const municipality=h.municipality||"Municipio no especificado";
const provider=h.provider||"Institución no especificada";
return `<article class="network-hospital-card">
<div class="network-hospital-heading"><div><b>${esc(h.shortName||h.name||h.id)}</b><small>${esc(provider)} · ${esc(municipality)}</small></div><span class="network-state-tag">SINTÉTICO</span></div>
<div class="network-card-capacity"><strong>${referenceBeds.toLocaleString("es-MX")}</strong><span>camas de referencia del perfil</span></div>
<div class="network-card-stats"><div><small>Inventario modelado</small><b>${Number(inventory.total||0).toLocaleString("es-MX")}</b></div><div><small>Ocupadas en simulación</small><b>${Number(inventory.occupied||0).toLocaleString("es-MX")}</b></div><div><small>Disponibles en simulación</small><b>${Number(inventory.available||0).toLocaleString("es-MX")}</b></div></div>
</article>`;
}).join("");
return `<section class="panel network-overview-panel">
<div class="panel-head"><div><h2>Red hospitalaria · tres perfiles</h2><p>Vista agregada de la red simulada, independiente del censo del centro de mando.</p></div><span class="network-state-tag">MODELO SINTÉTICO</span></div>
<div class="network-summary">
<div><small>Hospitales modelados</small><strong>${Number(network.hospitalCount||hospitals.length).toLocaleString("es-MX")}</strong></div>
<div><small>Capacidad de referencia agregada</small><strong>${Number(capacity.censableBeds||0).toLocaleString("es-MX")}</strong></div>
<div><small>Traslados simulados registrados</small><strong>${Number(network.completedTransfers||0).toLocaleString("es-MX")}</strong></div>
</div>
<div class="network-hospital-grid">${cards}</div>
<div class="network-boundary-note"><b>Límite de interpretación.</b> Las camas de referencia conservan la procedencia del perfil; el inventario, ocupación y disponibilidad mostrados son estados generados por el modelo. No son un censo operativo observado y no se sincronizan con pacientes, camas o encuentros del otro espacio DEMO ni con el Core clínico institucional.</div>
</section>`;
}
function pisetPanel(data){
const epidemiology=data.overview||{};
const capacity=data.operational_capacity||{};
const totals=capacity.totals||{};
const hospitals=Array.isArray(capacity.hospitals)?capacity.hospitals:[];
const fmt=value=>value===null||value===undefined?"Suprimido / no disponible":Number(value).toLocaleString("es-MX");
const rows=hospitals.map(h=>{
 const values=h.measures||{};
 return `<tr><td><b>${esc(h.geography_label)}</b><small class="subline">${esc(h.geography_code)}</small></td><td>${esc(h.provider)}</td><td>${esc(h.municipality)}</td><td>${fmt(values.inventoryBeds)}</td><td>${fmt(values.occupiedBeds)}</td><td>${fmt(values.availableBeds)}</td><td>${fmt(values.activeEncounters)}</td><td>${esc(h.source_version)}</td></tr>`;
}).join("");
const snapshot=capacity.period?.start||"No disponible";
const statusLabel=capacity.status==="connected_live_aggregate"?"AGREGADO CONECTADO":capacity.status==="connected_live_aggregate_with_suppression"?"AGREGADO CON SUPRESIÓN":"NO CONECTADO";
const population=epidemiology.totals?.population;
const incident=epidemiology.totals?.incident_cases;
const rateCount=Array.isArray(epidemiology.disease_rates)?epidemiology.disease_rates.filter(x=>x.rate_per_100000!==null).length:0;
return `<div class="metric-grid compact">
${metric("Camas de inventario",fmt(totals.inventoryBeds),"Denominador de capacidad · no poblacional","▥")}
${metric("Ocupadas",fmt(totals.occupiedBeds),"Conteo agregado con supresión","●")}
${metric("Disponibles",fmt(totals.availableBeds),"Conteo agregado con supresión","＋")}
${metric("Encuentros activos",fmt(totals.activeEncounters),"Conteo agregado con supresión","⇄")}
</div>
<section class="panel"><div class="panel-head"><div><h2>PISET · Capacidad hospitalaria sintética</h2><p>Proyección SQL de solo lectura desde la fuente canónica PostgreSQL de operaciones.</p></div><span class="live-tag">${esc(statusLabel)}</span></div>
<div class="table-wrap"><table><thead><tr><th>Hospital</th><th>Institución</th><th>Municipio</th><th>Inventario</th><th>Ocupadas</th><th>Disponibles</th><th>Encuentros</th><th>Versión</th></tr></thead><tbody>${rows||`<tr><td colspan="8" class="empty">No hay agregados operativos conectados.</td></tr>`}</tbody></table></div>
<div class="callout"><b>Procedencia y denominador</b><p>Proyección ${esc(capacity.projection_version||"No disponible")} · esquema ${esc(capacity.source_schema||"No conectado")} · corte ${esc(snapshot)} · geografía ${esc(capacity.geography?.level||"No disponible")}.</p><p>Denominador: ${esc(capacity.denominator?.measure||"No disponible")} = ${fmt(capacity.denominator?.value)} camas inventariadas. No equivale a población expuesta; no se calcula tasa epidemiológica con este denominador.</p><p>Privacidad: umbral mínimo ${fmt(capacity.privacy?.minimum_cell_size)}; supresión complementaria: ${esc((capacity.privacy?.suppressed_measures||[]).join(", ")||"No aplicada")}. No se exponen campos a nivel paciente.</p></div>
</section>
<section class="panel"><div class="panel-head"><div><h2>Indicadores epidemiológicos de demostración</h2><p>Conjunto sintético independiente; no se mezcla con el censo operativo de hospitales.</p></div><span class="pill gray">DEMO_SYNTHETIC</span></div>
<div class="metric-grid compact">
${metric("Población de muestra",fmt(population),"Denominador del conjunto sintético independiente","◎")}
${metric("Casos incidentes de muestra",fmt(incident),"Requieren definición de caso y denominador compatibles","＋")}
${metric("Tasas calculadas",fmt(rateCount),"Solo filas con denominador único y compatible","↗")}
${metric("Calidad de agregación",esc(epidemiology.aggregation_state||"No disponible"),"No es vigilancia epidemiológica real","◇")}
</div><p class="network-boundary-note">Los datos de población y casos de esta sección son muestras sintéticas preexistentes de PISET. La conexión operativa aporta exclusivamente capacidad y flujo agregado; no genera diagnósticos, casos ni incidencia.</p></section>`;
}


function workforcePanel(data){
const totals=data.totals||{};
const provenance=data.provenance||{};
const date=data.period?.shiftDate||"No disponible";
const rows=(data.hospitals||[]).flatMap(hospital=>(hospital.services||[]).flatMap(service=>(service.shifts||[]).flatMap(shift=>(shift.roles||[]).map(item=>`<tr><td><b>${esc(hospital.shortName)}</b><small class="subline">${esc(hospital.provider)}</small></td><td>${esc(service.serviceCode)} · ${esc(service.serviceName)}</td><td>${esc(shift.shiftLabel)}<small class="subline">${esc(shift.startsAt)}–${esc(shift.endsAt)}${shift.endsNextDay?" (+1 día)":""}</small></td><td>${esc(item.roleCode)}</td><td>${Number(item.assignedPositions).toLocaleString("es-MX")}</td><td>${Number(item.plannedPositions).toLocaleString("es-MX")}</td><td>${Number(item.unfilledPositions).toLocaleString("es-MX")}</td><td>${Number(item.absentPositions).toLocaleString("es-MX")}</td></tr>`))));
const coverage=totals.coveragePercent===null||totals.coveragePercent===undefined?"No calculable":Number(totals.coveragePercent).toFixed(1)+"%";
return `<div class="metric-grid compact">
${metric("Personal registrado",Number(totals.registeredStaffCount||0).toLocaleString("es-MX"),"Miembros del roster sintético","♙")}
${metric("Posiciones asignadas",Number(totals.assignedPositions||0).toLocaleString("es-MX"),"Programación persistida para ${esc(date)}","✓")}
${metric("Meta del escenario",Number(totals.plannedPositions||0).toLocaleString("es-MX"),"Parámetro sintético, no plantilla normativa","◎")}
${metric("Posiciones sin cubrir",Number(totals.unfilledPositions||0).toLocaleString("es-MX"),"Meta menos asignaciones efectivas","!")}
${metric("Cobertura del escenario",coverage,"Asignadas / planeadas · no suficiencia clínica","%")}
</div>
<section class="panel"><div class="panel-head"><div><h2>Workforce · roster y turnos sintéticos</h2><p>Fuente PostgreSQL ${esc(data.sourceSchema)} · fecha de turno ${esc(date)} · corte ${esc(provenance.snapshotAt||"No disponible")}</p></div><span class="live-tag">SYNTHETIC_ONLY · PERSISTENTE</span></div>
<div class="table-wrap"><table><thead><tr><th>Hospital</th><th>Servicio</th><th>Turno</th><th>Rol</th><th>Asignadas</th><th>Meta</th><th>Vacantes</th><th>Ausencias</th></tr></thead><tbody>${rows.join("")||`<tr><td colspan="8" class="empty">No hay proyecciones de Workforce.</td></tr>`}</tbody></table></div>
<div class="callout"><b>Procedencia, alcance y límites</b><p>Proyección ${esc(data.projectionVersion||"No disponible")} · tablas: ${esc((provenance.sourceTables||[]).join(", "))} · método: ${esc(provenance.method||"No disponible")}.</p><p>La meta proviene de ${esc(provenance.targetBasis||"un escenario sintético")}. No equivale a una plantilla real, norma de personal, asistencia observada, credencial profesional ni prueba de cobertura segura.</p><p>El roster no consulta ni escribe el registro institucional de identidad o el módulo Workforce del Core clínico. Los identificadores mostrados son referencias ficticias.</p></div></section>`;
}
function workforceUnavailablePanel(message){
return `<section class="panel"><div class="panel-head"><div><h2>Workforce DEMO</h2><p>La proyección persistida no está disponible.</p></div><span class="pill amber">NO CONFIGURADO</span></div><div class="callout"><b>Sin cifras de plantilla</b><p>${esc(message||"Configura la base de datos sintética dedicada.")}</p><p>El módulo no sustituye la fuente PostgreSQL con filas heredadas en memoria.</p></div></section>`;
}

async function render(){
const [taskBoard,syntheticOperations]=await Promise.all([
  api("/api/synthetic-operations/tasks").catch(()=>null),
  api("/api/synthetic-operations/overview").catch(()=>null)
]);
const tasks=Array.isArray(taskBoard?.tasks)?taskBoard.tasks:[];
const needsPatients=syntheticOperations&&["patient-flow","clinical"].includes(page);
const patients=needsPatients?await api("/api/synthetic-operations/patients"):[];
let beds=[];
if(syntheticOperations&&page==="beds")beds=await api("/api/synthetic-operations/beds");
let html="";
if(page==="overview"){
html=syntheticOperationsPanel(syntheticOperations);
html+=`<section class="panel"><div class="panel-head"><div><h2>Fronteras de integración</h2><p>El censo principal ya no combina cifras operativas de bases incompatibles.</p></div><span class="pill gray">ALCANCE EXPLÍCITO</span></div>
<div class="control-row"><span class="check">✓</span> El censo de camas y encuentros activos proviene de PostgreSQL synthetic_demo; pacientes y camas se consultan en las mismas tablas operativas.</div>
<div class="control-row"><span class="check">✓</span> El campus 2.5D permanece como simulación independiente y no se suma al inventario persistido ni a la ocupación del centro de mando.</div>
<div class="control-row"><span class="check">✓</span> Workforce usa un roster y una programación sintéticos persistidos en synthetic_demo; no comparte identidades ni credenciales con el Core institucional.</div>
<div class="control-row"><span class="check">✓</span> PISET y los demás espacios auxiliares conservan sus propias fronteras de datos y denominadores.</div>
<div class="control-row"><span class="check">✓</span> No existe lectura ni escritura del expediente clínico institucional desde este entorno sintético.</div></section>`;
}else if(page==="patient-flow"){
if(!syntheticOperations){html=syntheticOperationsPanel(null);}
else{
const assigned=patients.filter(p=>p.bed_id).length;
const unassigned=patients.length-assigned;
const urgent=patients.filter(p=>Number(p.triage_acuity)<=2).length;
html=`<div class="metric-grid compact">${metric("Encuentros activos",patients.length,"Censo PostgreSQL","◎")}${metric("Con cama asignada",assigned,"Asignación activa persistida","▥")}${metric("Sin cama asignada",unassigned,"Requiere revisión operativa","＋")}${metric("Triage 1–2",urgent,"Prioridad sintética; no diagnóstico","!")}</div>`;
html+=table("Censo activo de encuentros","Una fila por encuentro activo · identificadores sintéticos · sin expediente clínico institucional",["Paciente / encuentro","Hospital","Servicio","Cama","Estado","Triage"],patientRows(patients));
html+=`<section class="panel"><div class="callout"><b>Recorrido y transiciones</b><p>El registro, asignación de cama, observaciones, evolución, interconsulta simulada, revisión no profesional, traslado y egreso se ejecutan en el módulo persistido.</p><p><a class="mini-btn" href="/synthetic-operations.html">Abrir operación hospitalaria ↗</a></p></div></section>`;
}
}else if(page==="tasks"){
if(!taskBoard){
html+=`<section class="panel"><div class="panel-head"><div><h2>Bandeja de trabajo persistida</h2><p>La fuente PostgreSQL sintética no está disponible.</p></div><span class="pill amber">NO CONFIGURADO</span></div><div class="callout"><b>Sin tareas operativas disponibles</b><p>MEDFLOW no sustituye la bandeja persistida con tareas heredadas en memoria. Inicia el entorno DEMO con PostgreSQL para habilitar este módulo.</p></div></section>`;
}else{
const counts=taskBoard.counts||{};
html+=`<div class="metric-grid compact">${metric("Tareas abiertas",counts.open??0,"Pendientes de iniciar","☷")}${metric("En proceso",counts.inProgress??0,"Trabajo activo","◷")}${metric("Bloqueadas",counts.blocked??0,"Requieren coordinación","!")}${metric("Cerradas",counts.completed??0,"Completadas en el historial","✓")}</div>`;
html+=table("Bandeja de trabajo persistida","Fuente PostgreSQL synthetic_demo · acciones versionadas e idempotentes · roles DEMO sin autoridad institucional",["Actividad","Referencia / hospital","Responsable","Prioridad","Estado","Acción"],taskRows(tasks));
html+=`<section class="panel"><div class="callout"><b>Procedencia y control</b><p>Proyección ${esc(taskBoard.projectionVersion||"medflow.synthetic-task-queue.v1")} · fuente ${esc(taskBoard.sourceSchema||"synthetic_demo")} · tareas ${tasks.length} · corte ${esc(taskBoard.snapshotAt?new Date(taskBoard.snapshotAt).toLocaleString("es-MX"):"No disponible")}.</p><p>Cada transición conserva actor DEMO, versión y evento append-only. Dirección y Administración TI pueden reasignar; los demás perfiles solo actualizan tareas asignadas a su rol.</p><p>Las tareas son escenarios sintéticos; no representan órdenes clínicas ni sustituyen workflows institucionales autorizados.</p></div></section>`;
}
}else if(page==="beds"){
if(!syntheticOperations){html=syntheticOperationsPanel(null);}
else{
const occupied=beds.filter(b=>b.status==="occupied").length;
const available=beds.filter(b=>b.status==="available").length;
const other=beds.length-occupied-available;
html=`<div class="metric-grid compact">${metric("Camas inventariadas",beds.length,"Inventario PostgreSQL","▥")}${metric("Ocupadas",occupied,"Asignación activa","●")}${metric("Disponibles",available,"Estado persistido","＋")}${metric("No asignables",other,"Reserva, limpieza o mantenimiento","◷")}</div><div class="bed-grid">${beds.map(b=>`<article class="bed-card"><div class="bed-top"><b>${esc(b.bed_code)}</b>${status(b.status)}</div><span>${esc(b.hospital_short_name)} · ${esc(b.service_name)}</span><strong>${esc(b.patient_reference||"Sin encuentro activo")}</strong><small>${b.assigned_at?"Asignada desde "+esc(new Date(b.assigned_at).toLocaleString("es-MX")):"Sin asignación activa"}</small></article>`).join("")}</div>`;
}
}else if(page==="clinical"){
if(!syntheticOperations){html=syntheticOperationsPanel(null);}
else{
html+=`<div class="notice"><b>Vista de demostración no clínica.</b> Se muestran referencias sintéticas de encuentros y su estado operativo. No contiene diagnósticos, decisiones terapéuticas ni atestaciones profesionales.</div>`;
html+=table("Encuentros sintéticos activos","La fuente es synthetic_demo; esta vista no es un expediente clínico",["Paciente / encuentro","Hospital","Servicio","Estado","Triage"],patientRows(patients));
}
}else if(page==="governance"){
const g=await api("/api/governance");
html+=`<div class="metric-grid compact">${metric("Eventos visibles",g.audit_events,"Actividad sintética","◇")}${metric("Entorno","DEMO","Sin datos identificables","⌑")}${metric("Fuentes autoritativas","Por configurar","No conectadas a sistemas reales","⇄")}${metric("Persistencia","Temporal","Memoria del proceso","◷")}</div><div class="two-col"><section class="panel"><div class="panel-head"><div><h2>Integraciones institucionales</h2><p>Estado explícito de conectores</p></div></div>${g.integrations.map(i=>`<div class="integration-row"><span>${esc(i.name)}</span>${status(i.state==="simulado"?"in_progress":"blocked")}</div>`).join("")}</section><section class="panel"><div class="panel-head"><div><h2>Controles activos</h2><p>Límites del prototipo</p></div></div>${g.controls.map(c=>`<div class="control-row"><span class="check">✓</span>${esc(c)}</div>`).join("")}</section></div>`;
}else if(page==="workforce"){
try{
const workforce=await api("/api/synthetic-operations/workforce");
html=workforcePanel(workforce);
}catch(error){
html=workforceUnavailablePanel(error.message);
}
}else if(page==="intelligence"){
const piset=await api("/api/piset/overview");
html=pisetPanel(piset);
}else if(["diagnostics","pharmacy","supply","finance","facilities"].includes(page)){
const ws=await api("/api/workspaces/"+page);
html+=table(ws.title,ws.description,ws.columns,ws.rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join("")}</tr>`));
}
$("#content").innerHTML=html;
$("#content").querySelectorAll("[data-task]").forEach(b=>{b.addEventListener("click",()=>manageTask(b.dataset.task));});
const demoResetButton=$("#demo-reset-environment");
if(demoResetButton)demoResetButton.addEventListener("click",resetDemoEnvironment);
const patientSelect=$("#admission-patient");
if(patientSelect)patientSelect.addEventListener("change",()=>{admissionPatientId=patientSelect.value;admissionNotice=null;intakePreview=null;render().catch(e=>{$("#content").innerHTML=`<div class="notice error">${esc(e.message)}</div>`;});});
const admissionForm=$("#admission-form");
if(admissionForm)admissionForm.addEventListener("submit",submitAdmission);
const resetAdmission=$("#admission-reset");
if(resetAdmission)resetAdmission.addEventListener("click",()=>{admissionNotice=null;intakePreview=null;admissionPatientId="DEMO-003";render();});
const analyzeSource=$("#analyze-structured-source");
if(analyzeSource)analyzeSource.addEventListener("click",analyzeStructuredSource);
}
async function resetDemoEnvironment(){
if(!confirm("¿Reiniciar solo el centro de mando y el campus DEMO en memoria? Los encuentros del módulo Operación sintética durable no se eliminarán."))return;
const button=$("#demo-reset-environment");
const feedback=$("#demo-reset-feedback");
button.disabled=true;
feedback.textContent=" Reiniciando…";
try{
await api("/api/demo/reset",{method:"POST",body:JSON.stringify({})});
admissionNotice=null;
intakePreview=null;
admissionPatientId="DEMO-003";
await render();
}catch(error){
feedback.textContent=" "+error.message;
button.disabled=false;
}
}
async function analyzeStructuredSource(){
const input=$("#structured-source-file");
const feedback=$("#source-import-feedback");
const file=input?.files?.[0];
if(!file){feedback.textContent="Selecciona primero un archivo JSON.";feedback.className="source-import-feedback error";return;}
if(file.size>8192){feedback.textContent="El archivo supera el límite de 8 KiB.";feedback.className="source-import-feedback error";return;}
try{
const parsed=JSON.parse(await file.text());
if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error("El archivo debe contener un objeto JSON.");
const payload={...parsed,target_patient_id:admissionPatientId};
intakePreview=await api("/api/intake/import-preview",{method:"POST",body:JSON.stringify(payload)});
await render();
}catch(error){
intakePreview=null;
feedback.textContent=error.message||"No fue posible analizar el archivo.";
feedback.className="source-import-feedback error";
}
}
async function submitAdmission(event){
event.preventDefault();
const form=event.currentTarget;
const feedback=$("#admission-feedback");
const submit=form.querySelector('button[type="submit"]');
const values=new FormData(form);
const payload={
patient_id:values.get("patient_id"),
bed_id:values.get("bed_id"),
admission_type:values.get("admission_type"),
origin:values.get("origin"),
identity_confirmed:values.get("identity_confirmed")==="on",
destination_confirmed:values.get("destination_confirmed")==="on",
administrative_data_confirmed:values.get("administrative_data_confirmed")==="on"
};
submit.disabled=true;
submit.textContent="Registrando…";
try{
const result=await api("/api/admissions",{method:"POST",body:JSON.stringify(payload)});
admissionNotice=result.patient.id+" · cama "+result.bed.id;
admissionPatientId=result.patient.id;
await render();
}catch(error){
feedback.textContent=error.message;
feedback.className="admission-feedback error";
submit.disabled=false;
submit.innerHTML='Registrar admisión <span>→</span>';
}
}
async function manageTask(id){const board=await api("/api/synthetic-operations/tasks");const task=board.tasks.find(item=>item.id===id);if(!task)return;const next=task.status==="open"?"in_progress":task.status==="blocked"?"in_progress":task.status==="in_progress"?"completed":null;if(!next)return;if(!confirm(`¿Cambiar "${task.title}" a "${next}"? Esta transición quedará registrada en PostgreSQL sintético.`))return;try{await api("/api/synthetic-operations/tasks/"+encodeURIComponent(id),{method:"PATCH",body:JSON.stringify({expectedVersion:task.recordVersion,status:next,reasonCode:"demo_user_action",idempotencyKey:"task-update-"+crypto.randomUUID()})});await render();}catch(e){alert(e.message);}}
async function setRole(next){role=next;session=await api("/api/session");const select=$("#role-select");select.value=role;$("#avatar").textContent=roleLabels[role].split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase();drawNav();const allowed=session.modules;if(!allowed.includes(page))page="overview";await setPage(page);}
function drawNav(){const allowed=session?.modules||["overview"];$("#navigation").innerHTML=navItems.filter(n=>allowed.includes(n[0])).map(n=>`<button class="nav-item ${page===n[0]?"active":""}" data-page="${n[0]}"><span>${n[1]}</span>${n[2]}</button>`).join("");$("#navigation").querySelectorAll("button").forEach(b=>{b.addEventListener("click",()=>setPage(b.dataset.page));});}
async function setPage(next){page=next;const p=pages[page];$("#page-title").textContent=p[0];$("#page-crumb").textContent=p[0];$("#eyebrow").textContent=p[1];$("#page-description").textContent=p[2];drawNav();try{await render();}catch(e){$("#content").innerHTML=`<div class="notice error">${esc(e.message)}</div>`;}}
function clock(){const d=new Date();$("#clock").textContent=new Intl.DateTimeFormat("es-MX",{weekday:"long",day:"2-digit",month:"long",hour:"2-digit",minute:"2-digit"}).format(d);}
async function boot(){const h=await fetch("/api/health").then(r=>r.json());if(h.data?.status!=="ok")throw new Error("API no disponible");$("#role-select").innerHTML=Object.entries(roleLabels).map(([k,v])=>`<option value="${k}">${v}</option>`).join("");$("#role-select").addEventListener("change",e=>setRole(e.target.value));clock();setInterval(clock,30000);await setRole("director");}
boot().catch(e=>{$("#content").innerHTML=`<div class="notice error">No fue posible iniciar MEDFLOW: ${esc(e.message)}</div>`;});
