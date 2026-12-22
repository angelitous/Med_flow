# MEDFLOW Hospital Core — ADT vertical slice

**Status:** Implemented on `feat/hospital-core-adt-lifecycle`; CI verification required before merge.
**Data boundary:** synthetic fixtures only. No PHI or clinical-care use.

## Delivered scope

This increment extends the existing PostgreSQL/IAM slice; it does not replace its identity, RLS, audit or outbox design.

- Read encounters within the authenticated tenant/facility/purpose scope.
- Transition encounter lifecycle with optimistic concurrency through `expected_version`.
- Enforce an explicit transition graph in the domain repository.
- Commit the state change, incremented record version, audit event, idempotency response and outbox event in one PostgreSQL transaction.
- Keep terminal states (`completed`, `cancelled`) terminal.
- Require a scoped `encounter.update` grant and forced RLS.
- Expose the operations through the isolated `/core/v1/*` API.

## State machine

```text
registered ──> in_progress ──> completed
     │               │
     │               ├──> on_hold ──> in_progress
     │               │       └──────> cancelled
     └──> cancelled  └──────────────> cancelled
```

No transition out of `completed` or `cancelled` is permitted. Corrections and reopening require a separately governed workflow; they are not implicit status edits.

## API

- `GET /core/v1/encounters?limit=100`
- `PATCH /core/v1/encounters/{encounter_id}`

PATCH body:

```json
{
  "status": "in_progress",
  "expected_version": 1
}
```

Required headers remain: bearer access token, institution/facility/purpose selectors and `Idempotency-Key`. Selectors do not grant access; institutional authorization is resolved server-side.

A stale version returns `409 VERSION_CONFLICT`. A disallowed transition returns `409 INVALID_STATE_TRANSITION`. Reuse of an idempotency key with a different command payload returns a conflict. Successful transitions emit metadata-only versioned domain events; no PHI is included in the event envelope.

## Verification

The PostgreSQL integration suite must verify:
- read isolation by tenant, facility and purpose;
- allowed and denied transitions;
- version conflict behavior;
- idempotent command replay and payload conflict;
- atomic audit/outbox effects;
- HTTP adapter behavior under the same authorization boundary.

A green CI run is bounded engineering evidence only. It does not establish clinical validity, production security, legal compliance, backup/restore acceptance, interoperability or readiness for patient care.

## Permission and command registry synchronization

Migration 0005 extends both database check constraints for the new `encounter.update` permission and `encounter.update` idempotent command type. The authorization resolver, transaction revalidation allow-list, API route and repository command use the same permission identifier. This prevents a code-only permission addition from diverging from the database's governed permission vocabulary.
