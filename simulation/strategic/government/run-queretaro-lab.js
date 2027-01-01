import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runStrategicSimulation } from "../engine.js";
import { buildQueretaroGovernmentConfig } from "./queretaro-config.js";
import { projectQueretaroMunicipalPopulation } from "./municipal-demography.js";
import { GOVERNMENT_SIMULATION_SOURCES, QUERETARO_STATE_REFERENCE } from "./queretaro-reference.js";

const here = dirname(fileURLToPath(import.meta.url));
const templatePath = resolve(here, "../fixtures/synthetic-hospital.json");

function parseArgs(argv) {
  const args = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match) throw new Error("Invalid argument: " + argument);
    if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    args.set(match[1], match[2]);
  }
  return args;
}

function numberArgument(args, key, fallback) {
  if (!args.has(key)) return fallback;
  const value = Number(args.get(key));
  if (!Number.isFinite(value)) throw new Error("--" + key + " must be numeric");
  return value;
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function writeCsv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const args = parseArgs(process.argv.slice(2));
const seed = numberArgument(args, "seed", 20270101);
const replications = numberArgument(args, "replications", 30);
const horizonYears = numberArgument(args, "years", 21);
const outputDir = resolve(args.get("out") ?? resolve(process.cwd(), "artifacts/medflow-government-queretaro"));
const template = JSON.parse(await readFile(templatePath, "utf8"));
const config = buildQueretaroGovernmentConfig(template, { horizonYears });
const scenarioIds = args.has("scenarios")
  ? args.get("scenarios").split(",").map(value => value.trim()).filter(Boolean)
  : undefined;

const result = runStrategicSimulation(config, {
  seed,
  replications,
  scenarioIds,
  sourceCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided"
});
const municipalPopulationScenarios = projectQueretaroMunicipalPopulation({
  baseYear: config.baseYear,
  horizonYears: config.horizonYears
});

const capacityByCode = new Map(config.hospitalCapacity.map(resource => [resource.code, resource]));
const annualHeaders = [
  "scenario", "year", "estimated_state_private_dwellings_population_p50",
  "supply_demand_units_p50", "supply_shortage_units_p95", "supply_fill_rate_p05",
  "critical_stockout_months_p95", "procurement_spend_mxn_p95",
  "worst_municipal_capacity_utilization_p95", "total_municipal_capacity_gap_units_p95",
  "available_workforce_fte_p50", "workforce_gap_fte_p95", "workforce_utilization_p95",
  "workforce_vacancy_rate_p95", "payroll_spend_mxn_p95", "payroll_budget_utilization_p95",
  "platform_storage_utilization_p95", "platform_write_utilization_p95",
  "platform_concurrent_utilization_p95", "risk_flags"
];
const annualRows = [];
const capacityHeaders = [
  "scenario", "year", "municipality_code", "municipality",
  "municipal_surface_km2", "population_density_2025_per_km2", "economic_region",
  "synthetic_profile_id", "resource_code", "resource_label", "capacity_unit",
  "demand_p50", "capacity_p50", "utilization_p50", "utilization_p95",
  "gap_units_p50", "gap_units_p95", "warning_utilization", "risk_status"
];
const capacityRows = [];
const workforceHeaders = [
  "scenario", "year", "municipality_code", "municipality",
  "role_code", "role_label", "funded_fte_p50", "filled_fte_p50",
  "available_fte_p50", "demand_fte_p50", "utilization_p50", "utilization_p95",
  "gap_fte_p50", "gap_fte_p95", "vacancy_fte_p50", "vacancy_fte_p95",
  "vacancy_rate_p95", "leavers_fte_p50", "hires_fte_p50",
  "payroll_cost_mxn_p95", "warning_utilization", "risk_status"
];
const workforceRows = [];

for (const scenario of result.scenarios) {
  for (const year of scenario.years) {
    const worstUtilization = Math.max(...year.hospitalCapacity.map(resource => resource.utilization.p95));
    const totalGap = year.hospitalCapacity.reduce((sum, resource) => sum + resource.gapUnits.p95, 0);
    annualRows.push([
      scenario.id,
      year.year,
      year.estimatedPopulation.p50,
      year.supply.demandUnits.p50,
      year.supply.shortageUnits.p95,
      year.supply.fillRate.p05,
      year.supply.criticalStockoutMonths.p95,
      year.supply.procurementSpendMxn.p95,
      year.workforce.availableFte.p50,
      year.workforce.gapFte.p95,
      year.workforce.utilization.p95,
      year.workforce.vacancyRate.p95,
      year.workforce.payrollSpendMxn.p95,
      year.workforce.payrollBudgetUtilization.p95,
      worstUtilization,
      totalGap,
      year.platform.storageUtilization.p95,
      year.platform.writeUtilization.p95,
      year.platform.concurrentUtilization.p95,
      year.riskFlags.map(flag => flag.domain + ":" + flag.code + ":" + flag.status).join("|")
    ]);

    for (const role of year.workforce.roles) {
      workforceRows.push([
        scenario.id,
        year.year,
        role.municipalityCode,
        role.municipalityName,
        role.code,
        role.label,
        role.fundedFte.p50,
        role.filledFte.p50,
        role.availableFte.p50,
        role.demandFte.p50,
        role.utilization.p50,
        role.utilization.p95,
        role.gapFte.p50,
        role.gapFte.p95,
        role.vacancyFte.p50,
        role.vacancyFte.p95,
        role.vacancyRate.p95,
        role.leaversFte.p50,
        role.hiresFte.p50,
        role.payrollCostMxn.p95,
        role.warningUtilization,
        year.riskFlags.find(flag => flag.domain === "workforce" && flag.code === role.code)?.status ?? "within_threshold"
      ]);
    }

    for (const resource of year.hospitalCapacity) {
      const source = capacityByCode.get(resource.code);
      capacityRows.push([
        scenario.id,
        year.year,
        source.municipalCode,
        source.municipalName,
        source.surfaceKm2,
        source.populationDensity2025PerKm2,
        source.economicRegion,
        source.syntheticProfileId,
        resource.code,
        resource.label,
        source.capacityUnit,
        resource.demandUnits.p50,
        resource.capacityUnits.p50,
        resource.utilization.p50,
        resource.utilization.p95,
        resource.gapUnits.p50,
        resource.gapUnits.p95,
        resource.warningUtilization,
        year.riskFlags.find(flag => flag.domain === "hospital_capacity" && flag.code === resource.code)?.status ?? "within_threshold"
      ]);
    }
  }
}

const populationHeaders = [
  "scenario", "year", "municipality_code", "municipality", "population",
  "annual_growth_rate", "base_population_2025_private_dwellings", "base_population_type", "base_population_source_id",
  "surface_km2", "population_density_2025_per_km2", "economic_region", "surface_area_source_id", "economic_region_source_id", "evidence_class"
];
const populationRows = [];
for (const scenario of municipalPopulationScenarios) {
  for (const year of scenario.years) {
    for (const municipality of year.municipalities) {
      populationRows.push([
        scenario.id,
        year.year,
        municipality.code,
        municipality.name,
        municipality.population,
        municipality.annualGrowthRate,
        municipality.basePopulation,
        municipality.basePopulationType,
        municipality.basePopulationSourceId,
        municipality.surfaceKm2,
        municipality.populationDensity2025PerKm2,
        municipality.economicRegion,
        municipality.surfaceAreaSourceId,
        municipality.economicRegionSourceId,
        scenario.evidenceClass
      ]);
    }
  }
}

const populationBasisNote = QUERETARO_STATE_REFERENCE.eic2025MunicipalPopulationBasis;
const projection = {
  metadata: {
    ...result.metadata,
    modelName: "MEDFLOW Government Health Systems Simulation Lab",
    geographicScope: "Querétaro state; 18 municipal planning nodes",
    territorialStratification: {
      surfaceAreaSourceId: "INEGI_MUNICIPAL_SURFACE_2025_QRO",
      economicRegionSourceId: "QRO_ECONOMIC_REGIONS_LEGISLATIVE_2026",
      economicRegions: ["Sierra Gorda", "Semidesierto", "Sur", "Centro"],
      populationDensityMethod: "municipal EIC 2025 private-dwelling population / municipal continental surface area km2",
      caution: "Economic regions are administrative fiscal-planning groupings, not hospital catchments or validated referral networks."
    },
    projectionInterval: config.baseYear + "–" + (config.baseYear + config.horizonYears - 1),
    populationReference: {
      referenceDate: QUERETARO_STATE_REFERENCE.eic2025ReferenceDate,
      municipalSourceId: "INEGI_EIC_2025_QRO",
      statePopulationTotal2025: QUERETARO_STATE_REFERENCE.latestStatePopulationReference,
      statePopulationPrivateDwellings2025: QUERETARO_STATE_REFERENCE.eic2025PopulationPrivateDwellings,
      statePopulationCollectiveDwellings2025: QUERETARO_STATE_REFERENCE.eic2025PopulationCollectiveDwellings,
      stateAnnualPrivateDwellingsGrowthRate2020To2025: QUERETARO_STATE_REFERENCE.eic2020To2025AnnualPrivateDwellingsGrowthRate,
      municipalBasis: populationBasisNote
    },
    outputClassification: "public_data_seeded_synthetic_scenario_not_an_official_forecast"
  },
  limitations: [
    ...result.limitations,
    "Municipal baseline populations are INEGI EIC 2025 estimates for residents in occupied private dwellings; the additional 6,889 residents in collective dwellings are included only in the state total and are not assigned to municipal nodes.",
    "Municipal planning nodes and capacity profiles are hypothetical aggregates, not a directory or count of existing hospitals.",
    "The EIC 2020–2025 growth rate is a state-level estimate applied uniformly to municipalities as a sensitivity, not a municipality-specific growth estimate. The 2010–2020 municipal rates are also extrapolated only as sensitivity experiments; neither is a forward official projection or CONAPO forecast.",
    "Population trajectories, service demand, capacity coefficients, supplies and budget are not yet jointly calibrated to DGIS, CONAPO, institutional or audited fiscal data.",
    "Economic regions are administrative fiscal-planning groupings only; they are not hospital catchments or validated referral networks.",
    "Workforce roles are synthetic municipal planning aggregates, not named employees, actual hospital rosters, funded vacancies, shift schedules, credentialed skill mix or observed service staffing. They are not linked to specific real hospital locations.",
    "Workforce attrition, absence, recruitment capacity, salaries and payroll envelopes are exploratory assumptions. Payroll pressure is reported separately and does not automatically terminate contracts, restrict salaries or execute hiring.",
    "Municipal service nodes do not yet model inter-municipal patient flows, referral networks, travel time, catchment areas or real hospital locations."
  ],
  municipalPlanningNodes: config.municipalPlanningNodes,
  municipalPopulationScenarios,
  simulationScenarios: result.scenarios
};

const manifest = {
  status: "research_prototype_public_data_seeded_synthetic",
  modelName: projection.metadata.modelName,
  modelVersion: result.metadata.modelVersion,
  configurationVersion: config.metadata.configurationVersion,
  dataClassification: config.metadata.dataClassification,
  seed,
  replications,
  baseYear: config.baseYear,
  horizonYears: config.horizonYears,
  sourceCommit: result.metadata.sourceCommit,
  configSha256: result.metadata.configSha256,
  municipalReference: {
    censusYear: QUERETARO_STATE_REFERENCE.censusYear,
    censusPopulation: QUERETARO_STATE_REFERENCE.censusPopulation,
    statePopulationReferenceYear: QUERETARO_STATE_REFERENCE.latestStatePopulationReferenceYear,
    statePopulationReferenceTotal: QUERETARO_STATE_REFERENCE.latestStatePopulationReference,
    eic2025PopulationPrivateDwellings: QUERETARO_STATE_REFERENCE.eic2025PopulationPrivateDwellings,
    eic2025PopulationCollectiveDwellings: QUERETARO_STATE_REFERENCE.eic2025PopulationCollectiveDwellings,
    stateAnnualPrivateDwellingsGrowthRate2020To2025: QUERETARO_STATE_REFERENCE.eic2020To2025AnnualPrivateDwellingsGrowthRate,
    municipal2025PopulationType: "official_eic2025_estimate_private_dwellings",
    municipal2025SourceId: "INEGI_EIC_2025_QRO",
    municipalBasis: populationBasisNote
  },
  evidenceBoundary: {
    observedPublicData: ["2020 municipal census population", "2010–2020 municipal annual average growth rates", "2025 EIC municipal estimates for residents in occupied private dwellings", "2025 municipal continental surface area", "2025 state-level 1.7% annual average private-dwelling population growth rate", "2025 state total and collective-dwelling population", "municipal economic-region classification in the 2026 Querétaro legislative annex"],
    derivedParameters: [
      QUERETARO_STATE_REFERENCE.eic2025PopulationCollectiveDwellingsMethod,
      "State-level EIC 2020–2025 growth rate applied uniformly to municipal baselines for sensitivity",
      "2010–2020 municipal growth rates extrapolated from each municipality's 2025 EIC baseline for sensitivity",
      "Municipal population density calculated as 2025 EIC private-dwelling population divided by municipal continental surface area"
    ],
    syntheticAssumptions: ["municipal capacity profiles", "supply rates and stock parameters", "procurement and payroll budgets", "funded/filled/demand FTE by role", "staff attrition, absenteeism, recruitment limits and salary inflation", "future population and service-demand scenarios", "digital workload and capacity scaling"],
    institutionalValidation: "not_assessed",
    siteCalibration: "not_performed"
  },
  sources: GOVERNMENT_SIMULATION_SOURCES.map(source => ({ id: source.id, url: source.url, useStatus: source.useStatus })),
  outputFiles: [
    "projection.json",
    "annual-metrics.csv",
    "municipal-capacity.csv",
    "municipal-population.csv",
    "workforce-capacity.csv",
    "source-register.json",
    "simulation-config.json",
    "reproduction-manifest.json"
  ],
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version
};

await mkdir(outputDir, { recursive: true });
const filesToWrite = {
  "projection.json": JSON.stringify(projection, null, 2) + "\n",
  "annual-metrics.csv": writeCsv(annualHeaders, annualRows),
  "municipal-capacity.csv": writeCsv(capacityHeaders, capacityRows),
  "municipal-population.csv": writeCsv(populationHeaders, populationRows),
  "workforce-capacity.csv": writeCsv(workforceHeaders, workforceRows),
  "source-register.json": JSON.stringify(GOVERNMENT_SIMULATION_SOURCES, null, 2) + "\n",
  "simulation-config.json": JSON.stringify(config, null, 2) + "\n"
};
manifest.outputSha256 = Object.fromEntries(
  Object.entries(filesToWrite).map(([name, content]) => [name, sha256(content)])
);
filesToWrite["reproduction-manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";
await Promise.all(Object.entries(filesToWrite).map(([name, content]) =>
  writeFile(resolve(outputDir, name), content)
));

console.log(JSON.stringify({
  outputDir,
  dataClassification: config.metadata.dataClassification,
  configurationVersion: config.metadata.configurationVersion,
  municipalities: config.municipalPlanningNodes.length,
  supplies: config.supplies.length,
  capacityResources: config.hospitalCapacity.length,
  workforceRoles: config.workforce.roles.length,
  scenarios: result.scenarios.map(scenario => ({
    id: scenario.id,
    firstBreach: scenario.firstBreach,
    yearsWithRisk: scenario.years.filter(year => year.riskFlags.length > 0).map(year => year.year)
  })),
  institutionalValidation: "not_assessed"
}, null, 2));
