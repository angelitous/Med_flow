const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function parseEndpoint(value, name) {
  let url;
  try { url = new URL(value); }
  catch { throw new TypeError(name + " must be an absolute HTTPS URL"); }
  const loopbackHttp = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  if ((url.protocol !== "https:" && !loopbackHttp) || url.username || url.password || url.hash) {
    throw new TypeError(name + " must use HTTPS (HTTP is allowed only on loopback for local development)");
  }
  return url;
}

export function loadOidcBrowserConfig(env = process.env) {
  const keys = [
    "MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT",
    "MEDFLOW_OIDC_TOKEN_ENDPOINT",
    "MEDFLOW_OIDC_CLIENT_ID",
    "MEDFLOW_OIDC_REDIRECT_URI"
  ];
  const present = keys.filter(key => typeof env[key] === "string" && env[key].trim());
  if (present.length === 0) return null;
  if (present.length !== keys.length) {
    throw new TypeError("MEDFLOW browser OIDC requires authorization endpoint, token endpoint, client ID and redirect URI together");
  }

  const authorizationEndpoint = parseEndpoint(env.MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT, keys[0]);
  const tokenEndpoint = parseEndpoint(env.MEDFLOW_OIDC_TOKEN_ENDPOINT, keys[1]);
  const redirectUri = parseEndpoint(env.MEDFLOW_OIDC_REDIRECT_URI, keys[3]);
  if (redirectUri.pathname !== "/core/identity-review.html" || redirectUri.search || redirectUri.hash) {
    throw new TypeError("MEDFLOW_OIDC_REDIRECT_URI must point exactly to /core/identity-review.html without query or fragment");
  }

  const clientId = env.MEDFLOW_OIDC_CLIENT_ID.trim();
  const audience = typeof env.MEDFLOW_OIDC_AUDIENCE === "string" ? env.MEDFLOW_OIDC_AUDIENCE.trim() : "";
  if (!clientId || clientId.length > 256 || /[\s\u0000-\u001f]/.test(clientId)) {
    throw new TypeError("MEDFLOW_OIDC_CLIENT_ID is invalid");
  }
  if (!audience || audience.length > 512) {
    throw new TypeError("MEDFLOW_OIDC_AUDIENCE is required for the browser Core client");
  }

  const audienceParameter = (env.MEDFLOW_OIDC_AUTHORIZATION_AUDIENCE_PARAM || "audience").trim();
  if (!["audience", "resource"].includes(audienceParameter)) {
    throw new TypeError("MEDFLOW_OIDC_AUTHORIZATION_AUDIENCE_PARAM must be audience or resource");
  }
  const scope = (env.MEDFLOW_OIDC_SCOPE || "openid profile").trim().replace(/\s+/g, " ");
  if (!scope || scope.length > 512 || /[\u0000-\u001f]/.test(scope)) throw new TypeError("MEDFLOW_OIDC_SCOPE is invalid");

  return Object.freeze({
    authorization_endpoint: authorizationEndpoint.toString(),
    token_endpoint: tokenEndpoint.toString(),
    client_id: clientId,
    redirect_uri: redirectUri.toString(),
    audience,
    audience_parameter: audienceParameter,
    scope
  });
}
