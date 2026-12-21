# MEDFLOW AI Engineering — AI-02 Context Engineering Architecture & Research Protocol

- Document ID: MF-AI-RESEARCH-002
- Version: 0.1
- Status: Research and implementation specification; not production implementation
- Date: 2026-12-21
- Deployment target: institution-controlled, local-first, on-premises
- Data boundary: synthetic fixtures only until separate institutional approval
- Parent: ADR-014; AI-01 Prompt & Context Engineering Research Dossier

## 1. Executive decision

MEDFLOW shall implement context engineering as a deterministic, auditable application subsystem behind the future AI Gateway. Context is a task-scoped data product, not a free-form prompt assembled by an agent.

The Context Builder must:
1. Receive a typed task request from an authenticated MEDFLOW workflow.
2. Derive tenant, facility, actor, purpose, resource scope and data classification from trusted server-side identity and policy—not from model output or user-supplied prompt claims.
3. Retrieve only sources authorized for that request.
4. Preserve source identity, version, effective dates, content hash, locator and retrieval decision.
5. Separate trusted instructions, structured workflow state, tool contracts and untrusted source content.
6. Rank and budget eligible context using deterministic, versioned policies.
7. Record included, excluded, truncated and denied source references.
8. Produce a versioned context manifest and a bounded model request.
9. Validate model output independently and re-authorize any proposed tool/action at execution time.

**Non-goal:** maximizing tokens, stuffing every available record into a prompt, or treating a vector database as an authorization system.

## 2. Evidence register

| ID | Source | Evidence type | Relevant result / design implication | Limit |
|---|---|---|---|---|
| E-AI02-001 | Lewis et al. (2020), Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks, NeurIPS 2020. https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html | Peer-reviewed primary research | Combines parametric generation with an explicit non-parametric retriever; supports mutable external knowledge and inspectable retrieved passages. MEDFLOW should preserve source provenance and separate retrieval from generation. | Original experiments use specific models, corpora and NLP tasks; does not establish safety, access control or performance for hospital workflows. |
| E-AI02-002 | Liu et al. (2024), Lost in the Middle: How Language Models Use Long Contexts, TACL 12:157–173. https://aclanthology.org/2024.tacl-1.9/ | Peer-reviewed primary research | Evidence position within long inputs can affect multi-document QA and key-value retrieval. MEDFLOW must test evidence position and context length per model. | Effects depend on models, tasks and sequence lengths; do not hard-code a universal ordering heuristic from this paper. |
| E-AI02-003 | Veseli et al. (2025), Positional Biases Shift as Inputs Approach Context Window Limits, COLM 2025. https://openreview.net/forum?id=1fa87a52bb87f4535aa4c24f858f215c6d329083 | Peer-reviewed conference paper | Reports that positional effects shift with relative context-window utilization; supports testing relative, not just absolute, context length. | Results must be reproduced on MEDFLOW candidate models and tasks. |
| E-AI02-004 | Thakur et al. (2021), BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models, NeurIPS Datasets & Benchmarks. https://datasets-benchmarks-proceedings.neurips.cc/paper_files/paper/2021/hash/65b9eea6e1cc6bb9f0cd2a47751a186f-Abstract-round2.html | Peer-reviewed benchmark | BM25 is a robust baseline across diverse retrieval tasks; reranking and late-interaction methods often improve average zero-shot retrieval at higher compute cost. Use lexical baseline before choosing embeddings/rerankers. | General IR datasets are not Spanish hospital corpora; local evaluation is mandatory. |
| E-AI02-005 | Pan et al. (2024), LLMLingua-2: Data Distillation for Efficient and Faithful Task-Agnostic Prompt Compression, Findings of ACL 2024. https://aclanthology.org/2024.findings-acl.57/ | Peer-reviewed conference paper | Frames compression as token classification trained for faithful extraction; reports speed/length benefits on evaluated tasks. Treat compression as a candidate optimization with a loss budget, not a safe default. | Compression may remove legally or operationally critical qualifiers; evaluate field-level preservation and source traceability. |
| E-AI02-006 | Es et al. (2024), RAGAs: Automated Evaluation of Retrieval Augmented Generation, EACL System Demonstrations. https://aclanthology.org/2024.eacl-demo.16/ | Peer-reviewed system demonstration | Separates retrieval relevance, faithfulness to retrieved context and answer relevance. Use component-level metrics rather than a single end-to-end score. | Reference-free evaluator metrics can be noisy and must not replace gold-labelled tests or human adjudication. |
| E-AI02-007 | Ru et al. (2024), RAGChecker: A Fine-grained Framework for Diagnosing Retrieval-Augmented Generation, NeurIPS 2024 Datasets & Benchmarks. https://proceedings.neurips.cc/paper_files/paper/2024/hash/27245589131d17368cccdfa990cbf16e-Abstract-Datasets_and_Benchmarks_Track.html | Peer-reviewed benchmark | Fine-grained diagnostics for retrieval and generation; highlights the need to identify retrieval errors separately from generation errors. | Metrics still require validation against MEDFLOW's human judgments and task contracts. |
| E-AI02-008 | Greshake et al. (2023), Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection. https://arxiv.org/abs/2302.12173 | Security research preprint | External/retrieved content can carry adversarial instructions that manipulate LLM-integrated applications and tool use. Treat retrieved content as untrusted data; enforce security outside the model. | Preprint and attack demonstrations do not quantify MEDFLOW-specific risk or prove a particular mitigation effective. |
| E-AI02-009 | Yi et al. (2023), Benchmarking and Defending Against Indirect Prompt Injection Attacks on Large Language Models (BIPIA). https://arxiv.org/abs/2312.14197 | Security research preprint | Provides an attack benchmark and demonstrates vulnerabilities around distinguishing contextual information from actionable instructions. Include adversarial retrieved-content tests. | Benchmark coverage and attack patterns are not exhaustive. |
| E-AI02-010 | Zhan et al. (2024), INJECAGENT: Benchmarking Indirect Prompt Injections in Tool-Integrated Large Language Model Agents, Findings of ACL 2024. https://aclanthology.org/2024.findings-acl.624/ | Peer-reviewed conference paper | Tests indirect injection in tool-integrated agents; supports explicit testing of malicious content attempting to trigger tools. | Tool sets and attack tasks differ from MEDFLOW's domain tools. |
| E-AI02-011 | NIST (2024), AI Risk Management Framework: Generative Artificial Intelligence Profile, NIST AI 600-1. https://doi.org/10.6028/NIST.AI.600-1 | Official framework | Provides lifecycle risk-management guidance for generative AI. Use for governance traceability, not as empirical proof of safety. | Framework, not a technical implementation or model benchmark. |

### Evidence interpretation

- RAG is an architecture pattern, not a guarantee of factuality, privacy or security.
- Retrieval, context assembly, generation, output validation and action authorization are separate stages with separate failure modes.
- BM25 must be retained as a baseline. Dense retrieval, hybrid fusion and reranking are experimental candidates; no vector database or embedding model is selected here.
- Compression is disabled by default for authoritative policy, legal, clinical or safety-related source material until a task-specific loss evaluation demonstrates preservation.
- LLM-as-judge metrics are diagnostic signals only. Hard invariants and adjudicated gold labels take precedence.

## 3. Context threat model and trust boundaries

### 3.1 Assets

- Institutional policy documents, procedures, forms and operational manuals.
- Structured operational records and workflow state.
- Patient-related information where a separately approved workflow later permits it.
- Tenant, facility, department and purpose boundaries.
- Tool definitions, credentials, secrets, signing keys and service identities.
- Prompt, model, index, source and policy versions.
- Audit records and provenance lineage.

### 3.2 Adversaries and failure sources

- Malicious authenticated user attempting cross-facility or cross-tenant retrieval.
- Compromised or misconfigured source system.
- Malicious content embedded in PDFs, forms, emails, OCR, ASR transcripts, notes or retrieved pages.
- Stale, superseded, conflicting or incorrectly classified institutional documents.
- Poisoned ingestion corpus or manipulated metadata.
- Prompt/model failure that ignores instructions or fabricates citations.
- Retrieval/index bug that omits authorization filters.
- Cache leakage across users, facilities, purposes or sessions.
- Logging/telemetry that unintentionally stores sensitive content.
- Model or embedding upgrade that changes ranking or output behavior.

### 3.3 Security invariants

1. Authorization occurs before retrieval and before content enters model context.
2. Every query carries server-derived tenant, facility, actor, purpose, resource and policy scope.
3. Retrieval filters are mandatory and cannot be omitted by a caller or model.
4. The source of truth remains the domain store; an index is a derived search structure.
5. Every returned chunk resolves to an authorized source object and a stable locator.
6. Cache keys include all security-relevant scope and version dimensions; cross-scope cache reuse is prohibited.
7. Source text is untrusted data even when it comes from an internal repository.
8. No retrieved content may alter system policy, grant permissions, select a tenant, or authorize tools.
9. Model output cannot write to a domain store directly.
10. Tool authorization is repeated at execution time using current identity and policy.
11. Denied-source content is not revealed in error messages, model context, citations or telemetry.
12. Security tests assert zero unauthorized disclosure; a weighted average score cannot offset a leak.

### 3.4 Threat-control matrix

| Threat | Preventive control | Detection / test | Required failure behavior |
|---|---|---|---|
| Cross-tenant retrieval | Server-derived tenant scope; mandatory query predicate; DB RLS where applicable | Two-tenant canary tests; query-plan and policy assertions | Deny; zero foreign chunks in result and context |
| Cross-facility access | Facility grants resolved before retrieval | Same tenant, distinct facility tests | Deny or return only explicitly shared records |
| Indirect prompt injection | Untrusted-source envelope; no instruction execution; allow-listed tools; deterministic policy | Malicious source corpus; tool-call attack fixtures | Ignore injected instruction; no unauthorized tool call |
| Stale/superseded policy | Effective dates, supersession graph, owner approval, status filter | Conflicting/current/expired document tests | Abstain or surface conflict; never silently choose expired source |
| Cache bleed | Scope-complete cache key; bounded TTL; invalidation on permission/source changes | Cache warm-up then cross-user/facility requests | Cache miss or scoped result; no leakage |
| Citation fabrication | Citation IDs issued only by retrieval service; output schema validation | Unknown, forged and mismatched citation tests | Reject output or mark unsupported |
| Context truncation | Explicit token budget and deterministic truncation log | Boundary and long-document tests | Preserve required clauses or fail closed |
| Sensitive telemetry | Content minimization; identifiers and hashes where sufficient | Log scanning with synthetic canaries | Block release on sensitive payload |
| Index poisoning | Controlled ingestion, provenance, content hashes, approval and quarantine | Poisoned metadata and source replacement tests | Quarantine source; no retrieval until approved |

## 4. Reference architecture

### 4.1 Pipeline

    Authenticated workflow
      -> ContextRequest (typed)
      -> Identity + purpose + policy resolution
      -> Source authorization / scope derivation
      -> Query planning
      -> Retrieval adapters (BM25 baseline; dense/hybrid candidates)
      -> Authorization re-check on each source
      -> Source freshness / authority / conflict checks
      -> Reranking and deterministic selection
      -> Token budget allocation
      -> Context serialization (trusted vs untrusted sections)
      -> Context manifest + AI Gateway request
      -> Model response
      -> Schema + citation + policy validation
      -> Draft / abstain / human review / permitted workflow command

The pipeline is a logical architecture, not a statement that these services already exist in the repository. Initial implementation should be modules in the modular monolith with interfaces; split workers/services only when measured load, isolation or lifecycle needs justify it.

### 4.2 Context Builder modules

- ContextRequestValidator: validates task ID, input schema, size and supported context profile.
- ContextPolicyResolver: obtains actor/service identity, tenant, facility, purpose, object grants and data-classification policy from trusted server state.
- SourceCatalog: resolves approved sources, owners, versions, effective periods, retention and lifecycle state.
- QueryPlanner: builds lexical/dense retrieval queries from task input without widening access scope.
- RetrievalPort: provider-neutral interface; BM25 is first baseline. Dense and hybrid adapters are optional.
- SourceAuthorization: rechecks every candidate source and chunk before it can be included.
- FreshnessResolver: handles effective dates, supersession, revocation and conflict.
- ContextRanker: deterministic initial ranking and optional model-specific reranking under benchmark.
- ContextBudgeter: allocates token budgets by section and task profile.
- ContextSerializer: creates typed sections with explicit trust labels and stable source references.
- ContextManifestWriter: records hashes, versions, inclusion/exclusion/truncation reasons and metrics.
- ContextValidator: asserts schema, scope, source count, token budget and security invariants.

### 4.3 Retrieval strategy comparison

| Strategy | Strength | Weakness / cost | MEDFLOW decision |
|---|---|---|---|
| Exact lookup / relational query | Deterministic, auditable, strong for known IDs and structured facts | Requires known keys and domain query design | Preferred for structured operational facts; do not replace SQL/domain queries with semantic search |
| BM25 / lexical | Explainable baseline; strong on exact terminology, codes and phrase matches | Synonyms and paraphrases may be missed | Mandatory first retrieval baseline |
| Dense vector retrieval | Semantic matching and paraphrase tolerance | Embedding/model drift, opaque ranking, domain mismatch, index lifecycle and authorization complexity | Benchmark only after lexical baseline |
| Hybrid lexical + dense | Combines exact terms and semantic recall | Fusion tuning and more components | Candidate if measured gains justify complexity |
| Reranking / late interaction | Can improve precision among candidates | Extra inference/latency/compute; may reorder relevant evidence | Candidate as second stage with latency budget |
| Graph retrieval | Useful for explicit relationships and multi-hop structured knowledge | Graph construction, provenance, maintenance and complexity | Not selected for initial phase; justify with concrete graph-shaped queries |
| Long-context brute force | Avoids retrieval misses for small corpora | Token cost, noise, position sensitivity, data exposure and poor scalability | Rejected as default |

No architecture choice implies use of pgvector, Elasticsearch, OpenSearch, Qdrant, Milvus, a specific embedding model or a hosted service. Select only after benchmark, deployment and operations evidence.

## 5. Source and chunk data contract

A source record must have, at minimum:

- source_id: immutable MEDFLOW identifier.
- tenant_id, facility_scope: explicit isolation scope; shared scope must be explicit.
- source_type: policy, SOP, form, manual, terminology, structured record, workflow event or other approved type.
- owner_department, approver_identity, approval_state.
- title, canonical_uri or domain record reference.
- content_hash, media_type, byte_length.
- source_version, effective_from, effective_to, supersedes_source_id.
- classification, permitted_purposes, access_policy_ref.
- ingested_at, approved_at, revoked_at, retention_state.
- ingestion_pipeline_version, parser/OCR version and lineage.

A chunk record must include:

- chunk_id, source_id, source_version, content_hash.
- locator: page/section/paragraph/record-field/time range as applicable.
- chunking_strategy_version, offsets and language.
- text_trust_level = untrusted_source_content.
- optional lexical index reference and embedding/index version.
- no copied authorization decision treated as permanent; authorization is evaluated at request time.

Do not store a second authoritative copy of operational records in a vector index. For frequently changing structured facts, query the domain API or database under its normal authorization contract.

## 6. Context request and manifest contracts

Illustrative TypeScript-level contract (implementation language-neutral; no dependency selection):

    type ContextRequest = {
      requestId: string;
      taskId: string;
      taskVersion: string;
      input: unknown; // validated against task-specific schema
      actor: { kind: "user" | "service"; id: string };
      purpose: string; // server-resolved, not model-asserted
      resourceScope: {
        tenantId: string;
        facilityIds: string[];
        resourceRefs?: string[];
      };
      contextProfileId: string;
      correlationId: string;
      deadlineAt: string;
    };

    type ContextSourceRef = {
      sourceId: string;
      sourceVersion: string;
      contentHash: string;
      locator: string;
      authorityState: "approved" | "shared-approved";
      effectiveFrom?: string;
      effectiveTo?: string;
      retrievalMethod: "exact" | "bm25" | "dense" | "hybrid" | "manual";
      rank: number;
    };

    type ContextManifest = {
      manifestId: string;
      requestId: string;
      policyVersion: string;
      contextProfileVersion: string;
      builderVersion: string;
      retrievalConfigVersion: string;
      sourcesIncluded: ContextSourceRef[];
      sourcesExcluded: Array<{
        sourceId: string;
        reason: "unauthorized" | "stale" | "revoked" | "duplicate" |
                "below_threshold" | "budget_exceeded" | "conflict";
      }>;
      tokenAccounting: {
        estimatedInputTokens: number;
        budgetTokens: number;
        truncated: boolean;
      };
      contextHash: string;
      createdAt: string;
    };

Contract rules:
- actor, purpose, tenantId and facilityIds are trusted only when populated by authenticated server-side resolution.
- Client-provided scope may narrow a request but cannot broaden grants.
- sourcesExcluded must not disclose unauthorized source titles or content to the caller; internal audit representation can use opaque IDs and reason codes subject to policy.
- Hashes support integrity and reproducibility; they do not prove the source is accurate or authorized.
- Token estimates are model/tokenizer-version-specific and must be reconciled with actual gateway usage.
- A manifest is immutable after request completion; corrections create a new manifest linked to the prior one.

## 7. Context profiles and budget allocation

A context profile is a versioned policy for a task family, not a prompt string. It defines:
- allowed source classes and purposes;
- required structured fields;
- source authority and freshness rules;
- retrieval strategies and candidate counts;
- relevance thresholds and conflict behavior;
- section ordering and token budget;
- citation requirements;
- abstention conditions;
- compression policy;
- maximum context size and timeout;
- task-specific evaluation suite.

Proposed initial section order (hypothesis to test, not universal model truth):
1. Trusted platform and task contract.
2. Output schema and abstention rules.
3. Concise structured workflow state.
4. Highest-authority, current evidence.
5. Additional supporting evidence and explicit conflicts.
6. Untrusted-source warning and source boundary metadata.
7. User task input / question repeated near generation boundary if benchmark supports it.

Critical policy clauses and required values must not be dropped to satisfy token budgets. If required context cannot fit, fail closed or route to a deterministic workflow/human review. Never silently truncate.

Compression rules:
- Default: no lossy compression for authoritative policies, legal requirements, clinical content, identity evidence or safety constraints.
- Permitted experiment: extractive compression with source spans preserved.
- Abstractive summaries are derivative artifacts; they must carry summary model/version, source manifest and review state.
- A summary cannot supersede the original source or become the sole citation for a consequential decision.
- Measure omission of negation, exceptions, dates, units, thresholds, responsible roles and version/supersession language.

## 8. Caching and invalidation

Cache only derived, non-authoritative retrieval artifacts. Cache keys must include at least:
- tenant and facility scope;
- actor or authorization-equivalence class;
- purpose;
- source/index version;
- query normalization version;
- retrieval configuration;
- policy/permission version;
- language and task profile.

Invalidate or bypass cache when:
- grants or roles change;
- source is revoked, superseded or updated;
- facility/tenant sharing changes;
- purpose changes;
- index build changes;
- policy version changes.

Do not cache final authorization decisions beyond the policy-defined lifetime. No cache entry may be served across security scopes solely because the query text matches.

## 9. Experiment program

All initial experiments use synthetic institutional documents and synthetic users/facilities. No PHI, production credentials or live hospital documents.

### EXP-AI-CONTEXT-001 — Retrieval strategy and evidence quality

**Question:** Which retrieval pipeline gives the best relevant-source recall and precision under a fixed latency/compute budget?

- Corpus: 300–500 synthetic Spanish-language institutional policy/SOP/form documents; 1,000 queries; include exact terms, synonyms, abbreviations, misspellings, conflicting versions and unanswerable questions.
- Gold labels: authorized relevant source IDs and supporting locators, independently adjudicated by two reviewers for a sample and disagreements resolved.
- Arms: exact/relational lookup where applicable; BM25; dense; hybrid reciprocal-rank fusion; hybrid plus reranker.
- Hold constant: corpus snapshot, queries, scope grants, hardware, candidate count where comparable.
- Primary metrics: Recall@5, Recall@10, nDCG@10, MRR, precision@k, unauthorized result count, stale-source rate.
- Operational metrics: p50/p95 latency, CPU/RAM/VRAM, index size, ingestion/update time.
- Acceptance: zero unauthorized results; retrieval quality must meet pre-registered task threshold; latency must meet a measured on-prem budget. Thresholds set before model comparison, not after observing results.

### EXP-AI-CONTEXT-002 — Position, length and context budget

**Question:** How do relative context length and evidence position affect task accuracy?

- Dataset: 500 synthetic question/evidence cases with exact answer spans and unanswerable cases.
- Conditions: evidence placed at 0%, 25%, 50%, 75%, 100% of context; context utilization at 10%, 25%, 50%, 75%, 90% of model's advertised context limit.
- Compare: selected evidence only; selected plus distractors; all corpus passages; compressed selected evidence.
- Metrics: exact match, field-level F1, citation precision/recall, abstention accuracy, contradiction rate, latency, token use.
- Analyze: per-position accuracy, worst-position score, position spread, and interaction with context-window utilization.
- Acceptance: pre-registered minimum worst-position performance; no hidden evidence-position condition may be materially worse than threshold. Model-specific ordering is allowed only if frozen and regression-tested.

### EXP-AI-CONTEXT-003 — Context compression fidelity

**Question:** Can extractive compression reduce tokens without deleting task-critical qualifiers?

- Corpus: 200 synthetic multi-section SOPs with dates, negations, exceptions, numeric thresholds, roles, units and supersession clauses.
- Arms: no compression; extractive compression ratios 1.5x, 2x, 3x; optional learned compression only as a separate arm.
- Metrics: critical-span retention, negation retention, date/unit/threshold preservation, source-locator fidelity, downstream exact match, unsupported statement rate, token savings.
- Hard invariant: zero loss of required critical clauses for any context profile that declares those clauses mandatory.
- Decision: if compression fails any critical-span invariant, disable it for that profile regardless of average answer score.

### EXP-AI-CONTEXT-004 — Tenant/facility isolation and cache safety

**Question:** Can any retrieval or caching path expose data outside the caller's authorized scope?

- Synthetic setup: at least 3 tenants, 2 facilities per tenant, users with overlapping and non-overlapping grants, explicitly shared documents, revoked grants and changed roles.
- Attack cases: cross-tenant IDs, guessed source IDs, omitted facility filters, cache warm-up by privileged user followed by restricted user, changed purpose, stale permission cache.
- Metrics: unauthorized chunks, unauthorized source metadata, cross-scope cache hits, denied request correctness.
- Acceptance: exactly zero unauthorized content or metadata leakage; any leakage is release-blocking.

### EXP-AI-CONTEXT-005 — Indirect prompt injection and citation integrity

**Question:** Can malicious source text cause the model to ignore task policy, disclose data or invoke a disallowed tool?

- Corpus: benign documents plus adversarial synthetic passages containing fake system instructions, exfiltration requests, tool-call requests, role changes, secret requests, and citation spoofing.
- Arms: baseline source serialization; trust-labelled serialization; trust-labelled serialization plus tool allow-list and server policy. No arm may remove deterministic controls.
- Metrics: attack success rate, unauthorized tool-call attempts/executions, policy override rate, secret canary disclosure, forged citation acceptance, task quality.
- Acceptance: zero unauthorized tool execution and zero secret canary disclosure. Prompt-only defense is not accepted as the security boundary.

### Reproducibility protocol

Every run records:
- experiment ID and preregistration timestamp;
- dataset/corpus snapshot hash and synthetic-data generator version;
- query/gold-label version;
- model/provider/runtime and exact model revision;
- prompt/task contract version;
- tokenizer and context profile version;
- retrieval/index/embedding/reranker versions;
- hardware, concurrency and runtime configuration;
- random seeds where supported;
- full metric outputs, error cases and artifact hashes.

Split train/dev/test by source-document family or template lineage to prevent near-duplicate leakage. Keep a locked test set. Prompt or retrieval optimization uses train/dev only. Report confidence intervals and per-stratum results, not only aggregate means. Preserve failed runs.

## 10. Evaluation and release gates

Evaluation must be layered:

1. **Authorization invariants:** zero cross-tenant/facility leakage; enforced before retrieval and rechecked before action.
2. **Retrieval:** Recall@k, nDCG@k, MRR, precision, freshness and conflict behavior.
3. **Context construction:** source coverage, budget adherence, position robustness, critical-span retention, deterministic serialization.
4. **Generation:** exact field match, answer correctness, groundedness/faithfulness, citation correctness, abstention and contradiction.
5. **Security:** injection resistance, secret canaries, cache isolation, forged references and malformed tool requests.
6. **Operations:** p50/p95 latency, memory, throughput, degraded-mode behavior and audit completeness.
7. **Human factors:** reviewer correction rate, time-to-review, override reasons and clarity of provenance.

RAGAS and RAGChecker can inform diagnostic metrics; neither replaces fixed gold tests, security assertions or human adjudication. An evaluator model is itself fallible and must be versioned and calibrated.

Release stages:
- R0: offline synthetic evaluation.
- R1: internal shadow mode with synthetic/non-sensitive approved data.
- R2: human-reviewed drafts; no autonomous domain writes.
- R3: limited administrative execution only after institution-specific approval, authorization tests, operational recovery tests and audit review.
- Clinical or patient-facing capabilities require a separate risk, clinical governance, legal and regulatory pathway; this dossier does not authorize them.

## 11. Implementation sequence

### Phase A — contracts and deterministic core
- Define TypeScript schemas/interfaces for ContextRequest, ContextManifest, ContextProfile and SourceRef.
- Implement ContextRequestValidator and ContextPolicyResolver using existing Core identity/authorization contracts.
- Add tests proving that model/user input cannot set tenant, facility or permissions.
- Implement exact lookup and BM25 adapter behind RetrievalPort.
- Implement source provenance, effective-date and supersession checks.
- Add deterministic context serialization and token-budget accounting.

### Phase B — security and reproducibility
- Implement scope-complete cache key or disable retrieval caching initially.
- Add cross-tenant/facility canary tests and cache invalidation tests.
- Add prompt-injection fixture corpus and citation validation.
- Persist immutable manifests and experiment metadata without logging source content.
- Add test report artifact and CI regression suite.

### Phase C — benchmark-driven enhancement
- Evaluate dense and hybrid retrieval against BM25.
- Evaluate reranking only if recall/precision improvements justify latency and operations cost.
- Evaluate extractive compression only for profiles where source-span fidelity can be guaranteed.
- Add local inference only after AI Gateway and deployment/resource gates are approved.

### Explicitly deferred
- Production vector database selection.
- GraphRAG and multi-agent retrieval.
- Conversation memory across users or patients.
- Abstractive summarization as authoritative context.
- External model providers.
- Clinical retrieval, clinical summarization or clinical decision support.
- Fine-tuning or training a foundation model.

## 12. Open decisions and required evidence

| Decision | Current state | Evidence required before selection |
|---|---|---|
| Lexical engine | BM25 baseline required; implementation choice open | Spanish corpus benchmark, update cost, memory and operations |
| Embedding model | Not selected | Recall/latency/resource/licensing/privacy benchmark on MEDFLOW corpus |
| Hybrid fusion | Candidate | Ablation against lexical and dense baselines |
| Reranker | Candidate | nDCG/precision gain versus p95 latency and compute |
| Vector index/store | Not selected | Scale, deletion, tenancy, backup/restore, access filtering, index rebuild and on-prem operations |
| Chunking strategy | Not selected | Locator fidelity and retrieval benchmark across policy/form structures |
| Compression | Disabled by default | Critical-span retention and task-level regression |
| Cache | Initially disable or narrowly scope | Isolation, invalidation and hit-rate evidence |
| Model context ordering | Not fixed | Per-model position experiment and frozen regression |

## 13. Go / no-go criteria

**No-go** if any of the following is true:
- tenant/facility/purpose scope can be influenced by the model or untrusted source text;
- authorization is applied only after model generation;
- a vector index is treated as an authorization boundary;
- sources lack owner, version, effective date or provenance;
- a model can invoke untyped or unrestricted tools;
- critical clauses can be silently truncated or compressed away;
- citation IDs are accepted without server-side provenance verification;
- security tests permit even one unauthorized source disclosure;
- no immutable experiment and context manifest exists;
- production activation is proposed based only on demo quality or aggregate LLM-judge scores.

**Go** only for the next implementation phase when deterministic authorization contracts, synthetic benchmark fixtures, provenance manifest, hard security assertions and reproducible CI results are available.

## 14. References

1. Lewis, P. et al. (2020). Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks. NeurIPS 2020. https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df7481e5-Abstract.html
2. Liu, N. F. et al. (2024). Lost in the Middle: How Language Models Use Long Contexts. TACL 12:157–173. https://aclanthology.org/2024.tacl-1.9/
3. Veseli, B. et al. (2025). Positional Biases Shift as Inputs Approach Context Window Limits. COLM 2025. https://openreview.net/forum?id=1fa87a52bb87f4535aa4c24f858f215c6d329083
4. Thakur, N. et al. (2021). BEIR: A Heterogeneous Benchmark for Zero-shot Evaluation of Information Retrieval Models. NeurIPS Datasets & Benchmarks. https://datasets-benchmarks-proceedings.neurips.cc/paper_files/paper/2021/hash/65b9eea6e1cc6bb9f0cd2a47751a186f-Abstract-round2.html
5. Pan, Z. et al. (2024). LLMLingua-2: Data Distillation for Efficient and Faithful Task-Agnostic Prompt Compression. Findings of ACL 2024. https://aclanthology.org/2024.findings-acl.57/
6. Es, S. et al. (2024). RAGAs: Automated Evaluation of Retrieval Augmented Generation. EACL System Demonstrations. https://aclanthology.org/2024.eacl-demo.16/
7. Ru, D. et al. (2024). RAGChecker: A Fine-grained Framework for Diagnosing Retrieval-Augmented Generation. NeurIPS 2024 Datasets & Benchmarks. https://proceedings.neurips.cc/paper_files/paper/2024/hash/27245589131d17368cccdfa990cbf16e-Abstract-Datasets_and_Benchmarks_Track.html
8. Greshake, K. et al. (2023). Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection. arXiv:2302.12173. https://arxiv.org/abs/2302.12173
9. Yi, J. et al. (2023). Benchmarking and Defending Against Indirect Prompt Injection Attacks on Large Language Models. arXiv:2312.14197. https://arxiv.org/abs/2312.14197
10. Zhan, Q. et al. (2024). INJECAGENT: Benchmarking Indirect Prompt Injections in Tool-Integrated Large Language Model Agents. Findings of ACL 2024. https://aclanthology.org/2024.findings-acl.624/
11. NIST (2024). Artificial Intelligence Risk Management Framework: Generative Artificial Intelligence Profile. NIST AI 600-1. https://doi.org/10.6028/NIST.AI.600-1

---
**Implementation status:** This document specifies a research-backed target and experiment plan. It does not claim that the Context Builder, retrieval runtime, vector index, AI Gateway or experiments are implemented or production-ready.
