
# MEDFLOW Core API — module operation contracts

**Registry:** `docs/architecture/module-operation-contracts.v1.json`  
**Schema:** `contracts/architecture/v1/module-operation-contracts.schema.json`  
**Verification:** `test/architecture/module-operation-contracts.test.js`

## What the registry represents

This is a repository-derived inventory of the existing authenticated `/core/v1/*` business API. It currently records 38 operations and 17 published domain-event types. It is not a hypothetical list of all hospital functions and it is not a claim that the entire hospital operating system has been implemented.

Each operation records:
- exact HTTP method and path template;
- current owning module and server-resolved permission code;
- any additional purpose-of-use restriction applied by the router;
- the request validator actually invoked by the handler;
- repository and authorized transaction boundary;
- same-transaction audit requirement;
- whether the `Idempotency-Key` header is required;
- whether optimistic concurrency uses `expected_version`;
- event types emitted by that operation.

## Current API ownership

| Module | Exposed operations | Persistence owner | Important boundary |
|---|---|---|---|
| `patient_administration` | Patients, encounters, bed inventory/assignment, identity reconciliation | `patient_administration` | Institutional permission and facility/purpose context; encounter and bed changes are versioned |
| `capture_evidence` | Intake import, read and field review | `capture` | Source provenance and human review; imports are not silently promoted to verified clinical facts |
| `workflow_safety` | Workflow instances, tasks, transitions, escalation and handoffs | `workflow` | Approved pathway/safety-policy version, evidence references and expected record version |
| `organization_facility` | Institution profile validation, create/revise/approve/activate and commissioning preflight | `organization` (with audit evidence in `audit`) | Operations purpose; approval and activation are separate, versioned commands |
| `population_intelligence` | PISET overview, sources, alerts, aggregate imports and alert review | `intelligence` | Restricted to operations, quality or research purpose; aggregate-only contract |

The transport layer (`src/http/core-v1-router.js`) and identity adapter are cross-cutting infrastructure. They do not own patient or workflow write models.

## Transaction and security invariants

For persisted operations, the owner repository must run through `withAuthorizedTransaction`. The actor, tenant, facility, purpose and permission are rechecked within transaction scope. Database audit writes are part of the same transaction as the business operation.

Commands require an `Idempotency-Key`. For operations with optimistic concurrency, `expected_version` is a precondition, not an optional UI hint. The same key with a different canonical request must conflict rather than replay the wrong command.

Where domain events are produced, the producer writes the domain change and the outbox record atomically. Delivery is at least once; consumers must deduplicate and apply effects idempotently. A global ordering or exactly-once guarantee is not claimed.

## Current emitted event catalogue

The machine-readable registry includes 17 event contracts. Event envelopes follow the accepted CloudEvents profile, identify tenant/facility/aggregate/version and carry an opaque protected payload reference rather than patient narratives or media bytes.

The event catalogue is independent of the route table: not every API command emits an event. For example, institution-profile and PISET operations currently persist and audit their state but do not declare domain events in this inventory.

## Explicit exclusions and gaps

- `/api/*` demo routes are excluded; their synthetic demo role model is not institutional authentication.
- `GET /core/v1/health` is a technical health route, not a domain operation contract.
- The capture-media repository has persistence/custody functions, but the current Core API router does not expose media-object create/read/review/delete operations. The registry therefore does not invent those endpoints.
- Diagnostics, medication/pharmacy, supplies/finance, workforce, research workspace and clinical-documentation domains are not registered as implemented Core API modules.
- A repository function existing does not prove it is routed, commissioned or safe for production.
- The registry does not establish hospital-specific role grants, departmental relationships, break-glass rules or legal purposes.

## CI fitness function

The test compiles the JSON Schema in Ajv strict mode, then verifies:
1. every operation has a unique identifier and method/path pair;
2. each owner exists and is not marked planned;
3. its route-to-permission and path anchors still exist in the Core API router;
4. persisted operations still use the authorized transaction boundary and audit table;
5. commands still carry idempotency and declared version fields;
6. each event type is present in its declared producer and producers use the durable outbox.

This detects drift; it is not a substitute for endpoint-level integration tests, PostgreSQL negative authorization tests, compatibility tests or an independent security assessment.
