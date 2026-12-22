import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { webcrypto } from "node:crypto";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createPkceAuthorizationUrl, redeemPkceAuthorizationCode } from "../../public/core/oidc-pkce-client.js";
import { createOidcAccessTokenVerifier } from "../../src/infrastructure/identity/oidc-access-token.js";

const CLIENT_ID = "medflow-synthetic-spa";
const ISSUER = "https://issuer.synthetic.medflow.test/";
const AUDIENCE = "https://api.medflow.synthetic.test";
const CALLBACK = "https://medflow.synthetic.test/core/identity-review.html";
const SUBJECT = "synthetic-reviewer-001";

class MemoryStorage {
  #values = new Map();
  getItem(key) { return this.#values.has(key) ? this.#values.get(key) : null; }
  setItem(key, value) { this.#values.set(key, String(value)); }
  removeItem(key) { this.#values.delete(key); }
  has(key) { return this.#values.has(key); }
}

function pkceS256(verifier) {
  return createHash("sha256").update(verifier).digest("base64url");
}

async function createSyntheticProvider() {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = await exportJWK(publicKey);
  jwk.kid = "medflow-synthetic-rsa-1";
  jwk.use = "sig";
  jwk.alg = "RS256";
  const codes = new Map();
  let tokenRequests = 0;
  let invalidPkceAttempts = 0;
  let callbackOrigin = null;

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/authorize") {
      const params = url.searchParams;
      const redirectUri = params.get("redirect_uri");
      const challenge = params.get("code_challenge");
      if (params.get("response_type") !== "code" ||
          params.get("client_id") !== CLIENT_ID ||
          params.get("code_challenge_method") !== "S256" ||
          !/^[A-Za-z0-9_-]{43}$/.test(challenge || "") ||
          !params.get("state") ||
          !redirectUri || new URL(redirectUri).href !== CALLBACK) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_request" }));
        return;
      }
      callbackOrigin = new URL(redirectUri).origin;
      const code = randomUUID();
      codes.set(code, {
        challenge,
        clientId: params.get("client_id"),
        redirectUri
      });
      const callback = new URL(redirectUri);
      callback.searchParams.set("code", code);
      callback.searchParams.set("state", params.get("state"));
      res.writeHead(302, { location: callback.toString(), "cache-control": "no-store" });
      res.end();
      return;
    }

    if (req.method === "OPTIONS" && url.pathname === "/token") {
      res.writeHead(204, {
        "access-control-allow-origin": callbackOrigin || CALLBACK.split("/core/")[0],
        "access-control-allow-methods": "POST, OPTIONS",
        "access-control-allow-headers": "content-type",
        "vary": "Origin"
      });
      res.end();
      return;
    }

    if (req.method === "POST" && url.pathname === "/token") {
      tokenRequests += 1;
      const origin = req.headers.origin;
      if (origin && origin !== callbackOrigin) {
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_origin" }));
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      const code = form.get("code");
      const record = codes.get(code);
      const verifier = form.get("code_verifier");
      const valid = form.get("grant_type") === "authorization_code" &&
        !form.has("client_secret") &&
        form.get("client_id") === CLIENT_ID &&
        record && record.clientId === CLIENT_ID &&
        form.get("redirect_uri") === record.redirectUri &&
        typeof verifier === "string" &&
        pkceS256(verifier) === record.challenge;
      if (!valid) {
        invalidPkceAttempts += 1;
        if (record) codes.delete(code);
        res.writeHead(400, {
          "content-type": "application/json",
          "access-control-allow-origin": origin || callbackOrigin || CALLBACK.split("/core/")[0],
          "cache-control": "no-store",
          "vary": "Origin"
        });
        res.end(JSON.stringify({ error: "invalid_grant" }));
        return;
      }
      codes.delete(code);
      const issuedAt = Math.floor(Date.now() / 1000);
      const accessToken = await new SignJWT({ client_id: CLIENT_ID })
        .setProtectedHeader({ alg: "RS256", typ: "at+jwt", kid: jwk.kid })
        .setIssuer(ISSUER)
        .setSubject(SUBJECT)
        .setAudience(AUDIENCE)
        .setJti(randomUUID())
        .setIssuedAt(issuedAt)
        .setExpirationTime(issuedAt + 300)
        .sign(privateKey);
      res.writeHead(200, {
        "content-type": "application/json",
        "access-control-allow-origin": origin || callbackOrigin || CALLBACK.split("/core/")[0],
        "cache-control": "no-store",
        "vary": "Origin"
      });
      res.end(JSON.stringify({ access_token: accessToken, token_type: "Bearer", expires_in: 300 }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const origin = "http://127.0.0.1:" + address.port;
  return {
    server,
    config: {
      authorization_endpoint: origin + "/authorize",
      token_endpoint: origin + "/token",
      client_id: CLIENT_ID,
      redirect_uri: CALLBACK,
      audience: AUDIENCE,
      audience_parameter: "audience",
      scope: "openid profile"
    },
    jwksResolver: createLocalJWKSet({ keys: [jwk] }),
    get tokenRequests() { return tokenRequests; },
    get invalidPkceAttempts() { return invalidPkceAttempts; }
  };
}

test("synthetic OIDC authorization-code + PKCE flow issues a Core-verifiable access token", async t => {
  const provider = await createSyntheticProvider();
  t.after(() => new Promise(resolve => provider.server.close(resolve)));
  const storage = new MemoryStorage();
  const authorizationUrl = await createPkceAuthorizationUrl(provider.config, {
    storage,
    cryptoApi: webcrypto
  });
  const authorization = new URL(authorizationUrl);
  assert.equal(authorization.searchParams.get("audience"), AUDIENCE);
  assert.equal(authorization.searchParams.get("scope"), "openid profile");
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  const authorizationResponse = await fetch(authorizationUrl, { redirect: "manual" });
  assert.equal(authorizationResponse.status, 302);
  const callbackUrl = authorizationResponse.headers.get("location");
  assert.ok(callbackUrl);
  const callback = new URL(callbackUrl);
  assert.equal(callback.origin, new URL(CALLBACK).origin);
  assert.ok(callback.searchParams.get("code"));
  assert.ok(callback.searchParams.get("state"));

  const session = await redeemPkceAuthorizationCode({
    callbackUrl,
    config: provider.config,
    storage,
    fetchImpl: async (url, options) => {
      const response = await fetch(url, {
        ...options,
        headers: { ...options.headers, origin: new URL(CALLBACK).origin }
      });
      assert.equal(response.headers.get("access-control-allow-origin"), new URL(CALLBACK).origin);
      return response;
    }
  });
  assert.ok(session.accessToken);
  assert.ok(session.expiresAt > Date.now());
  assert.equal(storage.has("medflow.identity-review.oauth-state"), false);
  assert.equal(storage.has("medflow.identity-review.pkce-verifier"), false);
  assert.equal(provider.tokenRequests, 1);
  assert.equal(provider.invalidPkceAttempts, 0);

  const verifier = createOidcAccessTokenVerifier({
    issuer: ISSUER,
    audience: AUDIENCE,
    jwksResolver: provider.jwksResolver
  });
  const identity = await verifier(session.accessToken);
  assert.equal(identity.issuer, ISSUER);
  assert.equal(identity.subject, SUBJECT);
  assert.equal(identity.clientId, CLIENT_ID);
  assert.ok(identity.tokenJti);
});

test("OIDC callback state mismatch is rejected before the token endpoint is called", async t => {
  const provider = await createSyntheticProvider();
  t.after(() => new Promise(resolve => provider.server.close(resolve)));
  const storage = new MemoryStorage();
  const authorizationUrl = await createPkceAuthorizationUrl(provider.config, { storage, cryptoApi: webcrypto });
  const response = await fetch(authorizationUrl, { redirect: "manual" });
  const callback = new URL(response.headers.get("location"));
  callback.searchParams.set("state", "attacker-controlled-state");

  await assert.rejects(
    redeemPkceAuthorizationCode({ callbackUrl: callback.toString(), config: provider.config, storage, fetchImpl: fetch }),
    /state validation failed/
  );
  assert.equal(provider.tokenRequests, 0);
  assert.equal(storage.has("medflow.identity-review.oauth-state"), false);
  assert.equal(storage.has("medflow.identity-review.pkce-verifier"), false);
});

test("OIDC token endpoint rejects a verifier that does not match the authorization challenge", async t => {
  const provider = await createSyntheticProvider();
  t.after(() => new Promise(resolve => provider.server.close(resolve)));
  const storage = new MemoryStorage();
  const authorizationUrl = await createPkceAuthorizationUrl(provider.config, { storage, cryptoApi: webcrypto });
  const response = await fetch(authorizationUrl, { redirect: "manual" });
  const callbackUrl = response.headers.get("location");
  const originalFetch = async (url, options) => {
    const body = new URLSearchParams(options.body);
    body.set("code_verifier", "A".repeat(64));
    return fetch(url, { ...options, body: body.toString() });
  };

  await assert.rejects(
    redeemPkceAuthorizationCode({ callbackUrl, config: provider.config, storage, fetchImpl: originalFetch }),
    /token exchange failed/
  );
  assert.equal(provider.tokenRequests, 1);
  assert.equal(provider.invalidPkceAttempts, 1);
});

test("OIDC callback refuses a different origin or redirect path", async () => {
  const storage = new MemoryStorage();
  await assert.rejects(
    redeemPkceAuthorizationCode({
      callbackUrl: "https://attacker.example/core/identity-review.html?code=123&state=xyz",
      config: {
        authorization_endpoint: "https://issuer.example/authorize",
        token_endpoint: "https://issuer.example/token",
        client_id: CLIENT_ID,
        redirect_uri: CALLBACK,
        audience: AUDIENCE,
        scope: "openid"
      },
      storage,
      fetchImpl: fetch
    }),
    /callback URI mismatch/
  );
});


test("institution setup redirect uses the same PKCE state and exact callback validation", async () => {
  const config = {
    authorization_endpoint: "https://id.synthetic.medflow.test/authorize",
    token_endpoint: "https://id.synthetic.medflow.test/token",
    client_id: CLIENT_ID,
    redirect_uri: "https://medflow.synthetic.test/core/institution-setup.html",
    audience: AUDIENCE,
    audience_parameter: "audience",
    scope: "openid profile"
  };
  const storage = new MemoryStorage();
  const authorizationUrl = new URL(await createPkceAuthorizationUrl(config, {
    storage,
    cryptoApi: webcrypto
  }));
  assert.equal(authorizationUrl.searchParams.get("redirect_uri"), config.redirect_uri);
  assert.equal(authorizationUrl.searchParams.get("code_challenge_method"), "S256");

  const callback = new URL(config.redirect_uri);
  callback.searchParams.set("code", "synthetic-setup-authorization-code");
  callback.searchParams.set("state", authorizationUrl.searchParams.get("state"));
  const session = await redeemPkceAuthorizationCode({
    callbackUrl: callback.toString(),
    config,
    storage,
    fetchImpl: async (_url, init) => {
      assert.equal(init.credentials, "omit");
      return new Response(JSON.stringify({
        access_token: "aaa.bbb.ccc",
        token_type: "Bearer",
        expires_in: 300
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  assert.equal(session.accessToken, "aaa.bbb.ccc");

  const wrongCallback = new URL("https://medflow.synthetic.test/core/identity-review.html");
  wrongCallback.searchParams.set("code", "wrong-page-code");
  wrongCallback.searchParams.set("state", "state");
  await assert.rejects(() => redeemPkceAuthorizationCode({
    callbackUrl: wrongCallback.toString(),
    config,
    storage: new MemoryStorage(),
    fetchImpl: async () => { throw new Error("must not exchange a mismatched callback"); }
  }), /callback URI mismatch/);
});

test("PISET browser client accepts its exact callback URI using PKCE S256", async () => {
  const config = {
    authorization_endpoint: "https://id.synthetic.medflow.test/authorize",
    token_endpoint: "https://id.synthetic.medflow.test/token",
    client_id: CLIENT_ID,
    redirect_uri: "https://medflow.synthetic.test/core/piset.html",
    audience: AUDIENCE,
    audience_parameter: "audience",
    scope: "openid profile"
  };
  const storage = new MemoryStorage();
  const authorizationUrl = new URL(await createPkceAuthorizationUrl(config, {
    storage,
    cryptoApi: webcrypto
  }));
  assert.equal(authorizationUrl.searchParams.get("redirect_uri"), config.redirect_uri);
  assert.equal(authorizationUrl.searchParams.get("code_challenge_method"), "S256");
  assert.ok(storage.has("medflow.identity-review.oauth-state"));
  assert.ok(storage.has("medflow.identity-review.pkce-verifier"));
});


test("clinical review callback uses an isolated PKCE storage namespace", async () => {
  const config = {
    authorization_endpoint: "https://id.synthetic.medflow.test/authorize",
    token_endpoint: "https://id.synthetic.medflow.test/token",
    client_id: CLIENT_ID,
    redirect_uri: "https://medflow.synthetic.test/core/clinical-review.html",
    audience: AUDIENCE,
    audience_parameter: "audience",
    scope: "openid profile"
  };
  const storage = new MemoryStorage();
  const storagePrefix = "medflow.clinical-review";
  const authorizationUrl = new URL(await createPkceAuthorizationUrl(config, {
    storage,
    cryptoApi: webcrypto,
    storagePrefix
  }));
  assert.equal(authorizationUrl.searchParams.get("redirect_uri"), config.redirect_uri);
  assert.ok(storage.has(storagePrefix + ".oauth-state"));
  assert.ok(storage.has(storagePrefix + ".pkce-verifier"));
  assert.equal(storage.has("medflow.identity-review.oauth-state"), false);
  assert.equal(storage.has("medflow.identity-review.pkce-verifier"), false);

  const callback = new URL(config.redirect_uri);
  callback.searchParams.set("code", "synthetic-clinical-authorization-code");
  callback.searchParams.set("state", authorizationUrl.searchParams.get("state"));
  const session = await redeemPkceAuthorizationCode({
    callbackUrl: callback.toString(),
    config,
    storage,
    storagePrefix,
    fetchImpl: async (_url, init) => {
      const form = new URLSearchParams(init.body);
      assert.equal(form.get("client_id"), CLIENT_ID);
      assert.equal(form.get("redirect_uri"), config.redirect_uri);
      assert.ok(form.get("code_verifier"));
      assert.equal(init.credentials, "omit");
      return new Response(JSON.stringify({
        access_token: "aaa.bbb.ccc",
        token_type: "Bearer",
        expires_in: 300
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });
  assert.equal(session.accessToken, "aaa.bbb.ccc");
  assert.equal(storage.has(storagePrefix + ".oauth-state"), false);
  assert.equal(storage.has(storagePrefix + ".pkce-verifier"), false);
});
