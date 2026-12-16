import {DEFAULT_HOOK_POLICIES,PATHWAY_STAGES,POLICY_LEVELS,SAFETY_HOOKS} from "./catalog.js";
const KNOWN_STAGES=new Set(PATHWAY_STAGES.map(s=>s.id));
function finding({hook,code,message,status="attention",evidenceRef=null}){return {hook,code,message,status,evidenceRef};}
/** Evaluates supplied workflow facts. Missing data remains unknown, never a clinical negative. */
export function evaluateSafetyHooks(input,policies={}){
 const policy={...DEFAULT_HOOK_POLICIES,...policies};
 for(const [hook,level] of Object.entries(policy)) if(!SAFETY_HOOKS.includes(hook)||!POLICY_LEVELS.includes(level)) throw new TypeError(`Invalid safety policy: ${hook}=${level}`);
 const f=input??{}, findings=[], add=(hook,code,message,status,evidenceRef)=>findings.push(finding({hook,code,message,status,evidenceRef}));
 if(f.identity?.match===false)add("identity","IDENTITY_MISMATCH","La identidad requiere resolución antes de continuar.","critical",f.identity.evidenceRef);
 else if(f.identity?.verified!==true)add("identity","IDENTITY_UNVERIFIED","La identidad no está verificada; no asumir coincidencia.","unknown",f.identity?.evidenceRef);
 if(f.allergy?.status==="alert")add("allergy","ALLERGY_ALERT","Existe una alerta de alergia que requiere revisión humana.","critical",f.allergy.evidenceRef);
 else if(!f.allergy||f.allergy.status==="unknown")add("allergy","ALLERGY_STATUS_UNKNOWN","Estado de alergias no documentado o desconocido.","unknown",f.allergy?.evidenceRef);
 if(f.diagnostic?.criticalResultPending===true)add("diagnostic","CRITICAL_RESULT_PENDING","Hay un resultado crítico pendiente de reconocimiento/documentación.","critical",f.diagnostic.evidenceRef);
 if(f.deterioration?.unacknowledged===true)add("deterioration","DETERIORATION_UNACKNOWLEDGED","Hay una señal de deterioro sin acuse documentado.","critical",f.deterioration.evidenceRef);
 if(f.medication?.reconciliationRequired===true&&f.medication?.reconciled!==true)add("medication","MEDICATION_RECONCILIATION_PENDING","Conciliación de medicamentos pendiente.","attention",f.medication.evidenceRef);
 if(f.consent?.required===true&&f.consent?.status!=="documented")add("consent","CONSENT_NOT_DOCUMENTED","Consentimiento requerido sin documentación confirmada.","attention",f.consent.evidenceRef);
 if(f.handoff?.required===true&&f.handoff?.complete!==true)add("handoff","HANDOFF_INCOMPLETE","Entrega/traslado con información pendiente.","attention",f.handoff.evidenceRef);
 if(f.discharge?.pendingItems===true)add("discharge","DISCHARGE_PENDING_ITEMS","El egreso contiene pendientes que requieren responsable y plan.","attention",f.discharge.evidenceRef);
 if(f.followUp?.required===true&&f.followUp?.documented!==true)add("follow_up","FOLLOW_UP_NOT_DOCUMENTED","Continuidad/seguimiento requerido sin documentación.","attention",f.followUp.evidenceRef);
 if(f.supervision?.trainee===true&&f.supervision?.reviewed!==true)add("supervision","SUPERVISION_PENDING","La actividad de personal en formación requiere revisión del supervisor.","attention",f.supervision.evidenceRef);
 return findings.map(item=>({...item,policy:policy[item.hook],action:policy[item.hook]==="block"?"block":policy[item.hook]==="escalate"?"escalate":policy[item.hook]==="confirm"?"confirm":"warn"}));
}
/** Required evidence is institution-configured, not a universal medical standard. */
export function evaluatePathway({currentStage,targetStage,completedEvidence=[],requiredEvidence={},safetyFindings=[]}){
 if(!KNOWN_STAGES.has(currentStage)||!KNOWN_STAGES.has(targetStage))throw new TypeError("Unknown pathway stage");
 const currentOrder=PATHWAY_STAGES.find(s=>s.id===currentStage).order,targetOrder=PATHWAY_STAGES.find(s=>s.id===targetStage).order;
 if(targetOrder<currentOrder)throw new RangeError("Backward transitions require an explicit correction workflow");
 const required=requiredEvidence[targetStage]??[],completed=new Set(completedEvidence),missingEvidence=required.filter(k=>!completed.has(k)),blockingFindings=safetyFindings.filter(x=>x.action==="block");
 return {allowed:missingEvidence.length===0&&blockingFindings.length===0,currentStage,targetStage,missingEvidence,blockingFindings,requiresHumanReview:safetyFindings.some(x=>["confirm","escalate"].includes(x.action))||missingEvidence.length>0};
}
export function createPathwaySnapshot({tenantId,encounterId,patientReference,currentStage="admission",version=1}){
 if(!tenantId||!encounterId||!patientReference)throw new TypeError("tenantId, encounterId and patientReference are required");
 if(!KNOWN_STAGES.has(currentStage))throw new TypeError("Unknown pathway stage");
 return Object.freeze({tenantId,encounterId,patientReference,currentStage,version,stages:PATHWAY_STAGES.map(({id,label,order})=>({id,label,order,status:id===currentStage?"active":"pending"})),createdAt:new Date().toISOString()});
}