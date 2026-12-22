import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { generateKeyPair, SignJWT } from "jose";
import {
  createOidcAccessTokenVerifier,
  extractBearerToken
} from "../../src/infrastructure/identity/oidc-access-token.js";

const issuer = "https://issuer.medflow.test/";
const audience = "https://api.medflow.test";

async function fixture({ maxTokenLifetimeSeconds = 3600 } = {}) {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const verify = createOidcAccessTokenVerifier({
    issuer,
    audience,
    jwksUrl: "https://issuer.medflow.test/.well-known/jwks.json",
    maxTokenLifetimeSeconds,
    jwksResolver: async header => {
      if (header.kid !== "medflow-test-key") throw new Error("Unknown key id");
      return publicKey;
    }
  });
  const sign = async ({ typ = "at+jwt", aud = audience, clientId = "medflow-web", exp = "5m" } = {}) => {
    const jwt = new SignJWT(clientId === null ? {} : { client_id: clientId })
      .setProtectedHeader({ alg: "RS256", typ, kid: "medflow-test-key" })
      .setIssuer(issuer)
      .setSubject("synthetic-clinician-001")
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime(exp)
      .setJti(randomUUID());
    return jwt.sign(privateKey);
  };
  return { verify, sign };
}

test("RFC 9068 access token verification accepts signed at+jwt with required claims", async () => {
  const { verify, sign } = await fixture();
  const token = await sign();
  const claims = await verify(token);
  assert.equal(claims.issuer, issuer);
  assert.equal(claims.subject, "synthetic-clinician-001");
  assert.equal(claims.clientId, "medflow-web");
  assert.ok(claims.tokenJti);
  assert.ok(claims.expiresAt > claims.issuedAt);
  assert.equal(Object.isFrozen(claims), true);
  assert.equal(Object.hasOwn(claims, "tenantId"), false);
});

test("OIDC ID Tokens and tokens for another audience are rejected", async () => {
  const { verify, sign } = await fixture();
  await assert.rejects(verify(await sign({ typ: "JWT" })), error => error.code === "AUTHENTICATION_FAILED");
  await assert.rejects(verify(await sign({ aud: "https://other-api.medflow.test" })), error => error.code === "AUTHENTICATION_FAILED");
});

test("access tokens missing client_id and expired access tokens are rejected", async () => {
  const { verify, sign } = await fixture();
  await assert.rejects(verify(await sign({ clientId: null })), error => error.code === "AUTHENTICATION_FAILED");
  await assert.rejects(verify(await sign({ exp: Math.floor(Date.now() / 1000) - 10 })), error => error.code === "AUTHENTICATION_FAILED");
});

test("access tokens with lifetimes longer than ten minutes are rejected", async () => {
  const { verify, sign } = await fixture({ maxTokenLifetimeSeconds: 600 });
  await assert.rejects(
    verify(await sign({ exp: "11m" })),
    error => error.code === "AUTHENTICATION_FAILED"
  );
});

test("bearer extraction accepts exactly one compact JWT and rejects malformed input", () => {
  assert.equal(extractBearerToken("Bearer eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln"), "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln");
  assert.throws(() => extractBearerToken("Basic abc"), error => error.code === "AUTHENTICATION_FAILED");
  assert.throws(() => extractBearerToken("Bearer one.two"), error => error.code === "AUTHENTICATION_FAILED");
});
