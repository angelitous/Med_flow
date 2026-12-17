# MEDFLOW — Institutional OIDC onboarding for identity review

**Status:** configuration runbook; no institution IdP is provisioned by this repository.
**Scope:** public browser client for `/core/identity-review.html` and bearer-token validation by the MEDFLOW Core API.

## 1. Register a public client at the institution's IdP

Create a dedicated browser/SPA client for the MEDFLOW identity-review application.

Required client settings:
- Application type: **public SPA client**.
- Grant: **Authorization Code**.
- PKCE: **S256 required**.
- Exact callback/redirect URI: `https://<medflow-origin>/core/identity-review.html`.
- Allowed web origin: `https://<medflow-origin>`.
- Token endpoint CORS: permit the MEDFLOW origin and `POST` with `Content-Type: application/x-www-form-urlencoded`.
- Do not configure or expose a client secret. MEDFLOW does not use one for this client.
- Do not enable the implicit or resource-owner-password grant for this flow.

The client asks for `openid profile` by default. The access token must be intended for the MEDFLOW API audience, not merely for the provider's user-info endpoint.

## 2. Map the provider's OIDC metadata to MEDFLOW

Use the exact endpoints and issuer advertised by the institution's discovery document. The following is a template only; replace every value with provider-issued values.

```powershell
$env:MEDFLOW_OIDC_ISSUER = "https://<institution-idp-domain>/"
$env:MEDFLOW_OIDC_AUDIENCE = "https://api.<medflow-domain>"
$env:MEDFLOW_OIDC_JWKS_URL = "https://<institution-idp-domain>/.well-known/jwks.json"

$env:MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT = "https://<institution-idp-domain>/authorize"
$env:MEDFLOW_OIDC_TOKEN_ENDPOINT = "https://<institution-idp-domain>/oauth/token"
$env:MEDFLOW_OIDC_CLIENT_ID = "<public-spa-client-id>"
$env:MEDFLOW_OIDC_REDIRECT_URI = "https://<medflow-origin>/core/identity-review.html"

# Use "audience" for providers that use an audience parameter;
# change to "resource" only when the provider requires OAuth resource indicators.
$env:MEDFLOW_OIDC_AUTHORIZATION_AUDIENCE_PARAM = "audience"
$env:MEDFLOW_OIDC_SCOPE = "openid profile"
```

The endpoint paths above are common examples, not fixed MEDFLOW routes. Confirm them from the institution's OIDC discovery metadata. `MEDFLOW_OIDC_ISSUER`, `MEDFLOW_OIDC_JWKS_URL`, `MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT` and `MEDFLOW_OIDC_TOKEN_ENDPOINT` must all belong to the same trusted IdP.

The Core verifier accepts RS256 or ES256 signed access tokens with type `at+jwt` or `application/at+jwt`. It requires `iss`, `sub`, `aud`, `exp`, `iat`, `jti` and `client_id`. The issuer and API audience must match the values configured on the server. The public browser client ID must be the client ID that the provider puts in the token's `client_id` claim.

For local-only development, HTTP endpoints are accepted only on loopback hosts. Non-loopback environments must use HTTPS.

## 3. Provision institutional identity and permissions in MEDFLOW

A successful IdP login is authentication only. It does **not** grant access to an institution, facility, patient, or review function.

For each permitted reviewer, provision the verified pair `(issuer, subject)` in `identity.principals`, an active tenant membership, an active facility membership, an active role binding, and an approved role-permission grant for the intended purpose. The identity-review UI requires `patient.identity.adjudicate`.

For candidate proposers, provision `patient.identity.match` only for the actor and workflow that submits candidate identifiers. The database and application enforce proposer/reviewer separation; the same issuer/subject cannot review its own case.

The identity-review browser does not create principals, grant roles, change permissions, or trust tenant/facility/purpose values supplied by the browser. Requests are re-authorized in the Core and constrained again by PostgreSQL RLS. Use the institution's administrative provisioning process; do not grant permissions by editing demo role selectors.

Before testing a decision, ensure:
- reviewer subject is different from the case proposer subject;
- reviewer role has `patient.identity.adjudicate` for the selected purpose;
- reviewer has an active facility membership and patient access scope for the relevant patient;
- the OIDC subject matches the stored principal subject exactly (including case).

## 4. Configure tokenization secrets separately

Identity reconciliation also requires the institution-managed HMAC keyring:
- `MEDFLOW_IDENTITY_HMAC_KEYS_JSON`
- `MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION`

Generate 32-byte secrets with the institution's approved secret-management tooling. Inject them at runtime; do not place them in Git, browser configuration, or this runbook. Retain prior key versions during approved rotation.

## 5. Preflight and verification

1. Validate the IdP's issuer, JWKS, authorization, token and audience configuration with the institution's security/identity team.
2. Register the exact callback and allowed web origin.
3. Configure server-side environment variables and HMAC secrets through the institution's secret manager.
4. Provision the minimum required principal, memberships, role binding, purpose grant and patient access scope.
5. Start MEDFLOW behind TLS and request `/core/identity-review/config`. It returns public client settings only; when the browser client is not configured it returns `503 OIDC_BROWSER_NOT_CONFIGURED`.
6. Open `/core/identity-review.html`, authenticate with an authorized synthetic account, and select the tenant, facility and purpose that were provisioned.
7. Verify that an unprovisioned actor receives a server-side authorization denial, the proposer cannot review their own candidate, and a different reviewer can adjudicate a synthetic candidate.
8. Review audit events and PostgreSQL state after the test.

Automated conformance checks (run locally or in CI):

```powershell
npm ci
npm test
npm run simulation:core
```

The test suite starts an ephemeral loopback OIDC provider with a generated RSA key, exercises authorization code issuance and single-use token exchange, validates S256, state, callback origin/path and token-endpoint CORS behavior, and passes the signed access token through MEDFLOW's real JWT verifier. The PostgreSQL integration test separately sends signed RS256 bearer tokens through the Core HTTP adapter and verifies institutional grants and RLS.

## 6. Operational boundaries

- The synthetic provider exists only inside tests; it is not a development login service and must never be used to authenticate institutional users.
- Access tokens stay in browser memory and are discarded on reload or local logout. The page does not persist refresh tokens.
- Local logout does not terminate the IdP's own SSO session.
- Do not use real patient identifiers for initial commissioning. Start with synthetic patients and source references.
- Do not enable real identifiers until the institution completes security review, privacy/retention review, key-management approval, access provisioning, audit monitoring and operational sign-off.
- This interface is an engineering increment, not clinical identity proofing or a claim of regulatory compliance.
