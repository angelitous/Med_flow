import test from "node:test";
import assert from "node:assert/strict";
import { resolveRuntimeMode, isInstitutionalStaticAsset, securityHeadersFor, statusForError } from "../../src/infrastructure/security/runtime-policy.js";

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
  assert.equal(isInstitutionalStaticAsset("/core/piset.html"), true);
  assert.equal(isInstitutionalStaticAsset("/core/piset.css"), true);
  assert.equal(isInstitutionalStaticAsset("/core/piset.js"), true);
  assert.equal(isInstitutionalStaticAsset("/core/workforce.html"), true);
  assert.equal(isInstitutionalStaticAsset("/core/workforce.css"), true);
  assert.equal(isInstitutionalStaticAsset("/core/workforce.js"), true);
  assert.equal(isInstitutionalStaticAsset("/samples/piset-demo-population.json"), false);
  assert.equal(isInstitutionalStaticAsset("/samples/piset-demo-incident-cases.json"), false);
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
  assert.match(headers["content-security-policy"], /style-src 'self';/);
  assert.match(headers["content-security-policy"], /style-src-attr 'none'/);
  assert.doesNotMatch(headers["content-security-policy"], /unsafe-inline/);
  const demoCsp = securityHeadersFor("demo")["content-security-policy"];
  assert.match(demoCsp, /script-src 'self'/);
  assert.match(demoCsp, /style-src 'self' https:\/\/fonts\.googleapis\.com/);
  assert.match(demoCsp, /style-src-attr 'none'/);
  assert.doesNotMatch(demoCsp, /unsafe-inline/);
  assert.match(demoCsp, /font-src 'self' data: https:\/\/fonts\.gstatic\.com/);
  assert.match(demoCsp, /object-src 'none'/);
  assert.match(demoCsp, /frame-ancestors 'none'/);
});


test("maps missing static files to 404 without disclosing internal errors", () => {
  assert.equal(statusForError(Object.assign(new Error("missing"), { code: "ENOENT" })), 404);
  assert.equal(statusForError(Object.assign(new Error("not a directory"), { code: "ENOTDIR" })), 404);
  assert.equal(statusForError(new URIError("malformed path")), 400);
  assert.equal(statusForError(Object.assign(new Error("too large"), { status: 413, code: "PAYLOAD_TOO_LARGE" })), 413);
  assert.equal(statusForError(new Error("unexpected")), 500);
});
