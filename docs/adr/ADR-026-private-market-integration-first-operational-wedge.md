# ADR-026 — Private-market integration-first operational wedge

- **Status:** Proposed for synthetic validation and customer discovery
- **Date:** 2026-12-21
- **Scope:** private-market packaging, integration profile and first operational pilot hypothesis

## Context

ESEP 2025 records 2,689 private hospital establishments with censable beds and 2.33 million discharges. Facility count alone does not identify qualified buyers. Mexican HIS vendors already advertise broad administration, EHR, billing, pharmacy and inventory modules. A replacement-first pitch would force MEDFLOW into migration and feature-parity competition before it has live references.

MEDFLOW already has an on-prem modular monolith, domain-owned Workflow/Task, contextual identity/purpose controls and durable integration outbox/inbox. A second workflow engine or private-specific codebase would duplicate those primitives.

## Decision

1. Preserve one MEDFLOW Core for public and private institutions. Public institutions remain the accepted product design center; private hospitals are a paid design-partner channel, not a reason for a product fork.
2. Package a private-hospital adoption profile using institution-specific configuration, partner contracts and authority mappings.
3. Test an independent/regional 25–49 censable-bed hospital as the first prospect hypothesis; qualify every site using actual inpatient activity, system inventory, sponsor, integration access and budget owner.
4. Test discharge-to-bed-turnover coordination. The designated HIS/ADT remains authoritative for discharge and official bed status. MEDFLOW owns its case, tasks, evidence and exception workflow only.
5. Reuse existing Workflow/Task and outbox/inbox. Do not add another event bus, task database or bed-status writer.
6. Default to read-only shadow mode. Write-back requires a site-specific authority decision, approved command, permission, idempotency, read-back and rollback plan.
7. AI cannot authorize, determine official bed state, sign, discharge, prescribe or commit finance. Human approval and deterministic policy remain mandatory.
8. Do not build insurer, claims or accounting workflows until a partner data contract and CFO-approved attribution/ROI method exist.
9. Retain on-prem deployment, bounded queues, explicit stale states, operator reconciliation and institutional data custody.
10. Treat price, willingness-to-pay, CAC, margins and adoption as hypotheses until validated by paid pilots and measured delivery/support costs.

## Consequences

**Positive:** lower migration risk, narrower first scope, reuse of current engine, measurable operational evidence and a path to repeatability across hospitals while preserving public/private consistency.

**Costs/limits:** each site needs partner interface inventory, authority mapping, network/security commissioning and change management; on-prem support can erode margins if custom work is unbounded; bed-turnover value must be proven from baseline data.

## Rejected alternatives

- Full HIS/EHR replacement as entry: rejected for migration and implementation risk.
- Separate public/private codebases: rejected because it fragments identity, workflows, audit, security and support.
- Parallel workflow/integration engine: rejected; reuse current Core runtime.
- FHIR-only architecture: rejected; use each partner's supported, versioned interface.
- Two writers for bed status: rejected; one authoritative system per facility/resource.
- Autonomous clinical or financial decisions: rejected as outside this wedge and current evidence.

## Validation and reversal conditions

Continue only if discovery confirms measurable discharge-to-bed-turnover friction, access to authoritative event/read-back, accountable operations sponsor, privacy/security approval and willingness to pay. Change the wedge if the hospital already solves the problem, the HIS cannot expose trustworthy status, MEDFLOW adds duplicate work, integration/support costs exceed recurring revenue, or measurable value cannot be demonstrated.

The synthetic laboratory is an engineering model only. It does not establish production integration, hospital throughput, clinical safety, legal compliance or commercial demand.