# MEDFLOW — First Public Hospital Deployment Plan

The objective is to prove one integrated, on-premises hospital operating loop in a public institution—not to activate every module at once.

## Workstream 1 — Institutional discovery and procurement readiness
- Identify the contracting authority, facility/network scope, executive sponsor, clinical owner, operations owner, IT/security owner and data governance owner.
- Map patient journeys and departmental workflows from arrival through discharge.
- Inventory HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, HR, billing, identity, devices and government reporting systems.
- Confirm source of truth, interface availability, protocol/profile, network zone, service account, data direction and support owner for each integration.
- Measure baseline wait, handoff, duplicate capture, task ownership, bed turnover, discharge barriers and result acknowledgement.
- Define data custody, purpose, retention, pilot dataset and procurement pathway with the institution.

**Gate:** signed workflow map, interface inventory, baseline, named owners, security boundary, procurement/contract route and pilot data authorization.

## Workstream 2 — On-prem platform installation
- Deploy application, PostgreSQL, object storage, local outbox/workers, secrets, identity integration and observability inside institution-controlled infrastructure.
- Deliver signed/pinned artifacts, SBOM, migration/backup/restore runbooks and administrator training.
- Verify core workflow with internet egress disabled.
- Configure backup, recovery objectives, patching and incident response.

**Gate:** repeatable clean installation, health checks, backup restore, no mandatory external runtime dependency and approved security test.

## Workstream 3 — Integrated Hospital Flow Core
- Organization/facility/unit/room/bed registry.
- Patient identity references and encounter registration.
- Admission, transfer, discharge and patient movement workflow.
- Task inbox, queues, deadlines, dependencies and escalation.
- Bed/resource state and census projections.
- Evidence ledger, audit and correction history.
- Role-based workspaces and command-center read model.
- Manual fallback and reconciliation for unavailable integrations.

**Gate:** synthetic end-to-end journey works; event replay creates no duplicate business effects; cross-role/facility authorization tests pass; every state shows provenance and freshness.

## Workstream 4 — Adaptive automation and clinical continuity
- Deploy action-level policy engine and institutional policy configuration.
- Add multimodal capture and source provenance.
- Generate candidate facts and documentation drafts; require authorized human review before clinical commit.
- Integrate diagnostic status and critical-result acknowledgement.
- Route tasks only through approved workflow definitions with owner and SLA.

**Gate:** stale or missing data never increases automation; clinical decisions remain recommendation-only; every consequential action has authorized approval and audit evidence.

## Workstream 5 — Public-sector integration and operations
- Add institution-specific adapters through versioned contracts.
- Provide interface monitoring, retries, DLQ, reconciliation and controlled replay.
- Deliver procurement specification, bill of materials, TCO, implementation, training, support and exit package.
- Configure multi-facility profiles without code forks.

**Gate:** source-system reconciliation, support ownership, downtime procedures and data export/exit are accepted by institution.

## Workstream 6 — Expansion
Add workforce, pharmacy, supply chain, finance, facilities and institutional intelligence only after the first workflow is stable and its implementation cost, adoption, support burden, integration reliability and operational value are measured.

## Pilot acceptance criteria
1. Patient journey is traceable from registration to discharge across participating services.
2. Every task has owner, due time/SLA, status and escalation.
3. Census and resource projections reconcile with authoritative events and freshness.
4. Clinical records preserve author, review, version, source and amendment history.
5. Diagnostic results and critical findings have acknowledgement/follow-up states.
6. Cross-institution/facility/role authorization tests pass, including storage and background jobs.
7. Duplicate, delayed and out-of-order messages do not cause silent loss or duplicate effects.
8. Core workflow operates on hospital LAN without internet egress.
9. Staff can use documented downtime fallback and reconcile afterward.
10. Backup restore and institution-controlled data export are tested.
11. Baseline/post-pilot metrics, sample, method and limitations are documented.
12. No unresolved critical security, privacy or clinical safety defect remains before pilot authorization.

## Scale gate
Expand to other facilities/services only when stable operations, repeatable configuration, documented integration cost, support capacity, adoption, measurable value and viable total cost of ownership are demonstrated.
