# MEDFLOW — Synthetic partner-adapter conformance harness

**Status:** implemented simulation contract; not a production connector, full HL7/FHIR conformance claim or hospital acceptance.
**Profile:** `synthetic-his@1.0.0`.
**Initial workflow:** inpatient encounter discharge candidate, with the partner HIS/ADT authoritative for encounter and bed/location state.

## 1. Purpose

The harness exercises the boundary between two partner representations and the existing MEDFLOW CloudEvents v2 / durable inbox path:

- HL7 v2.5.1 `ADT^A03` application messages (a deliberately narrow subset).
- HL7 v2 original-mode application ACK correlation through `MSA-2`.
- FHIR R4 4.0.1 `Encounter` read snapshots.
- Source-to-MEDFLOW identity and aggregate-version crosswalk ports.
- Protected payload references, event-envelope validation and tenant/facility context.
- Read-only projection reconciliation and synthetic delivery/replay scenarios.

The partner profile is closed and versioned at `contracts/partners/synthetic-his/v1`. It contains no URL, host, certificate, credential, patient identifier or production route. The runner accepts only the synthetic processing ID `T`; production `P` messages are rejected.

## 2. Architecture and authority

```text
synthetic HL7 v2 / FHIR R4 fixture
              |
              v
    versioned partner profile
              |
              v
     protocol-specific adapter
       |                  |
       |                  +--> trusted identity/location crosswalk
       v
 normalized discharge candidate
              |
              v
 protected payload vault reference + digest
              |
              v
       CloudEvents MEDFLOW v2
              |
              v
 existing integration.inbox_messages
 + consumer_aggregate_positions
              |
              v
 owning-domain command / read projection
              |
              v
     read-only reconciliation queue
```

The code added here is an anti-corruption boundary. It does not replace `src/integration/inbox-consumer.js`, the transactional outbox/inbox, the domain command boundary, or the source-of-truth register. Existing durable integration tests remain responsible for PostgreSQL transaction atomicity, at-least-once delivery, lease/retry behavior, deduplication, version gaps and stale-event rejection.

The partner owns the Encounter and bed/location facts for this profile. MEDFLOW owns the projection and workflow coordination only. The harness never updates a partner record or makes a bed available, assigns a bed, discharges a patient, signs a clinical record or merges patient identities.

## 3. HL7 v2.5.1 profile boundary

The supported test message is only:

- Version: `2.5.1`.
- Message: `ADT^A03`.
- Processing ID: `T` (synthetic/training).
- MSH-3 through MSH-6 must match the profile-bound sender/receiver application and facility identities; network peer identity and mTLS are separate transport controls.
- Required fields: MSH-3 through MSH-12, EVN-1/2, PID-3, PV1-2/3/19.
- Synthetic partner extension: `ZMF-1` carries a positive source sequence number for this fixture.

The `ZMF` segment is a partner-specific test extension, **not a standard HL7 v2 sequence field**. A real partner must supply its own agreed sequencing/revision rule or be treated as non-orderable until authoritative read-back/history is available. MEDFLOW must not infer ordering from message timestamp alone.

The parser consumes an already de-framed message. It is not a general HL7 v2 parser and does not implement MLLP framing, socket lifecycle, TLS, certificate validation, retry transport or arbitrary segment groups. The ACK helper is original-mode application acknowledgement only. Its response has a new MSH-10; MSA-2 carries the inbound MSH-10. The acknowledgement must not be interpreted as proof of downstream clinical execution.

Only identifier values required by the trusted crosswalk are read from PID-3/PV1-19. Names and other narrative fields are ignored. The normalized candidate contains only the MEDFLOW aggregate UUID, resolved location UUID, source message ID, source version token, timestamp and source digest. Raw content is expected to remain in a protected, institution-controlled payload store.

## 4. FHIR R4 profile boundary

The supported resource is FHIR R4 4.0.1 `Encounter`, read through a partner-specific FHIR endpoint discovered and allowlisted outside this module. This pure adapter receives a resource object; it performs no network request or patient search.

A discharge candidate requires:

- `resourceType = Encounter`;
- `meta.versionId` and `meta.lastUpdated`;
- `status = finished`;
- inpatient class `IMP` from the declared terminology system;
- `period.end`;
- a resolvable Patient reference and, when present, a completed location crosswalk.

Other statuses are not silently mapped to discharge. The `meta.versionId` value is preserved as an **opaque token**. It is not parsed as a number, lexically sorted, or copied into MEDFLOW's integer `aggregateversion`. A trusted durable crosswalk assigns the MEDFLOW aggregate version before an event can enter the existing ordered inbox.

FHIR version-aware writes are deliberately disabled. If an institution later authorizes write-back, it requires an explicit partner profile, source-authority agreement, resource-specific permission, and conditional update using the partner's ETag/If-Match semantics. That behavior is outside this harness.

## 5. Canonical event and privacy boundary

Each adapter candidate is converted into a CloudEvents JSON structured-mode MEDFLOW v2 envelope:

- `source` identifies the configured partner profile, not a user-supplied URL.
- `id` is a deterministic SHA-256 digest of the partner profile ID and partner message/resource-version ID. This preserves stable deduplication without disclosing the external control/resource ID in the generic event envelope.
- `type` is a versioned MEDFLOW integration event.
- `tenantid`, `facilityid`, `aggregateid`, `aggregateversion` and `correlationid` come from trusted server-side context and crosswalks.
- `data.payload_ref` is supplied by the protected payload-storage port.
- `data.sha256` binds the event to the protected source payload.
- Generic event metadata does not include patient identifiers, names, external encounter identifiers or narrative.

A repeated partner source + event ID with the same digest is an idempotent redelivery. Reuse of that identity with a different digest is a conflict and must be rejected/quarantined by the existing inbox. The consumer's durable primary key and hash comparison are the persistence authority; the conformance unit test only demonstrates stable adapter output.

## 6. Reconciliation semantics

`reconcileEncounterProjection` is read-only and returns a disposition, not a command:

| Status | Meaning | Disposition |
|---|---|---|
| `consistent` | Same partner version token and same projected state | No action |
| `projection_missing` | No MEDFLOW projection exists | Operator review or explicitly approved projection rebuild |
| `source_version_mismatch` | Source and projection refer to different partner versions | Re-read authoritative history, then reconcile |
| `same_version_divergence` | Same source version maps to different status/location values | Quarantine for operator review |
| `authority_mismatch` | Projection claims another partner authority | Quarantine for operator review |

For FHIR, different opaque version IDs do not establish which snapshot is newer. The harness therefore does not infer ordering and does not resolve a mismatch by last-write-wins. A live implementation must retrieve the current authoritative version/history and apply the partner-specific correction policy.

## 7. Test execution and acceptance

Run:

```bash
npm test
npm run simulation:interop
```

The suite validates the closed profile schema, positive and negative HL7/FHIR examples, ACK correlation, stable event identity, digest collision detection, CloudEvents v2 schema, no external identifiers in the generic envelope, opaque FHIR version handling and each reconciliation outcome. The PostgreSQL integration test additionally feeds a partner-generated CloudEvent through the existing durable inbox to verify real transaction, deduplication, conflict and ordering behavior.

Passing the harness establishes only that the implementation matches this synthetic profile. Before any live connector, MEDFLOW still needs the hospital's actual implementation guide, endpoint/certificate and service identity, source-of-truth register, vocabulary crosswalk, payload custody and retention policy, sandbox fixtures, security/privacy approval, shadow-mode comparison, clinical/operations sign-off and a rollback/downtime runbook.

## 8. Explicit non-goals

- No live endpoint, network discovery, credential handling or connector activation.
- No production or patient data; all fixtures are synthetic.
- No general HL7 v2 parser, MLLP listener or full FHIR REST client.
- No outbound clinical write-back or automatic bed/encounter mutation.
- No automatic identity merge, diagnosis, treatment, discharge decision or financial transaction.
- No certification claim for HL7, FHIR, IHE or a hospital partner.

## References

- HL7 v2.5.1 message structures and ACK / MSA: https://www.hl7.eu/HL7v2x/v251/hl7v251msgstruct.htm and https://www.hl7.eu/HL7v2x/v251/hl7v251segmMSA.htm
- FHIR R4 Encounter: https://www.hl7.org/fhir/R4/encounter.html
- FHIR R4 HTTP versioning, ETag and If-Match: https://www.hl7.org/fhir/R4/http.html
- OpenHIE Interoperability Layer: https://ohie.org/practice-area/interoperability-layer/
