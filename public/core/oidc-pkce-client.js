const STATE_KEY = "medflow.identity-review.oauth-state";
const VERIFIER_KEY = "medflow.identity-review.pkce-verifier";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function assertStorage(storage) {
  if (!storage || typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" || typeof storage.removeItem !== "function") {
    throw new TypeError("A session-like storage adapter is required");
  }
}

function assertEndpoint(value, name) {
  let url;
  try { url = new URL(value); }
  catch { throw new TypeError(name + " must be an absolute URL"); }
  const loopbackHttp = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
  if ((url.protocol !== "https:" && !loopbackHttp) || url.username || url.password || url.hash) {
    throw new TypeError(name + " must use HTTPS (HTTP is allowed only on loopback)");
  }
  return url;
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function randomBase64Url(size, cryptoApi) {
  const bytes = new Uint8Array(size);
  cryptoApi.getRandomValues(bytes);
  return base64Url(bytes);
}

async function createChallenge(verifier, cryptoApi) {
  const digest = await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function validateConfig(config) {
  if (!config || typeof config.client_id !== "string" || !config.client_id ||
      typeof config.redirect_uri !== "string" || typeof config.scope !== "string") {
    throw new TypeError("Incomplete OIDC public-client configuration");
  }
  assertEndpoint(config.authorization_endpoint, "authorization endpoint");
  assertEndpoint(config.token_endpoint, "token endpoint");
  const redirect = new URL(config.redirect_uri);
  const loopbackHttp = redirect.protocol === "http:" && LOOPBACK_HOSTS.has(redirect.hostname);
  if ((redirect.protocol !== "https:" && !loopbackHttp) || redirect.username || redirect.password ||
      redirect.search || redirect.hash || !["/core/identity-review.html", "/core/institution-setup.html", "/core/piset.html", "/core/clinical-workspace.html"].includes(redirect.pathname)) {
    throw new TypeError("The OIDC redirect URI must be HTTPS and point to a supported MEDFLOW callback path");
  }
}

export async function createPkceAuthorizationUrl(config, {
  storage = globalThis.sessionStorage,
  cryptoApi = globalThis.crypto
} = {}) {
  validateConfig(config);
  assertStorage(storage);
  if (!cryptoApi?.getRandomValues || !cryptoApi?.subtle?.digest) {
    throw new TypeError("Web Crypto with SHA-256 support is required");
  }

  const state = randomBase64Url(32, cryptoApi);
  const verifier = randomBase64Url(64, cryptoApi);
  const challenge = await createChallenge(verifier, cryptoApi);
  storage.setItem(STATE_KEY, state);
  storage.setItem(VERIFIER_KEY, verifier);

  const authorization = assertEndpoint(config.authorization_endpoint, "authorization endpoint");
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("client_id", config.client_id);
  authorization.searchParams.set("redirect_uri", config.redirect_uri);
  authorization.searchParams.set("scope", config.scope);
  authorization.searchParams.set("state", state);
  authorization.searchParams.set("code_challenge", challenge);
  authorization.searchParams.set("code_challenge_method", "S256");
  if (config.audience) {
    const parameter = config.audience_parameter || "audience";
    if (!["audience", "resource"].includes(parameter)) throw new TypeError("Unsupported authorization audience parameter");
    authorization.searchParams.set(parameter, config.audience);
  }
  return authorization.toString();
}

export async function redeemPkceAuthorizationCode({
  callbackUrl,
  config,
  storage = globalThis.sessionStorage,
  fetchImpl = globalThis.fetch
}) {
  validateConfig(config);
  assertStorage(storage);
  if (typeof fetchImpl !== "function") throw new TypeError("A fetch implementation is required");

  const callback = new URL(callbackUrl);
  const expectedCallback = new URL(config.redirect_uri);
  if (callback.origin !== expectedCallback.origin || callback.pathname !== expectedCallback.pathname ||
      callback.hash || callback.username || callback.password) {
    throw new Error("OIDC callback URI mismatch");
  }

  const code = callback.searchParams.get("code");
  const returnedState = callback.searchParams.get("state");
  const providerError = callback.searchParams.get("error");
  if (!code && !providerError) return null;

  const expectedState = storage.getItem(STATE_KEY);
  const verifier = storage.getItem(VERIFIER_KEY);
  storage.removeItem(STATE_KEY);
  storage.removeItem(VERIFIER_KEY);

  if (!expectedState || !verifier || !returnedState || returnedState !== expectedState) {
    throw new Error("OIDC state validation failed");
  }
  if (providerError) throw new Error("OIDC authorization failed: " + providerError);
  if (!code || code.length > 2048) throw new Error("OIDC authorization code is invalid");

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: config.client_id,
    code,
    redirect_uri: config.redirect_uri,
    code_verifier: verifier
  });
  const response = await fetchImpl(config.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    mode: "cors",
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer"
  });
  const tokenPayload = await response.json().catch(() => ({}));
  if (!response.ok || typeof tokenPayload.access_token !== "string" ||
      !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(tokenPayload.access_token) ||
      tokenPayload.token_type?.toLowerCase() !== "bearer" ||
      !Number.isFinite(Number(tokenPayload.expires_in)) || Number(tokenPayload.expires_in) <= 0) {
    throw new Error("OIDC token exchange failed; verify PKCE, public-client registration and token endpoint CORS");
  }

  return Object.freeze({
    accessToken: tokenPayload.access_token,
    expiresAt: Date.now() + Number(tokenPayload.expires_in) * 1000
  });
}


const CLINICAL_WORKSPACE_OIDC_STATE_KEY = "medflow.clinical-workspace.oidc.state.v1";
const CLINICAL_WORKSPACE_OIDC_VERIFIER_KEY = "medflow.clinical-workspace.oidc.verifier.v1";
const CLINICAL_WORKSPACE_OIDC_NONCE_KEY = "medflow.clinical-workspace.oidc.nonce.v1";

function clinicalWorkspaceBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function clinicalWorkspaceRandomString(length = 64) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return clinicalWorkspaceBase64Url(bytes);
}

async function clinicalWorkspacePkceChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return clinicalWorkspaceBase64Url(new Uint8Array(digest));
}

function clinicalWorkspaceValidateCallback(config) {
  const redirectUri = new URL(config.redirectUri);
  if (redirectUri.origin !== window.location.origin ||
      redirectUri.pathname !== "/core/clinical-workspace.html" ||
      redirectUri.search || redirectUri.hash) {
    throw new Error("OIDC redirect URI is not the registered clinical workspace callback");
  }
}

export async function beginClinicalWorkspaceLogin(config) {
  if (!config || typeof config !== "object") throw new Error("OIDC browser configuration is missing");
  if (!config.authorizationEndpoint || !config.clientId || !config.redirectUri || !config.tokenEndpoint) {
    throw new Error("OIDC configuration must include authorizationEndpoint, tokenEndpoint, clientId and redirectUri");
  }
  clinicalWorkspaceValidateCallback(config);
  const state = clinicalWorkspaceRandomString(32);
  const nonce = clinicalWorkspaceRandomString(32);
  const verifier = clinicalWorkspaceRandomString(64);
  const challenge = await clinicalWorkspacePkceChallenge(verifier);
  sessionStorage.setItem(CLINICAL_WORKSPACE_OIDC_STATE_KEY, state);
  sessionStorage.setItem(CLINICAL_WORKSPACE_OIDC_VERIFIER_KEY, verifier);
  sessionStorage.setItem(CLINICAL_WORKSPACE_OIDC_NONCE_KEY, nonce);

  const authorizationUrl = new URL(config.authorizationEndpoint);
  authorizationUrl.searchParams.set("response_type", "code");
  authorizationUrl.searchParams.set("client_id", config.clientId);
  authorizationUrl.searchParams.set("redirect_uri", config.redirectUri);
  authorizationUrl.searchParams.set("scope", config.scope || "openid profile");
  authorizationUrl.searchParams.set("state", state);
  authorizationUrl.searchParams.set("nonce", nonce);
  authorizationUrl.searchParams.set("code_challenge", challenge);
  authorizationUrl.searchParams.set("code_challenge_method", "S256");
  window.location.assign(authorizationUrl.toString());
}

function clinicalWorkspaceDecodeJwtPayload(token) {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("OIDC id_token is not a JWT");
  const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return JSON.parse(decodeURIComponent(Array.prototype.map.call(atob(padded), c =>
    "%" + c.charCodeAt(0).toString(16).padStart(2, "0")
  ).join("")));
}

export async function completeClinicalWorkspaceLogin(config) {
  clinicalWorkspaceValidateCallback(config);
  const url = new URL(window.location.href);
  const providerError = url.searchParams.get("error");
  if (providerError) {
    const description = url.searchParams.get("error_description") || providerError;
    history.replaceState({}, document.title, url.pathname);
    sessionStorage.removeItem(CLINICAL_WORKSPACE_OIDC_STATE_KEY);
    sessionStorage.removeItem(CLINICAL_WORKSPACE_OIDC_VERIFIER_KEY);
    sessionStorage.removeItem(CLINICAL_WORKSPACE_OIDC_NONCE_KEY);
    throw new Error("OIDC authorization failed: " + description);
  }
  const code = url.searchParams.get("code");
  if (!code) return null;

  const returnedState = url.searchParams.get("state");
  const expectedState = sessionStorage.getItem(CLINICAL_WORKSPACE_OIDC_STATE_KEY);
  const verifier = sessionStorage.getItem(CLINICAL_WORKSPACE_OIDC_VERIFIER_KEY);
  const expectedNonce = sessionStorage.getItem(CLINICAL_WORKSPACE_OIDC_NONCE_KEY);
  history.replaceState({}, document.title, url.pathname);
  sessionStorage.removeItem(CLINICAL_WORKSPACE_OIDC_STATE_KEY);
  sessionStorage.removeItem(CLINICAL_WORKSPACE_OIDC_VERIFIER_KEY);
  sessionStorage.removeItem(CLINICAL_WORKSPACE_OIDC_NONCE_KEY);

  if (!expectedState || !returnedState || returnedState !== expectedState || !verifier || !expectedNonce) {
    throw new Error("OIDC state or PKCE verifier is missing or does not match this browser session");
  }

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: config.redirectUri,
    client_id: config.clientId,
    code_verifier: verifier
  });
  const response = await fetch(config.tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: tokenBody.toString(),
    credentials: "omit",
    cache: "no-store"
  });
  if (!response.ok) throw new Error("OIDC token exchange failed with HTTP " + response.status);
  const tokens = await response.json();
  if (typeof tokens.access_token !== "string" || tokens.access_token.length < 20) {
    throw new Error("OIDC token response did not contain an access_token");
  }
  if (typeof tokens.id_token !== "string") {
    throw new Error("OIDC token response did not contain an id_token");
  }
  const claims = clinicalWorkspaceDecodeJwtPayload(tokens.id_token);
  if (claims.nonce !== expectedNonce) throw new Error("OIDC nonce validation failed");
  if (config.issuer && claims.iss !== config.issuer) throw new Error("OIDC issuer does not match configured issuer");
  if (!claims.aud || !(Array.isArray(claims.aud) ? claims.aud.includes(config.clientId) : claims.aud === config.clientId)) {
    throw new Error("OIDC audience does not match this client");
  }
  return {
    accessToken: tokens.access_token,
    tokenType: tokens.token_type || "Bearer",
    expiresIn: Number.isFinite(Number(tokens.expires_in)) ? Number(tokens.expires_in) : null
  };
}
