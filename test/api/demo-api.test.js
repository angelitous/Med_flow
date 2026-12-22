import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
const port=4179,base="http://127.0.0.1:"+port;
let child;
test("demo API enforces role scope and supports task state updates",async t=>{
 child=spawn(process.execPath,["src/server.js"],{env:{...process.env,PORT:String(port)},stdio:"ignore"});
 t.after(()=>child?.kill("SIGTERM"));
 let ready=false;
 for(let i=0;i<40;i++){try{const r=await fetch(base+"/api/health");if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal(ready,true,"server did not become ready");
 const health=await fetch(base+"/api/health").then(r=>r.json());assert.equal(health.data.persistence,"volatile-memory");
 const denied=await fetch(base+"/api/beds",{headers:{"x-demo-role":"pharmacy"}});assert.equal(denied.status,403);
 const allowed=await fetch(base+"/api/beds",{headers:{"x-demo-role":"nurse"}});assert.equal(allowed.status,200);
 const pharmacy=await fetch(base+"/api/workspaces/pharmacy",{headers:{"x-demo-role":"pharmacy"}});assert.equal(pharmacy.status,200);
 const pharmacyDenied=await fetch(base+"/api/workspaces/pharmacy",{headers:{"x-demo-role":"doctor"}});assert.equal(pharmacyDenied.status,403);
 const update=await fetch(base+"/api/tasks/TASK-001",{method:"PATCH",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({status:"in_progress",note:"test"})});assert.equal(update.status,200);
 const task=await update.json();assert.equal(task.data.status,"in_progress");
 const invalid=await fetch(base+"/api/tasks/TASK-001",{method:"PATCH",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({status:"completed",clinical_signoff:true})});assert.equal(invalid.status,400);
});
