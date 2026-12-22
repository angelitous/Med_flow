const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const FHIR_PROTOCOLS = new Set(["fhir-r4", "fhir-r4b", "fhir-r5"]);

function parseFhirBaseUrl(baseUrl, allowedOrigins, allowInsecureLoopback) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new TypeError("FHIR base URL must be an absolute URL");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new TypeError("FHIR base URL must not contain credentials, query parameters or fragments");
  }
  const loopbackHttp = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname) && allowInsecureLoopback;
  if (url.protocol !== "https:" && !loopbackHttp) {
    throw new TypeError("FHIR discovery requires HTTPS; HTTP is permitted only for explicit loopback tests");
  }

  const allowed = new Set((allowedOrigins || []).map(value => {
    try { return new URL(value).origin; }
    catch { return ""; }
  }));
  if (!allowed.has(url.origin)) {
    throw new Error("FHIR endpoint origin is not allowlisted by the institutional profile");
  }
  return url;
}

async function readBoundedResponseBody(response, maxResponseBytes) {
  if (!response.body || typeof response.body.getReader !== "function") {
    throw new Error("FHIR capability endpoint did not provide a readable response stream");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        throw new Error("FHIR capability endpoint returned an invalid response chunk");
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxResponseBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("FHIR CapabilityStatement exceeds the configured response limit");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, totalBytes).toString("utf8");
}

function readInteractions(resource) {
  return Array.isArray(resource?.interaction)
    ? [...new Set(resource.interaction.map(item => item?.code).filter(code => typeof code === "string"))]
    : [];
}

export async function probeFhirCapability({
  baseUrl,
  allowedOrigins,
  fetchImpl = globalThis.fetch,
  timeoutMs = 5000,
  maxResponseBytes = 1024 * 1024,
  allowInsecureLoopback = false
}) {
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 250 || timeoutMs > 30000) {
    throw new TypeError("timeoutMs must be between 250 and 30000");
  }
  if (!Number.isInteger(maxResponseBytes) || maxResponseBytes < 1024 || maxResponseBytes > 4 * 1024 * 1024) {
    throw new TypeError("maxResponseBytes must be between 1024 and 4194304");
  }

  const base = parseFhirBaseUrl(baseUrl, allowedOrigins, allowInsecureLoopback);
  const normalizedBase = base.toString().endsWith("/") ? base.toString() : base.toString() + "/";
  const metadataUrl = new URL("metadata", normalizedBase);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("FHIR capability probe timed out")), timeoutMs);

  try {
    const response = await fetchImpl(metadataUrl, {
      method: "GET",
      headers: { accept: "application/fhir+json, application/json;q=0.9" },
      redirect: "error",
      cache: "no-store",
      signal: controller.signal
    });
    if (!response || response.status !== 200 || !response.ok) {
      throw new Error("FHIR capability endpoint did not return HTTP 200");
    }
    const contentType = (response.headers?.get("content-type") || "").toLowerCase();
    if (!contentType.includes("application/fhir+json") && !contentType.includes("application/json")) {
      throw new Error("FHIR capability endpoint returned an unsupported content type");
    }
    const contentLength = Number(response.headers?.get("content-length") || 0);
    if (Number.isFinite(contentLength) && contentLength > maxResponseBytes) {
      throw new Error("FHIR CapabilityStatement exceeds the configured response limit");
    }
    const body = await readBoundedResponseBody(response, maxResponseBytes);

    let statement;
    try { statement = JSON.parse(body); }
    catch { throw new Error("FHIR capability endpoint did not return valid JSON"); }
    if (statement?.resourceType !== "CapabilityStatement") {
      throw new Error("FHIR metadata response is not a CapabilityStatement");
    }
    if (typeof statement.fhirVersion !== "string" || !Array.isArray(statement.rest)) {
      throw new Error("FHIR CapabilityStatement is missing fhirVersion or REST capabilities");
    }

    const resources = [];
    for (const rest of statement.rest) {
      for (const resource of rest?.resource || []) {
        if (typeof resource?.type !== "string") continue;
        resources.push({
          type: resource.type,
          interactions: readInteractions(resource)
        });
      }
    }
    const resourceTypes = [...new Set(resources.map(resource => resource.type))].sort();
    return {
      evidence_type: "technical_discovery_only",
      resource_type: statement.resourceType,
      fhir_version: statement.fhirVersion,
      software_name: typeof statement.software?.name === "string" ? statement.software.name : null,
      implementation_description: typeof statement.implementation?.description === "string"
        ? statement.implementation.description.slice(0, 240)
        : null,
      resource_types: resourceTypes,
      resources,
      writes_attempted: false,
      patient_data_requested: false,
      authentication_used: false,
      endpoint_origin: base.origin
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function isFhirProtocol(protocol) {
  return FHIR_PROTOCOLS.has(protocol);
}
