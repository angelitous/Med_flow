# MEDFLOW — Non-Clinical Enterprise Service Playbooks

**Status:** proposed operating architecture. Financial, employment, legal and public-procurement workflows require institution-specific policy and authority.

## 1. Direction, governance and executive management

**Processes:** strategic planning, annual operating plan, budget approval, service portfolio review, executive committee, risk review, quality review, resource allocation, institutional change and crisis governance.

**Automation**
- Strategy/objective/initiative registry linked to owners, milestones, dependencies and evidence.
- Committee agendas, quorum checks, document pack, resolution, voting/declaration where applicable, minutes and action closure.
- Executive dashboard fed by versioned service metrics with data-quality and freshness.
- Policy/obligation register, review cycle, expiry and acknowledgement.
- Change control: proposal → impact assessment → reviewers → approval → effective date → implementation evidence → post-implementation review.

**Human gates:** executive decisions, delegation, policy approval, public-sector commitments, disciplinary/legal outcomes and changes to clinical governance.

## 2. Human resources, workforce and credentialing

### Employee lifecycle
Requisition → authorization → recruitment → background/credential validation → contract/onboarding → role assignment → training → shift/attendance/leave → performance/competency review → transfer/termination → access revocation and asset return.

### Workforce operational control
- Staff identity/profile reference from trusted HR source.
- Professional license/credential/privilege reference with issuer, validation date, status, scope and expiry.
- Assignment, shift, location, supervisor, on-call and facility coverage.
- Actual attendance and substitution history.
- Competency/training and mandatory renewal.
- Workload, vacancies, leave and staffing risk indicators.

### Automation
- Onboarding/offboarding workflows and IT access requests.
- Credential expiry reminders and suspension proposal/controlled enforcement per policy.
- Shift conflict and coverage-gap detection.
- Roster proposals based on constraints (skills, facility, hours, rules) and historical coverage.
- Attendance exception/reconciliation and payroll input draft.
- Training assignment, renewal and evidence capture.

### Human gates
- Hiring, firing, contract terms, professional credential validation, privilege decisions, final roster approvals, overtime exceptions, payroll release and employee relations decisions.
- Workforce optimization must not silently infer that a staff member is clinically competent or physically present based on a calendar assignment.

## 3. Finance, accounting and cost management

### Process
Budget baseline → cost centre/capital project → commitment authorization → requisition/purchase order → goods/service receipt → invoice/claim → match/reconcile → approval → payment → general ledger close → financial and management reporting.

### Automation
- Ledger integrations and transaction classification candidate.
- Purchase order/receipt/invoice three-way matching where policy supports it.
- Budget availability, variance and forecast alerts.
- Duplicate invoice detection, missing tax/contract data and payment exception queues.
- Service costing using versioned allocation methodology and traceable input data.
- Period-close tasks, reconciliations, approval routing and evidence export.

### Human gates
- Accounting policy interpretation, financial statement approval, budget reallocations, procurement commitment, invoice exceptions, payment release, write-off and financial certification.

Never have AI approve, release or transfer funds. No automated action may create a binding financial commitment outside approved delegation and limits.

## 4. Procurement and supplier management

### End-to-end
Need signal → stock/asset check → requisition → budget check → sourcing/market research → quotations/tender → conflict declaration → evaluation → award approval → contract/PO → delivery → inspection/receipt → invoice match → supplier performance → renewal/close.

### Automation
- Reorder proposals from consumption, par levels, lead time and safety stock approved by inventory manager.
- Quote normalization and anomaly detection.
- Tender timeline, document completeness and compliance evidence.
- Supplier contract obligations and expiry reminders.
- Delivery tracking, discrepancy and back-order management.
- Lot/serial/UDI/expiry capture and recall quarantine.
- Supplier scorecard based on lead time, quality, cost and service.

### Human gates
- Selection/award, conflict-of-interest review, bid evaluation, negotiation, approval of changes, acceptance of non-conforming goods and contract close. Public-sector procurement needs rules and transparency validated for the specific institution and jurisdiction.

## 5. Warehouse, stores and supply chain

**Inventory lifecycle:** catalogue → supplier/contract source → requisition → purchase → receiving → inspection → lot/serial/expiry → bin/location → issue/reservation → consumption/return → count/adjustment → recall/quarantine → disposal.

**Automation**
- Barcode/UDI and location scan.
- FEFO proposals and expiry horizon alerts.
- Cycle count assignment and discrepancy flags.
- Min/max and demand forecast candidate; service-specific consumption trends.
- Critical-stock alert with approved alternative sourcing.
- Chain-of-custody for controlled/temperature-sensitive stock.
- Automatic reservation proposal for approved orders; final issue follows segregation and policy.

**Human gates:** stock adjustments, substitutes, controlled/high-risk issue, recall disposition, write-offs and shortage prioritization.

## 6. Facilities, biomedical engineering and asset management

### Asset lifecycle
Acquire → register → commission/accept → assign location/owner → schedule maintenance/calibration → operate → report fault → triage risk → work order → repair/verification → return to service → retire/dispose.

### Automation
- Asset register and barcode/serial/UDI.
- Preventive maintenance schedules derived from manufacturer/institution-approved plans.
- Fault intake from QR/scanner, service desk or validated device integration.
- Risk/severity queue; equipment downtime state visible to affected care services.
- Parts inventory and vendor service dispatch.
- Calibration/inspection due alerts and blocked-state logic when policy requires.
- Evidence, technician, test result and return-to-service authorization.
- Facility utility alarms for power, medical gas, water, HVAC, temperature and pressure from validated telemetry.

### Human gates
- Technical diagnosis, safety isolation, calibration, repair acceptance and return-to-service approval by qualified personnel. No algorithm may mark critical clinical equipment safe to use solely because the ticket was closed.

## 7. Cleaning, linen, food, transport and environmental operations

### Cleaning and disinfection
- Build area-risk and surface-specific cleaning plans from approved infection-control policy.
- Generate per-shift tasks by room/area, occupancy/discharge and isolation status.
- Record agent/product/batch, dilution where required, operator, time, surface/area and exceptions.
- Supervisor inspection, re-clean and UVEH risk escalation.
- Replenish supplies and track product expiry.

### Linen/laundry
- Segregate clean/soiled streams.
- Track bag/route, pickup, processing batch, delivery and stock.
- Record validated disinfection/processing and failed load handling.
- Coordinate isolation-specific processes using current policy.

### Food and dietetics
- Receive approved diet orders from clinical/nutrition domain.
- Validate patient, allergens and restrictions against current record.
- Generate menu/production/meal tickets and track delivery.
- Reconcile missed meals, intake if prescribed and formula/enteral feed batches.
- Clinical diet prescription remains with authorized clinicians/dietitians.

### Transport and ambulance
- Structured request with patient, origin/destination, urgency, escort/equipment requirements and authorization.
- Route/vehicle/porter allocation proposal and acceptance.
- Pickup, destination arrival, patient handoff and trip completion.
- Maintenance/readiness, fuel, inspection and incident workflow.
- Clinical transport suitability and escort level determined by qualified staff; software only enforces approved constraints and dispatches.

### Waste/RPBI
- Container/segregation reference, generation point, pickup, storage, transporter and final receipt.
- Manifest and vendor documentation, route and exception.
- Staff certify classification and custody actions; system records the traceability.

## 8. Security, protection civil and emergency management

- Physical access event and visitor/contractor authorization linked to approved policy.
- Incident reporting, alarm/notification, team tasking, evacuation/assembly checklist and closure.
- Emergency drill plan, participants, observations and corrective actions.
- Security event links to restricted evidence store, not general patient dashboards.
- Fire/gas/power/environmental alarms route to appropriate responders and escalation.
- Human authority controls emergency command and return-to-normal decisions.

## 9. Legal, records, transparency and institutional obligations

- Obligation registry with jurisdiction, source instrument, provision, effective dates, owner, deadline, evidence, submission channel and review status.
- Legal case chronology, document custody, privilege/restricted access, deadlines, external counsel and approval.
- Records retention/archival/hold/disposition by record class, institution and legal basis.
- Access/rectification/other data-subject requests managed through restricted workflows.
- Transparency/public information requests segregated from clinical operations.
- Contract approval, renewal, amendment and obligation monitoring.

Automation can locate records, assemble evidence, flag deadlines and draft correspondence. Legal interpretation, litigation strategy, privilege determination, official responses and certification remain authorized human decisions.

## 10. Patient experience, social work and accessibility

- Omnichannel service request/complaint with case number, owner, deadline, status and outcome.
- Patient navigation, interpreter and accessibility requests.
- Family update/preferences with consent and role-appropriate disclosure.
- Social work referrals, discharge barriers, community service links and follow-up.
- Spiritual/palliative/bereavement services only when requested/appropriate and with protected access.
- Complaint trends and service recovery dashboards using privacy-minimized data.

Automation should reduce patient effort and duplicate retelling; it must not force a digital-only path or disadvantage people without devices, connectivity, literacy, language proficiency or accessibility support.

## 11. Research, clinical trials, teaching and innovation

### Research lifecycle
Idea → protocol draft → departmental review → ethics/research committee submission → institutional authorization → consent and recruitment → visits/data collection → safety/deviation reporting → amendment/continuing review → closeout → publication/data archive.

### Automation
- Submission and review queue with due dates.
- Protocol/consent version binding and change history.
- Participant visit/task reminders and source-document completeness.
- Adverse event/deviation draft capture and escalation.
- Dataset access request, privacy/ethics authorization, cohort specification and lineage.
- Training/credential expiry and researcher access review.
- Research dashboards and publication/protocol repository.

### Human gates
- Ethics committee decision, consent, eligibility/clinical assessment, principal investigator oversight, safety assessment, data release and publication approval.
- Secondary use of patient data must not inherit treatment access rights.

### Teaching
- Rotation/placement, supervisor, competency/assessment, case log and education content version.
- Schedule and attendance automation; clinical competency assessment remains supervisor-attested.

## 12. IT, cybersecurity, interoperability and platform operations

### Service management
Incident → classify → assign → diagnose → change/problem link → resolution → verification → knowledge base. Track severity, affected services, dependencies, user impact and restoration communication.

### Platform operations
- On-prem asset/configuration inventory, environment, release, secrets reference and deployment evidence.
- Patch/upgrade plan, backup and recovery verification, vulnerability and SBOM tracking.
- Certificate/key expiry and rotation.
- Network/endpoint/system telemetry with restricted access.
- Service and integration health, queue lag, dead letter, retries and partner acknowledgement.
- DR drill and local downtime procedure.

### Interoperability
- Partner endpoint and owner.
- Exact protocol/version/profile.
- Per-data-element source authority and direction.
- Code/value-set mapping and version.
- Authentication, certificate/key custody and least privilege.
- Message schema, idempotency, ordering, retry, dead-letter, replay and reconciliation.
- Downtime and partner acceptance tests.

Do not describe a system as connected because it passed a capability probe or because a FHIR URL responded.

## 13. Enterprise control tower

The institution-wide command centre should show:
- operational census and bed/room/equipment status with freshness;
- service queues, aging, rejected/returned/unaccepted work and SLA exceptions;
- workforce coverage and skill/credential gaps;
- diagnostic turnaround and unacknowledged critical result state;
- medication, blood, supply and high-risk inventory exceptions;
- facilities/biomedical downtime and utility risk;
- quality, patient safety, IAAS/PROA and corrective-action status;
- finance/procurement exceptions and budget commitments;
- integration/worker/backup/security health.

The control tower is a read projection. It must link each number to metric definition, snapshot time, source, owner and authorized drill-down. It never directly mutates domain records.

## 14. Acceptance checklist

Every non-clinical service must have an approved owner, catalogue, process model, resource dependencies, data authority, automation profile, exception workflow, audit, metric definitions, retention policy, security role matrix, runbook, manual fallback, recovery/reconciliation path and repeatable test evidence.
