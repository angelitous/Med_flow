import test from "node:test";
import assert from "node:assert/strict";
import { loadOidcBrowserConfig } from "../../src/infrastructure/identity/oidc-browser-config.js";

const valid = {
  MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT: "https://id.example.org/authorize",
  MEDFLOW_OIDC_TOKEN_ENDPOINT: "https://id.example.org/oauth/token",
  MEDFLOW_OIDC_CLIENT_ID: "medflow-browser-client",
  MEDFLOW_OIDC_REDIRECT_URI: "https://medflow.example.org/core/identity-review.html",
  MEDFLOW_OIDC_AUDIENCE: "https://api.medflow.example.org"
};

test("OIDC browser config is absent when no browser client is configured", () => {
  assert.equal(loadOidcBrowserConfig({}), null);
});
test("OIDC browser config exposes only public-client settings", () => {
  const config = loadOidcBrowserConfig(valid);
  assert.equal(config.client_id, valid.MEDFLOW_OIDC_CLIENT_ID);
  assert.equal(config.audience, valid.MEDFLOW_OIDC_AUDIENCE);
  assert.equal(config.scope, "openid profile");
  assert.equal(Object.hasOwn(config, "client_secret"), false);
  assert.equal(Object.isFrozen(config), true);
});
test("OIDC browser config rejects partial configuration", () => {
  assert.throws(() => loadOidcBrowserConfig({ ...valid, MEDFLOW_OIDC_TOKEN_ENDPOINT: "" }), /requires authorization endpoint/);
});
test("OIDC browser config rejects insecure remote endpoints and redirect paths", () => {
  assert.throws(() => loadOidcBrowserConfig({ ...valid, MEDFLOW_OIDC_TOKEN_ENDPOINT: "http://id.example.org/token" }), /must use HTTPS/);
  assert.throws(() => loadOidcBrowserConfig({ ...valid, MEDFLOW_OIDC_REDIRECT_URI: "https://medflow.example.org/" }), /must point exactly/);
});
test("OIDC browser config allows HTTP only for loopback development", () => {
  const config = loadOidcBrowserConfig({
    ...valid,
    MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT: "http://localhost:9000/authorize",
    MEDFLOW_OIDC_TOKEN_ENDPOINT: "http://localhost:9000/token",
    MEDFLOW_OIDC_REDIRECT_URI: "http://localhost:4173/core/identity-review.html"
  });
  assert.equal(config.redirect_uri, "http://localhost:4173/core/identity-review.html");
});
test("OIDC browser config rejects unsupported audience parameters", () => {
  assert.throws(() => loadOidcBrowserConfig({ ...valid, MEDFLOW_OIDC_AUTHORIZATION_AUDIENCE_PARAM: "other" }), /must be audience or resource/);
});

test("OIDC setup config uses a dedicated callback path on the same MEDFLOW origin", () => {
  const config = loadOidcBrowserConfig(valid, {
    redirectPath: "/core/institution-setup.html",
    redirectUriEnv: "MEDFLOW_OIDC_SETUP_REDIRECT_URI",
    clientIdEnv: "MEDFLOW_OIDC_SETUP_CLIENT_ID"
  });
  assert.equal(config.redirect_uri, "https://medflow.example.org/core/institution-setup.html");
  assert.equal(config.client_id, valid.MEDFLOW_OIDC_CLIENT_ID);
});
test("OIDC setup config accepts a specifically registered setup client and rejects cross-origin redirects", () => {
  const config = loadOidcBrowserConfig({
    ...valid,
    MEDFLOW_OIDC_SETUP_REDIRECT_URI: "https://medflow.example.org/core/institution-setup.html",
    MEDFLOW_OIDC_SETUP_CLIENT_ID: "medflow-setup-client"
  }, {
    redirectPath: "/core/institution-setup.html",
    redirectUriEnv: "MEDFLOW_OIDC_SETUP_REDIRECT_URI",
    clientIdEnv: "MEDFLOW_OIDC_SETUP_CLIENT_ID"
  });
  assert.equal(config.client_id, "medflow-setup-client");
  assert.throws(() => loadOidcBrowserConfig({
    ...valid,
    MEDFLOW_OIDC_SETUP_REDIRECT_URI: "https://attacker.example.org/core/institution-setup.html"
  }, {
    redirectPath: "/core/institution-setup.html",
    redirectUriEnv: "MEDFLOW_OIDC_SETUP_REDIRECT_URI"
  }), /same MEDFLOW origin/);
});


test("PISET has a dedicated, exact institutional browser callback", () => {
  const env = {
    MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT: "https://id.example.test/authorize",
    MEDFLOW_OIDC_TOKEN_ENDPOINT: "https://id.example.test/token",
    MEDFLOW_OIDC_CLIENT_ID: "medflow-main-client",
    MEDFLOW_OIDC_AUDIENCE: "https://api.medflow.example.test",
    MEDFLOW_OIDC_REDIRECT_URI: "https://medflow.example.test/core/identity-review.html",
    MEDFLOW_OIDC_PISET_CLIENT_ID: "medflow-piset-client",
    MEDFLOW_OIDC_PISET_REDIRECT_URI: "https://medflow.example.test/core/piset.html"
  };
  const config = loadOidcBrowserConfig(env, {
    redirectPath: "/core/piset.html",
    redirectUriEnv: "MEDFLOW_OIDC_PISET_REDIRECT_URI",
    clientIdEnv: "MEDFLOW_OIDC_PISET_CLIENT_ID"
  });
  assert.equal(config.redirect_uri, env.MEDFLOW_OIDC_PISET_REDIRECT_URI);
  assert.equal(config.client_id, env.MEDFLOW_OIDC_PISET_CLIENT_ID);
  assert.equal(config.audience, env.MEDFLOW_OIDC_AUDIENCE);
});


test("clinical review uses a dedicated exact browser callback on the institutional origin", () => {
  const config = loadOidcBrowserConfig(valid, {
    redirectPath: "/core/clinical-review.html",
    redirectUriEnv: "MEDFLOW_OIDC_CLINICAL_REDIRECT_URI",
    clientIdEnv: "MEDFLOW_OIDC_CLINICAL_CLIENT_ID"
  });
  assert.equal(config.redirect_uri, "https://medflow.example.org/core/clinical-review.html");
  assert.equal(config.client_id, valid.MEDFLOW_OIDC_CLIENT_ID);

  const dedicated = loadOidcBrowserConfig({
    ...valid,
    MEDFLOW_OIDC_CLINICAL_REDIRECT_URI: "https://medflow.example.org/core/clinical-review.html",
    MEDFLOW_OIDC_CLINICAL_CLIENT_ID: "medflow-clinical-client"
  }, {
    redirectPath: "/core/clinical-review.html",
    redirectUriEnv: "MEDFLOW_OIDC_CLINICAL_REDIRECT_URI",
    clientIdEnv: "MEDFLOW_OIDC_CLINICAL_CLIENT_ID"
  });
  assert.equal(dedicated.client_id, "medflow-clinical-client");
  assert.throws(() => loadOidcBrowserConfig({
    ...valid,
    MEDFLOW_OIDC_CLINICAL_REDIRECT_URI: "https://attacker.example.org/core/clinical-review.html"
  }, {
    redirectPath: "/core/clinical-review.html",
    redirectUriEnv: "MEDFLOW_OIDC_CLINICAL_REDIRECT_URI"
  }), /same MEDFLOW origin/);
});
