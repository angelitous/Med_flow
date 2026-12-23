# ADR-055: Diagnostic evidence maturity as a necessary learning gate

- **Status:** Proposed
- **Date:** 2026-12-23
- **Owner:** Clinical Intelligence
- **Depends on:** ADR-031 adaptive clinical learning; ADR-054 diagnostic evidence maturation.

## Context

The diagnostic-evidence maturity engine and the adaptive clinical-learning runtime were developed separately. The learner already requires independent adjudication, active data-use authorization, an approved privacy assessment, valid temporal lineage and patient-level partitioning. However, the dataset source adapter did not require the upstream diagnostic evidence maturity assessment.

## Decision

Add a read-only institution-owned `diagnosticEvidenceRepository.assessForLearning` port to the learning source adapter. The repository computes the maturity assessment from authoritative clinical source records under an explicitly approved institutional policy.

Only `review_ready` assessments pass this additional necessary gate. The assessment's safe provenance projection is linked to the curated record and to the Ed25519-signed dataset manifest through a SHA-256 digest. Raw clinical evidence and source payloads are not copied into model features.

The existing learning eligibility evaluator remains independently mandatory. It still requires reference-confirmed adjudication by an independent reviewer, an accepted reference standard, active research authorization, privacy approval, pre-index features, a later-observed outcome and a valid HMAC patient partition key.

## Safety invariants

- Evidence maturity never creates or confirms a diagnosis.
- Evidence maturity never supplies a supervised label.
- A `review_ready` case without independent adjudication remains ineligible.
- Missing, stale, discordant, future-dated or unverifiable evidence fails closed.
- No autonomous test/treatment order, clinical record mutation or model deployment is introduced.
- Patient-level evidence references are not added to the training feature vector.
- Dataset manifests retain a digest of evidence provenance, policy versions and assessment count.

## Consequences

This creates a reproducible lineage from verified evidence through clinical review and independent adjudication to an offline candidate dataset. It also makes policy version changes and evidence changes auditable without creating a parallel clinical database.

The integration remains synthetic-first and requires independent clinical, privacy and institutional governance review before any use with real patients.


## Additional implementation constraints

The integrated implementation tightens the original decision as follows:

1. The diagnostic evidence assessment is bound to the same HMAC-SHA256 patient partition as the candidate record. The subject partition and normalized policy are part of the evidence digest; longitudinal comparisons cannot cross patient partitions.
2. Each eligible record must carry namespaced opaque source-manifest references. The dataset manifest retains the sorted source-manifest set and per-record maturity attestations.
3. The training label must match the explicit reference label recorded by independent adjudication. A missing or conflicting reference label fails closed.
4. Feature projection rejects identifier-like feature names, and source-adapter rejection results contain only hashed references.
5. The institutional Ed25519 signing-key identifier is included in the signed manifest payload and must match the signature envelope.
6. The manifest distinguishes offline model development from clinical use: `modelDevelopmentEligible=true`, `clinicalUseEligible=false`, and `releaseAllowed=false`.

These controls strengthen provenance and privacy; they do not turn evidence maturity into a diagnostic conclusion or establish clinical validity.


## Persistence adapter boundary

The offline source adapter remains a port contract; it is not wired to the clinical persistence tables. The required read-model, secondary-use RLS and target-specific label mapping are specified in [ADR-056](ADR-056-clinical-learning-source-read-model-and-label-contract.md). The persistence-layer eligibility decision is not a training approval.
