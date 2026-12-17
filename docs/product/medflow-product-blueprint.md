# MEDFLOW — Product & Business Blueprint
**Status:** Foundational product decision, version 2.0  
**Deployment:** On-premises  
**Commercial priority:** Public healthcare institutions in Mexico  
**Initial product:** Integrated hospital operating workflow  
**Automation:** Adaptive and policy-bounded  
**Long-term ambition:** Healthcare Intelligence Infrastructure

## 1. Product thesis
MEDFLOW is an institution-controlled hospital operations and intelligence platform. It connects administrative workflows, clinical documentation, patient-safety processes, institutional governance and population/research analytics through a governed data and event foundation.

MEDFLOW is not positioned as a replacement EHR on day one, a generic chatbot, or an autonomous clinician. It coexists with institutional systems, reduces duplicate capture, improves traceability and makes authorized information usable across operational and analytical workflows.

### Outcomes
- Reduce time spent capturing, transcribing, routing and searching information.
- Reduce duplicated data entry and unowned administrative/clinical tasks.
- Improve completeness, provenance, correction traceability and handoffs.
- Provide operational census and capacity visibility from authoritative events.
- Enable governed, reproducible clinical and population analysis.
- Keep production data, keys, backups and runtime under institutional control.

## 2. Initial integrated wedge
The first pilot combines three tightly scoped capabilities:
1. **Operations:** admission/registration workflow, configurable administrative requests, task inbox, bed/encounter census and pending-work tracking.
2. **Clinical documentation:** capture draft notes from structured input, text, voice transcription or uploaded documents; extract candidate facts with provenance; require human review before approval.
3. **Governance & safety:** evidence ledger, versioned documents, role attribution, consent status, configurable pathway hooks, audit trail and exception queues.

Run in parallel with the institution's system of record initially. No autonomous write-back to an EHR, diagnosis, prescription, clinical signature, or change to treatment. The pilot uses synthetic or institution-authorized data until security, privacy, clinical and institutional approvals exist.

### Initial pilot workflow
A patient/encounter is registered in the institution's approved workflow -> identity and consent status are checked -> authorized staff capture admission information -> census and operational tasks update from the same validated event -> clinical note is prepared as a draft with source references -> responsible clinician reviews and approves -> pending items and handoffs are assigned -> changes and decisions remain traceable.

## 3. Product portfolio and bounded contexts
| Context | Responsibility | Primary capabilities |
|---|---|---|
| Identity & Access | Users, organizations, roles, sessions, service identities | RBAC/ABAC, MFA/federation integration, facility membership |
| Organization & Facility | Institutional structure | Organization, facility, service, unit, bed, operating calendar |
| Patient & Encounter | Patient identity and care episodes | Matching, merge review, admission, transfer, discharge |
| Capture & Intake | Multimodal intake | Forms, QR, text, document ingestion, audio transcription |
| Clinical Documentation | Clinical records and notes | Drafts, structured facts, review, approval, amendment |
| Patient Safety & Pathways | Safety checks and care-stage workflow | Hooks, pathway versions, escalations, handoffs |
| Administrative Workflow | Non-clinical processes | Requests, authorizations, deadlines, queues, templates |
| Evidence & Audit | Accountability and provenance | Append-only events, source hashes, revisions, audit export |
| Census & Operations | Current operational state | Occupancy, capacity, admission/discharge/transfer, waiting |
| Governance & Compliance | Policies and data lifecycle | Consent, purpose, retention, access review, policy versioning |
| Interoperability | External system exchange | FHIR/HL7 adapters, terminology mapping, import/export |
| Analytics & Population Health | Governed aggregate insights | Metrics, cohorts, surveillance, quality indicators |
| Research Workspace | Approved research use | Protocols, cohort definitions, dataset lineage, reproducibility |
| Finance & Resources (later) | Institutional resource visibility | Cost centers, supplies, utilization, budgets |
| Education & Workforce (later) | Training and accountability | Supervision, competencies, workforce workflows |

Each context owns its rules and data contracts. Cross-context coordination uses explicit commands/events, not direct table coupling.

## 4. Users and buyers
Primary buyers and sponsors: public hospital/network leadership, medical direction, nursing leadership, operations, medical records, quality/safety, IT/security and finance. Users include clinicians, nurses, admissions staff, medical-records personnel, administrators, quality/safety officers, legal/governance staff, researchers and institution administrators. Access is purpose- and role-specific.

Private hospitals, clinics and outpatient groups remain a supported secondary market. Universities and research centers are supported only under separately authorized research governance.

## 5. Business model
### Revenue streams
1. Institutional on-premises software license with defined scope, capacity and term.
2. Implementation, installation, workflow configuration and migration services.
3. Interoperability/integration projects with recurring connector maintenance.
4. Annual maintenance, security updates and version support.
5. Enterprise support and service-level commitments.
6. Governed analytics/research workspace licensing where separately authorized.

### Packaging hypothesis
- **Operations Core:** patient flow, intake, administrative workflows and task management.
- **Integrated Hospital:** Operations Core plus clinical documentation and patient-safety pathways.
- **Governance Enterprise:** evidence, audit, policy management and advanced controls.
- **Intelligence:** governed analytics, population health, research workspace and API access.

Pricing must be validated with public-sector buyer interviews, procurement requirements and pilots. Model total cost of ownership explicitly: license, installation, hardware/infrastructure, integrations, training, support, maintenance and upgrades. Do not assume a cloud subscription or usage-based PHI pricing. Avoid revenue models based on selling identifiable patient data or secondary use without valid legal basis and authorization.

### Go-to-market
Start with one public institution and one measurable workflow cluster. Sell a bounded pilot with baseline measurement, implementation scope, data-processing and security conditions, named clinical/operational sponsor, procurement route and exit/export plan. Expand from facility workflows to network operations only after trust, integrations, support and governance are proven. Private-sector opportunities can be pursued as secondary validation without changing product priorities.

### Value metrics
- Median staff minutes per admission and per document.
- Duplicate-entry rate.
- Time from event to census update.
- Percentage of tasks with an accountable owner and due date.
- Documentation completeness by locally approved checklist.
- Correction and reconciliation rates.
- Handoff/pending-item closure rate.
- System availability and integration error rate.
- User adoption and weekly active operational users.
Metrics are descriptive, risk-adjusted where needed, and never treated as clinical outcome evidence without a suitable study design.

## 6. Differentiation
- One capture pipeline feeding authorized operational workflows without uncontrolled reuse.
- Evidence and provenance built into the data model, not bolted on as logs.
- Operational census tied to auditable events.
- Clear separation of raw source, candidate extraction, reviewed facts and approved records.
- Institution-controlled deployment and data custody.
- A path from workflow automation to governed intelligence without pooling identifiable data by default.
- Adaptive automation with explicit authority boundaries and audit.

## 7. Explicit non-goals for initial release
- Replacing every hospital information system.
- Autonomous diagnosis, triage, prescribing or treatment recommendation.
- Automatic clinical signing or silent modification of approved records.
- Legal advice, guaranteed compliance or guaranteed prevention of liability.
- Cross-institution identifiable patient data lake.
- Model training on customer data by default.
- Predictive risk scores used for care decisions without validation, oversight and regulatory assessment.
- Mandatory public cloud runtime or external model API for core workflows.

## 8. Product success definition
The first release is successful when a public-hospital pilot can execute the defined workflow end-to-end in an on-premises controlled environment, with facility/role isolation, human review, provenance, correction history, reliable census derivation, measurable workflow improvement, tested backup/restore and a tested export/rollback path. A polished dashboard alone is not acceptance.
