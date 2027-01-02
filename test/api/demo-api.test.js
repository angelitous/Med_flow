import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
const port=4179,base="http://127.0.0.1:"+port;
let child;
test("demo API enforces role scope and supports task state updates",async t=>{
 const output=[];
 const collect=stream=>stream?.on("data",chunk=>{
  output.push(chunk.toString("utf8"));
  while(output.join("").length>8000)output.shift();
 });
 child=spawn(process.execPath,["src/server.js"],{env:{...process.env,PORT:String(port),MEDFLOW_RUNTIME_MODE:"demo",NODE_ENV:"test",MEDFLOW_DATABASE_URL:""},stdio:["ignore","pipe","pipe"]});
 collect(child.stdout);
 collect(child.stderr);
 let exitState="still running";
 child.once("exit",(code,signal)=>{exitState="code="+code+", signal="+signal;});
 t.after(()=>child?.kill("SIGTERM"));
 let ready=false;
 for(let i=0;i<60;i++){try{const r=await fetch(base+"/api/health");if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}
 assert.equal(ready,true,"server did not become ready ("+exitState+"). Child output: "+output.join("").slice(-6000));
 const cspRoutes=["/","/index.html","/core/piset.html","/synthetic-hospital.html","/synthetic-operations.html","/strategic-planning.html"];
 for(const path of cspRoutes){
  const response=await fetch(base+path);
  assert.equal(response.status,200,"demo page should remain available: "+path);
  const policy=response.headers.get("content-security-policy")||"";
  assert.match(policy,/style-src-attr 'none'/,"inline style attributes must be blocked: "+path);
  assert.doesNotMatch(policy,/unsafe-inline/,"unsafe-inline must not be allowed: "+path);
 }
 const planningManifestResponse=await fetch(base+"/api/strategic-planning/manifest");
 assert.equal(planningManifestResponse.status,200,"the demo must expose the local strategic planning manifest");
 const planningManifest=await planningManifestResponse.json();
 assert.equal(planningManifest.data.schemaVersion,"medflow.strategic-planning.v1");
 assert.equal(planningManifest.data.modelVersion,"0.6.0");
 assert.equal(planningManifest.environment,"DEMO");
 assert.equal(planningManifest.data.dataClassification,"public_data_seeded_synthetic");
 assert.equal(planningManifest.data.planningNodeCount,18);
 const planningRun=await fetch(base+"/api/strategic-planning/run",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({seed:123,horizonYears:1,replications:1,scenarioIds:["baseline"]})});
 assert.equal(planningRun.status,200,"the bounded strategic planning runner must execute");
 const planningResult=await planningRun.json();
 assert.equal(planningResult.data.interpretation.calibration,"NOT_CALIBRATED");
 assert.equal(planningResult.data.metadata.seed,123);
 assert.equal(planningResult.data.scenarios.length,1);
 const planningInvalid=await fetch(base+"/api/strategic-planning/run",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({configPath:"/etc/passwd"})});
 assert.equal(planningInvalid.status,400,"the strategic planning API must reject arbitrary configuration paths");
 
 const health=await fetch(base+"/api/health").then(r=>r.json());assert.equal(health.data.persistence,health.data.syntheticOperationsPersistence==="dedicated-postgresql-schema"?"mixed-volatile-and-postgresql-demo":"volatile-memory");
 const manifestResponse=await fetch(base+"/api/demo/manifest");assert.equal(manifestResponse.status,200);
 const manifest=await manifestResponse.json();
 const dataSourceResponse=await fetch(base+"/api/data-sources");
 assert.equal(dataSourceResponse.status,200,"the demo must expose its data-source registry");
 const dataSourcePayload=await dataSourceResponse.json();
 assert.equal(dataSourcePayload.data.connectedSources,0,"registered metadata must not be represented as a live connection");
 assert.equal(dataSourcePayload.data.sources.length,24);
 assert.ok(dataSourcePayload.data.sources.every(source=>source.connectionStatus==="NOT_CONNECTED"));
 assert.ok(dataSourcePayload.data.sources.every(source=>source.clinicalCoreWritebackAllowed===false));
 const mimicSource=await fetch(base+"/api/data-sources/mimic_iv").then(r=>r.json());
 assert.equal(mimicSource.data.accessStatus,"CREDENTIALS_AND_DUA_REQUIRED");
 assert.equal(mimicSource.data.dataPlane,"RESTRICTED_LOCAL_RESEARCH");
 const sourceRegistryWrite=await fetch(base+"/api/data-sources",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});
 assert.equal(sourceRegistryWrite.status,405,"the public source registry must remain read-only");

 assert.equal(manifest.data.environment,"DEMO");
 assert.equal(manifest.data.deployment.sharedLocalServer,true);
 assert.equal(manifest.data.workspaces.hospitalOperations.legacyVolatileData.patientRecords,4);
 assert.equal(manifest.data.workspaces.hospitalOperations.sourceOfTruth,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?"synthetic_demo":"not_configured");
 assert.equal(manifest.data.workspaces.hospitalOperations.persistence,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?"postgresql-dedicated-synthetic-schema":"not_configured");
 assert.equal(manifest.data.workspaces.piset.operationalProjection,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?"/api/piset/overview":"not_connected");
 assert.equal(manifest.data.workspaces.workforce.sourceOfTruth,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?"synthetic_demo":"not_configured");
 assert.equal(manifest.data.workspaces.workforce.rosterEndpoint,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?"/api/synthetic-operations/workforce":null);
 assert.equal(manifest.data.integration.dashboardWorkforceSource,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?"synthetic_demo":"not_configured");
 assert.equal(manifest.data.workspaces.syntheticHospital.modeledBeds,1240);
 assert.equal(manifest.data.integration.sharedPatientRegistry,false);
 assert.equal(manifest.data.integration.sharedOperationalState,false);
 assert.equal(manifest.data.integration.coordinatedDemoReset,false);
 assert.equal(manifest.data.integration.persistentOperationsReset,"not_included_in_legacy-demo-reset");
 assert.equal(manifest.data.integration.dashboardPatientCensusSource,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?"synthetic_demo":"not_configured");
 const denied=await fetch(base+"/api/beds",{headers:{"x-demo-role":"pharmacy"}});assert.equal(denied.status,403);
 const allowed=await fetch(base+"/api/beds",{headers:{"x-demo-role":"nurse"}});assert.equal(allowed.status,200);
 const pharmacy=await fetch(base+"/api/workspaces/pharmacy",{headers:{"x-demo-role":"pharmacy"}});assert.equal(pharmacy.status,200);
 const legacyWorkforce=await fetch(base+"/api/workspaces/workforce",{headers:{"x-demo-role":"director"}});
 assert.equal(legacyWorkforce.status,process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL?410:503);
 if(process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL){
  const workforceResponse=await fetch(base+"/api/synthetic-operations/workforce",{headers:{"x-demo-role":"nurse"}});
  assert.equal(workforceResponse.status,200);
  const workforcePayload=await workforceResponse.json();
  assert.equal(workforcePayload.environment,"SYNTHETIC_ONLY");
  assert.equal(workforcePayload.data.sourceSchema,"synthetic_demo");
  assert.equal(workforcePayload.data.classification,"SYNTHETIC_ONLY");
  assert.equal(workforcePayload.data.projectionVersion,"medflow.synthetic-workforce.coverage.v1");
  assert.equal(workforcePayload.data.geography.facilityCount,3);
  assert.ok(workforcePayload.data.totals.registeredStaffCount>0);
  assert.ok(workforcePayload.data.totals.plannedPositions>workforcePayload.data.totals.assignedPositions);
 }
 const pharmacyDenied=await fetch(base+"/api/workspaces/pharmacy",{headers:{"x-demo-role":"doctor"}});assert.equal(pharmacyDenied.status,403);
 const update=await fetch(base+"/api/tasks/TASK-001",{method:"PATCH",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({status:"in_progress",note:"test"})});assert.equal(update.status,200);
 const task=await update.json();assert.equal(task.data.status,"in_progress");
 const invalid=await fetch(base+"/api/tasks/TASK-001",{method:"PATCH",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({status:"completed",clinical_signoff:true})});assert.equal(invalid.status,400);
 const resetResponse=await fetch(base+"/api/demo/reset",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});
 assert.equal(resetResponse.status,200);
 const resetPayload=await resetResponse.json();assert.equal(resetPayload.data.reset,true);
 assert.deepEqual(resetPayload.data.workspaces,["hospitalOperations","syntheticHospital"]);
 const restoredTask=await fetch(base+"/api/tasks",{headers:{"x-demo-role":"director"}}).then(r=>r.json());
 assert.equal(restoredTask.data.find(item=>item.id==="TASK-001").status,"open");
 const restoredPatient=await fetch(base+"/api/patients",{headers:{"x-demo-role":"director"}}).then(r=>r.json());
 assert.equal(restoredPatient.data.find(item=>item.id==="DEMO-003").status,"Admisión pendiente");
 const restoredCampus=await fetch(base+"/api/synthetic-hospital/overview").then(r=>r.json());
 assert.equal(restoredCampus.data.historyCount,0);
 assert.equal(restoredCampus.data.latestRun,null);
 const resetWithParameters=await fetch(base+"/api/demo/reset",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({scope:"clinical"})});
 assert.equal(resetWithParameters.status,400,"global demo reset must reject unknown parameters");

 const structuredSource={
  target_patient_id:"DEMO-003",patient_reference:"DEMO-003",synthetic:true,
  fields:{
   name:{value:"Paciente DEMO-003",source:{system:"DEMO-HIS",record_id:"SRC-DEMO-003",version:"v1",observed_at:"2026-12-17T00:00:00Z"}},
   age:{value:37,source:{system:"DEMO-HIS",record_id:"SRC-DEMO-003",version:"v1",observed_at:"2026-12-17T00:00:00Z"}},
   service:{value:"Urgencias",source:{system:"DEMO-ADT",record_id:"SRC-DEMO-003",version:"v1",observed_at:"2026-12-17T00:00:00Z"}}
  }
 };
 const sourceDenied=await fetch(base+"/api/intake/import-preview",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"doctor"},body:JSON.stringify(structuredSource)});
 assert.equal(sourceDenied.status,403,"clinical role alone does not grant admission-source review");
 const sourceMismatch=await fetch(base+"/api/intake/import-preview",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({...structuredSource,patient_reference:"DEMO-004"})});
 assert.equal(sourceMismatch.status,409,"source identity must match the operator-selected record exactly");
 const nonSynthetic=await fetch(base+"/api/intake/import-preview",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({...structuredSource,synthetic:false})});
 assert.equal(nonSynthetic.status,400,"this demo adapter accepts synthetic packages only");
 const previewResponse=await fetch(base+"/api/intake/import-preview",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify(structuredSource)});
 assert.equal(previewResponse.status,200);
 const preview=await previewResponse.json();
 assert.equal(preview.data.review_state,"pending_human_review");
 assert.equal(preview.data.fields[0].comparison,"match");
 assert.equal(preview.data.fields[0].review_status,"candidate");
 assert.equal(preview.data.fields[2].provenance.source_system,"DEMO-ADT");
 const discrepantSource=structuredClone(structuredSource);
 discrepantSource.fields.service.value="Medicina Interna";
 const discrepancyResponse=await fetch(base+"/api/intake/import-preview",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify(discrepantSource)});
 assert.equal(discrepancyResponse.status,200);
 const discrepancy=await discrepancyResponse.json();
 assert.equal(discrepancy.data.fields.find(f=>f.field==="service").comparison,"discrepancy");
 const beforeAdmission=await fetch(base+"/api/patients",{headers:{"x-demo-role":"admissions"}}).then(r=>r.json());
 assert.equal(beforeAdmission.data.find(p=>p.id==="DEMO-003").name,"Paciente DEMO-003","preview must not mutate the patient registry");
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

 const healthSystemOverview=await fetch(base+"/api/health-system/overview").then(r=>r.json());
 assert.equal(healthSystemOverview.classification,"PUBLIC_SOURCE_REGISTRY");
 assert.equal(healthSystemOverview.data.municipalityCount,18);
 const healthSystemFacilities=await fetch(base+"/api/health-system/facilities?institution=SESEQ").then(r=>r.json());
 assert.ok(healthSystemFacilities.data.length>0);
 const healthSystemWrite=await fetch(base+"/api/health-system/facilities",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});
 assert.equal(healthSystemWrite.status,405,"health-system reference registry is read-only in DEMO");

 const networkOverviewResponse=await fetch(base+"/api/synthetic-hospital/network/overview");
 assert.equal(networkOverviewResponse.status,200);
 const networkOverview=await networkOverviewResponse.json();
 assert.equal(networkOverview.environment,"SYNTHETIC_ONLY");
 assert.equal(networkOverview.data.network.hospitalCount,3);
 const firstNetworkHospital=networkOverview.data.hospitals[0];
 const networkPatientsResponse=await fetch(base+"/api/synthetic-hospital/network/hospitals/"+firstNetworkHospital.id+"/patients");
 assert.equal(networkPatientsResponse.status,200);
 const networkPatients=(await networkPatientsResponse.json()).data;
 const commandCenterPatients=(await fetch(base+"/api/patients").then(r=>r.json())).data;
 assert.ok(networkPatients.length>0);
 assert.ok(commandCenterPatients.length>0);
 assert.equal(commandCenterPatients.some(patient=>
  networkPatients.some(networkPatient=>patient.id===networkPatient.id)
 ),false,"three-hospital synthetic network must not be conflated with the separate command-center patient registry");
 const networkRun=await fetch(base+"/api/synthetic-hospital/network/run",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({scenarioId:"baseline",seed:23,replications:1,horizonHours:2})});
 assert.equal(networkRun.status,201);
 const networkRuns=await fetch(base+"/api/synthetic-hospital/network/runs").then(r=>r.json());
 assert.equal(networkRuns.data.length,1);
 const coordinatedReset=await fetch(base+"/api/demo/reset",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});
 assert.equal(coordinatedReset.status,200);
 const networkRunsAfterReset=await fetch(base+"/api/synthetic-hospital/network/runs").then(r=>r.json());
 const networkTransfersAfterReset=await fetch(base+"/api/synthetic-hospital/network/transfers").then(r=>r.json());
 assert.equal(networkRunsAfterReset.data.length,0);
 assert.equal(networkTransfersAfterReset.data.length,0);
 const operationsOverviewResponse=await fetch(base+"/api/synthetic-operations/overview",{headers:{"x-demo-role":"admissions"}});
 if(process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL){
  assert.equal(operationsOverviewResponse.status,200);
  const operationsOverview=await operationsOverviewResponse.json();
  assert.equal(operationsOverview.environment,"SYNTHETIC_ONLY");
  assert.equal(operationsOverview.data.persistence,"postgresql-dedicated-synthetic-schema");
  assert.equal(operationsOverview.data.totals.hospitals,3);
  assert.equal(operationsOverview.data.totals.referenceBeds,501);
  assert.equal(operationsOverview.data.totals.inventoryBeds,501);
  const doctorDeniedOperations=await fetch(base+"/api/synthetic-operations/journeys",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"doctor"},body:"{}"});
  assert.equal(doctorDeniedOperations.status,403,"clinical demo role does not grant the synthetic admission command permission");  const syntheticHospitals=await fetch(base+"/api/synthetic-operations/hospitals",{headers:{"x-demo-role":"admissions"}}).then(r=>r.json());
  const testHospital=syntheticHospitals.data[0];
  const testService=testHospital.services[0];
  const durableCreate=await fetch(base+"/api/synthetic-operations/journeys",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({hospitalId:testHospital.id,serviceId:testService.id,triageAcuity:3,evolutionNote:"Persistencia ante reinicio de los espacios base.",idempotencyKey:"api-reset-preserve-"+Date.now()})});
  assert.equal(durableCreate.status,201);
  const durableEncounter=(await durableCreate.json()).data.encounter.id;
  const resetBaseAgain=await fetch(base+"/api/demo/reset",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"director"},body:"{}"});
  assert.equal(resetBaseAgain.status,200);
  const afterBaseReset=await fetch(base+"/api/synthetic-operations/journeys/"+durableEncounter,{headers:{"x-demo-role":"admissions"}});
  assert.equal(afterBaseReset.status,200,"base demo reset must not erase persisted synthetic operations");
  assert.equal((await afterBaseReset.json()).data.encounter.status,"reviewed");
  const projectedPatients=await fetch(base+"/api/synthetic-operations/patients",{headers:{"x-demo-role":"admissions"}}).then(r=>r.json());
  assert.equal(projectedPatients.environment,"SYNTHETIC_ONLY");
  assert.ok(projectedPatients.data.some(item=>item.encounter_id===durableEncounter),"patient census projection must include the durable encounter");
  const projectedBeds=await fetch(base+"/api/synthetic-operations/beds",{headers:{"x-demo-role":"admissions"}}).then(r=>r.json());
  assert.equal(projectedBeds.environment,"SYNTHETIC_ONLY");
  assert.equal(projectedBeds.data.length,501);
  assert.equal(projectedBeds.data.filter(item=>item.status==="occupied").length,1);
  const reconciledOverview=await fetch(base+"/api/synthetic-operations/overview",{headers:{"x-demo-role":"admissions"}}).then(r=>r.json());
  assert.equal(reconciledOverview.data.totals.occupiedBeds,1);
  assert.equal(reconciledOverview.data.reconciliation.bedStatusDiscrepancies,0);
  assert.equal(reconciledOverview.data.reconciliation.activeBedAssignments,1);
  const pisetResponse=await fetch(base+"/api/piset/overview",{headers:{"x-demo-role":"director"}});
  assert.equal(pisetResponse.status,200);
  const piset=(await pisetResponse.json()).data.operational_capacity;
  assert.equal(piset.source_schema,"synthetic_demo");
  assert.equal(piset.projection_version,"medflow.synthetic-operations.piset-capacity.v1");
  assert.equal(piset.period.kind,"point_in_time");
  assert.equal(piset.geography.level,"facility");
  assert.equal(piset.denominator.measure,"inventoryBeds");
  assert.equal(piset.denominator.value,501);
  assert.equal(piset.totals.occupiedBeds,null,"single-encounter occupied cells must be suppressed");
  assert.equal(piset.totals.activeEncounters,null,"small active-encounter counts must be suppressed across all facilities");
  assert.ok(piset.privacy.suppressed_measures.includes("occupiedBeds"));
  assert.equal(piset.privacy.patient_level_fields_included,false);
  assert.equal(piset.hospitals[0].measures.occupiedBeds,null);
  const durableDischarge=await fetch(base+"/api/synthetic-operations/journeys/"+durableEncounter+"/discharge",{method:"POST",headers:{"content-type":"application/json","x-demo-role":"admissions"},body:JSON.stringify({idempotencyKey:"api-reset-discharge-"+Date.now(),dischargeSummary:"Cleanup after API reset persistence test."})});
  assert.equal(durableDischarge.status,201);
 }else{
  assert.equal(operationsOverviewResponse.status,503,"persistent synthetic operations must fail closed when the isolated database is not configured");
 }
});
