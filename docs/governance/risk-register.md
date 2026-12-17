# MEDFLOW preliminary risk register

**Review date:** 2026-12-16  
**Status:** Engineering screening baseline; not institution-approved  
**Owner:** MEDFLOW product/engineering owner  
**Scope:** Current prototype and target architecture for an on-premises integrated hospital operating system in Mexico.

## Scoring method and limitations

Use three ordinal 1–5 scales for initial engineering triage:

### Likelihood (L)
1. Rare under identified conditions; 2. Unlikely; 3. Plausible; 4. Likely; 5. Frequent or already observed.

### Severity (S)
1. Negligible; 2. Minor operational impact; 3. Major workflow disruption or recoverable data integrity impact; 4. Severe patient-care disruption, major privacy/security impact or reportable institutional consequence; 5. Catastrophic patient harm, irreversible clinical/data integrity failure or widespread sensitive-data compromise.

### Detectability (D)
1. Almost certain to detect before impact; 2. High detection probability; 3. Moderate; 4. Difficult; 5. Very difficult to detect before impact. Higher D means worse detectability.

**Screening index:** `RPN = L × S × D`, range 1–125. Internal triage bands: 1–19 monitor, 20–39 medium, 40–69 high, 70–125 critical. These ordinal products are not probabilities, clinical risk estimates or comparable measurements across unlike hazards. A severity-5 hazard remains subject to safety review even when its RPN is below a band. Scores are provisional hypotheses pending hospital workflow discovery, hazard analysis and institutional risk ownership.

## Risks

| ID | Risk / failure mode | L | S | D | RPN | Existing controls | Required mitigation and verification | Owner / status |
|---|---|---:|---:|---:|---:|---|---|---|
| R-001 | Clinical pathway advances with unresolved safety finding or incomplete evidence. | 3 | 5 | 4 | 60 | Safety hooks; pathway engine; recent fail-closed update. | Keep safety evaluation inside pathway engine; require approved/versioned policy and pathway definition; exhaustive transition tests, mutation tests and clinical hazard review. | Engineering / Mitigating |
| R-002 | Client-controlled role or actor flag is trusted as institutional identity. | 4 | 5 | 2 | 40 | README labels demo role switching as presentation-only; policy engine comments require server-verified identity. | Implement institution-approved OIDC/LDAP/AD or equivalent; server-side RBAC/ABAC, facility/care/purpose scope, MFA policy, service identity and session revocation. Test privilege escalation and direct API bypass. | Security / Open |
| R-003 | Patient identity ambiguity leads to wrong-patient association or silent merge. | 3 | 5 | 3 | 45 | Pathway YAML forbids automatic patient merge; unknown states are explicit. | Deterministic match rules with provenance; ambiguity queue; authorized adjudication; dual-identifier and cross-tenant negative tests; correction lineage. Never auto-merge on fuzzy score alone. | Patient administration / Open |
| R-004 | PHI is exposed through event payloads, logs, metrics, exports or model processing. | 3 | 5 | 4 | 60 | Architecture standard requires opaque references; local inference default; logs/queues minimization documented. | Data classification, payload allowlist, structured log redaction, access-controlled object references, egress controls, key management, DLP tests and export audit. Verify with synthetic PHI canaries and security review. | Security/privacy / Open |
| R-005 | Volatile demo persistence is mistaken for durable hospital record storage; process restart loses state. | 4 | 5 | 2 | 40 | README and health endpoint identify in-memory demo persistence. | Retain demo banner; implement PostgreSQL migrations, transaction boundaries, backup and restore before pilot. Crash/restart and restore tests with reconciliation evidence. | Data platform / Open |
| R-006 | Outbox/consumer delivery duplicates, reorders or loses operational events, causing duplicate/missing business effects. | 3 | 4 | 4 | 48 | Target architecture documents outbox, at-least-once delivery, DLQ and idempotent consumers. | Implement transactional outbox and consumer inbox/dedup; aggregate-version checks; finite retries, quarantine and approved replay. Test crash at each publish/commit boundary and duplicate delivery. | Workflow/integration / Open |
| R-007 | Schema files parse but malformed instances or breaking changes pass CI. | 4 | 4 | 3 | 48 | v1/v2 schemas and basic tests exist; ADR-010 defines validator target. | Add real Draft 2020-12 validator, exact dependency versions, lockfile, positive/negative fixtures, format assertion, compatibility tests and CI artifact. | Developer experience / Open |
| R-008 | A MEDFLOW value is treated as authoritative when incumbent HIS/EHR/LIS/RIS/PACS is the true source. | 4 | 4 | 4 | 64 | Source-of-truth registry and no-shadow-write rule documented. | Institution discovery; field-level authority registry; direction/write-back permissions; freshness SLA; external IDs; reconciliation owner. Disable write-back until contract and rollback are approved. | Interoperability / Open |
| R-009 | External endpoint, internet or broker outage exhausts core API/database resources. | 3 | 4 | 3 | 36 | Bounded queue, bulkhead, backpressure and graceful degradation in target standard. | Integration-specific budgets, circuit breaker, queue limits, worker concurrency, load shedding and degraded UI. Fault injection with endpoint outage and queue saturation. | Platform operations / Open |
| R-010 | Backup appears configured but restore fails or misses the institution's RPO/RTO. | 3 | 5 | 4 | 60 | Backup/restore and institution-defined recovery objectives are documented as gates. | Encrypted independent backups, immutable/offline copy where required, integrity checks, scheduled restore drills, recovery-time measurement and operator evidence. | Operations / Open |
| R-011 | Incorrect public/private data protection interpretation, retention, legal basis or cross-border processing. | 3 | 5 | 4 | 60 | Mexico governance document identifies NOMs and sector-specific review. | Legal assessment against 2025 LGPDPPSO/LFPDPPP and applicable state/institution rules; data-flow inventory, purpose/legal-basis register, processor terms, retention/legal hold and incident workflow. | Legal/privacy / Open |
| R-012 | Clinical feature is deployed without intended-use, medical-device classification or clinical validation assessment. | 3 | 5 | 4 | 60 | README disclaims clinical validation and autonomous decisions. | Maintain feature scope register; perform intended-use/classification assessment; hazard analysis, clinical governance, human factors and validation before clinical deployment. | Clinical safety / Open |
| R-013 | Unmeasured concurrency/media workloads cause latency collapse, disk exhaustion or resource starvation. | 4 | 4 | 3 | 48 | Capacity guardrails and pilot proposals exist, clearly labelled as unproven. | Declare workload profiles; benchmark DB, storage, workers and model inference; enforce payload/queue/worker/DB quotas; load, stress, spike and soak tests. | SRE/platform / Open |
| R-014 | Hospital workflows and authority matrix differ from assumptions, leading to wrong routing, task ownership or unsafe escalation. | 4 | 4 | 3 | 48 | Domain model and configurable pathway catalogues exist. | Observe work-as-done; map roles, delegation, handoffs and exceptions with department owners; validate with representative users; version configuration per facility. | Product/clinical ops / Open |
| R-015 | Public-sector procurement, local support, installation and exit requirements are missed. | 4 | 3 | 3 | 36 | Public-first strategy and deployment package requirements documented. | Customer discovery, procurement counsel, bill of materials, local support and training plan, service levels, export/exit test and acceptance matrix. | Product/commercial / Open |

## Immediate priorities

1. **P0 — clinical workflow safety:** R-001, R-003, R-014. Close remaining pathway-engine and workflow ownership gaps using synthetic fixtures and clinical governance review.
2. **P0 — security and data custody:** R-002, R-004, R-005, R-011. No real patient data until authentication, data protection and persistence controls exist.
3. **P0 — contract and event integrity:** R-006, R-007, R-008. Establish executable contracts, outbox/inbox, versioning and source-of-truth reconciliation.
4. **P1 — operations readiness:** R-009, R-010, R-013. Demonstrate isolation, backup/restore and capacity under declared loads before pilot expansion.
5. **P1 — customer readiness:** R-012, R-015. Resolve intended use, procurement, training and institutional acceptance.

## Review cadence and change rules

- Review this register during each release planning and after each significant incident, failed test, threat-model update or regulatory change.
- Each pilot institution must add its own risks, owners, scores, controls and residual-risk acceptance.
- A closed risk requires verification evidence and an owner decision; code changes alone do not close it.
- No risk owner or institutional agreement is presumed by this document.
- Keep the previous score and rationale when reassessing a risk; do not overwrite history.
