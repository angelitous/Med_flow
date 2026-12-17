import http from "node:http";
import {readFile} from "node:fs/promises";
import {extname,join,normalize} from "node:path";
import {fileURLToPath} from "node:url";
import {demoSeed} from "./demo/seed.js";
import {assertRole,assertTaskPatch,envelope,MODULES,ROLE_LABELS} from "./contracts/v1.js";
const root = fileURLToPath(new URL("../public/",import.meta.url));
const state = structuredClone(demoSeed);
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml"};
const json=(res,status,payload)=>{res.writeHead(status,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});res.end(JSON.stringify(payload));};
const readBody=async req=>{let raw="";for await(const chunk of req){raw+=chunk;if(raw.length>8192)throw Object.assign(new Error("Payload demasiado grande"),{status:413,code:"PAYLOAD_TOO_LARGE"});}try{return JSON.parse(raw||"{}");}catch{throw Object.assign(new Error("JSON inválido"),{status:400,code:"INVALID_JSON"});}};
function roleOf(req){return assertRole(req.headers["x-demo-role"]||"director");}
function can(role,permission){const map={task_update:["director","nurse","admissions","medical_records","quality","it_admin"],clinical:["doctor","nurse","medical_records"],beds:["director","nurse","admissions"],governance:["director","medical_records","quality","it_admin"]};return (map[permission]||[]).includes(role);}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  try{
    if(req.method==="GET"&&url.pathname==="/api/health")return json(res,200,envelope("health",{status:"ok",mode:"synthetic-demo",persistence:"volatile-memory",database:"not-configured"}));
    if(url.pathname.startsWith("/api/")){
      const role=roleOf(req);
      if(req.method==="GET"&&url.pathname==="/api/session")return json(res,200,envelope("session",{role,label:ROLE_LABELS[role],modules:MODULES[role],institution:state.institution}));
      if(req.method==="GET"&&url.pathname==="/api/overview")return json(res,200,envelope("overview",{institution:state.institution,metrics:state.metrics,activity:state.activity,tasks:state.tasks.filter(t=>t.status!=="completed").slice(0,5)}));
      if(req.method==="GET"&&url.pathname==="/api/patients")return json(res,200,envelope("patients",state.patients));
      if(req.method==="GET"&&url.pathname==="/api/beds"){if(!can(role,"beds"))return json(res,403,{error:{code:"FORBIDDEN",message:"Tu perfil no tiene acceso a camas."}});return json(res,200,envelope("beds",state.beds));}
      if(req.method==="GET"&&url.pathname==="/api/tasks")return json(res,200,envelope("tasks",state.tasks));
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
    res.writeHead(200,{"content-type":mime[extname(file)]||"application/octet-stream","cache-control":"no-cache"});
    return req.method==="HEAD"?res.end():res.end(body);
  }catch(error){return json(res,error.status||500,{error:{code:error.code||"INTERNAL_ERROR",message:error.status?error.message:"Error interno"}});}
});
const port=Number(process.env.PORT||4173);
server.listen(port,"0.0.0.0",()=>console.log(`MEDFLOW demo listening on http://localhost:${port}`));
