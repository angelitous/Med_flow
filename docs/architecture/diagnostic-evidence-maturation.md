# Diagnostic evidence maturation engine

**Status:** implemented as a deterministic, domain-level evaluation component; not a deployed clinical service.  
**Version:** 1.0.0  
**Owner:** Clinical Intelligence bounded context  
**Date:** 2026-12-23

## Purpose

MEDFLOW must preserve the distinction between:

1. Observed evidence (a source-linked result, finding, history item or follow-up observation).
2. A clinician-owned diagnostic hypothesis (possible, probable, provisional or uncertain).
3. A clinician-adjudicated diagnostic outcome, with its reference standard and documented rationale.

The engine introduced in `src/clinical-intelligence/diagnostic-evidence-maturity.js` evaluates whether evidence around an existing hypothesis is incomplete, internally or externally discordant, or sufficiently complete for clinician review. It does **not** produce a diagnosis, update a patient record, issue a test/treatment order, calculate a disease probability, or mark an item eligible for model training.

## Algorithm

The evaluation is deterministic and policy-driven:

1. Validate an institution-approved, versioned policy (approver, approval time, minimum supportive evidence, distinct supportive domains, independent evidence groups, required domains, conflict-quality floor and per-domain freshness windows).
2. Validate each evidence reference, domain, polarity, quality, independence group, source system, source reference, verification state, result lifecycle state and observation timestamp.
3. Exclude evidence that is unverified, preliminary, entered in error, future-dated, stale under the approved policy, or superseded by a linked corrected result.
4. Detect high/moderate-quality contradiction. Contradictions from separate independence groups are distinguished from contradictions within one source group.
5. Evaluate coverage and supportive evidence thresholds. Return one of `not_assessable`, `evidence_gathering`, `discordant` or `review_ready`.
6. Return structured reason codes, evidence counts, missing domains, included/excluded references and a SHA-256 digest of the normalized evidence summary.
7. The longitudinal comparator identifies evidence added/removed and maturity-state changes. It never mutates the diagnosis or converts a change in evidence maturity into a clinical outcome.

**Important:** policy thresholds are institutional governance parameters, not universal diagnostic criteria. They must be defined and approved by the appropriate clinical committee for each pathway and reviewed when local practice or evidence changes. The engine intentionally contains no default clinical thresholds.

## Existing MEDFLOW records reused

This component is designed to sit before, not replace, the clinical-intelligence persistence already present in the platform:

- `clinical_intelligence.assessment_snapshots` and `assessment_hypotheses`: immutable model assessment and suggestions.
- `hypothesis_feedback_events`: append-only clinician acceptance, rejection, modification, deferral or prioritization.
- `outcome_reconciliations`: versioned clinical outcome, discharge document, unresolved items and follow-up plan.
- `diagnostic_adjudications`: independent professional adjudication against an explicit reference standard.
- `learning_data_use_authorizations` and `learning_eligibility_decisions`: secondary-use authorization and evidence-based dataset eligibility.

No parallel diagnostic database or migration is created by this change. The evidence references should point to the authoritative institutional source records; this engine does not copy identifiable clinical content into its result.

## Interoperability

For future institution adapters, map source records to stable references rather than flattening their full payloads into the engine. HL7 FHIR `Observation`, `DiagnosticReport`, `ImagingStudy` and related resources can supply referenced laboratory, imaging and measurement evidence; the original records remain authoritative in their source systems.

Workflow integration should be advisory and event-driven. CDS Hooks can present review cards inside an EHR workflow, but the user action and the authoritative clinical record remain controlled by the responsible professional and institution.

## Clinical safety and ML lifecycle

- `clinicalConclusion` is always null.
- `probability` is always null with `probabilityStatus=not_calibrated`.
- `diagnosisMutationPermitted=false`.
- `autonomousClinicalActionPermitted=false`.
- `eligibleForModelTraining=false`.

A later learning pipeline may only receive separately adjudicated, authorized, temporally valid records under the existing clinical-learning eligibility decision and dataset-manifest process. Physician feedback alone is not a reference-standard label. Dataset splits must remain patient-level and frozen before model evaluation. A candidate's technical metrics do not authorize clinical deployment.

Before any clinical deployment, each pathway requires: a named intended use and target population; retrospective external validation; prospective silent evaluation; calibration and subgroup analysis; sensitivity/specificity and predictive-value operating points; alert burden and workflow evaluation; clinical safety review; institutional approval; change control; post-deployment drift monitoring; and an explicit rollback plan. No performance or clinical benefit is claimed by this engine.

## Validation

The unit suite covers policy approval, evidence coverage, independent and within-source discordance, verification, result lifecycle, freshness, corrections, duplicate references, deterministic evidence hashing and longitudinal comparison. Tests demonstrate software behavior, not clinical validity.

## References

- NOM-024-SSA3-2012, electronic health information systems and interoperability (Mexico).
- NOM-004-SSA3-2012, clinical record requirements (Mexico).
- HL7 FHIR R4, Observation / DiagnosticReport / ImagingStudy resource patterns.
- HL7 CDS Hooks 2.0.1, event-driven clinical decision support integration.
- IMDRF/FDA, Good Machine Learning Practice guiding principles (January 2025).
- Wong et al., TREWS prospective multicenter sepsis-alert implementation, *Nature Medicine* (2022).
- Kaiser Permanente Advance Alert Monitor, multicenter implementation evaluation.
- External validation study of the Epic Sepsis Model, demonstrating why local validation is necessary.

This specification is an engineering control document. It is not legal or regulatory approval and does not authorize patient-care use.


## Reference privacy and trust boundary

All evidence references, source references and independence-group identifiers supplied to this component must be opaque pseudonymous tokens. Do not pass names, CURP, NSS, MRN, dates of birth, phone/email values or free-text clinical content. The component does not pseudonymize data, authenticate a source record, or cryptographically verify policy approval; trusted source adapters and an institutional policy registry must enforce those controls.
