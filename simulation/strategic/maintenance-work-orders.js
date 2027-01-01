import { createHash } from "node:crypto";
import { validateStrategicConfig } from "./engine.js";

export const MAINTENANCE_WORK_ORDER_VERSION = "0.1.0";

function round(value) {
  return Number(value.toFixed(6));
}

function numberAt(distribution, key, fallback = 0) {
  const value = distribution?.[key];
  return Number.isFinite(value) ? value : fallback;
}

function stableId(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 24);
}

export function buildMaintenanceWorkOrderSchedule(configInput, simulationResult, {
  scenarioIds = null
} = {}) {
  const config = validateStrategicConfig(configInput);
  if (!simulationResult || !Array.isArray(simulationResult.scenarios)) {
    throw new TypeError("simulationResult must contain scenario projections");
  }
  const selectedScenarioIds = scenarioIds ?? simulationResult.scenarios.map(scenario => scenario.id);
  if (!Array.isArray(selectedScenarioIds) || selectedScenarioIds.length === 0 ||
      selectedScenarioIds.some(id => typeof id !== "string" || !id.trim()) ||
      new Set(selectedScenarioIds).size !== selectedScenarioIds.length) {
    throw new TypeError("scenarioIds must contain unique non-empty identifiers");
  }
  const scenariosById = new Map(simulationResult.scenarios.map(scenario => [scenario.id, scenario]));
  for (const scenarioId of selectedScenarioIds) {
    if (!scenariosById.has(scenarioId)) throw new RangeError("Unknown simulation scenario: " + scenarioId);
  }
  const assetsByCode = new Map(config.equipmentAssets.map(asset => [asset.code, asset]));
  const rolesByCode = new Map(config.workforce.roles.map(role => [role.code, role]));
  const batches = [];
  const calendar = [];
  const annualSummary = [];

  for (const scenarioId of selectedScenarioIds) {
    const scenario = scenariosById.get(scenarioId);
    const carryoverByTask = new Map();
    for (const year of scenario.years) {
      const roleCapacity = new Map();
      for (const role of config.workforce.roles) {
        const projection = year.workforce.roles.find(item => item.code === role.code);
        const availableFte = Math.max(0, numberAt(projection?.availableFte, "p50"));
        const availableHours = availableFte * (role.annualProductiveHoursPerFte ?? 1450);
        roleCapacity.set(role.code, {
          availableHours,
          remainingHours: availableHours,
          usedHours: 0,
          requiredUnits: 0,
          completedUnits: 0,
          queuedUnits: 0,
          blockedUnits: 0
        });
      }

      const tasks = [];
      for (const projection of year.equipment.assets) {
        const asset = assetsByCode.get(projection.code);
        if (!asset) throw new TypeError("Unknown equipment asset in simulation result: " + projection.code);
        const roleCode = asset.technicianRoleCode ?? config.equipment.defaultTechnicianRoleCode;
        const role = rolesByCode.get(roleCode);
        const capacity = roleCapacity.get(roleCode);
        if (!role || !capacity) throw new TypeError("No technician role declared for equipment asset: " + asset.code);
        const installedUnits = Math.max(0, numberAt(projection.installedUnits, "p50"));
        const failures = Math.max(0, numberAt(projection.failureCount, "p50"));
        const budgetCoverage = Math.max(0, Math.min(1, numberAt(projection.maintenanceBudgetCoverage, "p50", 1)));
        const preventiveSpare = Math.max(0, Math.min(1, numberAt(projection.preventiveSpareAvailability, "p50", 1)));
        const correctiveSpare = Math.max(0, Math.min(1, numberAt(projection.correctiveSpareAvailability, "p50", 1)));
        const frequency = asset.preventiveMaintenanceFrequencyPerYear ?? 4;
        const preventiveMonths = asset.preventiveMaintenanceMonths ?? [3, 6, 9, 12];
        const priority = asset.workOrderPriority ?? asset.maintenancePriority ?? 100;
        const definitions = [
          {
            type: "corrective",
            requiredUnits: failures,
            eligibleUnits: failures * budgetCoverage * correctiveSpare,
            hoursPerOrder: asset.correctiveRepairTechnicianHoursPerFailure ?? 6,
            dueMonths: Array.from({ length: 12 }, (_, index) => index + 1)
          },
          {
            type: "preventive",
            requiredUnits: installedUnits * frequency,
            eligibleUnits: installedUnits * frequency * budgetCoverage * preventiveSpare,
            hoursPerOrder: asset.preventiveMaintenanceTechnicianHoursPerOrder ?? 2,
            dueMonths: [...preventiveMonths]
          }
        ];

        for (const definition of definitions) {
          const key = asset.code + "|" + definition.type;
          const prior = carryoverByTask.get(key) ?? { units: 0, hours: 0 };
          tasks.push({
            scenarioId, year: year.year, asset, role, capacity, key,
            type: definition.type, priority, dueMonths: definition.dueMonths,
            requiredUnits: definition.eligibleUnits + prior.units,
            newRequiredUnits: definition.requiredUnits,
            newEligibleUnits: definition.eligibleUnits,
            priorUnits: prior.units,
            blockedUnits: Math.max(0, definition.requiredUnits - definition.eligibleUnits),
            hoursPerOrder: definition.hoursPerOrder,
            requiredHours: definition.eligibleUnits * definition.hoursPerOrder + prior.hours,
            budgetCoverage,
            spareAvailability: definition.type === "preventive" ? preventiveSpare : correctiveSpare
          });
        }
      }

      tasks.sort((left, right) =>
        left.role.code.localeCompare(right.role.code) ||
        left.priority - right.priority ||
        (left.type === "corrective" ? -1 : 1) ||
        left.asset.code.localeCompare(right.asset.code)
      );

      for (const task of tasks) {
        const state = task.capacity;
        const hoursCompleted = Math.min(task.requiredHours, state.remainingHours);
        const completionRate = task.requiredHours > 0 ? hoursCompleted / task.requiredHours : 1;
        const completedUnits = task.requiredUnits * completionRate;
        const queuedUnits = Math.max(0, task.requiredUnits - completedUnits);
        const queuedHours = Math.max(0, task.requiredHours - hoursCompleted);
        carryoverByTask.set(task.key, { units: queuedUnits, hours: queuedHours });
        state.remainingHours -= hoursCompleted;
        state.usedHours += hoursCompleted;
        state.requiredUnits += task.requiredUnits;
        state.completedUnits += completedUnits;
        state.queuedUnits += queuedUnits;
        state.blockedUnits += task.blockedUnits;
        const batchId = stableId([task.scenarioId, task.year, task.asset.code, task.type].join("|"));

        batches.push({
          workOrderBatchId: batchId,
          scenarioId, year: task.year, workOrderType: task.type,
          equipmentCode: task.asset.code, equipmentLabel: task.asset.label,
          capacityCode: task.asset.capacityCode,
          municipalityCode: task.asset.municipalityCode ?? null,
          municipalityName: task.asset.municipalityName ?? null,
          technicianRoleCode: task.role.code, technicianRoleLabel: task.role.label,
          priority: task.priority,
          preventiveScheduleMonths: task.type === "preventive" ? task.dueMonths.join("|") : "1-12",
          newRequiredWorkOrderEquivalents: round(task.newRequiredUnits),
          newEligibleWorkOrderEquivalents: round(task.newEligibleUnits),
          carryoverWorkOrderEquivalents: round(task.priorUnits),
          blockedByBudgetOrSparesEquivalents: round(task.blockedUnits),
          workOrderEquivalentsToExecute: round(task.requiredUnits),
          completedWorkOrderEquivalents: round(completedUnits),
          queuedWorkOrderEquivalents: round(queuedUnits),
          technicianHoursRequired: round(task.requiredHours),
          technicianHoursCompleted: round(hoursCompleted),
          technicianHoursBacklog: round(queuedHours),
          technicianHoursCapacityForRole: round(state.availableHours),
          technicianUtilizationForRole: state.availableHours > 0 ? round(state.usedHours / state.availableHours) : 0,
          completionRate: round(completionRate),
          maintenanceBudgetCoverage: round(task.budgetCoverage),
          spareAvailability: round(task.spareAvailability),
          evidenceType: "simulation_only_planning_batch"
        });

        for (let index = 0; index < task.dueMonths.length; index++) {
          const month = task.dueMonths[index];
          const monthlyEligible = task.newEligibleUnits / task.dueMonths.length;
          const monthlyCarryover = index === 0 ? task.priorUnits : 0;
          const monthlyPlanned = monthlyEligible + monthlyCarryover;
          const monthlyBlocked = task.blockedUnits / task.dueMonths.length;
          const monthlyHours = monthlyPlanned * task.hoursPerOrder;
          calendar.push({
            workOrderCalendarId: stableId(batchId + "|month|" + month),
            workOrderBatchId: batchId, scenarioId, year: task.year, month,
            dueBasis: task.type === "preventive"
              ? "declared_preventive_maintenance_window"
              : "uniform_expected_corrective_failure_distribution",
            workOrderType: task.type,
            equipmentCode: task.asset.code, equipmentLabel: task.asset.label,
            municipalityCode: task.asset.municipalityCode ?? null,
            municipalityName: task.asset.municipalityName ?? null,
            technicianRoleCode: task.role.code, priority: task.priority,
            requiredWorkOrderEquivalents: round(monthlyPlanned),
            blockedByBudgetOrSparesEquivalents: round(monthlyBlocked),
            completedWorkOrderEquivalents: round(monthlyPlanned * completionRate),
            yearEndQueuedWorkOrderEquivalents: index === task.dueMonths.length - 1 ? round(queuedUnits) : 0,
            technicianHoursRequired: round(monthlyHours),
            technicianHoursCompleted: round(monthlyHours * completionRate),
            completionRate: round(completionRate),
            maintenanceBudgetCoverage: round(task.budgetCoverage),
            spareAvailability: round(task.spareAvailability),
            evidenceType: "simulation_only_planning_batch"
          });
        }
      }

      for (const [roleCode, state] of roleCapacity) {
        if (!tasks.some(task => task.role.code === roleCode)) continue;
        const role = rolesByCode.get(roleCode);
        annualSummary.push({
          scenarioId, year: year.year,
          technicianRoleCode: roleCode, technicianRoleLabel: role.label,
          availableTechnicianHours: round(state.availableHours),
          usedTechnicianHours: round(state.usedHours),
          unusedTechnicianHours: round(Math.max(0, state.availableHours - state.usedHours)),
          requiredWorkOrderEquivalents: round(state.requiredUnits),
          completedWorkOrderEquivalents: round(state.completedUnits),
          queuedWorkOrderEquivalents: round(state.queuedUnits),
          blockedByBudgetOrSparesEquivalents: round(state.blockedUnits),
          technicianUtilization: state.availableHours > 0 ? round(state.usedHours / state.availableHours) : 0
        });
      }
    }
  }

  return {
    metadata: {
      schemaVersion: "medflow.maintenance-work-order-plan.v1",
      plannerVersion: MAINTENANCE_WORK_ORDER_VERSION,
      method: "annual_p50_workforce_capacity_with_monthly_planning_windows",
      dataClassification: config.metadata.dataClassification,
      scenarios: selectedScenarioIds,
      planningHorizonYears: config.horizonYears,
      workOrderUnit: "fractional_asset_equivalent_batch_not_individual_asset_work_order",
      executionAuthority: "none_simulation_only"
    },
    batches, calendar, annualSummary,
    limitations: [
      "Rows are fractional asset-equivalent planning batches, not actual CMMS work orders or maintenance instructions.",
      "Corrective failures are spread uniformly across months because the equipment engine reports annual distributions, not event dates.",
      "Technician capacity uses projected available FTE and synthetic productive hours; shifts, travel, credentialing, leave and individual schedules are not represented.",
      "The technician backlog does not feed back into equipment uptime in this version.",
      "Budget- or spare-blocked equivalents are reported separately from technician queues and do not create requisitions or purchase orders.",
      "No work order is inserted into MEDFLOW operational databases, assigned to an employee, dispatched to a vendor or closed with evidence."
    ]
  };
}

function round(value) {
  return Number(value.toFixed(6));
}
