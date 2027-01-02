import { readFile, writeFile } from "node:fs/promises";
import { summarizeResourceTelemetry } from "../security/k6/resource-telemetry-contract.js";

const [containerPath, postgresPath, hostPath, outputPath] = process.argv.slice(2);
if (!containerPath || !postgresPath || !hostPath || !outputPath) {
  process.stderr.write("Usage: node scripts/summarize-k6-resource-telemetry.mjs <containers.log> <postgres.log> <host.log> <output.json>\n");
  process.exit(2);
}

try {
  const [containerLog, postgresLog, hostLog] = await Promise.all([
    readFile(containerPath, "utf8"),
    readFile(postgresPath, "utf8"),
    readFile(hostPath, "utf8")
  ]);
  const report = summarizeResourceTelemetry(containerLog, postgresLog, hostLog);
  await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  process.stdout.write(
    "MEDFLOW resource telemetry: " +
    report.result +
    "; " +
    report.sampling.container_samples +
    " container samples; " +
    report.sampling.postgres_samples +
    " PostgreSQL samples\n"
  );
  process.stdout.write(
    "PostgreSQL peak connections: " +
    report.postgresql.peak_total_connections +
    "/" +
    report.postgresql.configured_max_connections +
    "; deadlock delta: " +
    report.postgresql.deadlock_delta +
    "\n"
  );
  process.stdout.write(
    "PostgreSQL active waits: " +
    report.postgresql.peak_active_waiting_connections +
    "; lock waits: " +
    report.postgresql.peak_lock_waiting_connections +
    "; connection utilization: " +
    report.postgresql.peak_connection_utilization_percent +
    "%\\n"
  );
  process.stdout.write(
    "Runner: " +
    report.host_runner.logical_cpu_count +
    " logical CPUs; peak 1m load/CPU: " +
    report.host_runner.peak_load_per_logical_cpu.toFixed(2) +
    "; minimum available memory: " +
    Math.round(report.host_runner.minimum_available_memory_bytes / 1024 / 1024) +
    " MiB\\n"
  );
  for (const [name, metrics] of Object.entries(report.containers)) {
    process.stdout.write(
      name +
      ": CPU peak " +
      metrics.peak_cpu_percent +
      "%; memory peak " +
      metrics.peak_memory_percent +
      "%\n"
    );
  }
  if (report.interpretation.missing_expected_containers.length > 0) {
    process.stderr.write(
      "Missing resource samples for: " +
      report.interpretation.missing_expected_containers.join(", ") +
      "\n"
    );
    process.exitCode = 1;
  }
} catch (error) {
  process.stderr.write("Resource telemetry summarization failed: " + error.message + "\n");
  process.exit(1);
}
