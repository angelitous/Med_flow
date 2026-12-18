#!/usr/bin/env node
import { runHostPreflight } from "../src/commissioning/host-preflight.js";
import { loadFileSecrets } from "../src/infrastructure/config/load-file-secrets.js";

await loadFileSecrets(process.env);

function hasFlag(args, flag) {
  return args.includes(flag);
}

const args = process.argv.slice(2);
const production = hasFlag(args, "--production");
const verifyDatabase = hasFlag(args, "--verify-database");

try {
  const report = await runHostPreflight({ production, verifyDatabase });
  if (hasFlag(args, "--json")) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    process.stdout.write("MEDFLOW HOST PREFLIGHT · " + report.overall_status.toUpperCase() + "\n");
    process.stdout.write("Passed: " + report.counts.passed + " · Warnings: " +
      report.counts.warnings + " · Blocked: " + report.counts.blocked +
      " · Skipped: " + report.counts.skipped + "\n\n");
    for (const item of report.checks) {
      process.stdout.write("[" + item.status.toUpperCase() + "] " + item.id + " — " + item.summary + "\n");
      if (item.detail) process.stdout.write("  " + item.detail + "\n");
    }
    process.stdout.write("\nScope: " + report.limitations[0] + "\n");
  }
  if (report.overall_status === "blocked") process.exitCode = 2;
} catch (error) {
  process.stderr.write("MEDFLOW host preflight: " + error.message + "\n");
  process.exitCode = 1;
}
