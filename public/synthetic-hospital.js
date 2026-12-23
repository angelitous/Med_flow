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
  const boundaries = manifest.boundaries.map(item => "<li>" + escapeHtml(item) + "</li>").join("");
  $("#demo-integration-status").innerHTML =
    '<div class="runtime-lower">' +
      '<div class="runtime-column"><div class="runtime-section-head"><h3>Centro de operaciones</h3><span>Espacio administrativo</span></div>' +
      '<p>' + escapeHtml(operations.institution) + '</p><p>' + formatNumber(operations.patientRecords) + ' referencias sintéticas · ' + formatNumber(operations.bedRecordsInSample) + ' camas en muestra · ' + formatNumber(operations.activeTasks) + ' tareas activas.</p><a class="back-link" href="/">Abrir centro de mando ↗</a></div>' +
      '<div class="runtime-column"><div class="runtime-section-head"><h3>Campus y simulación</h3><span>Espacio analítico</span></div>' +
      '<p>' + escapeHtml(campus.institution) + '</p><p>' + formatNumber(campus.modeledBeds) + ' camas modeladas · ' + formatNumber(campus.trackedSyntheticPatients) + ' pacientes sintéticos · ' + formatNumber(campus.buildings) + ' edificios.</p><span class="badge badge-cyan">MISMO SERVIDOR LOCAL</span></div>' +
    '</div><div class="runtime-disclaimer"><strong>Límites de integración</strong><ul>' + boundaries + '</ul></div>';
}

async function resetFullDemo() {
  const button = $("#reset-demo-environment");
  if (!window.confirm("¿Reiniciar ambos espacios de demostración? Se perderán los cambios sintéticos realizados durante esta sesión.")) return;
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

function renderMetrics(metrics) {
  const cards = [
    ["Capacidad modelada", formatNumber(metrics.totalBeds), "camas sintéticas"],
    ["Ocupación simulada", formatNumber(metrics.occupancyPct, 1) + "%", formatNumber(metrics.occupiedBeds) + " ocupadas"],
    ["Edificios", formatNumber(metrics.buildingCount), "campus central"],
    ["Departamentos", formatNumber(metrics.departmentCount), "servicios y soporte"],
    ["Población estatal", formatNumber(metrics.stateResidentPopulationApprox), "residentes estimados · EIC 2025"],
    ["Muestra sintética", formatNumber(metrics.trackedSyntheticPatients), "registros operativos · 48 → 144 (3×)"]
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
  const boardingPatients = state.runtimePatients.filter(patient => patient.status === "boarding");
  const admittedPatients = state.runtimePatients.filter(patient => patient.status === "admitted" && patient.bedId);
  const boardingSelect = $("#boarding-patient-select");
  const dischargeSelect = $("#discharge-patient-select");
  const selectedBoarderId = boardingSelect.value;
  const selectedDischargeId = dischargeSelect.value;

  boardingSelect.innerHTML = boardingPatients.length
    ? boardingPatients.map(patient => '<option value="' + escapeHtml(patient.id) + '">' +
      escapeHtml(patient.id) + ' · destino ' + escapeHtml(patient.targetDepartmentId || "sin definir") + '</option>').join("")
    : '<option value="">No hay pacientes en boarding</option>';
  if (boardingPatients.some(patient => patient.id === selectedBoarderId)) boardingSelect.value = selectedBoarderId;

  dischargeSelect.innerHTML = admittedPatients.length
    ? admittedPatients.map(patient => '<option value="' + escapeHtml(patient.id) + '">' +
      escapeHtml(patient.id) + ' · cama ' + escapeHtml(patient.bedId) + '</option>').join("")
    : '<option value="">No hay pacientes hospitalizados</option>';
  if (admittedPatients.some(patient => patient.id === selectedDischargeId)) dischargeSelect.value = selectedDischargeId;

  const boarder = boardingPatients.find(patient => patient.id === boardingSelect.value) || boardingPatients[0] || null;
  if (boarder && !boardingSelect.value) boardingSelect.value = boarder.id;
  const compatible = compatibleBedsForPatient(boarder);
  const bedSelect = $("#available-bed-select");
  bedSelect.innerHTML = compatible.length
    ? compatible.slice(0, 120).map(bed => '<option value="' + escapeHtml(bed.id) + '">' +
      escapeHtml(bed.id) + ' · ' + escapeHtml(bed.floorId) + '</option>').join("")
    : '<option value="">No hay camas compatibles disponibles</option>';
  $("#assign-bed-button").disabled = !boarder || compatible.length === 0;
  $("#discharge-patient-button").disabled = admittedPatients.length === 0;
}

async function refreshOperationalProjection() {
  const [overview, campus, snapshot, events, tasks, patients, beds] = await Promise.all([
    api("/api/synthetic-hospital/overview"),
    api("/api/synthetic-hospital/campus"),
    api("/api/synthetic-hospital/state"),
    api("/api/synthetic-hospital/events"),
    api("/api/synthetic-hospital/tasks"),
    api("/api/synthetic-hospital/patients"),
    api("/api/synthetic-hospital/beds")
  ]);
  state.overview = overview;
  state.campus.bedInventory = campus.bedInventory;
  state.runtimePatients = patients;
  state.runtimeBeds = beds;
  renderMetrics(overview.metrics);
  renderOperationalState(snapshot, events, tasks);
  renderCommandControls();
  renderSelectedFloor();
}

function createCommandId(prefix) {
  const suffix = typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : String(Date.now()) + "-" + Math.random().toString(16).slice(2);
  return prefix + "-" + suffix;
}

async function assignSelectedBed() {
  const patientId = $("#boarding-patient-select").value;
  const bedId = $("#available-bed-select").value;
  const patient = state.runtimePatients.find(item => item.id === patientId);
  const bed = state.runtimeBeds.find(item => item.id === bedId);
  if (!patient || !bed) return;
  try {
    const snapshot = await api("/api/synthetic-hospital/state");
    const result = await api("/api/synthetic-hospital/commands", {
      method: "POST",
      body: {
        commandId: createCommandId("UI-BED"),
        expectedVersion: snapshot.stateVersion,
        type: "bed.assign",
        actorRole: "bed_management",
        patientId,
        bedId,
        departmentId: patient.targetDepartmentId
      }
    });
    $("#command-feedback").className = "command-feedback success";
    $("#command-feedback").textContent = "Cama asignada en el modelo sintético. Nueva versión: " + result.state.stateVersion;
    await refreshOperationalProjection();
  } catch (error) {
    $("#command-feedback").className = "command-feedback error";
    $("#command-feedback").textContent = error.message;
  }
}

async function dischargeSelectedPatient() {
  const patientId = $("#discharge-patient-select").value;
  if (!patientId) return;
  try {
    const snapshot = await api("/api/synthetic-hospital/state");
    const result = await api("/api/synthetic-hospital/commands", {
      method: "POST",
      body: {
        commandId: createCommandId("UI-DISCHARGE"),
        expectedVersion: snapshot.stateVersion,
        type: "patient.discharge",
        actorRole: "nursing",
        patientId
      }
    });
    $("#command-feedback").className = "command-feedback success";
    $("#command-feedback").textContent = "Egreso sintético registrado. La cama pasa a limpieza. Nueva versión: " + result.state.stateVersion;
    await refreshOperationalProjection();
  } catch (error) {
    $("#command-feedback").className = "command-feedback error";
    $("#command-feedback").textContent = error.message;
  }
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
    ["Llegadas", counters.arrivals || 0, "episodios en urgencias"],
    ["Ingresos", counters.admissionsAccepted || 0, "camas asignadas"],
    ["Boarding", patientStatuses.boarding || 0, "espera por cama"],
    ["Tareas abiertas", openTasks, "pendientes o en ejecución"],
    ["Personal ocupado", (snapshot.staff?.busy || 0) + " / " + staffTotal, "recursos sintéticos de turno"],
    ["Diagnósticos", (counters.diagnosticsCompleted || 0) + " / " + (counters.diagnosticOrders || 0), "resultados completados / pedidos"]
  ];
  $("#runtime-metrics").innerHTML = cards.map(item =>
    '<article class="runtime-metric"><small>' + escapeHtml(item[0]) + '</small><strong>' +
    escapeHtml(item[1]) + '</strong><span>' + escapeHtml(item[2]) + '</span></article>'
  ).join("");
  $("#runtime-version").textContent = "VERSIÓN " + formatNumber(snapshot.stateVersion) +
    " · MIN " + formatNumber(snapshot.clockMinute);
  const eventLabels = {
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
  return state.campus.bedInventory.find(item => item.floorId === floorId) || {
    total: 0,
    occupied: 0,
    available: 0,
    reserved: 0,
    cleaning: 0,
    maintenance: 0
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
    '<small>' + formatNumber(floor.bedCapacity) + ' camas instaladas en el modelo</small></article>' +
    '<article class="floor-card"><strong>Estado de recursos (sintético)</strong>' +
    '<span>' + formatNumber(inventory.occupied) + ' ocupadas · ' +
    formatNumber(inventory.available) + ' disponibles</span>' +
    '<small>' + formatNumber(inventory.reserved) + ' reservadas · ' +
    formatNumber(inventory.cleaning) + ' limpieza · ' +
    formatNumber(inventory.maintenance) + ' mantenimiento</small></article>';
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
      api("/api/synthetic-hospital/state"),
      api("/api/synthetic-hospital/events"),
      api("/api/synthetic-hospital/tasks"),
      api("/api/demo/manifest")
    ]);

    state.overview = responses[0];
    state.campus = responses[1];
    state.scenarios = responses[2];
    renderOperationalState(responses[3], responses[4], responses[5]);
    renderDemoIntegration(responses[6]);
    state.selectedBuildingId = state.campus.buildings[0]?.id || null;
    state.selectedFloorId = state.campus.buildings[0]?.floors[0]?.id || null;

    renderMetrics(state.overview.metrics);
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
    $("#boarding-patient-select").addEventListener("change", renderCommandControls);
    $("#assign-bed-button").addEventListener("click", assignSelectedBed);
    $("#discharge-patient-button").addEventListener("click", dischargeSelectedPatient);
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
