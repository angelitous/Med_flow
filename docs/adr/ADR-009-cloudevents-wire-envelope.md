# ADR-009 — CloudEvents wire envelope and MEDFLOW event semantics

- **ADR ID:** ADR-009
- **Date:** 2026-12-16
- **Status:** Accepted for the proposed v2 integration boundary; not yet activated for production
- **Related:** ADR-008; `contracts/v1/event-envelope.schema.json`; `contracts/v2/event-envelope.schema.json`

## Context

The engineering standard described events as CloudEvents-compatible, but the existing v2 schema used MEDFLOW-specific top-level names such as `event_id`, `event_type`, `tenant_id` and `payload_ref`. That schema did not implement the CloudEvents core attribute names and was not a CloudEvents structured-mode wire envelope. A semantic resemblance is not interoperability.

The event model must also maintain MEDFLOW-specific guarantees: tenant/facility scope, aggregate version, actor, correlation/causation, classification and payload minimization.

## Decision

1. Use **CloudEvents JSON structured mode 1.0** as the proposed external event envelope. Preserve its core attributes: `specversion`, `id`, `source`, `type`; use `subject`, `time`, `datacontenttype`, `dataschema` where defined by the event contract.
2. Carry MEDFLOW context as registered lowercase extension attributes: `tenantid`, `facilityid`, `correlationid`, `causationid`, `aggregatetype`, `aggregateid`, `aggregateversion`, `actorid`, `actortype`, `classification` and `recordedat`.
3. Event `data` contains only an opaque secured `payload_ref` and integrity metadata. Do not embed patient narratives, names, national identifiers, clinical documents, audio, image bytes or other PHI in generic event payloads.
4. Producer uniqueness is defined by the CloudEvents `source` + `id` pair. Consumers must persist deduplication outcome and remain idempotent under at-least-once delivery.
5. Ordering is enforced only per aggregate using `aggregateversion`; no global total-order guarantee is claimed.
6. Command idempotency is separate from event identity. Commands require an idempotency key and expected aggregate/record version. Event deduplication does not replace command idempotency.
7. V1 contracts remain preserved. V2 is not activated until explicit v1-to-v2 adapters, consumer contract tests, dual-read/transition plan, cutover evidence and rollback are accepted.

## Alternatives

- Keep the custom envelope and call it CloudEvents-compatible: rejected because it creates false compatibility expectations.
- Use CloudEvents without MEDFLOW extensions: rejected because tenant, aggregate and provenance context would become implicit or require nonstandard payload duplication.
- Use direct database polling without event contracts: rejected for external integration because it hides delivery, retry and reconciliation semantics.

## Consequences

Producers, consumers, schema registry and replay tools share one wire format. The event body remains small and can be carried through brokers or HTTP bindings. A secure payload store and authorization service are required to dereference `payload_ref`. CloudEvents does not provide authentication, authorization, exactly-once delivery, global order or PHI protection by itself.

## Failure modes and controls

- Duplicate delivery: deduplicate by source + id and make effects idempotent.
- Out-of-order aggregate update: compare aggregate version; defer/reconcile stale versions.
- Poison or unknown schema: quarantine to DLQ; replay only under approved operator action.
- Payload reference unavailable or unauthorized: defer processing; do not infer absent data or continue a consequential workflow.
- Schema evolution: additive optional extensions only within compatibility rules; breaking semantic changes require a new event type/schema version and migration.
- Broker outage: committed outbox remains the recovery source; bounded dispatch/retry prevents unbounded pressure.

## Validation and acceptance

- JSON Schema validates actual CloudEvents envelopes, including required core attributes and MEDFLOW extensions.
- Positive and negative examples pass against the selected dialect.
- Duplicate source+id does not create a duplicate business effect.
- Older aggregate versions are rejected or reconciled; per-aggregate order is tested.
- DLQ, replay, payload dereference authorization and provider outage are tested.
- V1-to-v2 adapter proves field mapping and no silent semantic loss.
- PHI scanning and telemetry tests prove the event envelope contains only opaque references.

## Reversal conditions

Change the wire format only if a partner or institution requirement demands a different protocol and a new adapter contract proves equivalent idempotency, provenance, security and recovery semantics. Do not relabel a custom envelope as CloudEvents.

## References

- [CloudEvents specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md)
- [MEDFLOW Engineering Contracts Standard](../architecture/contracts-and-pathway-engineering-standard.md)
- [MEDFLOW Data Governance and Mexico](../governance/data-governance-and-mexico.md)
