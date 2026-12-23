# ADR-019 — Interdisciplinary workforce, care coordination and secure communications

- **Status:** Proposed engineering baseline; requires institution-specific clinical, operational, privacy and security approval.
- **Date:** 2026-12-18
- **Related:** ADR-008, ADR-011, ADR-013, ADR-014; integrated workflow and interoperability architecture.

## Context

MEDFLOW must coordinate residents, interns, attending physicians, nurses, porters, laboratory/imaging staff and other hospital roles across one patient journey. A single role-switched dashboard, a generic chat object or a shared unrestricted patient chart would create authorization ambiguity and weak clinical handoffs.

The current development branch already contains server-resolved institutional identity context, durable workflow tasks, role-targeted task custody handoffs and SLA event processing. The existing handoff primitive is an operational task-custody transition; it is not an SBAR clinical transfer-of-responsibility workflow. Workforce rosters, specialist on-call routing, secure real-time messaging and porter workflow are not yet demonstrated as operational Core capabilities.

## Decision

1. Keep authenticated identity, workforce affiliation, practitioner role, professional credential, current assignment and authorization grant as separate data concepts.
2. Resolve permission server-side using subject, tenant, facility, service, shift/assignment, purpose, patient/encounter relationship, resource type and requested action. A user-interface role label does not establish authority.
3. Build role-specific workspaces as permission-filtered projections over domain-owned records. Interns/residents require supervised privileges; attending signing authority, nursing scope and porter transport access are distinct and institution-controlled.
4. Build a workforce/service directory using FHIR Organization, HealthcareService, Location, Practitioner and PractitionerRole concepts. Evaluate IHE mCSD for partner discovery. On-call coverage and shift rosters must be explicitly sourced, time-bounded and freshness-aware.
5. Model secure messages, specialist consultation requests, operational Tasks and clinical handoffs as separate aggregates with distinct lifecycle and authority. Message delivery/read acknowledgement is not clinical acceptance.
6. Clinical handoff uses a structured SBAR payload, pending work, relevant source references, precautions and explicit receiving-professional acceptance. The sender retains responsibility until acceptance, subject to institution-approved emergency policy.
7. Porter transport is a least-privilege Task linked to the exact encounter and origin/destination. Only identity-confirmation instructions and required mobility, escort and safety flags are disclosed to the porter. Task-bound access expires at terminal state.
8. Internal communication is institution-controlled and available on the hospital LAN without a mandatory public SaaS dependency. PHI must not appear in notification previews, URLs, logs or telemetry. Critical notification delivery, acknowledgement and escalation are separate states.
9. Use the existing modular monolith and domain-owned command/event model. Do not add a separate chat microservice, broker or service mesh until load, fault isolation and deployment evidence justify it.
10. Every aggregate has expected-version checks, idempotency, audit attribution, outbox publication and recovery semantics. Cross-domain updates use commands/events, not direct table writes.

## Consequences

### Positive
- Makes the whole care team visible without granting every role the same chart access.
- Distinguishes communication, clinical consultation, transfer of responsibility and task completion.
- Supports routing to an on-call specialty independent of which floor a specialist occupies.
- Creates measurable acknowledgement, response, handoff and transport SLAs.
- Makes professional authority and current operational assignment revocable and auditable.

### Costs and risks
- Requires a workforce/credential source, on-call schedule source, identity lifecycle process and institution-defined scopes.
- Clinical handoff and notification workflows need safety analysis, escalation ownership and downtime design.
- Role matrices must be validated with real staff; over-restricting access can delay care, while over-broad access leaks PHI.
- Messaging does not replace emergency call/alert infrastructure without an independent safety case and formal acceptance.

## Rejected alternatives

- One global role field: rejected because job title, credential, current shift and resource authority are different.
- One generic chat message for consult, handoff and task: rejected because acknowledgement and legal/clinical semantics differ.
- Full-chart visibility for every hospital worker: rejected because operational necessity does not justify blanket clinical access.
- Public consumer messaging service as runtime dependency: rejected because of data custody, availability, audit and institutional-control requirements.
- Automatic reassignment of clinical responsibility when a message is sent: rejected because a send event is not recipient acceptance.

## Required evidence before production

- Institution-approved workforce and credential mapping, shift roster and on-call source.
- Authorization tests for cross-role, cross-facility, expired shift, revoked user, emergency access and object-level patient scope.
- Usability tests with residents, interns, attendings, nursing, porters and diagnostic departments.
- Outage, duplicate, delayed delivery, unread alert and escalation tests.
- Clinical governance approval of SBAR fields, recipient acceptance, transfer boundary and emergency exceptions.
- Privacy, legal, security, retention and audit review.
