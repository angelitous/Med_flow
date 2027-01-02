import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  STRATEGIC_SCENARIOS,
  STRATEGIC_SIMULATION_VERSION,
  runStrategicSimulation
} from "../../simulation/strategic/engine.js";
import { buildQueretaroGovernmentConfig } from "../../simulation/strategic/government/queretaro-config.js";

const DEFAULT_SCENARIOS = Object.freeze([
  "baseline",
  "supplier_disruption",
  "combined_stress"
]);
const MAX_HORIZON_YEARS = 10;
const MAX_REPLICATIONS = 20;
const MAX_SCENARIOS = 7;
const MAX_WORKLOAD_UNITS = 250;
const UUID_SAFE_SEED_MAX = 0xffffffff;

function domainError(message, status = 400, code = "INVALID_REQUEST") {
  return Object.assign(new Error(message), { status, code });
}

function response(kind, data, status = 200) {
  return {
    status,
    body: {
      kind,
      version: "1.0.0",
      environment: "SYNTHETIC_ONLY",
      data
    }
  };
}

function assertAllowedKeys(value, allowed) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw domainError("El cuerpo debe ser un objeto JSON.", 400, "INVALID_BODY");
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw domainError("Campo no permitido: " + key, 400, "UNKNOWN_FIELD");
    }
  }
}

function percentile(summary, key) {
  const value = summary?.[key];
  return Number.isFinite(value) ? value : null;
}

function numericSum(values) {
  return values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
}

function summarizeYear(year) {
  const capacity = year.hospitalCapacity.map(resource => ({
    code: resource.code,
    label: resource.label,
    utilizationP95: percentile(resource.utilization, "p95"),
    gapUnitsP95: percentile(resource.gapUnits, "p95"),
    warningUtilization: resource.warningUtilization
  }));
  capacity.sort((left, right) =>
    (right.utilizationP95 ?? -1) - (left.utilizationP95 ?? -1)
  );

  return {
    year: year.year,
    estimatedPopulationP50: percentile(year.estimatedPopulation, "p50"),
    supply: {
      demandUnitsP50: percentile(year.supply.demandUnits, "p50"),
      shortageUnitsP95: percentile(year.supply.shortageUnits, "p95"),
      fillRateP05: percentile(year.supply.fillRate, "p05"),
      criticalStockoutMonthsP95: percentile(year.supply.criticalStockoutMonths, "p95"),
      procurementSpendMxnP95: percentile(year.supply.procurementSpendMxn, "p95"),
      expiredUnitsP95: percentile(year.supply.expiredUnits, "p95"),
      budgetConstrainedOrdersP95: percentile(year.supply.budgetConstrainedOrders, "p95")
    },
    capacity: {
      worstUtilizationP95: capacity[0]?.utilizationP95 ?? null,
      totalGapUnitsP95: numericSum(capacity.map(item => item.gapUnitsP95)),
      hotspots: capacity.slice(0, 8)
    },
    equipment: {
      availabilityP05: percentile(year.equipment.availability, "p05"),
      failuresP95: percentile(year.equipment.failureCount, "p95"),
      correctiveDowntimeDaysP95: percentile(year.equipment.correctiveDowntimeDays, "p95"),
      maintenanceBacklogMxnP95: percentile(year.equipment.maintenanceBacklogMxn, "p95"),
      replacementBacklogUnitsP95: percentile(year.equipment.replacementBacklogUnits, "p95")
    },
    workforce: {
      availableFteP50: percentile(year.workforce.availableFte, "p50"),
      gapFteP95: percentile(year.workforce.gapFte, "p95"),
      utilizationP95: percentile(year.workforce.utilization, "p95"),
      vacancyRateP95: percentile(year.workforce.vacancyRate, "p95"),
      payrollSpendMxnP95: percentile(year.workforce.payrollSpendMxn, "p95"),
      payrollBudgetUtilizationP95: percentile(year.workforce.payrollBudgetUtilization, "p95")
    },
    platform: {
      annualRecordsP50: percentile(year.platform.annualRecords, "p50"),
      cumulativeRecordsP50: percentile(year.platform.cumulativeRecords, "p50"),
      storageUtilizationP95: percentile(year.platform.storageUtilization, "p95"),
      writeUtilizationP95: percentile(year.platform.writeUtilization, "p95"),
      concurrentUtilizationP95: percentile(year.platform.concurrentUtilization, "p95")
    },
    riskFlags: year.riskFlags.map(flag => ({
      domain: flag.domain,
      code: flag.code,
      status: flag.status,
      evidence: flag.evidence
    }))
  };
}

function summarizeScenario(scenario) {
  return {
    id: scenario.id,
    label: scenario.label,
    assumptions: scenario.assumptions,
    firstBreach: scenario.firstBreach,
    years: scenario.years.map(summarizeYear)
  };
}

export async function createStrategicPlanningService({
  sourceCommit = process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided"
} = {}) {
  const templatePath = fileURLToPath(
    new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url)
  );
  const template = JSON.parse(await readFile(templatePath, "utf8"));
  let running = false;

  function manifest() {
    const config = buildQueretaroGovernmentConfig(template, { horizonYears: 5 });
    return response("strategic-planning-manifest", {
      schemaVersion: "medflow.strategic-planning.v1",
      modelName: config.metadata.modelName,
      modelVersion: STRATEGIC_SIMULATION_VERSION,
      configurationVersion: config.metadata.configurationVersion || "unversioned",
      dataClassification: config.metadata.dataClassification,
      baseYear: config.baseYear,
      defaultHorizonYears: 5,
      defaultReplications: 10,
      defaultSeed: 20270102,
      maxHorizonYears: MAX_HORIZON_YEARS,
      maxReplications: MAX_REPLICATIONS,
      maxScenarios: MAX_SCENARIOS,
      maxWorkloadUnits: MAX_WORKLOAD_UNITS,
      planningNodeCount: config.municipalPlanningNodes.length,
      geographicModel: {
        level: "MUNICIPAL_PLANNING_NODE",
        populationReferenceYear: 2025,
        populationReferenceBasis: "residents_in_occupied_private_dwellings",
        populationReferenceNote: "La estimación se refiere a residentes en viviendas particulares ocupadas; no debe presentarse como población total oficial.",
        capacityMethod: "Ratios sintéticos por cada 1,000 residentes y perfiles hipotéticos de nodo; no representan inventarios, camas ni capacidades verificadas de hospitales reales.",
        municipalities: config.municipalPlanningNodes.map(node => ({
          code: node.code,
          name: node.name,
          population2025Estimate: node.population2025Estimate,
          populationEstimateType: node.population2025EstimateType,
          populationSourceId: node.population2025EstimateSourceId,
          syntheticCapacityProfile: node.syntheticProfileLabel
        }))
      },
      supplyProfileCount: config.supplies.length,
      capacityProfileCount: config.hospitalCapacity.length,
      equipmentProfileCount: config.equipmentAssets.length,
      workforceRoleProfileCount: config.workforce.roles.length,
      scenarioCatalogue: STRATEGIC_SCENARIOS.map(scenario => ({
        id: scenario.id,
        label: scenario.label,
        assumptions: scenario.assumptions
      })),
      defaultScenarioIds: [...DEFAULT_SCENARIOS],
      boundaries: [
        "Public-source population references are distinguished from synthetic capacity, supply, workforce, equipment, supplier, budget and future-demand assumptions.",
        "The output is an exploratory planning sensitivity analysis, not an empirical forecast or current hospital inventory.",
        "The service does not read or write patient records, the institutional clinical Core, procurement systems or external hospital systems.",
        "No purchase, stock transfer, staffing action, maintenance instruction or clinical decision is executed.",
        "A run exists only in the local request/response and browser session; it is not persisted as an institutional record."
      ]
    });
  }

  function run(body = {}) {
    assertAllowedKeys(body, ["seed", "horizonYears", "replications", "scenarioIds"]);
    const seed = body.seed === undefined ? 20270102 : body.seed;
    const horizonYears = body.horizonYears === undefined ? 5 : body.horizonYears;
    const replications = body.replications === undefined ? 10 : body.replications;
    const scenarioIds = body.scenarioIds === undefined ? [...DEFAULT_SCENARIOS] : body.scenarioIds;

    if (!Number.isSafeInteger(seed) || seed < 0 || seed > UUID_SAFE_SEED_MAX) {
      throw domainError("La semilla debe ser un entero sin signo de 32 bits.", 400, "INVALID_SEED");
    }
    if (!Number.isInteger(horizonYears) || horizonYears < 1 || horizonYears > MAX_HORIZON_YEARS) {
      throw domainError("El horizonte interactivo debe estar entre 1 y " + MAX_HORIZON_YEARS + " años.", 400, "INVALID_HORIZON");
    }
    if (!Number.isInteger(replications) || replications < 1 || replications > MAX_REPLICATIONS) {
      throw domainError("Las réplicas deben estar entre 1 y " + MAX_REPLICATIONS + ".", 400, "INVALID_REPLICATIONS");
    }
    if (!Array.isArray(scenarioIds) || scenarioIds.length < 1 || scenarioIds.length > MAX_SCENARIOS) {
      throw domainError("Selecciona entre 1 y " + MAX_SCENARIOS + " escenarios.", 400, "INVALID_SCENARIO_COUNT");
    }
    const knownScenarios = new Set(STRATEGIC_SCENARIOS.map(scenario => scenario.id));
    if (scenarioIds.some(id => typeof id !== "string" || !knownScenarios.has(id))) {
      throw domainError("La selección incluye un escenario no registrado.", 400, "UNKNOWN_SCENARIO");
    }
    if (new Set(scenarioIds).size !== scenarioIds.length) {
      throw domainError("No se permiten escenarios duplicados.", 400, "DUPLICATE_SCENARIO");
    }

    const workloadUnits = horizonYears * replications * scenarioIds.length;
    if (workloadUnits > MAX_WORKLOAD_UNITS) {
      throw domainError(
        "La combinación excede el presupuesto interactivo. Reduce horizonte, réplicas o escenarios.",
        400,
        "RUN_BUDGET_EXCEEDED"
      );
    }
    if (running) {
      throw domainError("Ya existe una simulación en ejecución en esta instancia DEMO.", 409, "SIMULATION_BUSY");
    }

    running = true;
    try {
      const config = buildQueretaroGovernmentConfig(template, { horizonYears });
      const result = runStrategicSimulation(config, {
        seed,
        replications,
        scenarioIds,
        generatedAt: new Date().toISOString(),
        sourceCommit
      });
      return response("strategic-planning-run", {
        metadata: result.metadata,
        workloadUnits,
        scenarios: result.scenarios.map(summarizeScenario),
        limitations: result.limitations,
        interpretation: {
          status: "SYNTHETIC_SCENARIO_ONLY",
          calibration: "NOT_CALIBRATED",
          forecastClaim: false,
          institutionalValidation: "NOT_ASSESSED"
        }
      }, 200);
    } finally {
      running = false;
    }
  }

  function handle(method, pathname, body) {
    if (method === "GET" && pathname === "/api/strategic-planning/manifest") {
      return manifest();
    }
    if (method === "POST" && pathname === "/api/strategic-planning/run") {
      return run(body);
    }
    return {
      status: 404,
      body: { error: { code: "NOT_FOUND", message: "Ruta de planeación estratégica no encontrada." } }
    };
  }

  return { handle };
}
