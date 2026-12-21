# MEDFLOW — Threat Register and Control Matrix

**Status:** baseline threat model for engineering and commissioning. Likelihood and residual risk are deployment-specific and are intentionally not scored without evidence.

## 1. Threat scenarios

| ID | Threat / failure mode | Assets and impact | Preventive controls | Detection evidence | Containment / recovery |
|---|---|---|---|---|---|
| T-01 | Ransomware / destructive malware | Workflows, DB, media, shares, backups; loss of care continuity | EDR, phishing-resistant MFA, patching, segmentation, least privilege, offline immutable backups | EDR alerts, mass file changes, encryption patterns, backup deletion attempts | Isolate affected hosts/zones with incident command; protect clinical equipment; restore clean systems and verified backups |
| T-02 | Phishing, credential theft, MFA fatigue | Clinician/admin identities and patient records | FIDO2/passkeys for privileged roles, secure email, conditional access, unique identities, reporting | Risky sign-ins, new devices, MFA anomalies, mailbox rules, OAuth grants | Revoke sessions/tokens, disable identity, rebind credentials, inspect downstream access |
| T-03 | Excessive privilege / insider misuse | PHI, billing, procurement, audit and credentials | RBAC+ABAC, purpose-of-use, JIT privilege, dual control, access reviews, separation of duties | Bulk access/export, after-hours patterns, privilege changes, break-glass review | Restrict principal, preserve logs, investigate with HR/legal/privacy safeguards |
| T-04 | Broken object-level authorization (BOLA/IDOR) | Cross-patient, cross-facility or cross-tenant disclosure/modification | Server-side authorization for every object/action/property; opaque IDs; repository and DB isolation | Denied-access patterns, cross-scope test failures, anomalous lookups | Block route/release, revoke sessions, assess exposure, correct and regression-test equivalent paths |
| T-05 | Authentication/session compromise | Account takeover, forged token, theft or replay | OIDC validation, issuer/audience/type/expiry checks, secure cookies, CSRF, key rotation, revocation | Invalid signatures/claims, replay, suspicious session changes | Revoke sessions/keys, rotate secrets, reauthenticate, audit actions |
| T-06 | API abuse / injection / mass assignment | Data disclosure, unauthorized changes, service exhaustion | Schema allowlists, parameterized queries, output encoding, rate/size limits, WAF, ASVS verification | 4xx/5xx spikes, unusual query patterns, schema violations, WAF/IDS events | Rate-limit or disable compromised endpoint, preserve evidence, deploy tested fix |
| T-07 | Supply-chain compromise | Malicious dependency, action, container, build runner or vendor package | Lockfiles, SHA-pinned Actions, allowlisted actions, dependency review, SBOM, signed images/attestations | SBOM changes, unexpected egress, signature/provenance mismatch, advisories | Quarantine artifact, stop promotion, revoke tokens, rebuild from known-good source |
| T-08 | Database compromise / exfiltration | Patient, identity, finance and workflow data | Private DB, least privilege, separate runtime/migration roles, TLS, RLS/FORCE RLS, encryption | Unusual query volume, role/extension changes, bulk reads, new connections, audit gaps | Revoke credentials, isolate DB access, preserve snapshots/logs, rotate keys, assess exposure |
| T-09 | Audit/log tampering or deletion | Loss of accountability and incident evidence | Append-only/tamper-evident logs, external log sink, separate admin boundary, time sync, retention | Gaps, sequence breaks, disabled audit, clock drift, destination changes | Freeze log configuration, preserve remote copies, investigate integrity |
| T-10 | Medical-device / OT compromise | Imaging, lab, monitor, infusion, biomedical and building systems; possible patient harm | Dedicated segments, inventory, vendor-mediated access, allowlisted protocols, compensating controls | East-west traffic, new device, changed firmware, unusual ports, vendor access | Coordinate biomedical + clinical leadership; isolate only when clinically safe; preserve local safe operation |
| T-11 | Third-party / remote-maintenance compromise | Vendor account, VPN, jump host, support tooling | Named time-bound accounts, MFA, approval, jump host, session recording, contract clauses | Session anomalies, unscheduled connection, privilege changes | Revoke vendor access, rotate secrets, review commands and affected devices |
| T-12 | DDoS / request flood / traffic abuse | API, reverse proxy, authentication and DB pools | Edge rate limits, WAF, connection limits, admission control, bounded requests, upstream filtering | RPS spikes, connection backlog, latency/error/CPU saturation | Filter at edge, shed noncritical routes, preserve clinical access, activate provider/hospital process |
| T-13 | Cascading failure / retry storm | Application, workers, DB, queue and integrations | Bulkheads, backpressure, circuit breakers, timeouts, retry budget, jitter, bounded pools/queues | Queue lag, concurrency saturation, connection exhaustion, retry ratio, crash loops | Stop retry amplification, shed batch/noncritical work, scale only after dependency health is confirmed |
| T-14 | Database/storage/queue outage | Encounter workflows, tasks, evidence, media | HA, replication, health checks, independent backups, capacity headroom, tested failover | Replica lag, disk/I/O latency, queue growth, failed checks | Enter approved degraded/downtime mode; fail over under runbook; reconcile in-flight work |
| T-15 | Power, cooling, fire, flood or building event | On-prem host, switching, storage, network and clinical operations | UPS, generator, redundant power, environmental monitoring, alternate site/replicas, facility plans | Utility alarms, UPS runtime, temperature, water/fire systems | Hospital incident command; preserve life-safety; fail over or use approved manual operations |
| T-16 | Data corruption / malicious or accidental alteration | Clinical record, medication, identity, finance, configuration | Append/version model, constraints, dual authorization, backups, immutable evidence, reconciliation | Checksums, audit mismatch, unexpected updates/deletes, integrity constraints | Stop propagation, preserve evidence, restore verified records, correct through append-only amendment |
| T-17 | Lost/stolen endpoint or removable media | Cached PHI, credentials, session tokens, exports | Full-disk encryption, MDM, screen lock, remote revoke/wipe, no local PHI cache by default, media controls | MDM lost-device report, token use after loss, DLP alerts | Revoke identities/tokens, assess data at rest, invoke privacy breach workflow |
| T-18 | Identity provider/DNS/certificate outage | Login, service-to-service identity and trust | IdP resilience, local DNS redundancy, certificate-expiry monitoring, documented outage behavior | Failed auth/token refresh, DNS and TLS probes | Do not bypass auth; use approved downtime/break-glass; restore trust chain |
| T-19 | Backup deletion or compromise | Recovery copies and audit evidence | Separate backup credentials, immutability/object lock, offline copy, separate admin domain, retention lock | Delete attempts, retention-policy changes, inventory gaps | Revoke backup admin, preserve immutable copies, recover into clean room |
| T-20 | Privacy breach / unauthorized disclosure | Patient rights and institutional obligations | Data minimization, purpose-bound access, encryption, access review, export approval, supplier controls | Access/export logs, DLP, unauthorized disclosure report | Contain, investigate scope, preserve evidence, notify institutional privacy/legal owner for statutory assessment |

## 2. Cross-cutting control matrix

| Control area | MEDFLOW requirement | Verification evidence |
|---|---|---|
| Asset inventory | Every host, container, app, dataset, service account, device and integration has owner and criticality | Reconciled inventory with review date and missing-asset exceptions |
| Identity | MFA, unique accounts, lifecycle, revocation, privileged separation, scoped service identities | Login, revocation, MFA outage, JIT elevation and termination tests |
| Authorization | RBAC+ABAC, purpose-of-use, facility/tenant isolation, object/property-level checks | Negative matrix across routes, direct object IDs, exports, jobs and replay |
| Data | Classification, minimization, encryption, key custody, retention, deletion and export | Key rotation/recovery, access audit, export test and retention test |
| Network | Default-deny segmentation and explicit egress control | Firewall review, external scan, route test from guest/OT zones |
| Vulnerability | Asset-aware scanning, KEV prioritization, patch and compensating controls | Finding, owner, due date, accepted-risk expiry and retest |
| Endpoint | EDR, MDM, disk encryption, secure configuration and patching | Coverage dashboard, isolation test and recovery image |
| Application/API | ASVS, schema validation, rate limits, BOLA/IDOR tests | SAST, synthetic-only DAST, fuzz/property tests and penetration test |
| Supply chain | Lockfiles, pinned Actions, dependency/SBOM scan, signed artifact and provenance | Verify signature, attestation, SBOM and source commit at deployment |
| Observability | Centralized logs, SIEM, protected audit, alerting and time sync | Alert-injection test, tamper detection and incident reconstruction |
| Backups | Encrypted immutable/offline copies; separate credentials and failure domain | Restore DB, media, config and key recovery in isolation |
| Continuity | Clinical downtime, degradation, failover, rollback and manual reconciliation | Scheduled tabletop and technical exercises with clinical staff |
| Governance | Risk register, named owners, policy versions, supplier and incident reviews | Signed risk acceptance, management review and audit evidence |

## 3. Required risk metadata

Every risk must include risk ID, scenario, affected assets/data/processes and deployment ID; threat actor/failure source; likelihood and impact rationale; current preventive/detective/recovery controls; evidence and last verification date; accountable and remediation owner; treatment decision (mitigate, avoid, transfer, accept); compensating controls; due/expiry dates; approving authority for accepted risk; residual risk and re-test date.

Do not use one global score to mask catastrophic patient-safety impact. Record clinical safety, data protection, availability and financial/legal impact separately before combined prioritization.

## 4. Prioritization rules

1. Patient safety and clinical continuity first.
2. Known exploited vulnerabilities and active compromise before routine technical debt.
3. Identity, remote access, internet-facing services, exposed databases, unsegmented medical devices and backup deletion paths receive highest attention.
4. A critical/high finding cannot be closed by suppressing a scanner result. Require a fix, verified compensating control or signed, time-limited risk acceptance.
5. Do not patch medical devices blindly. Use biomedical/clinical governance and compensating controls where support or availability prevents immediate patching.
6. No public disclosure of exploitable details, patient data or credentials. Use private vulnerability reporting and authorized scope only.

## 5. Evidence references

- [NIST CSF 2.0](https://csrc.nist.gov/pubs/cswp/29/the-nist-cybersecurity-framework-csf-20/final)
- [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- [NIST Zero Trust SP 800-207](https://csrc.nist.gov/pubs/sp/800/207/final)
- [HHS HICP 2023](https://hhscyber.hhs.gov/cornerstone-hicp.html)
- [HPH Cybersecurity Performance Goals](https://hphcyber.hhs.gov/)
- [CISA Ransomware Guide](https://www.cisa.gov/stopransomware/ransomware-guide)
- [OWASP API1:2023 BOLA](https://api-security.owasp.org/editions/2023/en/0xa1-broken-object-level-authorization/)
- [OWASP API2:2023 Broken Authentication](https://api-security.owasp.org/editions/2023/en/0xa2-broken-authentication/)
- [ISO 27799:2025](https://www.iso.org/standard/84647.html)
- [Mexico LGPDPPSO, DOF 20-Mar-2025](https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025)
