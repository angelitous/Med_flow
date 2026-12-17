# MEDFLOW contract compatibility and migration matrix

**Status:** design-time compatibility assessment. No v1→v2 production adapter is implemented or activated by this document.

## Release rule

- `contracts/v1/` remains the compatibility baseline and is not modified by the simulation-first cycle.
- `contracts/v2/` remains proposed. A schema compiling successfully does not activate a producer, consumer or institutional interface.
- No consumer may silently accept both shapes as if they were semantically equivalent.
- An adapter must be explicit, versioned, observable, reversible, and tested with positive, negative, replay, tenant-scope and data-loss fixtures. Unknown or ambiguous fields are quarantined, not guessed.

## Event envelope: v1 → v2

| v1 field | Candidate v2 field | Mapping class | Required migration evidence |
|---|---|---|---|
| `event_id` | `id` | Direct candidate | Preserve source-scoped event identity; check uniqueness of `(source,id)`. |
| `event_type` | `type` | Conditional | Validate against MEDFLOW event type naming rule; preserve semantic version. |
| `schema_version` | `dataschema` | Not direct | Resolve registered schema URI; never concatenate a version into an invented URI. |
| `tenant_id` | `tenantid` | Direct | Verify tenant authority in trusted context. |
| `facility_id` | `facilityid` | Direct nullable | Resolve authoritative facility scope; reject missing scope where v2 producer policy requires it. |
| `aggregate_type` / `aggregate_id` | `aggregatetype` / `aggregateid` | Direct candidates | Validate aggregate identity and tenant/facility ownership. |
| `occurred_at` | `time` | Direct candidate | Preserve timestamp and offset semantics. |
| `recorded_at` | `recordedat` | Direct candidate | Preserve timestamp, do not substitute current time. |
| `actor.type` / `actor.id` | `actortype` / `actorid` | Direct candidate | Verify actor against trusted identity and preserve actor class. |
| `correlation_id` | `correlationid` | Direct | Preserve trace lineage. |
| `causation_id` | `causationid` | Direct nullable | Preserve null explicitly. |
| `source_system` | `source` | Conditional | Resolve source to an approved URI-reference; source is part of CloudEvents identity. |
| `payload_ref` | `data.payload_ref` | Direct candidate | Re-authorize reference dereference and verify tenant access. |
| No field | `data.sha256` | **Missing** | Retrieve hash from trusted evidence/object metadata; if unavailable, quarantine. Do not hash an opaque reference string. |
| No field | `subject` | **Missing/derived** | Resolve an opaque aggregate subject under a registered rule; never use patient name or national identifier. |
| No field | `specversion`, `datacontenttype`, `classification` | **Profile constant/policy** | Populate only from approved serializer and classification policy, not untrusted payload. |
| No field | `aggregateversion` | **Missing** | Read committed aggregate version from owning domain; reject if not present. |

The existing v1 envelope therefore cannot be declared losslessly transformable to v2 using the v1 event object alone. The absence of a trusted content hash and aggregate version is a blocking gap, not a field-defaulting opportunity.

## Workflow task: v1 → v2

| v1 field | Candidate v2 field | Mapping class | Required migration evidence |
|---|---|---|---|
| `id`, `tenant_id` | `id`, `tenant_id` | Direct | Preserve identity and tenant boundary. |
| `facility_id` | `facility_id` | Direct nullable/conditional | Resolve facility authority; v2 requires a non-empty string. Null cannot be silently coerced. |
| `encounter_ref` | `workflow_instance_id` | **Not equivalent** | Resolve an actual workflow instance; an encounter reference is not itself a workflow instance. |
| `title` | `task_type` | **Not equivalent** | Map through a governed task-type registry; free text is not a stable code. |
| `status` | `status` | Conditional | Map `open`→`ready` only after prerequisites pass; other common values need transition-state verification. |
| `owner_id` | `owner_id` | Direct if populated | v1 permits null; v2 requires a person/service owner. Missing owner routes to assignment, not synthetic owner. |
| `created_at` | `created_at` | Direct | Preserve original time. |
| `version` | `record_version` | Direct candidate | Validate monotonic history and optimistic concurrency semantics. |
| `idempotency_key` | `idempotency_key` | Conditional | v1 field is optional and may be empty; missing key cannot be reconstructed safely for historical mutations. |
| No field | `automation_class` | **Missing** | Resolve from approved institution policy and action type; never infer from task title or priority. |
| No field | `evidence_refs` | **Missing** | Load governed evidence links and verify their authorization/provenance. |
| No field | `correlation_id` | **Missing** | Retrieve from workflow/event history or quarantine; do not invent tracing lineage. |
| `owner_role` | No exact v2 equivalent | Semantic change | Keep as routing metadata in a versioned extension/mapping registry; do not replace accountable owner. |
| `priority` | No exact v2 field | Semantic change | Map only through a separately approved priority vocabulary, or retain in an adapter sidecar/read model. |
| `due_at` | `due_at` | Direct nullable | Preserve value and time semantics. |

The existing v1 task record is not sufficient by itself to build a valid v2 task in all cases. Required v2 workflow and accountability fields must be resolved from authoritative workflow state.

## Migration gates

1. Freeze v1 schemas with checksums and fixtures; no retroactive semantic mutation.
2. Publish schema registry entries and compatibility classifications.
3. Implement explicit adapters behind an opt-in feature flag, disabled by default.
4. Validate every emitted v2 event/task against Draft 2020-12 and the repository's exact v2 schemas.
5. Run dual-read shadow comparison on synthetic data only; do not dual-write institutional records.
6. Prove idempotency, aggregate ordering, replay, authority, data lineage and quarantine behavior.
7. Obtain partner/institution approval for profile, cutover, rollback and support window.
8. Enable v2 producer/consumer per integration only after all acceptance evidence is recorded.

## What this cycle verifies

- The simulation serializer emits a CloudEvents structured-mode-shaped envelope with MEDFLOW extension attributes and opaque payload reference.
- Current PR CI run [49955793745](https://github.com/angelitous/Med_flow/actions/runs/49955793745) passed `npm ci` and `npm test` with 56 tests passing, 0 failing and 0 skipped. Ajv Draft 2020-12 compiled the registered five v1 and two proposed v2 schemas and validated positive/negative fixtures, including the simulated v2 event. This verifies the test serializer/fixtures only; it does not implement an adapter, activate v2, or prove partner interoperability.
- This cycle does **not** implement an adapter, activate v2 on the network, or prove partner interoperability.

## References

- [CloudEvents 1.0 specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md)
- [MEDFLOW ADR-009](../adr/ADR-009-cloudevents-wire-envelope.md)
- [MEDFLOW engineering contract standard](contracts-and-pathway-engineering-standard.md)
- [JSON Schema Draft 2020-12 validation](https://json-schema.org/draft/2020-12/json-schema-validation)
