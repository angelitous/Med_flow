import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runStrategicSimulation } from "../../simulation/strategic/engine.js";
import { buildQueretaroGovernmentConfig } from "../../simulation/strategic/government/queretaro-config.js";
import { projectQueretaroMunicipalPopulation } from "../../simulation/strategic/government/municipal-demography.js";
import {
  allocateMunicipalPopulation2025,
  GOVERNMENT_SIMULATION_SOURCES,
  QUERETARO_MUNICIPALITIES,
  QUERETARO_STATE_REFERENCE
} from "../../simulation/strategic/government/queretaro-reference.js";

const execFileAsync = promisify(execFile);
const templateUrl = new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url);
const template = JSON.parse(await readFile(templateUrl, "utf8"));
const runnerPath = fileURLToPath(new URL("../../simulation/strategic/government/run-queretaro-lab.js", import.meta.url));

test("public municipal reference contains all 18 INEGI municipal keys and reconciles to the 2020 state total", () => {
  assert.equal(QUERETARO_MUNICIPALITIES.length, 18);
  assert.equal(new Set(QUERETARO_MUNICIPALITIES.map(item => item.code)).size, 18);
  assert.equal(
    QUERETARO_MUNICIPALITIES.reduce((sum, item) => sum + item.population2020, 0),
    QUERETARO_STATE_REFERENCE.censusPopulation
  );
  assert.equal(GOVERNMENT_SIMULATION_SOURCES.some(source => source.id === "INEGI_CPV_2020_QRO"), true);
});

test("2025 municipal allocations reconcile exactly but remain explicitly derived estimates", () => {
  const municipalities = allocateMunicipalPopulation2025();
  assert.equal(municipalities.length, 18);
  assert.equal(
    municipalities.reduce((sum, item) => sum + item.population2025Estimate, 0),
    QUERETARO_STATE_REFERENCE.latestStatePopulationReference
  );
  assert.ok(municipalities.every(item =>
    item.population2025EstimateType === "derived_estimate_not_official_municipal_count"
  ));
});

test("government config builds 18 synthetic nodes, bounded supply resources and source-mixed classification", () => {
  const config = buildQueretaroGovernmentConfig(template, { horizonYears: 3 });
  assert.equal(config.metadata.dataClassification, "public_data_seeded_synthetic");
  assert.equal(config.municipalPlanningNodes.length, 18);
  assert.equal(config.hospitalCapacity.length, 72);
  assert.equal(config.supplies.length, 126);
  assert.equal(new Set(config.hospitalCapacity.map(item => item.code)).size, 72);
  assert.equal(new Set(config.supplies.map(item => item.code)).size, 126);
  assert.ok(config.hospitalCapacity.every(item => item.evidenceType === "synthetic_assumption_not_observed_capacity"));
  assert.ok(config.metadata.syntheticAssumptions.budgetScaling.includes("not a published"));
});

test("municipal population sensitivity scenarios retain source and assumption distinctions", () => {
  const scenarios = projectQueretaroMunicipalPopulation({ baseYear: 2025, horizonYears: 3 });
  assert.deepEqual(
    scenarios.map(scenario => scenario.id),
    ["historical_trend_continuation", "uniform_moderate_growth", "spatial_concentration_stress"]
  );
  assert.equal(scenarios[0].years[0].municipalities.length, 18);
  assert.equal(scenarios[0].years[0].municipalities[0].population, allocateMunicipalPopulation2025()[0].population2025Estimate);
  assert.match(scenarios[0].description, /not an official projection/);
});

test("the government configuration runs through the existing strategic engine without changing operational workflows", () => {
  const config = buildQueretaroGovernmentConfig(template, { horizonYears: 2 });
  const result = runStrategicSimulation(config, {
    seed: 20270101,
    replications: 2,
    scenarioIds: ["baseline", "combined_stress"]
  });
  assert.equal(result.metadata.dataClassification, "public_data_seeded_synthetic");
  assert.equal(result.scenarios.length, 2);
  assert.equal(result.scenarios[0].years.length, 2);
  assert.equal(result.scenarios[0].years[0].hospitalCapacity.length, 72);
  assert.notEqual(result.scenarios[0].firstBreach, undefined);
});

test("government lab CLI emits an auditable bundle without asserting institutional validation", async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "medflow-government-queretaro-"));
  try {
    await execFileAsync(process.execPath, [
      runnerPath,
      "--seed=707",
      "--replications=2",
      "--years=2",
      "--scenarios=baseline,combined_stress",
      "--out=" + outputDir
    ], { timeout: 60000 });
    const [projectionText, manifestText, csv, capacityCsv, populationCsv, sourceText] = await Promise.all([
      readFile(join(outputDir, "projection.json"), "utf8"),
      readFile(join(outputDir, "reproduction-manifest.json"), "utf8"),
      readFile(join(outputDir, "annual-metrics.csv"), "utf8"),
      readFile(join(outputDir, "municipal-capacity.csv"), "utf8"),
      readFile(join(outputDir, "municipal-population.csv"), "utf8"),
      readFile(join(outputDir, "source-register.json"), "utf8")
    ]);
    const projection = JSON.parse(projectionText);
    const manifest = JSON.parse(manifestText);
    assert.equal(projection.metadata.outputClassification, "public_data_seeded_synthetic_scenario_not_an_official_forecast");
    assert.equal(projection.municipalPlanningNodes.length, 18);
    assert.equal(manifest.evidenceBoundary.institutionalValidation, "not_assessed");
    assert.equal(manifest.evidenceBoundary.siteCalibration, "not_performed");
    assert.equal(manifest.municipalReference.municipal2025PopulationType, "derived_estimate_not_official_municipal_count");
    assert.equal(Object.keys(manifest.outputSha256).length, 6);
    assert.equal(csv.trim().split(/\r?\n/).length, 5);
    assert.equal(capacityCsv.trim().split(/\r?\n/).length, 2 * 2 * 72 + 1);
    assert.equal(populationCsv.trim().split(/\r?\n/).length, 3 * 2 * 18 + 1);
    assert.equal(JSON.parse(sourceText).length, GOVERNMENT_SIMULATION_SOURCES.length);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
