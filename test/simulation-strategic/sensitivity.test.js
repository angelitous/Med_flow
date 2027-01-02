import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runStrategicSensitivityAnalysis } from "../../simulation/strategic/sensitivity.js";
import { buildQueretaroGovernmentConfig } from "../../simulation/strategic/government/queretaro-config.js";
import { getMunicipalPopulationEIC2025 } from "../../simulation/strategic/government/queretaro-reference.js";

const execFileAsync = promisify(execFile);
const fixtureUrl = new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url);
const fixture = JSON.parse(await readFile(fixtureUrl, "utf8"));
const runnerPath = fileURLToPath(new URL("../../simulation/strategic/government/run-queretaro-sensitivity.js", import.meta.url));

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

test("one-factor-at-a-time sensitivity is deterministic and does not mutate its input", () => {
  const config = structuredClone(fixture);
  config.horizonYears = 5;
  const original = structuredClone(config);
  const options = {
    seed: 44,
    replications: 2,
    scenarioIds: ["baseline"],
    checkpointsYears: [5],
    sourceCommit: "synthetic-test-commit"
  };
  const first = runStrategicSensitivityAnalysis(config, options);
  const second = runStrategicSensitivityAnalysis(config, options);

  assert.deepEqual(first, second);
  assert.deepEqual(config, original);
  assert.equal(first.metadata.method, "one_factor_at_a_time");
  assert.equal(first.metadata.dataClassification, "synthetic_only");
  assert.equal(first.metadata.factorCount, 32);
  assert.equal(first.metadata.metricCount, 32);
  assert.equal(first.scenarios.length, 1);
  assert.equal(first.scenarios[0].factors.length, 32);
  assert.equal(first.scenarios[0].factors[0].checkpoints[0].year, 2031);
  assert.equal(first.scenarios[0].rankings.length, 32);
  assert.ok(first.scenarios[0].factors.every(factor =>
    factor.lowConfigSha256.length === 64 && factor.highConfigSha256.length === 64
  ));
});

test("sensitivity catalog includes public-policy, fiscal, supply and digital drivers", () => {
  const config = structuredClone(fixture);
  config.horizonYears = 5;
  const result = runStrategicSensitivityAnalysis(config, {
    seed: 5,
    replications: 1,
    scenarioIds: ["baseline"],
    checkpointsYears: [5]
  });
  const ids = result.scenarios[0].factors.map(factor => factor.id);
  for (const id of [
    "population_growth_rate",
    "aging_demand_growth_rate",
    "epidemiological_demand_growth_rate",
    "policy_demand_adjustment_rate",
    "procurement_budget_growth_rate",
    "price_inflation_rate",
    "initial_procurement_budget",
    "supplier_reliability",
    "supplier_lead_time_months",
    "demand_volatility",
    "physical_capacity_growth_rate",
    "digital_record_growth_rate",
    "peak_write_demand_growth_rate",
    "annual_payroll_budget_growth_rate",
    "annual_wage_inflation_rate",
    "initial_payroll_budget",
    "annual_staff_attrition_rate",
    "monthly_staff_absence_rate",
    "annual_hiring_capacity_fte",
    "annual_maintenance_budget_growth_rate",
    "annual_capital_replacement_budget_growth_rate",
    "initial_maintenance_budget",
    "initial_capital_replacement_budget",
    "mean_equipment_failure_rate",
    "mean_equipment_repair_time_days",
    "preventive_maintenance_days_per_unit_year",
    "annual_equipment_replacement_rate",
    "mean_equipment_useful_life_years",
    "maintenance_spare_supplier_reliability",
    "maintenance_spare_initial_stock_units",
    "maintenance_spare_lead_time_months",
    "maintenance_spare_repair_demand"
  ]) {
    assert.ok(ids.includes(id), "missing sensitivity factor: " + id);
  }
  const supplier = result.scenarios[0].factors.find(factor => factor.id === "supplier_reliability");
  assert.ok(supplier.lowValue < supplier.baseValue);
  assert.ok(supplier.highValue > supplier.baseValue);
  const hiring = result.scenarios[0].factors.find(factor => factor.id === "annual_hiring_capacity_fte");
  assert.ok(hiring.lowValue < hiring.baseValue);
  assert.ok(hiring.highValue > hiring.baseValue);
  const payroll = result.scenarios[0].factors.find(factor => factor.id === "initial_payroll_budget");
  assert.ok(payroll.lowValue < payroll.baseValue);
  assert.ok(payroll.highValue > payroll.baseValue);
  const maintenance = result.scenarios[0].factors.find(factor => factor.id === "initial_maintenance_budget");
  assert.ok(maintenance.lowValue < maintenance.baseValue);
  assert.ok(maintenance.highValue > maintenance.baseValue);
  const repairTime = result.scenarios[0].factors.find(factor => factor.id === "mean_equipment_repair_time_days");
  assert.ok(repairTime.lowValue < repairTime.baseValue);
  assert.ok(repairTime.highValue > repairTime.baseValue);
  const spareStock = result.scenarios[0].factors.find(factor => factor.id === "maintenance_spare_initial_stock_units");
  assert.ok(spareStock.lowValue < spareStock.baseValue);
  assert.ok(spareStock.highValue > spareStock.baseValue);
  const spareReliability = result.scenarios[0].factors.find(factor => factor.id === "maintenance_spare_supplier_reliability");
  assert.ok(spareReliability.lowValue < spareReliability.baseValue);
  assert.ok(spareReliability.highValue > spareReliability.baseValue);
});

test("sensitivity rejects invalid checkpoint offsets and duplicate scenario identifiers", () => {
  const config = structuredClone(fixture);
  config.horizonYears = 5;
  assert.throws(() => runStrategicSensitivityAnalysis(config, {
    scenarioIds: ["baseline"],
    checkpointsYears: [6]
  }), /checkpointsYears/);
  assert.throws(() => runStrategicSensitivityAnalysis(config, {
    scenarioIds: ["baseline"],
    checkpointsYears: 5
  }), /must be an array/);
  assert.throws(() => runStrategicSensitivityAnalysis(config, {
    scenarioIds: ["baseline", "baseline"],
    checkpointsYears: [5]
  }), /duplicates/);
});

test("Querétaro sensitivity runner writes a provenance manifest and a flattened tornado table", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "medflow-queretaro-sensitivity-"));
  try {
    const template = structuredClone(fixture);
    const config = buildQueretaroGovernmentConfig(template, { horizonYears: 5 });
    assert.equal(config.municipalPlanningNodes.length, getMunicipalPopulationEIC2025().length);

    await execFileAsync(process.execPath, [
      runnerPath,
      "--seed=707",
      "--replications=1",
      "--years=5",
      "--scenarios=baseline",
      "--checkpoints=5",
      "--out=" + outputDir
    ], { timeout: 60000 });

    const [jsonText, csvText, manifestText] = await Promise.all([
      readFile(join(outputDir, "sensitivity-analysis.json"), "utf8"),
      readFile(join(outputDir, "sensitivity-tornado.csv"), "utf8"),
      readFile(join(outputDir, "reproduction-manifest.json"), "utf8")
    ]);
    const result = JSON.parse(jsonText);
    const manifest = JSON.parse(manifestText);
    assert.equal(result.metadata.method, "one_factor_at_a_time");
    assert.equal(result.metadata.dataClassification, "public_data_seeded_synthetic");
    assert.equal(result.scenarios.length, 1);
    assert.equal(result.scenarios[0].factors.length, 32);
    assert.equal(result.scenarios[0].factors[0].checkpoints[0].year, 2029);
    assert.equal(manifest.evidenceBoundary.institutionalValidation, "not_assessed");
    assert.equal(manifest.evidenceBoundary.institutionalWritebackAllowed, false);
    assert.equal(manifest.evidenceBoundary.clinicalCoreWritebackAllowed, false);
    assert.equal(manifest.outputSha256["sensitivity-analysis.json"], sha256(jsonText));
    assert.equal(manifest.outputSha256["sensitivity-tornado.csv"], sha256(csvText));
    assert.equal(csvText.trim().split(/\r?\n/).length, 32 * 32 + 1);
    assert.match(csvText.split(/\r?\n/)[0], /scenario,years_from_base,year,factor_id/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
