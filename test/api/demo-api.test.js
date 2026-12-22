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

 const admissionPayload={
  patient_id:"DEMO-003",bed_id:"U-203",admission_type:"urgent",origin:"emergency",
  identity_confirmed:true,destination_confirmed:true,administrative_data_confirmed:true
 };
 const doctorDenied=await fetch(base+"/api/admissions",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"doctor"},body:JSON.stringify(admissionPayload)});
 assert.equal(doctorDenied.status,403,"clinical read access does not grant admission allocation authority");
 const missingReview=await fetch(base+"/api/admissions",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({...admissionPayload,identity_confirmed:false})});
 assert.equal(missingReview.status,400,"all human review acknowledgements are required");
 const wrongService=await fetch(base+"/api/admissions",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({...admissionPayload,bed_id:"B-102"})});
 assert.equal(wrongService.status,409,"the intake form cannot allocate a bed outside the episode service");
 const admission=await fetch(base+"/api/admissions",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify(admissionPayload)});
 assert.equal(admission.status,201);
 const result=await admission.json();
 assert.equal(result.data.patient.id,"DEMO-003");
 assert.equal(result.data.patient.bed,"U-203");
 assert.equal(result.data.bed.status,"occupied");
 assert.equal(result.data.autofill_source,"padrón institucional sintético");
 const duplicate=await fetch(base+"/api/admissions",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify(admissionPayload)});
 assert.equal(duplicate.status,409,"a second command must not admit the same pending patient twice");
 const census=await fetch(base+"/api/beds",{headers:{"x-demo-role":"admissions"}}).then(r=>r.json());
 assert.equal(census.data.find(b=>b.id==="U-203").status,"occupied");
 const updatedPatients=await fetch(base+"/api/patients",{headers:{"x-demo-role":"admissions"}}).then(r=>r.json());
 assert.equal(updatedPatients.data.find(p=>p.id==="DEMO-003").status,"Hospitalizada");
});
