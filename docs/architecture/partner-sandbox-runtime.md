# MEDFLOW — Partner sandbox runtime

**Status:** implemented synthetic sandbox runtime and conformance tests; not a live hospital connector.
**Parent contract:** ADR-027 / `synthetic-his@1.0.0`.
**Execution scope:** one pre-authorized FHIR R4 Encounter read, one institution-bound tenant/facility, mTLS transport, shadow evidence only.

## 1. Why this layer exists

The FHIR CapabilityStatement probe proves only that an allowlisted endpoint can describe its capabilities. The adapter harness proves that a supplied resource can be normalized. Neither proves that MEDFLOW can execute a bounded read safely, handle HTTP versioning, persist a replay-safe observation or advance a source cursor without losing evidence.

This runtime closes that narrow gap for a synthetic partner. It is not yet a general connector platform or an institution onboarding wizard.

## 2. Runtime path

```text
institution-managed partner registry
  | connector id + tenant/facility + exact origin + secret reference
  v
connector contract validation
  | sandbox only / FHIR R4 / mTLS / read Encounter only
  v
institution-managed transport boundary
  | peer identity attestation / AbortSignal / no redirects
  v
GET /Encounter/{pre-authorized-id}
  | optional If-None-Match
  v
bounded response + FHIR profile / ETag validation
  v
trusted identity and location crosswalk
  v
redacted shadow observation (idempotent)
  v
cursor compare-and-swap
  | only after shadow evidence is confirmed durable
  v
operator comparison / reconciliation
```

## 3. Registry and trust contract

The connector record is separate from the clinical partner profile. The clinical profile describes message/resource semantics and source authority; the connector record binds that profile to a tenant, facility, exact endpoint origin, TLS server identity, secret reference, rate/retry limits and permitted interactions.

Required invariants:
- Only `environment=sandbox`, `protocol=fhir-r4`, the matching synthetic profile and `shadowOnly=true`.
- One configured FHIR Encounter read by a resource ID supplied by a trusted institutional crosswalk. No Patient read, patient search, Encounter search, arbitrary path, network discovery or user-provided endpoint.
- Exact HTTPS origin allowlist; DNS hostname only; no URL credentials/query/fragment; no redirect following.
- mTLS credential is a Vault reference, never a certificate, private key, token or password in the connector record.
- The transport port must attest the configured credential reference, verified peer and expected server name. The institutional transport implementation—not this adapter—must actually terminate TLS, validate certificate chains/hostname and retrieve the referenced key material from the institution's secret manager.
- The application-level allowlist is not a substitute for host-level egress policy. Production deployment requires DNS resolution controls, private-address/metadata-service egress blocking, firewall policy and protection against DNS rebinding at the connector host/network boundary.

The current JSON contract is in `contracts/partners/sandbox-connector/v1`. It is intentionally closed: unknown properties and inline secret material are rejected.

## 4. HTTP and FHIR semantics

- Only `GET /Encounter/{id}` is constructed by the runtime. `redirect: error`, bounded timeout, `cache: no-store`, FHIR JSON content type and a decompressed response byte ceiling are enforced.
- A previous cursor produces `If-None-Match`; HTTP 304 is accepted only when a stored baseline exists.
- HTTP ETag version must match the resource's opaque `meta.versionId`. The value is retained as an opaque token and is not sorted or converted into a MEDFLOW aggregate version.
- 401/403 pause the connector for security review; 404/410 are non-retryable source-unavailable states; transient 408/425/429/5xx responses produce bounded retry plans with capped exponential delay and bounded `Retry-After`.
- No transport retry loop blocks a worker. The scheduler owns attempt accounting and rescheduling.

## 5. Shadow evidence and cursor safety

The runtime does not write to the existing event inbox, outbox, encounter domain or partner server. It sends a redacted observation to an institution-provided shadow evidence store. The observation contains an internal MEDFLOW encounter UUID when a trusted crosswalk resolves one, status/location, source version, timestamps and a payload digest. It excludes the partner Encounter ID, Patient reference, patient name and clinical narrative. A SHA-256 opaque source-reference digest is used as the cursor key.

The shadow sink must implement idempotent append using the observation ID. It must return `{ stored: true }` only after durable persistence. Cursor advancement uses an optimistic compare-and-swap revision and occurs only after that confirmation. If the sink fails, the cursor does not move. If cursor CAS conflicts after observation persistence, a retry is safe because the shadow append is idempotent.

FHIR non-discharge states may be recorded as non-discharge observations, but they are never reinterpreted as a discharge candidate. Unknown status, malformed resource, ETag mismatch, invalid crosswalk or resource identity mismatch is quarantined without advancing the cursor.

## 6. Failure and retry model

| Outcome | Runtime behavior |
|---|---|
| 200 valid Encounter | Validate, normalize, append shadow evidence, then advance cursor |
| 304 with baseline | No observation or cursor mutation |
| 304 without baseline | Quarantine; initial snapshot is missing |
| 401 / 403 | Authorization blocked; human/security intervention |
| 404 / 410 | Source resource unavailable; no blind retry |
| 408 / 425 / 429 / 500 / 502 / 503 / 504 | Return bounded retry plan |
| Timeout / transport failure | Return bounded retry plan |
| Oversized/malformed payload or ETag mismatch | Quarantine; no cursor advancement |
| Shadow sink unavailable | Preserve cursor and retry through the scheduler |
| Cursor conflict | Keep idempotent shadow evidence; re-read cursor before next attempt |

## 7. Deployment and activation boundary

The implementation currently includes the connector contract, runtime, synthetic example, and unit tests. It deliberately does **not** include:
- a production credential provider, mTLS client implementation or live secret-manager adapter;
- a database migration/repository for connector records, cursors or shadow evidence;
- a scheduler/lease worker for partner pulls;
- partner-specific approval, certificate rotation, DNS/egress firewall enforcement or live sandbox access;
- automatic routing from shadow evidence into the durable clinical event inbox;
- write-back, Patient search, MPI matching, bed assignment, discharge mutation, signature or clinical decision.

These are separate institutional integration gates. A live partner must supply its implementation guide, signed source authority, test credentials, certificate identity, endpoint allowlist, retention requirements and downtime/correction policy. Security, privacy, clinical and operations owners must approve a shadow comparison before any downstream workflow activation.
