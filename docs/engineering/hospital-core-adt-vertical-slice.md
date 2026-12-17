# MEDFLOW Hospital Core — ADT vertical slice

**Status:** Implemented on `feat/bed-management-adt-core`; CI verification required before merge.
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


## Bed management and ADT allocation

Migration `0006_bed_management.sql` adds the institutional hierarchy `hospital_units → rooms → beds` and an append-only assignment history. Inventory provisioning is intentionally an institution-admin/database operation; the clinical runtime API cannot create arbitrary wards or beds.

- `GET /core/v1/beds?limit=100` returns facility-scoped inventory, operational status and derived occupancy.
- `POST /core/v1/encounters/{encounter_id}/bed-assignment` accepts `operation: "assign"` with `bed_id`, or `operation: "release"`; both require `expected_version` and `Idempotency-Key`.
- Assigning an encounter already allocated to another bed performs a transfer in one transaction: release the prior assignment and create the new one.
- Active occupancy is derived from `bed_assignments.released_at IS NULL`; partial unique indexes enforce one active allocation per bed and per encounter.
- Bed rows are serialized with transaction-scoped PostgreSQL advisory locks. Encounter row locks serialize commands against the same encounter. Encounter `record_version` advances for every successful allocation/release command.
- A trigger prevents the `bed.assign` permission from changing encounter clinical status or timestamps while allowing the version increment.
- All assignment mutations include audit, idempotency response and a metadata-only outbox event in the same transaction. RLS scopes units, rooms, beds and assignments to tenant/facility and the encounter's active patient-access purpose.
- Terminal encounters cannot receive a bed. An encounter with an active bed assignment cannot transition to `completed` or `cancelled` until the assignment is explicitly released; this prevents a completed encounter from silently consuming capacity. The discharge workflow can later orchestrate release and closure as a single governed command.

The integration suite uses synthetic institutions, patients, encounters and bed inventory. It verifies assignment, idempotent replay, occupied-bed rejection, transfer, release, derived census and HTTP permission enforcement. These checks remain engineering evidence only, not clinical validation or production readiness.
