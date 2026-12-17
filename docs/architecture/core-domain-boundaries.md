# MEDFLOW Core domain boundaries

## Ownership rules

- One bounded context owns each authoritative write model.
- Database schemas may share a PostgreSQL cluster, but table write access is owned by the context; foreign keys and read models must not become hidden write paths.
- A cross-context operation is a command to the owning context, not direct mutation of its tables.
- Events report committed facts; they do not instruct consumers to accept an unverified state.
- Read models may combine domains but cannot be used as authoritative sources for commands.
- Every hospital-owned record is tenant-scoped; facility-specific access is checked separately.
- Human attestations, system actors and service identities are distinct actor types.

## Ownership matrix

| Record / aggregate | Owner | Required scope | Update model |
|---|---|---|---|
| Institution/facility/department | Organization & tenancy | tenant | Versioned institutional configuration |
| Actor membership and role binding | Identity & access | tenant + facility + department | Institution-managed identity sync and audit |
| Patient reference / identity adjudication | Patient administration | tenant; facility as access scope | Versioned match/merge adjudication; no fuzzy auto-merge |
| Encounter | Patient administration | tenant + facility | Idempotent command, expected version |
| Clinical document and amendment | Clinical record & evidence | tenant + facility + purpose | Immutable source and append-only revision lineage |
| Evidence asset metadata | Clinical record & evidence | tenant + facility | Hash-verified capture; object payload separately controlled |
| Workflow instance/task | Workflow | tenant + facility + accountable owner | Explicit state transition, version and idempotency |
| Safety finding and review | Patient safety | tenant + facility + policy version | Findings and acknowledgement/audit history |
| Partner identifier/mapping | Interoperability | tenant + partner namespace | Versioned mapping; source authority recorded |
| Integration event/outbox | Owning producer context | tenant + aggregate | Same transaction as domain mutation |
| Consumer inbox | Consuming context | tenant + consumer + event source/id | Unique dedup key and effect in same transaction |
| Audit record | Audit & governance | tenant + facility where applicable | Append-only, separately authorized |
| Operational projection | Operational intelligence | tenant + facility + user scope | Rebuildable read-only projection |

## Mandatory invariants

1. No query/update/export/object dereference is performed without tenant, facility and purpose scope.
2. Cross-tenant relationships are prevented by database constraints and authorization, not by UI filtering.
3. A stale version cannot overwrite a newer version.
4. A correction creates a new revision and preserves source, approver, reason and lineage.
5. Unknown, absent, not assessed, not documented, conflicting and not applicable remain distinct.
6. A command's idempotency key is scoped and bound to a canonical request digest; reusing a key for different content is a conflict.
7. The event record and domain mutation commit atomically.
8. A consumer inbox/dedup key and business effect commit atomically.
9. External-source facts retain source, source-record ID, mapping version and freshness.
10. Audit replay cannot change original evidence or approval history.
