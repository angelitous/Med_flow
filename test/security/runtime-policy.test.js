import test from "node:test";
import assert from "node:assert/strict";
import { resolveRuntimeMode, isInstitutionalStaticAsset, securityHeadersFor } from "../../src/infrastructure/security/runtime-policy.js";

test("production defaults to institutional runtime and requires a database", () => {
  assert.equal(resolveRuntimeMode({ NODE_ENV: "production", MEDFLOW_DATABASE_URL: "postgres://runtime" }), "institutional");
  assert.throws(() => resolveRuntimeMode({ NODE_ENV: "production" }), /requires MEDFLOW_DATABASE_URL/);
});
test("development uses demo only when no clinical database is configured", () => {
  assert.equal(resolveRuntimeMode({ NODE_ENV: "development" }), "demo");
  assert.equal(resolveRuntimeMode({ NODE_ENV: "development", MEDFLOW_DATABASE_URL: "postgres://runtime" }), "institutional");
});
test("demo mode fails closed in production or beside a clinical database", () => {
  assert.throws(() => resolveRuntimeMode({ NODE_ENV: "production", MEDFLOW_RUNTIME_MODE: "demo" }), /cannot run in production/);
  assert.throws(() => resolveRuntimeMode({ NODE_ENV: "development", MEDFLOW_RUNTIME_MODE: "demo", MEDFLOW_DATABASE_URL: "postgres://runtime" }), /alongside a clinical database/);
});
test("unsupported runtime modes are rejected", () => {
  assert.throws(() => resolveRuntimeMode({ MEDFLOW_RUNTIME_MODE: "hybrid" }), /must be demo or institutional/);
});
test("institutional static resources use an exact allowlist", () => {
  assert.equal(isInstitutionalStaticAsset("core/identity-review.html"), true);
  assert.equal(isInstitutionalStaticAsset("/core/institution-setup.js"), true);
  assert.equal(isInstitutionalStaticAsset("index.html"), false);
  assert.equal(isInstitutionalStaticAsset("synthetic-hospital.html"), false);
  assert.equal(isInstitutionalStaticAsset("core/../index.html"), false);
  assert.equal(isInstitutionalStaticAsset("core/identity-review.js/extra"), false);
});
test("institutional responses carry defensive browser security headers and CSP", () => {
  const headers = securityHeadersFor("institutional");
  assert.equal(headers["x-content-type-options"], "nosniff");
  assert.equal(headers["x-frame-options"], "DENY");
  assert.equal(headers["referrer-policy"], "no-referrer");
  assert.match(headers["content-security-policy"], /frame-ancestors 'none'/);
  assert.match(headers["content-security-policy"], /object-src 'none'/);
  assert.match(headers["content-security-policy"], /style-src 'self'/);
  assert.doesNotMatch(headers["content-security-policy"], /style-src[^;]*unsafe-inline/);
});

test("demo responses carry a restrictive CSP compatible with existing inline styles", () => {
  const csp = securityHeadersFor("demo")["content-security-policy"];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /style-src 'self' 'unsafe-inline'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline|script-src[^;]*unsafe-eval/);
});
});
