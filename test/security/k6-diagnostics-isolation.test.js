import test from "node:test";
import assert from "node:assert/strict";
import {
  MEDFLOW_SYNTHETIC_DIAGNOSTICS_OUTPUT,
  MEDFLOW_SYNTHETIC_DIAGNOSTICS_URL,
  projectMedflowSyntheticDiagnostics,
  validateMedflowDiagnosticsToken,
  validateMedflowDiagnosticsUrl
} from "../../security/k6/diagnostics-isolation.mjs";

function payload(extra = {}) {
  return {
    environment: "SYNTHETIC_ONLY",
    sampled_at: "2027-01-02T20:00:00.000Z",
    postgres_pool: { max: 10, total_count: 10, idle_count: 0, waiting_count: 3 },
    process: {
      uptime_seconds: 123.5,
      cpu_microseconds: { user: 1200000, system: 300000 },
      memory_bytes: {
        rss: 200000000, heap_used: 90000000, heap_total: 120000000,
        external: 5000000, array_buffers: 1000000
      }
    },
    ...extra
  };
}

test("allows only the MEDFLOW synthetic-demo diagnostics endpoint", () => {
  assert.equal(validateMedflowDiagnosticsUrl(MEDFLOW_SYNTHETIC_DIAGNOSTICS_URL), MEDFLOW_SYNTHETIC_DIAGNOSTICS_URL);
  for (const target of [
    "https://medflow-demo:4173/_internal/medflow/load-diagnostics",
    "http://127.0.0.1:4173/_internal/medflow/load-diagnostics",
    "http://localhost:4173/_internal/medflow/load-diagnostics",
    "http://other-project:4173/_internal/medflow/load-diagnostics",
    "http://medflow-demo:4174/_internal/medflow/load-diagnostics",
    "http://medflow-demo:4173/_internal/medflow/load-diagnostics?forward=1",
    "http://user:secret@medflow-demo:4173/_internal/medflow/load-diagnostics"
  ]) {
    assert.throws(() => validateMedflowDiagnosticsUrl(target), /MEDFLOW telemetry/);
  }
});

test("requires a fresh 256-bit hexadecimal run token", () => {
  assert.equal(validateMedflowDiagnosticsToken("a".repeat(64)), "a".repeat(64));
  for (const token of ["", "short", "z".repeat(64), "a".repeat(63), "a".repeat(65)]) {
    assert.throws(() => validateMedflowDiagnosticsToken(token), /256-bit/);
  }
});

test("projects only pool and process metrics and drops unrelated project or clinical fields", () => {
  const result = projectMedflowSyntheticDiagnostics(payload({
    patient_id: "must-not-leave-the-medflow-runtime",
    encounter: { id: "must-not-leave-the-medflow-runtime" },
    external_project: { endpoint: "https://other-project.invalid" }
  }));
  assert.deepEqual(Object.keys(result).sort(), ["environment", "postgres_pool", "process", "sampled_at"]);
  assert.deepEqual(Object.keys(result.postgres_pool).sort(), ["idle_count", "max", "total_count", "waiting_count"]);
  assert.deepEqual(Object.keys(result.process).sort(), ["cpu_microseconds", "memory_bytes", "uptime_seconds"]);
  assert.equal(JSON.stringify(result).includes("patient_id"), false);
  assert.equal(JSON.stringify(result).includes("encounter"), false);
  assert.equal(JSON.stringify(result).includes("external_project"), false);
  assert.equal(MEDFLOW_SYNTHETIC_DIAGNOSTICS_OUTPUT, "/reports/k6-user-scale-pool-diagnostics.jsonl");
});

test("rejects institutional or malformed telemetry payloads", () => {
  assert.throws(() => projectMedflowSyntheticDiagnostics({ ...payload(), environment: "INSTITUTIONAL" }), /SYNTHETIC_ONLY/);
  assert.throws(() => projectMedflowSyntheticDiagnostics({ ...payload(), postgres_pool: { max: 100, total_count: 10, idle_count: 0, waiting_count: 0 } }), /impossible pool snapshot/);
  assert.throws(() => projectMedflowSyntheticDiagnostics({ ...payload(), process: { uptime_seconds: NaN } }), /incomplete/);
});
