import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runCoreScenarios } from "./scenarios.js";

const here = dirname(fileURLToPath(import.meta.url));
const args = new Map(process.argv.slice(2).map(value => {
  const [key, ...rest] = value.replace(/^--/, "").split("=");
  return [key, rest.join("=")];
}));
const outputDir = resolve(args.get("out") ?? `${here}/output`);
const seed = Number(args.get("seed") ?? process.env.MEDFLOW_SIM_SEED ?? 20261216);
const replications = Number(args.get("replications") ?? process.env.MEDFLOW_SIM_REPLICATIONS ?? 30);
const generatedAt = process.env.MEDFLOW_SIMULATION_TIMESTAMP ?? new Date().toISOString();
const result = runCoreScenarios({ seed, replications, generatedAt });
// Keep the committed result compact and reviewable: retain aggregate metrics and
// reproducibility coordinates, not every generated inter-arrival/service event.
const compactExperiment = experiment => ({
  replications: experiment.replications,
  seed: experiment.seed,
  config: experiment.config,
  metrics: experiment.metrics
});
const compactResult = {
  metadata: result.metadata,
  summary: result.summary,
  cases: result.cases,
  failures: result.failures,
  formal: result.formal,
  capacity: result.capacity.map(item => ({ id: item.id, assumptions: item.assumptions, experiment: compactExperiment(item.experiment) })),
  sensitivity: result.sensitivity.map(item => ({ id: item.id, factor: item.factor, level: item.level, assumptions: item.assumptions, experiment: compactExperiment(item.experiment) }))
};
const manifest = {
  modelVersion: result.metadata.modelVersion,
  configurationVersion: result.metadata.configurationVersion,
  seed,
  replications,
  codeCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided",
  nodeVersion: process.version,
  dependencyLock: "package-lock.json",
  dependencyMode: "node-builtins-only-simulation",
  dataClassification: "synthetic_only",
  generatedAt,
  status: result.summary.failed === 0 ? "passed" : "failed"
};

const capacityRows = ["experiment_type,scenario,factor,level,replications,seed,arrivals_mean,completed_mean,rejected_mean,pending_mean,wait_p95_mean,utilization_mean,throughput_per_hour_mean"];
for (const [experimentType, collection] of [["capacity", result.capacity], ["sensitivity", result.sensitivity]]) {
  for (const scenario of collection) {
    const m = scenario.experiment.metrics;
    capacityRows.push([
      experimentType, scenario.id, scenario.factor ?? "", scenario.level ?? "", scenario.experiment.replications, scenario.experiment.seed,
      m.arrivals.mean.toFixed(3), m.completed.mean.toFixed(3), m.rejected.mean.toFixed(3),
      m.pending.mean.toFixed(3), m.waitP95Minutes.mean.toFixed(3),
      m.observedWorkerUtilization.mean.toFixed(5), m.throughputPerHour.mean.toFixed(3)
    ].join(","));
  }
}

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDir, "results.json"), `${JSON.stringify(compactResult, null, 2)}\n`),
  writeFile(resolve(outputDir, "scenarios.json"), `${JSON.stringify(result.cases, null, 2)}\n`),
  writeFile(resolve(outputDir, "metrics.csv"), `${capacityRows.join("\n")}\n`),
  writeFile(resolve(outputDir, "failures.json"), `${JSON.stringify(result.failures, null, 2)}\n`),
  writeFile(resolve(outputDir, "reproduction-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
]);

console.log(JSON.stringify({ outputDir, summary: result.summary, manifest }, null, 2));
if (result.summary.failed > 0) process.exitCode = 1;
