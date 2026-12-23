# MEDFLOW — Clinical request governance, specialist triage and documentation quality controls

**Status:** proposed target architecture. No production consult-routing or request-rejection runtime is claimed here.
**Related:** ADR-019, clinical evolution/context intelligence, automatic census architecture, durable workflow/task runtime and NOM-004-SSA3-2012.
**Safety invariant:** an incomplete request can be returned for clarification when safe, but administrative completeness must never delay emergency evaluation or create an unsafe refusal of care.

## 1. Problem to solve

A specialist request is a clinical transaction, not a chat message. Its quality depends on whether the recipient can understand what decision is requested, why it is needed now, which question remains unresolved, what has already been assessed or investigated, which evidence matters, how urgent it is and what should happen if the recipient cannot accept it.

MEDFLOW should reduce incomplete, misrouted, duplicate and context-free requests without making the requester write a long essay or turning the specialist into a passive checkbox.

## 2. Separate request types

At minimum, distinguish:
1. clinical interconsultation / specialty opinion;
2. diagnostic procedure or laboratory/imaging request;
3. transport/resource request;
4. administrative task;
5. escalation/critical-result acknowledgement;
6. transfer-of-care / SBAR handoff.

Each type has its own data contract, lifecycle, authority, response semantics and criteria. A message with a clinical instruction is not a substitute for an authorized order or consultation request.

## 3. Contextual clinical request envelope

A consultation request includes:
- opaque patient and encounter references;
- institution/facility, originating service and current location;
- requesting professional and current role/assignment, resolved server-side;
- target specialty/service or named practitioner;
- priority and clinically meaningful due time;
- reason for consultation and one explicit clinical question;
- current status and relevant timeline;
- relevant history/comorbidities, medications/allergies and precautions;
- pertinent positive/negative findings and examination performed, when available;
- relevant laboratory/imaging results and source references;
- working assessment and differential as provided by the requester;
- treatment/interventions already attempted and response;
- pending tasks/results and the owner responsible for them;
- requested type of response (opinion, bedside assessment, procedure, co-management);
- source/record provenance and data freshness;
- exception states for missing/unavailable/declined/not-assessed information.

The request summary should be concise and question-oriented. The recipient can expand source evidence in a permissioned view; the summary is not a replacement for the chart.

## 4. Specialist response as a first-class decision

A specialist/service must be able to:
- accept and set a response/assessment plan;
- accept with a scope limitation or recommendation for a different service;
- request clarification/additional clinical information;
- request a prerequisite assessment or study where clinically justified;
- decline because the request is outside the service's scope;
- redirect to the correct specialty/service;
- identify that the patient requires urgent escalation/bedside evaluation rather than asynchronous consultation;
- mark the requested intervention as not indicated, with documented clinical rationale;
- indicate capacity/unavailability and trigger the approved backup pathway.

A response "declined" must not silently terminate patient care. It creates an explicit notification, returns the request to its owner and, where required, launches rerouting/escalation or an alternate plan.

### 4.1 Distinguish return, decline and closure

- **Return for clarification:** information is missing/ambiguous such that the specialist cannot safely triage or answer the question. The request returns to the requester, identifies exact missing items and preserves the specialist's comments.
- **Decline / out of scope:** the recipient service cannot provide the requested service or the request is misrouted. A reason and recommended destination are required where possible.
- **Not clinically indicated:** the specialist has reviewed enough context to make a clinical judgement that the requested assessment/intervention is not indicated. Rationale and any alternate recommendation are part of the response.
- **Capacity unavailable:** operational incapacity, not a clinical judgement. The system routes to the service's approved backup/escalation chain and records the response time.
- **Accepted:** the service owns the requested consultation workflow. Acceptance is not the final clinical note or proof that bedside assessment occurred.
- **Completed:** specialist response/document is recorded and the requester/care team has acknowledged any required next action.

Never conflate a missing-data return with a clinical refusal. Never convert a lack of capacity into "not indicated".

## 5. Adaptive criteria and request quality policy

Every field is classified within a versioned request policy:
- **hard requirement:** patient/encounter scope, requester authority, target route, idempotency and request type; emergency routing may use a safe minimal envelope;
- **context-required:** specific clinical fields for this request type and urgency, such as the question, reason, key findings or study prerequisite;
- **suggested:** additional context likely to improve triage;
- **conditional:** fields required only for a known procedure, medication, risk or patient state;
- **exception state:** not available, not assessed, patient declined, unsafe to obtain, unknown or not applicable, with reason when needed.

The policy is configured by clinical governance and specialty. It must not assume that every specialty needs the same history/examination fields or that a requester has the same privileges at every stage of training.

A completeness evaluator returns missing fields and why they matter, contradictions and stale data, source references already available and safe to reuse, policy version and classification for each field, whether a field is blocking/advisory/excepted, and the shortest safe path to complete the request. It must not return an opaque global score as the sole explanation.

## 6. Safe gating model

### Gate 0 — Emergency / unstable patient

If immediate instability or urgent safety escalation is indicated under institution policy:
- route to the approved immediate response channel;
- permit the minimum safe request envelope;
- do not require a full history, long narrative, generated differential or administrative fields before routing;
- create a concurrent follow-up task for additional information after immediate action;
- log the exception actor, time, reason and unresolved items.

MEDFLOW must not serve as the only emergency alert system until a separate availability and clinical-safety case is approved.

### Gate 1 — Transaction safety

Block only when the system cannot establish a safe, authorized transaction (e.g. wrong/ambiguous patient reference, no valid encounter scope, unauthorized requester, invalid recipient route or invalid high-risk order fields). This is a system-integrity gate, not a judgement that the patient does not merit care.

### Gate 2 — Clinical sufficiency for specialist triage

If a non-emergency request is missing the minimum context defined for its specialty/question, allow the recipient to return it for clarification with a specific reason and missing-data list. Whether it is blocked before dispatch or sent to a triage inbox is an institution/specialty policy decision; MEDFLOW should support both and measure the consequence.

### Gate 3 — Clinical decision

Only the authorized specialist can decide whether an intervention is indicated, requires a different pathway or should be declined. AI may identify missing data, show evidence and propose a routing candidate; it cannot reject a consultation or deny treatment autonomously.

## 7. Closed-loop lifecycle

Suggested lifecycle:
draft -> submitted -> routed -> triage_pending -> accepted | returned_for_clarification | declined_out_of_scope | redirected | capacity_unavailable -> in_progress -> responded -> requester_acknowledged -> closed.

Transitions require:
- explicit actor and authorized role;
- expected version / optimistic concurrency;
- timestamp and reason code;
- evidence/context references;
- idempotency key;
- correlation/causation IDs;
- audit and outbox event in the same transaction;
- SLA and escalation state.

The requester remains responsible for the patient's ongoing care until an institutionally defined transfer-of-responsibility is accepted. A consultation request does not transfer primary responsibility by itself.

A returned request must have a named responsible requester/role inbox, exact outstanding information, due time and urgency, acknowledgement and re-submission history, escalation if unresolved and no silent close when the requester changes shift.

## 8. Quality incentives: what to encourage

Encourage:
- clear clinical questions;
- current, relevant, source-linked context;
- appropriate use of specialists and diagnostic services;
- timely acknowledgement and closure of requests;
- explicit follow-up of recommendations and results;
- safe escalation and second opinions;
- correction of incomplete or contradictory records;
- constructive learning from repeated process breakdowns.

Do not reward or penalize raw request volume, low consultation rate, low test rate, text length, diagnosis count, number of completed fields or a single provider-level compliance score. Such measures may encourage inappropriate referral suppression, documentation inflation, defensive medicine or superficial completion.

Prefer service-level dashboards and improvement loops. Stratify by specialty, complexity, urgency, workload, shift and access to resources. Review cases with clinical and systems context before attributing responsibility.

## 9. Metrics and audit

Measure both benefit and harm:
- first-pass triage acceptance rate;
- return-for-clarification rate by reason;
- time to clarification and time to specialist acknowledgement/acceptance;
- time to completed consultation and closed-loop action;
- reroute rate and inappropriate routing after review;
- request backlog/age by urgency;
- adverse delay and emergency escalation events;
- unnecessary or duplicate referrals;
- requester effort and specialist effort;
- patient/service outcomes, with case-mix and access context.

Each metric publishes its denominator, exclusions, policy version and freshness. Use sampled chart review and patient-safety review to distinguish documentation problems from actual care gaps. Do not treat the absence of a report as proof that no error occurred.

## 10. Interactions with census and clinical evolution

A returned consultation, an unacknowledged critical result or an unresolved request appears in the care-team/service census as an actionable work item, not merely a count. The clinical evolution timeline records the request, specialist response, rationale and resulting plan as separate linked facts.

When a specialist response recommends new tests or follow-up:
- create the correct authoritative order/task;
- assign an accountable owner and due time;
- wait for the source system's actual result/status;
- require the appropriate professional to review/acknowledge it;
- link the outcome to the next evolution note and request closure.

## 11. Standards and source alignment

- NOM-004-SSA3-2012 requires the consultation request and specialist note to be documented; its specialist note includes diagnostic criteria, study plan and diagnostic/treatment suggestions.
- HL7 FHIR ServiceRequest represents a requested service; Task represents work to fulfill/manage; Communication represents communication. These must not be conflated.
- FHIR Provenance and AuditEvent support content lineage and access/use audit, respectively.
- IHE mCSD provides a basis for service/provider/location discovery; actual on-call coverage and institutional escalation remain roster/policy data.

Primary references and evidence limitations appear in docs/research/clinical-reasoning-census-and-documentation-governance.md.
