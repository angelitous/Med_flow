import http from "node:http";
import {readFile} from "node:fs/promises";
import {extname,join,normalize} from "node:path";
import {fileURLToPath} from "node:url";
import {demoSeed} from "./demo/seed.js";
import {assertRole,assertTaskPatch,assertAdmissionCreate,envelope,MODULES,ROLE_LABELS} from "./contracts/v1.js";
import {createPostgresPool} from "./infrastructure/postgres/pool.js";
import {createOidcAccessTokenVerifier} from "./infrastructure/identity/oidc-access-token.js";
import {createCoreV1Handler} from "./http/core-v1-router.js";
import {assertStructuredIntakeImport,buildStructuredIntakePreview} from "./intake/structured-source-adapter.js";
import {loadIdentifierKeyring} from "./patient-administration/identifier-tokenization.js";
import {loadOidcBrowserConfig} from "./infrastructure/identity/oidc-browser-config.js";
import {createSyntheticHospitalService} from "./synthetic-hospital/service.js";
const root = fileURLToPath(new URL("../public/",import.meta.url));
const state = structuredClone(demoSeed);
const databaseConfigured = Boolean(process.env.MEDFLOW_DATABASE_URL);
const corePool = databaseConfigured ? createPostgresPool() : null;
const oidcConfiguration = [
  process.env.MEDFLOW_OIDC_ISSUER,
  process.env.MEDFLOW_OIDC_AUDIENCE,
  process.env.MEDFLOW_OIDC_JWKS_URL
];
if (oidcConfiguration.some(Boolean) && !oidcConfiguration.every(Boolean)) {
  throw new Error("MEDFLOW OIDC requires issuer, audience and JWKS URL together");
}
const verifyAccessToken = oidcConfiguration.every(Boolean)
  ? createOidcAccessTokenVerifier({
      issuer: oidcConfiguration[0],
      audience: oidcConfiguration[1],
      jwksUrl: oidcConfiguration[2]
    })
  : null;
const identityKeyring = loadIdentifierKeyring(process.env);
const oidcBrowserConfig = loadOidcBrowserConfig(process.env);
const oidcSetupBrowserConfig = loadOidcBrowserConfig(process.env, {
  redirectPath: "/core/institution-setup.html",
  redirectUriEnv: "MEDFLOW_OIDC_SETUP_REDIRECT_URI",
  clientIdEnv: "MEDFLOW_OIDC_SETUP_CLIENT_ID"
});
const handleCoreV1 = createCoreV1Handler({pool:corePool,verifyAccessToken,identityKeyring});
const syntheticHospital = createSyntheticHospitalService();

function buildDemoManifest() {
  const campus = syntheticHospital.getOverview();
  return {
    schemaVersion: "1.0.0",
    environment: "DEMO",
    deployment: {
      name: "MEDFLOW First Institutional Demo",
      mode: "single-process",
      sharedLocalServer: true
    },
    workspaces: {
      hospitalOperations: {
        route: "/",
        institution: state.institution.facility,
        patientRecords: state.patients.length,
        bedRecordsInSample: state.beds.length,
        activeTasks: state.tasks.filter(task => task.status !== "completed").length,
        persistence: "volatile-memory"
      },
      syntheticHospital: {
        route: "/synthetic-hospital.html",
        institution: campus.hospital.name,
        modeledBeds: campus.metrics.totalBeds,
        trackedSyntheticPatients: campus.metrics.trackedSyntheticPatients,
        buildings: campus.metrics.buildingCount,
        networkSites: campus.metrics.networkSiteCount,
        persistence: "volatile-memory"
      }
    },
    integration: {
      sharedLocalServer: true,
      sharedPatientRegistry: false,
      sharedOperationalState: false,
      clinicalCoreWriteback: false,
      coordinatedDemoReset: true
    },
    boundaries: [
      "The hospital operations workspace and the 2.5D simulation use separate synthetic datasets.",
      "The two datasets are not a shared patient registry and do not synchronize patient, bed or task records.",
      "The workspaces run in the same local Node.js process and share a coordinated demonstration reset.",
      "Neither workspace writes to the authenticated PostgreSQL clinical Core or to external hospital systems.",
      "All records and simulation parameters are hypothetical; no PHI or clinical decision support is enabled."
    ]
  };
}

function resetDemoState() {
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, structuredClone(demoSeed));
  const syntheticReset = syntheticHospital.handle("POST", "/api/synthetic-hospital/reset", {});
  if (!syntheticReset || syntheticReset.status !== 200) {
    throw new Error("No fue posible reiniciar el entorno hospitalario sintético.");
  }
  return {
    reset: true,
    resetAt: new Date().toISOString(),
    workspaces: ["hospitalOperations", "syntheticHospital"]
  };
}
const workspaceData = {"diagnostics":{"title":"Diagnóstico y laboratorio","description":"Seguimiento de solicitudes y resultados sintéticos.","columns":["Solicitud","Paciente","Servicio","Estado","Responsable"],"rows":[["LAB-DEMO-201","DEMO-002","Laboratorio","Pendiente de reconocimiento","Equipo médico"],["IMG-DEMO-114","DEMO-004","Imagenología","Estudio realizado · informe pendiente","Radiología"],["LAB-DEMO-202","DEMO-001","Laboratorio","En proceso","Laboratorio"]]},"pharmacy":{"title":"Farmacia y medicamentos","description":"Vista operativa de conciliación, dispensación e inventario ficticio. No permite prescribir.","columns":["Elemento","Referencia","Existencia","Estado"],"rows":[["Medicamento DEMO A","MED-001","120 unidades","Disponible"],["Medicamento DEMO B","MED-002","18 unidades","Reposición sugerida"],["Conciliación DEMO-001","ENC-DEMO-1001","Pendiente","Revisión profesional"]]},"workforce":{"title":"Personal y cobertura","description":"Cobertura de turnos y asignaciones de demostración.","columns":["Servicio","Turno","Cobertura","Estado"],"rows":[["Urgencias","Vespertino","12 / 14","2 vacantes"],["Medicina Interna","Vespertino","8 / 8","Completo"],["Enfermería","Nocturno","10 / 12","Cobertura parcial"]]},"supply":{"title":"Abasto y suministros","description":"Existencias y solicitudes de reposición de ejemplo.","columns":["Insumo","Almacén","Existencia","Estado"],"rows":[["Material de curación","Central","64 cajas","Disponible"],["Equipo de protección","Central","12 cajas","Reposición sugerida"],["Solución DEMO","Farmacia","31 unidades","Disponible"]]},"finance":{"title":"Finanzas y ciclo de ingresos","description":"Indicadores administrativos sintéticos; no representan contabilidad oficial.","columns":["Proceso","Referencia","Estado","Área responsable"],"rows":[["Cuenta hospitalaria","FIN-DEMO-01","En conciliación","Finanzas"],["Autorización","FIN-DEMO-02","Pendiente","Trabajo social"],["Corte operativo","FIN-DEMO-03","Preparado","Administración"]]},"facilities":{"title":"Infraestructura y biomédica","description":"Disponibilidad de equipo e incidencias de mantenimiento ficticias.","columns":["Activo","Ubicación","Orden","Estado"],"rows":[["Monitor DEMO-01","Urgencias","MTTO-101","Operativo"],["Bomba DEMO-04","Medicina Interna","MTTO-102","Mantenimiento programado"],["Elevador DEMO-02","Edificio A","MTTO-103","Operativo"]]},"intelligence":{"title":"Inteligencia institucional","description":"Indicadores descriptivos de ejemplo; requieren definición y validación institucional.","columns":["Indicador","Valor DEMO","Ventana","Nota"],"rows":[["Ocupación hospitalaria","78.9%","Corte diario","Denominador sintético"],["Tiempo de asignación de cama","42 min","Últimos 7 días","No validado"],["Tareas con responsable","94%","Corte diario","Indicador de workflow"]]}};
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml"};
const json=(res,status,payload)=>{res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(JSON.stringify(payload));};
const readBody=async req=>{let raw="";for await(const chunk of req){raw+=chunk;if(raw.length>8192)throw Object.assign(new Error("Payload demasiado grande"),{status:413,code:"PAYLOAD_TOO_LARGE"});}try{return JSON.parse(raw||"{}");}catch{throw Object.assign(new Error("JSON inválido"),{status:400,code:"INVALID_JSON"});}};
function roleOf(req){return assertRole(req.headers["x-demo-role"]||"director");}
function can(role,permission){const map={task_update:["director","nurse","admissions","medical_records","quality","it_admin"],clinical:["doctor","nurse","medical_records"],beds:["director","nurse","admissions"],admissions:["director","nurse","admissions"],governance:["director","medical_records","quality","it_admin"]};return (map[permission]||[]).includes(role);}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  try{
    if (url.pathname === "/api/demo/manifest") {
      if (req.method !== "GET") return json(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Método no permitido." } });
      return json(res, 200, envelope("demo-manifest", buildDemoManifest()));
    }
    if (url.pathname === "/api/demo/reset") {
      if (req.method !== "POST") return json(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Método no permitido." } });
      const command = await readBody(req);
      if (Object.keys(command).length) return json(res, 400, { error: { code: "UNKNOWN_FIELD", message: "El reinicio no acepta parámetros." } });
      return json(res, 200, envelope("demo-reset", resetDemoState()));
    }
    if(url.pathname.startsWith("/api/synthetic-hospital/")){
      if(!["GET","POST"].includes(req.method))return json(res,405,{error:{code:"METHOD_NOT_ALLOWED",message:"Método no permitido."}});
      const body=req.method==="POST"?await readBody(req):undefined;
      const result=syntheticHospital.handle(req.method,url.pathname,body);
      if(result)return json(res,result.status,result.body);
    }
    if(req.method==="GET"&&url.pathname==="/core/identity-review/config"){
      if(!oidcBrowserConfig||!verifyAccessToken)return json(res,503,{error:{code:"OIDC_BROWSER_NOT_CONFIGURED",message:"Institutional browser OIDC is not configured"}});
      return json(res,200,{oidc:oidcBrowserConfig});
    }
    if(req.method==="GET"&&url.pathname==="/core/institution-setup/config"){
      if(!oidcSetupBrowserConfig||!verifyAccessToken)return json(res,503,{error:{code:"OIDC_BROWSER_NOT_CONFIGURED",message:"Institutional setup OIDC is not configured"}});
      return json(res,200,{oidc:oidcSetupBrowserConfig});
    }
    if(url.pathname.startsWith("/core/v1"))return await handleCoreV1(req,res,url);
    if(req.method==="GET"&&url.pathname==="/api/health")return json(res,200,envelope("health",{status:"ok",mode:"synthetic-demo",persistence:"volatile-memory",database:"not-configured"}));
    if(url.pathname.startsWith("/api/")){
      const role=roleOf(req);
      if(req.method==="GET"&&url.pathname==="/api/session")return json(res,200,envelope("session",{role,label:ROLE_LABELS[role],modules:MODULES[role],institution:state.institution}));
      if(req.method==="GET"&&url.pathname==="/api/overview")return json(res,200,envelope("overview",{institution:state.institution,metrics:state.metrics,activity:state.activity,tasks:state.tasks.filter(t=>t.status!=="completed").slice(0,5)}));
      if(req.method==="GET"&&url.pathname==="/api/patients")return json(res,200,envelope("patients",state.patients));
      if(req.method==="GET"&&url.pathname==="/api/beds"){if(!can(role,"beds"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a camas."}});return json(res,200,envelope("beds",state.beds));}
      if(req.method==="GET"&&url.pathname==="/api/tasks")return json(res,200,envelope("tasks",state.tasks));
      if(req.method==="POST"&&url.pathname==="/api/admissions"){
        if(!can(role,"admissions"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no puede registrar admisiones."}});
        const command=assertAdmissionCreate(await readBody(req));
        const patient=state.patients.find(p=>p.id===command.patient_id);
        if(!patient)return json(res,404,{error:{code:"PATIENT_NOT_FOUND",message:"Referencia de paciente no encontrada en el padrón DEMO."}});
        if(patient.status!=="Admisión pendiente"||patient.bed!=="—")return json(res,409,{error:{code:"ADMISSION_NOT_PENDING",message:"El registro ya no está pendiente de admisión."}});
        const bed=state.beds.find(b=>b.id===command.bed_id);
        if(!bed)return json(res,404,{error:{code:"BED_NOT_FOUND",message:"La cama seleccionada no existe en el inventario DEMO."}});
        if(bed.status!=="available")return json(res,409,{error:{code:"BED_NOT_AVAILABLE",message:"La cama ya no está disponible. Actualiza el inventario."}});
        if(bed.unit!==patient.unit)return json(res,409,{error:{code:"BED_UNIT_MISMATCH",message:"La cama seleccionada no pertenece al servicio actual. Requiere un flujo de traslado autorizado."}});
        const timestamp=new Intl.DateTimeFormat("es-MX",{hour:"2-digit",minute:"2-digit",timeZone:state.institution.timezone}).format(new Date());
        bed.status="occupied";
        bed.patient="Paciente "+patient.id;
        bed.since=timestamp;
        patient.bed=bed.id;
        patient.status="Hospitalizada";
        patient.updated=timestamp;
        patient.admission_type=command.admission_type;
        patient.admission_origin=command.origin;
        patient.pending="Revisión documental";
        const identityTask=state.tasks.find(t=>t.id==="TASK-001"&&t.patient===patient.id);
        if(identityTask){identityTask.status="completed";identityTask.last_note="Identidad y datos administrativos revisados en la interfaz DEMO";identityTask.updated_at=new Date().toISOString();identityTask.updated_by=ROLE_LABELS[role];}
        state.metrics.occupied_beds+=1;
        state.metrics.admissions_today+=1;
        state.metrics.open_tasks=state.tasks.filter(t=>t.status!=="completed").length;
        state.activity.unshift({time:timestamp,title:"Admisión registrada · "+patient.id,detail:"Cama "+bed.id+" · "+bed.unit+" · borrador operativo DEMO",actor:ROLE_LABELS[role]});
        return json(res,201,envelope("admission",{patient,bed,encounter:patient.encounter,admission_type:command.admission_type,origin:command.origin,autofill_source:"padrón institucional sintético",environment:"DEMO"}));
      }
      if(req.method==="POST"&&url.pathname==="/api/intake/import-preview"){
        if(!can(role,"admissions"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no puede revisar fuentes de admisión."}});
        const command=assertStructuredIntakeImport(await readBody(req));
        const patient=state.patients.find(p=>p.id===command.target_patient_id);
        if(!patient)return json(res,404,{error:{code:"PATIENT_NOT_FOUND",message:"Referencia de paciente no encontrada en el padrón DEMO."}});
        if(patient.status!=="Admisión pendiente"||patient.bed!=="—")return json(res,409,{error:{code:"ADMISSION_NOT_PENDING",message:"La fuente solo puede compararse con un registro pendiente de admisión."}});
        const preview=buildStructuredIntakePreview(command,patient);
        return json(res,200,envelope("intake-import-preview",preview));
      }
      const workspaceMatch=url.pathname.startsWith("/api/workspaces/")?url.pathname.slice("/api/workspaces/".length):null;
      if(req.method==="GET"&&workspaceMatch){
        const name=workspaceMatch;
        if(!MODULES[role].includes(name))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a este módulo."}});
        if(!workspaceData[name])return json(res,404,{error:{code:"NOT_FOUND",message:"Módulo no disponible."}});
        return json(res,200,envelope("workspace",workspaceData[name]));
      }
      if(req.method==="GET"&&url.pathname==="/api/governance"){if(!can(role,"governance"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a gobernanza."}});return json(res,200,envelope("governance",{environment:"DEMO",audit_events:state.activity.length,source_of_truth:"Datos sintéticos locales",integrations:[{name:"HIS/EHR",state:"simulado"},{name:"LIS",state:"simulado"},{name:"RIS/PACS",state:"no conectado"}],controls:["Trazabilidad de eventos","Borradores clínicos sujetos a revisión","Datos sintéticos sin PHI","Sin escritura a sistemas externos"]}));}
      const taskMatch=url.pathname.match(/^\/api\/tasks\/([A-Z0-9-]+)$/);
      if(req.method==="PATCH"&&taskMatch){
        if(!can(role,"task_update"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no puede modificar tareas."}});
        const patch=assertTaskPatch(await readBody(req));
        const task=state.tasks.find(t=>t.id===taskMatch[1]);
        if(!task)return json(res,404,{error:{code:"NOT_FOUND",message:"Tarea no encontrada."}});
        task.status=patch.status;task.last_note=patch.note;task.updated_at=new Date().toISOString();task.updated_by=ROLE_LABELS[role];
        state.metrics.open_tasks=state.tasks.filter(t=>t.status!=="completed").length;
        state.activity.unshift({time:new Date().toLocaleTimeString("es-MX",{hour:"2-digit",minute:"2-digit"}),title:"Tarea actualizada: "+task.title,detail:"Estado: "+task.status,actor:ROLE_LABELS[role]});
        return json(res,200,envelope("task",task));
      }
      return json(res,404,{error:{code:"NOT_FOUND",message:"Endpoint no encontrado."}});
    }
    if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405);return res.end();}
    const requested=url.pathname==="/"?"index.html":decodeURIComponent(url.pathname.slice(1));
    const file=normalize(join(root,requested));
    if(!file.startsWith(root)){res.writeHead(403);return res.end();}
    const body=await readFile(file);
    const identityReviewAsset=requested.startsWith("core/identity-review")||requested.startsWith("core/institution-setup");
    const securityHeaders=identityReviewAsset?{
      "content-security-policy":"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https:; form-action 'self' https:; base-uri 'none'; object-src 'none'; frame-ancestors 'none'",
      "x-frame-options":"DENY",
      "referrer-policy":"no-referrer",
      "x-content-type-options":"nosniff"
    }:{};
    res.writeHead(200,{"content-type":mime[extname(file)]||"application/octet-stream","cache-control":"no-cache",...securityHeaders});
    return req.method==="HEAD"?res.end():res.end(body);
  }catch(error){return json(res,error.status||500,{error:{code:error.code||"INTERNAL_ERROR",message:error.status?error.message:"Error interno"}});}
});
const port=Number(process.env.PORT||4173);
server.listen(port,"0.0.0.0",()=>console.log(`MEDFLOW demo listening on http://localhost:${port}`));

server.on("close",()=>{if(corePool)void corePool.end();});
