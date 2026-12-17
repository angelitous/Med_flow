# MEDFLOW P0/P1 requirements-to-tests traceability (initial synthetic cycle)

**Status:** executable model coverage added; no real infrastructure or institutional validation claimed.

| Requirement | Test/scenario IDs | Covered behavior | Evidence class | Remaining acceptance evidence |
|---|---|---|---|---|
| P0-1 Identity and authorization | `ID-001`–`ID-007`, `TX-006`–`TX-007`, event consumer denial | Synthetic authn/session; forged/cloned principal, expiry, revocation, suspension, tenant/facility/purpose/permission scope, server-injected mutation authorization and service-only event consumption | Unit tested in simulation | Institutional IdP, signed token validation, RBAC/ABAC, session revocation SLA, service credential lifecycle, break-glass, security assessment |
| P0-2 Durable persistence | `TX-001`–`TX-007` | Modeled atomic record+outbox write, rollback, post-commit lost ACK, idempotent retry, changed-payload conflict, duplicate command ID, stale version and deny-before-mutation | Unit tested in in-memory model | PostgreSQL migrations, real isolation, RLS, concurrent uniqueness/version races, crash/WAL and restore tests |
| P0-3 Evidence and audit | `EV-001`–`EV-004`, `EV-STATE-*` | Hash mismatch, source provenance, injected approval/amendment attestation, one-time attestation, revision lineage, explicit epistemic states | Unit tested in in-memory model | Encrypted durable object store, immutable/versioned evidence, append-only tamper-evident audit, legal retention, verified institutional signer |
| P0-4 Transactional workflow | `TX-*`, `EVT-000`–`EVT-004` | Outbox/inbox pattern, CloudEvents v2 schema validation in CI, consumer authority, duplicate delivery, gap deferral, finite retries/DLQ and bounded queue | Unit tested in in-memory model | Real DB outbox/inbox transaction, worker crash/restart, broker integration, concurrent consumers, authenticated replay and reconciliation |
| P0-5 Pathway and safety invariants | `WF-001`–`WF-006` plus existing pathway tests | Six-stage administrative admission journey, 7-stage clinical pathway crosswalk, ambiguity review, stale source, missing receipt, two-sided handoff, no skip, stale version | Unit tested in simulation plus existing tests | Machine-governed registry reconciled with JS and YAML; all transition tests; institutional clinical governance and hazard analysis |
| P1-1 On-prem/offline recovery | `EVT-003`, `EVT-004`, `TX-001`–`TX-002` partial | Bounded queue and modeled transaction/ACK faults | Partial simulation only | Clean offline install, actual LAN/WAN/IdP/DB/object-store outage, restore drill and institution RPO/RTO |
| P1-2 Interoperability | `EVT-*` envelope/consumer scenarios | Versioned event shape, tenant scope, dedup and aggregate ordering | Partial synthetic contract | Partner HIS/EHR/LIS/RIS/PACS, FHIR/HL7/DICOM partner profiles, mapping, acknowledgements, source-of-truth and no dual-write |
| P1-3 Capacity | `FM-001` and 3 DES scenarios × 30 replications | Seeded queue behavior, p50/p95/p99 waits, pending/rejected, queue size, utilization, throughput and confidence intervals | Synthetic exploratory DES | Authorized workload profile, hardware/DB/IO load, stress/spike/soak, sensitivity and capacity limits |
| P1-4 Human factors | `WF-004` and workflow owner gates | Handoff requires sender/receiver acknowledgement; pending items explicit | Partial software rule simulation | Representative-user study, interruption, alert burden, fatigue, workflow observation and clinical human-factors assessment |

## Contract test gate

The simulation emits an event and the CI test validates that actual object against `contracts/v2/event-envelope.schema.json` using Ajv Draft 2020-12. The local isolated harness was also checked independently with Python jsonschema 4.26.0. This verifies the synthetic serializer only; it does not activate v2 or prove a v1 adapter.

## Test execution commands

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run simulation:core
```

## Status interpretation

- **SIMULATED:** scenario exists in a model.
- **UNIT_TESTED:** assertion executed against implementation.
- **BOUNDED_MODEL_CHECKED:** finite state space enumerated within explicit bounds.
- **INTEGRATION_TESTED:** actual component/infrastructure boundary exercised; not achieved for DB/IdP/object store/broker this cycle.
- **BENCHMARK_TESTED:** representative hardware/workload measured; not achieved.
- **INSTITUTIONALLY_VALIDATED:** not achieved.
- **CLINICALLY_VALIDATED:** not achieved.

A passing scenario means only that the encoded case produced the expected modeled result.
