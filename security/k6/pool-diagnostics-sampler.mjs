import { appendFile } from "node:fs/promises";
import {
  MEDFLOW_SYNTHETIC_DIAGNOSTICS_OUTPUT,
  projectMedflowSyntheticDiagnostics,
  validateMedflowDiagnosticsToken,
  validateMedflowDiagnosticsUrl
} from "./diagnostics-isolation.mjs";

const url = validateMedflowDiagnosticsUrl(process.env.MEDFLOW_LOAD_DIAGNOSTICS_URL);
const token = validateMedflowDiagnosticsToken(process.env.MEDFLOW_LOAD_DIAGNOSTICS_TOKEN);
const output = MEDFLOW_SYNTHETIC_DIAGNOSTICS_OUTPUT;
const intervalMs = Number(process.env.MEDFLOW_POOL_DIAGNOSTICS_INTERVAL_MS || 2000);

if (!Number.isSafeInteger(intervalMs) || intervalMs < 500 || intervalMs > 10000) {
  throw new Error("MEDFLOW telemetry interval must be between 500 and 10000 ms.");
}

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => { stopping = true; });

while (!stopping) {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      headers: { "x-medflow-load-diagnostics-token": token },
      redirect: "error",
      signal: AbortSignal.timeout(3000)
    });
    if (!response.ok) throw new Error("MEDFLOW diagnostics endpoint returned HTTP " + response.status);
    const payload = projectMedflowSyntheticDiagnostics(await response.json());
    await appendFile(output, JSON.stringify(payload) + "\n", "utf8");
  } catch (error) {
    // Error records are local test-run diagnostics only; no external exporter exists.
    await appendFile(output, JSON.stringify({
      sample_error: error instanceof Error ? error.message : "diagnostics_request_failed",
      sampled_at: new Date().toISOString()
    }) + "\n", "utf8");
  }
  const remaining = intervalMs - (Date.now() - started);
  if (!stopping && remaining > 0) {
    await new Promise(resolve => setTimeout(resolve, remaining));
  }
}
