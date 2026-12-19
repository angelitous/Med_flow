# MEDFLOW — Interdisciplinary workforce, care coordination and secure hospital communications

**Status:** target architecture and version-1 contract baseline. This document does not claim that workforce scheduling, live messaging, specialist routing or clinical handoffs are already deployed.
**Architecture parent:** ADR-008 and ADR-011; current development base includes the workflow/task, institutional identity, Capture and on-prem runtime slices.

## 1. Objective

Make every authorized member of the hospital team part of one coordinated patient journey without creating one unrestricted shared chart. MEDFLOW must expose the minimum information needed for each person to perform the task, preserve continuity between shifts and services, and make the owner of every unresolved action explicit.

The design covers residents, medical interns, attending physicians, nurses, nursing supervisors, porters/camilleros, laboratory staff, imaging staff, pharmacists, social work, patient-access staff and operational coordinators. A role is not a job title rendered in the UI: it is a time-bounded institutional assignment combined with verified identity, professional credentials, service/location, encounter context and explicit permissions.

## 2. Separate identity, employment, professional authority and active assignment

Do not overload one role field.

1. **Identity:** the authenticated human or service principal from the institution's IdP. Authentication proves who signed in; it does not by itself prove professional authority.
2. **Workforce record:** institution-owned practitioner identity, employee/student/contractor relationship, status, credential references, training and supervisor links.
3. **Practitioner role:** specialty, profession, organization, service and role-specific function. Map to FHIR Practitioner and PractitionerRole where appropriate.
4. **Operational assignment:** current facility, department, ward, room/zone, shift, on-call status, supervisor, effective interval and permitted duties.
5. **Authorization grant:** server-issued permission for a purpose, resource scope and operation. This is separate from the workforce label and is enforced for every query, command, attachment, notification, search and export.

A shift ending, credential expiring, transfer to another ward or suspension must revoke or narrow the relevant operational grants. Browser-supplied role codes, floor labels, patient IDs and headers never create authority. Emergency break-glass is a separately authorized, time-limited, reasoned and retrospectively reviewed workflow.

## 3. Role workspaces and least-privilege data

| Role workspace | Primary responsibilities | Permitted information model | Explicit restrictions |
|---|---|---|---|
| Medical intern | Supervised data collection, histories, exam drafts, assigned tasks, learning/supervision | Assigned patient/encounter context, source evidence, draft forms, supervisor and due tasks | Cannot sign or approve beyond institution-granted authority; cannot independently close a clinical handoff or alter another professional's record |
| Resident | Patient assessment, progress-note drafts, orders/recommendations where locally authorized, consults, handoffs and follow-up | Assigned service/patient panels, active problems, results, notes, orders and pending tasks scoped by relationship | Scope derives from current rotation/credential/assignment; senior review and co-signing are configurable and auditable |
| Attending physician | Clinical accountability, supervision, review, signing, orders and escalation | Authorized care-team encounters, longitudinal clinical context, pending results, drafts, review queues and team workload | Signing requires verified identity, current credential/privilege, purpose, fresh version and explicit attestation |
| Nurse | Nursing assessment, observations/vitals, care plan execution, medication administration documentation, safety checks and shift handoff | Nursing flowsheets, observations, orders relevant to execution, allergies/precautions, task list and care-team updates | Does not inherit medical prescribing or diagnostic interpretation authority; changes remain within nursing scope and local policy |
| Nursing supervisor | Assignment, staffing escalation, safety/quality oversight and handoff supervision | Unit-level operational projections and necessary patient safety context | Operational overview is not blanket access to all clinical documents |
| Porter / camillero | Accept and execute patient transport, report pickup/arrival, communicate operational blockers | Transport task, opaque patient reference, destination/origin, identity-confirmation instruction, mobility/escort/precaution flags required for the transfer | No unrestricted history, diagnosis, lab results, medication list or clinical notes; temporary task-bound access expires at completion/cancellation |
| Laboratory professional | Specimen acceptance, processing, technical/clinical verification and critical-result communication | ServiceRequest/accession, specimen identity, relevant patient identifiers, requested tests, result worklist and source evidence | LIS remains authoritative for laboratory accession, processing and verified result |
| Imaging professional | Scheduling, acquisition, modality worklist, image transfer, report worklist and safety checks | Imaging request, modality/priority, relevant clinical indication, patient identity, location and study status | PACS/RIS remain authoritative for image objects and imaging workflow/report, unless a specific interface contract says otherwise |
| Pharmacist | Medication reconciliation, order review, dispensing and medication safety | Medication history, orders, allergies, formulary, interaction checks, dispense/administration events | A request, recommendation, dispense and administration are separate state transitions |
| Patient access / records | Identity reconciliation, admission and record administration | Minimum demographic/administrative data, identity evidence and encounter administration | No automatic access to all clinical note content |

A role workspace is a presentation and task boundary, not the enforcement boundary. All restrictions are enforced server-side and at object-storage dereference. The system must deny access when relationship, purpose, location, assignment or policy cannot be resolved.

## 4. Shared patient context without a shared unrestricted chart

Provide a common patient/encounter header with opaque references, identity status, encounter status, current location, responsible service/team, critical verified alerts, source freshness and open tasks. The content beneath that header is assembled from permission-filtered domain read models.

The read model must expose for every fact: source system/domain, source record reference, source version, effective time, observed/recorded time, freshness state, review state, author/actor and evidence link. Conflicting sources remain visibly conflicting until the source-of-truth policy or an authorized reviewer resolves them. A dashboard is a projection; it never writes a competing truth.

Data states must distinguish at least: verified, provisional, pending review, stale, disputed, corrected, entered-in-error, unknown, not asked, not applicable, patient declined and unable to obtain. Missing data must never be interpreted as a negative finding.

## 5. Team directory, floor presence and specialist discovery

Build an institution-managed directory from Organization, HealthcareService, Location, Practitioner and PractitionerRole concepts. Maintain operational extension data for shift, current service assignment, on-call coverage, availability window, escalation route and contact endpoint. The IHE mCSD profile is a strong baseline for discovering providers, services, organizations and locations; use the implementation guide version and FHIR version required by the actual partner.

Directory search should support:
- specialty or service;
- hospital, building, floor, ward, room or zone;
- current/on-call availability and coverage window;
- named practitioner, team or responsible service;
- language/competency where institutionally maintained;
- escalation order and backup coverage.

Do not infer live physical location from GPS or Wi-Fi presence unless the institution has approved that collection and its accuracy, privacy and safety implications. A user's declared assignment and roster status are not proof that they are physically beside the patient. Show last-updated time and status provenance.

## 6. Distinguish four different coordination primitives

These concepts must not collapse into a generic chat message.

### 6.1 Secure internal message

A communication for team coordination. It has a sender, a recipient (person, role inbox or service), purpose, classification, encrypted body, optional patient/encounter context, delivery state, acknowledgement requirement, expiration and correlation ID.

Messages are not the legal record of an order, result verification, prescription, clinical sign-off or transfer of care. Consequential messages should deep-link to the authoritative Task, ServiceRequest, DiagnosticReport or clinical-document review action.

### 6.2 Specialist consultation request

A structured request for another service or practitioner to evaluate a patient. It includes patient/encounter, requested service/specialty or practitioner, urgency, explicit clinical question, reason, relevant source-linked context, due time, requester identity (server-derived), acknowledgement and response. The routing engine resolves the current on-call directory and backup route; it must not guess a recipient from free text.

A consultation lifecycle is: draft -> submitted -> routed -> acknowledged -> accepted/declined -> in progress -> responded -> closed. Decline requires a reason and reroute policy. An urgent consultation has an institution-defined acknowledgement SLA and escalation chain. A message that is merely delivered is not the same as a consultation accepted.

### 6.3 Clinical handoff / transfer of responsibility

This is an explicit, structured transition of clinical responsibility, not just assignment of a task. The payload should support SBAR (Situation, Background, Assessment, Recommendation), outstanding tasks/results, medication-related pending work, relevant devices/lines/drains, precautions, escalation triggers and the next responsible team.

The sender remains responsible until the receiving authorized professional explicitly accepts the handoff, unless an institutionally approved emergency policy defines a separate process. Preserve both actors, timestamps, source version, receiver acceptance, unresolved items and later amendments. The current workflow handoff PR only transfers custody of an operational task after acceptance; it is not yet a clinical SBAR handoff or transfer-of-care attestation.

### 6.4 Operational task

A concrete action with owner, role, due time, status, priority, dependencies, evidence and SLA. For example, collect a specimen, bring a patient to imaging, verify a critical result acknowledgement or complete discharge education. A task is not proof that the clinical action occurred; completion must reference the evidence and required actor attestation.

## 7. Hospital messaging and alert safety

Use an on-premises, hospital-controlled communication service on the institution's network. It may use a local persistent connection (for example, WebSocket) for active browser clients and a durable inbox/outbox for offline users, but technology selection follows a measured concurrency and resilience test. It is not a public chat SaaS dependency.

Required controls:
- OIDC session and server-resolved authorization for every read/write;
- tenant/facility/service/purpose scoping, with object-level checks for patient and encounter links;
- end-to-end transport protection inside the hospital network, TLS/mTLS between services and encryption at rest for persisted message bodies;
- no clinical text, diagnosis, patient name or MRN in push, email, SMS or operating-system notification previews;
- no PHI in URLs, telemetry, logs, broker headers, dead-letter metadata or analytics dimensions;
- sender/recipient identity, message version, send/delivery/read/ack timestamps and audit trail;
- deduplication, idempotency, expiry, rate limits, abuse reporting, attachment quarantine and malware scanning;
- delivery/read acknowledgement distinct from clinical acceptance;
- high/critical alerts require explicit acknowledgement; timeout creates a durable escalation task to the next approved recipient, not silent re-delivery forever;
- a downtime procedure and visible stale/unavailable state; no claim that a message reached a person merely because a server accepted it.

Do not use messaging for emergency-code systems or replace existing hospital alarms until the institution's safety, availability and medical-device risk assessment demonstrates equivalent performance and formal acceptance.

## 8. Porter / patient transport workflow

Transport is a first-class operational workflow, integrated with ADT and location/bed management.

1. An authorized role creates a transport request against an active encounter and exact origin/destination Location references.
2. The policy checks patient identity state, destination readiness, isolation precautions, equipment/escort requirements and any institution-approved contraindication.
3. A transport dispatcher assigns an eligible on-duty porter or queue.
4. The porter sees only the minimum task details required to identify and move the correct patient safely.
5. The porter accepts, arrives at origin, confirms patient identity using the institutional protocol, marks pickup, in-transit and arrival, then confirms transfer to the receiving location/role.
6. The receiver acknowledges receipt where required. Any cancellation, destination change, patient mismatch, missing equipment or safety concern returns the task to an exception queue.
7. Each state transition stores actor, time, location reference, reason, task version and correlation ID.

Transport flags may include mobility support, stretcher/wheelchair, isolation/PPE requirement, fall-risk precautions, oxygen/monitoring support and escort requirement. Each flag needs a controlled vocabulary and a policy owner. Free text is not a substitute for critical precautions. The transport request must not expose diagnosis or the complete record.

## 9. Cross-role patient journey

A typical journey uses explicit domain events and tasks:

- Admission creates an encounter and an assigned ward/bed.
- Nursing performs initial assessment and captures observations; each observation is a typed, source-attributed candidate until accepted under nursing policy.
- The resident reviews the assigned patient, writes a draft note and places an authorized test request.
- The LIS receives the order through its approved adapter, manages accession/specimen processing and sends results. A critical result creates an acknowledgement workflow to the responsible care team.
- A physician requests imaging. RIS schedules, modality worklist supplies acquisition context, PACS stores the DICOM study, and the report/result is returned by reference with status and provenance.
- An attending or resident requests another specialty via the on-call directory. Acknowledgement and consultation response become traceable workflow events.
- A porter receives a least-privilege transport task to move the patient to imaging or a procedure.
- The nurse and physician update their own domain records; MEDFLOW coordinates the timeline and open tasks without writing directly into another domain's tables.
- Shift change creates a structured clinical handoff; operational tasks remain assigned until accepted and unresolved results remain visible.
- Discharge closes only when the required clinical, administrative, medication and operational criteria are satisfied by authorized actors.

Every event is idempotent and traceable by event ID, aggregate version, correlation ID and causation ID. The same event may be delivered more than once; consumers must make repeated delivery harmless.

## 10. Authorization matrix and sensitive actions

Authorization is contextual, not role-name-only:

- authenticated subject and current session;
- tenant, facility and active service/department;
- current shift/assignment and valid credential/privilege;
- treatment/care relationship or explicit approved purpose;
- resource type, patient/encounter linkage and sensitivity classification;
- operation (read, draft, review, sign, assign, export, administer, transport);
- institution policy, data freshness and emergency exception state.

Clinical signing, identity adjudication, result verification, medication prescribing/administration, handoff acceptance and high-impact bed/resource changes require separate grants and explicit commands. AI cannot grant permissions or act as a clinician.

## 11. Non-functional requirements and acceptance evidence

Initial targets must be measured with the target hospital and cannot be invented as universal numbers. Establish a service-level objective per path for:
- inbox availability and durable message acceptance;
- notification-to-acknowledgement and consultation routing latency;
- handoff completion and unresolved-task rate;
- transport request-to-pickup and pickup-to-arrival;
- stale directory/roster and stale clinical-data visibility;
- cross-facility denial and object-level authorization;
- event lag, retry age, dead-letter count and replay correctness;
- performance under peak shift change and emergency conditions.

Acceptance requires synthetic integration tests, threat modelling, concurrency and outage tests, accessibility/human-factors testing with each role, audit review, failure/recovery drills and an institution-approved pilot. Before production, verify legal basis, privacy notices, retention, records requirements, IdP configuration and clinical governance.

## 12. External standards and implementation references

- HL7 FHIR: Practitioner, PractitionerRole, Organization, HealthcareService, Location, CareTeam, Task, Communication, CommunicationRequest, ServiceRequest, Observation, DiagnosticReport, Provenance and AuditEvent. Pin the version/profile for each partner; do not assume every system supports the same FHIR release.
- IHE Mobile Care Services Discovery (mCSD): service, provider, organization and location discovery; published profiles have explicit FHIR version dependencies.
- IHE PaLM Laboratory Testing Workflow (LTW): continuity of patient/order/specimen identity and lab-result reporting.
- IHE Radiology Scheduled Workflow: order/registration context, modality workflow and PACS integration.
- DICOM and DICOMweb: imaging objects and query/retrieve/store web services; DICOMweb does not replace application authorization, consent, auditing or network controls.
- NIST SP 800-207: do not trust a user or device merely because it is inside the hospital LAN; validate identity and authorization per resource.

Primary references are recorded in docs/research/workforce-interop-voice-evidence.md. These are engineering references, not a legal opinion or institutional conformance claim.
