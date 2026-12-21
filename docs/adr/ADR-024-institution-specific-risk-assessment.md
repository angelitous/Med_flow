# ADR-024 — Institution-specific workflow criticality and risk assessment

- **Status:** Accepted as the discovery and commissioning contract; no hospital assessment is approved.
- **Date:** 2026-12-21
- **Scope:** Phase A of MEDFLOW resilience, scalability and security engineering.
- **Related:** ADR-011, ADR-013, ADR-018; `docs/architecture/phase-a-c-execution-plan.md`.

## Context

MEDFLOW targets on-premises hospital deployments. Workflow criticality, tolerated downtime, data loss tolerance, legal purposes, external dependencies, device topology, operational ownership and clinical fallback vary by institution and service.

The repository currently contains an architecture target and a synthetic environment, not an approved inventory for a specific hospital. Assigning generic values for C0–C3, RTO, RPO, concurrent users, staff roles, PACS/LIS connections or clinical downtime would be an unsupported design assumption.

## Decision

1. Use `contracts/architecture/v1/institution-assessment.schema.json` as the strict metadata-only contract for site-specific architecture discovery.
2. Keep `docs/architecture/institution-assessment.template.json` explicitly `incomplete` until an institution supplies and approves its own inventory.
3. Assess workflows, assets, data flows, dependencies, threat scenarios, controls, downtime procedures and approvals as separate records.
4. Do not embed patient-level records, identifiers, clinical narratives, tokens or secrets in this assessment register.
5. Define C0–C3 as candidate workload classes only. A hospital's clinical-safety and operational owners assign final classes.
6. Establish RTO/RPO per workflow through a business-impact analysis and clinical safety review. Null means not assessed; it is not equivalent to zero or unlimited tolerance.
7. Require sign-off evidence from clinical safety, IT security, privacy/legal, biomedical engineering, operations and information governance before the assessment can be marked approved.
8. Store evidence references and approvals, not copies of sensitive operational credentials or patient data.

## Alternatives considered

- One generic RTO/RPO and priority scheme for every hospital: rejected because it hides service-specific hazards and institutional constraints.
- Fill the assessment using public statistics or synthetic demo values: rejected because external data cannot substitute for local workflow and dependency discovery.
- Put clinical records or staff personal information in the architecture register: rejected because this is a metadata/governance artifact, not an operational patient or HR repository.

## Consequences

Positive:
- The project can collect comparable, versioned site assessments without inventing hospital facts.
- Workload admission and degraded-service policy can be derived from approved workflow evidence.
- Risk acceptance and commissioning become auditable.

Costs and limits:
- The institution must provide accountable domain owners and current infrastructure inventories.
- Approval workflows and digital signatures are not implemented by the JSON Schema itself.
- A valid JSON document is not proof of a complete assessment or legal compliance.

## Verification

- Ajv Draft 2020-12 compiles the schema with strict mode and format validation.
- The repository template validates but remains `incomplete`.
- Tests assert that the template contains no patient-level data and no approved sign-offs.
- A future approved assessment must be reviewed by the institution and checked against source evidence before changing its status.

## References

- IEC 81001-5-1:2021, corrected version 2025-12: https://webstore.iec.ch/en/publication/63293
- NIST CSF 2.0: https://www.nist.gov/cyberframework
- NIST SP 800-61 Rev. 3: https://csrc.nist.gov/pubs/sp/800/61/r3/final
