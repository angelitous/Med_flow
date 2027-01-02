import http from "node:http";
import { timingSafeEqual } from "node:crypto";
import {readFile} from "node:fs/promises";
import {extname,join,normalize,relative,sep,isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
import {demoSeed} from "./demo/seed.js";
import {assertRole,envelope,MODULES,ROLE_LABELS} from "./contracts/v1.js";
import {createPostgresPool} from "./infrastructure/postgres/pool.js";
import {createOidcAccessTokenVerifier} from "./infrastructure/identity/oidc-access-token.js";
import {createCoreV1Handler} from "./http/core-v1-router.js";

import {loadIdentifierKeyring} from "./patient-administration/identifier-tokenization.js";
import {loadOidcBrowserConfig} from "./infrastructure/identity/oidc-browser-config.js";
import {createSyntheticHospitalService} from "./synthetic-hospital/service.js";
import {createSyntheticDemoPool} from "./infrastructure/postgres/pool.js";
import {createSyntheticOperationsService} from "./synthetic-operations/service.js";
import {createPisetDemoService} from "./piset/demo-service.js";
import {loadFileSecrets} from "./infrastructure/config/load-file-secrets.js";
import {loadScimConnectorConfig} from "./workforce/scim-config.js";
import {createScimV2Handler} from "./workforce/scim-http-handler.js";
import {createDataSourceService} from "./data-sources/service.js";
import { createStrategicPlanningService } from "./strategic-planning/service.js";
import { createSyntheticDemoVoiceKeyProvider } from "./synthetic-voice/demo-key-provider.js";
import { createSyntheticDemoVoiceObjectStore } from "./synthetic-voice/encrypted-wav-store.js";
import { createSyntheticVoiceService } from "./synthetic-voice/service.js";
import {resolveRuntimeMode,isInstitutionalStaticAsset,securityHeadersFor,statusForError} from "./infrastructure/security/runtime-policy.js";
await loadFileSecrets(process.env);
const runtimeMode=resolveRuntimeMode(process.env);
const securityHeaders=securityHeadersFor(runtimeMode);
const root = fileURLToPath(new URL("../public/",import.meta.url));
const state = runtimeMode==="demo" ? structuredClone(demoSeed) : null;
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
const scimConnectors = loadScimConnectorConfig(process.env);
const handleScimV2 = createScimV2Handler({
  pool: corePool,
  connectors: scimConnectors,
  publicOrigin: process.env.MEDFLOW_PUBLIC_ORIGIN
});
if(runtimeMode==="institutional"&&(!verifyAccessToken||!identityKeyring)){
  throw new Error("Institutional runtime requires complete OIDC verification and identity HMAC key configuration");
}
const oidcBrowserConfig = loadOidcBrowserConfig(process.env);
const oidcPisetBrowserConfig = loadOidcBrowserConfig(process.env, {
  redirectPath: "/core/piset.html",
  redirectUriEnv: "MEDFLOW_OIDC_PISET_REDIRECT_URI",
  clientIdEnv: "MEDFLOW_OIDC_PISET_CLIENT_ID"
});
const oidcSetupBrowserConfig = loadOidcBrowserConfig(process.env, {
  redirectPath: "/core/institution-setup.html",
  redirectUriEnv: "MEDFLOW_OIDC_SETUP_REDIRECT_URI",
  clientIdEnv: "MEDFLOW_OIDC_SETUP_CLIENT_ID"
});
const oidcWorkforceBrowserConfig = loadOidcBrowserConfig(process.env, {
  redirectPath: "/core/workforce.html",
  redirectUriEnv: "MEDFLOW_OIDC_WORKFORCE_REDIRECT_URI",
  clientIdEnv: "MEDFLOW_OIDC_WORKFORCE_CLIENT_ID"
});
const oidcClinicalDocumentationBrowserConfig = loadOidcBrowserConfig(process.env, {
  redirectPath: "/core/clinical-documentation.html",
  redirectUriEnv: "MEDFLOW_OIDC_CLINICAL_DOCUMENTATION_REDIRECT_URI",
  clientIdEnv: "MEDFLOW_OIDC_CLINICAL_DOCUMENTATION_CLIENT_ID"
});
if(runtimeMode==="institutional"&&(!oidcBrowserConfig||!oidcSetupBrowserConfig||!oidcPisetBrowserConfig)){
  throw new Error("Institutional runtime requires both identity-review and institution-setup browser OIDC clients");
}
const handleCoreV1 = createCoreV1Handler({pool:corePool,verifyAccessToken,identityKeyring});
const syntheticHospital = runtimeMode==="demo" ? createSyntheticHospitalService() : null;
const syntheticDemoPool = runtimeMode==="demo" && Boolean(process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL) ? createSyntheticDemoPool() : null;
const syntheticOperations = syntheticDemoPool ? createSyntheticOperationsService({pool:syntheticDemoPool}) : null;
const syntheticVoiceKeyProvider = syntheticDemoPool && process.env.MEDFLOW_DEMO_AUDIO_KEY_HEX
  ? createSyntheticDemoVoiceKeyProvider()
  : null;
const syntheticVoiceStore = syntheticVoiceKeyProvider
  ? createSyntheticDemoVoiceObjectStore({keyProvider:syntheticVoiceKeyProvider})
  : null;
const syntheticVoice = syntheticVoiceStore && syntheticDemoPool
  ? createSyntheticVoiceService({pool:syntheticDemoPool,objectStore:syntheticVoiceStore})
  : null;
if (syntheticVoice) await syntheticVoice.reconcilePending();
const pisetDemo = runtimeMode==="demo" ? createPisetDemoService() : null;
const dataSourceService = createDataSourceService();
const strategicPlanning = runtimeMode === "demo" ? await createStrategicPlanningService() : null;

function buildDemoManifest() {
  const campus = syntheticHospital.getOverview();
  const persistent = Boolean(syntheticOperations);
  return {
    schemaVersion: "1.2.0",
    environment: "DEMO",
    deployment: {
      name: "MEDFLOW Prototype 0.1 synthetic hospital network",
      mode: "single-process",
      sharedLocalServer: true
    },
    workspaces: {
      hospitalOperations: {
        route: "/",
        institution: "Three-hospital synthetic operations network",
        sourceOfTruth: persistent ? "synthetic_demo" : "not_configured",
        patientCensusEndpoint: persistent ? "/api/synthetic-operations/patients" : null,
        bedInventoryEndpoint: persistent ? "/api/synthetic-operations/beds" : null,
        overviewEndpoint: persistent ? "/api/synthetic-operations/overview" : null,
        persistence: persistent ? "postgresql-dedicated-synthetic-schema" : "not_configured",
        operationalSource: persistent ? "synthetic_demo" : "not_configured",
        legacyVolatileData: {
          enabled: false,
          persistence: "deprecated",
          consumedByCanonicalCensus: false
        }
      },
      syntheticHospital: {
        route: "/synthetic-hospital.html",
        institution: campus.hospital.name,
        modeledBeds: campus.metrics.totalBeds,
        buildings: campus.metrics.buildingCount,
        networkSites: campus.metrics.networkSiteCount,
        persistence: persistent ? "static-geometry-plus-postgresql-operational-projection" : "not_configured",
        operationalProjectionEndpoint: persistent ? "/api/synthetic-operations/campus-projection" : null,
        sharedWithCanonicalCensus: persistent,
        geometryIsOperationalInventory: false,
        scenarioRunner: "/api/synthetic-hospital/run",
        scenarioResultsModifyOperationalState: false
      },
      workforce: {
        route: "/",
        sourceOfTruth: persistent ? "synthetic_demo" : "not_configured",
        rosterEndpoint: persistent ? "/api/synthetic-operations/workforce" : null,
        persistence: persistent ? "postgresql-dedicated-synthetic-schema" : "not_configured",
        classification: "SYNTHETIC_ONLY",
        institutionalIdentityRegistry: "not_accessed"
      },
      piset: {
        route: "/",
        operationalProjection: persistent ? "/api/piset/overview" : "not_connected",
        projectionVersion: "medflow.synthetic-operations.piset-capacity.v1",
        mode: "read_only_aggregate",
        patientLevelDataExposed: false
      }
    },
    integration: {
      sharedLocalServer: true,
      sharedPatientRegistry: persistent,
      sharedOperationalState: persistent,
      commonOperationalEventStream: persistent ? "synthetic_demo.encounter_events+task_events" : "not_configured",
      dashboardPatientCensusSource: persistent ? "synthetic_demo" : "not_configured",
      dashboardBedInventorySource: persistent ? "synthetic_demo" : "not_configured",
      dashboardTaskQueueSource: persistent ? "synthetic_demo" : "not_configured",
      campusOperationalProjectionSource: persistent ? "synthetic_demo" : "not_configured",
      dashboardWorkforceSource: persistent ? "synthetic_demo" : "not_configured",
      pisetOperationalProjection: persistent ? "versioned_governed_aggregate" : "not_connected",
      legacyVolatileEndpointsRemain: [],
      legacyOperationalCommands: "disabled_with_410_and_canonical_endpoint",
      clinicalCoreWriteback: false,
      coordinatedDemoReset: false,
      persistentOperationsReset: "preserved_by_scenario_reset"
    },
    boundaries: [
      "The command center and campus operational projection read the same canonical patients, encounters, beds, assignments, tasks and append-only events from the dedicated synthetic_demo PostgreSQL schema.",
      "Legacy in-memory patient, bed, task and admission commands are disabled; supported reads are projected from synthetic_demo and legacy writes return HTTP 410 with the canonical operational endpoint.",
      "The campus keeps static conceptual geometry and separate what-if scenario results, but live patient/bed/task/event counters are projected from the same synthetic_demo source as the command center.",
      "The demo Workforce roster, planning targets, assignments and append-only events are persisted only in synthetic_demo; they never query or reuse institutional identity.workforce_assignments.",
      "Demo staffing targets are scenario parameters and do not represent actual employees, professional credentials, legal staffing ratios or evidence of care adequacy.",
      "PISET receives only versioned read-only facility aggregates; small cells are suppressed and patient-level identifiers or encounter rows are not exported.",
      "The legacy demonstration reset does not delete or reset durable synthetic_demo operations.",
      "Neither the synthetic operations schema nor the demo endpoints read or write the authenticated PostgreSQL clinical Core or external hospital systems.",
      "DEMO role headers are simulation controls, not institutional authentication or authorization."
    ]
  };
}

function resetDemoState() {
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, structuredClone(demoSeed));
  const syntheticReset = syntheticHospital.handle("POST", "/api/synthetic-hospital/reset", {});
  if (!syntheticReset || syntheticReset.status !== 200) {
    throw new Error("No fue posible reiniciar los escenarios del campus.");
  }
  return {
    reset: true,
    resetAt: new Date().toISOString(),
    workspaces: ["syntheticHospitalScenarios"],
    operationalRecordsPreserved: true,
    operationalSource: syntheticOperations ? "synthetic_demo" : "not_configured"
  };
}
const workspaceData = {"diagnostics":{"title":"Diagnóstico y laboratorio","description":"Seguimiento de solicitudes y resultados sintéticos.","columns":["Solicitud","Paciente","Servicio","Estado","Responsable"],"rows":[["LAB-DEMO-201","DEMO-002","Laboratorio","Pendiente de reconocimiento","Equipo médico"],["IMG-DEMO-114","DEMO-004","Imagenología","Estudio realizado · informe pendiente","Radiología"],["LAB-DEMO-202","DEMO-001","Laboratorio","En proceso","Laboratorio"]]},"pharmacy":{"title":"Farmacia y medicamentos","description":"Vista operativa de conciliación, dispensación e inventario ficticio. No permite prescribir.","columns":["Elemento","Referencia","Existencia","Estado"],"rows":[["Medicamento DEMO A","MED-001","120 unidades","Disponible"],["Medicamento DEMO B","MED-002","18 unidades","Reposición sugerida"],["Conciliación DEMO-001","ENC-DEMO-1001","Pendiente","Revisión profesional"]]},"supply":{"title":"Abasto y suministros","description":"Existencias y solicitudes de reposición de ejemplo.","columns":["Insumo","Almacén","Existencia","Estado"],"rows":[["Material de curación","Central","64 cajas","Disponible"],["Equipo de protección","Central","12 cajas","Reposición sugerida"],["Solución DEMO","Farmacia","31 unidades","Disponible"]]},"finance":{"title":"Finanzas y ciclo de ingresos","description":"Indicadores administrativos sintéticos; no representan contabilidad oficial.","columns":["Proceso","Referencia","Estado","Área responsable"],"rows":[["Cuenta hospitalaria","FIN-DEMO-01","En conciliación","Finanzas"],["Autorización","FIN-DEMO-02","Pendiente","Trabajo social"],["Corte operativo","FIN-DEMO-03","Preparado","Administración"]]},"facilities":{"title":"Infraestructura y biomédica","description":"Disponibilidad de equipo e incidencias de mantenimiento ficticias.","columns":["Activo","Ubicación","Orden","Estado"],"rows":[["Monitor DEMO-01","Urgencias","MTTO-101","Operativo"],["Bomba DEMO-04","Medicina Interna","MTTO-102","Mantenimiento programado"],["Elevador DEMO-02","Edificio A","MTTO-103","Operativo"]]},"intelligence":{"title":"Inteligencia institucional","description":"Indicadores descriptivos de ejemplo; requieren definición y validación institucional.","columns":["Indicador","Valor DEMO","Ventana","Nota"],"rows":[["Ocupación hospitalaria","78.9%","Corte diario","Denominador sintético"],["Tiempo de asignación de cama","42 min","Últimos 7 días","No validado"],["Tareas con responsable","94%","Corte diario","Indicador de workflow"]]}};
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml"};
const json=(res,status,payload)=>{res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(JSON.stringify(payload));};
const readBody=async(req,maxBytes=8192)=>{let raw="";for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>maxBytes)throw Object.assign(new Error("Payload demasiado grande"),{status:413,code:"PAYLOAD_TOO_LARGE"});}try{return JSON.parse(raw||"{}");}catch{throw Object.assign(new Error("JSON inválido"),{status:400,code:"INVALID_JSON"});}};
const readRawBody=async(req,maxBytes)=>{const chunks=[];let length=0;for await(const chunk of req){const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);length+=bytes.length;if(length>maxBytes)throw Object.assign(new Error("Audio demasiado grande"),{status:413,code:"AUDIO_TOO_LARGE"});chunks.push(bytes);}return Buffer.concat(chunks,length);};
function roleOf(req){return assertRole(req.headers["x-demo-role"]||"director");}
function can(role,permission){const map={task_update:["director","nurse","admissions","medical_records","quality","it_admin"],clinical:["doctor","nurse","medical_records"],beds:["director","nurse","admissions"],admissions:["director","nurse","admissions"],governance:["director","medical_records","quality","it_admin"]};return (map[permission]||[]).includes(role);}
const syntheticLoadDiagnosticsToken = process.env.MEDFLOW_SYNTHETIC_LOAD_DIAGNOSTICS_TOKEN || "";
function hasLoadDiagnosticsAccess(req) {
  const supplied = req.headers["x-medflow-load-diagnostics-token"];
  if (!syntheticLoadDiagnosticsToken || typeof supplied !== "string") return false;
  const expectedBytes = Buffer.from(syntheticLoadDiagnosticsToken);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}
const server=http.createServer(async(req,res)=>{
  for(const [name,value] of Object.entries(securityHeaders))res.setHeader(name,value);
  const url=new URL(req.url,"http://localhost");
  try{
    if (url.pathname === "/_internal/medflow/load-diagnostics") {
      if (runtimeMode !== "demo" || req.headers.host !== "medflow-demo:4173" || !syntheticDemoPool || !hasLoadDiagnosticsAccess(req)) {
        return json(res, 404, { error: { code: "NOT_FOUND", message: "Endpoint no encontrado." } });
      }
      if (req.method !== "GET") {
        return json(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Método no permitido." } });
      }
      const memory = process.memoryUsage();
      const cpu = process.cpuUsage();
      return json(res, 200, {
        environment: "SYNTHETIC_ONLY",
        sampled_at: new Date().toISOString(),
        postgres_pool: {
          max: syntheticDemoPool.options.max,
          total_count: syntheticDemoPool.totalCount,
          idle_count: syntheticDemoPool.idleCount,
          waiting_count: syntheticDemoPool.waitingCount
        },
        process: {
          uptime_seconds: process.uptime(),
          cpu_microseconds: { user: cpu.user, system: cpu.system },
          memory_bytes: {
            rss: memory.rss,
            heap_used: memory.heapUsed,
            heap_total: memory.heapTotal,
            external: memory.external,
            array_buffers: memory.arrayBuffers
          }
        }
      });
    }
    if (runtimeMode === "demo" && url.pathname.startsWith("/api/data-sources")) {
      const result = dataSourceService.handle(req.method, url.pathname);
      if (result) return json(res, result.status, envelope("data-source-registry", result.data));
    }
    if (url.pathname === "/api/demo/manifest") {
      if (runtimeMode !== "demo") return json(res, 404, { error: { code: "NOT_FOUND", message: "Endpoint no encontrado." } });
      if (req.method !== "GET") return json(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Método no permitido." } });
      return json(res, 200, envelope("demo-manifest", buildDemoManifest()));
    }
    if (url.pathname === "/api/demo/reset") {
      if (runtimeMode !== "demo") return json(res, 404, { error: { code: "NOT_FOUND", message: "Endpoint no encontrado." } });
      if (req.method !== "POST") return json(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Método no permitido." } });
      const command = await readBody(req);
      if (Object.keys(command).length) return json(res, 400, { error: { code: "UNKNOWN_FIELD", message: "El reinicio no acepta parámetros." } });
      return json(res, 200, envelope("demo-reset", resetDemoState()));
    }
    if(runtimeMode==="demo"&&url.pathname.startsWith("/api/synthetic-voice/")){
      if(!syntheticVoice)return json(res,503,{error:{code:"SYNTHETIC_VOICE_NOT_CONFIGURED",message:"La custodia local de voz requiere PostgreSQL synthetic_demo, clave AES-256-GCM y volumen local configurados."}});
      if(req.method==="POST"&&/^\/api\/synthetic-voice\/sessions\/[0-9a-f-]{36}\/audio$/i.test(url.pathname)){
        const contentType=String(req.headers["content-type"]||"").split(";")[0].trim().toLowerCase();
        if(contentType!=="audio/wav")return json(res,415,{error:{code:"UNSUPPORTED_MEDIA_TYPE",message:"La captura DEMO solo acepta audio/wav PCM."}});
        const bytes=await readRawBody(req,1500000);
        const result=await syntheticVoice.handle(req.method,url.pathname,bytes,roleOf(req));
        return json(res,result.status,result.body);
      }
      const result=await syntheticVoice.handle(req.method,url.pathname,req.method==="POST"?await readBody(req,8192):undefined,roleOf(req));
      if(result.body && Buffer.isBuffer(result.body)){
        res.writeHead(result.status,{"content-type":result.contentType||"application/octet-stream",...(result.headers||{})});
        return res.end(result.body);
      }
      return json(res,result.status,result.body);
    }
    if(runtimeMode==="demo"&&url.pathname.startsWith("/api/synthetic-operations/")){
      if(!syntheticOperations)return json(res,503,{error:{code:"SYNTHETIC_DATABASE_NOT_CONFIGURED",message:"La base de operaciones sintéticas es obligatoria. No existe una fuente operativa volátil alternativa."}});
      if(!["GET","POST","PATCH"].includes(req.method))return json(res,405,{error:{code:"METHOD_NOT_ALLOWED",message:"Método no permitido."}});
      const body=["POST","PATCH"].includes(req.method)?await readBody(req,65536):undefined;
      const result=await syntheticOperations.handle(req.method,url.pathname+url.search,body,roleOf(req));
      return json(res,result.status,result.body);
    }
    if(req.method==="GET"&&url.pathname==="/healthz")return json(res,200,{status:"ok"});
    if(runtimeMode==="demo"&&url.pathname.startsWith("/api/health-system/")){
      if(req.method!=="GET")return json(res,405,{error:{code:"METHOD_NOT_ALLOWED",message:"El registro sanitario de referencia es de solo lectura en DEMO."}});
      const result=syntheticHospital.handle("GET",url.pathname+url.search);
      if(result)return json(res,result.status,result.body);
      return json(res,404,{error:{code:"NOT_FOUND",message:"Ruta del registro sanitario no encontrada."}});
    }
    if (url.pathname.startsWith("/api/strategic-planning/")) {
      if (runtimeMode !== "demo" || !strategicPlanning) {
        return json(res, 404, { error: { code: "NOT_FOUND", message: "Endpoint no encontrado." } });
      }
      if (!["GET", "POST"].includes(req.method)) {
        return json(res, 405, { error: { code: "METHOD_NOT_ALLOWED", message: "Método no permitido." } });
      }
      const body = req.method === "POST" ? await readBody(req, 16384) : undefined;
      const result = strategicPlanning.handle(req.method, url.pathname, body);
      return json(res, result.status, result.body);
    }
    if(runtimeMode==="demo"&&url.pathname.startsWith("/api/synthetic-hospital/")){
      const legacyOperationalRoutes = new Set(["/api/synthetic-hospital/state","/api/synthetic-hospital/events","/api/synthetic-hospital/tasks","/api/synthetic-hospital/patients","/api/synthetic-hospital/beds","/api/synthetic-hospital/commands"]);
      if(legacyOperationalRoutes.has(url.pathname)){
        return json(res,410,{error:{code:"CAMPUS_OPERATIONAL_STATE_MOVED",message:"El estado operativo del campus usa la proyección PostgreSQL canónica.",canonicalEndpoint:"/api/synthetic-operations/campus-projection"}});
      }
      if(!["GET","POST"].includes(req.method))return json(res,405,{error:{code:"METHOD_NOT_ALLOWED",message:"Método no permitido."}});
      const body=req.method==="POST"?await readBody(req):undefined;
      const result=syntheticHospital.handle(req.method,url.pathname,body);
      if(result)return json(res,result.status,result.body);
    }
    if(runtimeMode==="institutional"&&req.method==="GET"&&url.pathname==="/core/identity-review/config"){
      if(!oidcBrowserConfig||!verifyAccessToken)return json(res,503,{error:{code:"OIDC_BROWSER_NOT_CONFIGURED",message:"Institutional browser OIDC is not configured"}});
      return json(res,200,{oidc:oidcBrowserConfig});
    }
    if(req.method==="GET"&&url.pathname==="/core/piset/config"){
      if(runtimeMode==="institutional"&&!oidcPisetBrowserConfig)return json(res,503,{error:{code:"OIDC_BROWSER_NOT_CONFIGURED",message:"PISET browser OIDC is not configured"}});
      return json(res,200,{mode:runtimeMode,oidc:oidcPisetBrowserConfig});
    }
    if(runtimeMode==="institutional"&&req.method==="GET"&&url.pathname==="/core/institution-setup/config"){
      if(!oidcSetupBrowserConfig||!verifyAccessToken)return json(res,503,{error:{code:"OIDC_BROWSER_NOT_CONFIGURED",message:"Institutional setup OIDC is not configured"}});
      return json(res,200,{oidc:oidcSetupBrowserConfig});
    }
    if(runtimeMode==="institutional"&&req.method==="GET"&&url.pathname==="/core/workforce/config"){
      if(!oidcWorkforceBrowserConfig||!verifyAccessToken)return json(res,503,{error:{code:"OIDC_BROWSER_NOT_CONFIGURED",message:"Workforce browser OIDC is not configured"}});
      return json(res,200,{oidc:oidcWorkforceBrowserConfig});
    }
    if(runtimeMode==="institutional"&&req.method==="GET"&&url.pathname==="/core/clinical-documentation/config"){
      if(!oidcClinicalDocumentationBrowserConfig||!verifyAccessToken)return json(res,503,{error:{code:"OIDC_BROWSER_NOT_CONFIGURED",message:"Clinical-documentation browser OIDC is not configured; register the MEDFLOW clinical documentation redirect URI"}});
      return json(res,200,{oidc:oidcClinicalDocumentationBrowserConfig});
    }
    if(url.pathname.startsWith("/scim/v2")){
      if(runtimeMode!=="institutional")return json(res,404,{error:{code:"NOT_FOUND",message:"SCIM endpoint not found"}});
      return await handleScimV2(req,res,url);
    }
    if(url.pathname.startsWith("/core/v1")){
      if(runtimeMode!=="institutional")return json(res,404,{error:{code:"NOT_FOUND",message:"Endpoint no encontrado."}});
      return await handleCoreV1(req,res,url);
    }
    if(runtimeMode==="demo"&&req.method==="GET"&&url.pathname==="/api/health")return json(res,200,envelope("health",{status:"ok",mode:"synthetic-demo",persistence:syntheticDemoPool?"postgresql-canonical-operational-state":"not-configured",syntheticOperationsPersistence:syntheticDemoPool?"dedicated-postgresql-schema":"not-configured",database:"clinical-core-not-configured",syntheticVoiceCustody:syntheticVoice?"local-aes256gcm":"not-configured"}));
    if(runtimeMode==="demo"&&url.pathname.startsWith("/api/")){
      const role=roleOf(req);
      if(url.pathname==="/api/piset/overview"&&req.method==="GET"){
        if(!["director","quality","it_admin"].includes(role))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a inteligencia institucional PISET."}});
        const operationalProjection=syntheticOperations?await syntheticOperations.pisetProjection():null;
        return json(res,200,envelope("piset-overview",pisetDemo.overview({operationalProjection})));
      }
      if(url.pathname==="/api/piset/alerts"&&req.method==="GET"){
        if(!["director","quality","it_admin"].includes(role))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a alertas PISET."}});
        return json(res,200,envelope("piset-alerts",pisetDemo.alerts()));
      }
      if(url.pathname==="/api/piset/sources"&&req.method==="GET"){
        if(!["director","quality","it_admin"].includes(role))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a fuentes PISET."}});
        return json(res,200,envelope("piset-sources",pisetDemo.sources()));
      }
      if(url.pathname==="/api/piset/imports"&&req.method==="POST"){
        if(role!=="it_admin")return json(res,403,{error:{code:"FORBIDDEN",message:"Solo administración TI puede importar conjuntos agregados en el entorno DEMO."}});
        const result=pisetDemo.import(await readBody(req,2097152));
        return json(res,201,envelope("piset-import",result));
      }
      const pisetReviewMatch=url.pathname.match(new RegExp("^/api/piset/alerts/([A-Za-z0-9-]+)/reviews$"));
      if(pisetReviewMatch&&req.method==="POST"){
        if(!["director","quality"].includes(role))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no puede revisar alertas PISET."}});
        const result=pisetDemo.review(pisetReviewMatch[1],await readBody(req));
        return json(res,200,envelope("piset-alert-review",result));
      }
      if(req.method==="GET"&&url.pathname==="/api/session")return json(res,200,envelope("session",{role,label:ROLE_LABELS[role],modules:MODULES[role],institution:state.institution}));
      if(req.method==="GET"&&url.pathname==="/api/overview"){
        if(!syntheticOperations)return json(res,503,{error:{code:"SYNTHETIC_DATABASE_NOT_CONFIGURED",message:"El censo operativo requiere PostgreSQL synthetic_demo."}});
        const data=await syntheticOperations.overview();
        const taskResult=await syntheticOperations.handle("GET","/api/synthetic-operations/tasks",undefined,role);
        return json(res,200,envelope("overview",{institution:state.institution,metrics:data.totals,activity:[],tasks:taskResult.body.data.tasks.filter(task=>!["completed","cancelled"].includes(task.status)).slice(0,5),provenance:data.provenance}));
      }
      if(req.method==="GET"&&url.pathname==="/api/patients"){
        if(!syntheticOperations)return json(res,503,{error:{code:"SYNTHETIC_DATABASE_NOT_CONFIGURED",message:"El censo operativo requiere PostgreSQL synthetic_demo."}});
        return json(res,200,envelope("patients",await syntheticOperations.patientCensus()));
      }
      if(req.method==="GET"&&url.pathname==="/api/beds"){
        if(!can(role,"beds"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a camas."}});
        if(!syntheticOperations)return json(res,503,{error:{code:"SYNTHETIC_DATABASE_NOT_CONFIGURED",message:"El inventario de camas requiere PostgreSQL synthetic_demo."}});
        return json(res,200,envelope("beds",await syntheticOperations.bedInventory()));
      }
      if(req.method==="GET"&&url.pathname==="/api/tasks"){
        if(!syntheticOperations)return json(res,503,{error:{code:"SYNTHETIC_DATABASE_NOT_CONFIGURED",message:"La bandeja de tareas requiere PostgreSQL synthetic_demo."}});
        const result=await syntheticOperations.handle("GET","/api/synthetic-operations/tasks",undefined,role);
        return json(res,result.status,envelope("tasks",result.body.data.tasks));
      }
      if(req.method==="POST"&&url.pathname==="/api/admissions"){
        return json(res,410,{error:{code:"LEGACY_VOLATILE_ADMISSION_DISABLED",message:"La admisión volátil está deshabilitada. Usa el flujo operativo persistido.",canonicalEndpoint:"/api/synthetic-operations/journeys"}});
      }
      if(req.method==="POST"&&url.pathname==="/api/intake/import-preview"){
        return json(res,410,{error:{code:"LEGACY_VOLATILE_INTAKE_DISABLED",message:"La comparación de admisión volátil está deshabilitada; el flujo operativo debe partir de un encuentro sintético persistido.",canonicalEndpoint:"/api/synthetic-operations/journeys"}});
      }
      const workspaceMatch=url.pathname.startsWith("/api/workspaces/")?url.pathname.slice("/api/workspaces/".length):null;
      if(req.method==="GET"&&workspaceMatch){
        const name=workspaceMatch;
        if(!MODULES[role].includes(name))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a este módulo."}});
        if(name==="workforce"){
          if(!syntheticOperations)return json(res,503,{error:{code:"SYNTHETIC_DATABASE_NOT_CONFIGURED",message:"Workforce DEMO requiere el roster persistido en synthetic_demo."}});
          return json(res,410,{error:{code:"WORKFORCE_SOURCE_MOVED",message:"El módulo Workforce DEMO ahora consume la proyección persistida de synthetic_demo.",canonicalEndpoint:"/api/synthetic-operations/workforce"}});
        }
        if(!workspaceData[name])return json(res,404,{error:{code:"NOT_FOUND",message:"Módulo no disponible."}});
        return json(res,200,envelope("workspace",workspaceData[name]));
      }
      if(req.method==="GET"&&url.pathname==="/api/governance"){if(!can(role,"governance"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a gobernanza."}});return json(res,200,envelope("governance",{environment:"DEMO",audit_events:state.activity.length,source_of_truth:"Datos sintéticos locales",integrations:[{name:"HIS/EHR",state:"simulado"},{name:"LIS",state:"simulado"},{name:"RIS/PACS",state:"no conectado"}],controls:["Trazabilidad de eventos","Borradores clínicos sujetos a revisión","Datos sintéticos sin PHI","Sin escritura a sistemas externos"]}));}
      const taskMatch=url.pathname.match(/^\/api\/tasks\/([0-9a-f-]{36})$/i);
      if(req.method==="PATCH"&&taskMatch){
        if(!syntheticOperations)return json(res,503,{error:{code:"SYNTHETIC_DATABASE_NOT_CONFIGURED",message:"Las transiciones de tareas requieren PostgreSQL synthetic_demo."}});
        const body=await readBody(req,16384);
        const result=await syntheticOperations.handle("PATCH","/api/synthetic-operations/tasks/"+taskMatch[1],body,role);
        return json(res,result.status,envelope("task",result.body.data));
      }
      return json(res,404,{error:{code:"NOT_FOUND",message:"Endpoint no encontrado."}});
    }
    if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405);return res.end();}
    const requested=url.pathname==="/"?"index.html":decodeURIComponent(url.pathname.slice(1));
    if(runtimeMode==="institutional"&&!isInstitutionalStaticAsset(requested))return json(res,404,{error:{code:"NOT_FOUND",message:"Resource not found"}});
    const file=normalize(join(root,requested));
    const fromRoot=relative(root,file);
    if(fromRoot.startsWith(".."+sep)||isAbsolute(fromRoot)){res.writeHead(403);return res.end();}
    const body=await readFile(file);
    res.writeHead(200,{"content-type":mime[extname(file)]||"application/octet-stream","cache-control":"no-cache"});
    return req.method==="HEAD"?res.end():res.end(body);
  }catch(error){
    const status=statusForError(error);
    const code=status===404?"NOT_FOUND":status===400?"INVALID_REQUEST":error.status?error.code||"REQUEST_ERROR":"INTERNAL_ERROR";
    const message=status===404?"Recurso no encontrado":status===400?"Solicitud inválida":error.status?error.message:"Error interno";
    return json(res,status,{error:{code,message}});
  }
});
const port=Number(process.env.PORT||4173);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error("PORT must be an integer between 1 and 65535");
server.maxHeadersCount=64;
server.headersTimeout=15000;
server.requestTimeout=30000;
server.keepAliveTimeout=5000;
server.on("close",()=>{if(corePool)void corePool.end();if(syntheticDemoPool)void syntheticDemoPool.end();});
server.listen(port,"0.0.0.0",()=>console.log("MEDFLOW "+runtimeMode+" runtime listening on port "+port));
let shuttingDown=false;
function shutdown(){
  if(shuttingDown)return;
  shuttingDown=true;
  server.close();
  server.closeIdleConnections?.();
}
process.once("SIGTERM",shutdown);
process.once("SIGINT",shutdown);
