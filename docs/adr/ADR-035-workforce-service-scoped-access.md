# ADR-035 — Workforce identity and service-scoped authorization

- **Status:** Proposed implementation increment; production approval pending.
- **Date:** 2026-12-21
- **Scope:** Institutional workforce assignments, service registry anchor and Core authorization.
- **Depends on:** ADR-011, ADR-013, ADR-018 and ADR-024.

## Context

MEDFLOW authenticates OIDC principals and resolves tenant, facility, purpose, role and permission through PostgreSQL. Facility membership alone does not represent the service in which a worker is authorized to operate.

## Decision

1. Keep OIDC `issuer + subject` as the canonical identity.
2. Add a facility-scoped service catalogue with draft, approval and activation.
3. Add time-bounded workforce assignments linking existing facility members and pre-provisioned authorization roles to active services.
4. Require independent approval for service and assignment activation.
5. Treat `x-medflow-service-id` only as a selector; verify assignment, validity, active service and role match server-side.
6. Revalidate authorization inside the database transaction.
7. Keep HR synchronization, role grants and clinical privileges as separate authorities.
8. Enforce forced RLS, narrow grants, idempotency, optimistic concurrency and audit.

## Rejected alternatives

- One account per service: a person can hold multiple assignments.
- Browser-supplied roles: caller-controlled privilege escalation.
- Automatic privilege grant from HR: job title and system authorization are different decisions.
- Auto-activation from discovery: discovery is not institutional approval.
- Microservice per department: organizational boundaries do not require distributed deployment.

## Consequences and residual risks

A person may have several concurrent or time-bounded service assignments. Suspension and expiry affect future authorization without changing identity. Role and permission grants remain institution-controlled.

This increment does not complete HR/SCIM onboarding or patient-to-service data segregation. Current patient access remains tenant/facility/purpose scoped; a separate patient-care-team relationship and RLS migration are required before claiming departmental patient-data isolation.

## Acceptance gates

Cross-tenant/facility denial; independent approval; rejection of pending, suspended and expired assignments; role-binding match; idempotent retry and payload-conflict behavior; optimistic concurrency; transactionally coupled audit; transaction-local service selector; and separately validated patient-to-service isolation.
