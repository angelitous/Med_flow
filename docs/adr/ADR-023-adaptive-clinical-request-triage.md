# ADR-023 — Adaptive clinical request triage and safe clarification

- **Status:** Proposed engineering baseline; requires clinical governance and service-level approval.
- **Date:** 2026-12-18
- **Related:** ADR-019, ADR-021, workflow/task runtime, NOM-004-SSA3-2012.

## Context

Incomplete or poorly routed requests can delay specialist assessment. However, rigid documentation gates can also delay care or create superficial completion. A specialist needs the authority to accept, clarify, redirect, decline out of scope, determine that an intervention is not indicated, or escalate a patient to an immediate channel. These are different clinical/operational decisions and need explicit lifecycle states.

## Decision

1. Keep consultation requests distinct from messages, orders, operational Tasks and clinical handoffs.
2. Require an explicit clinical question, reason, priority, patient/encounter scope, target service and provenance, with context-specific fields from an institution-approved specialty policy.
3. Classify fields as hard requirement, context-required, suggested, conditional or explicit exception state.
4. Block only unauthorized or unsafe transactions and specific risk-critical orders; do not globally block an urgent consultation for missing narrative.
5. Allow specialists to return for clarification with exact missing items and a reason; distinguish this from out-of-scope decline, not-indicated judgement, redirect and capacity unavailable.
6. Every decline/return generates a visible response to the requester, accountable owner, due time, acknowledgement and resubmission/escalation path. No silent close.
7. Emergency/unstable workflows use the approved immediate pathway and minimum safe envelope; the full documentation request runs in parallel or afterward.
8. The requester retains responsibility until an institution-defined transfer of care is explicitly accepted.
9. AI may detect missing context and suggest routing candidates, but cannot autonomously reject, deny care, decide no indication or transfer responsibility.
10. Metrics evaluate return reasons, delay, closure, duplicate referral, appropriateness and patient outcome, not raw volume or individual completion score.
11. Incentive design requires prospective evaluation of gaming, selection, equity, workload, delay and patient outcomes.

## Consequences

- Encourages more precise and useful specialist requests.
- Makes the specialist's decision auditable and visible to the requester.
- Separates clinical non-indication from operational unavailability.
- Adds workflow complexity and requires an up-to-date service/on-call directory.
- Requires specialty-specific validation and a safe emergency bypass.

## Rejected alternatives

- One universal mandatory consultation template: rejected because specialties and clinical questions differ.
- Automatic rejection by an AI score: rejected because confidence and field count cannot authorize clinical denial.
- Silent return or decline: rejected because it leaves responsibility and follow-up ambiguous.
- Mandatory full documentation before emergency routing: rejected because it may delay immediate care.
- Incentive tied to low consultation volume or high form-completion percentage: rejected because it may discourage appropriate escalation and create gaming.

## Acceptance evidence before production

- Specialty-specific clinical policy and minimum context definition.
- Emergency and after-hours pathway validation.
- Reroute, return, decline, no-indication and capacity-outage drills.
- Closed-loop ownership and acknowledgement tests.
- Measurement of delays, unnecessary referrals, missing context and staff workload.
- Clinical governance and patient-safety approval.
