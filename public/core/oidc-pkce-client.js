const DEFAULT_STORAGE_PREFIX = "medflow.identity-review";

function storageKeys(prefix = DEFAULT_STORAGE_PREFIX) {
  if (typeof prefix !== "string" || !/^[A-Za-z0-9._-]{3,96}$/.test(prefix)) {
    throw new TypeError("A valid OIDC storage prefix is required");
  }
  return {
    state: prefix + ".oauth-state",
    verifier: prefix + ".pkce-verifier"
  };
}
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
      redirect.search || redirect.hash || !["/core/identity-review.html", "/core/institution-setup.html", "/core/piset.html", "/core/clinical-review.html"].includes(redirect.pathname)) {
    throw new TypeError("The OIDC redirect URI must be HTTPS and point to a supported MEDFLOW callback path");
  }
}

export async function createPkceAuthorizationUrl(config, {
  storage = globalThis.sessionStorage,
  cryptoApi = globalThis.crypto,
  storagePrefix = DEFAULT_STORAGE_PREFIX
} = {}) {
  validateConfig(config);
  assertStorage(storage);
  const keys = storageKeys(storagePrefix);
  if (!cryptoApi?.getRandomValues || !cryptoApi?.subtle?.digest) {
    throw new TypeError("Web Crypto with SHA-256 support is required");
  }

  const state = randomBase64Url(32, cryptoApi);
  const verifier = randomBase64Url(64, cryptoApi);
  const challenge = await createChallenge(verifier, cryptoApi);
  storage.setItem(keys.state, state);
  storage.setItem(keys.verifier, verifier);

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
  fetchImpl = globalThis.fetch,
  storagePrefix = DEFAULT_STORAGE_PREFIX
}) {
  validateConfig(config);
  assertStorage(storage);
  const keys = storageKeys(storagePrefix);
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

  const expectedState = storage.getItem(keys.state);
  const verifier = storage.getItem(keys.verifier);
  storage.removeItem(keys.state);
  storage.removeItem(keys.verifier);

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
