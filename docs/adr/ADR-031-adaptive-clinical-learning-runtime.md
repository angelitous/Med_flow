# ADR-031 — Adaptive Clinical Learning Runtime

- Status: accepted for synthetic engineering demonstration; clinical training and release remain gated.
- Date: 2026-12-23
- Related: ADR-026 physician-controlled learning; institutional on-prem architecture; clinical evidence governance.

## Context

MEDFLOW requires a repeatable path from authorized clinical evidence to model-development datasets and offline candidate evaluation. Physician feedback and outcomes must not be interpreted as automatic ground truth. The platform must not learn online from individual encounters or change clinical behavior without a separate governance process.

## Decision

1. Implement a dedicated learning package separate from the clinical record, inference path and existing identity provider.
2. Permit clinical dataset construction only when purpose-specific eligibility, research authorization, privacy approval, independent reference-standard adjudication and temporal lineage are present.
3. Exclude administrative coding alone and treating-team feedback alone from reference-confirmed supervised labels.
4. Assign all encounters for one patient to a single deterministic split using an institution-supplied HMAC secret.
5. Freeze feature schema, split policy, source-manifest lineage and dataset digest. Require an institution-managed Ed25519 signature for clinical dataset manifests.
6. Keep train, validation and test partitions separate. Fit calibration on validation only. Evaluate candidates on a declared held-out test set.
7. Implement a transparent binary logistic reference learner with L2 regularization and an optional EWC-compatible penalty/replay interface. This is a platform demonstrator, not the intended final clinical model.
8. Implement discrimination, calibration and paired-bootstrap comparison metrics, with task-specific acceptance policies declared before evaluation. Synthetic demonstrations may use absolute gates when a comparator is degenerate; clinical candidates must use a predeclared paired baseline for sensitivity non-inferiority.
9. Implement PSI as a monitoring-only signal. Drift alerts never update weights, thresholds or protocols.
10. Store model candidates in a write-once local artifact registry. Candidate artifacts contain model parameters and provenance hashes, not patient-level training rows.
11. Every generated candidate is non-deployable: releaseAllowed=false, deploymentPerformed=false and eligibleForClinicalUse=false.
12. Do not add automatic promotion, inference switch, online learning worker, model-serving route or clinical recommendation route in this increment.

## Consequences

- The first end-to-end demonstrator can prove curation, patient-level splits, signature verification, training, calibration, evaluation, drift monitoring and artifact integrity with synthetic data.
- The clinical path can connect later through a narrow, permission-checked adapter to approved and adjudicated records. This increment does not read from patient tables or bypass the separate clinical learning persistence work.
- Binary logistic regression is intentionally limited. Multiclass diagnosis, multimodal models, causal learning, federated learning and prospective validation remain separate work packages.
- Release requires an independent, institution-controlled governance and regulatory process.

## Validation

The increment is tested with deterministic synthetic scenarios and unit tests. Passing these tests proves software behavior only; it does not prove clinical validity, patient benefit, safety, legal authorization or medical-device compliance.
