import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inspectEgresosArchive, runEgresosTemporalBacktest } from "./egresos-temporal-backtest.js";

function parseArgs(argv) {
  const args = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match || args.has(match[1])) throw new Error("Invalid or duplicate argument: " + argument);
    args.set(match[1], match[2]);
  }
  return args;
}

function printHelp() {
  process.stdout.write([
    "MEDFLOW DGIS Egresos 2024-to-2025 temporal backtest — local, research-staging only",
    "",
    "Inspect a ZIP archive without extracting its record data:",
    "  npm run simulation:government:egresos:inspect -- --archive=./ssa_egresos_2025.zip",
    "",
    "Run a same-institution 2024 training / 2025 holdout:",
    "  npm run simulation:government:egresos:backtest -- --config=./egresos-backtest-2024-2025.json --out=./artifacts/egresos-backtest",
    "",
    "The config pins original archives, exact ZIP members, uncompressed CSV hashes, annual CLUES files,",
    "shared descriptor/catalogue, institutional-universe evidence and every source column mapping.",
    "Only municipality/institution/month aggregates are emitted. Missing cells are not converted to zero.",
    "No raw record fields, facility identifiers, diagnoses or patient identifiers are retained in outputs.",
    "The backtest does not update simulator parameters, calibration tables or clinical Core."
  ].join("\n") + "\n");
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.has("help") || args.size === 0) {
    printHelp();
    return;
  }
  if (args.has("archive")) {
    const inspection = await inspectEgresosArchive({ archivePath: resolve(args.get("archive")) });
    const member = args.get("member");
    const entries = member
      ? inspection.entries.filter(item => item.name === member)
      : inspection.entries;
    process.stdout.write(JSON.stringify({
      archiveBytes: inspection.archiveBytes,
      entryCount: inspection.entries.length,
      selectedMemberFilter: member ?? null,
      entries
    }, null, 2) + "\n");
    return;
  }
  if (!args.has("config") || !args.has("out")) {
    throw new Error("--config and --out are required for a backtest run");
  }
  const config = JSON.parse(await readFile(resolve(args.get("config")), "utf8"));
  const result = await runEgresosTemporalBacktest({ config });
  const outputDir = resolve(args.get("out"));
  await mkdir(outputDir, { recursive: true });
  for (const [fileName, content] of Object.entries(result.outputs)) {
    await writeFile(resolve(outputDir, fileName), content, { encoding: "utf8", flag: "wx" });
  }
  await writeFile(
    resolve(outputDir, "egresos-ingestion-manifest.json"),
    JSON.stringify(result.manifest, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" }
  );
  await writeFile(
    resolve(outputDir, "egresos-quality-report.json"),
    JSON.stringify(result.qualityReport, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" }
  );
  process.stdout.write(JSON.stringify({
    status: result.backtest.status,
    method: result.backtest.method,
    trainingYear: result.backtest.trainingYear,
    holdoutYear: result.backtest.holdoutYear,
    dischargeCountMetrics: result.backtest.outcomes.dischargeCount,
    meanStayDaysMetrics: result.backtest.outcomes.meanSourceReportedStayDays,
    coverage: result.backtest.coverage,
    calibrationEligible: false,
    simulatorParametersUpdated: false,
    databaseImportPerformed: false,
    clinicalCoreWritebackAllowed: false,
    outputDirectory: outputDir
  }, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: { code: error.code || "EGRESOS_TEMPORAL_BACKTEST_FAILED", message: error.message || String(error) }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
