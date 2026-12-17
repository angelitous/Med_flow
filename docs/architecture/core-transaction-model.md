# MEDFLOW Core transaction and event model

## Command path

```text
Client command
  -> server resolves identity + tenant/facility/purpose scope
  -> owning domain authorizes action
  -> validate contract, state transition, evidence and expected version
  -> BEGIN
       lock/read aggregate version
       enforce idempotency key + canonical request digest
       mutate only domain-owned tables
       append audit reference
       insert outbox event (CloudEvents envelope + opaque payload reference)
       persist original command result
     COMMIT
  -> acknowledge caller

Local outbox relay (bounded, retry budget)
  -> publish at least once
  -> consumer validates schema + service authority + tenant scope
  -> BEGIN
       insert unique inbox(source, id)
       enforce aggregate version/order
       apply idempotent consumer effect
       append audit reference
     COMMIT
  -> acknowledge message
```

## Required identifiers

- `command_id`: identifies one command attempt; globally unique within its defined producer scope.
- `idempotency_key`: scope it by tenant, trusted actor and command type for retry equivalence; bind it to a canonical request hash. The same raw key may be reused in another scope without replaying the wrong command. Same key and same request returns the original result; same key and different request is a conflict.
- `expected_version`: optimistic concurrency precondition on the aggregate.
- `event.source + event.id`: event identity used for deduplication; stable across duplicate redelivery.
- `aggregate_id + aggregate_version`: per-aggregate order and stale/gap detection.
- `correlation_id` and `causation_id`: workflow tracing without using PHI as correlation data.
- actor identity/type, tenant, facility, classification, schema/type version, occurred/recorded timestamps and opaque payload reference/hash.

## Delivery semantics

Do not claim exactly-once delivery. The practical contract is at-least-once publication plus idempotent consumer effects. A relay can publish and crash before marking an outbox row complete; the event may be sent again. Consumer inbox insertion and its business effect must share one transaction. If a consumer receives aggregate version `n+1` while `n` is absent, it defers/quarantines rather than applying out of order. Global ordering is not provided.

## Retry and poison-message policy

- finite attempts with exponential backoff and jitter in production;
- per-integration and per-worker concurrency budgets;
- queue maximum depth/age and admission control;
- schema-invalid or permanently unauthorized events go to quarantine/dead-letter without business effect;
- transient infrastructure failures may retry within the declared budget;
- replay requires operator authorization, reason, event scope, schema compatibility and audit record;
- replay never mutates historical source evidence or approval records.

## Simulation boundary

`simulation/core/transaction-model.js` executes an in-memory analogue of atomic record/outbox writes, command idempotency, optimistic versioning, at-least-once duplicate relay, inbox deduplication, consumer authorization, bounded retry, queue saturation and per-aggregate event version checks. It is intentionally not a PostgreSQL engine: it does not model WAL/fsync, lock scheduling, MVCC snapshots, serializable anomalies, deadlocks, connection pools or crash-safe storage.

## PostgreSQL acceptance gate

Before any durable or patient-data claim: use real PostgreSQL integration tests for concurrent writers, unique-constraint races, RLS `USING`/`WITH CHECK`, pooled connection reuse, transaction-local session scope, rollback, outbox atomicity, consumer inbox/effect atomicity, failover and restore. Test as the restricted application role, never only as table owner or superuser. RLS is defense-in-depth; explicit application authorization remains mandatory.
