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

## 7. Durable registry and approval

Migration `0027_partner_sandbox_runtime.sql` creates the following tenant/facility-scoped resources in the existing `integration` schema:

- `partner_connectors`: immutable partner-profile and connector JSON snapshots, canonical digests, activation status and creator/approver/activator identities.
- `partner_connector_targets`: one pre-authorized resource target per partner and digest. It stores a protected-reference URI and a 256-bit source-reference digest, never the external FHIR resource ID.
- `partner_poll_jobs`: recurring poll state, bounded attempts, due time, lease token, lease generation, owner and expiry.
- `partner_connector_cursors`: ETag, opaque version token and optimistic revision for each target.
- `partner_shadow_observations`: append-only redacted outcome, internal aggregate/location reference, source lineage and payload digest.
- `partner_poll_job_transitions`: append-only audit trail for enqueue, claim/reclaim, completion, retry and quarantine.

Registration is restricted to the closed synthetic partner schema and sandbox connector schema. Connector JSON can contain a Vault reference and TLS server name, but never certificate bytes, private keys, access tokens or passwords. The partner profile schema is validated again at the persistence boundary so unknown fields—including accidental patient data—cannot be stored.

Connector activation has a two-person gate: the creator cannot approve their own connector. The record must transition from `draft` to `approved` before it can become `active`. “Active” here means active for the synthetic sandbox only; it does not authorize a production connector.

## 8. Tenant scope and database permissions

The application uses the existing `medflow_app` role with RLS forced on all new tables. Permissions are explicit:

- `integration.partner.sandbox.read`: inspect the connector, job, cursor and shadow projection for the authorized facility.
- `integration.partner.sandbox.manage`: register, independently approve and activate connectors; add pre-authorized targets.
- `integration.partner.sandbox.process`: claim jobs, persist cursors and append shadow observations.

The worker receives a MEDFLOW authorization context resolved from an active service principal, current facility membership, role binding, policy grant and verified token. It processes one tenant/facility scope at a time. It does not scan every tenant and does not use a BYPASSRLS or superuser login.

The resource-reference vault is responsible for validating that the protected reference belongs to the connector and returning the external Encounter ID only at execution time. The runtime receives a trusted 256-bit reference digest separately. PostgreSQL persists the protected reference URI and digest, not the partner resource ID. The transport provider retrieves the referenced mTLS material from the institutional secret manager and must validate the actual peer certificate chain and server name.

## 9. Poll scheduler, retries and fencing

The worker claims due jobs with `FOR UPDATE SKIP LOCKED`. Each claim increments the attempt count and lease generation and assigns a new random fencing token. Expired leases can be reclaimed; a worker with an older token/generation cannot complete, quarantine or reschedule a job after another worker has reclaimed it.

Worker concurrency is bounded from 1 to 8. The connector contract controls a poll interval between 30 seconds and 24 hours, and retry attempts and delays are bounded. Successful and 304 polls return the job to `pending` with the next scheduled time. Transient transport/server failures receive a capped retry; exhausted work becomes `dead`; invalid source/profile, authorization failures or conflicting shadow evidence become `quarantined`.

The worker does not hold a database transaction open during network access. It claims and commits a lease, performs the one remote GET through the injected mTLS transport, writes a shadow observation in a separate authorized transaction, advances the cursor with compare-and-swap only after durable evidence, then finalizes the job under its lease token.

## 10. Deployment and activation boundary

The implementation now includes the synthetic connector registry, approval flow, target enqueueing, PostgreSQL cursor/shadow repositories and recurring leased worker. The following remain unimplemented and are separate institutional gates:

- a concrete production mTLS transport and Vault/secret-manager adapter;
- host-level egress allowlisting, DNS-rebinding protection and private-address/metadata-service blocking;
- institution-specific onboarding for non-synthetic partner implementation guides, vocabulary and source-authority mappings;
- operator UI for quarantined/dead queues, reviewed redrive, certificate rotation and partner downtime;
- backup/restore and retention schedules for connector metadata, cursor state and shadow evidence;
- approved live partner sandbox credentials and clinical/security/privacy/operations acceptance.

No PHI production activation is authorized by this synthetic runtime. No partner write-back, Patient search, automatic MPI match, encounter discharge, bed assignment, clinical signature or financial transaction is implemented. Shadow observations are not routed into the clinical inbox/outbox and do not mutate clinical or operational domain state.

A live partner requires its signed implementation guide, source authority, endpoint/network and certificate controls, protected payload/reference custody, retention policy, outage/correction contract, read-back and shadow comparison evidence, a rollback plan and formal institutional approval.
