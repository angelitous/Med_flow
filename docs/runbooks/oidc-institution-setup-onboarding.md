# MEDFLOW — Institutional Setup Wizard OIDC onboarding

**Route:** `/core/institution-setup.html`  
**API:** `/core/v1/institution-profiles/*`  
**Status:** engineering increment; production commissioning is not available.

## 1. Register the Setup Wizard callback

In the institution's OIDC provider, register the MEDFLOW public SPA client with:
- Authorization Code grant;
- PKCE S256 required;
- no client secret in the browser;
- exact redirect URI: `https://<medflow-origin>/core/institution-setup.html`;
- allowed origin: `https://<medflow-origin>`;
- access token audience matching `MEDFLOW_OIDC_AUDIENCE`;
- requested scope `openid profile` unless the institutional IdP requires an agreed additional scope.

The Setup Wizard callback is distinct from `/core/identity-review.html`. The same public client can be reused only if the IdP registers both exact redirect URIs. A separate client ID may be provided for the setup UI.

## 2. Configure MEDFLOW server-side

Required shared browser OIDC settings:
- `MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT`
- `MEDFLOW_OIDC_TOKEN_ENDPOINT`
- `MEDFLOW_OIDC_CLIENT_ID`
- `MEDFLOW_OIDC_REDIRECT_URI`
- `MEDFLOW_OIDC_ISSUER`
- `MEDFLOW_OIDC_AUDIENCE`
- `MEDFLOW_OIDC_JWKS_URL`

Optional Setup Wizard overrides:
- `MEDFLOW_OIDC_SETUP_REDIRECT_URI`
- `MEDFLOW_OIDC_SETUP_CLIENT_ID`

When the optional values are omitted, MEDFLOW derives `/core/institution-setup.html` on the same origin as the identity-review redirect and reuses the configured public client ID. A supplied setup redirect must match the exact setup path and the same MEDFLOW origin.

Do not place a client secret, access token, signing key or database credential in the browser, profile JSON, Git or logs.

## 3. Provision the database and runtime principal

Apply the ordered migration set through the migration owner, including `0017_institution_profile_registry.sql`. The application login must inherit `medflow_app` and must not own tables, bypass RLS or be a superuser.

The Setup Wizard uses PostgreSQL. It is not available in the synthetic in-memory demo mode.

## 4. Grant least-privilege registry permissions

The institutional IAM owner must create/approve role permission grants for purpose `operations` as appropriate:

| Permission | Function |
|---|---|
| `organization.profile.read` | Validate, list and inspect profile history |
| `organization.profile.create` | Create a new profile as draft |
| `organization.profile.revise` | Create a new draft revision |
| `organization.profile.approve` | Approve a revision authored by another actor |
| `organization.profile.activate` | Make an approved version current in the registry |

Permission grants are not created by the wizard. Authentication alone does not give access. The server resolves issuer/subject, tenant, facility, role, purpose and permission from MEDFLOW's persisted IAM data. Client-provided tenant and facility values are selectors only.

## 5. First commissioning workflow

1. Sign in using the institution IdP.
2. Enter the tenant and facility UUID already provisioned in MEDFLOW IAM.
3. Build one facility profile through the guided form. The JSON editor can validate a broader topology payload, but saving and activation apply only to the selected facility-scoped registry record; no other facility is provisioned.
4. Validate the contract; correct every schema or semantic finding.
5. Save version 1 as a draft.
6. A second authorized actor reviews and approves the exact revision.
7. An authorized operator activates the approved revision in the profile registry.
8. Inspect the revision history and audit events.

A new revision cannot be created while the current revision remains a draft. Resolve it through the independent approval path first.

## 6. Important activation boundary

Activation updates the profile registry pointer and revision lifecycle state only. It does not activate modules, connect FHIR/HL7/DICOM systems, provision user permissions, change the source-of-truth registry, migrate patient data or enable write-back.

A profile whose deployment environment is `production` is intentionally rejected by the activation endpoint in this increment. Production commissioning, profile diff/rollback, signed configuration promotion and partner integration acceptance are not yet implemented.

The profile contract is non-secret. For FHIR integrations, declare only the endpoint, system owner, discovery-only state and a credential reference such as `secret://integrations/his/oauth-client`. Never store secret material in the profile.
