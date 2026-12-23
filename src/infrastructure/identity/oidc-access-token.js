import { createRemoteJWKSet, jwtVerify } from "jose";
import { AuthenticationError } from "./errors.js";

const ALLOWED_ALGORITHMS = Object.freeze(["RS256", "ES256"]);
const MAX_TOKEN_LENGTH = 8192;
const DEFAULT_MAX_ACCESS_TOKEN_LIFETIME_SECONDS = 3600;

function assertHttpsUrl(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError(`${name} must be an absolute HTTPS URL`);
  }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new TypeError(`${name} must be HTTPS without credentials or fragments`);
  }
  return url;
}

export function createOidcAccessTokenVerifier({
  issuer,
  audience,
  jwksUrl,
  jwksResolver,
  clockToleranceSeconds = 5,
  maxTokenLifetimeSeconds = DEFAULT_MAX_ACCESS_TOKEN_LIFETIME_SECONDS
}) {
  assertHttpsUrl(issuer, "MEDFLOW_OIDC_ISSUER");
  if (typeof audience !== "string" || !audience.trim()) {
    throw new TypeError("MEDFLOW_OIDC_AUDIENCE is required");
  }
  if (!Number.isInteger(clockToleranceSeconds) || clockToleranceSeconds < 0 || clockToleranceSeconds > 30) {
    throw new TypeError("clockToleranceSeconds must be between 0 and 30");
  }
  if (!Number.isInteger(maxTokenLifetimeSeconds) || maxTokenLifetimeSeconds < 60 || maxTokenLifetimeSeconds > 3600) {
    throw new TypeError("maxTokenLifetimeSeconds must be between 60 and 3600");
  }

  const keySet = jwksResolver || createRemoteJWKSet(
    assertHttpsUrl(jwksUrl, "MEDFLOW_OIDC_JWKS_URL"),
    { timeoutDuration: 3000, cooldownDuration: 30000, cacheMaxAge: 300000 }
  );

  return async function verifyAccessToken(token) {
    if (typeof token !== "string" || token.length < 32 || token.length > MAX_TOKEN_LENGTH) {
      throw new AuthenticationError();
    }

    try {
      const { payload, protectedHeader } = await jwtVerify(token, keySet, {
        issuer,
        audience,
        algorithms: ALLOWED_ALGORITHMS,
        requiredClaims: ["iss", "sub", "aud", "exp", "iat", "jti", "client_id"],
        clockTolerance: clockToleranceSeconds
      });

      if (!["at+jwt", "application/at+jwt"].includes(protectedHeader.typ)) {
        throw new AuthenticationError();
      }
      if (
        typeof payload.sub !== "string" || !payload.sub ||
        typeof payload.jti !== "string" || !payload.jti ||
        typeof payload.client_id !== "string" || !payload.client_id ||
        typeof payload.iat !== "number" || !Number.isFinite(payload.iat) ||
        typeof payload.exp !== "number" || !Number.isFinite(payload.exp) ||
        payload.exp <= payload.iat ||
        payload.exp - payload.iat > maxTokenLifetimeSeconds ||
        payload.iat > (Date.now() / 1000) + clockToleranceSeconds
      ) {
        throw new AuthenticationError();
      }

      // Only cryptographically verified issuer/subject/token identity is returned.
      // Tenant, facility, role and purpose are resolved separately from MEDFLOW data.
      return Object.freeze({
        issuer: payload.iss,
        subject: payload.sub,
        tokenJti: payload.jti,
        clientId: payload.client_id,
        issuedAt: payload.iat,
        expiresAt: payload.exp
      });
    } catch (error) {
      if (error instanceof AuthenticationError) throw error;
      throw new AuthenticationError();
    }
  };
}

export function extractBearerToken(authorizationHeader) {
  if (typeof authorizationHeader !== "string") throw new AuthenticationError();
  const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(authorizationHeader);
  if (!match || match[1].length > MAX_TOKEN_LENGTH) throw new AuthenticationError();
  return match[1];
}
