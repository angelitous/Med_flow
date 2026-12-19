# ADR-025 — Enterprise Hospital Service Operating Model and Automation Boundaries

- **Status:** Proposed; requires domain-owner, clinical-safety, privacy/security and institutional governance review.
- **Date:** 2026-12-18
- **Baseline:** PR #27 Core HEAD `4b8f7d0168926342f51309b9c0e6e712f3d73a79`.
- **Related:** ADR-011, ADR-014, ADR-018–023; HSAR; Enterprise Hospital Service Operating Model.

## Context

MEDFLOW must automate manual administrative and coordination work across a hospital while remaining institution-controlled, on-premises, auditable and clinically safe. The hospital's service boundaries do not map one-to-one to software deployables. Existing Core infrastructure already supplies institutional identity/authorization, patient/encounter administration, bed assignment, workflow/task orchestration, durable events and institution-profile configuration. The product needs a consistent process and automation model that reuses those capabilities and can be configured for different hospital organizations.

Digital-health evidence does not justify replacing people, governance or functioning health-system capacity with software. Clinical, legal, financial and safety-critical decisions carry professional/institutional accountability.

## Decision

1. Use a common hospital service lifecycle: intake, eligibility/authorization, routing, execution/evidence, handoff, closure and follow-up.
2. Treat every hospital service as a governed ServiceDefinition and its reusable abilities as CapabilityDefinitions, linked to approved workflow versions in HSAR.
3. Keep hospital services distinct from organizational units, product modules, software bounded contexts and deployables.
4. Preserve the modular monolith and domain-owned write models; reuse Workflow, outbox/inbox, audit and policy infrastructure instead of creating department-specific schedulers or microservices.
5. Digitize and automate low-risk deterministic work by default where it demonstrably reduces duplication or delay; route ambiguous, consequential or irreversible work to an accountable human.
6. Reuse the existing MEDFLOW automation action classes: read/normalize/present; extract/summarize/signal; reversible administrative mutation; human-approved action; prohibited autonomous clinical actuation.
7. Clinical assessment, diagnosis, prescribing, treatment change, triage override, clinical signing, consent/capacity determination, transfusion administration, physical safety checks and professional attestations require the appropriate human authority.
8. Require source authority at data-element/transaction level; events are committed facts, not permission to mutate another domain.
9. Require explicit handoff semantics: delivery, acknowledgement, acceptance and transfer-of-responsibility are different states.
10. Require service-specific process definitions, evidence, exceptions, performance measures, downtime and recovery plans.
11. Implement compliance obligations as versioned, effective-dated institution configuration with source reference and legal/clinical owner; software cannot self-certify compliance.
12. Keep the control tower analytics read-only; all mutations return to the owning bounded context.

## Consequences

### Benefits
- Common automation and observability patterns across clinical, administrative and logistical services.
- Reduced repetitive data entry, paper routing, status chasing and spreadsheet reconciliation.
- Clear human accountability and safe exception paths.
- Reuse of existing Core runtime and institution configuration.
- Institution-specific service configuration without product forks.

### Costs and risks
- Every service requires real process discovery, owner validation and policy mapping.
- Workflow and service taxonomy governance becomes a critical shared dependency.
- Automation quality and benefit must be measured prospectively, including unintended effects and equity.
- New regulations and standards require effective-dated updates and version migration.
- Clinical and non-clinical domains must agree on source authority and handoff definitions.

## Rejected alternatives

- **Automate every task without distinction:** rejected; it would transfer clinical/legal/financial authority to software and create unsafe silent execution.
- **One microservice per department:** rejected; organizational structure is not a deployable boundary and distributed operations add overhead without measured need.
- **One universal workflow state machine for all services:** rejected; shared lifecycle patterns are useful, but service-specific evidence and transitions differ.
- **A chatbot as the primary automation layer:** rejected; conversational interfaces cannot replace durable state, authorization, task ownership, idempotency, audit and recovery.
- **A single hospital dashboard as source of truth:** rejected; projections can be stale and cannot safely own source transactions.
- **Static regulatory rules in code:** rejected; applicability and effective dates vary and regulations change.

## Validation required

- Department-owner process walkthroughs and current/future-state mapping.
- Workflow hazard analysis and human-factors evaluation.
- Source authority and interoperability mapping per data element.
- Security/privacy/retention review and database/RLS tests.
- Effective-dated Mexican regulatory matrix validated by institutional counsel and quality owners.
- Synthetic end-to-end scenarios, failure injection, performance and recovery tests.
- Pilot baseline and outcome evaluation including workload, delays, rework, safety and equity.

## Rollout rule

No service may enter production merely because its catalogue entry, API, worker or dashboard is complete. Institution commissioning, authorized personnel, data authority, local policies, training, operational runbooks, recovery and acceptance evidence are mandatory.
