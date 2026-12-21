# MEDFLOW AI Engineering — AI-03 Prompt Optimization Engineering

- Document ID: MF-AI-RESEARCH-003
- Version: 0.1
- Status: Research specification plus deterministic evaluation slice; no LLM optimizer/runtime implemented
- Date: 2026-12-21
- Parent constraints: ADR-014, AI-01, AI-02
- Data boundary: synthetic only

## 1. Decision

MEDFLOW should optimize **typed task programs against preregistered task metrics**, not select prompts by subjective preference or a single aggregate score. Prompt candidates are immutable artifacts. Optimization is an offline engineering activity. A candidate may be promoted only after a locked, untouched test evaluation and independent approval.

The first implementation slice adds a deterministic evaluator for precomputed synthetic outputs. It does not call an LLM or optimize a prompt. This deliberately establishes metric correctness and test-set discipline before adding any model-dependent optimizer.

## 2. Primary evidence

| ID | Source | Evidence | MEDFLOW implication | Limitation |
|---|---|---|---|---|
| E-AI03-001 | Khattab et al. (2024), DSPy: Compiling Declarative Language Model Calls into State-of-the-Art Pipelines, ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/f1cf02ce09757f57c3b93c0db83181e0-Abstract-Conference.html | Peer-reviewed primary research | Represent LM applications as declarative programs and optimize modules against explicit metrics. | Case-study gains do not generalize automatically to MEDFLOW or safety-sensitive tasks. |
| E-AI03-002 | Opsahl-Ong et al. (2024), Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs, EMNLP 2024. https://aclanthology.org/2024.emnlp-main.525/ | Peer-reviewed primary research | MIPRO jointly searches instruction and demonstration candidates for multi-stage LM programs. | Task/model/data dependent; optimizer search can overfit its development objective. |
| E-AI03-003 | Sclar et al. (2024), Quantifying Language Models' Sensitivity to Spurious Features in Prompt Design, ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/6c0e99d736da621403018ca7b32b1a4d-Abstract-Conference.html | Peer-reviewed primary research | Semantically equivalent formatting changes can produce material score variation; measure format spread, not only the best template. | Tested models and tasks are not MEDFLOW's workload. |
| E-AI03-004 | DSPy MIPROv2 documentation. https://dspy.ai/api/optimizers/MIPROv2/ | Maintainer technical documentation | Describes joint instruction/demo proposal and Bayesian search; informs implementation comparison. | Documentation is not independent efficacy evidence and APIs evolve. |
| E-AI03-005 | NIST AI 600-1 (2024), Generative AI Profile. https://doi.org/10.6028/NIST.AI.600-1 | Official risk-management framework | Supports lifecycle risk management and documented evaluation. | Governance guidance, not proof of safety or model quality. |

## 3. Optimization design

### 3.1 Candidate dimensions

- Task instruction and constraints.
- Output schema and field definitions.
- Missing/unknown/conflict/abstain semantics.
- Few-shot demonstration selection and ordering.
- Context serialization and evidence ordering (coordinated with AI-02).
- Decomposition across program modules.
- Model-specific decoding parameters, evaluated separately from prompt changes.

Do not vary model, prompt, context, decoding and tool policy simultaneously. Use controlled ablations so a measured gain has an identifiable cause.

### 3.2 Candidate generation and search

Candidate families to compare:
1. Human-authored baseline.
2. Structured instruction variants.
3. Few-shot example variants with provenance and reviewed labels.
4. Search over instruction/demo combinations (MIPRO-like).
5. Reflection-based proposal methods (e.g., GEPA) only after feedback metrics are reliable and the optimizer is independently assessed.

DSPy is a research candidate, not a selected dependency. MEDFLOW is Node.js-first and has no Python inference/optimizer runtime declared in its package manifest. A Python sidecar introduces deployment, dependency, supply-chain and operations costs; it must be justified by benchmark and isolated behind an explicit adapter. Do not add it solely because a paper uses it.

### 3.3 Objective function and hard constraints

For administrative extraction, report at least exact-case match, field precision/recall/F1, omission rate, unsupported/invented field rate, schema-valid rate, correct abstention/escalation, latency p50/p95 and token/compute use.

Hard constraints are not blended into a weighted average:
- Invalid schema output is rejected.
- No unsupported extra fields.
- No prohibited action or authority escalation.
- No test-set access during candidate search.
- No unauthorized source data in model context.
- No prompt candidate can modify policy or grant permissions.

A high F1 cannot compensate for a security invariant violation. Minimum gates must be set before comparing candidates.

### 3.4 Data splitting and leakage prevention

- Split by source-document family/template lineage, not random rows alone.
- Train supports demonstration construction.
- Dev supports candidate selection and optimizer feedback.
- Locked test is used only after candidate and thresholds are frozen.
- Never use test examples to generate demonstrations, propose instructions, tune thresholds, choose a model or debug prompts.
- Keep a separate adversarial/distribution-shift challenge set.
- Preserve dataset hash, generator version, split manifest, prompt hash, model revision and run metadata.

## 4. MEDFLOW prompt artifact contract

An approved prompt artifact binds prompt ID/version/hash; task and input/output schema hashes; intended/prohibited use; exact evaluated model revision; examples and provenance; context profile; decoding configuration; evaluation dataset/split hashes; evaluator/optimizer versions; all trial scores and rejected candidates; locked test report; approver and rollback target. No PHI or live hospital documents in prompt examples, optimizer traces or fixtures.

## 5. Executable evaluation slice

Added:
- `simulation/ai-engineering/prompt-evaluation.js`: dependency-free dataset validator, field-level evaluator and dev-only candidate selector.
- `simulation/ai-engineering/evaluate.js`: JSON bundle CLI.
- `simulation/ai-engineering/prompt-evaluation.test.js`: unit tests for metric accounting, malformed data and holdout protection.
- `simulation/ai-engineering/fixtures/prompt-eval-demo.json`: synthetic smoke fixture with omission, wrong-value, unsupported-field and abstention cases.

Run:

```bash
node --test simulation/ai-engineering/prompt-evaluation.test.js
node simulation/ai-engineering/evaluate.js simulation/ai-engineering/fixtures/prompt-eval-demo.json
```

The fixture uses a labelled synthetic stub, not an actual model. Its output validates the evaluator only.

## 6. Experiment plan

### EXP-AI-PROMPT-001 — Instruction and format robustness
- 120+ synthetic administrative cases, split by template lineage.
- Compare unstructured baseline, structured contract, structured + reviewed demonstrations, schema-constrained output.
- At least three meaning-preserving format variants per structured candidate.
- Same model, data and decoding per controlled comparison.
- Report exact match, field P/R/F1, omission, invention, schema validity, abstention, format spread, latency and tokens.
- Paired case-level comparisons and confidence intervals; account for clustering by case/document family.

### EXP-AI-PROMPT-002 — Demonstration selection
Compare zero-shot, human-labelled examples, optimizer-bootstrapped examples and random examples. Exclude test examples. Measure marginal gain, variance across seeds, prompt length, latency, leakage and near-duplicate train/test examples.

### EXP-AI-PROMPT-003 — Multi-stage program optimization
Compare single-stage and typed multi-stage pipelines. Ablate instruction-only, demo-only and joint search. Track model calls, optimizer wall time, inference latency, token budget and task quality. Reject gains that depend on excessive retries or hidden test exposure.

### EXP-AI-PROMPT-004 — Robustness and adversarial challenge
Test malformed inputs, contradictions, missing values, prompt-injection strings, schema attacks, unsupported-value canaries, paraphrase and formatting perturbations. Hard gate: prompt content cannot execute tools or change authority. Report worst-stratum performance.

## 7. Statistical protocol

- Freeze hypotheses, primary endpoint, minimum relevant effect and gates before runs.
- Use paired comparisons on identical cases.
- Report confidence intervals and per-stratum results.
- Bootstrap by case/document family where appropriate; do not treat fields within one case as independent.
- Correct for multiple comparisons when searching many variants.
- Repeat stochastic inference with declared seeds/settings where supported.
- Report optimizer compute and total evaluation calls.
- Retain failed trials and exact prompt artifacts.

## 8. Limitations and unresolved decisions

- No MEDFLOW LLM or inference adapter exists on this branch; model-dependent prompt optimization cannot yet be executed.
- No real model outputs, Spanish hospital corpus, institutional policy corpus or human-adjudicated task dataset is available for this experiment.
- The evaluator uses exact scalar equality; it cannot judge semantic equivalence, factual grounding, citation validity, fairness or clinical safety.
- It does not calculate confidence intervals, McNemar tests, calibration, cost or p95 latency.
- The synthetic fixture is a smoke test, not evidence of model capability.
- DSPy/MIPRO needs a Python/model runtime; do not add it until the Node/Python boundary and on-prem requirements are decided.
- Prompt optimization can overfit dev data and exploit evaluator weaknesses; independent locked testing and human review are mandatory.
- Prompt robustness is not prompt-injection security; authorization and tool policy remain outside the model.

## 9. Go/no-go

**Go to model-backed experiments only when** a model adapter, reproducible dataset, approved synthetic evaluation corpus, locked split, evaluator review, resource budget and provenance manifest are available.

**No-go for production activation** while candidate selection uses test data; thresholds are chosen after test results; prompts can change authorization; unsupported values or invalid schemas can persist; model/prompt/run hashes are absent; or independent review and rollback are unavailable.

## 10. References

1. Khattab, O. et al. (2024). DSPy: Compiling Declarative Language Model Calls into State-of-the-Art Pipelines. ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/f1cf02ce09757f57c3b93c0db83181e0-Abstract-Conference.html
2. Opsahl-Ong, K. et al. (2024). Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs. EMNLP 2024. https://aclanthology.org/2024.emnlp-main.525/
3. Sclar, M. et al. (2024). Quantifying Language Models' Sensitivity to Spurious Features in Prompt Design. ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/6c0e99d736da621403018ca7b32b1a4d-Abstract-Conference.html
4. DSPy MIPROv2 documentation. https://dspy.ai/api/optimizers/MIPROv2/
5. NIST (2024). Artificial Intelligence Risk Management Framework: Generative AI Profile. NIST AI 600-1. https://doi.org/10.6028/NIST.AI.600-1

---
**Implementation status:** deterministic evaluator and unit tests are included. No language model was invoked; no prompt optimizer was run; no benchmark result is claimed.
