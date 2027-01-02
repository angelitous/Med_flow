import { readFile, writeFile } from "node:fs/promises";
import { verifyK6UserScaleSummary } from "../security/k6/summary-contract.js";

const [summaryPath, consolePath, outputPath] = process.argv.slice(2);
if (!summaryPath || !consolePath || !outputPath) {
  process.stderr.write("Usage: node scripts/verify-k6-user-scale.mjs <summary.json> <console.log> <output.json>\n");
  process.exit(2);
}

try {
  const summary = JSON.parse(await readFile(summaryPath, "utf8"));
  const consoleOutput = await readFile(consolePath, "utf8");
  const report = verifyK6UserScaleSummary(summary, consoleOutput);
  await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  process.stdout.write(
    "k6 10,000-user scale verification: " +
    report.result +
    " (observed " +
    report.execution_profile.observed_max_virtual_users +
    "/" +
    report.execution_profile.target_virtual_users +
    " concurrent virtual users)\n"
  );
  if (report.result !== "CAPACITY_WITHIN_ENVELOPE") {
    process.stdout.write("Capacity profile requires review; see the machine-readable report.\n");
    process.exitCode = 1;
  }
} catch (error) {
  process.stderr.write("k6 user-scale verification failed: " + error.message + "\n");
  process.exit(1);
}
