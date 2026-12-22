import {
  beginClinicalWorkspaceLogin,
  completeClinicalWorkspaceLogin
} from "./oidc-pkce-client.js";

let oidcConfig = null;
let accessToken = null;
let accessTokenExpiresAt = null;
let assessmentSnapshot = null;
let activeAssessmentId = null;

const byId = id => document.getElementById(id);

function setStatus(target, message, kind = "") {
  const el = byId(target);
  if (!el) return;
  el.textContent = message;
  el.className = kind ? "global-status " + kind : "muted";
}

function setGlobal(message, kind = "") {
  setStatus("globalStatus", message, kind);
}

function normalizeOidcConfig(raw) {
  const source = raw?.data ?? raw?.config ?? raw;
  if (!source || typeof source !== "object") throw new Error("El servidor no devolvió configuración OIDC.");
  const pick = (...keys) => {
    for (const key of keys) {
      if (typeof source[key] === "string" && source[key].trim()) return source[key].trim();
    }
    return null;
  };
  const redirectUri = new URL("/core/clinical-workspace.html", window.location.origin).toString();
  return {
    issuer: pick("issuer", "issuerUrl", "issuer_url"),
    authorizationEndpoint: pick("authorizationEndpoint", "authorization_endpoint", "authorizationUrl", "authorization_url"),
    tokenEndpoint: pick("tokenEndpoint", "token_endpoint"),
    clientId: pick("clientId", "client_id"),
    scope: pick("scope", "scopes") || "openid profile",
    redirectUri
  };
}

async function loadOidcConfig() {
  const response = await fetch("/core/piset/config", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: { accept: "application/json" }
  });
  if (!response.ok) throw new Error("No fue posible consultar la configuración institucional OIDC (HTTP " + response.status + ").");
  let body;
  try { body = await response.json(); } catch { throw new Error("La configuración OIDC no devolvió JSON válido."); }
  const config = normalizeOidcConfig(body);

  if ((!config.authorizationEndpoint || !config.tokenEndpoint) && config.issuer) {
    const discoveryUrl = new URL(".well-known/openid-configuration", config.issuer.endsWith("/") ? config.issuer : config.issuer + "/");
    const discoveryResponse = await fetch(discoveryUrl, { credentials: "omit", cache: "no-store" });
    if (!discoveryResponse.ok) throw new Error("No fue posible descubrir los endpoints OIDC del proveedor institucional.");
    const discovery = await discoveryResponse.json();
    config.authorizationEndpoint ||= discovery.authorization_endpoint;
    config.tokenEndpoint ||= discovery.token_endpoint;
  }
  for (const key of ["authorizationEndpoint", "tokenEndpoint", "clientId"]) {
    if (!config[key]) throw new Error("Falta " + key + " en la configuración OIDC institucional.");
  }
  return config;
}

function currentContext(purpose = "treatment") {
  const tenantId = byId("tenantId").value.trim();
  const facilityId = byId("facilityId").value.trim();
  if (!tenantId || !facilityId) throw new Error("Captura el Tenant ID y el Facility ID asignados por tu institución.");
  return { tenantId, facilityId, purpose };
}

function makeIdempotencyKey(prefix) {
  return prefix + "-" + crypto.randomUUID();
}

async function apiRequest(path, {
  method = "GET",
  body,
  purpose = "treatment",
  idempotencyKey = makeIdempotencyKey("clinical-ui")
} = {}) {
  if (!accessToken) throw new Error("La sesión institucional no está activa. Inicia sesión nuevamente.");
  if (accessTokenExpiresAt && Date.now() >= accessTokenExpiresAt) {
    accessToken = null;
    accessTokenExpiresAt = null;
    byId("workspace").hidden = true;
    byId("authPanel").hidden = false;
    throw new Error("La sesión expiró. Inicia sesión nuevamente.");
  }
  const context = currentContext(purpose);
  const headers = {
    authorization: "Bearer " + accessToken,
    accept: "application/json",
    "x-medflow-tenant-id": context.tenantId,
    "x-medflow-facility-id": context.facilityId,
    "x-medflow-purpose": context.purpose,
    "x-correlation-id": crypto.randomUUID(),
    "idempotency-key": idempotencyKey
  };
  const options = { method, headers, credentials: "same-origin", cache: "no-store" };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  let payload = {};
  try { payload = await response.json(); } catch { /* The error below remains status-based. */ }
  if (response.status === 401) {
    accessToken = null;
    accessTokenExpiresAt = null;
    byId("workspace").hidden = true;
    byId("authPanel").hidden = false;
    throw new Error("El servidor rechazó la sesión. Vuelve a iniciar sesión.");
  }
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || ("Error HTTP " + response.status);
    const code = payload?.error?.code ? " [" + payload.error.code + "]" : "";
    throw new Error(message + code);
  }
  return payload?.data ?? payload;
}

function parseReferenceList(value) {
  return value.split(",").map(x => x.trim()).filter(Boolean);
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderAssessment(record) {
  assessmentSnapshot = record;
  activeAssessmentId = record.id;
  byId("assessmentVersion").textContent = "Versión " + record.hypothesis_set_version;
  byId("hypothesisFreshness").textContent = "Versión vigente del conjunto: " + record.hypothesis_set_version + ". Si otro profesional registra una decisión, deberás recargar antes de enviar una nueva.";
  byId("assessmentSummary").replaceChildren(
    element("strong", "", "Modelo " + record.model_id + " · " + record.model_version),
    element("div", "status-message",
      "Incertidumbre: " + record.uncertainty_status + " · Uso declarado: " + record.intended_use_code)
  );
  const list = byId("hypothesisList");
  list.replaceChildren();
  for (const hypothesis of record.hypotheses || []) {
    const card = element("article", "hypothesis-card");
    const top = element("div", "hypothesis-top");
    const titleWrap = element("div");
    titleWrap.append(
      element("p", "hypothesis-title", hypothesis.display),
      element("div", "hypothesis-code", hypothesis.concept_code + " · " + hypothesis.code_system)
    );
    top.append(titleWrap, element("span", "rank", "Hipótesis " + hypothesis.rank));
    card.append(top);
    const probability = hypothesis.probability_status === "calibrated" && typeof hypothesis.probability === "number"
      ? "Probabilidad calibrada: " + (hypothesis.probability * 100).toFixed(1) + "%"
      : "Probabilidad individual no disponible / no calibrada";
    card.append(element("p", "evidence", probability));
    const evidence = (hypothesis.evidence_refs || []).map(x => "• " + x).join("\n") || "Sin referencias de evidencia disponibles.";
    card.append(element("pre", "evidence", evidence));

    const feedback = element("div", "feedback-grid");
    const decisionLabel = element("label", "", "Decisión médica");
    const decision = document.createElement("select");
    for (const [value,label] of [
      ["accepted_as_relevant","Relevante para el diferencial"],
      ["rejected_as_not_relevant","No relevante"],
      ["deferred_for_information","Diferir por información faltante"],
      ["prioritized_for_evaluation","Priorizar evaluación"],
      ["clinically_confirmed","Confirmada clínicamente"],
      ["clinically_ruled_out","Descartada clínicamente"]
    ]) {
      const option=document.createElement("option"); option.value=value; option.textContent=label; decision.append(option);
    }
    decisionLabel.append(decision);
    const reasonLabel=element("label","","Código de motivo");
    const reason=document.createElement("input"); reason.value="clinical_compatibility"; reason.maxLength=64; reasonLabel.append(reason);
    const rationaleLabel=element("label","","Razonamiento / justificación");
    const rationale=document.createElement("input"); rationale.maxLength=3000; rationale.placeholder="Documenta tu criterio clínico"; rationaleLabel.append(rationale);
    const evidenceLabel=element("label","","Evidencia referenciada");
    const evidenceInput=document.createElement("input");
    evidenceInput.value=(hypothesis.evidence_refs || []).join(", ");
    evidenceInput.placeholder="opaque:evidence:…";
    evidenceLabel.append(evidenceInput);
    const submit=element("button","primary","Registrar decisión");
    submit.type="button";
    submit.addEventListener("click",async()=>{
      submit.disabled=true;
      try{
        const evidenceRefs=hypothesis.evidence_refs || [];
        await apiRequest("/core/v1/clinical-assessments/"+activeAssessmentId+"/hypothesis-feedback",{
          method:"POST",
          body:{
            hypothesis_id:hypothesis.hypothesis_id,
            decision:decision.value,
            reason_code:reason.value.trim(),
            rationale:rationale.value.trim() || null,
            evidence_refs:parseReferenceList(evidenceInput.value),
            expected_hypothesis_set_version:assessmentSnapshot.hypothesis_set_version
          }
        });
        setGlobal("Decisión registrada. El historial original de la predicción se conservó.", "success");
        await loadAssessment();
      }catch(error){setGlobal(error.message,"error");}
      finally{submit.disabled=false;}
    });
    feedback.append(decisionLabel,reasonLabel,rationaleLabel,evidenceLabel,submit);
    card.append(feedback);
    list.append(card);
  }
  if (!(record.hypotheses || []).length) list.append(element("div","empty-state","Esta evaluación no contiene hipótesis."));
}

async function loadAssessment() {
  const id=byId("assessmentId").value.trim();
  if(!id) throw new Error("Captura el Assessment ID.");
  byId("contextStatus").textContent="Consultando evaluación dentro del alcance autorizado…";
  const record=await apiRequest("/core/v1/clinical-assessments/"+encodeURIComponent(id));
  renderAssessment(record);
  byId("contextStatus").textContent="Evaluación cargada. La autorización se verificó en el servidor.";
}

function setWorkspaceVisible(visible) {
  byId("authPanel").hidden=visible;
  byId("workspace").hidden=!visible;
}

async function initialize() {
  byId("loginButton").addEventListener("click",async()=>{
    byId("loginButton").disabled=true;
    setStatus("authStatus","Redirigiendo al proveedor de identidad institucional…");
    try{
      await beginClinicalWorkspaceLogin(oidcConfig);
    }catch(error){
      setStatus("authStatus",error.message,"error");
      byId("loginButton").disabled=false;
    }
  });
  byId("loadAssessmentButton").addEventListener("click",async()=>{
    byId("loadAssessmentButton").disabled=true;
    try{await loadAssessment();setGlobal("Evaluación disponible en el contexto autorizado.","success");}
    catch(error){setGlobal(error.message,"error");}
    finally{byId("loadAssessmentButton").disabled=false;}
  });
  byId("reconcileButton").addEventListener("click",async()=>{
    byId("reconcileButton").disabled=true;
    try{
      const pending=parseReferenceList(byId("pendingResults").value);
      const tasks=parseReferenceList(byId("followUpTasks").value);
      if(pending.length!==tasks.length) throw new Error("Cada resultado pendiente debe tener una tarea de seguimiento referenciada.");
      const unresolvedItems=tasks.map(taskRef=>({
        item_code:"pending_result_followup",
        task_ref:taskRef,
        safety_relevance:"time_sensitive"
      }));
      const diagnosticResolution=byId("diagnosticResolution").value;
      let primaryDiagnosis=null;
      const diagnosisCode=byId("primaryDiagnosisCode").value.trim();
      if(diagnosticResolution==="diagnosis_established" || diagnosisCode){
        const evidenceRefs=parseReferenceList(byId("primaryDiagnosisEvidence").value);
        if(!diagnosisCode || !byId("primaryDiagnosisSystem").value.trim() ||
           !byId("primaryDiagnosisDisplay").value.trim() || evidenceRefs.length===0){
          throw new Error("Un diagnóstico establecido requiere código, sistema, descripción y evidencia referenciada.");
        }
        primaryDiagnosis={
          concept_code:diagnosisCode,
          code_system:byId("primaryDiagnosisSystem").value.trim(),
          display:byId("primaryDiagnosisDisplay").value.trim(),
          certainty:byId("primaryDiagnosisCertainty").value,
          evidence_refs:evidenceRefs
        };
      }
      const body={
        expected_encounter_version:Number(byId("encounterVersion").value),
        expected_outcome_version:Number(byId("outcomeVersion").value),
        signed_discharge_document_ref:byId("dischargeRef").value.trim(),
        signed_discharge_document_version:Number(byId("dischargeDocumentVersion").value),
        diagnostic_resolution:diagnosticResolution,
        primary_diagnosis:primaryDiagnosis,
        secondary_diagnoses:[],
        disposition:byId("disposition").value,
        pending_result_refs:pending,
        unresolved_items:unresolvedItems,
        follow_up_required:pending.length>0 || Boolean(byId("followUpPlan").value.trim()),
        follow_up_plan_ref:byId("followUpPlan").value.trim() || null
      };
      const result=await apiRequest("/core/v1/encounters/"+encodeURIComponent(byId("encounterId").value.trim())+"/clinical-outcome-reconciliations",{
        method:"POST",body
      });
      byId("outcomeVersion").value=String(result.record_version);
      setStatus("outcomeStatus","Reconciliación guardada como versión "+result.record_version+". La nota firmada original no se modificó.","success");
      setGlobal("Egreso reconciliado. Revisa las tareas pendientes y el seguimiento asignado.","success");
    }catch(error){setStatus("outcomeStatus",error.message,"error");}
    finally{byId("reconcileButton").disabled=false;}
  });
  byId("diagnosticResolution").addEventListener("change",()=>{
    const established=byId("diagnosticResolution").value==="diagnosis_established";
    byId("primaryDiagnosisFields").hidden=!established;
    if(established) setStatus("outcomeStatus","Registra el diagnóstico principal y las referencias de evidencia documentadas; no se completarán datos ausentes.","");
  });
  byId("primaryDiagnosisFields").hidden=true;
  byId("logoutButton").addEventListener("click",()=>{
    accessToken=null;accessTokenExpiresAt=null;assessmentSnapshot=null;activeAssessmentId=null;
    setWorkspaceVisible(false);
    byId("loginButton").disabled=false;
    setStatus("authStatus","Sesión local cerrada. El proveedor de identidad puede conservar su propia sesión SSO.");
  });

  try{
    oidcConfig=await loadOidcConfig();
    const callbackTokens=await completeClinicalWorkspaceLogin(oidcConfig);
    if(callbackTokens){
      accessToken=callbackTokens.accessToken;
      accessTokenExpiresAt=callbackTokens.expiresIn ? Date.now()+callbackTokens.expiresIn*1000-30000 : null;
      setWorkspaceVisible(true);
      setGlobal("Sesión institucional activa. Completa el contexto autorizado para consultar un encuentro.","success");
      setStatus("authStatus","Autenticación completada.");
    }else{
      setStatus("authStatus","Listo para iniciar sesión con OIDC institucional.");
    }
  }catch(error){
    setStatus("authStatus",error.message,"error");
    byId("loginButton").disabled=true;
  }
}

document.addEventListener("DOMContentLoaded",()=>{void initialize();});
