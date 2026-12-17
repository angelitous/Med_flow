# MEDFLOW Core security and authority model

## Authority chain

Authentication establishes an actor identity from an institution-controlled identity provider. Authorization evaluates the current actor, tenant, facility, department/care relationship, purpose of use, resource, action, policy version and session status. Delegation is a separately governed scope. Approval is an explicit attestation bound to the exact record revision and action. Audit records retain the decision and evidence necessary to reconstruct it.

These concepts are not interchangeable. A role string, JWT claim copied from a client, button visibility or `approved: true` field is not approval evidence.

## Required enforcement points

- authenticate and authorize on the server for API reads/writes, object dereference, exports, background jobs, event consumption, administrative tools and replay;
- deny by default when identity, policy, tenant, facility, purpose, freshness or authority is missing or ambiguous;
- re-check revocation and identity status at the mutation/consumer boundary, not only at login;
- separate human user, service and system principals; service identities have narrowly scoped actions and credentials;
- bind approval to authenticated reviewer, authorized role/competence, target, record version, source/provenance, timestamp, reason and non-replayable attestation reference;
- scope break-glass to a justified emergency, minimum duration and permissions, with retrospective review;
- prevent cross-tenant and cross-facility access in application repositories and in persistence policy; do not rely on UI filtering;
- redact patient identifiers and clinical payloads from logs, traces, metrics, event headers and error telemetry;
- record privileged access, policy changes, identity changes, break-glass, data export, replay and amendment in tamper-evident audit storage.

## Automation authority

Automation mode is adaptive, but confidence or model output cannot increase institutional authority. Administrative routing and reversible actions can be considered only under an approved policy, fresh authoritative inputs, scoped service identity, idempotency and bounded recovery. Clinical content generation remains an unapproved draft. Clinical decisions, medication orders, record signing and consequential resource/finance commitments remain human-authorized according to institutional policy. An approval cannot cure stale or untrusted source data.

## Synthetic identity lab

The simulator uses opaque synthetic sessions and server-held principal object identity; tests cover forged principals, expired/revoked sessions, suspended identities, tenant/facility/purpose mismatch, missing permission and event-worker scope. It does not implement OIDC, SAML, MFA, certificate/signature verification, secure cookies, key rotation, federation, institutional HR/credentialing or cryptographic audit. It is not evidence that MEDFLOW authentication is secure.

## Security test gates before real records

1. threat model and data-flow inventory approved for the specific deployment;
2. institutional IdP integration and revocation service tested under outage and cache expiry;
3. RBAC/ABAC negative tests across endpoints, queries, background queues, exports and objects;
4. PostgreSQL RLS/constraint tests with pooled connections and restricted roles;
5. cryptographic key custody, rotation, backup and recovery verified;
6. audit integrity, retention, legal hold, privileged access and incident response tested;
7. external egress, telemetry, dependency, SBOM and supply-chain controls reviewed;
8. penetration testing and institution security acceptance completed.

The current laboratory demonstrates only selected deterministic authorization contracts. It is not a security certification, penetration test, privacy assessment or legal compliance determination.
