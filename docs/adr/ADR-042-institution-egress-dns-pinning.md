# ADR-042 — Institution-scoped egress policy and DNS-pinned partner transport

- **Status:** Accepted for synthetic sandbox use; live partner activation remains institution-gated.
- **Date:** 2026-12-22
- **Related:** ADR-027, ADR-028, ADR-029, ADR-030, `docs/architecture/partner-sandbox-runtime.md`.
- **Implementation:** `src/integration/partner-sandbox/egress-policy.js`, `mtls-transport.js`, `scripts/partner-sandbox-worker.js`.

## Context

The exact HTTPS origin and TLS hostname allowlist in the connector contract prevents arbitrary URL construction, but hostname validation alone does not prevent DNS rebinding. A design that resolves a hostname for inspection and then lets the HTTP client perform a second DNS lookup leaves a time-of-check/time-of-use gap. The supervisor also needs a destination policy that is institution-owned and narrower than a global worker permission.

The partner connector is not the authority for deciding which private or public networks an institution may reach. That authority belongs to the institution's network/security administration and must be bound to the tenant, facility and connector identity.

## Decision

1. Require an institution-owned `networkPolicy.resolveAllowedCidrs({ tenantId, facilityId, connectorId, hostname, port })` port in the read-only institutional `ports.mjs` module. There is no default allow policy. The provider must reject unknown connector/facility combinations and return only the approved CIDRs for that exact destination.
2. Keep destination CIDRs out of partner-submitted connector/profile JSON. The partner profile remains descriptive and the connector continues to carry an exact HTTPS origin and expected DNS hostname; neither can expand the institution's egress grant.
3. Before reading client private-key material, resolve both A and AAAA records through the institution-configured Node resolver. Bound the DNS deadline and answer count. Require at least one usable address and validate **every** returned address against the approved CIDR set. A mixed permitted/unpermitted answer is rejected as a whole; the transport never selects only the convenient answer.
4. Require explicit narrow CIDRs: host routes are allowed; non-host IPv4 networks must be /24 or narrower and non-host IPv6 networks /64 or narrower. RFC1918 and IPv6 ULA partner destinations are possible only when the institution explicitly approves their narrow ranges. Unspecified, link-local/metadata, multicast, reserved, documentation, transition and other enumerated special-purpose ranges are rejected even if a policy mistakenly includes them. Loopback is always rejected in runtime; a test-only override exists solely for the local synthetic TLS fixture and is not wired into the worker entry point.
5. Pin the HTTP client's custom `lookup` callback to the complete validated A/AAAA snapshot. The callback does not perform another DNS query and rejects a different hostname. This preserves the original URL hostname for the HTTP Host header, TLS SNI and Node's native certificate hostname validation.
6. After TLS `secureConnect`, verify that `socket.remoteAddress` is one of the pinned addresses before attesting the response. The immutable response evidence includes hashes of the approved CIDR policy, the resolved address set and the actual socket destination; raw destination IPs are not written to clinical evidence or worker logs.
7. Re-resolve and revalidate for every new request and every scheduler retry. All redirects remain disabled. Policy rejection is non-retryable and quarantines the job; transient DNS resolution failures use the bounded retry path. TLS certificate/hostname trust failures remain non-retryable.
8. Enforce an explicit request timeout handler that destroys the request. Node's `timeout` event alone does not abort a request.
9. Keep network segmentation, host firewall allowlists, institutional DNS resolver controls, metadata-service blocking and monitoring as mandatory independent controls. Application DNS pinning is defence in depth, not a replacement for a host or network firewall.

## Consequences

**Positive:** exact connector origin, institutional tenant/facility egress authority, A/AAAA validation, pinned DNS answers, TLS hostname identity and the actual connected socket destination are checked as one chain. A DNS answer change cannot silently redirect a later socket to an unapproved address.

**Negative:** the institution must maintain narrow CIDR policy and an approved DNS resolver. Legitimate partner DNS changes outside the declared ranges stop polling until a security/network operator updates the policy. The synthetic transport tests do not prove the institutional firewall, DNS resolver or a live partner endpoint.

## Alternatives rejected

- Validate the DNS answer, then allow a second DNS lookup by the HTTP client: rejected because it recreates a DNS-rebinding time-of-check/time-of-use window.
- Allow all RFC1918 destinations because MEDFLOW is on-premises: rejected because it would expose unrelated hospital systems, databases, management interfaces and metadata endpoints.
- Put CIDRs in partner-owned connector JSON: rejected because a partner must not authorize its own network reachability.
- Accept a response if the TLS certificate is valid regardless of the socket destination: rejected because TLS identity and destination network policy are separate controls.
- Retry an out-of-policy destination indefinitely: rejected because policy violations require operator/security review, not blind retries.

## Validation

Synthetic tests cover exact IPv4/IPv6 pinning, all-answer validation, mixed DNS answer rejection, explicitly approved private partner addresses, prohibited metadata/link-local/multicast/documentation ranges, oversized CIDR rejection, DNS failure classification, no second lookup, socket destination matching and a real local mTLS handshake. The existing runtime and PostgreSQL integration fixtures also require destination-policy evidence.

These tests are synthetic software checks. They do not constitute a live network penetration test, institution firewall validation, partner interoperability certification, regulatory conformity assessment or production readiness statement.

## Technical references

- OWASP, [Server Side Request Forgery Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html): exact hostname allowlists, all resolved IP answers, DNS rebinding and IP-pinned connections preserving hostname/SNI.
- Node.js 22, [Net API — BlockList](https://nodejs.org/download/release/v22.21.0/docs/api/net.html): native IPv4/IPv6 address and subnet matching.
- Node.js, [HTTP API — timeout behavior](https://nodejs.org/api/http.html): a timeout event does not itself abort the request; the request must be destroyed or aborted.

## Reversal / live-activation gate

Before a real connector is enabled, require: signed destination ownership and CIDR review; institution-controlled A/AAAA resolver and DNSSEC/monitoring policy as applicable; egress firewall allowlist matching the same or narrower destinations; explicit denial of cloud metadata and unrelated management/database networks; confirmed partner certificate/hostname and CIDR ownership; network change and certificate rotation runbooks; audit of policy changes; and security/privacy/clinical/operations sign-off. Any new destination, protocol, redirect or write-back capability requires a separate reviewed ADR.
