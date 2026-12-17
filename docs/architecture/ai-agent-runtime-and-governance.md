# MEDFLOW — AI Agent Runtime and Governance Architecture

**Status:** Target architecture; implementation is gated by the delivery roadmap  
**Deployment:** Institution-controlled, local-first, on-premises  
**Architecture:** Modular monolith with isolated workers and replaceable model adapters  
**Related decision:** ADR-014 — Governed Agentic and Institution-Controlled AI

## 1. Purpose

This document defines how MEDFLOW may use language models, multimodal extraction, retrieval and bounded agents without weakening institutional data custody, domain ownership, security, clinical authority or workflow reliability.

AI is a platform capability. It does not become a source of truth, a substitute for domain logic or an independent permission system.

## 2. Architectural invariants

1. PostgreSQL/domain records remain the source of truth. Model output is untrusted candidate content.
2. Every read and write is authorized by the server under institutional identity, tenant, facility, purpose, role, resource and policy context.
3. Agents invoke typed application use cases. They do not receive raw database credentials, arbitrary SQL, shell access, unrestricted HTTP or direct domain-table writes.
4. Deterministic policy and safety checks run outside the model and can deny or require approval regardless of generated output.
5. No identifiable/sensitive patient data is sent to an external model provider by default.
6. Core workflows remain usable on the hospital LAN when internet egress and external model services are unavailable.
7. Human review and attestation are separate from model confidence. A model cannot impersonate a human or generate a valid clinical signature.
8. Every consequential action is attributable, idempotent, auditable and recoverable.
9. Retrieval is permission-filtered before content is passed to the model; a prompt instruction cannot widen access.
10. Models, prompts, tools, policies, schemas and evaluations are versioned.

## 3. Logical components

### 3.1 MEDFLOW AI Gateway

An internal, provider-neutral application boundary that:
- authenticates the calling workflow/service identity;
- resolves permitted data classification and deployment policy;
- selects an approved local model or approved external adapter;
- applies request/response limits, timeouts, budget limits and concurrency controls;
- records model/provider/version, task, policy and timing metadata;
- returns structured outputs validated against a declared schema;
- handles timeout, unavailable model and fallback as explicit states.

This is a MEDFLOW abstraction, not a dependency on Vercel AI Gateway or any other hosted gateway. Provider-specific libraries belong behind adapters and must be version-pinned and documented when implemented.

### 3.2 Model runtime adapters

Initial interface families:
- `LocalInferenceAdapter`: institution-controlled inference endpoint/runtime.
- `ExternalInferenceAdapter`: disabled unless the institution explicitly approves provider, data class, region, retention, logging and contract.
- `EmbeddingAdapter`: optional and selected only after retrieval benchmarks.
- `OCRAdapter` / `ASRAdapter`: replaceable deterministic or ML extraction interfaces.

The first release does not require a particular model, provider, vector database, inference server, agent framework or GPU. Select these through measured workload, language, accuracy, latency, memory, licensing, support and security evaluation. Do not train a foundation model from scratch as an initial dependency.

### 3.3 Retrieval and institutional knowledge

Retrieval sources can include approved protocols, forms, manuals, terminology, operational procedures and authorized records. Each source has:
- institutional owner and approved purpose;
- tenant/facility and role/attribute access policy;
- version, effective date and supersession status;
- content hash and ingestion lineage;
- source citation/locator;
- retention and deletion rules.

Enforce access filtering before retrieval results enter model context. Re-check authorization before opening linked records. Retrieved content is data, not executable instruction. Documents must be treated as untrusted input and protected against prompt injection.

A vector index, if later justified, is a search index—not the source of truth or an authorization boundary. Every retrieved chunk must map back to a governed source and access decision.

## 4. Multimodal capture and evidence contract

The capture pipeline accepts only institution-approved formats and channels.

For each original artifact, record as policy permits:
- artifact ID and tenant/facility/purpose;
- source system, record ID and version;
- received/observed timestamps and actor/service identity;
- media type, size, cryptographic hash and storage reference;
- custody, retention and deletion status;
- parser/extractor/model and version;
- transformation history and derivative-to-source relationship.

For each extracted field, record:
- target domain and field key;
- candidate value and normalized value separately;
- original value/unit and normalized unit where relevant;
- source artifact ID and page/region/time span;
- extraction method and version;
- task-specific confidence or quality indicators, only when validated;
- missing/uncertain/conflicting status;
- review state, reviewer identity, decision and timestamp;
- correction/amendment lineage.

Required states must distinguish at minimum: `candidate`, `pending_review`, `accepted`, `rejected`, `conflict`, `unavailable` and `superseded`. Final state names and contracts must be reconciled with existing v1 schemas before implementation.

Do not collapse missing, not assessed, negative, unreadable and conflicting values. Do not normalize away the source representation. Do not use an extracted name or demographic attribute as a standalone patient-identity match.

### Current implementation boundary

The current ADT auto-fill interface deterministically prepopulates values from a synthetic in-memory registry. The structured JSON source adapter is a synthetic-only transient preview. Neither persists source media, performs OCR/ASR/LLM extraction, resolves real patient identity, updates PostgreSQL or represents a production HIS/EHR connector. This architecture does not change those facts.

## 5. Agent model and tool contract

An agent is a bounded worker participating in a versioned workflow. It has:
- stable agent ID and version;
- purpose and supported task types;
- scoped service identity;
- explicit input/output JSON Schemas;
- allow-listed tools and input constraints;
- allowed and prohibited action classes;
- timeout, token/compute budget and retry policy;
- model and prompt configuration version;
- evaluation status and rollout state;
- escalation and human-approval requirements.

A tool must be a domain-owned application command/query, for example:
- retrieve an authorized admission candidate;
- prepare a draft form;
- list available beds for a permitted facility;
- create a task using a validated workflow;
- submit a candidate for human review.

Tools must not expose arbitrary table mutation. Domain commands revalidate authority and business invariants at execution time; the fact that an agent was permitted to call a tool earlier does not grant permanent authority.

### Action decision classes

The policy layer returns one of:
- `deny`: the action is prohibited or authorization is absent;
- `defer`: required information, freshness or approval is missing;
- `recommend`: present a recommendation; do not execute;
- `draft`: create an unapproved candidate;
- `execute`: execute a permitted, bounded and reversible operation;
- `human_approval`: pause for an authenticated authorized person.

The decision record includes actor/service identity, requested action, target object, policy version, input references/freshness, model/tool versions where relevant, reason codes, approval requirement, idempotency key and audit reference.

A confidence score is not a policy decision. Missing or stale information cannot increase authority. A retry must not create duplicate side effects.

## 6. Durable orchestration

Agent execution belongs inside the durable workflow/event model:
- trigger from an authenticated command or versioned event;
- create a workflow/task record before long-running work;
- use outbox/inbox and idempotency for external effects;
- bound retries and backoff;
- persist checkpoints and terminal states;
- expose timeout, cancellation, dead-letter and manual-replay paths;
- keep correlation and causation IDs;
- record human approval as a separate authenticated event;
- recover after process restart without replaying committed business effects.

Do not begin with an unbounded autonomous agent loop. Use short, bounded model/tool steps within an explicit workflow state machine. A later broker or separately deployed worker requires measured need and an ADR.

## 7. Safety, security and prompt-injection controls

- Deny-by-default access and per-tool authorization.
- Tenant, facility and purpose filters at query and retrieval boundaries.
- No model-controlled role, tenant, facility or permission claims.
- No secrets in prompt context, logs, traces or model output.
- Treat documents, messages, websites and retrieved chunks as untrusted data.
- Separate instructions from source content; ignore embedded instructions that attempt to change policy or call tools.
- Validate all structured output and tool arguments server-side.
- Bound input size, output size, recursion, tool count, time, concurrency and spend.
- Require explicit approval for identity adjudication, clinical record approval, consequential resource allocation, procurement and finance commitments.
- PHI-safe logs: log identifiers and operational metadata only where authorized; keep source content out of ordinary telemetry.
- Protect model files, adapters, inference endpoints, signing keys and software supply chain.
- Support institution-controlled kill switch, model disablement and adapter revocation.

No agent may autonomously diagnose, prescribe, treat, override triage or clinically sign. Clinical decision-support use requires an intended-use statement, clinical governance, task-specific validation, monitoring and regulatory assessment before activation.

## 8. Model and agent evaluation lifecycle

Every production-candidate model/agent needs an evaluation record covering:
- intended task and prohibited uses;
- representative, versioned evaluation dataset with lawful purpose and access;
- exact model, prompt, tool, schema and policy versions;
- task-level accuracy and error taxonomy;
- calibration where confidence is exposed;
- subgroup and language performance where relevant;
- hallucination, omission, extraction and normalization failure modes;
- robustness to malformed inputs, out-of-distribution cases and prompt injection;
- latency, compute/memory, throughput and cost;
- human acceptance, correction, override and escalation rates;
- drift monitoring, release threshold, rollback and re-evaluation triggers.

Rollout sequence:
1. disabled/prototype;
2. offline evaluation on synthetic or specifically authorized data;
3. shadow mode without operational side effects;
4. human-assisted draft mode;
5. limited administrative execution under approved policy;
6. broader deployment only after institution-specific acceptance.

A passing software test suite does not prove model accuracy, clinical safety, legal compliance or real-world effectiveness.

## 9. Digital twin and simulation boundary

Use the current simulation-first engineering laboratory as the starting point. A digital-twin programme must progress through:
1. validated event definitions and operational source ownership;
2. descriptive operational state model;
3. discrete-event simulation with measured local arrival/service distributions;
4. comparison of simulated and observed outcomes;
5. live operational twin with freshness and uncertainty;
6. scenario analysis and human-reviewed optimization.

Do not label a dashboard or uncalibrated simulation a validated digital twin. Do not create patient-specific physiological simulations as part of the hospital operations MVP. Keep individual clinical decision support separate from operational capacity simulation.

## 10. Computational medicine and research separation

Computational medicine, imaging AI, pathology, omics and molecular research belong in an approved Research/Intelligence context with:
- independent purpose/protocol and approval;
- minimized or de-identified data where applicable;
- data manifests, lineage and versioned transformations;
- controlled access and export;
- model cards and independent validation;
- clear separation from production clinical records.

Do not train on institutional data by default. Do not transfer research predictions into patient care workflows without intended-use, clinical validation and regulatory review.

## 11. Physical AI and device adapters

Device integration is a later capability boundary. MEDFLOW may initially read status or coordinate approved workflows through a vendor-supported interface. Direct actuation requires device-specific authentication, command allow-lists, hazard analysis, interlocks, failure-mode testing, human override and vendor/institutional acceptance. Hospital workflow agents must not issue arbitrary commands to clinical devices or robots.

## 12. Observability, governance and operations

Maintain local, institution-controlled operational records for:
- model/provider/version and task class;
- workflow and agent execution state;
- tool invocation metadata and authorization decision;
- latency, timeout, retry, refusal and failure;
- evaluation and release version;
- cost/compute consumption;
- human review, correction and approval outcomes.

Do not put raw PHI, prompts containing PHI or full retrieved content in general logs. Retention and access are governed by institutional policy. Provide model/agent disablement, configuration rollback, adapter revocation, incident review and reproducible investigation.

## 13. Implementation order

1. Finalize Core identity, authorization, patient/encounter references, RLS, audit, outbox/inbox and workflow contracts.
2. Complete the governed ADT persistence path; preserve the existing synthetic-only intake boundary until production gates pass.
3. Add evidence/object-storage custody and deterministic structured/document capture.
4. Define and evaluate one narrow extraction task before adding generative extraction.
5. Add a provider-neutral AI Gateway abstraction and local inference adapter.
6. Add retrieval with authorization filtering and versioned source lineage.
7. Add a single bounded administrative agent using typed tools and durable workflows.
8. Expand only when evaluation and institution pilot evidence justify it.

## 14. Acceptance criteria

- A model cannot read data the initiating user/service cannot read.
- A model cannot alter tenant, facility, purpose or role context.
- Agent tools cannot bypass domain commands or database authorization.
- Every candidate has source lineage and review status.
- No candidate silently overwrites an approved record.
- A restart/retry does not duplicate persisted business effects.
- Human approval is linked to a verified authenticated identity.
- Core operation continues when external model access is unavailable.
- PHI is not sent externally without explicit institutional approval and an approved data-processing path.
- Model/agent releases are versioned, evaluated, monitored and reversible.
- Disablement and rollback are demonstrable.
- Clinical prohibited actions are denied by deterministic policy and tested.
