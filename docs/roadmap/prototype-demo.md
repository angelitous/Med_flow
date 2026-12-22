# MEDFLOW Visual Prototype — Delivery Contract

## Demonstration objective
Provide a stable, navigable, role-aware demonstration of the integrated hospital operating model. The prototype must demonstrate coherent state transitions across user workspaces, not isolated mockup screens.

## Workspaces
- Hospital direction: command center, census, capacity, priorities, institutional status.
- Physician: patient journey, clinical workspace, review queue and assigned tasks.
- Nursing: patient flow, beds, documentation completeness and assigned tasks.
- Admissions: registration/identity workflow, patient flow and bed requests.
- Medical records: document completeness, review state and governance.
- Quality and safety: unresolved signals, audit/provenance and policy status.
- Pharmacy: operational task queue and medication-workflow placeholders.
- IT administration: deployment, service health, integration and governance status.

A role profile controls navigation and API access in the demo. This role selector is not a production identity boundary; the institutional identity provider and server-verified authorization context remain future implementation requirements.

## Functional slice
1. Load a synthetic institutional dashboard.
2. Switch among role profiles and see only the modules assigned to that profile.
3. Open patient flow and inspect synthetic patient/encounter state.
4. Open task inbox, update a task state and observe the same change reflected in subsequent reads.
5. Open beds and inspect resource states.
6. Open governance and inspect synthetic integration health and control boundaries.
7. Query health endpoint and see explicit demo/volatile persistence status.

## Reliability contract
- No external runtime dependency for local demo startup.
- API returns versioned response envelopes.
- Unknown roles, unknown payload fields and invalid task states fail closed.
- API errors do not expose stack traces.
- Payload sizes are bounded.
- UI labels all synthetic data and volatile persistence.
- CI executes unit, contract and API smoke tests.

## Acceptance tests
- Every role has a declared module set.
- Unauthorized role cannot read restricted bed/governance endpoints or update tasks.
- Invalid/unknown fields are rejected.
- Valid task updates persist for the lifetime of the demo process and are visible on refresh.
- Health endpoint reports synthetic-demo and volatile-memory.
- All UI routes render without requiring internet connectivity.
- The demo is not represented as institutional authentication, durable persistence, clinical validation or production readiness.

## Next engineering increments
1. Replace in-memory repository with PostgreSQL migrations and repository interfaces.
2. Implement institutional identity adapter (OIDC/SAML/LDAP as selected by the institution), server-side sessions, RBAC+ABAC and facility scope.
3. Add append-only evidence ledger, transactional outbox, idempotency keys, retry/DLQ and reconciliation.
4. Add patient/encounter, bed/location and workflow task bounded contexts with executable contracts.
5. Add encrypted object storage, capture metadata and source/derivative hashes.
6. Add offline installation bundle, health/readiness probes, backup/restore, observability and SBOM.
7. Add integration adapters only after the institution provides interface specifications and test environments.