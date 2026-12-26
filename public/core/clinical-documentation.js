import { createPkceAuthorizationUrl, redeemPkceAuthorizationCode } from "./oidc-pkce-client.js";

const $ = selector => document.querySelector(selector);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const state = {
  config: null,
  token: null,
  expiresAt: 0,
  encounters: [],
  selectedEncounter: null,
  documentId: null,
  installPrompt: null
};

const sections = [
  ["interval_history", "Historia del intervalo", "Cambios y acontecimientos desde la última valoración."],
  ["subjective", "Subjetivo", "Síntomas y relato referido por el paciente."],
  ["objective", "Objetivo", "Hallazgos observados durante esta valoración."],
  ["vitals", "Signos vitales", "Registra solo valores medidos y su unidad."],
  ["relevant_results", "Resultados relevantes", "Estudios y resultados ya disponibles."],
  ["problem_assessment", "Valoración de problemas", "Valoración profesional de los problemas activos."],
  ["reasoning", "Razonamiento clínico", "Justificación del juicio clínico documentado."],
  ["plan", "Plan", "Plan de atención decidido por el profesional."],
  ["treatment_response", "Respuesta al tratamiento", "Respuesta observada o referida."],
  ["follow_up", "Seguimiento", "Pendientes y seguimiento acordado."]
];

const stateOptions = [
  ["present", "Documentado"],
  ["unknown", "Desconocido"],
  ["not_assessed", "No valorado"],
  ["not_applicable", "No aplicable"],
  ["patient_declined", "Paciente no aceptó"],
  ["unavailable", "No disponible"],
  ["needs_clarification", "Requiere aclaración"]
];

const exceptionReason = {
  unknown: "unknown",
  not_assessed: "not_assessed",
  not_applicable: "not_applicable",
  patient_declined: "patient_declined",
  unavailable: "unavailable",
  needs_clarification: "needs_clarification"
};

function setFeedback(selector, message, kind = "") {
  const node = $(selector);
  node.textContent = message || "";
  node.className = "feedback" + (kind ? " " + kind : "");
}

function context() {
  const tenantId = $("#tenant-id").value.trim();
  const facilityId = $("#facility-id").value.trim();
  const serviceId = $("#service-id").value.trim();
  if (!UUID.test(tenantId) || !UUID.test(facilityId) || !UUID.test(serviceId)) {
    throw new Error("Tenant ID, Facility ID y Service ID deben ser UUID válidos.");
  }
  return {
    "x-medflow-tenant-id": tenantId,
    "x-medflow-facility-id": facilityId,
    "x-medflow-purpose": "treatment",
    "x-medflow-service-id": serviceId
  };
}

function ensureSession() {
  if (!state.token || Date.now() >= state.expiresAt - 5000) {
    logout();
    throw new Error("La sesión expiró. Vuelve a iniciar sesión.");
  }
}

async function api(path, { method = "GET", body, idempotencyKey } = {}) {
  ensureSession();
  const headers = {
    ...context(),
    authorization: "Bearer " + state.token,
    accept: "application/json"
  };
  const init = {
    method,
    headers,
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer"
  };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
    headers["idempotency-key"] = idempotencyKey || crypto.randomUUID();
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error?.message || "La solicitud al Core falló.");
    error.code = payload.error?.code || "REQUEST_FAILED";
    error.status = response.status;
    if (response.status === 401) logout();
    throw error;
  }
  return payload.data;
}

async function loadConfig() {
  const response = await fetch("/core/clinical-documentation/config", {
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer"
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.oidc) {
    throw new Error(payload.error?.message || "OIDC de captura clínica no está configurado.");
  }
  state.config = payload.oidc;
  updateLoginAvailability();
  $("#config-status").textContent = "Proveedor OIDC institucional disponible · Authorization Code + PKCE S256.";
}

function updateLoginAvailability() {
  const valid = ["#tenant-id", "#facility-id", "#service-id"].every(selector =>
    UUID.test($(selector).value.trim())
  );
  $("#login").disabled = !state.config || !valid;
}

async function beginLogin() {
  if (!state.config) throw new Error("La configuración OIDC no está disponible.");
  context();
  const url = await createPkceAuthorizationUrl(state.config, {
    storage: sessionStorage,
    cryptoApi: crypto
  });
  location.assign(url);
}

async function completeLogin() {
  const callback = new URL(location.href);
  if (!callback.searchParams.has("code") && !callback.searchParams.has("error")) return;
  history.replaceState({}, document.title, location.pathname);
  const result = await redeemPkceAuthorizationCode({
    callbackUrl: callback.toString(),
    config: state.config,
    storage: sessionStorage,
    fetchImpl: fetch.bind(window)
  });
  if (!result) return;
  state.token = result.accessToken;
  state.expiresAt = result.expiresAt;
  $("#auth-panel").hidden = true;
  $("#workspace").hidden = false;
  $("#session-context").textContent = "Tenant " + $("#tenant-id").value.slice(0, 8) +
    " · Facility " + $("#facility-id").value.slice(0, 8) +
    " · Service " + $("#service-id").value.slice(0, 8);
  $("#session-expiry").textContent = "Sesión hasta " +
    new Intl.DateTimeFormat("es-MX", { hour: "2-digit", minute: "2-digit" }).format(state.expiresAt);
  $("#logout").hidden = false;
  await loadEncounters();
}

function logout() {
  state.token = null;
  state.expiresAt = 0;
  state.encounters = [];
  state.selectedEncounter = null;
  state.documentId = null;
  $("#workspace").hidden = true;
  $("#auth-panel").hidden = false;
  $("#logout").hidden = true;
  $("#clinical-form").hidden = true;
  $("#document-panel").hidden = true;
  $("#encounter-select").replaceChildren(new Option("Inicia sesión para consultar encuentros", ""));
}

function renderEncounterSummary(encounter) {
  const root = $("#encounter-summary");
  root.replaceChildren();
  if (!encounter) {
    root.textContent = "Selecciona un encuentro autorizado.";
    return;
  }
  const items = [
    ["Encuentro", encounter.id],
    ["Paciente", encounter.patient_id],
    ["Estado", encounter.status],
    ["Versión", encounter.record_version],
    ["Inicio", encounter.started_at ? new Date(encounter.started_at).toLocaleString("es-MX") : "Sin fecha"]
  ];
  for (const [label, value] of items) {
    const item = document.createElement("div");
    const key = document.createElement("small");
    const val = document.createElement("strong");
    key.textContent = label;
    val.textContent = value == null ? "No disponible" : String(value);
    item.append(key, val);
    root.append(item);
  }
}

async function loadEncounters() {
  setFeedback("#encounter-feedback", "");
  $("#encounter-select").replaceChildren(new Option("Cargando encuentros autorizados…", ""));
  try {
    const rows = await api("/core/v1/encounters?limit=100");
    state.encounters = Array.isArray(rows) ? rows : [];
    const select = $("#encounter-select");
    select.replaceChildren(new Option(
      state.encounters.length ? "Selecciona un encuentro" : "No hay encuentros visibles",
      ""
    ));
    for (const encounter of state.encounters) {
      const label = [
        encounter.id.slice(0, 8),
        "Paciente " + encounter.patient_id.slice(0, 8),
        encounter.status,
        "v" + encounter.record_version
      ].join(" · ");
      select.add(new Option(label, encounter.id));
    }
    if (state.encounters.length === 1) {
      select.value = state.encounters[0].id;
      select.dispatchEvent(new Event("change"));
    }
  } catch (error) {
    $("#encounter-select").replaceChildren(new Option("No fue posible cargar encuentros", ""));
    setFeedback("#encounter-feedback", (error.code ? error.code + ": " : "") + error.message);
  }
}

function renderSections() {
  const root = $("#section-list");
  root.replaceChildren();
  for (const [code, label, help] of sections) {
    const card = document.createElement("section");
    card.className = "section-card";
    const top = document.createElement("div");
    top.className = "section-top";
    const titleGroup = document.createElement("div");
    const title = document.createElement("div");
    title.className = "section-title";
    title.textContent = label;
    const sectionCode = document.createElement("div");
    sectionCode.className = "section-code";
    sectionCode.textContent = code.toUpperCase();
    titleGroup.append(title, sectionCode);

    const stateLabel = document.createElement("label");
    stateLabel.className = "state-control";
    stateLabel.textContent = "Estado del apartado";
    const select = document.createElement("select");
    select.dataset.stateFor = code;
    for (const [value, text] of stateOptions) select.add(new Option(text, value));
    select.value = "not_assessed";
    stateLabel.append(select);
    top.append(titleGroup, stateLabel);

    const textarea = document.createElement("textarea");
    textarea.dataset.contentFor = code;
    textarea.maxLength = 8000;
    textarea.placeholder = "Registra lo observado, referido o valorado. No incluyas información que no hayas confirmado.";
    textarea.disabled = true;
    const hint = document.createElement("p");
    hint.className = "section-hint";
    hint.textContent = help + " El estado no valorado no equivale a un resultado normal.";
    select.addEventListener("change", () => {
      textarea.disabled = select.value !== "present";
      if (select.value !== "present") textarea.value = "";
      updateDraftHint();
    });
    textarea.addEventListener("input", updateDraftHint);
    card.append(top, textarea, hint);
    root.append(card);
  }
  updateDraftHint();
}

function buildClinicalEvolution() {
  if (!state.selectedEncounter) throw new Error("Selecciona un encuentro autorizado.");
  const items = [];
  let hasAuthoredText = false;
  for (const [code] of sections) {
    const selectedState = document.querySelector("[data-state-for='" + code + "']").value;
    const text = document.querySelector("[data-content-for='" + code + "']").value.trim();
    const section = {
      section_code: code,
      state: selectedState,
      content: selectedState === "present" ? text : "",
      evidence_refs: []
    };
    if (selectedState === "present") {
      if (!text) throw new Error("El apartado " + code + " está marcado como documentado pero no tiene contenido.");
      section.authored_input_mode = "free_text";
      hasAuthoredText = true;
    } else {
      section.exception_reason_code = exceptionReason[selectedState];
    }
    items.push(section);
  }
  const clinicalEvolution = {
    contract_version: 2,
    patient_ref: state.selectedEncounter.patient_id,
    encounter_ref: state.selectedEncounter.id,
    note_type: "daily_inpatient_evolution",
    template_ref: "template:synthetic-inpatient-evolution-v2",
    template_version: 1,
    input_modes: hasAuthoredText ? ["free_text", "structured_form"] : ["structured_form"],
    policy_ref: "policy:synthetic-mobile-documentation-v2",
    expected_encounter_version: state.selectedEncounter.record_version,
    source_refs: ["capture-session:" + crypto.randomUUID()],
    sections: items,
    review_state: "draft",
    idempotency_key: crypto.randomUUID(),
    human_review_required: true
  };
  return {
    document_type: "progress_note",
    title: "Evolución clínica sintética",
    synthetic: true,
    source_evidence_refs: [],
    clinical_evolution: clinicalEvolution
  };
}

function updateDraftHint() {
  const present = sections.filter(([code]) =>
    document.querySelector("[data-state-for='" + code + "']").value === "present"
  ).length;
  const valid = sections.every(([code]) => {
    const select = document.querySelector("[data-state-for='" + code + "']");
    const textarea = document.querySelector("[data-content-for='" + code + "']");
    return select.value !== "present" || textarea.value.trim().length > 0;
  });
  $("#draft-validation").textContent = present + " apartados documentados · " +
    (sections.length - present) + " apartados sin hallazgo documentado";
  $("#save-draft").disabled = !valid || !state.selectedEncounter;
}

function selectEncounter() {
  const id = $("#encounter-select").value;
  state.selectedEncounter = state.encounters.find(item => item.id === id) || null;
  state.documentId = null;
  $("#document-panel").hidden = true;
  $("#clinical-form").hidden = !state.selectedEncounter;
  renderEncounterSummary(state.selectedEncounter);
  updateDraftHint();
}

function renderDocument(snapshot) {
  const root = $("#document-summary");
  root.replaceChildren();
  const doc = snapshot.document;
  const revision = snapshot.revisions?.at(-1);
  const entries = [
    ["Document ID", doc.id],
    ["Estado", doc.status],
    ["Revisión", doc.current_revision_number],
    ["Hash del contenido", revision?.content_sha256 || "No disponible"],
    ["Evidencia externa verificada", snapshot.evidence?.length ?? 0],
    ["Afirmaciones manuales atribuidas", snapshot.authored_sources?.length ?? 0]
  ];
  for (const [label, value] of entries) {
    const field = document.createElement("div");
    field.className = "document-field";
    const small = document.createElement("small");
    const strong = document.createElement("strong");
    small.textContent = label;
    strong.textContent = value == null ? "No disponible" : String(value);
    field.append(small, strong);
    root.append(field);
  }
  const sources = $("#source-summary");
  sources.replaceChildren();
  const heading = document.createElement("h4");
  heading.textContent = "Procedencia de captura manual";
  sources.append(heading);
  for (const source of snapshot.authored_sources || []) {
    const row = document.createElement("div");
    row.className = "source-row";
    const label = document.createElement("span");
    const reference = document.createElement("code");
    label.textContent = source.section_code + " · " + source.input_mode;
    reference.textContent = source.source_ref;
    row.append(label, reference);
    sources.append(row);
  }
  if (!snapshot.authored_sources?.length) {
    const empty = document.createElement("div");
    empty.className = "source-row";
    empty.textContent = "No hay afirmaciones manuales en esta revisión.";
    sources.append(empty);
  }
  $("#document-panel").hidden = false;
  state.documentId = doc.id;
}

async function saveDraft(event) {
  event.preventDefault();
  const button = $("#save-draft");
  button.disabled = true;
  button.textContent = "Guardando…";
  setFeedback("#save-feedback", "");
  try {
    const body = buildClinicalEvolution();
    const result = await api(
      "/core/v1/encounters/" + encodeURIComponent(state.selectedEncounter.id) + "/clinical-documents",
      { method: "POST", body, idempotencyKey: crypto.randomUUID() }
    );
    const snapshot = await api("/core/v1/clinical-documents/" + encodeURIComponent(result.document_id));
    renderDocument(snapshot);
    setFeedback("#save-feedback", "Borrador persistido. Sigue pendiente de revisión humana.", "success");
  } catch (error) {
    setFeedback("#save-feedback", (error.code ? error.code + ": " : "") + error.message);
  } finally {
    button.textContent = "Guardar borrador sintético";
    updateDraftHint();
  }
}

async function initialize() {
  for (const selector of ["#tenant-id", "#facility-id", "#service-id"]) {
    $(selector).addEventListener("input", updateLoginAvailability);
  }
  $("#login").addEventListener("click", () => void beginLogin().catch(error => {
    setFeedback("#auth-error", error.message);
  }));
  $("#logout").addEventListener("click", logout);
  $("#refresh-encounters").addEventListener("click", () => void loadEncounters());
  $("#encounter-select").addEventListener("change", selectEncounter);
  $("#clinical-form").addEventListener("submit", saveDraft);
  renderSections();
  updateLoginAvailability();

  try {
    await loadConfig();
    await completeLogin();
  } catch (error) {
    $("#config-status").textContent = "No se pudo cargar la configuración OIDC.";
    setFeedback("#auth-error", error.message);
  }
}

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("/core/clinical-documentation-sw.js", { scope: "/core/" }).catch(() => {});
}
window.addEventListener("online", () => {
  if (state.token) setFeedback("#encounter-feedback", "Conexión restablecida. Actualiza los encuentros para continuar.", "success");
});
window.addEventListener("offline", () => {
  setFeedback("#encounter-feedback", "Sin conexión. Los expedientes no se guardan ni se almacenan localmente.", "");
});
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  state.installPrompt = event;
  $("#install-app").hidden = false;
});
$("#install-app").addEventListener("click", async () => {
  if (!state.installPrompt) return;
  state.installPrompt.prompt();
  await state.installPrompt.userChoice;
  state.installPrompt = null;
  $("#install-app").hidden = true;
});

void initialize();
