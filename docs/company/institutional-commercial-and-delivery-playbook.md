# MEDFLOW — Institutional Commercial & Delivery Playbook

## 1. Beachhead customer

Primary buyer: public hospital / health network with a bounded, measurable operational problem and leadership willing to sponsor an on-premises pilot.

Do not start by selling "all hospital modules". Sell a defined operating outcome across an integrated workflow—initially the patient access / ADT / bed / task / handoff loop—while demonstrating how the platform can later connect other systems.

A strong first customer has:
- a director-level sponsor;
- an operational owner (e.g. admissions, census or bed management);
- IT / security architect and infrastructure owner;
- medical / nursing governance representative;
- privacy and legal contact;
- procurement and finance owner;
- named integration owners; and
- an authorized path for synthetic, de-identified or properly approved pilot data.

## 2. Funnel with evidence gates

| Stage | Required output | Exit rule |
|---|---|---|
| Target account | Institution profile, public mandate, network and known systems | Fits the on-prem integrated-hospital thesis |
| Discovery | Interview notes, observed workflow, baseline hypothesis, stakeholder map | Problem and accountable owner confirmed |
| Qualified opportunity | Sponsor, budget owner, procurement route, IT/security and legal contacts | Feasible route, funding path and target value |
| Solution design | Workflow map, deployment boundary, source-of-truth map, integration inventory | Technical and clinical owner accept scope |
| Proposal / procurement | Scope, milestones, BOM, TCO model, risk allocation, support and exit terms | Lawful procurement route and funding |
| Paid pilot | Statement of work, success metrics, data authorization, controls and acceptance plan | Institutional authorizations and infrastructure ready |
| Acceptance | Test evidence, user acceptance, restore/export, adoption and outcomes | Authorized acceptance signed |
| Production contract | License, services, support, SLA, change and renewal terms | Production commissioning completed |
| Expansion / renewal | Measured value, adoption, incident/support performance, new scope | Customer confirms business case |

A meeting, letter of intent, demo, memorandum or research protocol is not a purchase order, production approval or customer acceptance.

## 3. Pilot design

A pilot must answer one commercial question and one operational question:
- Can MEDFLOW reliably coordinate the selected workflow in the institution's environment?
- Does that workflow improve a measured operational outcome without violating data, clinical, security or procurement boundaries?

Pilot statement of work must define:
- scope, excluded functions and intended use;
- facilities, departments, actors and integration endpoints;
- data category, purpose, authority and retention;
- system-of-record ownership and data direction;
- baseline sample, measurement method, denominator and exclusions;
- implementation responsibilities and access prerequisites;
- milestone acceptance tests and defect severity;
- training, support, downtime and incident contacts;
- fees, expense treatment and third-party dependencies;
- exit, export, deletion/return and post-pilot support.

Prefer one workflow and selected departments. Do not expand scope to every domain just to impress a stakeholder.

## 4. Discovery question bank

**Workflow**
- Where does the patient or work item enter and leave?
- Which role owns each transition and how is the handoff acknowledged?
- What creates delay, duplication, rework or loss of ownership?
- What is the current baseline, time period and denominator?
- What is a safe manual fallback?

**Systems and data**
- Which system is authoritative for identity, encounter, bed, diagnosis, order, result, medication and discharge?
- Is there a supported API/interface and who owns it?
- What are the data direction, freshness, identifiers, code systems and error/reconciliation process?
- Which fields are necessary for the proposed workflow?
- What data may not leave the institution boundary?

**Governance**
- Who can approve the workflow and its configuration?
- Which clinical actions must remain human-authored and signed?
- Who is controller / processor, and which law or institutional policy applies?
- Is a research protocol, ethics approval or separate regulatory assessment required?

**Procurement and finance**
- Who owns budget and who can sign?
- Which procurement route and public-sector entity apply?
- Are implementation, integration, training, support and renewals separately budgeted?
- What acceptance evidence is required for invoice payment?

## 5. Solution proposal template

1. Executive problem and baseline.
2. Target workflow, actors, system boundary and expected operational outcome.
3. MEDFLOW components included and not included.
4. On-prem architecture, topology, ports, firewall and infrastructure assumptions.
5. Identity, privacy, security, audit, backup and downtime approach.
6. Integration inventory and source-of-truth responsibility matrix.
7. Implementation phases and RACI.
8. Verification / validation / acceptance evidence.
9. Training, support, service hours and escalation.
10. Pricing breakdown, payment milestones, taxes and third-party dependencies.
11. Risks, assumptions, exclusions and change control.
12. Data ownership, export, retention, termination and exit plan.

## 6. Delivery methodology

**D0 — Mobilization:** signed scope, sponsor, RACI, project risks, procurement authorization.

**D1 — Discovery / design:** site survey, network/data-flow, infrastructure, system inventory, workflow baseline, intended-use and risk assessment.

**D2 — Installation:** signed release artifact, host preflight, database, secrets/keys, IdP, data and backup locations, migration plan.

**D3 — Configuration:** institution profile draft, source-of-truth mappings, roles, workflows, integration definitions, independent approval.

**D4 — Validation:** synthetic tests, contract tests, negative access tests, restore/export drill, user acceptance, downtime and support simulation.

**D5 — Controlled go-live:** written institutional authorization, change window, go/no-go review, monitoring and rollback plan.

**D6 — Stabilization:** incident review, user adoption, defect and CAPA, value measurement, lessons learned.

**D7 — Acceptance / renewal:** evidence package, signed acceptance, operational handover and renewal/expansion business case.

No phase is skipped because installation appears successful. No actual patient data is introduced by convenience or demo defaults.

## 7. Integration commercial rules

Every interface needs an agreed interface sheet:
- owner / vendor / contact;
- protocol and version (HL7 v2, FHIR version/IG, DICOM/DICOMweb, file exchange, API);
- environment and endpoint;
- network direction / firewall / TLS and authentication;
- source-of-truth field matrix;
- mapping / terminology / code versions;
- identity and correlation rules;
- retry, idempotency, ordering, reconciliation and error ownership;
- permitted data flow, retention and support;
- partner acceptance evidence and change notice.

Capability discovery is not integration acceptance. A FHIR CapabilityStatement describes technical capabilities, but it does not prove that mappings, profiles, workflows, authorization or partner semantics are correct.

## 8. Support model

Classify support incidents by impact:
- **S1 critical:** complete outage or credible risk to patient safety / data integrity. Immediate triage under a specifically contracted service schedule; stop affected operations or revert to approved downtime workflow.
- **S2 high:** major workflow unavailable, multiple services affected, no safe workaround.
- **S3 normal:** partial degradation with workaround.
- **S4 request:** question, training or non-urgent configuration request.

Contractual response and restoration objectives must be explicitly negotiated, staffed, measured and reported. Do not publish numerical SLA promises without 24/7 coverage, escalation, spare capacity and tested recovery behind them.

Every incident records: tenant/installation, software/config version, start/detection, impact, severity, reporter, timeline, actions, data-integrity check, workaround, resolution, root cause, corrective action, notification assessment and closure approver. Logs must not copy patient identifiers or clinical content into the support system.

## 9. Renewal and customer success

Quarterly business review (or institution-agreed period):
- workflow adoption by authorized role / department;
- completion and handoff reliability;
- time, delay and rework against the baseline;
- data freshness and source reconciliation;
- integration reliability and queue age;
- critical/high incidents and recurring defects;
- training, support load and user feedback;
- backup/restore and security actions;
- realized value, operating cost, new requests and renewal risks.

Do not claim a causal outcome from before/after metrics without appropriate design and uncertainty disclosure. Customer success cannot weaken clinical, privacy, security or audit controls to increase usage.

## 10. Bid / no-bid criteria

No-bid or pause if:
- no lawful procurement route or request to bypass public controls;
- request for facilitation payments, gifts or privileged bid information;
- no accountable institutional sponsor or acceptance owner;
- access to sensitive data without documented authority/purpose;
- request to disable audit, identity, RLS, backup or encryption controls;
- impossible scope with fixed price and uncontrolled interface dependencies;
- request for clinical or diagnostic claims without evidence / regulatory assessment;
- customer requires unrestricted source fork or perpetual unpaid custom maintenance;
- no feasible exit, data return or operational support plan.

## 11. Standard customer handover pack

- approved statement of work and scope;
- installed release version, image digest, SBOM and signature verification;
- institution profile ID/version/checksum and approvals;
- topology and interface inventory;
- access / role / service principal matrix;
- security, privacy and data-flow records;
- migration and configuration audit;
- test, validation and user-acceptance evidence;
- backup/restore and export results;
- downtime and continuity procedures;
- operator/admin training;
- open defects, residual risks and compensating controls;
- support contacts, service schedule and escalation;
- renewal/change/exit arrangements.
