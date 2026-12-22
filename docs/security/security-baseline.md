# MEDFLOW — Security Baseline and Threat Model

**Status:** engineering baseline; not a penetration-test report, certification or production acceptance.

## Trust boundaries

1. Institutional browser to MEDFLOW Core: HTTPS at the institution's reverse proxy; access tokens are verified server-side.
2. MEDFLOW Core to PostgreSQL: separate application runtime login, bounded pool, tenant/facility/purpose/permission context, transaction-local authorization context and forced RLS on selected sensitive tables.
3. MEDFLOW to the hospital identity provider: OIDC issuer, audience, JWKS and token type are checked; key retrieval and identity lifecycle still require institution acceptance tests.
4. Synthetic demonstration: a separate runtime mode. It cannot share a process with a clinical database and is disabled in institutional mode.
5. Release and maintenance plane: image artifacts are identified by source commit; migrations run with a separate database login; PostgreSQL backups are age-encrypted and restored only into a database whose name ends in _restore_drill.

## Controls enforced by code/configuration

- Production defaults to institutional runtime. Institutional mode requires PostgreSQL, complete OIDC configuration and an identity HMAC keyring. Demo mode fails closed in production and when a clinical DB URL is present.
- Institutional mode serves only an exact Core HTML/CSS/JS allowlist and rejects synthetic and generic demo routes.
- Browser responses include CSP, frame denial, MIME sniffing denial, referrer policy and restrictive browser permissions. Both runtime modes prohibit inline style attributes with `style-src-attr 'none'`; stylesheets are same-origin, except the demo's existing Google Fonts stylesheet import. UI code uses external CSS classes and does not set style attributes or `cssText`.
- Secret-file loading is allowlisted, requires absolute paths, rejects symlinks/non-regular/empty/oversized files and rejects inline-plus-file conflicts.
- Application and migration PostgreSQL connections use distinct secret mounts and roles.
- Container baseline: non-root UID, read-only root filesystem, read-only data mount, tmpfs, dropped Linux capabilities, no-new-privileges, resource ceilings, loopback-only host binding, external pre-created hospital network and log rotation.
- The Nginx reference edge profile terminates institution-managed TLS 1.2/1.3, adds HSTS, rate-limits Core requests and logs the URI without query strings; it must be installed and tested by the hospital.
- Existing OIDC access-token verification enforces HTTPS issuer/JWKS, RS256/ES256, issuer, audience, token type, required claims and token lifetime. Server-side authorization resolves active principal, token revocation, tenant, facility, purpose, role and permission.
- Existing preflight verifies PostgreSQL >=16, runtime role attributes, membership and FORCE RLS on selected critical tables.
- Existing media object-store code encrypts content using AES-256-GCM, validates media signatures and uses an injected institution-managed key-provider contract. The adapter is not connected to the running application and is outside the demonstrated recovery scope.

## CI and dependency supply chain

- npm audit runs against the lockfile with high-severity threshold.
- CodeQL uses the extended JavaScript/TypeScript query set.
- Dependabot proposes weekly updates for npm dependencies and GitHub Actions.
- Release builds emit an npm CycloneDX SBOM, image tarball and SHA-256 checksums.
- These controls do not sign images, pin the Node base image by immutable digest, attest the external builder or enumerate base-image OS packages. Those are explicit residual gaps.

## Regression tests

- Development with no clinical database may run synthetic demo.
- Production defaults to institutional mode and missing database configuration blocks startup.
- Demo mode cannot be forced in production or coexist with MEDFLOW_DATABASE_URL.
- Institutional static resource access is exact-allowlist only.
- Demo HTTP routes return a CSP without `unsafe-inline`; root, PISET and synthetic-hospital HTML are regression-checked for inline style attributes and style blocks.
- Secret-file configuration rejects relative paths, symlinks, invalid file types, empty/oversized files and conflicting inline secrets.

## Required closure before live patient data

1. Verify reverse-proxy TLS, certificate trust, HSTS, firewall/egress policy and browser security headers from outside the host.
2. End-to-end test actual institutional IdP, MFA, access review, revocation, break-glass, session expiry and audit retention.
3. Bind encrypted media storage to Capture runtime and database manifest; test ciphertext backup/restore with KMS/HSM key metadata and rotation.
4. Set backup consistency, retention, off-host replication, RPO/RTO and recurring full-system restore drills with the institution.
5. Pin base image digests, sign images, verify attestations and produce an OS-package SBOM.
6. Run an independent authorized penetration test and remediate findings. CodeQL and automated tests are not penetration testing.
7. Complete dependency/container vulnerability remediation, secret scanning/history review and repository branch-protection enforcement.
8. Validate tenant isolation, privacy, clinical safety, legal/regulatory applicability and partner integrations with institutional stakeholders.
9. Add availability monitoring, incident response, offline recovery, an upgrade compatibility matrix and a customer data export/exit test.

No production security certification or clinical approval is claimed.
