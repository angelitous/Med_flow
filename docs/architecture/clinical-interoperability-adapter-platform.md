# MEDFLOW — Clinical interoperability and partner-adapter platform

**Status:** target architecture, domain authority register and integration acceptance model. No live hospital connector is claimed by this document.
**Decision basis:** preserve the on-prem modular monolith and Ports-and-Adapters boundary already accepted by ADR-008 / ADR-011. Partner adapters are replaceable infrastructure components, not owners of clinical truth.

## 1. Design objective

Connect a hospital that already operates an HIS/EHR, LIS, RIS/PACS, pharmacy, HR, identity provider, medical devices and government reporting services. MEDFLOW must integrate around those systems rather than require a big-bang replacement. The platform presents a coherent patient and operations journey while every external system remains authoritative for the records it creates and validates.

The target is an integration gateway inside the institutional trust boundary, initially packaged as a modular-monolith domain with independently supervised adapter workers when isolation or throughput requires it. Do not add a message broker, API gateway product, database per department, Kubernetes or a fleet of microservices until measured reliability, volume, team or deployment evidence justifies that added operational burden.

## 2. Logical architecture

1. **Partner registry:** institution-approved partner identity, base URL/network endpoint, interface type, supported standard version, profile/implementation guide, certificate identity, source authority, allowed direction, data classification, timeout, rate limit and owner.
2. **Connection and trust layer:** allowlisted routes, DNS policy, egress controls, mTLS where supported, mutual peer validation, certificate expiry, secret retrieval from the institutional key/secrets service and bounded connection pools. No adapter accepts arbitrary user-supplied endpoint URLs.
3. **Protocol adapters:** HL7 v2 over MLLP, FHIR REST, DICOM DIMSE and DICOMweb, institution-approved document exchange and managed file-transfer adapters for legacy systems. Each adapter implements one explicit contract and a versioned partner profile.
4. **Canonical mapping layer:** validates input, maps partner vocabularies to approved MEDFLOW references, preserves source codes and units, records mapping version, and rejects unknown/ambiguous mappings instead of guessing.
5. **Durable exchange layer:** transactional outbox and idempotent inbox; bounded delivery leases, retries, exponential backoff, dead-letter/quarantine, replay tooling and reconciliation. Delivery is at-least-once unless a partner proves otherwise; consumer effects must be idempotent.
6. **Domain command boundary:** verified external input calls a typed application command in the owning domain. It must not write another bounded context's tables or directly patch a clinical record.
7. **Read projections and reconciliation:** patient timeline, clinical worklist, diagnostics status, operational command center and exception queue. Projections are rebuildable and never become competing systems of record.

## 3. Source-of-truth registry

Every mapped field and resource needs a declared authority, allowed direction, freshness policy, correction policy and owner.

| Information / resource | Proposed authority | MEDFLOW responsibility | Conflict rule |
|---|---|---|---|
| Institutional user identity and professional credential | Hospital IdP, HR/credentialing source and professional authority process | Bind verified subject to workforce record and current assignment | No role claim or directory entry substitutes for identity/credential verification |
| Patient identity / enterprise identifier | Institution master patient index or designated HIS; MEDFLOW identity adjudication only within approved scope | Opaque internal reference, source crosswalk, unresolved/conflict workflow | Never merge or auto-link ambiguous matches; preserve source identifiers and reviewer decision |
| Encounter/admission/discharge/transfer | Designated HIS/ADT; MEDFLOW may own workflow commands only where the institution explicitly assigns ownership | Orchestration, task linkage and operational projection | Resolve system-of-record first; do not let two systems independently own ADT transitions |
| Bed/location/transport | Designated bed-management/ADT source or MEDFLOW if the institution accepts its bed ledger as authority | Allocate/coordinate transport and publish changes by contract | One writer per assignment; version checks and destination acceptance |
| Laboratory order, accession, specimen, result and report | LIS for accession/specimen processing and verified result; ordering system for order intent | Create/route request and present result by reference, status and provenance | Never overwrite a verified LIS result from a MEDFLOW note or AI extraction |
| Imaging request and appointment | Ordering EHR / RIS according to local authority | Route request, coordinate task and status | Keep the order identifier and external status lineage |
| Imaging study objects | PACS/VNA or modality archive | Store authorized references and render via approved retrieval service | Do not copy DICOM bytes into a generic relational record or claim MEDFLOW owns the study |
| Radiology report | RIS/reporting EHR as locally configured | Present, alert and link the report; create acknowledgement/follow-up tasks | Corrections/amendments are source-controlled and versioned |
| Medication orders and dispense | Authorized prescribing EHR / CPOE and pharmacy system | Coordinate review, dispense/administration follow-up and reconciliation | Distinguish prescribed, verified, dispensed and administered states |
| Workforce roster / on-call coverage | Institutional HR, credentialing, scheduling or approved directory source | Display current eligible routes and cache freshness | Roster staleness is visible; fail closed for privileged actions when current eligibility is unknown |
| Messaging/task/handoff | MEDFLOW only if explicitly adopted by institution as communication and workflow authority | Own message delivery, task custody, acknowledgement and operational handoff records | Clinical order/result remains with clinical source; message body never substitutes for a signed record |

This register must be made partner-specific before live data use. It is not safe to decide a single global source of truth for all hospitals.

## 4. Standards and adapters

### 4.1 FHIR REST

FHIR is the canonical application exchange model when the partner supports it. It is not an instruction to persist every external resource as a second local master. Implement only the resources and profiles needed for the partner's bounded workflow, versioned by contract.

Likely resources:
- Patient, Encounter and RelatedPerson for identity/encounter and authorized contacts;
- Practitioner, PractitionerRole, Organization, HealthcareService and Location for the workforce/service directory;
- CareTeam and Task for work ownership and coordination;
- Communication and CommunicationRequest for messages where the counterpart implements those semantics;
- ServiceRequest for an order/referral/consult intent;
- Specimen, Observation and DiagnosticReport for laboratory and diagnostic outputs;
- ImagingStudy and DocumentReference for imaging/report references;
- Provenance for who/what created, revised, signed or transformed content;
- AuditEvent for access/use and security-relevant activity;
- Consent for permission/consent records where applicable to the chosen profile and policy.

Do not conflate ServiceRequest (the requested service/order) with Task (the work to fulfill it). A result should not be encoded as a chat message. A Communication does not become an order simply because it contains an instruction-like sentence.

FHIR release and profile are partner-specific. IHE mCSD v4.0.0 is based on FHIR R4; another partner may expose R4, R4B or R5. The adapter must publish its CapabilityStatement, supported interactions, profile canonical URLs and terminology versions, and conformance tests. Version translation is explicit; there is no universal automatic lossless R4/R5 conversion.

### 4.2 HL7 v2

Support only the specific message structures, versions, optional segments, code systems, acknowledgement behavior and trigger events agreed with each partner. MLLP is a framing/transport mechanism, not a guarantee that the clinical transaction succeeded.

For every inbound/outbound feed:
- persist a protected raw-message reference and checksum under the institution's retention policy;
- preserve sending/receiving application and facility, message control ID, message version, trigger event and receive time;
- distinguish transport delivery, accept/reject acknowledgement and downstream business processing;
- deduplicate by partner identity and message control ID plus an institution-approved replay policy;
- validate patient, encounter, order, accession, specimen and result relationships before linking;
- quarantine malformed, duplicate-conflict, unknown-terminology and ambiguous-identity messages;
- retain source version and transformation/mapping version;
- provide operator reconciliation and safe replay without creating duplicate orders or results.

HL7 v2 remains common in legacy hospital integration; do not force replacement of a working interface just to use FHIR. Keep a canonical domain command behind the adapter so the clinical domain is not coupled to a vendor's message layout.

### 4.3 Laboratory

Use the IHE PaLM Laboratory Testing Workflow (LTW) profile as a workflow reference for continuity of patient/order/specimen data from clinical ordering through collection, acceptance, processing, validation and reporting. Additional IHE profiles such as Laboratory Analytical Workflow or Point Of Care Testing may be relevant only if the actual lab/device workflow requires them.

Target flow:
1. An authorized clinician creates a ServiceRequest or partner-specific order.
2. The adapter sends the agreed order representation to the LIS and records the remote order identifier plus mapping version.
3. The LIS creates and owns the accession, specimen and processing lifecycle.
4. Collection/receipt/rejection/processing statuses return by source-authoritative events.
5. Result values return as typed Observations with local/standard code, value type, UCUM unit where relevant, reference range, abnormal flag, effective time, status, method and source provenance.
6. The DiagnosticReport references its Observations and represents the verified report status, author/performer and source version.
7. A critical result creates a durable notification/acknowledgement workflow to the responsible team; delivery is not acknowledgement, and acknowledgement is not clinical action.
8. Corrected/amended results update the projection through a new source version; they do not erase the prior version.

Do not convert free-text result comments into coded findings without a reviewed mapping. Preserve original local test code and display alongside a standardized code. Unknown unit, specimen, method or patient matching must produce an exception.

### 4.4 Radiology and imaging

Use IHE Radiology Scheduled Workflow as a reference for registration/order continuity across HIS/RIS, modality and PACS. DICOM remains the authoritative representation of imaging objects. DICOMweb adds web query/retrieve/store operations but it does not supply the application's authorization policy or solve all security requirements.

Target flow:
1. An authorized clinician creates a ServiceRequest and indication.
2. RIS schedules and owns the imaging appointment/worklist state where it is authoritative.
3. DICOM Modality Worklist supplies verified patient/order/study context to the modality.
4. Modality acquisition state and performed procedure details are returned through the agreed workflow interface; use MPPS where supported.
5. DICOM objects are transferred to PACS/VNA; Storage Commitment is used where supported to confirm the receiver's commitment to custody.
6. MEDFLOW stores opaque Study/Series/Instance references, source endpoint, status, source version and retrieval authorization, not an unrestricted copy of all pixels.
7. ImagingStudy and DiagnosticReport references link the study and signed report to the encounter where the partner supports FHIR.
8. Critical findings create a responsible-recipient acknowledgement/follow-up workflow under a radiology-approved policy.

For DICOMweb, implement the required subset of QIDO-RS (query), WADO-RS (retrieve) and STOW-RS (store) per partner. DICOM PS3.15 security profiles and the institution's identity, authorization, certificate, network and audit controls must be reviewed separately. Never expose a PACS endpoint directly to a browser without a protected gateway and short-lived, resource-scoped access.

### 4.5 Staff and service directory

Use FHIR Practitioner, PractitionerRole, Organization, HealthcareService and Location concepts; implement IHE mCSD interactions where a partner offers them. Keep shift/on-call extension data as an institution-owned or explicitly sourced roster, not an ad-hoc UI status. Stale roster data must be visible, and high-risk route selection must fail closed or use an institution-approved backup channel.

### 4.6 Devices and bedside systems

Medical device integration is a distinct safety workstream. Use only vendor-supported and institution-approved interfaces; authenticate device identity, bind data to device/measurement/time/patient association, validate units/ranges/quality and surface unknown association. IEC 80001-1 risk management should be evaluated before, during and after connecting health IT systems to medical devices, with safety, effectiveness and security stakeholders involved. Do not actuate a device or change treatment from an unverified integration event.

## 5. Canonical event contract

All adapter input is first validated against a partner contract, then normalized to a domain command or event. Minimum exchange metadata:
- event ID and event type;
- schema/profile version;
- tenant and facility determined by trusted adapter configuration;
- source system and remote record reference;
- aggregate type, opaque aggregate ID and source version;
- occurred/effective time and received/recorded time;
- actor type/reference when supplied and trustworthy;
- correlation and causation IDs;
- idempotency key or source message control ID;
- data classification and purpose;
- terminology/mapping version;
- protected payload reference and content digest.

Payload bytes containing clinical text or identifiers are encrypted and access-controlled separately. Do not put patient name, MRN, report text, test value or free-text comment into event-routing metadata. Outbox/inbox stores references and minimum metadata; clinical content is resolved through its domain permission boundary.

## 6. Integration state machine and failure handling

Each exchange must model at least:
- discovered / configured / approved;
- connection healthy / degraded / unavailable;
- message received / validated / quarantined;
- mapped / rejected / awaiting identity resolution;
- submitted / transport-acknowledged / application-accepted;
- source-processed / reconciled / completed;
- retry scheduled / dead-lettered / replayed;
- partner configuration expired / certificate near expiry / credential revoked.

Retry is not a substitute for reconciliation. A message can be delivered twice, arrive late or contradict a correction. Persist the remote business ID, correlation chain, payload hash, last successful state and operator disposition. A dead-letter replay requires current authorization, explicit scope and a dry-run preview. Never replay a high-impact command into a different patient or encounter because an external ID has been remapped.

## 7. Partner onboarding and conformance gate

Before a connector can be activated:
1. identify the system owner and source-of-truth register entries;
2. inventory network paths, trust boundary, endpoints, certificates and service identity;
3. obtain partner implementation guide, version, capability statement and sample messages;
4. produce a data dictionary and mapping table including local codes, units, status and terminology version;
5. define identity matching, correction, duplicate, late-message and downtime behavior;
6. sign institution-approved security, privacy, legal and processing documentation;
7. validate with synthetic fixtures, negative cases, replay, duplicates, out-of-order events, invalid patient/order linkage and partner sandbox;
8. execute a parallel/shadow comparison with no write-back to patient records;
9. pass clinical, technical, privacy, security and operations sign-off;
10. enable the narrowest permitted route and monitor error, lag and reconciliation rates.

The capability probe currently in the repository reads only a FHIR metadata endpoint under allowlist/HTTPS protections. Discovery is not proof of data interoperability and does not authorize patient queries or write-back.

## 8. Product and implementation references

These are examples to study, not vendor selections:
- InterSystems IRIS for Health publicly documents HL7 v2, FHIR, IHE, CDA, DICOM, transformations, on-premises deployment and security capabilities. It demonstrates the breadth of functions a mature commercial integration platform may offer; MEDFLOW must make a build-versus-buy assessment after connector requirements and costs are known.
- Orthanc documents a DICOM server and DICOMweb plugin with QIDO-RS, WADO-RS and STOW-RS support. Its feature coverage and AGPL licensing must be assessed before deployment or redistribution.
- IHE PaLM LTW and IHE Radiology Scheduled Workflow provide tested workflow profiles; follow the precise transaction set and actor responsibilities rather than inventing a proprietary "universal" hospital protocol.

Primary references and review dates are catalogued in docs/research/workforce-interop-voice-evidence.md.

## 9. Non-goals and release gates

This platform does not replace the partner MPI, LIS, PACS, RIS or CPOE by assumption. It does not scrape web services, scan networks, guess credentials, silently rewrite patient identity, or activate connectors from metadata discovery alone. It does not treat a FHIR resource server as a hospital integration engine by itself.

No PHI production activation until the institution accepts identity proofing, partner authorization, object custody, media backup/restore, key recovery, audit, RPO/RTO, legal/privacy assessment, conformance, security testing and clinical validation.


## 10. Executable synthetic conformance profile

The first executable profile is documented in [partner-adapter-conformance-harness.md](partner-adapter-conformance-harness.md) and versioned under `contracts/partners/synthetic-his/v1`. It tests a narrow HL7 v2.5.1 ADT^A03 message and a read-only FHIR R4 4.0.1 Encounter snapshot. It deliberately uses the existing MEDFLOW CloudEvents v2 envelope and durable inbox rather than creating another queue or event store.

The synthetic profile marks the partner authoritative for Encounter and bed/location state, disables write-back, and accepts only HL7 processing ID `T`. The HL7 source sequence is supplied by a test-only ZMF extension; this is not a standard HL7 sequence field and must be replaced by the actual partner's revision contract. FHIR `meta.versionId` is opaque and is never cast or sorted as a number. A trusted crosswalk provides MEDFLOW's integer aggregate version.

Adapter normalization is pure and endpoint-free. Identity/location crosswalks, protected-payload storage, tenant/facility context and aggregate-version resolution are injected trust ports. Reconciliation is read-only: a missing projection, source-version mismatch, same-version divergence or authority mismatch becomes an explicit exception; no last-write-wins or direct SQL update occurs.

This harness proves only its synthetic profile. It does not implement MLLP transport, live FHIR HTTP, external authentication, partner credential management, real payload custody or production conformance.
