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
let role="director",page="overview",session=null;
async function api(path,options={}){const r=await fetch(path,{...options,headers:{"content-type":"application/json","x-demo-role":role,...options.headers}});const j=await r.json();if(!r.ok)throw new Error(j.error?.message||"Error de servicio");return j.data;}
function esc(v=""){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function status(s){const map={open:["Pendiente","amber"],in_progress:["En proceso","blue"],blocked:["Bloqueada","red"],completed:["Completada","green"],occupied:["Ocupada","blue"],available:["Disponible","green"],cleaning:["Limpieza","amber"],reserved:["Reservada","purple"]};const x=map[s]||[s,"gray"];return `<span class="pill ${x[1]}">${x[0]}</span>`;}
function metric(label,value,detail,icon){return `<article class="metric"><div class="metric-top"><span>${label}</span><i>${icon}</i></div><strong>${value}</strong><small>${detail}</small></article>`;}
function taskRows(tasks){return tasks.map(t=>`<tr><td><b>${esc(t.title)}</b><small class="subline">${esc(t.id)} · ${esc(t.kind)}</small></td><td>${esc(t.patient)}</td><td>${esc(t.owner)}</td><td><span class="priority ${t.priority==="Crítica"?"critical":t.priority==="Alta"?"high":"normal"}">${esc(t.priority)}</span></td><td>${status(t.status)}</td><td><button class="mini-btn" data-task="${esc(t.id)}">Gestionar</button></td></tr>`).join("");}
function patientRows(patients){return patients.map(p=>`<tr><td><b>${esc(p.name)}</b><small class="subline">${esc(p.id)} · ${esc(p.encounter)}</small></td><td>${esc(p.unit)}</td><td>${esc(p.bed)}</td><td>${esc(p.status)}</td><td><span class="priority ${p.risk==="Alto"?"high":"normal"}">${esc(p.risk)}</span></td><td><div class="progress"><span style="width:${p.completeness}%"></span></div><small class="subline">${p.completeness}% documentación</small></td></tr>`).join("");}
function table(title,sub,headers,rows){return `<section class="panel"><div class="panel-head"><div><h2>${title}</h2><p>${sub}</p></div><span class="panel-count">${rows.length} registros</span></div><div class="table-wrap"><table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")||`<tr><td colspan="${headers.length}" class="empty">Sin registros disponibles</td></tr>`}</tbody></table></div></section>`;}
async function render(){
const [overview,tasks,patients]=await Promise.all([api("/api/overview"),api("/api/tasks"),api("/api/patients")]);
let html="";
if(page==="overview"){
const m=overview.metrics;
html=`<div class="metric-grid">${metric("Camas ocupadas",m.occupied_beds+"/"+m.total_beds,"79% de ocupación","▥")}${metric("Pacientes en espera",m.ed_waiting,"Urgencias y admisión","◷")}${metric("Admisiones del día",m.admissions_today,"Corte operativo DEMO","＋")}${metric("Pendientes activos",m.open_tasks,"Con responsable asignado","☷")}${metric("Alertas por reconocer",m.critical_alerts,"Requieren revisión del equipo","!")}${metric("Documentación",m.documentation_completion+"%","Indicador de completitud","▤")}</div>
<div class="two-col"><section class="panel"><div class="panel-head"><div><h2>Actividad reciente</h2><p>Eventos registrados en el entorno de demostración</p></div><span class="live-tag">EN VIVO · DEMO</span></div><div class="timeline">${overview.activity.map(a=>`<div class="timeline-item"><span class="timeline-dot"></span><div><div class="timeline-title">${esc(a.title)}</div><p>${esc(a.detail)}</p><small>${esc(a.time)} · ${esc(a.actor)}</small></div></div>`).join("")}</div></section>
<section class="panel"><div class="panel-head"><div><h2>Rendimiento operativo</h2><p>Indicadores de la institución</p></div></div><div class="progress-block"><div><span>Ocupación hospitalaria</span><b>79%</b></div><div class="bar"><i style="width:79%"></i></div></div><div class="progress-block"><div><span>Completitud documental</span><b>86%</b></div><div class="bar"><i style="width:86%"></i></div></div><div class="progress-block"><div><span>Resolución de pendientes</span><b>68%</b></div><div class="bar"><i style="width:68%"></i></div></div><div class="callout"><b>Orquestación integrada</b><p>Los eventos de admisión, camas y tareas se reflejan en una misma vista operativa.</p></div></section></div>`;
html+=table("Pendientes que requieren atención","Cola priorizada de trabajo institucional",["Actividad","Referencia","Responsable","Prioridad","Estado",""],tasks.filter(t=>t.status!=="completed").slice(0,4).map(t=>{return document.createElement("tr"),null;}));
html=html.replace(/<tbody>.*?<\/tbody>/s, `<tbody>${taskRows(tasks.filter(t=>t.status!=="completed").slice(0,4))}</tbody>`);
}else if(page==="patient-flow"){
html=`<div class="metric-grid compact">${metric("En seguimiento",patients.length,"Pacientes DEMO","◎")}${metric("Admisión pendiente",patients.filter(p=>p.status.includes("pendiente")).length,"Requiere completar flujo","＋")}${metric("Riesgo alto",patients.filter(p=>p.risk==="Alto").length,"Señal informativa no diagnóstica","!")}${metric("Documentación promedio",Math.round(patients.reduce((a,p)=>a+p.completeness,0)/patients.length)+"%","Completitud de campos","▤")}</div>`;
html+=table("Censo y recorrido del paciente","Identificadores ficticios · estado operativo y pendientes",["Paciente / episodio","Servicio","Cama","Estado","Nivel de atención","Expediente"],patientRows(patients));
}else if(page==="tasks"){
html+=table("Bandeja institucional de tareas","Actualiza el estado para demostrar el flujo de trabajo",["Actividad","Referencia","Responsable","Prioridad","Estado","Acción"],taskRows(tasks));
}else if(page==="beds"){
const beds=await api("/api/beds");
html+=`<div class="metric-grid compact">${metric("Total de camas",beds.length,"Muestra del inventario DEMO","▥")}${metric("Ocupadas",beds.filter(b=>b.status==="occupied").length,"Con episodio asociado","●")}${metric("Disponibles",beds.filter(b=>b.status==="available").length,"Listas para asignación","＋")}${metric("En proceso",beds.filter(b=>["cleaning","reserved"].includes(b.status)).length,"Limpieza o reserva","◷")}</div><div class="bed-grid">${beds.map(b=>`<article class="bed-card"><div class="bed-top"><b>${esc(b.id)}</b>${status(b.status)}</div><span>${esc(b.unit)}</span><strong>${esc(b.patient||"Sin paciente asignado")}</strong><small>${b.since?"Desde "+esc(b.since):"Disponible"}</small></article>`).join("")}</div>`;
}else if(page==="clinical"){
html+=`<div class="notice"><b>Área clínica de demostración.</b> Los siguientes registros son ejemplos sintéticos. No constituyen notas clínicas reales ni recomendaciones médicas.</div>`;
html+=table("Episodios con documentación","Separación entre captura, borrador y validación profesional",["Paciente / episodio","Servicio","Estado","Nivel de documentación","Pendiente"],patients.map(p=>`<tr><td><b>${esc(p.name)}</b><small class="subline">${esc(p.encounter)}</small></td><td>${esc(p.unit)}</td><td>${esc(p.status)}</td><td><div class="progress"><span style="width:${p.completeness}%"></span></div><small class="subline">${p.completeness}% · indicador de completitud</small></td><td>${esc(p.pending)}</td></tr>`)); 
}else if(page==="governance"){
const g=await api("/api/governance");
html+=`<div class="metric-grid compact">${metric("Eventos visibles",g.audit_events,"Actividad sintética","◇")}${metric("Entorno","DEMO","Sin datos identificables","⌑")}${metric("Fuentes autoritativas","Por configurar","No conectadas a sistemas reales","⇄")}${metric("Persistencia","Temporal","Memoria del proceso","◷")}</div><div class="two-col"><section class="panel"><div class="panel-head"><div><h2>Integraciones institucionales</h2><p>Estado explícito de conectores</p></div></div>${g.integrations.map(i=>`<div class="integration-row"><span>${esc(i.name)}</span>${status(i.state==="simulado"?"in_progress":"blocked")}</div>`).join("")}</section><section class="panel"><div class="panel-head"><div><h2>Controles activos</h2><p>Límites del prototipo</p></div></div>${g.controls.map(c=>`<div class="control-row"><span class="check">✓</span>${esc(c)}</div>`).join("")}</section></div>`;
}
else if(["diagnostics","pharmacy","workforce","supply","finance","facilities","intelligence"].includes(page)){
const ws=await api("/api/workspaces/"+page);
html+=table(ws.title,ws.description,ws.columns,ws.rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join("")}</tr>`));
}
}
$("#content").innerHTML=html;
$("#content").querySelectorAll("[data-task]").forEach(b=>b.addEventListener("click",()=>manageTask(b.dataset.task)));
}
async function manageTask(id){const tasks=await api("/api/tasks");const task=tasks.find(t=>t.id===id);if(!task)return;const next=task.status==="completed"?"open":task.status==="open"?"in_progress":"completed";if(!confirm(`¿Cambiar "${task.title}" a "${next}"? (Demostración)`))return;try{await api("/api/tasks/"+id,{method:"PATCH",body:JSON.stringify({status:next,note:"Cambio desde interfaz DEMO"})});await render();}catch(e){alert(e.message);}}
async function setRole(next){role=next;session=await api("/api/session");const select=$("#role-select");select.value=role;$("#avatar").textContent=roleLabels[role].split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase();drawNav();const allowed=session.modules;if(!allowed.includes(page))page="overview";await setPage(page);}
function drawNav(){const allowed=session?.modules||["overview"];$("#navigation").innerHTML=navItems.filter(n=>allowed.includes(n[0])).map(n=>`<button class="nav-item ${page===n[0]?"active":""}" data-page="${n[0]}"><span>${n[1]}</span>${n[2]}</button>`).join("");$("#navigation").querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>setPage(b.dataset.page)));}
async function setPage(next){page=next;const p=pages[page];$("#page-title").textContent=p[0];$("#page-crumb").textContent=p[0];$("#eyebrow").textContent=p[1];$("#page-description").textContent=p[2];drawNav();try{await render();}catch(e){$("#content").innerHTML=`<div class="notice error">${esc(e.message)}</div>`;}}
function clock(){const d=new Date();$("#clock").textContent=new Intl.DateTimeFormat("es-MX",{weekday:"long",day:"2-digit",month:"long",hour:"2-digit",minute:"2-digit"}).format(d);}
async function boot(){const h=await fetch("/api/health").then(r=>r.json());if(h.data?.status!=="ok")throw new Error("API no disponible");$("#role-select").innerHTML=Object.entries(roleLabels).map(([k,v])=>`<option value="${k}">${v}</option>`).join("");$("#role-select").addEventListener("change",e=>setRole(e.target.value));clock();setInterval(clock,30000);await setRole("director");}
boot().catch(e=>{$("#content").innerHTML=`<div class="notice error">No fue posible iniciar MEDFLOW: ${esc(e.message)}</div>`;});
