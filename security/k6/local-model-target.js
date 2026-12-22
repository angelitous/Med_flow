function isPrivateIpv4(host) {
  const octets = host.split(".").map(Number);
  if (octets.length !== 4 || octets.some(value => !Number.isInteger(value) || value < 0 || value > 255)) {
    return false;
  }
  return octets[0] === 10 ||
    octets[0] === 127 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168);
}

/** Restrict performance tests to loopback/private/local inference targets. */
export function assertPrivateModelTarget(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("MEDFLOW_MODEL_BASE_URL must be a valid URL");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const approvedHostname = new Set([
    "localhost",
    "127.0.0.1",
    "::1",
    "medflow-model-runtime",
    "model-runtime",
    "vllm",
    "ollama",
    "host.docker.internal"
  ]).has(host);
  const approvedSuffix = host.endsWith(".internal") || host.endsWith(".local");
  const approvedAddress = isPrivateIpv4(host) || host === "::1" ||
    (host.includes(":") && /^(fc|fd)/i.test(host));

  if (!approvedHostname && !approvedSuffix && !approvedAddress) {
    throw new Error("Model load tests may target only loopback or private/local inference hosts; public hosts are blocked");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
    throw new Error("MEDFLOW_MODEL_BASE_URL must be an origin without credentials, path, query parameters or fragments");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("MEDFLOW_MODEL_BASE_URL must use HTTP or HTTPS");
  }
  return parsed.origin.replace(/\/$/, "");
}
