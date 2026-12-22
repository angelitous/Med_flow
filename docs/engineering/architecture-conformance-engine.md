# MEDFLOW Architecture Conformance Engine

**Version:** 0.1  
**Status:** Executable static guardrail; not a runtime policy engine or complete architecture verifier.  
**Command:** npm run architecture:check

## Purpose

The Architecture Conformance Engine turns selected MEDFLOW architecture invariants into a repeatable CI gate. It detects drift between the domain catalogue, enterprise capability map, reference architecture and registered JSON Schema contracts.

It is deliberately a development-time tool. It does not run inside the hospital application and does not authorize users, clinical actions, partner connections or production releases.

## Checks implemented in v0.1

### 1. Architecture model consistency

- Confirms the foundational domain catalogue remains a modular monolith with mandatory tenant isolation and no default cross-tenant identifiable analytics.
- Confirms the enterprise map contains the required runtime planes and product lines.
- Confirms each product line maps to one or more existing bounded contexts.
- Confirms every bounded context is assigned to at least one product line.
- Checks duplicate product, plane and context identifiers.
- Checks required metadata on bounded contexts.
- Checks dependency references and detects self-dependencies and directed cycles.
- Confirms selected mandatory statements remain present in the reference architecture and core domain-boundary standard.

The YAML reader is intentionally limited to the indentation and inline-list conventions used by the two MEDFLOW architecture catalogues. It is not a general-purpose YAML parser. If the catalogue format becomes more complex, replace this reader with a pinned standards-compliant YAML parser and add lockfile/reproducibility controls rather than extending ad hoc parsing indefinitely.

### 2. Contract inventory

Every contracts/**/*.schema.json file is checked for:
- Valid JSON syntax.
- JSON Schema 2020-12 declaration.
- Object-root shape.
- additionalProperties: false at the root.
- required being an array when present. Empty arrays are permitted where the contract intentionally has no mandatory root fields.
- Unique $id values where $id is present.
- Resolvable local $ref files and JSON Pointer fragments.

External references are not downloaded or network-resolved by this check. Their availability and compatibility need a separate controlled dependency policy if external schema references are introduced.

### 3. Event-envelope safeguards

The v1 and v2 event envelopes must retain their required metadata and opaque payload reference model. The checker rejects direct patient identifiers or clinical-content field names in the event-envelope properties.

For v2, data is restricted to payload_ref and sha256. The checker does not inspect encrypted payload bytes and cannot prove that a producer never places PHI inside an object referenced by payload_ref; payload custody, authorization and logging controls remain independent requirements.

## Commands and CI

Run locally:

    npm run architecture:check
    npm test

GitHub Actions runs the conformance command after JavaScript syntax validation and before the application test suite. The normal npm test command also runs the check so local and CI workflows share the same gate.

## Failure semantics

Any violated invariant produces a non-zero exit status and a diagnostic identifying the affected catalogue, context, product, schema or event field. The engine does not auto-correct architecture files. Changes must be reviewed and committed through the normal engineering process.

A PASS means only that the implemented static checks passed for the inspected repository revision. It does not mean:
- the code is free of cross-context imports or cross-schema SQL writes;
- database RLS, authorization, backup/restore or offline behavior are correct;
- a partner adapter conforms to a real hospital system;
- a clinical model is valid, safe or effective;
- the application is legally compliant, certified or production-ready.

## Planned extensions — not implemented in v0.1

1. Source-level module import and ownership checks after the codebase has an explicit, reviewed module-to-context map.
2. Migration-level tenant isolation and cross-schema write checks.
3. API/event producer-consumer compatibility and breaking-change detection.
4. Traceability from requirements and hazards to implementation and tests.
5. Deployment-profile and country-pack conformance.
6. Build artifact provenance, SBOM and signed-release verification.
7. Synthetic multi-node partition, retry, reconciliation and recovery gates.

These extensions must be introduced only with enforceable rules and positive/negative tests. The engine must not infer ownership from folder names or reject legitimate integration code based on guesses.
