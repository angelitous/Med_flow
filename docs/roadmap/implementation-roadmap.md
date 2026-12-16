# MEDFLOW Implementation Roadmap & Acceptance Gates
Roadmap is outcome-based. A phase is not complete because screens exist; its acceptance evidence must pass.

## Phase 0 — Foundation and engineering controls
**Build:** repository standards, domain contracts, authentication integration, tenant resolution, RBAC/ABAC policy layer, PostgreSQL migrations, RLS, audit/evidence primitives, object-storage abstraction, CI, secrets, observability and synthetic fixtures.

**Acceptance**
- Every tenant-owned table has tenant scoping and database-enforced isolation.
- Automated tests prove cross-tenant reads, writes, joins, storage access and background jobs are denied.
- Authorization is deny-by-default and checks both role and resource context.
- Every privileged action produces an attributable audit event.
- Migrations run from empty database and upgrade from previous supported version.
- No secrets or real patient data in repository, CI logs or fixtures.
- Backup restore and environment separation are demonstrated.

## Phase 1 — Integrated pilot: Operations + Capture + Clinical Documentation + Governance
**Build:** patient/encounter registration, identity-match review, facility/unit/bed model, census, task inbox, administrative case templates, document intake, OCR/ASR adapters, candidate extraction, review UI, draft notes, pathway hooks, evidence ledger, correction history and exports.

**Acceptance**
- Synthetic end-to-end scenario completes registration → admission → bed assignment → census update → capture → candidate extraction → human review → approved document → task/handoff → discharge.
- Every extracted candidate can be traced to source hash and page/region/time span, extractor/model version and reviewer decision.
- Missing, not assessed, uncertain and conflicting values remain distinct; no missing-to-negative conversion.
- Approved document changes create an amendment with author, timestamp, reason and prior-version link.
- Census matches independently computed encounter/location state for admission, transfer, discharge, cancellation and late/out-of-order events.
- Duplicate requests/events do not create duplicate encounters, tasks or census counts.
- Staff can export records and institution can terminate pilot with data return/deletion workflow as contract and law permit.
- Pilot measures baseline vs post-deployment workflow time and data quality.

## Phase 2 — Clinical Operations and Safety
**Build:** seven-stage pathway engine integration, ten Safety Hooks, critical-result acknowledgement, supervision tasks, handoff ownership, pending-result tracking, deterioration workflow signals and configurable institution policies.

**Acceptance**
- Each safety finding has source, severity policy version, owner, lifecycle and resolution evidence.
- Policy change is versioned; existing instances retain their original policy version unless explicitly migrated.
- Default behavior does not autonomously block care or prescribe action.
- Supervisor-only approvals cannot be completed by unauthorized users.
- Backward corrections preserve history and require reason.
- Workflow failures are visible, retryable and do not silently lose safety tasks.

## Phase 3 — Interoperability and institutional scale
**Build:** FHIR/HL7 adapters, terminology mapping, SSO, facility/network administration, integration monitoring, import/export reconciliation and configurable retention.

**Acceptance**
- Each connector has explicit version/profile mapping and contract tests against agreed partner examples.
- Invalid or unmapped codes are quarantined, not silently coerced.
- Replayed messages are idempotent and reconciliation reports missing/duplicate records.
- Data exchange is authorized, encrypted and audited.
- Institution can pause connector and recover/reconcile without corrupting local records.

## Phase 4 — Governance, quality and legal operations
**Build:** policy register, consent/authorization workflows, access review, incident management, audit export, retention schedules, legal request tracking and compliance evidence packs.

**Acceptance**
- Policies, owners, effective dates and evidence are versioned.
- Access reviews identify stale/excess privileges and record decisions.
- Audit export is complete, integrity-checked and scoped.
- Legal/incident data has restricted access and separate retention rules.
- Product labels findings as operational/documentary controls, not legal conclusions or compliance certification.

## Phase 5 — Intelligence and population health
**Build:** governed analytical store, metric catalogue, operational dashboards, cohort builder, population trends, surveillance and data quality reports.

**Acceptance**
- Each metric has definition, denominator, exclusions, source, refresh time and owner.
- Every dataset has purpose, authorization, manifest, lineage, transformations and quality report.
- No cross-tenant identifiable data is available to analytics by default.
- Small-cell suppression and disclosure controls are tested for aggregate outputs.
- Cohort results are reproducible from versioned criteria and source snapshots.
- Predictive models remain research/decision-support only until intended use, external validation, calibration, bias, drift and regulatory review are complete.

## Phase 6 — Research platform and intelligence network
**Build:** protocol-linked workspaces, controlled dataset release, federated/aggregate analysis options, model registry, external validation and partner APIs.

**Acceptance**
- Dataset access requires protocol/purpose approval and named roles.
- Research exports are minimized, logged and independently reviewed.
- Reproduction rebuilds the dataset from a pinned manifest and transformation version.
- Partner/network analytics use explicit agreements and privacy-preserving disclosure controls.
- Model cards, intended use, validation cohort, limitations and monitoring are mandatory.

## Release gates applying to all phases
1. Security review and threat model.
2. Privacy and data-protection review for applicable public/private sector law.
3. Clinical safety review for clinical workflows.
4. Accessibility and usability testing with representative staff.
5. Load, failure, backup/restore and integration tests.
6. Documented owner, support path, rollback and customer exit plan.
7. No release claims of regulatory compliance, clinical effectiveness or legal protection without the required independent evidence and approvals.

## Pilot exit criteria
A pilot can be expanded only when agreed operational metrics improve or remain acceptable, no unresolved critical security/safety defect remains, data reconciliation is complete, staff accept the workflow, and the institution approves the next scope. A failed pilot must support safe export, shutdown and disposition of data.
