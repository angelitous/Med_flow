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
  getMunicipalPopulationEIC2025,
  GOVERNMENT_SIMULATION_SOURCES,
  QUERETARO_MUNICIPALITIES,
  QUERETARO_STATE_REFERENCE
} from "../../simulation/strategic/government/queretaro-reference.js";

const execFileAsync = promisify(execFile);
const templateUrl = new URL("../../simulation/strategic/fixtures/synthetic-hospital.json", import.meta.url);
const template = JSON.parse(await readFile(templateUrl, "utf8"));
const runnerPath = fileURLToPath(new URL("../../simulation/strategic/government/run-queretaro-lab.js", import.meta.url));

test("public municipal reference contains all 18 INEGI municipal keys and reconciles to the 2020 census total", () => {
  assert.equal(QUERETARO_MUNICIPALITIES.length, 18);
  assert.equal(new Set(QUERETARO_MUNICIPALITIES.map(item => item.code)).size, 18);
  assert.equal(
    QUERETARO_MUNICIPALITIES.reduce((sum, item) => sum + item.population2020, 0),
    QUERETARO_STATE_REFERENCE.censusPopulation
  );
  assert.equal(GOVERNMENT_SIMULATION_SOURCES.some(source => source.id === "INEGI_CPV_2020_QRO"), true);
});

test("EIC 2025 municipal estimates reconcile to the private-dwelling state universe", () => {
  const municipalities = getMunicipalPopulationEIC2025();
  assert.equal(municipalities.length, 18);
  assert.equal(
    municipalities.reduce((sum, item) => sum + item.population2025Estimate, 0),
    QUERETARO_STATE_REFERENCE.eic2025PopulationPrivateDwellings
  );
  assert.equal(
    QUERETARO_STATE_REFERENCE.eic2025PopulationPrivateDwellings +
      QUERETARO_STATE_REFERENCE.eic2025PopulationCollectiveDwellings,
    QUERETARO_STATE_REFERENCE.latestStatePopulationReference
  );
  assert.ok(municipalities.every(item =>
    item.population2025EstimateType === "official_eic2025_estimate_private_dwellings"
  ));
  assert.equal(municipalities.find(item => item.code === "22011").population2025Estimate, 327130);
  assert.ok(municipalities.every(item => item.surfaceKm2 > 0 && item.populationDensity2025PerKm2 > 0));
  assert.equal(municipalities.find(item => item.code === "22001").surfaceKm2, 713.3);
  assert.equal(municipalities.find(item => item.code === "22014").economicRegion, "Centro");
  assert.equal(municipalities.find(item => item.code === "22001").surfaceAreaSourceId, "INEGI_MUNICIPAL_SURFACE_2025_QRO");
  assert.equal(municipalities.find(item => item.code === "22001").economicRegionSourceId, "QRO_ECONOMIC_REGIONS_LEGISLATIVE_2026");
  assert.ok(GOVERNMENT_SIMULATION_SOURCES.some(source => source.id === "INEGI_MUNICIPAL_SURFACE_2025_QRO"));
  assert.ok(GOVERNMENT_SIMULATION_SOURCES.some(source => source.id === "QRO_ECONOMIC_REGIONS_LEGISLATIVE_2026"));
  assert.deepEqual(
    Object.fromEntries([...new Set(municipalities.map(item => item.economicRegion))]
      .sort()
      .map(region => [region, municipalities.filter(item => item.economicRegion === region).length])),
    { "Centro": 4, "Semidesierto": 5, "Sierra Gorda": 4, "Sur": 5 }
  );
});

test("government config builds 18 synthetic nodes, bounded supply resources and source-mixed classification", () => {
  const config = buildQueretaroGovernmentConfig(template, { horizonYears: 3 });
  assert.equal(config.metadata.dataClassification, "public_data_seeded_synthetic");
  assert.equal(config.municipalPlanningNodes.length, 18);
  assert.ok(config.municipalPlanningNodes.every(item =>
    item.surfaceKm2 > 0 && item.populationDensity2025PerKm2 > 0 && item.economicRegion
  ));
  assert.equal(config.municipalPlanningNodes.find(item => item.code === "22014").economicRegion, "Centro");
  assert.equal(config.demography.population, 2599947);
  assert.equal(config.demography.annualPopulationGrowthRate, 0.017);
  assert.equal(config.hospitalCapacity.length, 72);
  assert.equal(config.supplies.length, 198);
  assert.equal(config.workforce.roles.length, 90);
  assert.equal(config.equipmentAssets.length, 72);
  assert.ok(config.equipmentAssets.every(asset =>
    asset.evidenceType === "synthetic_asset_equivalent_not_observed_inventory" &&
    config.hospitalCapacity.some(resource => resource.code === asset.capacityCode)
  ));
  assert.ok(config.equipmentAssets.every(asset =>
    asset.maintenanceSpareParts.length > 0 &&
    asset.maintenanceSpareParts.every(part =>
      config.supplies.some(item => item.code === part.supplyCode && item.category === "maintenance_spare")
    )
  ));
  assert.ok(config.workforce.roles.every(role =>
    role.evidenceType === "synthetic_assumption_not_observed_staffing" &&
    role.municipalityCode && role.baselineFilledFte <= role.baselineFundedFte
  ));
  assert.equal(new Set(config.hospitalCapacity.map(item => item.code)).size, 72);
  assert.equal(new Set(config.supplies.map(item => item.code)).size, 198);
  assert.ok(config.hospitalCapacity.every(item => item.evidenceType === "synthetic_assumption_not_observed_capacity"));
  assert.ok(config.metadata.syntheticAssumptions.budgetScaling.includes("not a published"));
});

test("municipal population sensitivity scenarios retain source and assumption distinctions", () => {
  const scenarios = projectQueretaroMunicipalPopulation({ baseYear: 2025, horizonYears: 3 });
  assert.deepEqual(
    scenarios.map(scenario => scenario.id),
    ["eic_state_2020_2025_rate_continuation", "census_2010_2020_trend_continuation", "uniform_moderate_growth", "spatial_concentration_stress"]
  );
  assert.equal(scenarios[0].years[0].municipalities.length, 18);
  assert.equal(scenarios[0].years[0].municipalities[0].population, getMunicipalPopulationEIC2025()[0].population2025Estimate);
  assert.equal(scenarios[0].years[0].municipalities[0].basePopulationSourceId, "INEGI_EIC_2025_QRO");
  assert.equal(scenarios[0].evidenceClass, "observed_state_level_rate_applied_as_sensitivity");
  assert.equal(scenarios[0].years[1].municipalities[0].annualGrowthRate, 0.017);
  assert.equal(scenarios[0].years[0].municipalities[0].surfaceKm2, 713.3);
  assert.equal(scenarios[0].years[0].municipalities[0].economicRegion, "Sur");
  assert.match(scenarios[0].description, /not a municipality-specific growth estimate or official projection/);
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
  assert.equal(result.scenarios[0].years[0].equipment.assets.length, 72);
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
    const [projectionText, manifestText, csv, capacityCsv, populationCsv, workforceCsv, equipmentCsv, workOrdersCsv, workOrderCalendarCsv, workOrderSummaryCsv, sourceText] = await Promise.all([
      readFile(join(outputDir, "projection.json"), "utf8"),
      readFile(join(outputDir, "reproduction-manifest.json"), "utf8"),
      readFile(join(outputDir, "annual-metrics.csv"), "utf8"),
      readFile(join(outputDir, "municipal-capacity.csv"), "utf8"),
      readFile(join(outputDir, "municipal-population.csv"), "utf8"),
      readFile(join(outputDir, "workforce-capacity.csv"), "utf8"),
      readFile(join(outputDir, "equipment-condition.csv"), "utf8"),
      readFile(join(outputDir, "maintenance-work-orders.csv"), "utf8"),
      readFile(join(outputDir, "maintenance-work-order-calendar.csv"), "utf8"),
      readFile(join(outputDir, "maintenance-work-order-summary.csv"), "utf8"),
      readFile(join(outputDir, "source-register.json"), "utf8")
    ]);
    const projection = JSON.parse(projectionText);
    const manifest = JSON.parse(manifestText);
    assert.equal(projection.metadata.outputClassification, "public_data_seeded_synthetic_scenario_not_an_official_forecast");
    assert.equal(projection.municipalPlanningNodes.length, 18);
    assert.equal(manifest.evidenceBoundary.institutionalValidation, "not_assessed");
    assert.equal(manifest.evidenceBoundary.siteCalibration, "not_performed");
    assert.equal(manifest.municipalReference.municipal2025PopulationType, "official_eic2025_estimate_private_dwellings");
    assert.equal(manifest.municipalReference.eic2025PopulationPrivateDwellings, 2599947);
    assert.equal(manifest.municipalReference.eic2025PopulationCollectiveDwellings, 6889);
    assert.ok(manifest.evidenceBoundary.derivedParameters.some(value => value.includes("state total population reference")));
    assert.equal(Object.keys(manifest.outputSha256).length, 11);
    assert.equal(csv.trim().split(/\r?\n/).length, 5);
    assert.match(csv.split(/\r?\n/)[0], /general_procurement_budget_available_mxn_p50.*maintenance_spare_budget_available_mxn_p50.*general_procurement_spend_mxn_p95.*maintenance_spare_procurement_spend_mxn_p95.*general_procurement_budget_utilization_p95.*maintenance_spare_budget_utilization_p95/);
    assert.match(csv.split(/\r?\n/)[0], /supply_expired_units_p95.*supply_received_units_p50.*supply_delivery_deferred_unit_months_p95/);
    assert.equal(capacityCsv.trim().split(/\r?\n/).length, 2 * 2 * 72 + 1);
    assert.equal(workforceCsv.trim().split(/\r?\n/).length, 2 * 2 * 90 + 1);
    assert.equal(equipmentCsv.trim().split(/\r?\n/).length, 2 * 2 * 72 + 1);
    assert.match(equipmentCsv.split(/\r?\n/)[0], /asset_code.*availability_p05.*preventive_spare_availability_p05.*corrective_downtime_days_p95.*replacement_backlog_asset_equivalents_p95/);
    assert.match(equipmentCsv.split(/\r?\n/)[0], /spare_parts_fill_rates/);
    assert.match(equipmentCsv, /BED-MECHANICAL-SPARES|OR-ANESTHESIA-SPARES|LAB-ANALYZER-SPARES|STERILIZATION-SPARES/);
    assert.match(equipmentCsv, /synthetic_asset_equivalent_not_observed_inventory/);
    assert.equal(workOrdersCsv.trim().split(/\r?\n/).length, 2 * 2 * 72 * 2 + 1);
    assert.equal(workOrderCalendarCsv.trim().split(/\r?\n/).length, 2 * 2 * 72 * 16 + 1);
    assert.ok(workOrderSummaryCsv.trim().split(/\r?\n/).length > 1);
    assert.match(workOrdersCsv.split(/\r?\n/)[0], /work_order_batch_id.*technician_role_code.*queued_work_order_equivalents/);
    assert.match(workOrderCalendarCsv, /declared_preventive_maintenance_window|uniform_expected_corrective_failure_distribution/);
    assert.match(workforceCsv.split(/\r?\n/)[0], /municipality_code.*role_code.*payroll_cost_mxn_p95/);
    assert.match(workforceCsv, /physicians|nursing|allied-health|support-services/);
    assert.match(capacityCsv.split(/\r?\n/)[0], /municipal_surface_km2.*population_density_2025_per_km2.*economic_region/);
    assert.match(capacityCsv, /Sierra Gorda|Semidesierto|Sur|Centro/);
    assert.equal(populationCsv.trim().split(/\r?\n/).length, 4 * 2 * 18 + 1);
    assert.equal(JSON.parse(sourceText).length, GOVERNMENT_SIMULATION_SOURCES.length);
    assert.match(populationCsv.split(/\r?\n/)[0], /surface_km2.*population_density_2025_per_km2.*economic_region/);
    assert.match(populationCsv, /Sierra Gorda|Semidesierto|Sur|Centro/);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
