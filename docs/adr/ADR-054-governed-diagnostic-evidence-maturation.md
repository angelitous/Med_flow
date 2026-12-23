# ADR-054: Governed diagnostic evidence maturation

- **Status:** Proposed
- **Date:** 2026-12-23
- **Owner:** Clinical Intelligence
- **Depends on:** Integration foundation PR #80 and the clinical-intelligence persistence already integrated into the platform.

## Context

MEDFLOW needs to mature clinician-supplied or model-suggested diagnostic hypotheses as new evidence arrives. Treating a suggestion as a confirmed diagnosis creates label leakage, unsafe automation and contaminated training datasets. Creating a separate diagnostic store would also conflict with the existing clinical-intelligence persistence boundary.

## Decision

Introduce a deterministic, pure domain component `assessDiagnosticEvidenceMaturity` and a longitudinal comparator in `src/clinical-intelligence/diagnostic-evidence-maturity.js`.

The engine:
- requires an explicit approved/versioned institutional policy;
- validates evidence provenance, source verification, chronology and result lifecycle;
- excludes preliminary, unverified, entered-in-error, superseded and stale evidence;
- detects high/moderate-quality discordance and separates cross-source conflict from within-source conflict;
- evaluates required evidence coverage and institution-defined support thresholds;
- emits review states only: `not_assessable`, `evidence_gathering`, `discordant`, `review_ready`;
- always leaves clinical conclusion and probability unset and disables diagnosis mutation, autonomous clinical action and training eligibility.

The engine reuses the existing Clinical Intelligence persistence boundary. This ADR introduces no migration, API route, external data connector, model inference endpoint or clinical activation. Future workflow wiring must be separately reviewed for authorization, purpose, patient-care-team access, RLS, audit and clinical safety.

## Rationale

- Evidence completeness and diagnostic certainty are different constructs.
- Contradictory observations should not be averaged away.
- Correlated evidence must not be counted as independent support.
- Evidence recency and corrections must be traceable.
- The thresholds that determine pathway readiness are institution-specific and require clinical governance.
- A clinician's acceptance or rejection of a model suggestion is valuable feedback, but it is not by itself an independent reference standard.

## Consequences

Positive:
- Reproducible evidence-maturity classifications.
- Explicit missing evidence and source conflicts.
- Deterministic fingerprints for audit and replay.
- Clear boundary between decision support, clinical adjudication and model training.

Constraints:
- The engine does not estimate disease probability or diagnostic accuracy.
- No clinical pathway may enable this engine using unapproved thresholds.
- Any future model training requires independent adjudication, authorization and existing learning-eligibility controls.
- Local retrospective/prospective validation and institutional review remain mandatory before use with real patients.


## Reference privacy and trust boundary

Evidence references, source references and independence-group identifiers must be opaque, pseudonymous tokens. Callers must not pass patient names, CURP, NSS, MRN, dates of birth, contact details or free-text clinical content in these fields. This pure component does not pseudonymize records, authenticate source-system assertions or verify policy signatures; source adapters and the policy registry must enforce those controls before invocation.
