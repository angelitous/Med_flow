import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSyntheticHospitalNetworkService } from "../../src/synthetic-hospital/network-service.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const prefix = "/api/synthetic-hospital/network";
const config = JSON.parse(await readFile(resolve(here, "config.json"), "utf8"));
const args = new Map(process.argv.slice(2).map(value => {
  const [key, ...rest] = value.replace(/^--/, "").split("=");
  return [key, rest.join("=")];
}));
const outputDir = resolve(args.get("out") ?? resolve(here, "output"));
const seed = Number(args.get("seed") ?? config.seed);
const replications = Number(args.get("replications") ?? config.replications);
const horizonHours = Number(args.get("horizonHours") ?? config.horizonHours);

function assert(condition, message) {
  if (!condition) throw new Error("NETWORK_EXPERIMENT_ASSERTION_FAILED: " + message);
}
function call(service, method, path, body) {
  const result = service.handle(method, prefix + path, body);
  assert(result && result.status >= 200 && result.status < 300, method + " " + path + " failed");
  return result.body.data;
}

const initialService = createSyntheticHospitalNetworkService({ seed });
const overview = call(initialService, "GET", "/overview");
assert(overview.network.hospitalCount === 3, "expected three hospitals");
assert(overview.capacity.censableBeds === 501, "unexpected bed denominator");
const population = call(initialService, "GET", "/population");
assert(population.population.privateDwellingsResidents === 2599947, "private-dwelling population denominator changed");
assert(population.population.totalResidentsApprox === 2606847, "state population estimate changed");
assert(population.demographicStructure.ageSexCohorts.reduce((sum, item) => sum + item.total, 0) === 2599947,
  "age-sex cohort conservation failed");
const residentSample = call(initialService, "POST", "/population/sample", {
  size: 144, seed
});
assert(residentSample.records.length === 144, "tripled resident sample size changed");
assert(Math.abs(residentSample.records.reduce((sum, item) => sum + item.expansionWeight, 0) - 2599947) < 0.001,
  "resident sample expansion weights do not reconcile");

const scenarioRuns = [];
for (const scenarioId of config.scenarioIds) {
  const service = createSyntheticHospitalNetworkService({ seed });
  const result = call(service, "POST", "/run", { scenarioId, seed, replications, horizonHours });
  assert(result.hospitals.length === 3, scenarioId + " omitted a facility");
  for (const hospital of result.hospitals) {
    const m = hospital.metrics;
    assert(Math.abs(m.admissionsAccepted + m.boardingPatients - m.admissionRequests) < 0.02, scenarioId + " admission queue conservation");
    assert(m.peakBoardingPatients >= m.boardingPatients, scenarioId + " queue peak invariant");
    assert(m.diagnosticCompletedTotal <= m.diagnosticCapacitySlots, scenarioId + " diagnostic capacity");
  }
  const stable = structuredClone(result);
  delete stable.createdAt;
  scenarioRuns.push({ scenarioId, result: stable });
}

const comparisonService = createSyntheticHospitalNetworkService({ seed });
const comparison = call(comparisonService, "POST", "/compare", {
  baselineScenarioId: config.baselineScenarioId,
  scenarioIds: config.scenarioIds.filter(id => id !== config.baselineScenarioId),
  seed, replications, horizonHours
});
assert(comparison.method === "COMMON_RANDOM_NUMBERS", "CRN marker missing");
assert(comparison.hospitals.length === 3, "CRN comparison omitted a hospital");

const transferService = createSyntheticHospitalNetworkService({ seed });
const facilities = call(transferService, "GET", "/hospitals");
const origin = facilities[0];
const destination = facilities[1];
const patients = call(transferService, "GET", "/hospitals/" + origin.id + "/patients");
const patient = patients.find(item => item.careSetting === "inpatient" && item.status === "admitted" && item.bedId);
assert(patient, "no synthetic inpatient available for transfer");
const transfer = call(transferService, "POST", "/transfers", {
  commandId: "network-experiment-transfer-0001",
  patientId: patient.id, originHospitalId: origin.id,
  destinationHospitalId: destination.id, minute: 90
});
assert(transfer.status === "completed", "transfer did not complete");

const sourceFiles = [
  "src/synthetic-hospital/network-catalog.js",
  "src/synthetic-hospital/network-service.js",
  "src/synthetic-hospital/invariants.js",
  "src/synthetic-hospital/population.js",
  "simulation/hospital-network/config.json",
  "simulation/hospital-network/run.js"
];
const sourceHashes = {};
for (const file of sourceFiles) {
  const bytes = await readFile(resolve(root, file));
  sourceHashes[file] = createHash("sha256").update(bytes).digest("hex");
}
const results = {
  metadata: { model: "MEDFLOW Synthetic Hospital Network", modelVersion: config.modelVersion,
    classification: "SYNTHETIC_ONLY", calibration: "NOT_CALIBRATED",
    clinicalUse: false, seed, replications, horizonHours },
  networkOverview: overview,
  residentPopulationFrame: population,
  residentPopulationSample: residentSample,
  scenarioRuns,
  commonRandomNumbersComparison: comparison,
  transferExercise: transfer,
  verification: { threeHospitalProfiles: true, admissionQueueConservation: true,
    diagnosticTechnicianCapacity: true, bedPatientConservation: true,
    transferCompleted: true, externalValidation: false, calibratedToInstitutionData: false }
};
const manifest = {
  manifestVersion: "1.0.0", modelVersion: config.modelVersion,
  classification: "SYNTHETIC_ONLY", calibration: "NOT_CALIBRATED",
  seed, replications, horizonHours, scenarioIds: config.scenarioIds,
  baselineScenarioId: config.baselineScenarioId, commonRandomNumbers: true,
  randomSeedSchedule: "seed + imul(replicationIndex, 2654435761) modulo 2^32",
  codeCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided",
  nodeVersion: process.version, sourceHashes,
  populationFrameVersion: population.modelVersion,
  populationReference: population.reference,
  dependencyLock: "package-lock.json", externalValidation: false, calibrationDataset: null
};

const rows = [];
for (const scenario of scenarioRuns) for (const hospital of scenario.result.hospitals) {
  const m = hospital.metrics;
  rows.push("| " + [scenario.scenarioId, hospital.hospitalId, m.emergencyArrivals,
    m.admissionRequests, m.admissionsAccepted, m.boardingPatients, m.peakBoardingPatients,
    m.admissionWaitMinutes, m.diagnosticCapacitySlots, m.diagnosticCompletedTotal].join(" | ") + " |");
}
const report = [
  "# MEDFLOW three-hospital network experiment", "",
  "- Classification: SYNTHETIC_ONLY", "- Calibration: NOT_CALIBRATED",
  "- Clinical use: disabled", "- Seed: " + seed, "- Replications: " + replications,
  "- Horizon: " + horizonHours + " hours",
  "- Querétaro residents represented: " + population.population.totalResidentsApprox + " (approximate total)",
  "- Private-dwelling population denominator: " + population.population.privateDwellingsResidents,
  "- Collective-dwelling component: approximately " + population.population.collectiveDwellingsResidentsApprox,
  "- Stratified synthetic resident sample: " + residentSample.sampleSize + " (expansion weights reconcile to private-dwelling denominator)",
  "- Demographic source: INEGI Encuesta Intercensal 2025",
  "",
  "## Scenario metrics", "",
  "| Scenario | Hospital | ED arrivals | Requests | Accepted | Boarding | Peak queue | Wait (min) | Diagnostic slots | Completed |",
  "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|", ...rows, "",
  "## Interpretation boundary", "",
  "Synthetic sensitivity experiment only; not a calibrated digital twin, forecast, observed hospital KPI, clinical safety case or authority to allocate real resources."
].join("\n") + "\n";

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDir, "results.json"), JSON.stringify(results, null, 2) + "\n"),
  writeFile(resolve(outputDir, "reproduction-manifest.json"), JSON.stringify(manifest, null, 2) + "\n"),
  writeFile(resolve(outputDir, "report.md"), report)
]);
console.log(JSON.stringify({ outputDir, hospitals: overview.network.hospitalCount,
  scenarioRuns: scenarioRuns.length, comparisonMethod: comparison.method,
  transferStatus: transfer.status, classification: "SYNTHETIC_ONLY",
  calibration: "NOT_CALIBRATED" }, null, 2));
