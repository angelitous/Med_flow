const $ = selector => document.querySelector(selector);

const state = {
  overview: null,
  campus: null,
  scenarios: [],
  selectedBuildingId: null,
  selectedFloorId: null,
  latestRun: null,
  operational: null,
  operationalEvents: [],
  operationalTasks: [],
  demoManifest: null,
  runtimePatients: [],
  runtimeBeds: [],
  busy: false
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || "GET",
    headers: options.body === undefined ? {} : { "content-type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store"
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error?.message || "Error de comunicación con MEDFLOW.");
  }
  return payload.data;
}

function formatNumber(value, digits = 0) {
  return Number(value || 0).toLocaleString("es-MX", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits
  });
}

function renderDemoIntegration(manifest) {
  state.demoManifest = manifest;
  const operations = manifest.workspaces.hospitalOperations;
  const campus = manifest.workspaces.syntheticHospital;
  const integration = manifest.integration;
  const boundaries = manifest.boundaries.map(item => "<li>" + escapeHtml(item) + "</li>").join("");
  const status = integration.sharedOperationalState && integration.sharedPatientRegistry
    ? "MISMO REGISTRO OPERATIVO"
    : "PERSISTENCIA NO CONFIGURADA";
  $("#demo-integration-status").innerHTML =
    '<div class="runtime-lower">' +
      '<div class="runtime-column"><div class="runtime-section-head"><h3>Centro de operaciones</h3><span>Fuente operativa</span></div>' +
      '<p>' + escapeHtml(operations.institution) + '</p><p>Pacientes, camas, tareas y eventos se consultan desde ' +
      escapeHtml(operations.sourceOfTruth) + '.</p><a class="back-link" href="/">Abrir centro de mando ↗</a></div>' +
      '<div class="runtime-column"><div class="runtime-section-head"><h3>Campus conceptual</h3><span>Geometría + proyección en vivo</span></div>' +
      '<p>' + escapeHtml(campus.institution) + '</p><p>' + formatNumber(campus.buildings) + ' edificios y ' +
      formatNumber(campus.networkSites) + ' nodos de referencia. La geometría no sustituye el inventario hospitalario.</p>' +
      '<span class="badge badge-cyan">' + escapeHtml(status) + '</span></div>' +
    '</div><div class="runtime-disclaimer"><strong>Contrato de datos</strong><p>El campus y el centro de mando consumen los mismos registros operativos de synthetic_demo. Las simulaciones de campus permanecen como escenarios analíticos y no escriben al censo.</p><ul>' + boundaries + '</ul></div>';
}
async function resetFullDemo() {
  const button = $("#reset-demo-environment");
  if (!window.confirm("¿Restablecer los escenarios analíticos del campus? Los pacientes, camas, tareas y eventos persistidos en PostgreSQL se conservarán.")) return;
  button.disabled = true;
  const originalText = button.textContent;
  button.textContent = "Reiniciando…";
  try {
    await api("/api/demo/reset", { method: "POST", body: {} });
    window.location.assign("/");
  } catch (error) {
    button.disabled = false;
    button.textContent = originalText;
    const feedback = document.createElement("div");
    feedback.className = "feedback error";
    feedback.textContent = "No fue posible reiniciar la demostración: " + error.message;
    $("main").prepend(feedback);
  }
}

function renderMetrics(metrics, projection) {
  const totals = projection?.overview?.totals || {};
  const inventory = Number(totals.inventoryBeds || 0);
  const occupied = Number(totals.occupiedBeds || 0);
  const occupancyPct = inventory > 0 ? (occupied / inventory) * 100 : 0;
  const cards = [
    ["Camas inventariadas", formatNumber(inventory), "PostgreSQL · synthetic_demo"],
    ["Ocupación operativa", formatNumber(occupancyPct, 1) + "%", formatNumber(occupied) + " ocupadas"],
    ["Hospitales", formatNumber(totals.hospitals || 0), "red operativa sintética"],
    ["Edificios", formatNumber(metrics.buildingCount), "geometría conceptual del campus"],
    ["Encuentros activos", formatNumber(totals.activeEncounters || 0), "registro canónico compartido"]
  ];
  $("#metrics").innerHTML = cards.map(item =>
    '<div class="metric"><small>' + escapeHtml(item[0]) + '</small><strong>' +
    escapeHtml(item[1]) + '</strong><span>' + escapeHtml(item[2]) + '</span></div>'
  ).join("");
}


function floorDepartments(floorId) {
  for (const building of state.campus.buildings) {
    const floor = building.floors.find(item => item.id === floorId);
    if (floor) return floor.departments || [];
  }
  return [];
}

function compatibleBedsForPatient(patient) {
  if (!patient?.targetDepartmentId) return [];
  return state.runtimeBeds.filter(bed =>
    bed.status === "available" && floorDepartments(bed.floorId).includes(patient.targetDepartmentId)
  );
}

function renderCommandControls() {
  const target = $(".runtime-controls");
  if (!target) return;
  target.innerHTML =
    '<div class="runtime-control-group"><div class="runtime-section-head"><h3>Coordinar una admisión, traslado o egreso</h3>' +
    '<span>Flujo operativo canónico</span></div><p>Las acciones modifican el mismo censo PostgreSQL que consume el centro de mando. No se ejecutan comandos sobre una copia del campus.</p>' +
    '<p><a class="mini-btn" href="/synthetic-operations.html">Abrir operación hospitalaria durable ↗</a></p></div>' +
    '<div class="runtime-control-group"><div class="runtime-section-head"><h3>Proyección compartida</h3><span>Solo lectura en campus</span></div>' +
    '<p>Pacientes, camas, tareas y eventos de este panel se consultan desde synthetic_demo. La geometría y los escenarios del campus no mutan registros operativos.</p></div>';
}

async function refreshOperationalProjection() {
  const projection = await api("/api/synthetic-operations/campus-projection");
  if (projection?.persistence !== "postgresql-dedicated-synthetic-schema") {
    throw new Error("El campus requiere la proyección PostgreSQL canónica.");
  }
  state.operationalProjection = projection;
  state.runtimePatients = projection.patients || [];
  state.runtimeBeds = projection.beds || [];
  renderMetrics(state.overview.metrics, projection);
  renderOperationalState(projection.runtime, projection.events, projection.tasks);
  renderCommandControls();
  renderSelectedFloor();
}

function renderOperationalState(snapshot, events = [], tasks = []) {
  if (!snapshot) return;
  state.operational = snapshot;
  state.operationalEvents = events;
  state.operationalTasks = tasks;
  const counters = snapshot.counters || {};
  const patientStatuses = snapshot.patientStatuses || {};
  const taskStatuses = snapshot.taskStatuses || {};
  const openTasks = (taskStatuses.open || 0) + (taskStatuses.in_progress || 0) +
    (taskStatuses.waiting || 0) + (taskStatuses.blocked || 0) + (taskStatuses.waiting_review || 0);
  const staffTotal = (snapshot.staff?.available || 0) + (snapshot.staff?.busy || 0);
  const cards = [
    ["Encuentros activos", counters.arrivals || 0, "censo PostgreSQL"],
    ["Camas ocupadas", counters.admissionsAccepted || 0, "asignaciones activas"],
    ["En espera de cama", patientStatuses.boarding || 0, "sin cama asignada"],
    ["Tareas abiertas", openTasks, "pendientes o en ejecución"],
    ["Asignaciones / posiciones", (snapshot.staff?.busy || 0) + " / " + staffTotal, "workforce sintético · no FTE"],
    ["Traslados", counters.transfers || 0, "eventos persistidos"]
  ];
  $("#runtime-metrics").innerHTML = cards.map(item =>
    '<article class="runtime-metric"><small>' + escapeHtml(item[0]) + '</small><strong>' +
    escapeHtml(item[1]) + '</strong><span>' + escapeHtml(item[2]) + '</span></article>'
  ).join("");
  const snapshotTime = snapshot.snapshotAt ? new Date(snapshot.snapshotAt).toLocaleString("es-MX") : "corte no disponible";
  $("#runtime-version").textContent = "POSTGRESQL · " + snapshotTime;
  const eventLabels = {
    "patient.registered": "Paciente registrado",
    "encounter.registered": "Encuentro registrado",
    "encounter.triaged": "Triaje registrado",
    "encounter.service_assigned": "Servicio asignado",
    "encounter.bed_assigned": "Cama asignada",
    "encounter.transferred": "Traslado interhospitalario",
    "encounter.discharged": "Egreso registrado",
    "encounter.reviewed": "Encuentro revisado",
    "observation.recorded": "Observación registrada",
    "evolution.recorded": "Evolución registrada",
    "consultation.requested": "Interconsulta solicitada",
    "task.created": "Tarea creada",
    "task.status_changed": "Estado de tarea actualizado",
    "task.reassigned": "Tarea reasignada",
    "assignment.created": "Asignación laboral creada",
    "assignment.reassigned": "Asignación laboral reasignada",
    "assignment.absence_recorded": "Ausencia laboral registrada",
    "assignment.released": "Asignación laboral liberada",
    "voice.session_authorized": "Sesión de voz sintética autorizada",
    "voice.audio_custodied": "Audio original cifrado y custodiado",
    "voice.transcript_candidate_added": "Candidato de transcripción manual",
    "voice.demo_reviewed": "Candidato revisado en DEMO",
    "voice.demo_returned": "Candidato devuelto en DEMO",
    "voice.custody_failed": "Fallo de custodia de audio sintético",
    "patient.arrived": "Paciente recibido",
    "assessment.started": "Valoración iniciada",
    "assessment.completed": "Valoración completada",
    "diagnostic.ordered": "Diagnóstico solicitado",
    "diagnostic.completed": "Diagnóstico completado",
    "bed.assigned": "Cama asignada",
    "patient.boarding": "Paciente en boarding",
    "patient.discharged": "Egreso simulado",
    "bed.available": "Cama liberada",
    "task.updated": "Tarea actualizada",
    "command.bed_assigned": "Asignación manual de cama"
  };
  const recentEvents = events.slice(-10).reverse();
  $("#runtime-events").innerHTML = recentEvents.length
    ? recentEvents.map(item =>
      '<div class="runtime-event"><time>' + escapeHtml(item.minute) + '</time><div><strong>' +
      escapeHtml(eventLabels[item.type] || item.type) + '</strong><small>' +
      escapeHtml(item.data?.patientId || item.data?.bedId || "Sistema") + ' · v' +
      escapeHtml(item.stateVersion) + '</small></div><span class="runtime-event-source">' +
      escapeHtml(item.source) + '</span></div>'
    ).join("")
    : '<p class="muted">Aún no hay eventos procesados.</p>';
  const recentTasks = tasks.slice(-10).reverse();
  $("#runtime-tasks").innerHTML = recentTasks.length
    ? recentTasks.map(task =>
      '<div class="runtime-task"><div><strong>' + escapeHtml(task.title) + '</strong><small>' +
      escapeHtml(task.patientId || "Hospital") + ' · ' + escapeHtml(task.ownerRole) +
      '</small></div><span class="task-status task-' + escapeHtml(task.status) + '">' +
      escapeHtml(task.status) + '</span></div>'
    ).join("")
    : '<p class="muted">No hay tareas en esta vista.</p>';
}

function buildingShape(building, selected) {
  const visual = building.visual;
  const x = visual.x;
  const y = visual.y;
  const width = visual.width;
  const height = visual.height;
  const offset = Math.round(visual.depth * 0.48);

  const top = [
    x + "," + y,
    (x + offset) + "," + (y - offset),
    (x + width + offset) + "," + (y - offset),
    (x + width) + "," + y
  ].join(" ");

  const front = [
    x + "," + y,
    (x + width) + "," + y,
    (x + width) + "," + (y + height),
    x + "," + (y + height)
  ].join(" ");

  const side = [
    (x + width) + "," + y,
    (x + width + offset) + "," + (y - offset),
    (x + width + offset) + "," + (y + height - offset),
    (x + width) + "," + (y + height)
  ].join(" ");

  const centerX = x + width / 2 + offset / 2;
  const labelY = y + height + 19;
  const cssClass = "building-group" + (selected ? " selected" : "");

  return '<g class="' + cssClass + '" data-building-id="' + escapeHtml(building.id) +
    '" tabindex="0" role="button" aria-label="Seleccionar ' + escapeHtml(building.name) + '">' +
    '<polygon class="building-side" points="' + side + '"></polygon>' +
    '<polygon class="building-front" points="' + front + '"></polygon>' +
    '<polygon class="building-top" points="' + top + '"></polygon>' +
    '<text class="building-code" x="' + centerX + '" y="' + (y + 17) + '">' +
    escapeHtml(building.code) + '</text>' +
    '<text class="building-label" x="' + centerX + '" y="' + labelY + '">' +
    escapeHtml(building.shortName) + '</text></g>';
}

function renderCampusScene() {
  const buildings = state.campus.buildings;
  const selectedId = state.selectedBuildingId;

  const scene = [
    '<defs>',
    '<linearGradient id="campus-bg" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="#142c3e"/><stop offset="1" stop-color="#0d1d2c"/></linearGradient>',
    '<pattern id="campus-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M 28 0 L 0 0 0 28" fill="none" stroke="#294455" stroke-width=".7" opacity=".55"/></pattern>',
    '</defs>',
    '<rect width="850" height="710" rx="12" fill="url(#campus-bg)"></rect>',
    '<rect width="850" height="710" rx="12" fill="url(#campus-grid)"></rect>',
    '<path class="scene-floor" d="M 28 320 L 430 105 L 820 325 L 405 660 Z"></path>',
    '<path class="scene-road" d="M 36 448 C 195 440, 250 450, 335 468 S 560 485, 815 468"></path>',
    '<path class="scene-road" d="M 292 160 C 280 270, 295 325, 300 425 S 300 565, 290 680"></path>',
    '<path class="scene-path" d="M 36 448 C 195 440, 250 450, 335 468 S 560 485, 815 468"></path>',
    '<path class="scene-path" d="M 292 160 C 280 270, 295 325, 300 425 S 300 565, 290 680"></path>',
    '<text class="scene-caption" x="35" y="35">MEDFLOW / CAMPUS CENTRAL / QUERÉTARO (SYNTHETIC)</text>',
    buildings.map(building => buildingShape(building, building.id === selectedId)).join(""),
    '<g transform="translate(670 48)"><rect width="140" height="38" rx="6" fill="#12283a" stroke="#345368"></rect><circle cx="15" cy="19" r="4" fill="#75d8ca"></circle><text x="27" y="22" fill="#a8bfce" font-size="9">7 EDIFICIOS · 1 CAMPUS</text></g>'
  ].join("");

  $("#campus-scene").innerHTML = scene;
}

function getSelectedBuilding() {
  return state.campus.buildings.find(item => item.id === state.selectedBuildingId) || null;
}

function getFloorInventory(floorId) {
  const departments = floorDepartments(floorId);
  const mapped = state.runtimeBeds.filter(bed => departments.includes(bed.serviceCode));
  return {
    total: mapped.length,
    occupied: mapped.filter(bed => bed.status === "occupied").length,
    available: mapped.filter(bed => bed.status === "available").length,
    reserved: mapped.filter(bed => bed.status === "reserved").length,
    cleaning: mapped.filter(bed => bed.status === "cleaning").length,
    maintenance: mapped.filter(bed => bed.status === "maintenance").length,
    mappingAvailable: departments.length > 0 && mapped.length > 0
  };
}

function renderSelectedBuilding() {
  const building = getSelectedBuilding();
  if (!building) return;

  $("#selected-building-title").textContent = building.name;
  $("#selected-building-purpose").textContent = building.purpose;
  $("#selected-capacity").textContent = formatNumber(building.bedCapacity) + " camas modeladas";
  $("#floor-select").disabled = false;
  $("#floor-select").innerHTML = building.floors.map(item =>
    '<option value="' + escapeHtml(item.id) + '">' +
    escapeHtml(item.level) + " · " + escapeHtml(item.label) + "</option>"
  ).join("");

  if (!building.floors.some(item => item.id === state.selectedFloorId)) {
    state.selectedFloorId = building.floors[0]?.id || null;
  }
  $("#floor-select").value = state.selectedFloorId || "";
  renderSelectedFloor();
}

function renderSelectedFloor() {
  const building = getSelectedBuilding();
  const floor = building?.floors.find(item => item.id === state.selectedFloorId);

  if (!floor) {
    $("#floor-detail").innerHTML = '<p class="muted">Este edificio no tiene niveles configurados.</p>';
    return;
  }

  const departmentMap = new Map(state.campus.departments.map(item => [item.id, item]));
  const inventory = getFloorInventory(floor.id);
  const services = floor.departments.map(id => departmentMap.get(id)?.name || id);

  $("#floor-detail").innerHTML =
    '<article class="floor-card"><strong>' + escapeHtml(floor.label) + '</strong>' +
    '<span>Servicios: ' + escapeHtml(services.join(" · ") || "Área de soporte") + '</span>' +
    '<small>' + formatNumber(floor.bedCapacity) + ' espacios configurados en el modelo conceptual; no son inventario real.</small></article>' +
    '<article class="floor-card"><strong>Estado operativo · synthetic_demo</strong>' +
    (inventory.mappingAvailable
      ? '<span>' + formatNumber(inventory.occupied) + ' ocupadas · ' + formatNumber(inventory.available) + ' disponibles</span>' +
        '<small>' + formatNumber(inventory.reserved) + ' reservadas · ' + formatNumber(inventory.cleaning) + ' limpieza · ' +
        formatNumber(inventory.maintenance) + ' mantenimiento</small>'
      : '<span>Sin correspondencia de servicio entre este piso conceptual y el catálogo operativo PostgreSQL.</span>') +
    '</article>';
}

function renderNetwork() {
  const icons = {
    "regional-hospital": "✚",
    "community-hospital": "⌂",
    "specialty-clinic": "⌖",
    "outpatient-center": "◎",
    "diagnostic-center": "⌕"
  };

  $("#network-grid").innerHTML = state.campus.network.map(item =>
    '<article class="network-card"><div class="node-icon">' +
    (icons[item.type] || "◇") + '</div><strong>' + escapeHtml(item.name) +
    '</strong><span>' + escapeHtml(item.city) + ' · Nodo sintético</span>' +
    '<small>' + escapeHtml(item.role) + '</small></article>'
  ).join("");
}

function renderScenarios() {
  $("#scenario-select").innerHTML = state.scenarios.map(item =>
    '<option value="' + escapeHtml(item.id) + '">' + escapeHtml(item.label) + '</option>'
  ).join("");
}

function renderResultMetrics(metrics) {
  const cards = [
    ["Llegadas", metrics.arrivalsMean, "media por turno simulado"],
    ["Espera media", metrics.averageWaitMinutesMean + " min", "minutos desde llegada a atención"],
    ["Espera P90", metrics.waitP90MinutesMean + " min", "percentil 90 de espera"],
    ["Atención > 60 min", metrics.waitsOver60MinutesMean, "media por réplica"],
    ["Solicitudes de ingreso", metrics.admissionsMean, "media por turno"],
    ["Pacientes en boarding", metrics.boardingPatientsMean, "demanda que supera camas disponibles"],
    ["Diagnósticos retrasados", metrics.delayedDiagnosticsMean, "media por turno"],
    ["Utilización de capacidad", metrics.clinicianUtilizationPctMean + "%", "slots de atención agrupados"]
  ];

  $("#result-metrics").innerHTML = cards.map(item =>
    '<div class="result-card"><small>' + escapeHtml(item[0]) + '</small><strong>' +
    escapeHtml(item[1]) + '</strong><span>' + escapeHtml(item[2]) + '</span></div>'
  ).join("");
}

function renderTimeline(events = []) {
  if (!events.length) {
    $("#event-timeline").innerHTML = '<p class="muted">El escenario no generó eventos visibles.</p>';
    return;
  }

  $("#event-timeline").innerHTML = events.slice(0, 55).map(event =>
    '<div class="event-item"><time>' + escapeHtml(event.time) +
    '</time><div><strong>' + escapeHtml(event.label) + '</strong><small>' +
    escapeHtml(event.patientId) + ' · ' + escapeHtml(event.type) +
    '</small></div></div>'
  ).join("");
}

function renderComparison(scenarios = []) {
  const panel = $("#comparison-panel");
  if (!scenarios.length) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }

  panel.hidden = false;
  panel.innerHTML =
    '<h4>Comparación de escenarios · promedios sintéticos</h4>' +
    '<table class="comparison-table"><thead><tr><th>Escenario</th><th>Espera media</th><th>Boarding</th><th>Retraso diagnóstico</th></tr></thead><tbody>' +
    scenarios.map(item =>
      '<tr><td>' + escapeHtml(item.scenarioName) + '</td><td>' +
      formatNumber(item.metrics.averageWaitMinutesMean, 1) + ' min</td><td>' +
      formatNumber(item.metrics.boardingPatientsMean, 1) + '</td><td>' +
      formatNumber(item.metrics.delayedDiagnosticsMean, 1) + '</td></tr>'
    ).join("") +
    '</tbody></table>';
}

function setBusy(value) {
  state.busy = value;
  $("#run-button").disabled = value;
  $("#compare-button").disabled = value;
}

function validateSimulationForm() {
  const seed = Number($("#seed-input").value);
  const replications = Number($("#replications-input").value);
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) {
    throw new Error("La semilla debe ser un entero entre 0 y 4294967295.");
  }
  if (!Number.isInteger(replications) || replications < 1 || replications > 100) {
    throw new Error("El número de réplicas debe estar entre 1 y 100.");
  }
}

async function runSelectedScenario() {
  const scenarioId = $("#scenario-select").value;
  const seed = Number($("#seed-input").value);
  const replications = Number($("#replications-input").value);
  setBusy(true);
  $("#simulation-feedback").className = "feedback";
  $("#simulation-feedback").textContent = "Ejecutando réplicas reproducibles…";

  try {
    const record = await api("/api/synthetic-hospital/run", {
      method: "POST",
      body: { scenarioId, seed, replications }
    });
    state.latestRun = record;
    $("#run-label").textContent = record.runId + " · " + record.result.replications + " réplicas";
    renderResultMetrics(record.result.metrics);
    renderComparison([]);
    renderTimeline(record.result.events);
    await refreshOperationalProjection();
    $("#simulation-feedback").className = "feedback success";
    $("#simulation-feedback").textContent =
      "Simulación completada. Resultados hipotéticos, no calibrados y no clínicos.";
  } catch (error) {
    $("#simulation-feedback").className = "feedback error";
    $("#simulation-feedback").textContent = error.message;
  } finally {
    setBusy(false);
  }
}

async function compareAllScenarios() {
  const seed = Number($("#seed-input").value);
  const replications = Number($("#replications-input").value);
  setBusy(true);
  $("#simulation-feedback").className = "feedback";
  $("#simulation-feedback").textContent = "Comparando los cinco escenarios…";

  try {
    const record = await api("/api/synthetic-hospital/compare", {
      method: "POST",
      body: { seed, replications }
    });
    state.latestRun = record;
    $("#run-label").textContent = record.runId + " · comparación";
    renderComparison(record.result.scenarios);
    if (record.result.scenarios.length) {
      renderResultMetrics(record.result.scenarios[0].metrics);
    }
    renderTimeline([]);
    $("#simulation-feedback").className = "feedback success";
    $("#simulation-feedback").textContent =
      "Comparación completada. Las métricas corresponden a parámetros sintéticos.";
  } catch (error) {
    $("#simulation-feedback").className = "feedback error";
    $("#simulation-feedback").textContent = error.message;
  } finally {
    setBusy(false);
  }
}

function selectBuilding(buildingId) {
  state.selectedBuildingId = buildingId;
  state.selectedFloorId = null;
  renderCampusScene();
  renderSelectedBuilding();
}

async function initialLoad() {
  try {
    const responses = await Promise.all([
      api("/api/synthetic-hospital/overview"),
      api("/api/synthetic-hospital/campus"),
      api("/api/synthetic-hospital/scenarios"),
      api("/api/demo/manifest")
    ]);

    state.overview = responses[0];
    state.campus = responses[1];
    state.scenarios = responses[2];
    renderDemoIntegration(responses[3]);
    state.selectedBuildingId = state.campus.buildings[0]?.id || null;
    state.selectedFloorId = state.campus.buildings[0]?.floors[0]?.id || null;

    renderCampusScene();
    renderSelectedBuilding();
    renderNetwork();
    renderScenarios();
    await refreshOperationalProjection();

    $("#run-button").addEventListener("click", () => {
      try {
        validateSimulationForm();
        runSelectedScenario();
      } catch (error) {
        $("#simulation-feedback").className = "feedback error";
        $("#simulation-feedback").textContent = error.message;
      }
    });

    $("#compare-button").addEventListener("click", () => {
      try {
        validateSimulationForm();
        compareAllScenarios();
      } catch (error) {
        $("#simulation-feedback").className = "feedback error";
        $("#simulation-feedback").textContent = error.message;
      }
    });

    $("#floor-select").addEventListener("change", event => {
      state.selectedFloorId = event.target.value;
      renderSelectedFloor();
    });
    $("#reset-demo-environment").addEventListener("click", resetFullDemo);

    $("#campus-scene").addEventListener("click", event => {
      const selected = event.target.closest("[data-building-id]");
      if (selected) selectBuilding(selected.dataset.buildingId);
    });

    $("#campus-scene").addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const selected = event.target.closest("[data-building-id]");
      if (!selected) return;
      event.preventDefault();
      selectBuilding(selected.dataset.buildingId);
    });
  } catch (error) {
    const banner = document.createElement("div");
    banner.className = "feedback error synthetic-load-error";
    banner.textContent = "No fue posible cargar el entorno hospitalario: " + error.message;
    document.querySelector("main").prepend(banner);
  }
}

initialLoad();
