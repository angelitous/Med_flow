# MEDFLOW — Workforce and service administration OIDC onboarding

**Route:** `/core/workforce.html`  
**Configuration endpoint:** `/core/workforce/config`  
**Core APIs:** `/core/v1/workforce/*` and `/core/v1/services/*`  
**Status:** engineering increment; institutional provisioning and production commissioning remain separate.

## OIDC client

Register a public SPA client with Authorization Code and PKCE S256 required. Add the exact redirect URI `https://<medflow-origin>/core/workforce.html`, allow the MEDFLOW origin, permit token-endpoint CORS for POST form-urlencoded requests and configure the access-token audience to match `MEDFLOW_OIDC_AUDIENCE`. Do not configure a browser client secret or implicit/password grants. The requested scope defaults to `openid profile`.

The workforce page has its own exact callback. It may reuse the shared public browser client only when the IdP explicitly registers this URI. A dedicated client can be configured with `MEDFLOW_OIDC_WORKFORCE_CLIENT_ID` and `MEDFLOW_OIDC_WORKFORCE_REDIRECT_URI`. When omitted, MEDFLOW derives the workforce callback on the same origin as the base redirect and reuses the configured public client.

## Provisioning boundary

The UI does not invite users, create IdP accounts, synchronize HR, infer roles from job titles, grant role bindings or create permission grants. The institution must provision the exact OIDC `issuer + subject` principal, active tenant/facility memberships and the relevant active authorization role binding before creating a workforce assignment.

A labour function such as `resident` or `nurse` is descriptive workforce data, not an authorization grant. Resident and intern assignments require supervisor identity and opaque credential references.

Management routes require purpose `operations` and independently granted permissions:
- `organization.services.read/create/approve/activate`
- `workforce.self.read`
- `workforce.assignment.read/create/approve/suspend`

Grant only the subset required by each institutional role. Every request is reauthorized by MEDFLOW Core and PostgreSQL. The browser does not use role selectors. Mutations use idempotency keys and optimistic record versions.

## First-use validation

1. Apply migrations including `0027_workforce_service_scoped_access.sql`.
2. Register the exact redirect URI and configure server OIDC settings.
3. Confirm `GET /core/workforce/config` returns public settings only.
4. Authenticate with a synthetic institutional principal and use tenant/facility UUIDs provisioned in IAM.
5. Confirm each list endpoint is rejected when its permission is absent.
6. Create a service draft; verify approval and activation require separate authorized actors.
7. Create an assignment targeting an already-provisioned principal; verify pending state and independent approval.
8. Exercise expiry, suspension, version conflicts, idempotency and audit attribution in the PostgreSQL test environment.

Run `npm ci`, `npm test` and `npm run simulation:core`.

## Remaining gates

HR/SCIM provisioning, identity-provider invitations/deactivation, professional credential verification and clinical patient-to-service/care-team RLS are not implemented here. The workforce directory is not a payroll or HR master. Do not interpret service assignment as departmental patient-data isolation. Production requires institution-specific threat modelling, access-matrix review, audit monitoring, privacy/retention review, recovery exercises and formal commissioning.
