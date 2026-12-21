# MEDFLOW — Cybersecurity Incident Response Runbook

**Status:** operational template; each hospital must adopt it, name 24/7 contacts and reconcile it with its emergency command, clinical downtime, privacy and legal procedures.  
**Primary rule:** patient safety and safe clinical continuity take precedence over preserving a server or completing a forensic action.

## 1. Scope

Covers suspected or confirmed ransomware, account compromise, unauthorized access, data exfiltration, malicious code, service disruption, supplier compromise, medical-device/OT compromise, audit tampering and destructive activity affecting MEDFLOW or connected hospital systems.

This runbook does not replace institutional emergency command, clinical downtime, privacy incident, law-enforcement or statutory reporting procedures.

## 2. Roles to name per site

| Role | Decision rights / duties |
|---|---|
| Incident Commander (IC) | Activates response, sets scope, approves containment and return-to-service |
| Clinical Safety Lead | Assesses patient-care impact, approves clinical workaround and safe sequence |
| IT / Security Lead | Coordinates technical analysis, containment and security tooling |
| MEDFLOW Service Owner | Knows components, dependencies, backup state, release version and app controls |
| Privacy / Legal Lead | Determines personal-data impact, evidence preservation and applicable notifications |
| Biomedical Engineering Lead | Assesses medical-device/OT impact; coordinates safe isolation and vendors |
| Operations / Facilities Lead | Power, cooling, physical access, transport and facility continuity |
| Communications Lead | Controls internal/external communications; prevents speculative public statements |
| Evidence Custodian | Maintains evidence register, hashes, time source, chain of custody and access |
| Vendor / Supplier Liaison | Coordinates approved support under time-bound monitored access |

During a major event, incident command, clinical safety and evidence custody should not be collapsed into one unreviewed technical operator.

## 3. Severity

**SEV-1 — Critical:** confirmed ransomware/destructive activity; suspected PHI exfiltration; compromise of privileged identity or production key; widespread inability to access clinical workflows; medical-device/OT compromise; patient/medication record integrity uncertain; backup deletion/encryption; multi-service or hospital-wide outage.

**SEV-2 — High:** credible intrusion with foothold limited to one asset/account; unauthorized access to a limited sensitive dataset; critical vulnerability actively exploited against exposed asset; repeated authentication or egress anomalies.

**SEV-3 — Moderate:** isolated policy violation or suspicious event without evidence of access or material availability/integrity impact.

The IC may escalate at any time. If patient safety, record integrity or scope is uncertain, treat as SEV-1 until triage proves otherwise.

## 4. Initial response checklist

1. Report through institution incident number/on-call channel. Record reporter and detection time.
2. Do not reboot, wipe, reimage, delete logs, run improvised cleanup scripts or negotiate with an attacker before IC/forensics direction.
3. Do not disconnect life-support, patient monitoring, infusion, imaging, laboratory or building-management equipment without clinically safe isolation decision by IC with Clinical Safety and Biomedical Engineering Leads.
4. Identify affected facility, service, system, account, data type and clinical function. Distinguish observed facts from assumptions.
5. If safe and authorized, isolate affected user endpoint/server using EDR/switch/firewall controls; preserve power and volatile evidence if forensic guidance requires it.
6. Revoke exposed sessions/tokens and disable compromised identities through IdP; do not reset every credential indiscriminately before scoping blast radius.
7. Stop jobs, integrations or service principals only when IC/Service Owner confirms this will not cause clinical harm or data corruption.
8. Preserve logs, snapshots, messages and system times in an evidence register; hash evidence and restrict custody.
9. Activate clinical downtime/manual fallback for affected workflows. Tell staff which system is authoritative during downtime.
10. Never exchange PHI, passwords, tokens, private keys, hostnames or exploit details in public GitHub issues, public chat, unencrypted email or CI artifacts.

## 5. Response lifecycle

### A. Prepare
- Maintain current contact tree, network diagram, data-flow map, asset inventory, critical service list and vendor escalation contacts.
- Keep incident playbooks and downtime forms accessible offline.
- Pre-stage clean recovery images, known-good deployment artifacts, signature verification instructions and offline backup access procedures.
- Test IdP outage, certificate expiry, network isolation, database failure, backup compromise and clinical manual operation.
- Train staff by role: phishing/reporting, patient-information handling, suspicious-device reporting and downtime documentation.

### B. Detect and analyze
- Correlate endpoint, identity, network, proxy, DB, application, backup, object-storage and medical-device logs.
- Establish a UTC timeline with local timezone noted; verify clock drift.
- Identify access vector, affected principals/assets/data, persistence and lateral movement.
- Determine confidentiality, integrity, availability and clinical-safety impact.
- Preserve volatile data and snapshots according to forensic procedure. Chain of custody includes evidence ID, source, collector, method, timestamp, hash, storage location, access and transfers.
- Scope possible data disclosure using actual access/export records; do not infer there was no exfiltration merely because no alert fired.

### C. Contain
Containment must be targeted and clinically safe:
- Disable/revoke confirmed compromised identities and sessions; rotate exposed secrets/certificates through an approved sequence.
- Segment affected subnets or host groups; block malicious destinations at controlled egress points.
- Disable compromised integration credentials and pause queues/consumers that could propagate malicious events.
- Quarantine affected containers/images and stop release promotion.
- Protect offline/immutable backups by revoking compromised backup administration and disconnecting backup write paths where safe.
- Preserve unaffected clinical services and independent safety systems. Do not perform hospital-wide shutdown or mass device isolation without explicit command and clinical review.

### D. Eradicate
- Remove persistence and malicious artifacts only after evidence preservation.
- Rebuild compromised hosts from known-good verified images; do not trust a machine solely because an antivirus scan is clean.
- Patch exploited weaknesses, correct identity/segmentation gaps, rotate affected secrets/keys and verify supplier access.
- Rebuild app images from reviewed source in a clean builder; verify SBOM, provenance, signature and immutable digest.
- Test restored data and audit integrity before reconnecting systems.

### E. Recover
- Recover into a clean recovery zone first. Restore database, object/media storage, configuration, certificates and key access in controlled order.
- Verify backup provenance and reports; do not restore a compromised backup catalog or executable.
- Validate schema/migrations, RLS/FORCE RLS, tenant/facility boundaries, IdP, authorization, event queues and integration idempotency.
- Clinical Safety Lead confirms which services may resume. Resume only after authorized acceptance.
- Monitor for reinfection, abnormal egress, reappearing accounts and unusual queries.
- Reconcile downtime forms, orders, medication administrations, results, transfers and pending tasks with two-person verification where institution policy requires it.

### F. Post-incident
- Produce factual timeline and impact assessment.
- Identify root and contributing causes without premature blame.
- Determine privacy/legal/regulatory notification duties with counsel and responsible data controller.
- Document affected data categories, people, facilities, systems and suppliers.
- Assign corrective/preventive actions with owners, deadlines and effectiveness tests.
- Update threat model, access rules, backups, detection, training and procurement controls.
- Conduct after-action review and test corrective controls.

## 6. Scenario playbooks

### Ransomware / destructive encryption
Treat mass encryption, backup tampering or widespread file modification as SEV-1. Isolate confirmed affected endpoints/segments; stop lateral movement; preserve evidence. Protect backup administration and remove compromised production write paths to backup systems. Do not connect backup media or recovery infrastructure to a potentially compromised network. Restore to clean hosts/network from immutable/offline copies; verify software, data and key material. Resume only after clinical, security and operations acceptance.

### Stolen administrator credentials
Revoke sessions/tokens; disable identity; remove suspicious MFA methods and OAuth grants. Determine whether privilege was elevated, secrets were read, or backup, GitHub, signing or IdP settings changed. Rotate downstream credentials reachable by the account. Re-issue phishing-resistant MFA. Review privileged commands, exports, workflows, release artifacts, repository changes and audit configuration.

### Suspected PHI disclosure
Restrict access and preserve query/export logs, identity and file-transfer evidence. Define affected records/time window with the data owner; do not copy PHI into incident tickets. Notify Privacy/Legal immediately for controller statutory assessment and communications decision. Maintain chain of custody and legal hold. External statements and notices must follow authorized controller process.

### Medical-device / OT compromise
Notify Biomedical Engineering, affected clinical service and IC. Identify device type, clinical use, patient dependency, vendor support and safe clinical substitute. Block malicious paths at adjacent firewalls/jump hosts where safe. Do not unplug, reboot or patch devices blindly. Retain safe local operation and manual procedures; vendor maintenance is time-bound and monitored. Validate function, configuration, network paths and clinical safety before reconnecting.

### IdP / DNS / certificate outage
Do not bypass authentication or disable certificate checks to make service work. Activate approved downtime or explicitly scoped break-glass. Restore trust chain, issuer/JWKS access, DNS and clock synchronization; verify tokens, audience, expiry and revocation. Reconcile offline work after restoration.

### Denial-of-service / cascading failure
Engage network/edge provider and hospital network operations. Apply edge filtering, admission control and route-specific rate limits. Stop noncritical analytics, exports, inference and bulk imports. Pause retry storms and enforce bounded retry budgets. Protect DB connections and worker pools. Reject excess work quickly rather than allowing all services to crash. Restore load gradually after dependency health, queue depth and DB pool are stable.

## 7. Evidence and communications

Evidence record minimum: evidence ID, source, custodian, collector, acquisition method, timestamp (UTC + local), SHA-256, storage location, classification, access list, legal hold and transfer history.

Internal status messages state confirmed facts, affected services, clinical workaround, current owner, next decision point and safe instructions. Do not speculate about attacker identity, exfiltration or patient impact.

External notices, regulators, affected-person communications, law-enforcement and insurer contacts are controlled by institutionally authorized personnel and applicable law/contract.

## 8. Exercises and closure

Run tabletop exercises for ransomware, privileged identity compromise, PHI disclosure, medical-device compromise, IdP outage and total site outage. Run technical drills for endpoint isolation, clean rebuild, backup restore and failback. Retain findings and corrective actions.

An incident is not closed until service owners validate function, Clinical Safety approves return to care, data reconciliation is complete, evidence is retained, privacy/legal disposition is recorded and corrective actions have owners.
