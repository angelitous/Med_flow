import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runStrategicSimulation } from "../../simulation/strategic/engine.js";
import { buildMaintenanceWorkOrderSchedule } from "../../simulation/strategic/maintenance-work-orders.js";

const fixtureUrl = new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url);
const fixture = JSON.parse(await readFile(fixtureUrl, "utf8"));

test("maintenance planner deterministically creates preventive and corrective batches and monthly windows", () => {
  const config = structuredClone(fixture);
  config.horizonYears = 2;
  const result = runStrategicSimulation(config, { seed: 411, replications: 5, scenarioIds: ["baseline"] });
  const first = buildMaintenanceWorkOrderSchedule(config, result);
  const second = buildMaintenanceWorkOrderSchedule(config, result);
  assert.deepEqual(first, second);
  assert.equal(first.metadata.executionAuthority, "none_simulation_only");
  assert.equal(first.batches.length, config.equipmentAssets.length * 2 * config.horizonYears);
  assert.equal(first.calendar.filter(row => row.workOrderType === "preventive").length,
    config.equipmentAssets.reduce((sum, asset) => sum + asset.preventiveMaintenanceFrequencyPerYear * config.horizonYears, 0));
  assert.equal(first.calendar.filter(row => row.workOrderType === "corrective").length,
    config.equipmentAssets.length * 12 * config.horizonYears);
  assert.ok(first.batches.every(row => row.workOrderBatchId.length === 24));
  assert.ok(first.calendar.every(row => row.month >= 1 && row.month <= 12));
});

test("maintenance planner carries technician-constrained work into later planning years", () => {
  const config = structuredClone(fixture);
  config.horizonYears = 2;
  const technician = config.workforce.roles.find(role => role.code === "biomedical-maintenance-technicians");
  technician.baselineFilledFte = 0;
  technician.baselineDemandFte = 1;
  technician.annualHiringCapacityFte = 0;
  technician.annualAttritionRate = 0;
  technician.annualAttritionStdDev = 0;
  technician.monthlyAbsenceRate = 0;
  technician.monthlyAbsenceStdDev = 0;
  const result = runStrategicSimulation(config, { seed: 29, replications: 2, scenarioIds: ["baseline"] });
  const plan = buildMaintenanceWorkOrderSchedule(config, result);
  assert.ok(plan.batches.some(row => row.queuedWorkOrderEquivalents > 0));
  assert.ok(plan.batches.some(row => row.year === config.baseYear + 1 && row.carryoverWorkOrderEquivalents > 0));
});
