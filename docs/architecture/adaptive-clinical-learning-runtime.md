# MEDFLOW Adaptive Clinical Learning Runtime

**Status:** implemented reference runtime and synthetic-only demonstrator; clinical integration, independent validation and production model operations remain gated.  
**Deployment target:** institution-controlled on-premises.  
**Scope:** supervised dataset curation, patient-level partitioning, reproducible binary learner, calibration, evaluation, drift monitoring and immutable candidate artifacts.

## 1. Architectural position

This capability extends the physician-controlled learning foundation. It does not create a second clinical record, identity provider, authorization system or event bus.

The clinical care path and learning path remain separate:

1. Clinical inference records an immutable prediction and the exact context/model/evidence versions available at prediction time.
2. An authorized treating professional may append feedback and reconcile the outcome.
3. Independent diagnostic adjudication establishes whether an outcome is suitable as a supervised label.
4. Purpose-specific eligibility and active data-use authorization permit a record to enter a model-development snapshot.
5. The dataset builder freezes a minimized feature vector, outcome label, patient-level partition and source lineage.
6. A training experiment produces an offline candidate.
7. Independent evaluation, clinical governance and institution-authorized release remain separate.

No prediction, acceptance click, provisional discharge code or unadjudicated outcome is ground truth.

## 2. Implemented components

| Component | Implementation | Boundary |
|---|---|---|
| Eligibility evaluator | src/clinical-learning/eligibility.js | Requires research authorization, approved privacy assessment and independent reference confirmation |
| Dataset builder | src/clinical-learning/dataset-builder.js | Strict feature schema, temporal leakage check, patient-level split, Ed25519 manifest signature |
| Reference learner | src/clinical-learning/binary-logistic.js | Binary logistic baseline; not a clinical model |
| Metrics | src/clinical-learning/metrics.js | AUROC, sensitivity, specificity, Brier, ECE, NLL and paired bootstrap |
| Drift monitor | src/clinical-learning/drift.js | PSI signal; reports only, never mutates weights or thresholds |
| Training orchestrator | src/clinical-learning/orchestrator.js | Candidate generation/evaluation only; no release endpoint |
| Model artifact registry | src/clinical-learning/model-registry.js | Local write-once non-PHI candidate artifact storage |
| Synthetic demonstrator | simulation/clinical-learning/ | Generated data only; never clinically releasable |

## 3. Read-only clinical source adapter

`src/clinical-learning/source-adapter.js` is the anti-corruption boundary between institutional repositories and the dataset builder. It accepts institution-owned read-only ports for prediction records, finalized feedback, independent adjudication, purpose-specific authorization and privacy assessments. A separate feature projection must explicitly return a minimized numeric feature vector; the adapter requests projection with identifiers disallowed and derives the patient partition key through an institution-controlled HMAC service.

The adapter only assembles a supervised example when the finalized outcome is linked to an independently adjudicated reference and current authorization/privacy evidence. It runs the same temporal and eligibility checks used by the dataset builder. Rejections expose opaque references and reason codes, not source payloads. Pagination is bounded and repeated cursors fail closed.

This is a tested integration contract, not a claim that a particular hospital's repositories are already connected. Implementations must bind the ports to the institution's actual physician feedback, outcome, adjudication, authorization and privacy repositories; the adapter does not create parallel clinical records or write to those systems.

## 4. Dataset eligibility

A clinical example must satisfy all of the following at snapshot time:

- Learning eligibility is eligible for model_development.
- Separate, active, non-revoked data-use authorization exists for research/model development.
- Current approved privacy assessment exists.
- Independent diagnostic adjudication is confirmed_against_reference.
- Reference standard is condition-appropriate; administrative coding alone is excluded.
- Feature vector is numeric and bounded; outcome label is binary.
- Feature as-of time is no later than prediction time.
- Outcome is observed after prediction and adjudication occurs after the outcome.
- Patient partition key is an HMAC-derived opaque value.

This first reference implementation intentionally supports a binary endpoint only. Multiclass, time-to-event, competing-risk, causal and multimodal tasks need separate task definitions and evaluation protocols.

## 5. Patient-level split and leakage prevention

Patients, not encounters, are assigned to train, validation and test using a keyed deterministic hash:

\[
b_i = \operatorname{uint32}(\operatorname{HMAC}_{SHA256}(s,k_i)[0:4]) / 2^{32}
\]

\[
split(k_i)=
\begin{cases}
train & b_i < 0.70\\
validation & 0.70 \le b_i < 0.85\\
test & b_i \ge 0.85
\end{cases}
\]

The secret s is supplied by the institution and is not persisted in the manifest; only its SHA-256 digest is retained. A pseudonymous patient-group reference is present in the frozen snapshot to audit split integrity; it is not a model feature. All encounters for one patient map to one split.

Temporal constraints are enforced per record:

\[
t_{feature\_asof} \le t_{prediction} < t_{outcome} \le t_{adjudication} \le t_{snapshot}
\]

The dataset manifest includes schema version, feature names, split policy, split counts, source-manifest lineage and SHA-256 digests of the actual train, validation and test payloads. The orchestrator recomputes all three digests before training and fails closed on any mismatch. Clinical manifests require an Ed25519 signature from an institution-managed signing key. Keep the signing private key outside the application repository and rotate it under institutional key-management procedures.

## 6. Reference training and continual-learning extension

The initial learner is transparent binary logistic regression:

\[
p_\theta(y=1|x)=\sigma(w^Tz+b), \quad z_j=(x_j-\mu_j)/s_j
\]

\[
\mathcal L_{BCE}=-\frac{1}{N}\sum_i[y_i\log p_i+(1-y_i)\log(1-p_i)]
+\frac{\lambda_2}{2}\|w\|_2^2
\]

An EWC-compatible extension is provided through a supplied diagonal Fisher estimate:

\[
\mathcal L_{EWC}=\mathcal L_{new}
+\frac{\lambda_E}{2}\sum_j F_j(\theta_j-\theta_j^*)^2
\]

The reference trainer accepts a previous model, Fisher diagonal and an explicitly supplied replay set. It never fetches cases or silently constructs replay from production encounters. Replay selection, privacy controls, sampling weights and task compatibility must be governed by the upstream dataset builder.

## 7. Calibration and metrics

Temperature scaling is fitted on the validation split only:

\[
p_T(y=1|x)=\sigma(logit_\theta(x)/T)
\]

Evaluation is performed against a held-out test split per declared experiment. Report sensitivity, specificity, precision, F1, confusion matrix, AUROC, Brier score, negative log-likelihood, ECE with bin counts, and paired bootstrap lower bounds for sensitivity and Brier differences versus the baseline.

The acceptance policy must be predeclared for the intended task. The synthetic demonstrator uses absolute sensitivity/AUROC/calibration gates and does not compare sensitivity against the trivial all-positive constant baseline. Clinical candidates must supply a predeclared reference model and use paired sensitivity non-inferiority. Thresholds in the synthetic demonstration are engineering test values only; they are not clinical acceptance criteria. Repeatedly selecting candidates against the same test set creates test-set overfitting. A real study needs a locked external or prospective evaluation set and an evaluation-use registry that prevents untracked reuse.

## 8. Drift monitoring

The initial monitor computes population stability index (PSI) for configured numeric features:

\[
PSI = \sum_b (p_b-q_b)\ln(p_b/q_b)
\]

PSI is a screening signal, not proof of model performance deterioration or clinical harm. A drift alert creates a review signal only. It does not change model weights, calibration, thresholds, clinical protocols or patient-care recommendations.

## 9. Model state and safety boundary

Every artifact stores model parameters, feature schema, dataset manifest digest, artifact digest, training configuration, calibration provenance and evaluation metrics. The local registry is write-once.

There is no promotion, production deployment or automatic rollback implementation in this increment. A separate institution-controlled release controller must require independent external validation, subgroup/hazard review, clinical governance approval, regulatory assessment where applicable, shadow evaluation, signed release authorization and tested rollback.

The following invariants apply to every candidate produced by the reference orchestrator:

- releaseAllowed = false
- deploymentPerformed = false
- eligibleForClinicalUse = false

## 10. References

- Kirkpatrick et al. (2017), Overcoming catastrophic forgetting in neural networks, PNAS. DOI: 10.1073/pnas.1611835114.
- Li & Hoiem (2017), Learning without Forgetting, IEEE TPAMI. DOI: 10.1109/TPAMI.2017.2773081.
- Nori et al. (2026), MAI-DxO / sequential diagnostic evaluation, subject to the exact publication record and benchmark licensing.
- Google DeepMind (2025), AMIE, Nature. DOI: 10.1038/s41586-025-08866-7.
- FUTURE-AI (2025), international consensus guideline for trustworthy and deployable healthcare AI, BMJ. DOI: 10.1136/bmj-2024-081554.
- FDA (2025), Predetermined Change Control Plans for AI-enabled device software functions.
- TRIPOD+AI (2024), reporting guideline for prediction models using regression or machine learning.
- DECIDE-AI (2022), early-stage clinical evaluation of AI decision support systems.

This document describes an engineering implementation and its limits. It is not a declaration of clinical performance, regulatory conformity or production readiness.


## Live persistence connection status

No production PostgreSQL source adapter is enabled. The source adapter uses institution-owned ports and synthetic fixtures. A live read model must respect the existing purpose/tenant/facility RLS boundary, current authorization-chain version and patient access scope. Structured diagnostic adjudication must be mapped to a predeclared target-specific label schema; it must not be treated as a generic binary label. See [ADR-056](../adr/ADR-056-clinical-learning-source-read-model-and-label-contract.md).
