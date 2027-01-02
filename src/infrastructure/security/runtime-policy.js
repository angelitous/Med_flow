const CORE_ASSETS = new Set([
  "core/identity-review.html",
  "core/identity-review.css",
  "core/identity-review.js",
  "core/institution-setup.html",
  "core/institution-setup.css",
  "core/institution-setup.js",
  "core/oidc-pkce-client.js",
  "core/piset.html",
  "core/piset.css",
  "core/piset.js",
  "core/workforce.html",
  "core/workforce.css",
  "core/workforce.js",
  "core/clinical-documentation.html",
  "core/clinical-documentation.css",
  "core/clinical-documentation.js",
  "core/clinical-documentation.webmanifest",
  "core/clinical-documentation-icon.svg",
  "core/clinical-documentation-sw.js"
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
      "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'none'; img-src 'self' data:; " +
      "font-src 'self' data:; connect-src 'self' https:; form-action 'self' https:; " +
      "base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
  } else if (mode === "demo") {
    headers["permissions-policy"] = "camera=(), microphone=(self), geolocation=()";
    headers["content-security-policy"] =
      "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'none'; " +
      "img-src 'self' data:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self'; " +
      "form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'";
  }
  return Object.freeze(headers);
}

export function statusForError(error) {
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599) return error.status;
  if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return 404;
  if (error instanceof URIError) return 400;
  return 500;
}
