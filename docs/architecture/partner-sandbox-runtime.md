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

Migration `0029_partner_sandbox_runtime.sql` creates the following tenant/facility-scoped resources in the existing `integration` schema:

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


## 14. Distributed capacity admission across worker replicas

The partner poll scheduler now uses PostgreSQL as its shared admission authority. The feature is intentionally scoped to service code `partner_sandbox_poll`; it does not claim to be a global resource manager for every MEDFLOW worker service.

- `integration.partner_worker_capacity_policies` stores one policy per tenant and service. A new tenant-service policy defaults to **8 concurrent leases across the institution** and **4 per facility**. An institutional administrator with the separate `integration.partner.sandbox.capacity.manage` grant can configure a global limit of 1–256 and a per-facility limit of 1–50, never greater than the global limit.
- Every claim and policy-configuration transaction first acquires the same namespaced `pg_advisory_xact_lock(hashtextextended(...))` derived from tenant and service. This transaction-scoped advisory lock serializes admission and policy changes across replicas without granting workers UPDATE access to the policy row (PostgreSQL applies UPDATE RLS policies to `SELECT FOR UPDATE`). The policy row is then read normally, and job rows continue to use `FOR UPDATE SKIP LOCKED`. The lock is released automatically at commit/rollback; no database transaction is kept open during network requests. Every code path that admits work for this service must use this lock.
- Admission counts active reservations across the tenant and separately for the calling facility. The admitted batch is capped by the minimum of the requested batch size, remaining tenant capacity and remaining facility capacity.
- Each claimed job receives a random `capacity_reservation_id`. The job row and opaque capacity reservation are written in the same transaction, with a composite foreign key linking the reservation to that job. The existing lease token and monotonically increasing lease generation remain the fencing authority for completing, retrying, quarantining or releasing work.
- Completion, retry, quarantine and graceful-shutdown release remove the exact reservation in the same transaction that ends the job lease. An expired reservation no longer counts even if its physical row remains until a claim in that facility performs cleanup. A dead node therefore cannot permanently consume capacity.
- RLS limits policy records to the tenant control plane. A process-authorized worker may inspect only opaque reservation identifiers, facility identifiers and expiry timestamps tenant-wide to compute available capacity; insertion and deletion of reservations are limited to the facility in its verified authorization context. This table contains no patient, encounter, FHIR payload or protected source-reference data.
- Lowering a policy does not revoke active leases. New work is admitted only when active usage falls below the new limits. This avoids killing in-flight requests or invalidating an already-issued fencing token during a configuration change.
- Migration `0028_partner_worker_global_capacity.sql` creates the policy/reservation tables, backfills existing leased jobs before enforcing the new invariant, and adds the dedicated capacity-management permission. For this schema cutover, stop legacy partner-worker processes before applying the migration: pre-migration finalizers do not know about capacity reservations. New workers can reclaim backfilled leases after their original expiry. Do not run mixed old/new worker versions against the new constraint.

The transaction advisory lock makes admission linearizable per tenant/service as long as every claim/configuration path follows the shared lock contract.

The advisory lock uses an application-owned key namespace (`medflow.partner-worker-capacity.v1`) plus the tenant/service identity. Hash collisions can cause unrelated admission transactions to wait, but cannot bypass the quota; all claims still compute capacity from the tenant-scoped reservation rows. The policy-management API takes the identical lock so a limit update cannot interleave with a claim decision. It replaces the policy row with `DELETE + INSERT` in one transaction; the application role has no UPDATE grant on that table, and RLS reserves delete/custom insert for `integration.partner.sandbox.capacity.manage`. A failed replacement rolls back atomically. It intentionally serializes only the short database admission transaction; work execution remains parallel across replicas. The per-facility sublimit reduces domination by a busy facility, but this version does **not** implement strict round-robin fairness or weighted priorities. A worker process can still use only its configured local concurrency, while the database prevents all replicas combined from exceeding the institution-wide lease budget.

This is a logical in-flight job budget, not a direct CPU, RAM, file-descriptor, HTTP-connection or database-connection quota. It currently controls the synthetic partner FHIR polling worker only. Other worker services must define their own service code, operational limits, authorization grant and test contract before they can share this coordinator. The circuit breaker introduced in ADR-032 remains process-local.

On-prem deployments still need PostgreSQL HA/failover, backups, time synchronization, connection-pool sizing, monitoring for long policy-row waits and alerts for expired/reclaimed leases. These automated synthetic tests are not hospital acceptance, production load certification, clinical validation or high-availability certification.
