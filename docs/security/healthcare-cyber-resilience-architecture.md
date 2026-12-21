# MEDFLOW — Healthcare Cybersecurity & Resilience Architecture

**Status:** proposed institutional security architecture; design baseline only.  
**Scope:** MEDFLOW on-premises deployments, source repository, build/release pipeline, integrations and hospital-operated infrastructure.

## 1. Security objective and limits

MEDFLOW must protect confidentiality, integrity, availability, authenticity, accountability and patient safety. The target is **measurable resilience**, not absolute security. No architecture can guarantee that compromise, failure, human error, insider abuse, zero-day exploitation or physical disruption will never occur.

The engineering objective is to reduce attack probability, prevent lateral movement and blast-radius expansion, detect suspicious behavior, contain incidents safely, restore known-good services/data and preserve clinical fallback while MEDFLOW is unavailable.

This document is not a certification, penetration-test report, legal opinion or commissioning approval. Institution security, clinical safety, privacy, biomedical engineering and operations owners must approve deployment-specific controls.

## 2. Reference frameworks

Use these complementary sources:
- [NIST Cybersecurity Framework 2.0](https://www.nist.gov/publications/nist-cybersecurity-framework-csf-20): Govern, Identify, Protect, Detect, Respond, Recover.
- [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final): incident response integrated into risk management.
- [NIST SP 800-207](https://csrc.nist.gov/pubs/sp/800/207/final): zero-trust architecture; no implicit trust based only on network location.
- [HHS HICP 2023](https://hhscyber.hhs.gov/cornerstone-hicp.html) and [HPH Cybersecurity Performance Goals](https://hphcyber.hhs.gov/): health-sector threats and prioritized practices.
- [ISO 27799:2025](https://www.iso.org/standard/84647.html): health-information security controls based on ISO/IEC 27002.
- [OWASP ASVS 5.0](https://asvs.owasp.org/) and [OWASP API Security Top 10](https://owasp.org/API-Security/): application/API verification.
- Mexico: [LGPDPPSO, DOF 20-Mar-2025](https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025), [NOM-024-SSA3-2012 status](https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/), NOM-004-SSA3-2012 and institution-specific obligations.

Frameworks do not replace a legal applicability assessment for each institution, service, data flow and intended use.

## 3. Security zones

The hospital owns the network design. MEDFLOW must not assume a flat LAN is trusted. Define and enforce logical zones (VLANs, firewall zones or equivalent micro-segments):

| Zone | Assets | Default policy |
|---|---|---|
| User access | Managed clinical and administrative workstations | Access only to approved front door and identity services; endpoint protection and device posture required |
| Edge / DMZ | Redundant reverse proxy, WAF where appropriate, TLS termination | Explicit inbound HTTPS only; no direct database or management access |
| Application | MEDFLOW Core replicas and scoped workers | No inbound user traffic except through edge; egress allowlist |
| Data | PostgreSQL, object store, search/index services, message broker | No public exposure; approved app/service identities and ports only |
| Identity / management | Institutional IdP, privileged access workstations, bastion, PKI | Separate administration path; MFA and session recording for privileged activity |
| Medical-device / OT | Imaging, laboratory, monitoring, biomedical and building-management systems | Dedicated segments; no direct internet; vendor access through approved broker/jump host |
| Backup / recovery | Immutable/offline backup target, recovery vault, restore environment | Separate credentials and failure domain; production credentials cannot delete recovery copies |
| Guest / BYOD | Guest wireless and unmanaged devices | No route to clinical, application, database or management zones |
| Integration | HL7/FHIR, DICOM, CRUM, ERP, LIS/RIS/PACS and partners | Protocol allowlist, mutual authentication where supported, schema validation, rate limits and replay protection |

Network rules are default-deny. Every exception must record source, destination, protocol, port, purpose, owner, expiry/review date and monitoring. Never place medical-device, guest or public-internet traffic in the database trust zone.

## 4. Identity, authentication and authorization

- Delegate human authentication to an institution-controlled identity provider. Require MFA for remote and privileged access; prefer phishing-resistant FIDO2/WebAuthn keys or passkeys for administrators and high-risk roles.
- Enforce unique individual identities. Prohibit shared clinical and administrator accounts. Use separate standard-user and privileged accounts.
- Apply joiner/mover/leaver controls: employment, role or credential changes must promptly change or revoke access. Re-certify privileged and sensitive access on an institution-approved cadence.
- Authorization is server-side and contextual: principal, tenant, facility, department/care relationship, purpose of use, resource, action, record version, delegation and current session/revocation state.
- Enforce object-level and property-level authorization for every API operation, export, search, attachment, background job, event consumer, admin tool and replay path. A valid object ID or authenticated session is not sufficient.
- Deny by default if identity, facility, tenant, purpose, permission, credential validity or policy version is missing, stale or ambiguous.
- Service identities are distinct from people, narrowly scoped, revocable and limited to specific actions. Use workload identity or mTLS/certificates where feasible; never reuse a human token as a worker credential.
- Break-glass is a controlled exception: reason, incident/patient context, short expiry, minimum scope, prominent audit event and retrospective review.
- Approval is an attributable attestation bound to the exact target, action, version, reviewer, authority, reason and time. A client-submitted approval flag is not evidence.

## 5. Application, API and data controls

**Application/API**
- Use OWASP ASVS 5.0 as the testable application-security baseline and OWASP API risks as mandatory threat cases.
- Validate request schema, type, size, encoding and business state on the server. Reject mass assignment and unknown properties on sensitive writes.
- Use parameterized SQL, output encoding, CSRF protections for cookie sessions, strict CORS allowlists, secure cookies, CSP, HSTS at the trusted edge, request-size limits and per-principal/per-route rate limits.
- Apply authentication and authorization independently. Test cross-tenant, cross-facility, cross-department and cross-purpose negative cases.
- Use idempotency keys for retried mutations; protect webhooks/events with signatures or mTLS, timestamps, nonce/replay windows and bounded deduplication.
- Separate clinical, administrative, audit and analytics access. Analytics/export roles must not query identifiable records by default.

**Data**
- Classify data: public, internal, confidential, sensitive health information, credentials/keys and high-impact operational data. Apply least privilege and retention rules per class.
- Encrypt traffic using institution-approved TLS 1.2/1.3; prefer TLS 1.3 when supported. Disable obsolete protocols and weak cipher suites.
- Encrypt databases, object/media storage, backups, portable media and exports at rest. Use envelope encryption with institution-controlled KMS/HSM or equivalent.
- Separate keys from data and backups. Define generation, custody, access, rotation, revocation, recovery escrow and destruction. Test key recovery, not just encrypted-file recovery.
- Keep PHI, tokens, passwords, connection strings, private keys and full clinical payloads out of logs, metrics, traces, analytics, errors, CI outputs and test artifacts.
- Every export is authorized, purpose-bound and logged; protect against uncontrolled local copies.
- Research, model training and secondary use are separate purposes and disabled by default unless the institution approves a lawful, documented workflow.

## 6. Database, container and runtime

The inspected on-prem reference already separates application and migration database identities, uses PostgreSQL RLS on selected tables, runs the application as non-root in a distroless container, drops Linux capabilities, uses a read-only root filesystem, constrains resources and binds the application port to loopback behind an institution-managed edge. These are valuable controls, not proof that every table, route or production host is secure.

Required next controls:
- Runtime DB user must not be superuser, owner, replication or BYPASSRLS. Enforce RLS and FORCE RLS for every table requiring isolation. Test pooled-connection context reset and transaction-local tenant/purpose context.
- Migrations use a separate short-lived identity and controlled maintenance window. Application runtime cannot perform schema changes.
- Keep DB private; require encrypted connections and host/service identity checks. Monitor failed logins, privilege changes, unusual queries, export volume and RLS-denial anomalies.
- Pin base images by verified immutable digest after controlled update review. Generate SBOMs for app and OS packages. Scan and rebuild images regularly.
- Run containers with least privilege, read-only filesystem, bounded CPU/memory/PIDs, no host socket, no privileged mode, restricted mounts, non-root identity and explicit egress.
- Keep deployment secrets in institution-owned secret files/vault; never in Compose environment values, .env files, image layers, command lines, logs or Git history.
- Harden hosts: supported OS, secure boot where available, disk encryption, timely updates, EDR, host firewall, central logs, restricted SSH, administrator MFA and audited maintenance.
- Make configuration immutable/reviewed. Detect and remediate configuration drift.

## 7. Medical devices and operational technology

- Maintain inventory of device owner, clinical service, make/model, firmware/software, serial, IP/MAC, criticality, network zone, support contract, patch status, vulnerabilities and end-of-life date.
- Segment DICOM, imaging, laboratory, monitoring, infusion, biomedical and building-management systems from general user and app networks.
- Do not scan, patch, reboot, isolate or alter a medical device as if it were a normal workstation. Coordinate with biomedical engineering, vendor and clinical leadership; test in a safe maintenance window.
- For an unpatchable device, use compensating controls: segmentation, allowlisted communications, dedicated jump host, disable unnecessary services, monitoring and documented risk acceptance.
- Vendor remote access is disabled by default; when approved, use named accounts, MFA, time-bound access, managed jump host, session logging and immediate revocation.
- Treat loss of monitoring/alarms, time synchronization, network connectivity or availability as potential clinical hazards.

## 8. Detection and security operations

Centralize security events from identity, endpoint, reverse proxy/WAF, firewall, DNS, database, application, container runtime, backup, hypervisor, medical-device network and privileged access systems. Use time synchronization; protect logs from tampering; restrict access; document retention and legal holds.

Alert on abnormal logins, MFA fatigue, password spraying, dormant-account use, privilege escalation, new admin/service identities, mass patient-record access, large exports, unusual DB reads, RLS denials, disabled EDR, suspicious shell activity, ransomware indicators, unusual east-west traffic, unexpected DNS/egress, backup deletion, restore failures, high queue lag, DB saturation and service error/latency spikes.

Security monitoring must not log the PHI it is intended to protect. Use pseudonymous identifiers and event metadata where possible.

## 9. Secure development and software supply chain

- Every change uses a protected pull request and required checks; no direct pushes to release/default branches.
- Minimize GitHub Actions permissions. Pin third-party actions to verified full commit SHAs, restrict allowed actions and avoid exposing secrets to untrusted PR code.
- Keep Dependabot, dependency graph, secret scanning and push protection enabled where available. Run CodeQL, secret scanning, dependency audit, OSV and container/filesystem scans.
- Build from a clean commit in a controlled runner. Produce CycloneDX/SPDX SBOMs for application and OS layers. Produce build provenance, sign release artifacts/images and verify signatures/attestations before deployment.
- Deploy by immutable image digest and record source commit, builder, workflow run, SBOM, scan evidence, signature, migration version and rollback artifact. Never promote mutable latest tags.
- Promote the same tested artifact through environments; do not rebuild separately for production.
- No real patient data in CI, synthetic demos, public issues, public artifacts or third-party scanner uploads.
- Automated DAST/ZAP and load tests must target only an ephemeral synthetic environment with an internal-only network. Production penetration tests require written authorization, scope, window, contacts and safety controls.

## 10. Resilience and overload prevention

- Isolate clinical request paths from analytics, voice/media processing, batch imports, report generation and model inference using separate bounded workers, queues, pools and resource budgets.
- Use bounded queues, backpressure, per-service concurrency limits, request deadlines, DB pool limits, admission control, circuit breakers and queue-age alerts.
- Use exponential backoff with jitter and strict retry budgets. Never let multiple layers retry indefinitely or multiply retries.
- Make workers idempotent, lease-based and recoverable after interruption; use dead-letter queues and controlled replay.
- Shed non-critical load first: analytics refresh, nonurgent batch jobs, model inference and exports. Preserve authorized critical reads/writes where possible.
- Never silently serve stale patient, medication, allergy, bed or order data as current. Every cached/replicated value carries source, timestamp and freshness state.
- Use bulkheads: a failed integration must not exhaust all app threads, DB connections or worker capacity.
- Test saturation and dependency failures (DB, IdP, DNS, DICOM/PACS, storage, network, queue, power), not just average throughput.
- Define RTO/RPO/SLOs from a hospital business-impact analysis and clinical safety review; do not invent generic targets.

See [Service Continuity and Disaster Recovery](../runbooks/service-continuity-and-disaster-recovery.md).

## 11. Mandatory deployment gates before live patient data

Production deployment is blocked until there is evidence and institutional approval for:
1. asset/data-flow inventory, threat model and deployment-specific risk assessment;
2. privacy/legal applicability, controller/processor roles, contract, retention and breach-notification path;
3. institutional IdP, MFA, revocation, session expiry, access recertification and break-glass tested end-to-end;
4. negative authorization tests across API, object, tenant, facility, purpose, worker and export paths;
5. database RLS, key custody, encryption, log redaction and audit integrity verified;
6. network segmentation, firewall/egress, medical-device isolation and vendor access tested;
7. full-stack backup restore covering database, media, configuration, logs/manifests and key recovery;
8. incident response, clinical downtime and disaster-recovery drills completed;
9. vulnerability, penetration, dependency, container, SBOM, signature and provenance findings triaged;
10. load/failover tests demonstrate bounded degradation and safe return to service;
11. independent authorized penetration test completed and high-risk findings closed or explicitly accepted;
12. hospital security, clinical safety, privacy, biomedical engineering and operations approve commissioning.

**No live patient data, production credential or autonomous clinical action is permitted merely because CI passes.**
