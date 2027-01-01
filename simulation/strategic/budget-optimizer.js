import { createHash } from "node:crypto";
import { STRATEGIC_SCENARIOS, runStrategicSimulation, validateStrategicConfig } from "./engine.js";

const DEFAULT_SCENARIOS = Object.freeze(["supplier_disruption", "combined_stress"]);
const DEFAULT_CHECKPOINT_OFFSETS = Object.freeze([5, 10, 15, 20]);
const WEIGHTS = Object.freeze({
  availabilityShortfall: 0.30,
  preventiveSpareShortfall: 0.15,
  correctiveSpareShortfall: 0.20,
  maintenanceBacklogRatio: 0.15,
  replacementBacklogRatio: 0.10,
  correctiveDowntimeRatio: 0.10
});

function finiteNumber(value, path, { min = 0, max = Number.POSITIVE_INFINITY, exclusiveMin = false } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) ||
      (exclusiveMin ? value <= min : value < min) || value > max) {
    throw new TypeError(path + " must be a finite number in the permitted range");
  }
}

function unique(values, path) {
  if (!Array.isArray(values) || values.length === 0 || new Set(values).size !== values.length) {
    throw new TypeError(path + " must be a non-empty array with unique values");
  }
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function round(value, digits = 6) {
  return Number(value.toFixed(digits));
}

function clampUnit(value) {
  if (!Number.isFinite(value)) return 1;
  return Math.max(0, Math.min(1, value));
}

function ratio(numerator, denominator) {
  if (!Number.isFinite(numerator) || numerator <= 0) return 0;
  if (!Number.isFinite(denominator) || denominator <= 0) return 1;
  return clampUnit(numerator / denominator);
}

function defaultCheckpoints(horizonYears) {
  return [...new Set(DEFAULT_CHECKPOINT_OFFSETS.map(offset => Math.min(offset, horizonYears)))]
    .sort((a, b) => a - b);
}

function buildAllocations(incrementalAnnualBudgetMxn, allocationStep) {
  const divisions = Math.round(1 / allocationStep);
  const totalCents = Math.round(incrementalAnnualBudgetMxn * 100);
  const allocations = [];
  let index = 0;
  for (let maintenanceUnits = 0; maintenanceUnits <= divisions; maintenanceUnits++) {
    for (let capitalUnits = 0; capitalUnits <= divisions - maintenanceUnits; capitalUnits++) {
      const spareUnits = divisions - maintenanceUnits - capitalUnits;
      const maintenanceCents = Math.round(totalCents * maintenanceUnits / divisions);
      const capitalCents = Math.round(totalCents * capitalUnits / divisions);
      const spareCents = totalCents - maintenanceCents - capitalCents;
      allocations.push({
        id: "allocation-" + String(++index).padStart(2, "0"),
        maintenanceShare: maintenanceUnits / divisions,
        capitalShare: capitalUnits / divisions,
        spareProcurementShare: spareUnits / divisions,
        maintenanceIncrementMxn: maintenanceCents / 100,
        capitalReplacementIncrementMxn: capitalCents / 100,
        maintenanceSpareProcurementIncrementMxn: spareCents / 100
      });
    }
  }
  return allocations;
}

function evaluateCheckpoint(scenario, year) {
  const equipment = year.equipment;
  const metrics = {
    availabilityShortfall: clampUnit(1 - clampUnit(equipment.availability.p05)),
    preventiveSpareShortfall: clampUnit(1 - clampUnit(equipment.preventiveSpareAvailability.p05)),
    correctiveSpareShortfall: clampUnit(1 - clampUnit(equipment.correctiveSpareAvailability.p05)),
    maintenanceBacklogRatio: ratio(equipment.maintenanceBacklogMxn.p95, equipment.maintenanceRequiredMxn.p95),
    replacementBacklogRatio: ratio(equipment.replacementBacklogUnits.p95, equipment.installedUnits.p50),
    correctiveDowntimeRatio: ratio(
      equipment.correctiveDowntimeDays.p95,
      equipment.installedUnits.p50 * 365
    )
  };
  const score = Object.entries(WEIGHTS).reduce(
    (sum, [key, weight]) => sum + metrics[key] * weight,
    0
  );
  return {
    scenarioId: scenario.id,
    year: year.year,
    score: round(score),
    metrics: Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, round(value)])),
    budgetMetrics: {
      generalBudgetAvailableMxnP50: year.supply.generalBudgetAvailableMxn.p50,
      sparePartsBudgetAvailableMxnP50: year.supply.sparePartsBudgetAvailableMxn.p50,
      generalProcurementSpendMxnP95: year.supply.generalProcurementSpendMxn.p95,
      sparePartsProcurementSpendMxnP95: year.supply.sparePartsProcurementSpendMxn.p95,
      generalBudgetUtilizationP95: year.supply.generalBudgetUtilization.p95,
      sparePartsBudgetUtilizationP95: year.supply.sparePartsBudgetUtilization.p95,
      maintenanceBudgetUtilizationP95: equipment.maintenanceBudgetUtilization.p95,
      capitalBudgetUtilizationP95: equipment.capitalBudgetUtilization.p95
    },
    riskFlags: year.riskFlags.map(flag => ({
      domain: flag.domain, code: flag.code, status: flag.status
    }))
  };
}

export function runStrategicBudgetAllocationOptimization(configInput, {
  incrementalAnnualBudgetMxn,
  allocationStep = 0.25,
  seed = 20270101,
  replications = 3,
  scenarioIds = DEFAULT_SCENARIOS,
  checkpointYearOffsets = null
} = {}) {
  const config = validateStrategicConfig(configInput);
  finiteNumber(incrementalAnnualBudgetMxn, "incrementalAnnualBudgetMxn", {
    min: 0, max: 1e15, exclusiveMin: true
  });
  finiteNumber(allocationStep, "allocationStep", { min: 0, max: 1 });
  const divisions = Math.round(1 / allocationStep);
  if (allocationStep <= 0 || divisions < 1 || divisions > 10 ||
      Math.abs(divisions * allocationStep - 1) > 1e-8) {
    throw new RangeError("allocationStep must be a reciprocal integer from 1/1 through 1/10");
  }
  unique(scenarioIds, "scenarioIds");
  const knownScenarios = new Set(STRATEGIC_SCENARIOS.map(item => item.id));
  for (const id of scenarioIds) {
    if (!knownScenarios.has(id)) throw new TypeError("Unknown strategic scenario: " + id);
  }
  const checkpoints = checkpointYearOffsets === null
    ? defaultCheckpoints(config.horizonYears)
    : checkpointYearOffsets;
  unique(checkpoints, "checkpointYearOffsets");
  for (const offset of checkpoints) {
    if (!Number.isInteger(offset) || offset < 1 || offset > config.horizonYears) {
      throw new RangeError("checkpointYearOffsets must contain integers within the configured horizon");
    }
  }

  const orderedCheckpoints = [...checkpoints].sort((a, b) => a - b);
  const allocations = buildAllocations(incrementalAnnualBudgetMxn, allocationStep);
  const startingConfigSha256 = sha256(JSON.stringify(config));
  const baselineSpareEarmark = config.economy.annualMaintenanceSpareProcurementBudgetMxn ?? 0;
  const evaluated = allocations.map(allocation => {
    const candidateConfig = structuredClone(config);
    candidateConfig.equipment.annualMaintenanceBudgetMxn += allocation.maintenanceIncrementMxn;
    candidateConfig.equipment.annualCapitalReplacementBudgetMxn += allocation.capitalReplacementIncrementMxn;
    candidateConfig.economy.annualProcurementBudgetMxn +=
      allocation.maintenanceSpareProcurementIncrementMxn;
    if (allocation.maintenanceSpareProcurementIncrementMxn > 0 ||
        config.economy.annualMaintenanceSpareProcurementBudgetMxn !== undefined) {
      candidateConfig.economy.annualMaintenanceSpareProcurementBudgetMxn =
        baselineSpareEarmark + allocation.maintenanceSpareProcurementIncrementMxn;
    }

    validateStrategicConfig(candidateConfig);
    const simulation = runStrategicSimulation(candidateConfig, { seed, replications, scenarioIds });
    const evaluations = [];
    for (const scenario of simulation.scenarios) {
      for (const offset of orderedCheckpoints) {
        evaluations.push(evaluateCheckpoint(scenario, scenario.years[offset - 1]));
      }
    }
    const scores = evaluations.map(item => item.score);
    const worstCaseScore = Math.max(...scores);
    const meanScore = scores.reduce((sum, score) => sum + score, 0) / scores.length;
    const totalAllocation = allocation.maintenanceIncrementMxn +
      allocation.capitalReplacementIncrementMxn +
      allocation.maintenanceSpareProcurementIncrementMxn;
    if (Math.abs(totalAllocation - incrementalAnnualBudgetMxn) > 0.01) {
      throw new Error("Budget allocation failed conservation check for " + allocation.id);
    }
    return {
      ...allocation,
      totalIncrementMxn: round(totalAllocation, 2),
      worstCaseScore: round(worstCaseScore),
      meanScore: round(meanScore),
      candidateConfigSha256: simulation.metadata.configSha256,
      budgetsAfterAllocation: {
        annualMaintenanceBudgetMxn: candidateConfig.equipment.annualMaintenanceBudgetMxn,
        annualCapitalReplacementBudgetMxn: candidateConfig.equipment.annualCapitalReplacementBudgetMxn,
        annualProcurementBudgetMxn: candidateConfig.economy.annualProcurementBudgetMxn,
        annualMaintenanceSpareProcurementBudgetMxn:
          candidateConfig.economy.annualMaintenanceSpareProcurementBudgetMxn ?? null,
        annualPayrollBudgetMxn: candidateConfig.workforce.annualPayrollBudgetMxn
      },
      evaluations
    };
  });

  evaluated.sort((a, b) =>
    a.worstCaseScore - b.worstCaseScore ||
    a.meanScore - b.meanScore ||
    a.id.localeCompare(b.id)
  );
  const ranking = evaluated.map((candidate, index) => ({ rank: index + 1, ...candidate }));
  return {
    metadata: {
      optimizerVersion: "0.1.0",
      modelVersion: "strategic-supply-capacity-0.5.0",
      configurationVersion: config.metadata.configurationVersion ?? "unversioned",
      dataClassification: config.metadata.dataClassification,
      baseYear: config.baseYear,
      horizonYears: config.horizonYears,
      seed,
      replications,
      scenarioIds: [...scenarioIds],
      checkpointYearOffsets: orderedCheckpoints,
      incrementalAnnualBudgetMxn: round(incrementalAnnualBudgetMxn, 2),
      allocationStep,
      candidateCount: ranking.length,
      startingConfigSha256,
      scoringWeights: WEIGHTS,
      selectionRule: "minimize worst-case weighted stress score, then mean score, then stable candidate id"
    },
    selectedCandidate: ranking[0],
    ranking,
    limitations: [
      "This is a finite discrete grid search, not a global optimum or an official budget recommendation.",
      "Querétaro capacities, equipment, supplies, workforce and budget profiles remain public-data-seeded synthetic assumptions.",
      "A maintenance-spare increment raises total procurement budget and its ring-fenced sub-envelope by the same amount, leaving the general procurement pool unchanged.",
      "The score is a transparent weighted stress index over selected metrics and checkpoints, not a monetary utility function or a clinically validated loss function.",
      "The optimizer does not alter payroll, staffing contracts, clinical rules, supply inventory directly, operational databases, purchases or maintenance dispatch."
    ]
  };
}
