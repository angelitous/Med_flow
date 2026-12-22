# MEDFLOW — Partner sandbox runtime

**Status:** implemented synthetic sandbox runtime, persistent scheduler, concrete Node mTLS transport and supervised on-prem worker; not a live hospital connector.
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
- The production transport now uses Node's HTTPS/TLS socket directly. It loads the configured client certificate, private key and partner CA bundle from the institution-controlled read-only credential mount, verifies that certificate and key match, checks client-certificate validity, sets TLS 1.2 as the minimum and relies on Node TLS chain plus hostname validation. It attaches a per-response peer attestation only after `TLSSocket.authorized`, SNI/servername and peer-certificate checks succeed. A caller-supplied boolean no longer establishes trust.
- The default credential adapter maps the Vault-shaped connector reference to an institution-managed file directory; it is **not** a HashiCorp Vault API integration. It rejects symbolic-link paths and group/world-accessible private keys, reads key material per connection and zeroizes the key buffer after the TLS handshake.
- The connector's hostname allowlist is paired with an institution-owned `networkPolicy.resolveAllowedCidrs({ tenantId, facilityId, connectorId, hostname, port })` port. The transport resolves A/AAAA once, validates every answer against narrow institutional CIDRs, pins the complete set in the HTTPS lookup callback and checks the actual socket remote address after TLS handshake. The partner-owned connector JSON cannot expand this policy.
- RFC1918 and IPv6 ULA destinations are permitted only when the institution explicitly approves a narrow CIDR for that connector and facility. Unspecified, loopback, link-local/metadata, multicast, reserved, documentation and other special-purpose ranges are denied. A mixed permitted/unpermitted DNS response is rejected in full.
- This application-level control does not replace host-level egress policy. Production deployment still requires an institution-controlled DNS resolver, network/firewall allowlists, metadata-service and unrelated management/database blocking, and monitoring. DNS answers are revalidated on every request/retry; there is no second unchecked DNS lookup.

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

## 10. Concrete mTLS transport

`src/integration/partner-sandbox/mtls-transport.js` implements the production transport boundary:

- exactly the connector's HTTPS origin and FHIR base path are accepted; the only allowed request is an abortable `GET`, with FHIR JSON `Accept` and optional valid `If-None-Match`;
- caller-supplied Authorization/Cookie headers, query strings, fragments, URL credentials, other origins and redirect handling are rejected;
- an institution-owned network policy resolves narrow allowed CIDRs by tenant/facility/connector/hostname/port; A and AAAA responses are validated as a set, then pinned so the HTTPS client cannot perform a second DNS query;
- Node TLS validates the server chain against the provisioned CA bundle and validates the expected DNS hostname; TLS below 1.2 is rejected;
- the transport emits per-response evidence (`TLSSocket.authorized`, negotiated TLS version, expected server name, peer certificate SHA-256, client certificate SHA-256, destination-policy digest, resolved-address-set digest and actual socket-destination digest); the actual `socket.remoteAddress` must match the pinned set before the response can be attested; MEDFLOW quarantines responses that lack that evidence;
- trust failures (bad CA, hostname, expired certificate or rejected client certificate) are non-retryable and quarantine the job; ordinary network/timeouts remain in bounded retry policy.

The file-backed credential provider expects `client-cert.pem`, `client-key.pem` and `server-ca.pem` below the root mapped from the connector's Vault-shaped credential reference. It is a read-only institutional mount adapter, not a Vault API integration. A deployment can replace it behind the credential-provider interface.

## 11. Supervised on-prem worker

`scripts/partner-sandbox-worker.js` starts the worker as a separate service. It:
- rereads a protected, atomically rotatable OIDC access token on every cycle, rejects symlink/file-change races and verifies issuer/audience/JWKS plus an explicitly configured maximum 10-minute `exp - iat` lifetime;
- resolves normal MEDFLOW authorization independently for each explicitly configured tenant/facility pair using `integration.partner.sandbox.process`;
- processes configured scopes sequentially, with bounded per-scope batch and concurrency; it never enumerates tenants or uses an elevated SQL role;
- contains authorization and batch failures to the affected tenant/facility scope, with a process-local circuit breaker and one half-open probe; healthy scopes continue in the same cycle;
- propagates shutdown through active batches and transports, releases unstarted fenced leases without consuming retry attempts, and applies a 30-second margin between worst-case request waves and lease expiry;
- loads an institution-reviewed `.mjs` ports module for protected resource references and trusted encounter/location crosswalks;
- exposes loopback-only `/healthz` and `/readyz` probes, sanitized cycle logs and graceful SIGTERM/SIGINT handling.

The on-prem Compose profile `partner-worker` is opt-in and not started by the default hospital service command. The worker has a 90-second stop grace period; the configured batch/concurrency combination must fit its worst-case 30-second remote request waves plus a 30-second lease safety margin.

## 12. Deployment and activation boundary

The implementation now includes the synthetic connector registry, approval flow, target enqueueing, PostgreSQL cursor/shadow repositories, leased worker, concrete mTLS transport and opt-in supervisor. The following remain separate institutional gates:

- production Vault/KMS integration instead of the default file-backed secret-mount adapter;
- institution-specific DNS resolver controls and host/network firewall egress allowlists consistent with the application CIDR policy, including metadata-service and unrelated management/database blocking;
- an institution-specific, reviewed `ports.mjs` implementation for protected resource-reference custody, operator-approved crosswalks and per-connector destination CIDRs;
- institution-specific onboarding for partner implementation guides, vocabulary and source-authority mappings;
- operator UI for quarantined/dead queues, reviewed redrive, certificate rotation and partner downtime;
- backup/restore and retention schedules for connector metadata, cursor state and shadow evidence;
- approved live partner sandbox credentials and clinical/security/privacy/operations acceptance.

No PHI production activation is authorized by this synthetic runtime. No partner write-back, Patient search, automatic MPI match, encounter discharge, bed assignment, clinical signature or financial transaction is implemented. Shadow observations are not routed into the clinical inbox/outbox and do not mutate clinical or operational domain state.

A live partner requires its signed implementation guide, source authority, endpoint/network and certificate controls, protected payload/reference custody, retention policy, outage/correction contract, read-back and shadow comparison evidence, a rollback plan and formal institutional approval.


## 13. Scope isolation, circuit breaking and shutdown recovery

The supervisor isolates failures by the explicit tenant/facility scope key. A failed membership/policy lookup or an entirely degraded batch is recorded and contained; subsequent scopes still run in the same cycle. The loopback readiness response reports successful, failed, skipped and open-circuit scope counts without exposing tenant/facility identifiers.

A process-local circuit breaker opens after three consecutive all-failed scoped batches, or immediately for a scope authorization/context denial. Cooldown starts at 30 seconds and grows exponentially to a five-minute cap. An expired circuit permits exactly one half-open probe; a successful scope cycle closes the circuit. The breaker is intentionally process-local and is a pressure valve, not a distributed truth source. Durable attempt counts, due times and retry backoff remain in PostgreSQL, so restart does not erase job state.

Shutdown uses one AbortSignal from supervisor to each scoped batch and into the FHIR transport. The batch scheduler does not start additional claimed jobs after cancellation. Unstarted leases are released using the current fencing token; active requests are aborted and released if they have not already committed durable shadow evidence and cursor state. Lease release decrements the claim attempt counter, records a sanitized `WORKER_SHUTDOWN` code and makes the job due immediately. A stale worker cannot release a superseded lease.

For the bounded transport contract, the supervisor computes the maximum request waves as `ceil(batchLimit / concurrency) * 30 seconds` and requires at least another 30 seconds of lease margin. This is a deterministic guard, not a substitute for monitoring clock skew, database latency, host pauses or unexpected process stalls.

## 14. Distributed worker admission and institution-wide quotas

Migration `0028_partner_worker_distributed_capacity.sql` adds one admission policy per institution (tenant) and service. The initial service is `partner_fhir_poll`. The policy is deliberately **tenant-wide**, not process-local and not per facility: workers executing for different facilities under the same institution share one concurrency ceiling and one request-rate budget.

The policy row is locked with `SELECT ... FOR UPDATE` inside the same authorized PostgreSQL transaction that claims jobs. This row is the distributed admission mutex. It serializes the capacity calculation across every worker replica and facility before any new job lease is admitted. The transaction first expires old entries in `partner_worker_capacity_leases`, counts the tenant-wide unexpired reservations in that table, calculates available concurrency, refills a token bucket using PostgreSQL time, and limits the claim to the smaller of:
- caller batch limit;
- remaining institution-wide concurrent leases;
- whole request-admission tokens available.

Tokens are consumed only for jobs successfully claimed. A claim consumes a token even if a worker subsequently shuts down before opening the remote request; this is intentionally conservative and avoids over-admission under cancellation or process failure. Tokens refill continuously at `max_requests_per_minute / 60` per second and are capped at the configured rate. Database time, not worker clocks, controls refill and lease expiry.

The default policy is 2 concurrent jobs and 60 admissions/minute. It is inserted lazily by an authorized worker if an institution has no connector-backed policy after migration. Institutions can configure limits using `configurePartnerWorkerCapacity(pool, capacityManagerContext, { maxConcurrent, maxRequestsPerMinute })`. Limits are bounded to 1–32 concurrent jobs and 1–3600 admissions/minute. The function requires the separate `integration.partner.worker.capacity.manage` permission, writes an audit event, and refuses a downsize below the currently active reservation count. RLS, column-level grants and a database trigger independently prevent process permissions from changing configuration values or impersonating the policy editor.

This is horizontal coordination without another infrastructure dependency: PostgreSQL is already the on-premises system of record and acts as the linearization point for admissions. Workers remain stateless replicas. Existing per-job lease tokens and monotonically increasing lease generations remain the execution fences. When a node crashes, its job leases stop counting after `lease_until`; another worker can reclaim due work, increment the lease generation and proceed. A stale worker cannot complete, release or persist against a reclaimed job.


The count does **not** read other facilities' `partner_poll_jobs` rows through a widened RLS policy. Instead, every admitted job receives a reservation in `partner_worker_capacity_leases`, keyed by tenant, service, facility/job foreign key, opaque lease token/generation, owner and expiry. No patient or clinical data is stored. Column-level grants prevent workers from selecting the facility, job and owner fields; they can inspect only the tenant/service, opaque lease token/generation and expiry needed for global accounting. Tenant-scoped RLS lets authorized workers count and expire reservations without granting cross-facility access to job records. A live reservation is inserted in the same transaction as its job lease and removed only after the fenced job transition leaves the leased state. Active reservations cannot be deleted by another facility or worker owner. A database `AFTER UPDATE` trigger on `partner_poll_jobs` creates the reservation automatically whenever a row transitions into `leased` or a new fencing token/generation is installed. A separate `BEFORE UPDATE` guard requires a fresh token, exactly next generation, current owner and future expiry; only the current owner may transition an unexpired lease, and an unexpired lease cannot be silently replaced. The reservation INSERT trigger independently locks the institution policy, validates the exact matching job/owner/facility, checks the global concurrent count, recomputes the token bucket from `clock_timestamp()` and debits one token. If quota validation fails, the job UPDATE and reservation insert both roll back. Thus a direct job UPDATE cannot skip quota admission. The policy UPDATE trigger rejects a process trying to mint tokens beyond elapsed-time refill. Missing or superseded reservations fail closed. Migration 0028 backfills still-live leases before workers use the new admission path.

Changing institution-wide limits uses the separate `integration.partner.worker.capacity.manage` permission, rather than reusing connector-management permission. The grant is validated through MEDFLOW's usual institutional authorization transaction; the database trigger and RLS independently restrict policy changes to that permission and bind the editor identity to the authenticated actor. The process permission can create only the fixed safe default and can update only token-bucket accounting; database triggers cap token refill and prevent token minting. Reservation insertion itself consumes one token and is the final database-level admission check.

The guarantee is bounded and must not be overstated. Under normal operation, all workers must claim through this locked policy row, so concurrent unexpired job leases cannot exceed the configured institution-wide ceiling. If a process is paused beyond its lease expiry and later resumes while its partner GET is still outstanding, the remote read itself may overlap a replacement request; fencing prevents stale MEDFLOW writes but cannot revoke a request already received by an external HIS. The 30-second request timeout, lease safety margin, abort propagation and monitoring reduce this window but do not make an external partner endpoint transactional. A stricter exactly-once remote-read guarantee is not claimed.

The policy is fail-closed: if PostgreSQL policy access or locking fails, the worker does not fall back to its local concurrency setting. The row lock is held only during the claim transaction; it is never held across partner network I/O. The token bucket and quota are specific to `partner_fhir_poll`; future worker services must receive an explicit service code, policy and tests rather than sharing an implicit default. The process-local circuit breaker remains a local protective mechanism and is not treated as the cluster-wide admission source.

