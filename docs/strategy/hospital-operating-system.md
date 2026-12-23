# MEDFLOW — Hospital Operating System Strategy
**Strategic direction:** On-premises Hospital Operating & Intelligence System  
**Primary market:** public healthcare institutions and networks in Mexico  
**Product:** integrated hospital workflows over a shared core  
**Automation:** adaptive and policy-bounded  
**Long-term ambition:** governed intelligence for hospitals, health networks and the wider health ecosystem

## 1. Strategic thesis
MEDFLOW is not another standalone EHR, billing package or passive dashboard. It is an institution-controlled hospital operating layer that coordinates patients, clinical teams, departments, resources, workflows, evidence and institutional performance.

A patient journey creates work across admissions, clinical teams, nursing, diagnostics, pharmacy, operating rooms, beds, discharge, billing, supply chain and follow-up. MEDFLOW coordinates those dependencies, makes ownership and state visible, preserves provenance and integrates with incumbent systems.

## 2. Accepted decisions
1. **On-premises deployment:** each institution controls its runtime, production data, keys, backups and operational boundary. Core workflows must not depend on public internet or third-party SaaS control planes.
2. **Integrated initial product:** one shared core and one connected patient journey; activate bounded workflows progressively rather than shipping disconnected modules.
3. **Adaptive automation:** automate low-risk/reversible operations only under explicit policy and identity controls; keep clinical decisions and consequential institutional commitments under authorized human control.
4. **Public commercial priority:** design procurement, deployment, support, data custody, interoperability and multi-facility operation around public institutions first. Private deployments remain supported without product forks.

## 3. What integrated means
The domain map, identity, event contracts, evidence, policy, workflow and integration architecture cover the hospital from the outset. The first release does not enable every module. It proves an end-to-end workflow spanning registration/admission, encounter, patient flow, tasks, capture, documentation review, diagnostics follow-up, discharge barriers and operational command.

## 4. Hospital capability map
### A. Access, identity and patient administration
Referral, appointment, pre-registration, arrival, identity reconciliation, admission, transfer, discharge, patient movement and queue coordination.

### B. Clinical care and continuity
Longitudinal context, medical/nursing documentation, orders/results follow-up, medication reconciliation, handoffs, care plans, patient safety and supervision. Clinical records remain subject to authorized human authorship, review and attestation.

### C. Hospital command center and patient flow
Beds, occupancy, cleaning/turnover, ED queues, boarding, transfer requests, procedure capacity, diagnostics, discharge barriers and bottleneck ownership. Every state displays source and freshness.

### D. Diagnostics and procedures
Laboratory, imaging, pathology, blood bank and procedure requests, scheduling, accession, status, result availability and acknowledgement, integrated through institution-approved adapters.

### E. Medication and pharmacy
Medication workflow status, formulary and stock visibility, dispensing integration, reconciliation and batch/expiry traceability where supported.

### F. Supply chain and procurement
Inventory, par levels, stockouts, expiry, lot/batch, requisitions, quotations, approvals, purchase orders and receiving. Forecasts are planning aids, not autonomous purchasing authority.

### G. Workforce and education
Staff identity, credentials, scope, facility assignment, shifts, coverage, training, supervision and learner workflows. Scheduling is not proof of clinical competence.

### H. Finance and administration
Charges, authorizations, accounts, claims, cost centers, public-sector budget and accountability workflows, reconciled with the institution's accounting source.

### I. Facilities and biomedical engineering
Equipment, maintenance, work orders, downtime, utilities, environmental services and asset availability.

### J. Quality, safety, legal and governance
Incidents, complaints, consent, policy, evidence, audit, retention, legal holds and corrective actions. MEDFLOW records evidence; it does not guarantee legal immunity or automatic compliance.

### K. Intelligence and institutional performance
Capacity, throughput, wait times, length of stay, discharge barriers, staffing, supply and financial utilization. Predictive models follow separate validation and governance gates.

## 5. Shared MEDFLOW Core
Identity and facility hierarchy; patient/encounter references; resource registry; workflow/task/rules engine; evidence/provenance ledger; consent/purpose/retention; integration gateway and source-of-truth registry; operational event stream/outbox; notifications; metrics catalogue and model governance.

## 6. Differentiation
- Cross-department workflow graph from patient event to downstream work.
- Closed-loop ownership: each pending item has owner, due time, state and escalation.
- Source-of-truth attribution and freshness rather than false real-time dashboards.
- Evidence-first clinical, administrative and medico-legal traceability.
- On-premises data custody and resilience within hospital networks.
- Resource-aware patient flow connecting beds, staff, diagnostics, procedures, supplies and discharge.
- Adaptive automation with explicit authority boundaries and audit.

## 7. Public-sector commercial design
The product must ship with institution-controlled installation, procurement-ready technical specifications, bill of materials, implementation plan, training, support and service-level definitions; security and software provenance artifacts; interoperability inventory; data export/exit plan; multi-facility configuration; and transparent total-cost-of-ownership estimates.

Do not assume a single procurement route, legal eligibility, certification or government integration. Validate each opportunity against the specific institution, contracting authority, applicable procurement rules, technical standards and approved data-processing conditions.

## 8. Initial deployment
Select one public hospital/facility and one bounded patient journey. Map current workflows and systems of record, measure baseline, name executive/clinical/operations/IT owners, approve synthetic or authorized pilot data, and configure adapters before write-back. Keep the incumbent HIS/EHR authoritative wherever it currently owns the data.

## 9. Non-goals and safety boundaries
No big-bang replacement; no autonomous diagnosis, prescription, treatment, triage override or clinical signing; no hidden alteration of approved records; no autonomous procurement/finance commitment or consequential resource allocation; no default export of identifiable data; no claims of legal compliance without formal evidence.

## 10. Success measures
Registration-to-bed time; transfer and ED boarding age; bed turnover; discharge order-to-departure; tasks with owner/SLA; diagnostic turnaround and critical-result acknowledgement; duplicate capture; documentation review/amendment rate; integration freshness and reconciliation; downtime recovery; staff adoption; implementation cost and support burden. Do not infer improved clinical outcomes from operational metrics alone.


## 11. Private-market adoption profile (shared core)

Private hospitals are a secondary paid design-partner and validation channel; they do not create a second MEDFLOW product or override the public-sector design center. The initial prospect hypothesis is an independent/regional 25–49 censable-bed hospital with an incumbent HIS/ADT and measurable discharge-to-bed-turnover friction. Qualify the site by actual inpatient activity, system authority, integration access, an executive sponsor, an operations sponsor, IT security review and budget route—not bed count alone.

The first private wedge is read-only discharge-to-bed-turnover coordination: the designated HIS/ADT remains authoritative for discharge and official bed status; MEDFLOW owns only the operational case, task custody, evidence and reconciliation. No clinical discharge decision, competing bed ledger, autonomous write-back or finance transaction is enabled.

- [Private-market entry and product wedge](private-market-entry-and-product-wedge.md)
- [Private-hospital integration profile](../architecture/private-hospital-integration-profile.md)
- [ADR-027 — integration-first private-market operational wedge](../adr/ADR-027-private-market-integration-first-operational-wedge.md)
- [Synthetic bed-turnover simulation](../../simulation/private-market/README.md)

This adoption profile uses the same institution/facility identity, authorization, domain records, workflow/task runtime, evidence, policy, integration registry, outbox/inbox, audit and on-prem release lifecycle. Configure only partner interfaces, field authority, terminology, SLA, retention and commercial bundle per institution. There are no default public/private code forks or cross-institution PHI pools.
