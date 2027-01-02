const $ = selector => document.querySelector(selector);
const state = { manifest: null, result: null, busy: false };

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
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
  if (!response.ok) throw new Error(payload.error?.message || "No fue posible completar la solicitud.");
  return payload.data;
}

function number(value, digits = 0) {
  if (!Number.isFinite(value)) return "—";
  return Number(value).toLocaleString("es-MX", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function percent(value) {
  return Number.isFinite(value) ? number(value * 100, 1) + "%" : "—";
}

function setFeedback(message, type = "") {
  const target = $("#run-feedback");
  target.textContent = message;
  target.className = "feedback" + (type ? " " + type : "");
}

function renderManifest(manifest) {
  state.manifest = manifest;
  $("#scenario-options").innerHTML = manifest.scenarioCatalogue.map(item => {
    const checked = manifest.defaultScenarioIds.includes(item.id) ? " checked" : "";
    return '<label class="scenario-option">' +
      '<input type="checkbox" name="scenarioIds" value="' + escapeHtml(item.id) + '"' + checked + '>' +
      '<span><strong>' + escapeHtml(item.label) + '</strong><small>' + escapeHtml(item.assumptions) + '</small></span>' +
    '</label>';
  }).join("");

  const metadata = [
    ["Modelo", manifest.modelName + " · v" + manifest.modelVersion],
    ["Configuración", manifest.configurationVersion],
    ["Clasificación", manifest.dataClassification],
    ["Nodos municipales de planeación", number(manifest.planningNodeCount) + " municipios"],
    ["Base poblacional", manifest.geographicModel.populationReferenceBasis],
    ["Capacidad", "Perfiles hipotéticos por cada 1,000 residentes"],
    ["Perfiles de insumos / capacidad", number(manifest.supplyProfileCount) + " / " + number(manifest.capacityProfileCount)],
    ["Perfiles de equipo / roles", number(manifest.equipmentProfileCount) + " / " + number(manifest.workforceRoleProfileCount)]
  ];
  $("#model-metadata").innerHTML = metadata.map(([label, value]) =>
    '<div><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value) + '</dd></div>'
  ).join("");
  const geographic = manifest.geographicModel;
  const geographicNotes = [geographic.populationReferenceNote, geographic.capacityMethod];
  $("#model-boundaries").innerHTML = [...manifest.boundaries, ...geographicNotes].map(value =>
    "<li>" + escapeHtml(value) + "</li>"
  ).join("");
  updateWorkloadBudget();
}

function selectedScenarioIds() {
  return [...document.querySelectorAll('input[name="scenarioIds"]:checked')].map(input => input.value);
}

function currentWorkloadUnits() {
  const years = Number($("#horizon-years").value);
  const replications = Number($("#replications").value);
  const scenarios = selectedScenarioIds().length;
  return { years, replications, scenarios, units: years * replications * scenarios };
}

function updateWorkloadBudget() {
  if (!state.manifest) return;
  const workload = currentWorkloadUnits();
  const valid = workload.scenarios >= 1 &&
    workload.scenarios <= state.manifest.maxScenarios &&
    workload.units <= state.manifest.maxWorkloadUnits;
  $("#run-budget").textContent =
    workload.units + " / " + state.manifest.maxWorkloadUnits +
    " unidades de trabajo · " + workload.scenarios + " escenarios × " +
    workload.years + " años × " + workload.replications + " réplicas." +
    (valid ? "" : " Reduce escenarios, horizonte o réplicas para continuar.");
  $("#run-button").disabled = state.busy || !valid;
}

function updateBusy(busy) {
  state.busy = busy;
  updateWorkloadBudget();
  $("#run-button").textContent = busy ? "Ejecutando…" : "Ejecutar comparación";
  $("#download-csv").disabled = busy || !state.result;
  $("#download-json").disabled = busy || !state.result;
}

function renderSummary(result) {
  const allYears = result.scenarios.flatMap(scenario =>
    scenario.years.map(year => ({ scenario, year }))
  );
  const lastYear = allYears.filter(item => item.year.year === result.metadata.baseYear + result.metadata.horizonYears - 1);
  const focus = lastYear.find(item => item.scenario.id === "combined_stress") || lastYear[0] || allYears[0];
  if (!focus) return;

  const cards = [
    ["Fill rate p05", percent(focus.year.supply.fillRateP05), "Abasto · escenario de referencia"],
    ["Utilización máxima p95", percent(focus.year.capacity.worstUtilizationP95), "Capacidad · recurso más presionado"],
    ["Brecha laboral p95", number(focus.year.workforce.gapFteP95, 1) + " FTE", "Demanda menos disponibilidad modelada"],
    ["Disponibilidad de equipo p05", percent(focus.year.equipment.availabilityP05), "Flota anualizada · supuesto sintético"]
  ];
  $("#result-summary").className = "kpi-grid";
  $("#result-summary").innerHTML = cards.map(card =>
    '<div class="kpi"><small>' + escapeHtml(card[0]) + '</small><strong>' + escapeHtml(card[1]) +
    '</strong><span>' + escapeHtml(card[2]) + '</span></div>'
  ).join("");
}

function renderScenarioCards(scenarios) {
  $("#scenario-cards").innerHTML = scenarios.map(scenario => {
    const breach = Object.entries(scenario.firstBreach || {}).filter(([, value]) => value);
    const firstBreach = breach.length
      ? breach.slice(0, 3).map(([domain, item]) => domain + ": año " + item.year + " · " + item.status).join(" | ")
      : "Sin primera brecha detectada bajo los umbrales configurados.";
    const lastYear = scenario.years.at(-1);
    const hotspots = (lastYear?.capacity.hotspots || []).slice(0, 3).map(item =>
      item.label + " · uso p95 " + percent(item.utilizationP95)
    ).join(" | ");
    return '<article class="scenario-result"><h3>' + escapeHtml(scenario.label) + '</h3>' +
      '<p>' + escapeHtml(scenario.assumptions) + '</p>' +
      '<p class="first-breach">' + escapeHtml(firstBreach) + '</p>' +
      '<p class="hotspot-list">' + escapeHtml(hotspots || "Sin perfiles de capacidad para mostrar.") + '</p></article>';
  }).join("");
}

function renderAnnualTable(scenarios) {
  const rows = [];
  for (const scenario of scenarios) {
    for (const year of scenario.years) {
      rows.push(
        '<tr>' +
          '<td class="scenario-cell">' + escapeHtml(scenario.label) + '</td>' +
          '<td>' + escapeHtml(year.year) + '</td>' +
          '<td>' + escapeHtml(percent(year.supply.fillRateP05)) + '</td>' +
          '<td>' + escapeHtml(number(year.supply.shortageUnitsP95)) + '</td>' +
          '<td>' + escapeHtml(percent(year.capacity.worstUtilizationP95)) + '</td>' +
          '<td>' + escapeHtml(number(year.workforce.gapFteP95, 1)) + '</td>' +
          '<td>' + escapeHtml(percent(year.equipment.availabilityP05)) + '</td>' +
          '<td class="risk-list">' + escapeHtml(year.riskFlags.map(flag => flag.domain + ": " + flag.status).slice(0, 4).join(" · ") || "Sin señales") + '</td>' +
        '</tr>'
      );
    }
  }
  $("#annual-results tbody").innerHTML = rows.join("") || '<tr><td colspan="8">Sin resultados.</td></tr>';
}

function renderProvenance(result) {
  const m = result.metadata;
  const fields = [
    ["Semilla", String(m.seed)],
    ["Réplicas", String(m.replications)],
    ["SHA-256 de configuración", m.configSha256],
    ["Commit de origen", m.sourceCommit],
    ["Clasificación", m.dataClassification],
    ["Generado", m.generatedAt]
  ];
  $("#run-provenance").innerHTML = fields.map(([label, value]) =>
    '<div class="provenance-item"><small>' + escapeHtml(label) + '</small><strong>' + escapeHtml(value) + '</strong></div>'
  ).join("");
}

function renderResult(result) {
  state.result = result;
  renderSummary(result);
  renderScenarioCards(result.scenarios);
  renderAnnualTable(result.scenarios);
  renderProvenance(result);
  $("#download-csv").disabled = false;
  $("#download-json").disabled = false;
}

function csvCell(value) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function downloadCsv() {
  if (!state.result) return;
  const meta = state.result.metadata;
  const headers = [
    "model_version", "configuration_version", "data_classification", "source_commit",
    "seed", "replications", "configuration_sha256",
    "scenario_id", "scenario_label", "year", "estimated_population_p50",
    "supply_fill_rate_p05", "supply_shortage_units_p95", "critical_stockout_months_p95",
    "procurement_spend_mxn_p95", "capacity_worst_utilization_p95", "capacity_resource_profiles_with_gap",
    "equipment_availability_p05", "equipment_failures_p95", "workforce_available_fte_p50",
    "workforce_gap_fte_p95", "workforce_utilization_p95", "payroll_spend_mxn_p95",
    "platform_storage_utilization_p95", "platform_write_utilization_p95", "risk_flags"
  ];
  const rows = [headers];
  for (const scenario of state.result.scenarios) {
    for (const year of scenario.years) {
      rows.push([
        meta.modelVersion, meta.configurationVersion, meta.dataClassification, meta.sourceCommit,
        meta.seed, meta.replications, meta.configSha256,
        scenario.id, scenario.label, year.year, year.estimatedPopulationP50,
        year.supply.fillRateP05, year.supply.shortageUnitsP95, year.supply.criticalStockoutMonthsP95,
        year.supply.procurementSpendMxnP95, year.capacity.worstUtilizationP95, year.capacity.resourceProfilesWithGap,
        year.equipment.availabilityP05, year.equipment.failuresP95, year.workforce.availableFteP50,
        year.workforce.gapFteP95, year.workforce.utilizationP95, year.workforce.payrollSpendMxnP95,
        year.platform.storageUtilizationP95, year.platform.writeUtilizationP95,
        year.riskFlags.map(flag => flag.domain + ":" + flag.code + ":" + flag.status).join("|")
      ]);
    }
  }
  downloadFile("medflow-queretaro-scenario-comparison.csv", "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

function downloadJson() {
  if (!state.result) return;
  downloadFile("medflow-queretaro-scenario-manifest.json", JSON.stringify(state.result, null, 2), "application/json;charset=utf-8");
}

async function runScenarios(event) {
  event.preventDefault();
  if (!state.manifest || state.busy) return;
  const workload = currentWorkloadUnits();
  if (workload.scenarios < 1 || workload.units > state.manifest.maxWorkloadUnits) {
    updateWorkloadBudget();
    setFeedback("La combinación supera el límite interactivo. Ajusta la selección antes de ejecutar.", "error");
    return;
  }
  const body = {
    horizonYears: Number($("#horizon-years").value),
    replications: Number($("#replications").value),
    seed: Number($("#seed").value),
    scenarioIds: selectedScenarioIds()
  };
  updateBusy(true);
  setFeedback("Ejecutando el motor estratégico con la configuración seleccionada…");
  try {
    const result = await api("/api/strategic-planning/run", { method: "POST", body });
    result.sourceManifest = state.manifest;
    renderResult(result);
    setFeedback(
      result.scenarios.length + " escenarios ejecutados · " + result.metadata.horizonYears +
      " años · " + result.metadata.replications + " réplicas · resultado " +
      result.metadata.dataClassification + " / NOT_CALIBRATED.",
      "success"
    );
  } catch (error) {
    setFeedback(error.message, "error");
  } finally {
    updateBusy(false);
  }
}

async function initialize() {
  $("#planning-form").addEventListener("submit", runScenarios);
  $("#planning-form").addEventListener("change", updateWorkloadBudget);
  $("#download-csv").addEventListener("click", downloadCsv);
  $("#download-json").addEventListener("click", downloadJson);
  try {
    const manifest = await api("/api/strategic-planning/manifest");
    renderManifest(manifest);
    setFeedback("Motor disponible. Selecciona escenarios para iniciar.");
  } catch (error) {
    setFeedback(error.message, "error");
  }
}

initialize();
