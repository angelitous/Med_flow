import { createPkceAuthorizationUrl, redeemPkceAuthorizationCode } from "./oidc-pkce-client.js";

(() => {
  "use strict";

  const $ = selector => document.querySelector(selector);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const REF = /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,159}$/;
  const PKCE_PREFIX = "medflow.clinical-review";
  const DEFAULT_PURPOSE = "treatment";

  let config = null;
  let accessToken = null;
  let tokenExpiresAt = 0;
  let encounters = [];
  let selectedEncounterId = null;

  function feedback(message, kind = "") {
    const node = $("#feedback");
    node.textContent = message || "";
    node.className = "feedback" + (kind ? " " + kind : "");
  }

  function safeEndpoint(value, label) {
    const url = new URL(value);
    const loopback = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !loopback) || url.username || url.password || url.hash) {
      throw new Error("Configuración OIDC inválida: " + label);
    }
    return url;
  }

  async function loadConfig() {
    const response = await fetch("/core/clinical-review/config", {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error?.message || "Inicio institucional no configurado.");

    config = payload.oidc;
    if (!config) throw new Error("El proveedor OIDC institucional no está configurado.");
    const callback = new URL(config.redirect_uri);
    if (callback.origin !== window.location.origin ||
        callback.pathname !== window.location.pathname ||
        callback.search || callback.hash) {
      throw new Error("El URI de retorno OIDC no coincide exactamente con esta pantalla.");
    }
    safeEndpoint(config.authorization_endpoint, "authorization endpoint");
    safeEndpoint(config.token_endpoint, "token endpoint");
    $("#config-status").textContent = "Proveedor institucional configurado. Se utilizará Authorization Code + PKCE.";
    $("#login").disabled = false;
  }

  async function beginLogin() {
    if (!config) throw new Error("La configuración institucional no está disponible.");
    const url = await createPkceAuthorizationUrl(config, {
      storage: window.sessionStorage,
      cryptoApi: window.crypto,
      storagePrefix: PKCE_PREFIX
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
      fetchImpl: window.fetch.bind(window),
      storagePrefix: PKCE_PREFIX
    });
    if (!session) return false;
    accessToken = session.accessToken;
    tokenExpiresAt = session.expiresAt;
    $("#auth-panel").hidden = true;
    $("#workspace").hidden = false;
    $("#logout").hidden = false;
    feedback("Autenticación completada. El Core verificará el permiso clínico en cada solicitud.", "success");
    return true;
  }

  function ensureToken() {
    if (!accessToken || Date.now() >= tokenExpiresAt - 5000) {
      expireSession();
      throw new Error("La sesión de acceso expiró. Inicia sesión nuevamente.");
    }
  }

  function expireSession() {
    accessToken = null;
    tokenExpiresAt = 0;
    $("#workspace").hidden = true;
    $("#auth-panel").hidden = false;
    $("#logout").hidden = true;
    $("#hypotheses").replaceChildren();
    $("#assessment-summary").textContent = "La sesión expiró; vuelve a autenticarte para consultar datos.";
    $("#outcome-detail").textContent = "La sesión expiró.";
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
      "x-medflow-purpose": DEFAULT_PURPOSE
    };
  }

  async function coreRequest(path, options = {}) {
    ensureToken();
    const headers = {
      ...(options.headers || {}),
      ...scopeHeaders(),
      authorization: "Bearer " + accessToken
    };
    if (options.body !== undefined) headers["content-type"] = "application/json";

    const response = await fetch(path, {
      method: options.method || "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer"
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error?.message || "La solicitud al Core falló.");
      error.status = response.status;
      error.code = payload.error?.code || "REQUEST_FAILED";
      if (response.status === 401) expireSession();
      throw error;
    }
    return payload.data;
  }

  function textNode(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = value === null || value === undefined || value === ""
      ? "No disponible" : String(value);
    return node;
  }

  function clearSensitiveView() {
    encounters = [];
    selectedEncounterId = null;
    $("#encounter-worklist").replaceChildren(textNode("div", "empty-state", "Valida el contexto para cargar encuentros autorizados."));
    $("#encounter-assessments").hidden = true;
    $("#encounter-assessments").replaceChildren();
    $("#hypotheses").replaceChildren();
    $("#assessment-summary").textContent = "Abre una evaluación para consultar los datos autorizados.";
    $("#assessment-id").value = "";
    $("#encounter-id").value = "";
    $("#expected-encounter-version").value = "";
    $("#expected-outcome-version").value = "0";
    $("#outcome-id").value = "";
    $("#outcome-result").hidden = true;
    $("#outcome-detail").className = "outcome-detail empty-state";
    $("#outcome-detail").textContent = "No hay reconciliación consultada.";
  }

  function parseReferences(value, label) {
    const parts = value.split(",").map(item => item.trim()).filter(Boolean);
    if (parts.length > 100 || parts.some(item => !REF.test(item)) || new Set(parts).size !== parts.length) {
      throw new Error(label + " contiene una referencia inválida o duplicada.");
    }
    return parts;
  }

  function currentIdempotencyKey() {
    if (!window.crypto?.randomUUID) throw new Error("Web Crypto no está disponible para generar la clave idempotente.");
    return window.crypto.randomUUID();
  }

  function formatTimestamp(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? "Fecha no disponible"
      : new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(date);
  }

  function renderEncounterWorklist(rows) {
    const root = $("#encounter-worklist");
    root.replaceChildren();
    if (!rows.length) {
      root.className = "encounter-worklist empty-state";
      root.textContent = "No hay encuentros visibles en este contexto.";
      return;
    }
    root.className = "encounter-worklist";
    for (const encounter of rows) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "encounter-card" + (selectedEncounterId === encounter.id ? " active" : "");
      const summary = document.createElement("div");
      summary.append(
        textNode("strong", "", "Paciente · " + encounter.patient_id),
        textNode("small", "", "Encuentro " + encounter.id),
        textNode("small", "", "Estado " + encounter.status + " · versión ADT " + encounter.record_version)
      );
      button.append(summary, textNode("span", "secondary-button", "Abrir"));
      button.addEventListener("click", () => selectEncounter(encounter));
      root.append(button);
    }
  }

  function renderEncounterAssessments(rows) {
    const root = $("#encounter-assessments");
    root.hidden = false;
    root.replaceChildren(textNode("h3", "", "Evaluaciones vinculadas al encuentro"));
    if (!rows.length) {
      root.append(textNode("div", "empty-state", "No hay evaluaciones registradas para este encuentro."));
      return;
    }
    for (const item of rows) {
      const row = document.createElement("div");
      row.className = "assessment-row";
      const meta = document.createElement("div");
      meta.append(
        textNode("strong", "", item.model_id + " · " + item.model_version),
        textNode("small", "", "Evaluación " + item.id),
        textNode("small", "", item.hypothesis_count + " hipótesis · conjunto v" +
          item.hypothesis_set_version + " · " + formatTimestamp(item.created_at))
      );
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-button";
      button.textContent = "Revisar";
      button.addEventListener("click", () => loadAssessment(item.id).then(() => {
        feedback("Evaluación cargada desde el encuentro seleccionado.", "success");
      }).catch(error => feedback(error.message, "error")));
      row.append(meta, button);
      root.append(row);
    }
  }

  async function refreshEncounterWorklist() {
    const rows = await coreRequest("/core/v1/encounters?limit=100");
    encounters = Array.isArray(rows) ? rows : [];
    renderEncounterWorklist(encounters);
    feedback("Bandeja actualizada: " + encounters.length + " encuentro(s) autorizados en el contexto actual.", "success");
  }

  async function selectEncounter(encounter) {
    selectedEncounterId = encounter.id;
    $("#encounter-id").value = encounter.id;
    $("#expected-encounter-version").value = String(encounter.record_version);
    $("#expected-outcome-version").value = "0";
    $("#outcome-id").value = "";
    $("#outcome-result").hidden = true;
    $("#outcome-detail").textContent = "Consultando última reconciliación…";
    renderEncounterWorklist(encounters);

    const [assessmentResult, outcomeResult] = await Promise.allSettled([
      coreRequest("/core/v1/encounters/" + encodeURIComponent(encounter.id) +
        "/clinical-assessments?limit=100"),
      coreRequest("/core/v1/encounters/" + encodeURIComponent(encounter.id) +
        "/clinical-outcomes/latest")
    ]);

    if (assessmentResult.status === "fulfilled") {
      renderEncounterAssessments(Array.isArray(assessmentResult.value) ? assessmentResult.value : []);
    } else {
      $("#encounter-assessments").hidden = false;
      $("#encounter-assessments").replaceChildren(textNode("div", "empty-state", assessmentResult.reason.message));
    }

    if (outcomeResult.status === "fulfilled" && outcomeResult.value) {
      renderOutcome(outcomeResult.value);
      feedback("Encuentro seleccionado. Se cargó su última reconciliación.", "success");
    } else if (outcomeResult.status === "fulfilled") {
      $("#outcome-detail").textContent = "No existe reconciliación previa. La primera versión debe utilizar expected_outcome_version = 0.";
      $("#outcome-detail").className = "outcome-detail empty-state";
      feedback("Encuentro seleccionado. No hay reconciliación previa.", "success");
    } else {
      $("#outcome-detail").textContent = outcomeResult.reason.message;
      $("#outcome-detail").className = "outcome-detail empty-state";
      feedback("Encuentro cargado, pero no fue posible leer el último egreso: " +
        outcomeResult.reason.message, "error");
    }
  }

  function renderAssessment(assessment) {
    selectedEncounterId = assessment.encounter_id || null;
    $("#encounter-id").value = assessment.encounter_id || "";
    $("#assessment-id").value = assessment.id || "";
    $("#expected-outcome-version").value = "0";
    $("#assessment-summary").replaceChildren();

    const header = textNode("div", "", "Evaluación " + assessment.id);
    const meta = document.createElement("div");
    meta.className = "assessment-meta";
    const fields = [
      ["Paciente", assessment.patient_id],
      ["Encuentro", assessment.encounter_id],
      ["Modelo / versión", assessment.model_id + " · " + assessment.model_version],
      ["Versión de hipótesis", assessment.hypothesis_set_version]
    ];
    for (const [label, value] of fields) {
      const cell = document.createElement("div");
      cell.className = "meta-cell";
      cell.append(textNode("small", "", label), textNode("b", "", value));
      meta.append(cell);
    }
    $("#assessment-summary").append(header, meta);

    const root = $("#hypotheses");
    root.replaceChildren();
    if (!Array.isArray(assessment.hypotheses) || !assessment.hypotheses.length) {
      root.append(textNode("div", "empty-state", "La evaluación no contiene hipótesis."));
      return;
    }

    for (const hypothesis of assessment.hypotheses) root.append(renderHypothesisCard(hypothesis, assessment));
    const timeline = document.createElement("section");
    timeline.className = "panel timeline-panel";
    timeline.append(textNode("h3", "", "Retroalimentación médica registrada"));
    const events = Array.isArray(assessment.physician_feedback) ? assessment.physician_feedback : [];
    if (!events.length) {
      timeline.append(textNode("p", "empty-state", "Todavía no hay decisiones registradas para esta evaluación."));
    } else {
      const list = document.createElement("ol");
      list.className = "timeline-list";
      for (const event of events) {
        const item = document.createElement("li");
        item.append(
          textNode("strong", "", event.decision + " · " + event.reason_code),
          textNode("small", "", "Versión " + event.expected_hypothesis_set_version + " → " +
            event.resulting_hypothesis_set_version + " · " + formatTimestamp(event.recorded_at)),
          textNode("p", "", event.rationale || "Sin justificación narrativa registrada.")
        );
        list.append(item);
      }
      timeline.append(list);
    }
    root.append(timeline);
  }

  function renderHypothesisCard(hypothesis, assessment) {
    const card = document.createElement("article");
    card.className = "hypothesis-card";
    const head = document.createElement("div");
    head.className = "hypothesis-head";
    const left = document.createElement("div");
    left.append(
      textNode("div", "hypothesis-rank", "HIPÓTESIS " + hypothesis.rank),
      textNode("h3", "", hypothesis.display),
      textNode("div", "hypothesis-code", hypothesis.code_system + " · " + hypothesis.concept_code)
    );
    const probability = hypothesis.probability_status === "calibrated" && hypothesis.probability !== null
      ? (Number(hypothesis.probability) * 100).toFixed(1) + "% · calibrada"
      : "Probabilidad no calibrada";
    head.append(left, textNode("span", "probability-pill", probability));
    card.append(head);

    const form = document.createElement("form");
    form.className = "hypothesis-form";
    const decisionLabel = document.createElement("label");
    decisionLabel.append(textNode("span", "", "Decisión médica"));
    const decision = document.createElement("select");
    for (const [value, label] of [
      ["accepted_as_relevant", "Relevante para la evaluación"],
      ["rejected_as_not_relevant", "No relevante"],
      ["deferred_for_information", "Diferir: falta información"],
      ["prioritized_for_evaluation", "Priorizar para evaluación"],
      ["clinically_confirmed", "El médico tratante la establece como diagnóstico"],
      ["clinically_ruled_out", "El médico tratante la descarta clínicamente"]
    ]) decision.add(new Option(label, value));
    decisionLabel.append(decision);

    const reasonLabel = document.createElement("label");
    reasonLabel.append(textNode("span", "", "Motivo codificado"));
    const reason = document.createElement("input");
    reason.value = "physician_review";
    reason.pattern = "[a-z][a-z0-9_-]{2,63}";
    reason.required = true;
    reasonLabel.append(reason);

    const evidenceLabel = document.createElement("label");
    evidenceLabel.className = "wide";
    evidenceLabel.append(textNode("span", "", "Referencias de evidencia (separadas por coma)"));
    const evidence = document.createElement("input");
    evidence.placeholder = "opaque:evidence:record:001";
    evidence.required = true;
    evidenceLabel.append(evidence);

    const rationaleLabel = document.createElement("label");
    rationaleLabel.className = "wide";
    rationaleLabel.append(textNode("span", "", "Razonamiento clínico"));
    const rationale = document.createElement("textarea");
    rationale.rows = 2;
    rationale.maxLength = 3000;
    rationale.required = true;
    rationale.placeholder = "Documenta por qué la hipótesis se acepta, rechaza, difiere o se confirma.";
    rationaleLabel.append(rationale);

    const submit = document.createElement("button");
    submit.type = "submit";
    submit.className = "secondary-button";
    submit.textContent = "Registrar decisión médica";
    form.append(decisionLabel, reasonLabel, evidenceLabel, rationaleLabel, submit);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      submit.disabled = true;
      try {
        const evidenceRefs = parseReferences(evidence.value, "Referencias de evidencia");
        if (!evidenceRefs.length) throw new Error("Registra al menos una referencia de evidencia.");
        const reasonCode = reason.value.trim();
        if (!/^[a-z][a-z0-9_-]{2,63}$/.test(reasonCode)) throw new Error("El motivo codificado no cumple el contrato.");
        const result = await coreRequest(
          "/core/v1/clinical-assessments/" + encodeURIComponent(assessment.id) + "/hypothesis-feedback",
          {
            method: "POST",
            headers: { "idempotency-key": currentIdempotencyKey() },
            body: {
              hypothesis_id: hypothesis.hypothesis_id,
              decision: decision.value,
              reason_code: reasonCode,
              rationale: rationale.value.trim(),
              evidence_refs: evidenceRefs,
              expected_hypothesis_set_version: assessment.hypothesis_set_version
            }
          }
        );
        feedback("Decisión registrada. Nueva versión del conjunto: " +
          result.resulting_hypothesis_set_version + ".", "success");
        await loadAssessment(assessment.id);
      } catch (error) {
        feedback(error.message + (error.status === 409
          ? " La evaluación se recargará para mostrar la versión vigente."
          : ""), "error");
        if (error.status === 409) await loadAssessment(assessment.id).catch(() => {});
      } finally {
        submit.disabled = false;
      }
    });
    card.append(form);
    return card;
  }

  async function loadAssessment(assessmentId) {
    const id = assessmentId || $("#assessment-id").value.trim();
    if (!UUID.test(id)) throw new Error("La referencia de evaluación debe ser un UUID válido.");
    const assessment = await coreRequest("/core/v1/clinical-assessments/" + encodeURIComponent(id));
    renderAssessment(assessment);
    return assessment;
  }

  function renderOutcome(outcome) {
    $("#outcome-id").value = outcome.id;
    selectedEncounterId = outcome.encounter_id;
    $("#encounter-id").value = outcome.encounter_id;
    $("#expected-outcome-version").value = String(outcome.record_version);
    const root = $("#outcome-detail");
    root.replaceChildren(
      textNode("strong", "", "Reconciliación " + outcome.id),
      textNode("div", "", "Encuentro: " + outcome.encounter_id),
      textNode("div", "", "Versión: " + outcome.record_version),
      textNode("div", "", "Resolución diagnóstica: " + outcome.diagnostic_resolution),
      textNode("div", "", "Destino: " + outcome.disposition),
      textNode("div", "", "Documento firmado: " + outcome.signed_discharge_document_ref),
      textNode("div", "", "Seguimiento requerido: " + (outcome.follow_up_required ? "Sí" : "No")),
      textNode("div", "", "Registrado: " + formatTimestamp(outcome.created_at))
    );
    root.className = "outcome-detail";
  }

  async function loadOutcome(outcomeId) {
    const id = (outcomeId || $("#outcome-id").value).trim();
    if (!UUID.test(id)) throw new Error("La referencia de egreso debe ser un UUID válido.");
    const outcome = await coreRequest("/core/v1/clinical-outcomes/" + encodeURIComponent(id));
    renderOutcome(outcome);
    return outcome;
  }

  async function submitOutcome(event) {
    event.preventDefault();
    const submit = $(".submit-outcome");
    submit.disabled = true;
    try {
      const encounterId = $("#encounter-id").value.trim();
      if (!UUID.test(encounterId)) throw new Error("El ID de encuentro debe ser un UUID válido.");
      const encounterVersion = Number($("#expected-encounter-version").value);
      const outcomeVersion = Number($("#expected-outcome-version").value);
      if (!Number.isInteger(encounterVersion) || encounterVersion < 1) {
        throw new Error("La versión ADT esperada debe ser un entero positivo.");
      }
      if (!Number.isInteger(outcomeVersion) || outcomeVersion < 0) {
        throw new Error("La versión de egreso esperada debe ser 0 o un entero positivo.");
      }

      const diagnosticResolution = $("#diagnostic-resolution").value;
      let primaryDiagnosis = null;
      if (diagnosticResolution !== "undetermined") {
        const conceptCode = $("#diagnosis-code").value.trim();
        const codeSystem = $("#diagnosis-system").value.trim();
        const display = $("#diagnosis-display").value.trim();
        const evidenceRefs = parseReferences($("#diagnosis-evidence").value, "Evidencia del diagnóstico");
        const suppliedDiagnosisFields = Boolean(conceptCode || codeSystem || display || evidenceRefs.length);
        const diagnosisComplete = Boolean(conceptCode && codeSystem && display && evidenceRefs.length);
        if (diagnosticResolution === "diagnosis_established" && !diagnosisComplete) {
          throw new Error("Un diagnóstico establecido requiere código, sistema, descripción y referencias de evidencia.");
        }
        if (suppliedDiagnosisFields && !diagnosisComplete) {
          throw new Error("Completa todos los campos del diagnóstico principal o déjalos vacíos.");
        }
        if (diagnosisComplete) {
          primaryDiagnosis = {
            concept_code: conceptCode,
            code_system: codeSystem,
            display,
            certainty: $("#diagnosis-certainty").value,
            evidence_refs: evidenceRefs
          };
        }
      }

      const pendingResultRefs = parseReferences($("#pending-results").value, "Resultados pendientes");
      const followUpRequired = $("#follow-up-required").checked;
      const followUpPlanRef = followUpRequired ? ($("#follow-up-plan").value.trim() || null) : null;
      if (pendingResultRefs.length && (!followUpRequired || !followUpPlanRef)) {
        throw new Error("Los resultados pendientes requieren seguimiento y una referencia de plan.");
      }
      if (followUpRequired && !followUpPlanRef) {
        throw new Error("Se requiere la referencia del plan de seguimiento.");
      }
      const taskRef = $("#unresolved-task-ref").value.trim();
      const unresolvedItems = [];
      if (taskRef) {
        if (!REF.test(taskRef)) throw new Error("La referencia de tarea pendiente no es válida.");
        const itemCode = $("#unresolved-item-code").value.trim();
        if (!/^[a-z][a-z0-9_-]{1,63}$/.test(itemCode)) throw new Error("El código del pendiente no es válido.");
        const dueValue = $("#unresolved-due-at").value;
        unresolvedItems.push({
          item_code: itemCode,
          task_ref: taskRef,
          safety_relevance: $("#unresolved-safety").value,
          due_at: dueValue ? new Date(dueValue).toISOString() : null
        });
      }

      const documentRef = $("#discharge-document-ref").value.trim();
      if (!REF.test(documentRef)) throw new Error("La referencia del documento firmado no es válida.");
      const documentVersion = Number($("#discharge-document-version").value);
      if (!Number.isInteger(documentVersion) || documentVersion < 1) throw new Error("La versión del documento firmado debe ser positiva.");
      const documentSha = $("#discharge-document-sha").value.trim() || null;
      if (documentSha && !/^[a-f0-9]{64}$/.test(documentSha)) throw new Error("El SHA-256 debe contener 64 caracteres hexadecimales.");

      const response = await coreRequest(
        "/core/v1/encounters/" + encodeURIComponent(encounterId) + "/clinical-outcome-reconciliations",
        {
          method: "POST",
          headers: { "idempotency-key": currentIdempotencyKey() },
          body: {
            expected_encounter_version: encounterVersion,
            expected_outcome_version: outcomeVersion,
            signed_discharge_document_ref: documentRef,
            signed_discharge_document_version: documentVersion,
            signed_discharge_document_sha256: documentSha,
            diagnostic_resolution: diagnosticResolution,
            primary_diagnosis: primaryDiagnosis,
            secondary_diagnoses: [],
            disposition: $("#disposition").value,
            pending_result_refs: pendingResultRefs,
            unresolved_items: unresolvedItems,
            follow_up_required: followUpRequired,
            follow_up_plan_ref: followUpPlanRef,
            treatment_response_ref: $("#treatment-response-ref").value.trim() || null
          }
        }
      );

      $("#expected-outcome-version").value = String(response.record_version);
      $("#outcome-id").value = response.id;
      $("#outcome-result").hidden = false;
      $("#outcome-result").replaceChildren(
        textNode("strong", "", "Reconciliación registrada"),
        textNode("div", "", "ID: " + response.id),
        textNode("div", "", "Versión nueva: " + response.record_version +
          " · versión previa: " + response.expected_outcome_version)
      );
      feedback("La reconciliación se registró en PostgreSQL. Consulta el ID para revisar el estado persistido.", "success");
      await loadOutcome(response.id);
    } catch (error) {
      feedback(error.message + (error.status === 409
        ? " Actualiza los identificadores y las versiones desde la fuente institucional antes de volver a intentar."
        : ""), "error");
    } finally {
      submit.disabled = false;
    }
  }

  function logout() {
    accessToken = null;
    tokenExpiresAt = 0;
    clearSensitiveView();
    $("#workspace").hidden = true;
    $("#auth-panel").hidden = false;
    $("#logout").hidden = true;
    feedback("La sesión local se cerró.", "");
  }

  async function boot() {
    $("#login").addEventListener("click", () => beginLogin().catch(error => {
      $("#config-status").textContent = error.message;
    }));
    $("#logout").addEventListener("click", logout);
    $("#scope-form").addEventListener("submit", async event => {
      event.preventDefault();
      try {
        scopeHeaders();
        clearSensitiveView();
        await refreshEncounterWorklist();
      } catch (error) {
        feedback(error.message, "error");
      }
    });
    $("#refresh-encounters").addEventListener("click", () => {
      refreshEncounterWorklist().catch(error => feedback(error.message, "error"));
    });
    $("#assessment-load-form").addEventListener("submit", async event => {
      event.preventDefault();
      try {
        await loadAssessment();
        feedback("Evaluación cargada. Revisa cada hipótesis y registra únicamente decisiones sustentadas.", "success");
      } catch (error) {
        feedback(error.message, "error");
      }
    });
    $("#diagnostic-resolution").addEventListener("change", () => {
      const established = $("#diagnostic-resolution").value !== "undetermined";
      $("#primary-diagnosis").disabled = !established;
    });
    $("#outcome-form").addEventListener("submit", submitOutcome);
    $("#load-outcome").addEventListener("click", () => loadOutcome().then(() => {
      feedback("Reconciliación consultada desde el Core.", "success");
    }).catch(error => feedback(error.message, "error")));

    try {
      await loadConfig();
      await completeLogin();
    } catch (error) {
      $("#config-status").textContent = error.message;
      feedback(error.message, "error");
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();