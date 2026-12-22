# ADR-030: Patient-specific care-team authorization and clinical RLS

- Status: Proposed — pending institutional clinical governance and PostgreSQL CI acceptance
- Date: 2026-12-21
- Owners: MEDFLOW architecture and institutional clinical/IAM authorities
- Depends on: ADR-029 (HR/SCIM workforce lifecycle), ADR-028 (workforce service-scoped access)

## Context

A valid hospital membership, role permission and active service workforce assignment establish that a professional may operate in a service. They do not establish that the professional is currently involved in a particular patient's care. Treating service membership as a complete clinical authorization rule creates unnecessary access to patient records and encounters.

Clinical authorization must be evaluated on every protected path, including indirect resources such as capture imports, workflow tasks, handoffs, evidence and SLA events. A UI-only filter or a service selector is not a security boundary.

HL7 FHIR intentionally does not prescribe one technical authorization implementation. Its Security module describes RBAC and ABAC building blocks and contextual attributes, including the patient's relationship to the user, purpose of use and workflow state. FHIR security labels carry resource-handling metadata but require an accompanying policy and consent framework. NOM-004-SSA3-2012 and NOM-024-SSA3-2012 are relevant Mexican requirements for clinical-record confidentiality and electronic health-information systems; implementation and institutional legal review remain separate work.

## Decision

1. Introduce `patient_administration.patient_care_team_assignments`, scoped by tenant, facility, patient, service, workforce assignment and canonical OIDC `issuer + subject`.
2. Require clinical authorization to intersect active identity, tenant/facility membership, institution-granted permission, active workforce assignment, active care-team assignment, patient access scope, requested purpose and current time window.
3. Create an initial `initial_intake` care-team relationship atomically with patient registration only when the actor's role has the distinct `patient.care_team.initial_intake` grant, in addition to `patient.create` and an active workforce assignment. Patient creation alone never assumes clinical responsibility. Registry-only administrative registration is not included in this slice and requires a separate non-clinical admission scope followed by clinician assignment.
4. Additional staff relationships are delegated and begin as `pending_approval`. The requester cannot approve their own request. Approval rechecks the target principal, membership, role binding, active service and workforce assignment.
5. Restrict assignment state transitions to pending/active → ended, or pending → active through independent approval. Patient, service, workforce assignment, target identity, care role, origin and validity are immutable after creation. PostgreSQL trigger-generated timestamps and optimistic record versions protect the transition history.
6. An active assignment grants access only inside its validity window and only while the underlying workforce assignment, principal, facility membership, role binding, service and patient-access scope remain active.
7. Suspending an underlying workforce assignment transactionally ends every pending or active patient-care-team relationship bound to that exact workforce-assignment ID. The termination records the suspending actor and the controlled reason `workforce_suspended`; a later HR correction or privileged reactivation of the workforce row cannot restore the historical patient relationship. Re-entry requires a new, separately approved care-team assignment.
8. Apply RLS at the database layer to patients, encounters, intake imports and patient-derived clinical workflow aggregates/children. Keep the identity-reconciliation minimal-registry pathway and operations/SLA workflows as explicitly separate narrow exceptions.
9. Log care-team create/read/approve/end operations in the same transaction and require idempotency keys for state-changing commands.
10. Do not infer OIDC identity from HR identifiers, names, email, employee number or user-supplied fields. HR/SCIM remains a separate source-observation pathway and cannot create care-team assignments.
11. Defer cross-service referral/transfer, cross-facility disclosure, consent override, sensitive-data compartments and emergency break-glass to distinct, independently governed increments.

## Consequences

- A user with service assignment but no patient relationship cannot enumerate the patient's record, encounters or clinical workflow.
- New care-team members gain no access while the relationship is pending.
- Suspending the underlying workforce assignment ends its pending and active patient-care-team relationships in the same database transaction; later workforce reactivation cannot silently restore patient access.
- Service managers with explicit care-team governance permissions can inspect a service's care-team roster and the minimal patient registry even when suspension has ended the last active relationship. That narrow registry path exists only to arrange reassignment; it does not expose encounters, notes, imports or workflows, and every replacement relationship starts pending independent approval.
- Technical SLA workers can act on persisted deadline events without becoming clinical users; maintenance remains on the operations purpose.
- Clinical UI and external adapters must propagate a verified service selector, but the selector itself remains non-authoritative.

## Alternatives rejected

- **Facility-wide access:** rejected because it treats organizational membership as involvement in every patient's care.
- **Service-only access:** rejected because a service may contain many patients and not every worker is involved in each case.
- **Client-side filtering:** rejected because direct API calls and indirect resource paths bypass presentation-layer controls.
- **Automatically map HR department/title to clinical access:** rejected because job descriptions are source data, not governed authorization grants or patient relationships.
- **Broad break-glass bypass:** rejected until reason binding, duration, exceptional disclosure rules, independent review, alerting and audit reporting are designed together.

## Validation gates

- Fresh PostgreSQL migration from the current baseline.
- Same-facility and same-service unassigned-user denial.
- Pending assignment denial; independent reviewer approval; self-approval denial.
- Assignment end, workforce suspension (including terminal closure of pending and active care-team rows), role-binding suspension, service deactivation and scope expiry remove visibility; later workforce reactivation does not resurrect a terminated care-team link.
- Cross-tenant, cross-facility and cross-service isolation.
- Indirect path checks for encounters, capture imports, workflow instances, tasks, handoffs, evidence, safety events and SLA events.
- Maintenance workflows and technical SLA workers retain only their bounded paths.
- Idempotency, version conflicts, audit atomicity and pooled-connection context reset.
- Institutional approval of role taxonomy, service assignments, privacy notice, retention, emergency access and operational rollback.

Passing synthetic tests demonstrates only the tested technical invariants under the fixture. It does not establish NOM compliance, clinical suitability, institutional authorization or production readiness.

## References

- [HL7 FHIR R5 Security and Privacy](https://hl7.org/fhir/secpriv-module.html)
- [HL7 FHIR R5 Security](https://hl7.org/fhir/security.html)
- [HL7 FHIR R5 Security Labels](https://hl7.org/fhir/security-labels.html)
- [NOM-004-SSA3-2012 — Del expediente clínico](https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/)
- [NOM-024-SSA3-2012 — Sistemas de información de registro electrónico para la salud](https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/)
