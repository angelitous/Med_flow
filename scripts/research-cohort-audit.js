import { readFile } from "node:fs/promises";
import {
  runResearchCohortAudit,
  writeResearchCohortAudit
} from "../src/research/cohort-audit.js";

function parseArgs(argv) {
  const args = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) throw new TypeError("Unexpected argument: " + token);
    const separator = token.indexOf("=");
    if (separator >= 0) {
      args.set(token.slice(2, separator), token.slice(separator + 1));
    } else {
      const key = token.slice(2);
      const value = argv[index + 1];
      if (value && !value.startsWith("--")) {
        args.set(key, value);
        index += 1;
      } else {
        args.set(key, true);
      }
    }
  }
  return args;
}

function print(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.has("help")) {
    process.stdout.write(
      "MEDFLOW research cohort audit — synthetic software validation only\n\n" +
      "Usage: npm run medflow:cohort:audit -- --manifest=<dataset-manifest.json> --path=<original-source-root> [--experiment=<experiment.json>] [--output=<audit.json>] [--batch-size=256]\n\n" +
      "Consumes train/validation/test to EOF, checks source hashes, patient-group isolation, source fields, target mapping, missingness and temporal metadata. It does not persist rows, train models or calculate performance metrics.\n"
    );
    return;
  }
  const manifestPath = args.get("manifest");
  const sourceRoot = args.get("path");
  if (typeof manifestPath !== "string" || typeof sourceRoot !== "string") {
    throw new TypeError("Both --manifest and --path are required");
  }
  const experiment = typeof args.get("experiment") === "string"
    ? JSON.parse(await readFile(args.get("experiment"), "utf8"))
    : null;
  const result = await runResearchCohortAudit({
    manifestPath,
    sourceRoot,
    experiment,
    batchSize: Number(args.get("batch-size") ?? 256),
    maxRows: Number(args.get("max-rows") ?? 2_000_000)
  });
  if (typeof args.get("output") === "string") {
    const outputPath = await writeResearchCohortAudit({
      outputPath: args.get("output"),
      report: result.report
    });
    print({
      status: result.status,
      auditSha256: result.report.auditSha256,
      datasetVersion: result.report.datasetVersion,
      rowsAudited: result.report.totals.rowsAudited,
      uniquePatients: result.report.totals.uniquePatients,
      outputPath
    });
  } else {
    print({
      status: result.status,
      auditSha256: result.report.auditSha256,
      datasetVersion: result.report.datasetVersion,
      rowsAudited: result.report.totals.rowsAudited,
      uniquePatients: result.report.totals.uniquePatients,
      splitAudit: result.report.splitAudit,
      execution: result.report.execution
    });
  }
}

main().catch(error => {
  process.stderr.write(JSON.stringify({
    status: "ERROR",
    code: error.code ?? "COHORT_AUDIT_ERROR",
    message: error.message
  }) + "\n");
  process.exitCode = 1;
});
