const CORE_ASSETS = new Set([
  "core/identity-review.html",
  "core/identity-review.css",
  "core/identity-review.js",
  "core/institution-setup.html",
  "core/institution-setup.css",
  "core/institution-setup.js",
  "core/oidc-pkce-client.js"
]);

export function resolveRuntimeMode(env = process.env) {
  const configured = typeof env.MEDFLOW_RUNTIME_MODE === "string" ? env.MEDFLOW_RUNTIME_MODE.trim() : "";
  const databaseConfigured = typeof env.MEDFLOW_DATABASE_URL === "string" && env.MEDFLOW_DATABASE_URL.trim().length > 0;
  const mode = configured || (env.NODE_ENV === "production" || databaseConfigured ? "institutional" : "demo");
  if (!["demo", "institutional"].includes(mode)) throw new TypeError("MEDFLOW_RUNTIME_MODE must be demo or institutional");
  if (mode === "demo" && (env.NODE_ENV === "production" || databaseConfigured)) {
    throw new Error("The synthetic demo runtime cannot run in production or alongside a clinical database");
  }
  if (mode === "institutional" && !databaseConfigured) throw new Error("Institutional runtime requires MEDFLOW_DATABASE_URL");
  return mode;
}

export function isInstitutionalStaticAsset(pathname) {
  if (typeof pathname !== "string") return false;
  let normalized = pathname;
  while (normalized.startsWith("/")) normalized = normalized.slice(1);
  return CORE_ASSETS.has(normalized);
}

export function securityHeadersFor(mode) {
  const headers = {
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    "cross-origin-opener-policy": "same-origin",
    "cross-origin-resource-policy": "same-origin"
  };
  if (mode === "institutional") {
    headers["content-security-policy"] =
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
      "font-src 'self' data:; connect-src 'self' https:; form-action 'self' https:; " +
      "base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
  } else {
    // Demo screens use a small number of inline style attributes for layout,
    // but all executable JavaScript remains same-origin and no eval is allowed.
    headers["content-security-policy"] =
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
      "font-src 'self' data:; connect-src 'self'; form-action 'self'; " +
      "base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
  }
  return Object.freeze(headers);
}
