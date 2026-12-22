import { createPkceAuthorizationUrl, redeemPkceAuthorizationCode } from "./oidc-pkce-client.js";

(() => {
  "use strict";

  const $ = selector => document.querySelector(selector);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  let config = null;
  let accessToken = null;
  let tokenExpiresAt = 0;
  let selectedProfileId = null;
  let selectedVersion = null;
  let selectedRevisionStatus = null;

  function feedback(message, kind = "") {
    const node = $("#profile-feedback");
    node.textContent = message || "";
    node.className = "message" + (kind ? " " + kind : "");
  }

  function showValidation(message, kind, details = []) {
    const panel = $("#validation-panel");
    panel.hidden = false;
    panel.className = "validation-panel " + kind;
    panel.replaceChildren();
    const title = document.createElement("b");
    title.textContent = message;
    panel.append(title);
    for (const detail of details) {
      const line = document.createElement("div");
      line.textContent = detail;
      panel.append(line);
    }
  }

  function endpoint(value, label) {
    const url = new URL(value);
    const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !loopback) || url.username || url.password || url.hash) {
      throw new Error("Configuración OIDC inválida: " + label);
    }
    return url;
  }

  async function loadConfig() {
    const response = await fetch("/core/institution-setup/config", {
      cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error?.message || "OIDC institucional no está configurado.");
    config = payload.oidc;
    const redirect = endpoint(config.redirect_uri, "redirect URI");
    if (redirect.origin !== window.location.origin ||
        redirect.pathname !== window.location.pathname || redirect.search || redirect.hash) {
      throw new Error("El callback OIDC no coincide exactamente con esta pantalla.");
    }
    endpoint(config.authorization_endpoint, "authorization endpoint");
    endpoint(config.token_endpoint, "token endpoint");
    $("#config-status").textContent = "Proveedor institucional configurado. Authorization Code + PKCE S256.";
    $("#login").disabled = false;
  }

  async function beginLogin() {
    if (!config) throw new Error("La configuración OIDC institucional no está disponible.");
    scopeHeaders();
    window.sessionStorage.setItem("medflow.setup.tenant-id", $("#tenant-id").value.trim());
    window.sessionStorage.setItem("medflow.setup.facility-id", $("#facility-id").value.trim());
    const url = await createPkceAuthorizationUrl(config, {
      storage: window.sessionStorage,
      cryptoApi: window.crypto
    });
    window.location.assign(url);
  }

  async function completeLogin() {
    const callback = new URL(window.location.href);
    if (!callback.searchParams.has("code") && !callback.searchParams.has("error")) return false;
    window.history.replaceState({}, document.title, window.location.pathname);
    const session = await redeemPkceAuthorizationCode({
      callbackUrl: callback.toString(),
      config,
      storage: window.sessionStorage,
      fetchImpl: window.fetch.bind(window)
    });
    if (!session) return false;
    accessToken = session.accessToken;
    tokenExpiresAt = session.expiresAt;
    $("#auth-panel").hidden = true;
    $("#workspace").hidden = false;
    $("#logout").hidden = false;
    $("#session-state").textContent = "Identidad autenticada · permisos por comprobar";
    return true;
  }

  function ensureToken() {
    if (!accessToken || Date.now() >= tokenExpiresAt - 5000) {
      accessToken = null;
      tokenExpiresAt = 0;
      $("#workspace").hidden = true;
      $("#auth-panel").hidden = false;
      $("#logout").hidden = true;
      throw new Error("La sesión expiró. Inicia sesión nuevamente.");
    }
  }

  function restoreScope() {
    $("#tenant-id").value = window.sessionStorage.getItem("medflow.setup.tenant-id") || "";
    $("#facility-id").value = window.sessionStorage.getItem("medflow.setup.facility-id") || "";
  }

  function scopeHeaders() {
    const tenantId = $("#tenant-id").value.trim();
    const facilityId = $("#facility-id").value.trim();
    if (!UUID.test(tenantId) || !UUID.test(facilityId)) {
      throw new Error("Tenant ID y Facility ID deben ser UUID institucionales válidos.");
    }
    return {
      "x-medflow-tenant-id": tenantId,
      "x-medflow-facility-id": facilityId,
      "x-medflow-purpose": "operations"
    };
  }

  async function coreRequest(path, { method = "GET", body, idempotency = false } = {}) {
    ensureToken();
    const headers = {
      ...scopeHeaders(),
      authorization: "Bearer " + accessToken
    };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (idempotency) headers["idempotency-key"] = window.crypto.randomUUID();
    const response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401) {
        accessToken = null;
        tokenExpiresAt = 0;
        $("#workspace").hidden = true;
        $("#auth-panel").hidden = false;
        $("#logout").hidden = true;
      }
      const error = new Error(payload.error?.message || "La solicitud al Core falló.");
      error.status = response.status;
      error.code = payload.error?.code || "REQUEST_FAILED";
      throw error;
    }
    return payload.data;
  }

  function slug(value) {
    return value.toLowerCase().trim()
      .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
  }

  function safeCode(value, label) {
    const code = value.toUpperCase().trim().replace(/[^A-Z0-9_-]/g, "-");
    if (!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(code)) throw new Error(label + " debe ser un código alfanumérico válido.");
    return code;
  }

  function buildProfile() {
    const institutionCode = safeCode($("#institution-code").value, "El código institucional");
    const facilityCode = safeCode($("#facility-code").value, "El código de sede");
    const profileKey = slug($("#profile-key").value);
    const departmentRows = $("#departments").value.split("\n").map(line => line.trim()).filter(Boolean);
    const departments = departmentRows.map((line, index) => {
      const [rawCode, ...nameParts] = line.split("|");
      const code = safeCode(rawCode, "El código de departamento " + (index + 1));
      const name = nameParts.join("|").trim();
      if (name.length < 2) throw new Error("Cada departamento debe seguir el formato CÓDIGO | Nombre.");
      return { id: code, code, name };
    });
    if (!profileKey) throw new Error("El identificador del perfil es obligatorio.");
    if (!departments.length) throw new Error("Agrega al menos un departamento.");
    const integrations = JSON.parse($("#integrations").value || "[]");
    if (!Array.isArray(integrations)) throw new Error("Integrations debe ser un arreglo JSON.");
    const requestedModules = [...document.querySelectorAll(".module-grid input:checked")].map(item => item.value);
    return {
      schema_version: "medflow.institution-profile.v1",
      profile_id: profileKey,
      institution: {
        code: institutionCode,
        name: $("#institution-name").value.trim(),
        country: "MX",
        timezone: $("#timezone").value
      },
      deployment: {
        mode: "onprem",
        environment: $("#environment").value,
        network_zone: $("#network-zone").value
      },
      facilities: [{
        id: facilityCode,
        name: $("#facility-name").value.trim(),
        facility_type: $("#facility-type").value,
        timezone: $("#timezone").value,
        departments
      }],
      integrations,
      requested_modules: requestedModules,
      integration_policy: {
        allowed_fhir_origins: [...new Set(integrations
          .filter(item => ["fhir-r4", "fhir-r4b", "fhir-r5"].includes(item.protocol))
          .map(item => {
            try { return new URL(item.endpoint_url).origin; } catch { return ""; }
          }).filter(Boolean))],
        default_data_direction: "read_only",
        write_back_enabled: false,
        automatic_network_scanning: false,
        automatic_patient_matching: false
      }
    };
  }

  function readProfile() {
    let profile;
    try { profile = JSON.parse($("#profile-json").value); }
    catch { throw new Error("El JSON del perfil no es válido."); }
    if (!profile || Array.isArray(profile) || typeof profile !== "object") {
      throw new Error("El perfil debe ser un objeto JSON.");
    }
    return profile;
  }

  function showProfile(profile) {
    $("#profile-json").value = JSON.stringify(profile, null, 2);
    $("#profile-key").value = profile.profile_id || "";
    $("#institution-code").value = profile.institution?.code || "";
    $("#institution-name").value = profile.institution?.name || "";
    $("#timezone").value = profile.institution?.timezone || "America/Mexico_City";
    $("#environment").value = profile.deployment?.environment || "sandbox";
    $("#network-zone").value = profile.deployment?.network_zone || "restricted_lan";
    const facility = profile.facilities?.[0];
    if (facility) {
      $("#facility-code").value = facility.id;
      $("#facility-name").value = facility.name;
      $("#facility-type").value = facility.facility_type;
      $("#departments").value = (facility.departments || []).map(item => (item.code || item.id) + "|" + item.name).join("\n");
    }
    $("#integrations").value = JSON.stringify(profile.integrations || [], null, 2);
    const requested = new Set(profile.requested_modules || []);
    for (const input of document.querySelectorAll(".module-grid input")) input.checked = requested.has(input.value);
  }

  function setSelectedStatus(status) {
    selectedRevisionStatus = status;
    const node = $("#revision-state");
    node.textContent = status || (selectedProfileId ? "Sin revisión" : "Sin guardar");
    node.className = "status-pill " + (status || "draft");
    $("#approve-profile").disabled = !selectedProfileId || !selectedVersion || status !== "draft";
    $("#activate-profile").disabled = !selectedProfileId || !selectedVersion || status !== "approved";
  }

  function renderHistory(history) {
    const root = $("#revision-history");
    root.replaceChildren();
    if (!history?.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "No hay transiciones registradas.";
      root.append(empty);
      return;
    }
    const label = {
      draft: "Borrador",
      approved: "Aprobada",
      active: "Activa",
      superseded: "Sustituida"
    };
    for (const item of history) {
      const row = document.createElement("div");
      row.className = "history-item";
      const detail = document.createElement("div");
      const title = document.createElement("b");
      title.textContent = "Versión " + item.version + " · " + (label[item.to_status] || item.to_status);
      const meta = document.createElement("small");
      meta.textContent = item.reason_code + " · " + new Date(item.occurred_at).toLocaleString("es-MX");
      detail.append(title, meta);
      const state = document.createElement("span");
      state.className = "history-state";
      state.textContent = item.actor_subject;
      row.append(detail, state);
      root.append(row);
    }
  }

  async function loadProfileList() {
    const items = await coreRequest("/core/v1/institution-profiles");
    const select = $("#profile-list");
    select.replaceChildren(new Option("Selecciona un perfil", ""));
    for (const item of items) {
      const text = item.profile_key + " · v" + item.current_version + " · " + (item.latest_status || "unknown");
      select.add(new Option(text, item.id));
    }
  }

  async function loadProfile(profileId) {
    const detail = await coreRequest("/core/v1/institution-profiles/" + encodeURIComponent(profileId));
    selectedProfileId = detail.id;
    selectedVersion = detail.current_version;
    const latest = detail.revisions.find(item => item.version === detail.current_version);
    showProfile(latest.profile_json);
    $("#editor-title").textContent = detail.profile_key;
    $("#editor-subtitle").textContent = "Versión actual " + detail.current_version + " · perfil " + detail.id;
    setSelectedStatus(latest.status);
    renderHistory(detail.history);
    $("#save-profile").textContent = "Guardar nueva revisión →";
    feedback("Perfil cargado. Los cambios se guardarán como una nueva revisión inmutable.", "success");
  }

  function renderPreflight(report) {
    const root = $("#preflight-results");
    root.hidden = false;
    root.replaceChildren();

    const summary = document.createElement("div");
    summary.className = "preflight-summary";
    const title = document.createElement("b");
    title.textContent = "Estado: " + String(report.overall_status || "desconocido").replaceAll("_", " ").toUpperCase();
    const counts = document.createElement("span");
    const values = report.counts || {};
    counts.textContent = "Correctas: " + (values.passed || 0) +
      " · Advertencias: " + (values.warnings || 0) +
      " · Bloqueadas: " + (values.blocked || 0) +
      " · Omitidas: " + (values.skipped || 0);
    summary.append(title, counts);
    root.append(summary);

    const checks = document.createElement("div");
    checks.className = "preflight-checks";
    for (const check of report.checks || []) {
      const row = document.createElement("article");
      row.className = "preflight-check " + String(check.status || "warning");
      const status = document.createElement("span");
      status.className = "preflight-status";
      status.textContent = String(check.status || "unknown").toUpperCase();
      const detail = document.createElement("div");
      const heading = document.createElement("b");
      heading.textContent = String(check.id || "check");
      const description = document.createElement("p");
      description.textContent = String(check.summary || "");
      detail.append(heading, description);
      if (check.detail) {
        const note = document.createElement("small");
        note.textContent = String(check.detail);
        detail.append(note);
      }
      row.append(status, detail);
      checks.append(row);
    }
    root.append(checks);

    const limitations = document.createElement("div");
    limitations.className = "preflight-limitations";
    const limitTitle = document.createElement("b");
    limitTitle.textContent = "Límites del informe";
    limitations.append(limitTitle);
    for (const item of report.limitations || []) {
      const line = document.createElement("p");
      line.textContent = String(item);
      limitations.append(line);
    }
    root.append(limitations);
  }

  async function executePreflight() {
    const button = $("#run-preflight");
    const feedbackNode = $("#preflight-feedback");
    button.disabled = true;
    feedbackNode.textContent = "Consultando el estado local y los controles del Core…";
    feedbackNode.className = "message";
    try {
      const report = await coreRequest("/core/v1/commissioning/preflight");
      renderPreflight(report);
      feedbackNode.textContent = report.audit?.recorded
        ? "Informe generado y consulta registrada en auditoría institucional."
        : "Informe generado.";
      feedbackNode.className = "message success";
    } catch (error) {
      feedbackNode.textContent = error.status === 403
        ? "Tu identidad no tiene el permiso organization.commissioning.read para esta sede."
        : error.message;
      feedbackNode.className = "message error";
    } finally {
      button.disabled = false;
    }
  }

  async function validateProfile() {
    const result = await coreRequest("/core/v1/institution-profiles/validate", {
      method: "POST",
      body: { profile: readProfile() }
    });
    if (result.valid) {
      const report = result.report || {};
      const details = [
        (report.facility_count || 0) + " sede(s) declaradas",
        (report.department_count || 0) + " departamento(s) declarados",
        (report.integrations || []).length + " integración(es) declaradas",
        "La validación no activa módulos ni conecta sistemas."
      ];
      showValidation("Perfil válido según el contrato medflow.institution-profile.v1.", "valid", details);
    } else {
      showValidation("El perfil requiere correcciones.", "invalid",
        (result.issues || []).map(issue => issue.path + " · " + issue.message));
    }
    return result;
  }

  async function saveProfile() {
    const profile = readProfile();
    const validation = await validateProfile();
    if (!validation.valid) throw new Error("Corrige los errores del perfil antes de guardarlo.");
    if (selectedProfileId) {
      const result = await coreRequest("/core/v1/institution-profiles/" + selectedProfileId + "/revisions", {
        method: "POST",
        body: { profile, expected_version: selectedVersion },
        idempotency: true
      });
      selectedVersion = result.version;
      setSelectedStatus(result.status);
      $("#editor-subtitle").textContent = "Nueva revisión " + result.version + " guardada como borrador.";
      feedback("Revisión " + result.version + " guardada. Requiere aprobación independiente.", "success");
    } else {
      const result = await coreRequest("/core/v1/institution-profiles", {
        method: "POST",
        body: { profile },
        idempotency: true
      });
      selectedProfileId = result.id;
      selectedVersion = result.current_version;
      setSelectedStatus(result.status);
      $("#editor-title").textContent = result.profile_key;
      $("#editor-subtitle").textContent = "Perfil " + result.id + " · versión " + result.current_version;
      $("#save-profile").textContent = "Guardar nueva revisión →";
      feedback("Borrador institucional guardado. La versión aún no está aprobada ni activa.", "success");
    }
    await loadProfileList();
    $("#profile-list").value = selectedProfileId;
    await loadProfile(selectedProfileId);
  }

  function resetEditor() {
    selectedProfileId = null;
    selectedVersion = null;
    selectedRevisionStatus = null;
    $("#profile-list").value = "";
    $("#editor-title").textContent = "Nuevo perfil";
    $("#editor-subtitle").textContent = "Los datos se preparan como borrador antes de guardarse.";
    $("#profile-key").value = "hospital-general";
    $("#institution-code").value = "HOSPITAL-01";
    $("#institution-name").value = "Hospital de Referencia";
    $("#environment").value = "sandbox";
    $("#facility-code").value = "HOSP-GEN-01";
    $("#facility-name").value = "Hospital General";
    $("#departments").value = "URG|Urgencias\nMI|Medicina Interna\nLAB|Laboratorio\nIMG|Imagenología";
    $("#integrations").value = "[]";
    $("#profile-json").value = "";
    $("#save-profile").textContent = "Guardar borrador →";
    $("#validation-panel").hidden = true;
    $("#revision-history").replaceChildren();
    setSelectedStatus(null);
    feedback("");
  }

  async function run(action) {
    try {
      await action();
    } catch (error) {
      feedback(error.message, "error");
    }
  }

  $("#login").addEventListener("click", () => run(beginLogin));
  $("#run-preflight").addEventListener("click", executePreflight);
  $("#logout").addEventListener("click", () => {
    accessToken = null;
    tokenExpiresAt = 0;
    window.sessionStorage.removeItem("medflow.identity-review.oauth-state");
    window.sessionStorage.removeItem("medflow.identity-review.pkce-verifier");
    window.sessionStorage.removeItem("medflow.setup.tenant-id");
    window.sessionStorage.removeItem("medflow.setup.facility-id");
    window.location.reload();
  });
  $("#build-profile").addEventListener("click", () => run(async () => {
    const profile = buildProfile();
    showProfile(profile);
    showValidation("JSON construido desde el asistente. Valídalo antes de guardar.", "valid");
  }));
  $("#validate-profile").addEventListener("click", () => run(validateProfile));
  $("#save-profile").addEventListener("click", () => run(saveProfile));
  $("#new-profile").addEventListener("click", resetEditor);
  $("#refresh-profiles").addEventListener("click", () => run(loadProfileList));
  $("#profile-list").addEventListener("change", () => {
    const profileId = $("#profile-list").value;
    if (profileId) run(() => loadProfile(profileId));
  });
  $("#approve-profile").addEventListener("click", () => run(async () => {
    const result = await coreRequest("/core/v1/institution-profiles/" + selectedProfileId + "/approve", {
      method: "POST",
      body: { expected_version: selectedVersion },
      idempotency: true
    });
    setSelectedStatus(result.status);
    feedback("Versión " + result.version + " aprobada por un actor distinto del autor.", "success");
    await loadProfile(selectedProfileId);
  }));
  $("#activate-profile").addEventListener("click", () => run(async () => {
    const result = await coreRequest("/core/v1/institution-profiles/" + selectedProfileId + "/activate", {
      method: "POST",
      body: { expected_version: selectedVersion },
      idempotency: true
    });
    feedback("Versión " + result.version + " activada en el registro. Módulos e integraciones permanecen sin activar.", "success");
    await loadProfile(selectedProfileId);
  }));

  (async () => {
    try {
      restoreScope();
      await loadConfig();
      await completeLogin();
      if (accessToken) await loadProfileList();
    } catch (error) {
      $("#config-status").textContent = error.message;
      $("#config-status").classList.add("error");
      feedback(error.message, "error");
    }
  })();
})();
