# MEDFLOW — Private hospital integration profile

**Status:** architecture increment for discovery and synthetic validation; no live private-hospital connector is claimed.  
**Fit:** ADR-008/ADR-011 modular monolith, existing Workflow/Task runtime, existing integration outbox/inbox and institution-controlled on-premises deployment.

## 1. Decision

Extend the current integration architecture with a reusable **private-hospital adoption profile**, not a second platform. The first workflow is read-only discharge-to-bed-turnover coordination. The incumbent HIS/ADT remains authoritative for discharge and official bed status; MEDFLOW owns only its operational case, tasks, evidence and reconciliation record.

Do not build a new workflow engine, duplicate the outbox/inbox, create a second bed ledger, or require replacement of the customer's HIS/EHR/ERP. Use the existing Core runtime, a bounded-context partner adapter and a rebuildable operational projection.

## 2. Logical flow

1. Register the partner with institution/facility scope, authenticated endpoint identity, protocol/version, allowed message types, field-level source authority, data classification, allowed direction, timeouts, rate limits, owner and support contact.
2. Accept traffic only from allowlisted partner identities/endpoints. No arbitrary endpoint URL may be provided by a model or a user.
3. Validate message schema/profile, partner/facility, event identity, source revision/time, patient/encounter crosswalk and authority. Unknown or ambiguous mappings are quarantined rather than guessed.
4. Map the validated message through an anti-corruption adapter into a canonical domain command/event. Preserve original source codes, timestamps, identifiers and mapping version; carry only opaque references and minimum necessary metadata.
5. Reuse the existing transactional outbox and consumer inbox for durable delivery, deduplication, ordering checks, retries, dead-letter and replay. Delivery is at-least-once; do not claim end-to-end exactly-once delivery.
6. Reuse the existing Workflow/Task runtime for role ownership, due time, handoff, escalation and evidence requirements.
7. Record authorized human completion evidence, then read back the authoritative bed state from the source partner.
8. Close only when source read-back, operational evidence, time ordering and facility scope agree. Otherwise keep the case open/stale/awaiting reconciliation.

## 3. Partner authority registry

Authority is specific to each hospital, partner and field; there is no safe global source-of-truth decision.

| Resource / field | Typical authority; confirm per site | MEDFLOW behavior |
|---|---|---|
| Patient identity / MRN | Hospital MPI or designated HIS | Opaque internal reference and governed crosswalk; ambiguous identity remains unresolved |
| Admission, discharge, transfer | Designated HIS/ADT | Consume verified events; never originate competing ADT state |
| Bed assignment / available status | HIS/ADT or formally designated bed-management system | Build a projection with source, revision and freshness; one writer only |
| Housekeeping work / completion | MEDFLOW only if the hospital adopts its workflow authority; otherwise FM/CMMS | Own task custody and evidence, not clinical discharge authority |
| Clinical notes, orders, signatures | Existing EHR/HIS clinical source | Link and coordinate; never alter/sign in this wedge |
| Charges, payer and account balance | Finance/ERP/RCM/insurer | Out of scope until authority, data contract and reconciliation are approved |

Each partner profile binds protocol version, implementation guide/profile, terminology mapping version, allowed fields, authority, freshness threshold, correction policy, replay rule, credentials and conformance fixtures.

## 4. Protocol and anti-corruption layer

Use the interface the hospital already runs, not a standards rewrite project.

- **HL7 v2 ADT/MLLP:** support only contracted versions, trigger events, segments, ACK behavior and facility routing. Preserve a protected raw-message reference/checksum under institutional retention policy. Distinguish transport ACK from accepted business processing.
- **FHIR REST:** use only partner-confirmed release, profiles, CapabilityStatement and interactions. Do not assume support or perform lossless version conversion without evidence. FHIR is not the authentication, authorization or audit protocol; reuse institutional identity, policy and audit services.
- **DICOM/DICOMweb:** not required for bed-turnover v1; add only for a later imaging workflow with a separate acceptance plan.
- **Legacy API/file interfaces:** implement behind a narrow adapter with schema validation, integrity checks, allowlisted routes, bounded batches and reconciliation.

The anti-corruption layer maps partner concepts to MEDFLOW bounded contexts while preserving source codes, units, provenance and mapping version. Reject ambiguous or unsupported concepts instead of silently coercing them.

## 5. Reliability under burst, delay and failure

- Deduplicate by partner identity + event/message ID + payload digest. Reuse of an ID with changed payload is a conflict/quarantine event.
- Track aggregate version and source event time. Reject stale revisions; defer version gaps; replay only after missing revisions are resolved.
- Use bounded queues/batches, worker concurrency limits, connection-pool limits, request-size limits, timeouts, exponential backoff with jitter, dead-letter and operator-visible replay.
- Preserve per-aggregate ordering. A later bed-available event cannot close the case before earlier discharge/turnover facts have been reconciled.
- Lost acknowledgements can produce duplicate delivery. Consumer effects must be idempotent and committed with inbox state in one transaction where supported by the database boundary.
- Monitor queue depth/age, oldest unprocessed event, retry/dead-letter rate, duplicate suppression, source freshness, adapter latency, error class and reconciliation age.
- Missing or failed integration never becomes numeric zero, success or an available bed.

## 6. Security and data boundaries

- Operate inside the institution-controlled network boundary; no public SaaS runtime dependency for core workflows.
- Use partner allowlists, mTLS where supported, certificate checks, outbound egress control and bounded connection pools.
- Resolve actor, tenant, facility, purpose and permissions server-side for every read/mutation. Request headers and event payloads are selectors, not grants.
- Queue envelopes contain opaque references and minimum metadata, not bulk PHI. Protect raw messages/media separately with institution-controlled encryption, retention and legal-hold policy.
- Audit actor/service identity, source partner/ID/revision, mapping version, decision, time, correlation and resulting authoritative read-back.
- Read-only shadow mode is the default commissioning phase. Write-back requires site-specific authority, typed command, permission, idempotency, reconciliation and rollback approval.
- AI cannot authorize, resolve identity, determine official bed state or close a case. Human approval is required for consequential operations.

## 7. Failure behavior

| Failure | Required behavior |
|---|---|
| HIS/ADT unavailable | Mark source state stale/unknown; keep case; bounded retry; no false availability |
| Duplicate event | Suppress identical replay; quarantine altered payload |
| Out-of-order/version gap | Defer boundedly; recover missing revision; display pending state |
| Unknown identity crosswalk | Quarantine; do not auto-link |
| Facility mismatch | Deny and audit; no cross-facility disclosure |
| Missing housekeeping evidence | Keep awaiting evidence |
| HIS read-back disagrees | Keep reconciliation pending with owner/SLA |
| Queue saturated | Backpressure and explicit defer/reject; preserve source IDs for replay |
| Worker crash after publish | Allow duplicate delivery; suppress at inbox; verify authoritative state |

## 8. Synthetic acceptance model

The separate in-memory laboratory exercises authoritative discharge, human housekeeping evidence, authoritative bed read-back, duplicate delivery, altered payload conflict, stale revisions, version gaps/deferred replay, cross-facility rejection, bounded queue/backpressure, authorization/purpose/version checks and refusal to resolve when evidence/read-back is missing.

It is not an HTTP adapter, database, network simulator, clinical validation or production load benchmark. It cannot establish PostgreSQL locking/RLS, real HL7/FHIR conformance, hospital network performance or uptime. Those require database integration tests and institution-authorized partner test endpoints.

## 9. Reference patterns

- OpenHIE architecture: separation of interoperability layer, shared registries and point-of-service systems: https://ohie.org/architecture/
- HL7 FHIR R4 REST and security guidance: FHIR exchange semantics do not replace authentication/authorization/audit: https://hl7.org/fhir/R4/http.html and https://hl7.org/fhir/R4/security.html
- AWS transactional outbox: durable publication and idempotent consumer handling of duplicate delivery: https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html
- Microsoft anti-corruption layer: isolate external semantics from internal domain model: https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer
- OWASP API4:2023: bound resource consumption and execution cost: https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/

## 10. Engineering acceptance gates

Before pilot data or production write-back: partner interface spec accepted by both parties; positive/negative/duplicate/stale/unknown-code fixtures; OIDC/mTLS/network trust reviewed; tenant/facility RLS and least-privilege authorization tested on PostgreSQL; inbox/outbox retry/replay/dead-letter/crash behavior proven at the DB boundary; source authority and one-writer matrix approved; freshness visible; privacy/retention/controller-processor terms approved; backup/restore, rollback, monitoring and incident response tested; baseline, named owners and acceptance criteria signed by hospital.

**No live connector, production approval or private-hospital customer is claimed by this architecture increment.**