const port = Number(process.env.MEDFLOW_PARTNER_WORKER_HEALTH_PORT || 4190);
if (!Number.isInteger(port) || port < 1024 || port > 65535) process.exit(1);
try {
  const response = await fetch("http://127.0.0.1:" + port + "/readyz", {
    signal: AbortSignal.timeout(2000),
    redirect: "error",
    cache: "no-store"
  });
  process.exit(response.ok ? 0 : 1);
} catch {
  process.exit(1);
}
