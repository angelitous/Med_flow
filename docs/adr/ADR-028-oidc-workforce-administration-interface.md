# ADR-028 — OIDC workforce administration interface

- **Status:** Proposed implementation increment; production approval pending.
- **Date:** 2026-12-21
- **Depends on:** ADR-027 and the existing browser OIDC PKCE client.

## Context

The workforce/service registry requires an operator interface without creating another identity authority or bypassing role and permission governance.

## Decision

1. Add an institutional-only workforce page using Authorization Code + PKCE S256.
2. Use the exact callback `/core/workforce.html`, with optional workforce-specific public client ID and redirect URI.
3. Consume existing Core APIs for self assignments, service catalogue and workforce assignment management.
4. Treat tenant/facility as selectors and use the fixed operations purpose.
5. Use server-side authorization, idempotency keys and optimistic record versions.
6. Never create provider accounts, role bindings or permission grants from the browser.
7. Send the service selector only to the workforce directory API.

## Consequences and residual risks

The interface can create service drafts and pending assignments, and submit separately authorized approval, activation and suspension actions. HR/SCIM synchronization, professional credential verification, IdP invitations and clinical departmental isolation remain out of scope. Each actor must be separately provisioned with the relevant role and permission grants. Production commissioning remains pending.
