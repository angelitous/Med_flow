export const MEDFLOW_SYNTHETIC_DIAGNOSTICS_URL =
  "http://medflow-demo:4173/_internal/medflow/load-diagnostics";
export const MEDFLOW_SYNTHETIC_DIAGNOSTICS_OUTPUT =
  "/reports/k6-user-scale-pool-diagnostics.jsonl";

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function integer(value, label, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new TypeError("Invalid MEDFLOW synthetic diagnostics field: " + label);
  }
  return value;
}

function finite(value, label, minimum = 0) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum) {
    throw new TypeError("Invalid MEDFLOW synthetic diagnostics field: " + label);
  }
  return value;
}

export function validateMedflowDiagnosticsUrl(value) {
  if (typeof value !== "string" || value !== MEDFLOW_SYNTHETIC_DIAGNOSTICS_URL) {
    throw new Error(
      "MEDFLOW telemetry is restricted to the MEDFLOW synthetic-demo diagnostics endpoint."
    );
  }
  const target = new URL(value);
  if (
    target.protocol !== "http:" ||
    target.hostname !== "medflow-demo" ||
    target.port !== "4173" ||
    target.pathname !== "/_internal/medflow/load-diagnostics" ||
    target.username !== "" ||
    target.password !== "" ||
    target.search !== "" ||
    target.hash !== ""
  ) {
    throw new Error("MEDFLOW telemetry target is outside its isolated synthetic runtime.");
  }
  return target.toString();
}

export function validateMedflowDiagnosticsToken(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) {
    throw new Error("MEDFLOW telemetry requires a per-run 256-bit hexadecimal token.");
  }
  return value;
}

export function projectMedflowSyntheticDiagnostics(payload) {
  if (!record(payload) || payload.environment !== "SYNTHETIC_ONLY") {
    throw new Error("MEDFLOW telemetry accepts SYNTHETIC_ONLY diagnostics only.");
  }
  if (
    typeof payload.sampled_at !== "string" ||
    !Number.isFinite(Date.parse(payload.sampled_at)) ||
    !record(payload.postgres_pool) ||
    !record(payload.process) ||
    !record(payload.process.cpu_microseconds) ||
    !record(payload.process.memory_bytes)
  ) {
    throw new Error("MEDFLOW synthetic diagnostics payload is incomplete.");
  }

  const pool = payload.postgres_pool;
  const process = payload.process;
  const cpu = process.cpu_microseconds;
  const memory = process.memory_bytes;
  const max = integer(pool.max, "postgres_pool.max", 1);
  const total = integer(pool.total_count, "postgres_pool.total_count");
  const idle = integer(pool.idle_count, "postgres_pool.idle_count");
  const waiting = integer(pool.waiting_count, "postgres_pool.waiting_count");

  if (max > 20 || total > max || idle > total) {
    throw new Error("MEDFLOW synthetic diagnostics contains an impossible pool snapshot.");
  }

  return {
    environment: "SYNTHETIC_ONLY",
    sampled_at: payload.sampled_at,
    postgres_pool: {
      max,
      total_count: total,
      idle_count: idle,
      waiting_count: waiting
    },
    process: {
      uptime_seconds: finite(process.uptime_seconds, "process.uptime_seconds"),
      cpu_microseconds: {
        user: integer(cpu.user, "process.cpu_microseconds.user"),
        system: integer(cpu.system, "process.cpu_microseconds.system")
      },
      memory_bytes: {
        rss: integer(memory.rss, "process.memory_bytes.rss"),
        heap_used: integer(memory.heap_used, "process.memory_bytes.heap_used"),
        heap_total: integer(memory.heap_total, "process.memory_bytes.heap_total"),
        external: integer(memory.external, "process.memory_bytes.external"),
        array_buffers: integer(memory.array_buffers, "process.memory_bytes.array_buffers")
      }
    }
  };
}
