# MEDFLOW AI Engineering — Repository Gap Analysis
## Baseline audit before AI platform implementation

- Document ID: MF-AI-AUDIT-001
- Version: 0.1
- Audit date: 2026-12-21
- Repository: https://github.com/angelitous/Med_flow
- Scope: Git branch topology, current AI architecture artifacts, runtime implementation evidence and integration risks.
- Method: read-only GitHub metadata, branch refs, commit/tree inspection, README/package manifests and selected architecture/ADR files.
- Limit: repository-state audit only; not a local test run, security assessment, production verification or complete code review.

## 1. Executive result

MEDFLOW already has a substantial target architecture for governed AI, including accepted target-direction ADR-014 and a detailed AI Agent Runtime and Governance Architecture. However, the inspected latest PISET feature branch contains no implemented AI platform runtime, Prompt Registry, Context Builder, Model Registry, AI Evaluation Engine, RAG runtime or model-serving adapter.

The README explicitly states that no OCR/LLM extraction is active and that current intake examples are synthetic-only. This is consistent with the target architecture's implementation gates.

The most important repository risk is branch topology: the default branch main points to an empty Git tree, while meaningful development exists in multiple open, stacked and divergent feature branches. AI work must therefore remain isolated and must not be merged into main or an arbitrary branch.

## 2. Repository facts verified

### Repository metadata
- Full name: angelitous/Med_flow
- Visibility: public
- Default branch: main
- Repository metadata size: 5,588 KB (GitHub repository size field; not a measure of source-code lines)
- Main commit: 7f86b3a174c630dcfe5ca63c6b1fcc944051caac
- Main tree SHA: 4b825dc642cb6eb9a060e54bf8d69288fbee4904 (Git's empty tree)
- Main commit message: chore: remove temporary GitHub integration check
- Main tree contains no application source files at the inspected ref.

### Active development branch inspected
- Branch: feat/piset-economic-epidemiological-territorial-20261221
- Head: dfd653f372b6c398210648353bb0ec47f04e71b7
- Latest inspected commit: test: assert unique PISET denominator status
- Commit date: 2026-12-21T18:29:38Z
- Recursive tree entries: 394; not truncated.
- Open PR: #39, feat: deliver PISET aggregate intelligence prototype, targeting feat/clinical-intelligence-census-governance-current-20261219.

The branch contains MEDFLOW Core, contracts, PostgreSQL migrations, workflow/runtime code, tests, simulation, on-prem deployment material, governance documentation and PISET implementation.

## 3. Existing AI-related architecture

### ADR-014 — Governed Agentic and Institution-Controlled AI

The inspected branch contains docs/adr/ADR-014-governed-agentic-and-institution-controlled-ai.md.

Its status is: Accepted target architectural direction; implementation remains gated.

Existing decisions already establish:
- AI as a governed platform capability, not a source of truth;
- provider-neutral MEDFLOW AI Gateway abstraction;
- local inference as the default target;
- external model adapters disabled unless institutionally approved;
- bounded agents using typed, allow-listed application tools;
- server-side authorization under identity, tenant, facility, purpose, resource and policy scope;
- deterministic policy independent of model confidence;
- human authority for consequential operations;
- no autonomous diagnosis, prescribing, treatment, triage override or clinical signature;
- durable, idempotent and auditable execution;
- permission-filtered retrieval and source provenance;
- evaluation before activation;
- no premature selection of model, vector DB, inference server, agent framework or GPU.

### AI Agent Runtime and Governance Architecture

The branch contains docs/architecture/ai-agent-runtime-and-governance.md.

It defines:
- AI Gateway;
- local/external inference adapter ports;
- embedding, OCR and ASR adapter families;
- source-governed retrieval;
- multimodal capture provenance;
- bounded agent contracts and action decision classes;
- durable workflow integration;
- prompt-injection and data-custody controls;
- evaluation lifecycle and rollout sequence;
- observability, disablement and rollback;
- implementation order and acceptance criteria.

This is a strong architectural baseline. It should be extended, not replaced with a parallel AI architecture.

## 4. Current implementation evidence and gaps

| Capability | Repository evidence | Audit status |
|---|---|---|
| Core identity and authorization | OIDC, server-resolved scope, PostgreSQL RLS and authorization context in Core branch | Existing Core capability; revalidate before AI integration |
| Durable workflows | Workflow/task runtime, outbox/inbox, idempotency, retries and evidence-oriented tests | Existing Core capability; reuse via typed ports |
| Prompt Registry | No corresponding runtime module or registry path in inspected tree | Not implemented |
| Context Builder | No corresponding runtime module | Not implemented |
| Model Registry | No corresponding runtime module | Not implemented |
| AI Gateway runtime | Architecture specification only; no src/ai or equivalent implementation path | Not implemented |
| Model inference adapter | No local model-serving adapter in inspected source tree | Not implemented |
| RAG runtime | No retrieval/embedding/reranking runtime path | Not implemented |
| Agent runtime | Target architecture only; no MEDFLOW hospital runtime agent implementation in inspected tree | Not implemented |
| Tool Registry/execution gateway | No AI-specific tool registry/runtime path | Not implemented |
| AI Evaluation Engine | No AI benchmark runner or model/prompt evaluation registry | Not implemented |
| AI Observability | General Core audit and operational patterns exist; no AI-specific traces/metrics contract | Partial foundation; AI-specific work absent |
| AI security tests | General security and RLS tests exist; no AI-specific prompt-injection/tool-abuse test suite | Not implemented |
| Synthetic hospital research data | Existing synthetic demo/simulation capabilities | Reusable only after dataset governance and benchmark manifests are specified |

### README boundary

The inspected README states:
- the current demo uses synthetic in-memory data;
- role switching is not institutional authentication;
- no real patient data or clinical decisions are supported by the demo;
- no production HIS/EHR integrations are active;
- no OCR/LLM extraction is active;
- intake preview and persisted intake are synthetic-only and are not PHI ingestion endpoints.

These limitations must remain explicit until their respective release gates are satisfied.

### Package manifest

The inspected package.json identifies Node.js >=20 and direct runtime dependencies:
- jose;
- pg;
- ajv;
- ajv-formats.

No LLM SDK, inference server, embedding runtime, vector database, agent framework or evaluation framework is currently declared in the inspected branch. This is consistent with the no-premature-vendor-selection decision in ADR-014.

## 5. Separate HPSIE development-agent work

A separate open PR #34, feat: add governed MEDFLOW HPSIE specialist development agents, uses branch feat/hpsie-development-agent-governance-20261218.

It contains:
- W00–W10 GitHub custom-agent profiles;
- reusable HPSIE prompt templates;
- a development-agent governance specification;
- repository checks for agent-profile policy.

The HPSIE specification explicitly distinguishes:
1. repository development personas (GitHub custom-agent profiles); and
2. MEDFLOW runtime workers operating inside the hospital product.

These are not interchangeable. The GitHub custom-agent profiles are not a hospital runtime, do not establish a continuously running multi-agent service and are not a security sandbox. They must not be represented as implemented MEDFLOW patient-facing or operational agents.

HPSIE PR #34 is on a separate branch chain from the inspected PISET branch. Its development-governance patterns may inform the AI research process, but its files should not be copied into the hospital runtime without an explicit architecture decision.

## 6. Branch topology and integration risk

Relevant refs observed:
- main: empty tree at inspected commit.
- feat/clinical-intelligence-census-governance-current-20261219: base of PR #39.
- feat/piset-economic-epidemiological-territorial-20261221: head of PR #39.
- security/hospital-cyber-resilience-20261221: head of open PR #38.
- feat/hpsie-development-agent-governance-20261218: head of open PR #34.

Comparing current PISET branch with the security branch returned diverged, with the security branch 22 commits ahead and 91 commits behind the current PISET branch in GitHub's compare result.

The security branch is associated with open PR #38, which targets the PISET branch at an earlier base commit. The HPSIE branch is associated with open PR #34 and is also on a separate branch chain.

**Operational consequence:** do not merge PR #38, PR #34 or new AI work by assuming branch order from branch names. Reconcile current PR bases, heads, merge bases and CI first. Do not use main as a development base until the intended integration chain is deliberately restored.

## 7. Gap analysis against the AI Engineering program

| Priority | Gap | Required work |
|---|---|---|
| P0 | No AI benchmark/evaluation foundation | Define experiment manifests, synthetic datasets, evaluator contracts and regression runner |
| P0 | No Prompt Registry | Immutable prompt versions, owner, task schema, evaluation and approval metadata |
| P0 | No Context Builder | Authorization-first assembly, source lineage, trust labels, freshness and token budget |
| P0 | No AI-specific observability | Correlation IDs, model/prompt/tool versions, latency, errors, resource use and PHI-safe logging |
| P0 | AI security test gap | Cross-tenant retrieval, injection, output validation, unauthorized tool and budget-exhaustion tests |
| P1 | No Model Registry or AI Gateway runtime | Implement only after Core identity, audit, deployment and resource gates are confirmed |
| P1 | No local inference adapter | Select after hardware/workload/language/license/security benchmark |
| P1 | No RAG runtime | Benchmark lexical, vector and hybrid retrieval before choosing storage/index technology |
| P2 | No hospital runtime agent | Start with one low-risk administrative draft workflow after all P0/P1 gates |
| P2 | No multi-agent runtime | Defer until single-agent/workflow baseline proves a need |

## 8. Recommended implementation sequence

1. Preserve ADR-014 and the existing AI runtime architecture as parent constraints.
2. Complete AI-01 Prompt Engineering and Context Engineering evidence review.
3. Define AI experiment, dataset, prompt and context packet schemas.
4. Build a synthetic-only evaluation harness before model-serving integration.
5. Add Prompt Registry and Context Builder behind internal ports.
6. Add AI-specific traces and security tests.
7. Benchmark candidate local models and serving runtimes using the actual synthetic workload.
8. Add one bounded administrative extraction/draft workflow using existing Core authorization and durable workflow interfaces.
9. Run offline evaluation, shadow mode and human-assisted draft mode before any operational execution.
10. Require a separate institution-specific release decision.

## 9. No-go conditions

Do not:
- commit AI runtime implementation to main while its tree is empty;
- overwrite or merge divergent feature branches;
- treat GitHub custom-agent profiles as MEDFLOW runtime agents;
- enable LLM extraction on real patient data;
- give a model direct database, shell or unrestricted network access;
- permit model output to grant permissions or sign clinical records;
- select a vendor/model/vector database without a benchmark;
- claim production readiness from repository tests alone.

## 10. Audit conclusion

The correct next step is not to build an autonomous agent immediately. MEDFLOW already has the target governance architecture; the missing layer is the measurable AI engineering foundation: datasets, experiment manifests, prompt/context versioning, evaluation, AI-specific observability and adversarial tests.

A separate research branch was created from the inspected current PISET head for this documentation work. No application code, database schema, deployment configuration, branch merge or production setting was changed by this audit.
