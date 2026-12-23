# Diagnostic evidence gate for adaptive clinical learning

**Status:** implementation proposal layered on the adaptive clinical-learning runtime.  
**Owner:** Clinical Intelligence.  
**Dependency:** adaptive clinical-learning runtime PR #76 and diagnostic evidence maturation ADR-054.  
**Use:** offline supervised model-development curation only.

## Purpose

The diagnostic evidence maturity engine and the clinical-learning runtime have separate responsibilities:

- Evidence maturity asks whether a clinician-owned hypothesis has sufficient verified, current, non-discordant evidence to be presented for professional review.
- Clinical adjudication establishes the diagnostic outcome against a recognized reference standard.
- Learning eligibility checks independent review, active purpose-specific authorization, privacy approval, temporal lineage, feature validity and patient-level partitioning.
- The training pipeline signs a frozen dataset manifest and creates an offline candidate. It never deploys a candidate.

A `review_ready` evidence assessment is **not** a diagnosis and is **not** a training label. It is only a necessary upstream gate before the independent adjudication and secondary-use controls are evaluated.

## Implemented sequence

1. The institution-owned `diagnosticEvidenceRepository.assessForLearning` port computes an evidence maturity assessment from authoritative source records and an approved pathway policy. The call is read-only and is bound to the tenant, facility, research purpose, prediction/outcome references and snapshot time.
2. The source adapter fails closed when the repository is unavailable, evidence is missing, evidence is discordant/incomplete, the policy is unapproved, the evidence digest is invalid, the assessment is future-dated, or the assessment violates the non-diagnostic safety boundary.
3. Only the minimum maturity provenance is projected into the candidate learning record: maturity state, evidence digest, policy version/approver/approval time and assessment time. Raw findings, evidence references and source payloads are not copied into the learning record.
4. The existing eligibility evaluator then independently requires final adjudication against an accepted reference standard, an independent reviewer, active research authorization, approved unexpired privacy assessment, valid HMAC patient partition key, post-index outcome and pre-index feature timestamps.
5. The dataset builder signs the manifest with the institution-managed Ed25519 key. The manifest includes the number of mature assessments, the set of approved policy versions and a SHA-256 digest linking pseudonymous example references to evidence digests. Per-patient evidence records are not added to model feature vectors.
6. Candidate training and evaluation remain offline and non-releasable.

## Fail-closed behavior

The learning path rejects any case whose maturity is `not_assessable`, `evidence_gathering` or `discordant`. It also rejects missing/future/invalid maturity provenance, an evidence result that claims a diagnosis or probability, or any maturity assessment that sets diagnosis mutation, autonomous action or model-training eligibility to true.

A review-ready assessment still cannot override a missing adjudication, expired/revoked authorization, absent privacy approval, or post-index feature leakage.

## Data and domain ownership

The bridge introduces no second clinical record or diagnosis store, no new clinical-intelligence migration, and no write path. The evidence repository is an institution-owned adapter over authoritative source systems and the approved diagnostic-evidence policy. The clinical record, authorization, adjudication and eligibility ledgers remain authoritative within the existing Clinical Intelligence bounded context.

## Validation

Synthetic tests cover successful evidence gating, incomplete and discordant assessments, missing evidence repositories, invalid digests, unsafe decision-support flags, future-dated assessments, manifest digest creation and the continued requirement for independent reference adjudication.

These tests establish software controls only. They do not establish clinical validity, diagnostic accuracy or clinical benefit.


## Current contract tightening

The integrated adapter and dataset builder enforce the following additional invariants:

- The evidence assessment receives the record's HMAC-SHA256 patient partition key. That key is included in the assessment digest and returned provenance projection. Longitudinal comparisons across different patient partitions are rejected.
- The learning gate requires the assessment's subject partition to equal the curated record's patient partition. A review-ready assessment for another subject cannot authorize the record.
- Every eligible record must carry at least one namespaced opaque source-manifest reference. The signed dataset manifest contains the sorted, deduplicated source-manifest references.
- The supervised label must equal the label explicitly confirmed by the independent adjudication. A conflicting or missing reference label is rejected.
- Feature names are checked against an identifier denylist in addition to numeric/type validation. Raw source and patient references are never emitted in rejection results; only SHA-256 reference hashes are returned.
- The Ed25519 signing-key identifier is included in the signed manifest payload and must match the key identifier in the signature envelope.
- Dataset metadata separates offline development from clinical use: `modelDevelopmentEligible=true`, `clinicalUseEligible=false`, `releaseAllowed=false`.

The evidence digest now binds the subject partition, assessment time, normalized policy (including approval provenance and thresholds) and canonical usable evidence. This makes a policy or subject change produce a different digest even when the underlying evidence rows are unchanged.


## Live persistence connection status

No production PostgreSQL source adapter is enabled. The source adapter uses institution-owned ports and synthetic fixtures. A live read model must respect the existing purpose/tenant/facility RLS boundary, current authorization-chain version and patient access scope. Structured diagnostic adjudication must be mapped to a predeclared target-specific label schema; it must not be treated as a generic binary label. See [ADR-056](../adr/ADR-056-clinical-learning-source-read-model-and-label-contract.md).
