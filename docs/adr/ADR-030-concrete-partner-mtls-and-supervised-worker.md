# ADR-030 — Concrete mTLS transport and supervised partner sandbox worker

- **Status:** Accepted for synthetic and institution-approved sandbox use only.
- **Date:** 2026-12-22
- **Related:** ADR-027, ADR-028, ADR-029, `docs/architecture/partner-sandbox-runtime.md`.

## Context

ADR-028 and ADR-029 established the bounded FHIR R4 pull contract, durable registry/cursors/shadow evidence and a leased worker. At that point, the mTLS transport was only an injected interface and the worker batch function required an external process to provide authorization and institution-specific reference/crosswalk ports. A boolean `peerVerified` field was not cryptographic evidence that TLS had actually validated a remote server.

## Decision

1. Implement a concrete Node HTTPS transport using `https.request` and the institution-provisioned client certificate, private key and partner CA bundle. The transport accepts only the connector's exact HTTPS origin and configured FHIR base path, GET, FHIR JSON Accept, and an optional valid `If-None-Match`. It does not follow redirects or accept caller-supplied authorization/cookie headers.
2. Require TLS 1.2 or newer and use Node's TLS chain and hostname verification. The transport attaches an immutable per-response attestation only after the TLS socket reports `authorized=true`, the expected SNI/server name matches and a peer certificate fingerprint is present. MEDFLOW validates that evidence on every response before interpreting HTTP status or body. A caller-supplied boolean is insufficient.
3. Classify certificate-chain, server-hostname, expired-certificate and rejected-client-certificate failures as non-retryable TLS trust failures. Quarantine those jobs for operator/security review; keep ordinary network timeouts and transient connection/server failures on the bounded retry path.
4. Add a file-backed mTLS credential provider as the reference on-prem adapter. It maps the connector's Vault-shaped credential URI to a fixed directory containing `client-cert.pem`, `client-key.pem` and `server-ca.pem`; rejects symbolic-link paths, validates certificate/key correspondence and client certificate validity, requires owner-only private-key permissions, reads material per connection and zeroizes the in-memory key buffer after the TLS handshake. This is not a Vault API client; institutions can substitute an approved credential-provider implementation.
5. Run the poller as a dedicated optional Compose service under the `partner-worker` profile, separate from the hospital API process. It rereads a protected, atomically rotatable OIDC access-token file on every scheduler cycle, opens the file without following a final-component symlink, and verifies issuer, audience, JWKS signature, required claims and an explicitly configured maximum 10-minute `exp - iat` lifetime. The general API verifier retains its own separately configurable maximum lifetime.
6. Resolve `integration.partner.sandbox.process` authorization through the existing identity resolver for each explicitly configured tenant/facility scope. Process scopes sequentially; never enumerate all tenants or use a BYPASSRLS/superuser account.
7. Load protected resource-reference and Encounter/Location crosswalk behavior from a read-only, institution-owned `.mjs` module. This module is trusted executable institution code and must enforce every tenant/facility scope, resolve raw partner identifiers only from institution-controlled reference custody, and return internal MEDFLOW UUIDs only after operator-approved matching.
8. Expose loopback-only `/healthz` and `/readyz`, emit sanitized operational cycle counts, reread the access-token file each cycle, and handle SIGTERM/SIGINT by stopping new cycles and draining the current bounded batch. Bound batch size/concurrency so the worst-case 30-second request waves fit inside the configured 90-second container stop grace period.
9. Keep the entire worker optional. The ordinary on-prem API service does not start partner polling by default. Enabling the profile requires provisioned mTLS materials, OIDC service principal and explicit facility grants, scopes, the reviewed ports module, approved partner profile and network controls.

## Consequences

**Positive:** actual mTLS handshake/peer verification is exercised; server identity and certificate failures are separated from transient retries; worker lifecycle, authorization and readiness are supervised; file-backed secrets can be rotated without embedding credentials in connector JSON or environment values.

**Negative:** the file-backed adapter is not a full Vault/KMS integration; short-lived OIDC token rotation is supplied by an institution-managed agent; the institution must implement and review its own protected-reference/crosswalk module; host-level egress/DNS controls remain outside the application.

## Alternatives rejected

- Trust a caller-provided `peerVerified: true` flag: rejected because it does not prove a TLS handshake.
- Use global `fetch` with an undocumented custom TLS dispatcher: rejected in favor of an explicit Node HTTPS transport with visible certificate/hostname behavior.
- Put client keys or access tokens in connector JSON, environment variables or source control: rejected.
- Give one worker login unrestricted database access across all tenants: rejected; existing identity resolution and RLS apply per configured facility.
- Start the worker whenever the hospital API starts: rejected; partner polling is an independently approved deployment capability.
- Automatically infer partner-to-MEDFLOW patient or location identity: rejected; institution-managed crosswalks and human approval remain mandatory.
- Retry invalid certificate/hostname or revoked partner identity indefinitely: rejected; such failures are quarantined for review.

## Reversal / production gate

The synthetic mTLS handshake is tested against an ephemeral local TLS server with generated test certificates; it is not evidence of a live hospital connection. Before any real connector is activated, require:
- an approved implementation guide and source-authority agreement;
- a real partner endpoint, client certificate, CA bundle, certificate rotation/expiry process and verified handshake;
- institutional Vault/KMS credential adapter or an approved protected mount;
- reviewed protected-reference and crosswalk module, including identity ambiguity and correction handling;
- host firewall/egress allowlists, destination CIDRs, DNS-rebinding defenses and metadata-service blocking;
- service principal with least-privilege facility grants, token rotation and audit verification;
- backup/restore, retention, quarantine/redrive, downtime and reconciliation runbooks;
- formal security, privacy, clinical, operations and institutional owner approval.

Shadow observations remain isolated from clinical inbox/outbox processing. A transition to clinical workflow or partner write-back requires a separate ADR and independent acceptance.
