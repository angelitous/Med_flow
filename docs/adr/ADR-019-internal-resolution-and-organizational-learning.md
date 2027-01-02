# ADR-019 — Internal Resolution and Organizational Learning

- **Status:** Accepted target direction; R0 policy/report/lifecycle contracts and R1 durable intake/queue API implemented; assignment, investigations, action plans, later transitions and role workspaces remain gated
- **Date:** 2026-12-18
- **Decision owners:** MEDFLOW product, engineering and institutional governance
- **Evidence:** docs/research/internal-resolution-learning-evidence-review.md
- **Architecture:** docs/architecture/internal-resolution-and-learning-system.md

## Context

MEDFLOW must support internal hospital problem resolution across clinical workforce, nursing, transport/orderly staff, operations, technical services and patient-safety governance. The problem is broader than a generic ticket queue and more sensitive than an IT service desk.

The evidence review found that incident-report collection alone has limited evidence of improving patient outcomes. Effective learning depends on clear event definitions, a supportive reporting culture, accountable investigation, feedback, corrective-action ownership and verification. Healthcare workflows are socio-technical; technical and human factors must be investigated together. Software self-adaptation literature supplies a control-loop pattern, not authority to automate clinical decisions.

The current Core already has institution-scoped authorization, PostgreSQL RLS, domain events, transactional outbox/inbox, a deterministic automation policy engine, durable workflow tasks, recipient-accepted handoffs, evidence verification and bounded SLA processing. The new capability must reuse these foundations and must not create a competing workflow runtime.

## Decision

1. Add an Internal Resolution and Learning bounded context with a shared case model and role-adapted experiences.
2. Keep five domains distinct: patient safety, operational, technical, data quality, and privacy/security. Reclassification must be append-only and attributable.
3. Provide role-aware reporting and follow-up experiences for interns, residents, attending physicians, nurses, orderly/transport staff, operations, quality, IT/security and biomedical teams. Institutional IAM controls every capability.
4. Keep voluntary safety reporting separate from technical monitoring and operational service cases. Report counts are not safety rates and are not employee-performance scores.
5. Use a socio-technical investigation model. Do not default to individual blame or infer negligence from workflow deviations.
6. Require a complete resolution loop: intake, acknowledgement, triage, accountable assignment, investigation, corrective action, verification, closure, feedback and recurrence learning.
7. Use MAPE-K for technical self-remediation only: Monitor, Analyze, Plan, Execute and Knowledge. Every playbook is institution-approved, typed, allow-listed, bounded, idempotent, auditable and reversible.
8. Clinical record mutation, diagnosis, medication orders, triage override, clinical signing, patient-care resource allocation, security containment, data deletion, procurement and financial commitments remain outside autonomous resolution execution. They require their owning domain's human authority path.
9. Keep AI outputs advisory or draft-only unless a separately approved use case has passed task-specific evaluation. Model confidence never grants authority.
10. Reuse Core transaction, identity, RLS, outbox/inbox, workflow handoff and SLA primitives. A non-patient technical/facilities case must not be forced into an encounter-bound clinical workflow.
11. R0 implements evidence review, architecture, ADR, deterministic action-policy kernel, report-envelope validation and versioned state-transition contract. R1 adds migrations 0019–0021, RLS-scoped create/list persistence, separate reporter identity access, domain-isolated privacy/security queues, command idempotency, audit and opaque transactional outbox events. Assignment, subsequent case transitions, SLA policies, action-plan verification, role workspaces and process analytics remain subsequent gates.
12. No hospital outcome, patient-safety benefit, regulatory conformity or production readiness may be claimed from the policy kernel or synthetic simulation.

## Action authority

| Class | Allowed behavior | Required guard |
|---|---|---|
| Case administration | acknowledge, assign, notify, mark for review | authenticated actor, scoped API permission, case/facility scope |
| Data-quality assistance | prepare a correction draft | human review; no direct source-of-truth mutation |
| Technical remediation | retry a verified idempotent integration, rebuild a non-clinical projection, restart an isolated non-clinical worker, rollback an approved configuration | adaptive mode, approved policy and allow-list, service identity, fresh source, idempotency, severity gate, action-specific preconditions |
| Technical closure | close only after awaiting verification | independent evidence, at least two healthy observations, explicit institutional policy; no patient-safety closure |
| Patient-safety action | report, triage, investigate, corrective action and closure | human-led, designated safety governance and independent effectiveness review |
| Clinical, privacy/security and consequential institutional action | domain-owned workflow only | exact authorised human owner and applicable institutional procedure |

## Consequences

### Positive
- A shared operational resolution capability without erasing professional-specific workflows.
- Patient-safety learning is not conflated with IT incident management.
- Institution retains control of taxonomies, severity, routing, response time and playbooks.
- Technical automation can be extended incrementally without giving agents unrestricted database or clinical authority.
- Evidence, policy and action versions are recorded and testable.

### Costs and limitations
- Hospital governance must define and maintain case taxonomies, confidentiality, ownership and escalation policies.
- A usable workforce experience requires dedicated intake and read models for different roles.
- Investigation and effectiveness verification add operational work but avoid false closure.
- Local validation is required before any automated remediation or clinical use.
- R1 provides durable create/list intake, but does not yet provide assignment, investigation/action-plan persistence, general case transitions, production role workspaces, hospital integrations or an institution-calibrated patient-safety program.

## Rejected alternatives

- **One generic ticket queue:** rejected because patient-safety reports, privacy incidents, data-quality issues and technical failures have different confidentiality, evidence and authority requirements.
- **Autonomous AI case resolution:** rejected because model confidence cannot confer institutional authority and generated explanations do not prove causality.
- **Automatic safety-case closure:** rejected because closing a report does not demonstrate that corrective action reduced risk.
- **Direct database writes by agents:** rejected because they bypass domain invariants, authorization, transaction, provenance and audit boundaries.
- **Per-profession data silos:** rejected because teams need coordinated handoffs and a shared case identity; the UX and permissions remain role-specific.
- **A second workflow engine:** rejected because Core already owns durable tasks, handoffs and SLA events; IRLS should own its case model and use those primitives where appropriate.

## Implementation gates

- R0: evidence review, ADR, architecture and deterministic policy kernel with tests.
- R1: PostgreSQL case registry, RLS, typed API, append-only transitions, idempotency and outbox.
- R2: workforce intake, role-specific queues, assignment, recipient-accepted handoffs and institution-defined SLA.
- R3: investigation, corrective-action plans, independent verification and reporter feedback.
- R4: technical MAPE-K playbooks in dry-run/shadow mode, then limited approved execution with rollback and kill switch.
- R5: safety learning summaries and governed process analytics.
- R6: AI-assisted drafts and summaries after privacy-filtered retrieval and task-specific validation.

No stage is considered production-ready until its threat model, tests, institution approvals, recovery behavior and local acceptance criteria pass.
