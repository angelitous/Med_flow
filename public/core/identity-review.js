(() => {
  "use strict";
  const $ = selector => document.querySelector(selector);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const STATE_KEY = "medflow.identity-review.oauth-state";
  const VERIFIER_KEY = "medflow.identity-review.pkce-verifier";
  let config = null, accessToken = null, tokenExpiresAt = 0, cases = [], selectedCaseId = null, selectedDetail = null;

  function setFeedback(message, kind) {
    const node = $("#feedback"); node.textContent = message || ""; node.className = "feedback" + (kind ? " " + kind : "");
  }
  function randomBase64Url(size) {
    const bytes = new Uint8Array(size); crypto.getRandomValues(bytes);
    let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  async function pkceChallenge(verifier) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    let binary = ""; for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  function safeEndpoint(value, label) {
    const url = new URL(value);
    const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !loopback) || url.username || url.password || url.hash) throw new Error("Configuración inválida: " + label);
    return url;
  }
  async function loadConfig() {
    const response = await fetch("/core/identity-review/config", { cache: "no-store", credentials: "omit" });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error?.message || "Inicio institucional no configurado.");
    config = payload.oidc;
    const callback = new URL(config.redirect_uri);
    if (callback.origin !== window.location.origin || callback.pathname !== window.location.pathname || callback.search || callback.hash) {
      throw new Error("El URI de retorno OIDC no coincide exactamente con esta pantalla.");
    }
    safeEndpoint(config.authorization_endpoint, "authorization endpoint");
    safeEndpoint(config.token_endpoint, "token endpoint");
    $("#config-status").textContent = "Proveedor institucional configurado. Se utilizará Authorization Code + PKCE.";
    $("#login").disabled = false;
  }
  function clearPendingOAuth() { sessionStorage.removeItem(STATE_KEY); sessionStorage.removeItem(VERIFIER_KEY); }
  async function beginLogin() {
    if (!config) throw new Error("La configuración institucional no está disponible.");
    const state = randomBase64Url(32), verifier = randomBase64Url(64), challenge = await pkceChallenge(verifier);
    sessionStorage.setItem(STATE_KEY, state); sessionStorage.setItem(VERIFIER_KEY, verifier);
    const authorization = safeEndpoint(config.authorization_endpoint, "authorization endpoint");
    authorization.searchParams.set("response_type", "code");
    authorization.searchParams.set("client_id", config.client_id);
    authorization.searchParams.set("redirect_uri", config.redirect_uri);
    authorization.searchParams.set("scope", config.scope);
    authorization.searchParams.set("state", state);
    authorization.searchParams.set("code_challenge", challenge);
    authorization.searchParams.set("code_challenge_method", "S256");
    if (config.audience) authorization.searchParams.set(config.audience_parameter || "audience", config.audience);
    window.location.assign(authorization.toString());
  }
  async function completeLogin() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code"), returnedState = params.get("state"), oauthError = params.get("error");
    if (!code && !oauthError) return false;
    window.history.replaceState({}, document.title, window.location.pathname);
    const expectedState = sessionStorage.getItem(STATE_KEY), verifier = sessionStorage.getItem(VERIFIER_KEY);
    clearPendingOAuth();
    if (oauthError) throw new Error("El proveedor rechazó el inicio institucional: " + oauthError);
    if (!code || !returnedState || !expectedState || returnedState !== expectedState || !verifier) {
      throw new Error("Respuesta OIDC inválida: no coincide el estado de autenticación.");
    }
    const body = new URLSearchParams({ grant_type: "authorization_code", client_id: config.client_id, code, redirect_uri: config.redirect_uri, code_verifier: verifier });
    const response = await fetch(config.token_endpoint, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: body.toString(),
      mode: "cors", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer"
    });
    const tokenPayload = await response.json().catch(() => ({}));
    if (!response.ok || typeof tokenPayload.access_token !== "string" || tokenPayload.token_type?.toLowerCase() !== "bearer" ||
        !Number.isFinite(Number(tokenPayload.expires_in)) || Number(tokenPayload.expires_in) <= 0) {
      throw new Error("No se pudo completar el intercambio OIDC. Verifica el CORS del token endpoint y el registro del cliente público.");
    }
    accessToken = tokenPayload.access_token;
    tokenExpiresAt = Date.now() + Number(tokenPayload.expires_in) * 1000;
    $("#auth-panel").hidden = true; $("#workspace").hidden = false; $("#logout").hidden = false;
    setFeedback("Sesión de acceso obtenida. El servidor validará el token y los permisos institucionales en cada solicitud.", "success");
    return true;
  }
  function ensureToken() {
    if (!accessToken || Date.now() >= tokenExpiresAt - 5000) {
      accessToken = null; tokenExpiresAt = 0; $("#workspace").hidden = true; $("#auth-panel").hidden = false; $("#logout").hidden = true;
      throw new Error("La sesión de acceso expiró. Inicia sesión nuevamente.");
    }
  }
  function scopeHeaders() {
    const tenantId = $("#tenant-id").value.trim(), facilityId = $("#facility-id").value.trim(), purpose = $("#purpose").value;
    if (!UUID.test(tenantId) || !UUID.test(facilityId)) throw new Error("Tenant ID y Facility ID deben ser UUID institucionales válidos.");
    return { "x-medflow-tenant-id": tenantId, "x-medflow-facility-id": facilityId, "x-medflow-purpose": purpose };
  }
  async function coreRequest(path, options = {}) {
    ensureToken();
    const headers = { ...(options.headers || {}), ...scopeHeaders(), authorization: "Bearer " + accessToken };
    if (options.body) headers["content-type"] = "application/json";
    const response = await fetch(path, { method: options.method || "GET", headers, body: options.body, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error?.message || "La solicitud al Core falló.");
      error.status = response.status; error.code = payload.error?.code || "REQUEST_FAILED";
      if (response.status === 401) { accessToken = null; tokenExpiresAt = 0; $("#workspace").hidden = true; $("#auth-panel").hidden = false; $("#logout").hidden = true; }
      throw error;
    }
    return payload.data;
  }
  function dateLabel(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "Fecha no disponible" : new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(date);
  }
  function textNode(tag, className, value) {
    const node = document.createElement(tag); if (className) node.className = className;
    node.textContent = value == null || value === "" ? "No disponible" : String(value); return node;
  }
  function statusLabel(status) { return ({ pending: "Pendiente", conflict: "Conflicto", accepted: "Aceptado", rejected: "Rechazado", escalated: "Escalado" })[status] || status; }
  function renderQueue() {
    const root = $("#queue"); root.replaceChildren();
    const term = $("#search").value.trim().toLowerCase(), filter = $("#status-filter").value;
    const visible = cases.filter(item => {
      const haystack = [item.patient_reference, item.case_id, item.identifier_system, item.identifier_type, item.source_record_ref].join(" ").toLowerCase();
      const statusMatches = filter === "all" || (filter === "open" && ["pending", "conflict"].includes(item.status)) ||
        filter === item.status || (filter === "terminal" && ["accepted", "rejected", "escalated"].includes(item.status));
      return statusMatches && (!term || haystack.includes(term));
    });
    $("#queue-summary").textContent = visible.length + " de " + cases.length + " caso(s) visibles en el contexto seleccionado.";
    if (!visible.length) { root.append(textNode("div", "empty-state", "No hay casos que coincidan con los filtros.")); return; }
    for (const item of visible) {
      const button = document.createElement("button"); button.type = "button"; button.className = "queue-item" + (item.case_id === selectedCaseId ? " active" : "");
      const top = document.createElement("div"); top.className = "queue-item-top";
      top.append(textNode("span", "queue-reference", item.patient_reference || "Paciente sin referencia"), textNode("span", "status-pill " + item.status, statusLabel(item.status)));
      const bottom = document.createElement("div"); bottom.className = "queue-item-bottom";
      bottom.append(textNode("span", "", item.source_record_ref), textNode("span", "", dateLabel(item.created_at)));
      button.append(top, textNode("p", "", item.identifier_type + " · " + item.identifier_system), bottom);
      button.addEventListener("click", () => selectCase(item.case_id)); root.append(button);
    }
  }
  function addDetailField(root, label, value) {
    const field = document.createElement("div"); field.className = "detail-field";
    field.append(textNode("small", "", label), textNode("strong", "", value)); root.append(field);
  }
  function renderHistory(decisions) {
    const root = $("#history"); root.replaceChildren(); $("#history-count").textContent = String(decisions.length);
    if (!decisions.length) { root.append(textNode("li", "history-empty", "Sin decisiones registradas.")); return; }
    for (const decision of decisions) {
      const item = document.createElement("li"), title = document.createElement("div"), name = document.createElement("b");
      name.textContent = decision.decision; title.append(name, document.createTextNode(" · " + decision.reason_code));
      item.append(title, textNode("small", "", dateLabel(decision.decided_at) + " · " + (decision.reviewer_label || "Revisor institucional")));
      root.append(item);
    }
  }
  function buildDecisionOptions(record) {
    const decision = $("#decision"), reason = $("#reason"); decision.replaceChildren(); reason.replaceChildren();
    const options = record.status === "pending"
      ? [["accept_identifier", "Aceptar identificador"], ["reject_candidate", "Rechazar candidato"]]
      : record.status === "conflict" ? [["reject_candidate", "Rechazar candidato"], ["escalate_conflict", "Escalar conflicto"]] : [];
    for (const option of options) decision.add(new Option(option[1], option[0]));
    const updateReasons = () => {
      reason.replaceChildren();
      const reasons = decision.value === "accept_identifier" ? [["source_verified", "Fuente institucional verificada"]]
        : decision.value === "escalate_conflict" ? [["duplicate_identity_suspected", "Posible identidad duplicada"], ["institutional_review_required", "Revisión institucional requerida"]]
        : [["source_not_trusted", "Fuente no confiable"], ["identifier_mismatch", "Identificador no coincide"], ["duplicate_identity_suspected", "Posible identidad duplicada"], ["insufficient_evidence", "Evidencia insuficiente"]];
      for (const item of reasons) reason.add(new Option(item[1], item[0]));
    };
    decision.onchange = updateReasons; updateReasons();
    $("#decision-form").hidden = options.length === 0; $("#submit-decision").disabled = options.length === 0;
  }
  async function selectCase(caseId) {
    selectedCaseId = caseId; renderQueue(); $("#case-detail").hidden = true; $("#detail-placeholder").hidden = false;
    try { const result = await coreRequest("/core/v1/identity-cases/" + encodeURIComponent(caseId)); selectedDetail = result; renderDetail(result); }
    catch (error) { setFeedback(error.message, "error"); }
  }
  function renderDetail(result) {
    const record = result.case; $("#detail-placeholder").hidden = true; $("#case-detail").hidden = false;
    $("#detail-title").textContent = record.patient_reference || record.case_id;
    $("#detail-subtitle").textContent = "Versión " + record.record_version + " · creado " + dateLabel(record.created_at);
    const status = $("#detail-status"); status.className = "status-pill " + record.status; status.textContent = statusLabel(record.status);
    const fields = $("#detail-fields"); fields.replaceChildren();
    addDetailField(fields, "Sistema de identificadores", record.identifier_system);
    addDetailField(fields, "Tipo de identificador", record.identifier_type);
    addDetailField(fields, "Referencia de origen opaca", record.source_record_ref);
    addDetailField(fields, "Estado de coincidencia", record.match_state);
    addDetailField(fields, "Paciente coincidente", record.matched_patient_reference || "Sin coincidencia previa");
    addDetailField(fields, "Proponente", record.proposer_label || "Actor institucional");
    if (record.reviewed_at) addDetailField(fields, "Fecha de revisión", dateLabel(record.reviewed_at));
    if (record.reason_code) addDetailField(fields, "Motivo registrado", record.reason_code);
    renderHistory(result.decisions || []); buildDecisionOptions(record);
  }
  async function refreshQueue() {
    const rows = await coreRequest("/core/v1/identity-cases?limit=200"); cases = Array.isArray(rows) ? rows : []; renderQueue();
    if (selectedCaseId && cases.some(row => row.case_id === selectedCaseId)) await selectCase(selectedCaseId);
    else { selectedCaseId = null; selectedDetail = null; $("#case-detail").hidden = true; $("#detail-placeholder").hidden = false; }
  }
  async function submitDecision(event) {
    event.preventDefault(); if (!selectedDetail) return;
    const record = selectedDetail.case, decision = $("#decision").value, reasonCode = $("#reason").value;
    if (!decision || !reasonCode) { setFeedback("Selecciona una decisión y su motivo.", "error"); return; }
    const submit = $("#submit-decision"); submit.disabled = true;
    try {
      await coreRequest("/core/v1/identity-cases/" + encodeURIComponent(record.case_id) + "/decision", {
        method: "POST", headers: { "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({ decision, expected_version: record.record_version, reason_code: reasonCode })
      });
      setFeedback("Decisión registrada. La cola y el historial se actualizaron desde PostgreSQL.", "success");
      await refreshQueue();
    } catch (error) {
      setFeedback(error.message, "error"); submit.disabled = false;
      if (error.status === 409) await selectCase(record.case_id);
    }
  }
  function localLogout() {
    accessToken = null; tokenExpiresAt = 0; cases = []; selectedCaseId = null; selectedDetail = null;
    $("#workspace").hidden = true; $("#auth-panel").hidden = false; $("#logout").hidden = true;
    $("#queue").replaceChildren(textNode("div", "empty-state", "La sesión local se cerró.")); setFeedback("", "");
  }
  async function boot() {
    $("#login").addEventListener("click", () => beginLogin().catch(error => { $("#config-status").textContent = error.message; }));
    $("#logout").addEventListener("click", localLogout);
    $("#scope-form").addEventListener("submit", async event => {
      event.preventDefault();
      try { scopeHeaders(); await refreshQueue(); setFeedback("", ""); }
      catch (error) { setFeedback(error.message, "error"); }
    });
    $("#refresh").addEventListener("click", () => refreshQueue().catch(error => setFeedback(error.message, "error")));
    $("#search").addEventListener("input", renderQueue); $("#status-filter").addEventListener("change", renderQueue);
    $("#decision-form").addEventListener("submit", submitDecision);
    try {
      await loadConfig();
      const completed = await completeLogin();
      if (completed) setFeedback("Autenticación completada. Introduce el tenant y la unidad institucional para continuar.", "success");
    } catch (error) { $("#config-status").textContent = error.message; setFeedback(error.message, "error"); }
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
