import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const port = 4186;
const base = "http://127.0.0.1:" + port;
const canRun = typeof process.env.MEDFLOW_DATABASE_URL === "string" && process.env.MEDFLOW_DATABASE_URL.length > 0;

test("institutional runtime rejects demo APIs and only serves allowlisted Core assets", {
  skip: canRun ? false : "requires the disposable PostgreSQL runtime role supplied by CI"
}, async t => {
  const env = {
    ...process.env,
    NODE_ENV: "production",
    MEDFLOW_RUNTIME_MODE: "institutional",
    MEDFLOW_SYNTHETIC_LOAD_DIAGNOSTICS_TOKEN: "b".repeat(64),
    PORT: String(port),
    MEDFLOW_DATABASE_URL: process.env.MEDFLOW_DATABASE_URL,
    MEDFLOW_IDENTITY_HMAC_KEYS_JSON: JSON.stringify({ v1: "a".repeat(64) }),
    MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION: "v1",
    MEDFLOW_OIDC_ISSUER: "https://idp.example.test/",
    MEDFLOW_OIDC_AUDIENCE: "medflow-api",
    MEDFLOW_OIDC_JWKS_URL: "https://idp.example.test/.well-known/jwks.json",
    MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT: "https://idp.example.test/oauth2/authorize",
    MEDFLOW_OIDC_TOKEN_ENDPOINT: "https://idp.example.test/oauth2/token",
    MEDFLOW_OIDC_CLIENT_ID: "medflow-test-client",
    MEDFLOW_OIDC_SETUP_CLIENT_ID: "medflow-setup-test-client",
    MEDFLOW_OIDC_REDIRECT_URI: "https://medflow.example.test/core/identity-review.html",
    MEDFLOW_OIDC_SETUP_REDIRECT_URI: "https://medflow.example.test/core/institution-setup.html",
    MEDFLOW_OIDC_WORKFORCE_CLIENT_ID: "medflow-workforce-test-client",
    MEDFLOW_OIDC_WORKFORCE_REDIRECT_URI: "https://medflow.example.test/core/workforce.html",
    MEDFLOW_OIDC_CLINICAL_DOCUMENTATION_CLIENT_ID: "medflow-clinical-documentation-test-client",
    MEDFLOW_OIDC_CLINICAL_DOCUMENTATION_REDIRECT_URI: "https://medflow.example.test/core/clinical-documentation.html"
  };
  const child = spawn(process.execPath, ["src/server.js"], { env, stdio: "ignore" });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await new Promise(resolve => child.once("exit", resolve));
    }
  });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(base + "/healthz");
      if (response.ok) { ready = true; break; }
    } catch {}
    if (child.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(ready, true, "institutional server failed to start");

  const health = await fetch(base + "/healthz");
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.equal(health.headers.get("x-frame-options"), "DENY");

  for (const path of ["/", "/index.html", "/synthetic-hospital.html", "/api/health", "/api/session", "/api/beds", "/api/synthetic-hospital/scenarios", "/api/demo/manifest", "/api/demo/reset", "/_internal/medflow/load-diagnostics"]) {
    const response = await fetch(base + path, { headers: { "x-demo-role": "director" } });
    assert.equal(response.status, 404, "institutional runtime must not expose " + path);
  }

  const demoReset = await fetch(base + "/api/demo/reset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(demoReset.status, 404, "institutional runtime must not execute demo reset commands");

  const diagnostics = await fetch(base + "/_internal/medflow/load-diagnostics", {
    headers: { "x-medflow-load-diagnostics-token": "b".repeat(64) }
  });
  assert.equal(diagnostics.status, 404, "institutional runtime must never expose DEMO load diagnostics, even with the DEMO token");

  const spoofedCoreRequest = await fetch(base + "/core/v1/patients", {
    headers: { "x-demo-role": "director" }
  });
  assert.equal(spoofedCoreRequest.status, 401, "a demo role header must not authenticate to institutional Core");

  const clinicalDocumentationPage = await fetch(base + "/core/clinical-documentation.html");
  assert.equal(clinicalDocumentationPage.status, 200, "configured clinical documentation shell must be institutionally allowlisted");
  assert.match(await clinicalDocumentationPage.text(), /clinical-documentation.js/);
  for (const path of [
    "/core/clinical-documentation.css",
    "/core/clinical-documentation.js",
    "/core/clinical-documentation.webmanifest",
    "/core/clinical-documentation-icon.svg",
    "/core/clinical-documentation-sw.js"
  ]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, "institutional clinical documentation asset must be served: " + path);
  }
  const clinicalDocumentationConfig = await fetch(base + "/core/clinical-documentation/config");
  assert.equal(clinicalDocumentationConfig.status, 200);
  const clinicalDocumentationPayload = await clinicalDocumentationConfig.json();
  assert.equal(clinicalDocumentationPayload.oidc.client_id, "medflow-clinical-documentation-test-client");
  assert.equal(clinicalDocumentationPayload.oidc.redirect_uri, "https://medflow.example.test/core/clinical-documentation.html");

  const identityPage = await fetch(base + "/core/identity-review.html");
  assert.equal(identityPage.status, 200);
  assert.match(identityPage.headers.get("content-security-policy") || "", /frame-ancestors 'none'/);
  assert.equal(identityPage.headers.get("referrer-policy"), "no-referrer");

  const setupPage = await fetch(base + "/core/institution-setup.html");
  assert.equal(setupPage.status, 200);

  const workforcePage = await fetch(base + "/core/workforce.html");
  assert.equal(workforcePage.status, 200);
  assert.match(await workforcePage.text(), /Personal y servicios/);

  const workforceConfig = await fetch(base + "/core/workforce/config");
  assert.equal(workforceConfig.status, 200);
  const workforcePayload = await workforceConfig.json();
  assert.equal(workforcePayload.oidc.client_id, "medflow-workforce-test-client");
  assert.equal(workforcePayload.oidc.redirect_uri, "https://medflow.example.test/core/workforce.html");

  const scimDisabled = await fetch(base + "/scim/v2/Users");
  assert.equal(scimDisabled.status, 503, "SCIM must remain disabled until an institution provisions a connector secret");

  const identityConfig = await fetch(base + "/core/identity-review/config");
  assert.equal(identityConfig.status, 200);
  const config = await identityConfig.json();
  assert.equal(config.oidc.client_id, "medflow-test-client");
});
