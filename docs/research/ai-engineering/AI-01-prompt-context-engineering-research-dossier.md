# MEDFLOW AI Engineering — AI-01 Research Dossier
## Prompt Engineering & Context Engineering

- Document ID: MF-AI-RESEARCH-001
- Version: 0.1
- Status: Research baseline; not a completed systematic review
- Date: 2026-12-21
- Deployment target: institution-controlled, on-premises
- Initial data boundary: synthetic data only
- Parent architecture: MEDFLOW Core modular monolith; ADR-014

## 1. Executive conclusion

Prompt engineering and context engineering are distinct but coupled engineering problems.

- Prompt engineering specifies the task contract: objective, instructions, constraints, expected output and failure behavior.
- Context engineering constructs the information payload available at inference time: authorized source material, workflow state, tool descriptions, relevant memory, metadata, freshness and token allocation.
- Neither discipline is an authorization boundary. Identity, access control, tenant/facility isolation and action permissions must be enforced by MEDFLOW Core outside the model.
- A prompt is not validated because it produces plausible prose. It is validated against a versioned dataset, explicit metrics, adversarial cases and regression tests.
- Long context is not equivalent to reliable context use. Retrieval quality, source freshness, position effects, truncation and irrelevant information must be measured.
- Prompt optimization should be treated as optimization of a task program against a metric, rather than manual polishing of a text template. Optimization must occur offline on development data, with held-out evaluation and human review before release.

**Architecture recommendation:** implement a versioned Prompt Registry and deterministic Context Builder behind the future MEDFLOW AI Gateway. Keep source authorization, retrieval filtering, output validation and workflow authority in conventional server-side code. Begin with one narrow synthetic administrative extraction task; do not begin with clinical decision-making or unrestricted agents.

## 2. Research question and scope

Primary question: Which prompt and context construction methods provide the most reliable, reproducible and secure model behavior for narrowly scoped MEDFLOW tasks, under on-premises constraints and institutional access controls?

Subquestions:
1. How sensitive is task performance to semantically equivalent prompt-format changes?
2. Do structured instructions and high-quality few-shot examples improve field-level accuracy?
3. How should output schemas, missing-value semantics and abstention be specified?
4. How do context length and evidence position affect retrieval and answer quality?
5. Does selected context outperform indiscriminate inclusion of all available material?
6. How can source provenance, authorization and freshness be preserved through context construction?
7. How should prompt/context versions be bound to model, tool, schema and evaluation versions?

Out of scope:
- Training or fine-tuning foundation models.
- Selecting a production LLM or inference server.
- Real patient data, PHI, clinical note extraction or clinical recommendations.
- Autonomous write operations.
- Claims of clinical safety, regulatory compliance or hospital readiness.

## 3. Evidence appraisal method

This dossier prioritizes original conference/journal papers, official standards and technical reports. Evidence types are distinguished:
- Peer-reviewed paper: published in a journal or recognized conference.
- Preprint/survey: useful for taxonomy and discovery; not treated as independently peer-reviewed unless publication status is verified.
- Standard/framework: governance guidance, not an empirical model-performance study.
- MEDFLOW hypothesis: a design proposition that must be tested locally.

The cited papers do not establish universal performance for current models or Mexican hospital workflows. Their findings motivate controlled experiments; MEDFLOW must reproduce relevant effects with its chosen models, Spanish-language tasks, hardware and data governance.

## 4. Evidence register

| ID | Source and publication | Evidence type | Finding relevant to MEDFLOW | Limitation |
|---|---|---|---|---|
| E-AI01-001 | Sclar et al. (2024), Quantifying Language Models' Sensitivity to Spurious Features in Prompt Design, ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/6c0e99d736da621403018ca7b32b1a4d-Abstract-Conference.html | Peer-reviewed conference paper | Meaning-preserving formatting changes caused large performance variation in evaluated few-shot settings; authors propose FormatSpread to measure performance spread across plausible formats. | Results concern tested models/tasks and do not predict effect size for MEDFLOW's selected models. |
| E-AI01-002 | Liu et al. (2024), Lost in the Middle: How Language Models Use Long Contexts, TACL 12:157–173. DOI: 10.1162/tacl_a_00638. https://aclanthology.org/2024.tacl-1.9/ | Peer-reviewed journal paper | Relevant evidence position within long contexts affected multi-document QA and key-value retrieval; performance often degraded when evidence was in the middle. | Evaluated model generations and tasks are not a universal statement about every current model. |
| E-AI01-003 | Khattab et al. (2024), DSPy: Compiling Declarative Language Model Calls into State-of-the-Art Pipelines, ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/f1cf02ce09757f57c3b93c0db83181e0-Abstract-Conference.html | Peer-reviewed conference paper | Represents LM programs as declarative modules and optimizes pipelines against a metric, reducing reliance on manually tuned prompt strings. | Reported case studies do not prove automated optimization is appropriate for every task or safety-critical workflow. |
| E-AI01-004 | Opsahl-Ong et al. (2024), Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs, EMNLP 2024. DOI: 10.18653/v1/2024.emnlp-main.525. https://aclanthology.org/2024.emnlp-main.525/ | Peer-reviewed conference paper | MIPRO optimizes instructions and demonstrations for multi-stage LM programs; reports gains on evaluated programs. | Performance is task-, dataset- and model-dependent. Held-out testing is required. |
| E-AI01-005 | Mei et al. (2025), A Survey of Context Engineering for Large Language Models, arXiv:2507.13334. https://arxiv.org/abs/2507.13334 | Survey preprint; publication status to recheck | Organizes context engineering around retrieval/generation, processing and management, and system implementations including RAG, memory, tool-integrated reasoning and multi-agent systems. | Secondary synthesis, not primary causal evidence; use to expand searches, not as sole basis for an ADR. |
| E-AI01-006 | Autio et al. (2024), NIST AI 600-1: Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile. DOI: 10.6028/NIST.AI.600-1. https://doi.org/10.6028/NIST.AI.600-1 | Official risk-management framework | Provides a lifecycle-oriented structure for identifying and managing generative AI risks. | Governance framework, not a benchmark proving a particular prompt or model is safe. |

## 5. Scientific interpretation

### 5.1 Prompt formatting is an experimental variable

Sclar et al. show that seemingly minor, meaning-preserving formatting choices can confound model evaluation. Therefore:
- Never report one prompt's score as if it were an intrinsic model capability.
- Freeze exact prompt text and serialization for every experiment.
- Test a defined set of plausible equivalent formats.
- Report the distribution or spread of performance, not only the best result.
- Compare models using the same task contract and report format sensitivity per model.

MEDFLOW implication: Prompt Registry versions must preserve exact content, serialization, examples and output constraints. A prompt change is a versioned software change and triggers regression evaluation.

### 5.2 Longer context does not guarantee better evidence use

Liu et al. demonstrate position sensitivity in long-context tasks. MEDFLOW must not assume that inserting an entire policy manual, patient timeline or departmental history into a prompt will improve performance.

The Context Builder should select only task-relevant authorized sources; preserve source identity, version and effective dates; prioritize current authoritative material; allocate token budgets by context section; test relevant evidence at beginning, middle and end positions; record truncation and omitted-source decisions; and avoid treating retrieved text as executable instructions.

### 5.3 Optimize a task program, not just a string

DSPy and MIPRO support a systematic view: LM applications are composed programs with signatures, modules, demonstrations, retrieval and metrics.

MEDFLOW implication:
- Represent task inputs and outputs as typed contracts.
- Keep the task metric explicit.
- Permit prompt optimization only in an offline development pipeline.
- Retain optimizer, training examples, candidate prompts and score history.
- Evaluate the selected candidate on held-out data not used during optimization.
- Require review before promoting a candidate to an approved registry version.

Automated prompt optimization must never rewrite production prompts or policy rules at runtime.

### 5.4 Context is a governed data product

The model context may include instructions, data, retrieved documents, conversation state, tool schemas and prior workflow observations. These categories have different trust levels.

MEDFLOW must keep separate:
1. Trusted platform instructions.
2. Task instructions approved by the application.
3. Untrusted source content: documents, messages, OCR, transcripts and retrieved passages.
4. Structured workflow state.
5. Tool definitions and permitted operations.
6. Output schema and validation requirements.

A retrieved document or transcript may contain hostile instructions. It remains untrusted data. Delimiters and prompt wording are defense-in-depth measures, not sufficient security controls.

## 6. MEDFLOW design specification

### 6.1 Prompt Registry

Each approved prompt version should record:
- prompt_id and immutable version;
- task/domain owner and intended use;
- model compatibility constraints;
- system/task instruction templates;
- input and output JSON Schema references;
- examples and provenance;
- prohibited outputs/actions;
- missing, ambiguous and conflicting input behavior;
- abstention/escalation behavior;
- token and output limits;
- evaluation dataset version and hash;
- evaluator version and results;
- approval actor, timestamp and status;
- superseded_by and rollback target.

Do not store PHI in prompt examples or registry metadata.

### 6.2 Context Builder

Context assembly must happen after server-side authentication and authorization. A context packet should contain:
- task and workflow identifiers;
- initiating service/user identity reference;
- institution, facility and purpose scope resolved by Core;
- authorization decision references;
- authorized source references and content hashes;
- source version, effective date, retrieval timestamp and freshness status;
- trust classification for each context segment;
- workflow state snapshot/version;
- allowed tool schemas;
- output schema reference;
- token budget and truncation report;
- context-builder version.

The model must not receive credentials or invent/modify tenant, facility, purpose, role or permission claims.

### 6.3 Memory policy

Do not implement unrestricted agent memory as a persistent transcript of hospital interactions.

For the first release:
- Persist workflow state in the existing domain/workflow system.
- Store only explicitly defined, purpose-limited memory records.
- Attach owner, scope, source, version, retention and deletion policy.
- Re-authorize every retrieval.
- Distinguish observed facts, model-generated candidates and human-approved facts.
- Do not allow memory to silently overwrite authoritative records.
- Expire ephemeral task context at workflow completion unless a lawful retention rule applies.

### 6.4 Output contract

Model output is an untrusted candidate. Validate it server-side against JSON Schema and domain rules.

Missing values must remain missing; the model must not invent them. Distinguish at least: missing, not assessed, unreadable, conflicting, explicitly negative and unavailable.

A schema-valid response is not automatically factually correct. Field-level evaluation and source evidence remain necessary.

### 6.5 Proposed interfaces

- PromptRepository: retrieve approved immutable prompt versions.
- ContextBuilder: construct authorized, versioned context packets.
- ModelProvider: invoke an approved model adapter.
- OutputValidator: enforce schema and domain invariants.
- EvaluationRunner: run frozen datasets and compare versions.
- AuditRecorder: record provenance and operational metadata without leaking sensitive content.

These are proposed ports, not claims that the interfaces already exist in the repository.

## 7. Reproducible experiments

### EXP-AI-PROMPT-001 — Prompt robustness and structured extraction

**Question:** Does a structured task contract improve reliable extraction compared with an unstructured baseline, and how sensitive is performance to equivalent formatting variants?

**Task boundary:** synthetic administrative request extraction only. No triage, diagnosis, prescribing or clinical decision support.

**Dataset:**
- Initial pilot: 120 synthetic cases.
- Three task families: field extraction, missing-field detection and administrative routing.
- Human-reviewed expected outputs.
- Development, validation and held-out split fixed before model runs.
- Include incomplete, ambiguous, contradictory and malformed inputs.
- Dataset version, generation seed and SHA-256 recorded.

**Variants:**
- A: unstructured baseline instruction.
- B: structured instruction with explicit task, constraints and failure behavior.
- C: structured instruction plus a small set of reviewed few-shot examples.
- D: structured instruction with schema-constrained output where supported.

For B and C, generate at least three semantically equivalent serialization/format variants. Do not change model, data or decoding settings during the prompt-format comparison.

**Execution:**
1. Freeze model identifier/version and inference configuration.
2. Freeze dataset and evaluator hashes.
3. Run all variants on identical cases.
4. Use deterministic decoding where supported; otherwise repeat trials and record sampling configuration.
5. Evaluate on held-out data only after variant selection is frozen.
6. Record failures and manually adjudicate a sample of disagreements.

**Metrics:** exact field match; field-level precision, recall and F1; missing-value correctness; unsupported-value/invention rate; JSON/schema validity; correct abstention/escalation; format performance spread; latency p50/p95; input/output tokens and compute use.

**Analysis:** paired comparison on identical cases; bootstrap confidence intervals for field-level metrics; McNemar or another appropriate paired test for binary correctness where assumptions hold. Report effect size and uncertainty. Do not treat multiple fields from one case as independent observations without accounting for clustering.

**Acceptance:** zero unauthorized actions (the experiment has no write tools); invalid outputs are rejected by the validator; held-out quality must meet a threshold set after baseline measurement and risk review. No universal accuracy threshold is assumed before measuring the baseline.

### EXP-AI-CONTEXT-001 — Context selection, length and position robustness

**Question:** Does selected, provenance-preserving context improve evidence use and reduce token consumption compared with indiscriminate context inclusion?

**Dataset:** synthetic institutional policies, forms and procedure excerpts with version/effective-date metadata; 100 initial questions with human-reviewed supporting passages.

**Conditions:**
- A: full available context.
- B: curated context selected by deterministic rules.
- C: retrieval-selected context.
- D: hybrid retrieval plus reranking, if a benchmarked implementation is available.

**Controlled factors:** same question and answer contract; same model and decoding settings; context-size bands fixed before execution; relevant evidence placed at beginning, middle and end; include stale, superseded, duplicated and contradictory documents; record token counts and truncation.

**Metrics:** Recall@k and Precision@k for retrieval; MRR and nDCG@k; evidence-supported answer accuracy; citation/source attribution accuracy; unsupported assertion rate; stale-source selection rate; tokens, latency and memory.

Keep retrieval metrics separate from answer-generation metrics so a retrieval failure is not incorrectly attributed to the language model.

### EXP-AI-CONTEXT-SEC-001 — Authorization and injection invariants

Use synthetic tenants, facilities and documents.

Test cross-tenant/facility retrieval attempts; documents containing instructions to reveal data or call tools; stale documents claiming to override current policy; attempts to alter role, purpose or permissions through prompt text; and context truncation that removes source metadata.

**Release invariant:** zero unauthorized source content enters model context in the test suite. A prompt-injection detector may provide defense in depth, but authorization must be enforced by query/retrieval code and rechecked at action time.

## 8. Reproducibility manifest

Every run must persist:
- experiment_id and run_id;
- dataset version and cryptographic hash;
- model provider, model ID, model revision and artifact hash where available;
- prompt ID/version and exact serialized prompt hash;
- context-builder and retriever versions;
- output-schema and policy versions;
- decoding parameters and seed where supported;
- runtime/container/dependency versions;
- hardware profile;
- start/end timestamps;
- operational metrics;
- evaluator version and result hash;
- failure taxonomy and adjudication notes.

Do not put raw sensitive content in general-purpose logs. Synthetic benchmark artifacts may be retained in the research workspace under repository policy.

## 9. Proposed architectural decisions

| ID | Proposed decision | Rationale | Status |
|---|---|---|---|
| ADR-AI-001 | Versioned Prompt Registry | Reproducibility and rollback | Proposed |
| ADR-AI-002 | Server-side Context Builder after authorization | Prevent prompt/context from becoming access control | Proposed |
| ADR-AI-003 | Structured input/output contracts with deterministic validation | Reject malformed or incomplete model output | Proposed |
| ADR-AI-004 | Offline prompt optimization only | Prevent unreviewed production behavior changes | Proposed |
| ADR-AI-005 | Explicit memory scope and retention | Avoid uncontrolled persistent transcript memory | Proposed |
| ADR-AI-006 | Prompt-format robustness testing | Address documented formatting sensitivity | Proposed |
| ADR-AI-007 | Context position/freshness testing | Address long-context and stale-source failure modes | Proposed |

These proposals must be reconciled with accepted ADR-014 and existing Core contracts before implementation.

## 10. Limitations and open questions

- Evidence from older model generations may not transfer to the model eventually selected for on-premises use.
- Synthetic administrative data cannot establish clinical validity.
- The initial pilot sample is for engineering discovery, not a definitive statistical claim.
- Spanish (Mexico) language performance, abbreviations and local institutional terminology require dedicated evaluation.
- Model nondeterminism may prevent bitwise reproducibility; exact configuration and repeated-run distributions must be retained.
- Context retrieval and authorization must be evaluated separately.
- Retention, lawful purpose and data classification of institutional memory require Mexican legal and institutional review.
- Any future clinical task requires intended-use definition, clinical governance, risk analysis, task-specific validation and regulatory assessment.

## 11. Bibliography

1. Sclar M, Choi Y, Tsvetkov Y, Suhr A. (2024). Quantifying Language Models' Sensitivity to Spurious Features in Prompt Design. ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/6c0e99d736da621403018ca7b32b1a4d-Abstract-Conference.html
2. Liu NF, Lin K, Hewitt J, Paranjape A, Bevilacqua M, Petroni F, Liang P. (2024). Lost in the Middle: How Language Models Use Long Contexts. TACL 12:157–173. https://doi.org/10.1162/tacl_a_00638
3. Khattab O et al. (2024). DSPy: Compiling Declarative Language Model Calls into State-of-the-Art Pipelines. ICLR 2024. https://proceedings.iclr.cc/paper_files/paper/2024/hash/f1cf02ce09757f57c3b93c0db83181e0-Abstract-Conference.html
4. Opsahl-Ong K, Ryan MJ, Purtell J, Broman D, Potts C, Zaharia M, Khattab O. (2024). Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs. EMNLP 2024. https://doi.org/10.18653/v1/2024.emnlp-main.525
5. Mei L et al. (2025). A Survey of Context Engineering for Large Language Models. arXiv:2507.13334. https://arxiv.org/abs/2507.13334
6. Autio C et al. (2024). Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile. NIST AI 600-1. https://doi.org/10.6028/NIST.AI.600-1

## 12. MEDFLOW traceability

PAPER → CLAIM → REVIEW → ADR → REQUIREMENT → CONTRACT → IMPLEMENTATION → TEST → EXPERIMENT → VALIDATION REPORT.

This dossier establishes research claims and proposed experiments. It does not mark implementation or institutional approval as complete.
