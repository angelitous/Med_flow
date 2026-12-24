import { createPkceAuthorizationUrl, redeemPkceAuthorizationCode } from "./oidc-pkce-client.js";
(() => {
"use strict";
const $=selector=>document.querySelector(selector);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const state={config:null,token:null,expiresAt:0,mine:[],services:[],directory:[],lifecycleProfiles:[],accessBlocks:[],projection:null};
function feedback(message,kind=""){const n=$("#feedback");n.textContent=message||"";n.className="feedback"+(kind?" "+kind:"");}
function panelStatus(selector,message,kind=""){const n=$(selector);n.textContent=message||"";n.className="panel-status"+(kind?" "+kind:"");}
function logout(){state.token=null;state.expiresAt=0;state.mine=[];state.services=[];state.directory=[];state.lifecycleProfiles=[];state.accessBlocks=[];state.projection=null;$("#workspace").hidden=true;$("#auth-panel").hidden=false;$("#logout").hidden=true;}
async function loadConfig(){const r=await fetch("/core/workforce/config",{cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});const p=await r.json().catch(()=>({}));if(!r.ok)throw new Error(p.error?.message||"Inicio institucional no configurado.");state.config=p.oidc;const u=new URL(state.config.redirect_uri);if(u.origin!==location.origin||u.pathname!==location.pathname||u.search||u.hash)throw new Error("El URI de retorno OIDC no coincide con esta pantalla.");$("#config-status").textContent="Proveedor institucional configurado. Se usará Authorization Code + PKCE S256.";$("#login").disabled=false;}
async function beginLogin(){if(!state.config)throw new Error("Configuración OIDC no disponible.");const url=await createPkceAuthorizationUrl(state.config,{storage:sessionStorage,cryptoApi:crypto});location.assign(url);}
async function completeLogin(){const callback=new URL(location.href);if(!callback.searchParams.has("code")&&!callback.searchParams.has("error"))return;history.replaceState({},document.title,location.pathname);const s=await redeemPkceAuthorizationCode({callbackUrl:callback.toString(),config:state.config,storage:sessionStorage,fetchImpl:fetch.bind(window)});state.token=s.accessToken;state.expiresAt=s.expiresAt;$("#auth-panel").hidden=true;$("#workspace").hidden=false;$("#logout").hidden=false;feedback("Sesión OIDC obtenida. Cada operación será reautorizada por el servidor.","success");}
function ensureSession(){if(!state.token||Date.now()>=state.expiresAt-5000){logout();throw new Error("La sesión expiró. Inicia sesión nuevamente.");}}
function context(){const tenant=$("#tenant-id").value.trim(),facility=$("#facility-id").value.trim();if(!UUID.test(tenant)||!UUID.test(facility))throw new Error("Tenant ID y Facility ID deben ser UUID institucionales válidos.");return {"x-medflow-tenant-id":tenant,"x-medflow-facility-id":facility,"x-medflow-purpose":"operations"};}
async function request(path,options={}){ensureSession();const headers={...context(),authorization:"Bearer "+state.token};if(options.serviceScoped&&$("#service-filter").value)headers["x-medflow-service-id"]=$("#service-filter").value;const init={method:options.method||"GET",headers,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"};if(options.body!==undefined){headers["content-type"]="application/json";headers["idempotency-key"]=crypto.randomUUID();init.body=JSON.stringify(options.body);}const response=await fetch(path,init);const p=await response.json().catch(()=>({}));if(!response.ok){const e=new Error(p.error?.message||"La solicitud al Core falló.");e.code=p.error?.code||"REQUEST_FAILED";if(response.status===401)logout();throw e;}return p.data;}
function el(tag,cls,value){const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined&&value!==null)n.textContent=String(value);return n;}
function statusLabel(s){return({draft:"Borrador",approved:"Aprobado",active:"Activo",pending_approval:"Pendiente de aprobación",suspended:"Suspendido",ended:"Terminado",pending_review:"Pendiente de revisión",reviewed:"Revisado",access_blocked:"Acceso bloqueado",cleared:"Bloqueo retirado"})[s]||s||"No disponible";}
function dateLabel(value){if(!value)return"Sin fecha de término";const d=new Date(value);return Number.isNaN(d.getTime())?"Fecha no disponible":new Intl.DateTimeFormat("es-MX",{dateStyle:"medium",timeStyle:"short"}).format(d);}
function meta(root,label,value){const span=el("span");span.append(el("b","",label+": "),document.createTextNode(value==null||value===""?"No disponible":String(value)));root.append(span);}
function card(title,status){const root=el("article","record-card"),top=el("div","record-top"),m=el("div","record-meta");top.append(el("strong","record-title",title),el("span","status-pill "+status,statusLabel(status)));root.append(top,m);return{root,meta:m};}
function action(label,fn){const b=el("button","",label);b.type="button";b.addEventListener("click",()=>void fn());return b;}
function renderMine(){const root=$("#my-assignments");root.replaceChildren();if(!state.mine.length){root.append(el("div","empty-state","No hay adscripciones para el principal autenticado en este contexto."));return;}for(const x of state.mine){const v=card(x.service_name||x.service_code||"Servicio",x.status);meta(v.meta,"Función",x.workforce_role_code);meta(v.meta,"Rol autorizado",x.authorization_role_code);meta(v.meta,"Puesto",x.job_title||"No especificado");meta(v.meta,"Vigencia hasta",dateLabel(x.valid_until));root.append(v.root);}}
async function serviceAction(x,actionName){try{await request("/core/v1/services/"+encodeURIComponent(x.id)+"/"+actionName,{method:"POST",body:{expected_version:x.record_version}});feedback(actionName==="approve"?"Servicio aprobado.":"Servicio activado.","success");await refresh();}catch(e){feedback((e.code?e.code+": ":"")+e.message,"error");}}
function renderServices(){const root=$("#services-list"),filter=$("#service-filter"),select=$("#assignment-service"),previous=filter.value;root.replaceChildren();filter.replaceChildren(new Option("Todos los servicios autorizados",""));select.replaceChildren(new Option("Selecciona servicio activo",""));let active=0;for(const x of state.services){if(x.status==="active"){active++;filter.add(new Option(x.service_code+" · "+x.name,x.id));select.add(new Option(x.service_code+" · "+x.name,x.id));}const v=card(x.service_code+" · "+x.name,x.status);meta(v.meta,"Tipo",x.service_type);meta(v.meta,"Versión",x.record_version);const actions=el("div","record-actions");if(x.status==="draft")actions.append(action("Aprobar",()=>serviceAction(x,"approve")));if(x.status==="approved")actions.append(action("Activar",()=>serviceAction(x,"activate")));if(actions.childElementCount)v.root.append(actions);root.append(v.root);}if(!state.services.length)root.append(el("div","empty-state","No se recibieron servicios para este contexto."));if([...filter.options].some(o=>o.value===previous))filter.value=previous;$("#metric-services").textContent=String(active);}
async function assignmentAction(x,actionName){try{const body=actionName==="approve"?{expected_version:x.record_version}:{expected_version:x.record_version,reason_code:$("#suspension-reason").value};await request("/core/v1/workforce/assignments/"+encodeURIComponent(x.id)+"/"+actionName,{method:"POST",body});feedback(actionName==="approve"?"Adscripción aprobada.":"Adscripción suspendida.","success");await refresh();}catch(e){feedback((e.code?e.code+": ":"")+e.message,"error");}}
function renderDirectory(){const root=$("#assignments-list");root.replaceChildren();if(!state.directory.length){root.append(el("div","empty-state","No hay asignaciones visibles con los permisos y filtros actuales."));return;}for(const x of state.directory){const v=card(x.display_name||x.subject||x.id,x.status);meta(v.meta,"Servicio",x.service_name||x.service_code);meta(v.meta,"Función",x.workforce_role_code);meta(v.meta,"Rol autorizado",x.authorization_role_code);meta(v.meta,"Issuer",x.issuer);meta(v.meta,"Subject",x.subject);meta(v.meta,"Desde",dateLabel(x.valid_from));meta(v.meta,"Hasta",dateLabel(x.valid_until));meta(v.meta,"Versión",x.record_version);const actions=el("div","record-actions");if(x.status==="pending_approval")actions.append(action("Aprobar",()=>assignmentAction(x,"approve")));if(x.status==="active")actions.append(action("Suspender",()=>assignmentAction(x,"suspend")));if(actions.childElementCount)v.root.append(actions);root.append(v.root);}}
async function load(path,key,selector,serviceScoped=false){try{const rows=await request(path+"?limit=500",{serviceScoped});if(!Array.isArray(rows))throw new Error("Contrato de lista inválido.");state[key]=rows;panelStatus(selector,rows.length+" registro(s) recibidos del Core.","success");return rows;}catch(e){state[key]=[];panelStatus(selector,(e.code?e.code+": ":"")+e.message,"error");return[];}}
async function loadProjection(){
 try{
  const projection=await request("/core/v1/workforce/projection",{serviceScoped:true});
  if(!projection||!projection.totals||!Array.isArray(projection.by_service))throw new Error("Contrato de proyección institucional inválido.");
  state.projection=projection;
  const pending=projection.reconciliation?.pending_assignment_count||0;
  panelStatus("#projection-status",
    pending>0?pending+" asignación(es) pendiente(s) de conciliación por evento.": "Proyección conciliada con las fuentes canónicas.",
    pending>0?"warning":"success");
 }catch(error){
  state.projection=null;
  panelStatus("#projection-status",(error.code?error.code+": ":"")+error.message,"error");
 }
}
function renderProjection(){
 const root=$("#projection-list");root.replaceChildren();
 const projection=state.projection;
 if(!projection){
  $("#projection-active").textContent="—";$("#projection-pending").textContent="—";
  $("#projection-suspended").textContent="—";$("#projection-event-pending").textContent="—";
  root.append(el("div","empty-state","Proyección institucional no disponible para el permiso o contexto actual."));
  return;
 }
 const totals=projection.totals;
 $("#projection-active").textContent=String(totals.eligible_active_count);
 $("#projection-pending").textContent=String(totals.pending_approval_count);
 $("#projection-suspended").textContent=String(totals.suspended_count);
 $("#projection-event-pending").textContent=String(totals.event_pending_count);
 if(!projection.by_service.length)root.append(el("div","empty-state","No hay asignaciones institucionales persistidas en el contexto seleccionado."));
 for(const item of projection.by_service){
  const view=card(item.service_code+" · "+item.service_name,item.event_pending_count>0?"pending_review":item.service_status);
  meta(view.meta,"Adscripciones",item.assignment_count);
  meta(view.meta,"Elegibles activas",item.eligible_active_count);
  meta(view.meta,"Pendientes de aprobación",item.pending_approval_count);
  meta(view.meta,"Suspendidas",item.suspended_count);
  meta(view.meta,"Eventos por conciliar",item.event_pending_count);
  meta(view.meta,"Última proyección",dateLabel(item.last_projected_at));
  root.append(view.root);
 }
 $("#projection-metadata").textContent="Actualizado: "+dateLabel(projection.generated_at)+" · Conciliación: "+projection.reconciliation.state+" · Fuente: "+projection.provenance.canonical_source+".";
 const coverage=projection.indicators?.staffing_coverage;
 $("#projection-coverage-note").textContent=coverage?.state==="unavailable"
  ?"Cobertura porcentual bloqueada: faltan objetivos de dotación aprobados y versionados. No se inventan turnos ni ausencias."
  :"Cobertura porcentual calculada únicamente con denominador institucional aprobado.";
}
async function refresh(){
 feedback("");context();
 $("#lifecycle-profile-id").value="";$("#lifecycle-expected-version").value="";$("#lifecycle-review-submit").disabled=true;
 const [mine,services,directory,lifecycleProfiles,accessBlocks]=await Promise.all([
  load("/core/v1/workforce/me","mine","#my-status"),
  load("/core/v1/services","services","#services-status"),
  load("/core/v1/workforce/assignments","directory","#directory-status",true),
  load("/core/v1/workforce/lifecycle-profiles","lifecycleProfiles","#lifecycle-status"),
  load("/core/v1/workforce/access-blocks","accessBlocks","#blocks-status")
 ]);
 await loadProjection();
 renderMine();renderServices();renderDirectory();renderLifecycleProfiles();renderAccessBlocks();renderProjection();
 $("#metric-mine").textContent=String(mine.length);
 $("#metric-pending").textContent=String(directory.filter(x=>x.status==="pending_approval").length);
 $("#metric-directory").textContent=String(directory.length);
 if(!mine.length&&!services.length&&!directory.length&&!lifecycleProfiles.length&&!accessBlocks.length)
  feedback("Sin información visible. Verifica el contexto y los permisos de lectura del principal.","error");
}
function renderLifecycleProfiles(){
 const root=$("#lifecycle-profiles");root.replaceChildren();
 if(!state.lifecycleProfiles.length){root.append(el("div","empty-state","No hay registros HR/SCIM visibles para esta sede."));$("#lifecycle-review-submit").disabled=true;return;}
 for(const x of state.lifecycleProfiles){
  const lifecycleStatus=x.lifecycle_status|| (x.reviewed_version<x.record_version?"pending_review":"reviewed");
  const view=card(x.display_name||x.user_name||x.external_id,lifecycleStatus);
  meta(view.meta,"Fuente",x.connector_id);
  meta(view.meta,"External ID",x.external_id);
  meta(view.meta,"Usuario HR",x.user_name);
  meta(view.meta,"Departamento",x.department||"No especificado");
  meta(view.meta,"Situación laboral",x.employment_active?"Activo":"Inactivo");
  meta(view.meta,"Versión",x.record_version+" · revisada "+x.reviewed_version);
  meta(view.meta,"Identidad OIDC",x.linked_issuer&&x.linked_subject?x.linked_issuer+" · "+x.linked_subject:"Sin vincular");
  const actions=el("div","record-actions");
  actions.append(action("Seleccionar para revisar",()=>{
   $("#lifecycle-profile-id").value=x.id;
   $("#lifecycle-expected-version").value=String(x.record_version);
   $("#lifecycle-issuer").value=x.linked_issuer||"";
   $("#lifecycle-subject").value=x.linked_subject||"";
   $("#lifecycle-review-submit").disabled=false;
   $("#lifecycle-review-form").scrollIntoView({behavior:"smooth",block:"center"});
  }));
  view.root.append(actions);root.append(view.root);
 }
}
function renderAccessBlocks(){
 const root=$("#access-blocks");root.replaceChildren();
 if(!state.accessBlocks.length){root.append(el("div","empty-state","No hay bloqueos de acceso activos."));return;}
 for(const x of state.accessBlocks){
  const view=card(x.display_name||x.user_name||x.subject,x.status);
  meta(view.meta,"Conector RH",x.connector_id);
  meta(view.meta,"External ID",x.external_id);
  meta(view.meta,"OIDC subject",x.subject);
  meta(view.meta,"Motivo",x.reason_code);
  meta(view.meta,"Bloqueado desde",dateLabel(x.blocked_at));
  meta(view.meta,"Versión",x.record_version);
  view.root.append(el("div","record-actions"));
  view.root.lastChild.append(action("Revisar restitución",async()=>{
   try{
    await request("/core/v1/workforce/access-blocks/"+encodeURIComponent(x.id)+"/reinstate",{
     method:"POST",body:{expected_version:x.record_version,reason_code:$("#reinstate-reason").value}
    });
    feedback("Bloqueo administrativo retirado. Los roles y adscripciones deben reprovisionarse por separado.","success");
    await refresh();
   }catch(e){feedback((e.code?e.code+": ":"")+e.message,"error");}
  }));
  root.append(view.root);
 }
}
async function reviewLifecycleProfile(event){
 event.preventDefault();
 const profileId=$("#lifecycle-profile-id").value;
 if(!profileId){feedback("Selecciona primero un registro HR/SCIM.","error");return;}
 try{
  await request("/core/v1/workforce/lifecycle-profiles/"+encodeURIComponent(profileId)+"/review",{
   method:"POST",
   body:{
    expected_version:Number($("#lifecycle-expected-version").value),
    issuer:$("#lifecycle-issuer").value.trim(),
    subject:$("#lifecycle-subject").value.trim()
   }
  });
  $("#lifecycle-review-form").reset();$("#lifecycle-review-submit").disabled=true;
  feedback("Registro laboral revisado. No se creó ni se restauró ningún permiso.","success");
  await refresh();
 }catch(e){feedback((e.code?e.code+": ":"")+e.message,"error");}
}
function toIso(value,label){if(!value)return null;const d=new Date(value);if(Number.isNaN(d.getTime()))throw new Error(label+" no es válida.");return d.toISOString();}
async function createService(event){event.preventDefault();try{await request("/core/v1/services",{method:"POST",body:{code:$("#service-code").value.trim(),name:$("#service-name").value.trim(),service_type:$("#service-type").value,parent_service_id:null}});$("#service-form").reset();feedback("Servicio guardado como borrador. Aprobación y activación requieren actores distintos.","success");await refresh();}catch(e){feedback((e.code?e.code+": ":"")+e.message,"error");}}
async function createAssignment(event){event.preventDefault();try{const body={issuer:$("#assignment-issuer").value.trim(),subject:$("#assignment-subject").value.trim(),service_id:$("#assignment-service").value,display_name:$("#assignment-name").value.trim()||null,workforce_role_code:$("#workforce-role").value,authorization_role_code:$("#authorization-role").value.trim(),job_title:$("#job-title").value.trim()||null,valid_from:toIso($("#valid-from").value,"Vigente desde"),valid_until:toIso($("#valid-until").value,"Vigente hasta"),supervisor_issuer:$("#supervisor-issuer").value.trim()||null,supervisor_subject:$("#supervisor-subject").value.trim()||null,credential_refs:$("#credential-refs").value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)};await request("/core/v1/workforce/assignments",{method:"POST",body});$("#assignment-form").reset();feedback("Adscripción creada en estado pendiente. No se creó una cuenta ni se concedieron permisos.","success");await refresh();}catch(e){feedback((e.code?e.code+": ":"")+e.message,"error");}}
$("#login").addEventListener("click",()=>void beginLogin().catch(e=>feedback(e.message,"error")));
$("#logout").addEventListener("click",()=>{logout();feedback("Sesión local descartada. El SSO del proveedor debe cerrarse por separado.","success");});
$("#scope-form").addEventListener("submit",e=>{e.preventDefault();void refresh().catch(x=>feedback(x.message,"error"));});
$("#refresh").addEventListener("click",()=>void refresh().catch(e=>feedback(e.message,"error")));
$("#service-filter").addEventListener("change",()=>void load("/core/v1/workforce/assignments","directory","#directory-status",true).then(async rows=>{renderDirectory();$("#metric-pending").textContent=String(rows.filter(x=>x.status==="pending_approval").length);$("#metric-directory").textContent=String(rows.length);await loadProjection();renderProjection();}));
$("#service-form").addEventListener("submit",e=>void createService(e));
$("#assignment-form").addEventListener("submit",e=>void createAssignment(e));
$("#lifecycle-review-form").addEventListener("submit",e=>void reviewLifecycleProfile(e));
async function boot(){try{await loadConfig();await completeLogin();}catch(e){$("#config-status").textContent=e.message;feedback(e.message,"error");}}
void boot();
})();