# MEDFLOW — Internal Resolution and Learning System

**Status:** target architecture; R0 policy/report/state contracts are implemented. R1 now includes a durable institution-scoped intake registry, initial transition history, separately protected reporter identity, transactional outbox/audit/idempotency and create/list API. Assignment, subsequent transitions, action plans and role workspaces remain gated.  
**Deployment:** institution-controlled, on-premises  
**Architecture:** modular monolith, PostgreSQL source of truth, isolated durable workers  
**Evidence base:** docs/research/internal-resolution-learning-evidence-review.md  
**Related decisions:** ADR-011 (modular monolith), ADR-012 (simulation-first), ADR-013 (institutional identity/RLS), ADR-014 (governed AI)

## 1. Purpose and system boundary

The Internal Resolution and Learning System (IRLS) is a governed capability for detecting, reporting, triaging, routing, resolving, verifying and learning from problems inside a hospital.

It is not a generic chatbot, an unbounded autonomous agent, a staff-surveillance system or a clinical decision engine. It does not diagnose, prescribe, sign the clinical record, override triage, allocate a patient-care resource or actuate a medical device.

IRLS covers five distinct domains:

| Domain | Examples | Default authority |
|---|---|---|
| Patient safety | adverse event, near miss, unsafe condition, medication/process safety concern | human-led reporting, investigation and corrective-action verification |
| Operational | handoff failure, delay, bed-flow coordination, transport, facilities, staffing coverage, supply request | institution-governed routing; narrowly bounded reversible administrative actions |
| Technical | service outage, queue backlog, integration failure, worker crash, storage or network degradation | allow-listed technical remediation under strict preconditions |
| Data quality | duplicate, incomplete, stale, inconsistent or conflicting operational/clinical data | quarantine, flag or draft a correction; never overwrite the authoritative clinical record automatically |
| Privacy/security | suspected unauthorized access, credential exposure, data disclosure, malware or audit-integrity concern | restricted security response; human-led containment and privacy/legal governance |

A single problem may have multiple classifications, but the system must retain the original classification, every reclassification, the actor, reason, version and timestamp. Patient-safety reports must not be silently converted into generic IT tickets.

## 2. Socio-technical operating model

The reporting and resolution model follows the eight interacting dimensions described by Sittig and Singh:

1. hardware and software;
2. clinical and operational content;
3. human-computer interface;
4. people and roles;
5. workflow and communication;
6. internal policies, procedures and culture;
7. external rules and institutional pressures;
8. measurement and monitoring.

Investigation forms must support contributing factors across these dimensions. A case is not closed as user error merely because a person was the last actor in the sequence. Reviewers must consider workload, training, handoffs, interface design, source-data quality, equipment, configuration, policies and latent organizational conditions.

## 3. Role-specific workspaces and shared case model

Every workspace uses the same case identifiers, state machine, event provenance and policy enforcement. The interface is adapted to the user's job and permissions; it is not a separate data silo per profession.

- **Medical interns:** submit near misses and workflow obstacles, receive supervised follow-up tasks, prepare structured evidence and request escalation. They cannot self-approve an attending-level decision.
- **Residents:** coordinate service-level cases, respond to handoffs, document investigation findings and track assigned corrective actions within their granted scope.
- **Attending physicians:** provide accountable clinical review, approve clinical-domain decisions through the clinical record's own authority workflow and lead or participate in safety investigations when designated.
- **Nursing:** report bedside hazards, medication/process concerns, handoff gaps, equipment problems, staffing/coverage and transport issues; track nursing-owned actions and feedback.
- **Orderly/transport staff (camilleros):** report transfer, porter/transport, equipment movement, location, route/access and environmental hazards through a low-friction mobile workspace. The interface should not require clinical narrative or expose unrelated clinical records.
- **Operations and administrative teams:** manage non-clinical service cases, facilities, supplies, staffing coordination and institution-owned SLAs.
- **Quality/patient-safety office:** triages safety reports, coordinates multidisciplinary analysis, owns action plans, monitors effectiveness and publishes de-identified learning summaries.
- **IT, cybersecurity and biomedical engineering:** receive technical/security/asset cases and execute only their approved technical runbooks.
- **Supervisors and service chiefs:** see only their facility/service scope and are accountable for assignment, follow-up and escalation.

Access is provisioned through institution-controlled permissions and purpose-of-use checks. Do not hard-code a permanent role-to-permission mapping in the user interface. All authorized workforce groups should have a clear reporting route, but a reporter must not automatically gain access to another department's sensitive case files.

### Reporter identity and confidentiality

Identified, confidential-to-safety-office and anonymous reporting are different operating modes. A confidential report can retain the authenticated reporter for accountability while restricting identity visibility to designated reviewers. True anonymity has different audit, follow-up and legal consequences and must not be simulated by simply hiding a name in the UI. Institutional policy, applicable law and labor governance must approve the chosen mode before activation.

## 4. Core architecture

### 4.1 Intake adapters

Accept submissions from role-aware web/mobile forms, authorized operational monitors, domain events and institution-approved integrations. Intake must assign a case ID, correlation ID, origin, event time, received time, source reference and schema version.

Minimum report data:
- domain and event class;
- event, near-miss or unsafe-condition distinction;
- facility, service and location code;
- observed time and received time;
- short structured description with explicit prompts not to paste unnecessary patient identifiers;
- actual/potential impact and urgency, selected using institution-approved definitions;
- source channel and evidence references;
- reporter-visibility mode and applicable purpose;
- acknowledgement/feedback preference where supported.

Patient identifiers, clinical facts, screenshots, audio and documents must not be copied into an unrestricted operational event payload. Any patient-linked evidence must resolve through the source domain's authenticated, purpose-limited reference and its own retention/access policy.

### 4.2 Case registry

PostgreSQL remains the source of truth. The resolution bounded context owns:
- cases and current state;
- append-only state-transition history;
- reporter-identity visibility policy;
- assignments and ownership changes;
- investigation findings and contributing-factor codes;
- action plans, due dates and approvals;
- verification/effectiveness reviews;
- re-openings, supersession and closure reason.

All tenant/facility/purpose constraints and row-level security apply at database level. The application must not rely on UI filtering for confidentiality. State changes, audit record, idempotency result and outbox event are committed atomically.

### 4.3 Classification and triage

Triage uses an institution-approved taxonomy and risk matrix. The institution owns definitions for severity, harm, urgency, reporting obligations, response-time targets, escalation routes and specialist-review requirements. MEDFLOW must not invent a universal clinical risk score or map report categories to a clinical diagnosis.

Triage produces:
- normalized domain/category and their versions;
- severity and rationale;
- immediate containment/escalation requirements;
- accountable service/role;
- due dates and escalation policy;
- whether the case can enter a technical playbook;
- whether human approval or specialist investigation is mandatory.

Automated classification may propose categories, summarize redacted descriptions or identify missing fields. It cannot finalize safety severity, establish causality, assign blame or grant authority.

### 4.4 Assignment and coordination

Use institution-configured routing rules, active role grants, facility/service membership, workload constraints and explicit handoffs. A role name in a submitted payload is never proof that the recipient is authorized.

Assignments are versioned. Handoffs require recipient acceptance or explicit decline. Timeouts create a durable escalation event; they do not silently change clinical responsibility. Existing workflow task handoffs and SLA mechanisms should be reused when the case is linked to an existing encounter workflow and the contracts fit. Do not force non-patient facilities/IT cases into encounter-bound clinical workflow instances.

### 4.5 Investigation and corrective action

For patient-safety cases, use a multidisciplinary, non-punitive, systems-oriented investigation. The minimum template should capture:
- what happened and what was expected;
- actual and potential harm, without mixing the two;
- timeline and verified evidence;
- immediate conditions and contributing factors;
- system/workflow/policy conditions;
- containment already performed;
- corrective/preventive action, owner, due date and expected effect;
- evidence required to verify completion and sustained effectiveness;
- feedback to the reporter and relevant teams.

A corrective action is not the same as a case state. Marking a task complete does not prove that the underlying risk was reduced. Require independent review of action completion and, where appropriate, follow-up monitoring.

### 4.6 Resolution executor and MAPE-K control loop

Technical and low-risk administrative remediation follows MAPE-K:

1. **Monitor:** consume authenticated domain events, health checks, queue/SLA signals and authorized reports.
2. **Analyze:** validate signal quality, deduplicate, correlate causation, assess severity and identify known failure conditions with deterministic rules first.
3. **Plan:** select a versioned, institution-approved playbook whose preconditions, scope, blast radius, idempotency, timeout and rollback are explicit.
4. **Execute:** run a bounded action through a narrow service identity and allow-listed typed command; persist attempts, leases, outputs and errors.
5. **Knowledge:** retain policy/playbook versions, source evidence, outcome, verification and learning for future decisions.

The generic engine and institution-specific policies remain separate. No remediation is allowed merely because a model suggested it.

Initial playbook candidates are limited to technical, reversible operations such as retrying a verified idempotent integration delivery, rebuilding a non-clinical read projection, restarting an isolated non-clinical worker or rolling back an explicitly approved configuration revision. These actions remain disabled until their action-specific tests, impact bounds and rollback behavior pass.

### 4.7 Human approval and verification

All actions are classified by authority, not model confidence:

- **Observe/read:** authorized read-only operation.
- **Recommend:** show a suggested diagnosis or next step; no mutation.
- **Draft:** prepare a candidate action/report for review.
- **Execute:** only an institution-approved, reversible and bounded action with fresh verified inputs, authorized service identity, idempotency and rollback.
- **Human approval:** wait for the exact authorized owner/clinician and bind approval to the case revision and action.
- **Deny/defer:** refuse or wait when authorization, provenance, freshness, policy, source integrity or evidence is incomplete.

Patient-safety investigation, clinical decisions, clinical-record commits, medication orders, triage override, bed/resource allocation, financial/procurement commitments, security containment and data deletion are outside autonomous resolution execution. They must use their own domain-owned approval and execution paths.

Every automated action requires postcondition verification. Technical auto-closure, if institutionally approved later, requires independent evidence and repeated healthy observations; it is never available for patient-safety or clinical cases.

## 5. Case lifecycle

The target lifecycle is:

reported → acknowledged → triage_required → triaged → assigned → in_progress → awaiting_verification → resolved → closed

Additional states: blocked, reopened, cancelled, superseded.

Rules:
- report creation never implies triage or resolution;
- assignment requires a valid recipient scope;
- high/critical reports trigger the approved escalation policy;
- an action plan may have its own state and due date independent of the case;
- resolved requires evidence of disposition and verification;
- closed requires the required institutional attestation and feedback;
- reopen preserves the full prior history and records why verification failed or recurrence occurred;
- patient-safety cases require a designated safety reviewer for closure under institutional policy.

## 6. Integration with the current MEDFLOW codebase

Reuse, do not duplicate:
- modular-monolith domain boundaries and ports/adapters from ADR-011;
- authenticated tenant/facility/purpose/role/permission context and PostgreSQL RLS from ADR-013;
- CloudEvents envelope and transactional outbox/inbox;
- deterministic automation policy engine in src/automation/policy-engine.js;
- durable task runtime, handoffs, evidence resolver and SLA worker in src/workflow;
- simulation-first validation from ADR-012;
- governed AI gateway and bounded-agent rules from ADR-014.

The resolution bounded context is introduced in migrations 0019–0021, with its own aggregate and permission codes. Reporter identity is stored in a separately protected table. Privacy/security case content and reporter identity use dedicated permissions distinct from general quality queues; reporter-identity permissions do not grant access to case summaries or transition history. Events carry only an opaque reference. The registry and repository remain subject to negative RLS/authorization integration tests as commands are added. Do not write directly to workflow, ADT, clinical-record or source-domain tables from an AI worker.

## 7. Information lifecycle and privacy controls

- Keep the operational case envelope minimal and avoid patient-identifiable narrative by default.
- Put sensitive evidence behind opaque references resolved through the owning domain's authorization boundary.
- Restrict safety report identity and investigation details to explicitly granted roles and purposes.
- Separate security incident evidence from ordinary operational telemetry.
- Maintain retention, legal hold, amendment, export and deletion controls under institution policy and applicable Mexican law.
- Avoid patient identifiers, source documents and narrative text in outbox headers, ordinary logs, metrics and model traces.
- Record every privileged read, export, transition, reclassification, assignment, approval, replay and closure.

## 8. Evaluation and deployment gates

### Engineering gates
- deterministic classification and policy unit tests;
- state-transition and concurrency tests;
- cross-tenant/facility/purpose negative tests;
- RLS tests using restricted runtime roles;
- idempotency/replay tests;
- lease-expiry, duplicate-event, retry exhaustion and dead-letter tests;
- approval/segregation-of-duties tests;
- event-loss, outage, restore and recovery drills;
- prompt-injection and untrusted-document tests before AI assistance is enabled;
- simulation for queues, escalation, staffing and workload; synthetic results must not be represented as observed hospital performance.

### Hospital pilot gates
- approved taxonomy, definitions and response-time targets;
- accountable owner for each case domain and service;
- safety, nursing, medical, quality, IT, cybersecurity, privacy/legal and workforce governance approval;
- staff usability and trust assessment across all relevant roles;
- locally calibrated thresholds and escalation routes;
- clear confidentiality, anonymity, retention and feedback policies;
- shadow-mode review before any operational automation;
- independent review of patient-safety actions and outcome measures.

No patient-safety outcome claim should be made from a synthetic environment or report-count increase alone.

## 9. Delivery sequence

**R0 — Evidence and authority foundation:** bibliographic evidence review, domain boundaries, authority matrix, deterministic remediation policy, report-envelope contract and versioned case lifecycle state machine.

**R1 — Durable intake registry (partial):** migration 0019, tenant/facility/purpose RLS, create/read permissions, immutable initial report transition, separate reporter identity table, idempotent create/list API, audit and outbox. Assignment, general transition commands and full queue/read models are not yet implemented.

**R2 — Intake and assignment:** resident/intern/attending/nursing/orderly/operations/IT intake experiences, acknowledgement, institution-defined routing, recipient-accepted handoffs and SLA escalation.

**R3 — Resolution and verification:** investigation records, contributing factors, action plans, two-person approval where required, evidence-linked verification and reopen/recurrence path.

**R4 — Bounded technical self-healing:** allow-listed MAPE-K workers, dry-run/shadow mode, restricted service identities, leases, retries, rollback and independent postcondition checks.

**R5 — Patient-safety learning and analytics:** multidisciplinary review, de-identified feedback bulletins, action-effectiveness review and governed process-mining datasets.

**R2 — Recipient-accepted assignment (design in ADR-020):** triage-gated case ownership, one pending offer per case, target-role authorization at offer and acceptance, explicit accept/decline/cancel/expiry, optimistic concurrency, idempotency, append-only transitions and domain-separated security permissions. A pending offer does not transfer ownership; assignment acceptance transfers case-investigation ownership only, never clinical-care authority.

**R6 — AI assistance:** permission-filtered retrieval, draft classification/summaries and missing-field detection; evaluation, human review and kill switch before any operational use.

This sequence avoids enabling automation before the institution's authority, data, recovery and evidence contracts exist.
