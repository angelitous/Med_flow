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
