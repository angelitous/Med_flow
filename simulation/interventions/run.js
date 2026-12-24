import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runSyntheticInterventionSuite } from "../../src/synthetic-hospital/intervention-lab.js";

function parseArguments(argv) {
  const options = {
    seed: 20261223,
    casesPerScenario: 400,
    replications: 10,
    output: "simulation/interventions/output/stress-report.json"
  };
  for (const argument of argv) {
    if (argument === "--help") {
      options.help = true;
      continue;
    }
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match) throw new Error("Unsupported argument: " + argument);
    const [, key, value] = match;
    if (key === "seed") options.seed = Number(value);
    else if (key === "cases-per-scenario") options.casesPerScenario = Number(value);
    else if (key === "replications") options.replications = Number(value);
    else if (key === "output") options.output = value;
    else throw new Error("Unknown argument: --" + key);
  }
  return options;
}

function printHelp() {
  process.stdout.write([
    "MEDFLOW Synthetic Intervention Validation Lab",
    "",
    "Options:",
    "  --seed=20261223              Deterministic random seed",
    "  --cases-per-scenario=400     Synthetic workflow cases per scenario",
    "  --replications=10            Operational simulation replications per scenario",
    "  --output=PATH                JSON report path (use --output=- to skip file output)",
    "",
    "This laboratory evaluates synthetic operational and data-quality interventions only.",
    "It does not generate treatment effects, clinical diagnoses, or training-eligible labels.",
    ""
  ].join("\n"));
}

export async function runInterventionLabCli(argv = process.argv.slice(2)) {
  const options = parseArguments(argv);
  if (options.help) {
    printHelp();
    return null;
  }
  const report = runSyntheticInterventionSuite(options);
  if (options.output !== "-") {
    const outputPath = resolve(options.output);
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");
    process.stdout.write("Report: " + options.output + "\n");
  }
  process.stdout.write(JSON.stringify({
    runId: report.runId,
    scenarioCount: report.scenarioCount,
    generatedCases: report.generatedCases,
    acceptedCases: report.acceptedCases,
    rejectedCases: report.rejectedCases,
    duplicateEventsRemoved: report.duplicateEventsRemoved,
    pairwiseCoverage: report.pairwiseCoverage,
    qualityGate: report.qualityGate,
    governance: report.governance
  }, null, 2) + "\n");
  if (!report.qualityGate.passed) process.exitCode = 1;
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    await runInterventionLabCli();
  } catch (error) {
    process.stderr.write((error?.stack || error?.message || String(error)) + "\n");
    process.exitCode = 1;
  }
}
