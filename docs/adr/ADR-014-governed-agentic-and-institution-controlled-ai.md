# ADR-014 — Governed Agentic and Institution-Controlled AI

- **Status:** Accepted target architectural direction; implementation remains gated
- **Date:** 2026-12-17
- **Decision owners:** MEDFLOW product/engineering governance
- **Related:** ADR-008, ADR-011, ADR-012, ADR-013; `docs/architecture/ai-agent-runtime-and-governance.md`

## Context

MEDFLOW's product direction incorporates vertical AI, multimodal capture, bounded agents, private/on-prem inference, workflow automation, operational simulation and later research/device integration.

These capabilities introduce material risks if they are implemented as generic chat features or unrestricted model tool access: unauthorized data retrieval, tenant/facility leakage, prompt injection, silent record mutation, untraceable actions, model/provider dependency, internet-runtime dependency and confusion between generated suggestions and professional clinical decisions.

The existing architecture already requires on-premises deployment, a modular monolith, domain-owned write models, explicit institutional authorization, evidence/provenance, durable events, simulation-first validation and risk-bounded automation.

## Decision

1. **AI is a governed platform capability, not a source of truth.** PostgreSQL and domain-owned records remain authoritative. Model output is candidate content until an authorized domain workflow accepts it.
2. **Use a provider-neutral MEDFLOW AI Gateway abstraction.** Local inference is the default target. External model adapters remain disabled unless the institution explicitly approves provider, data classification, purpose, retention, region, security and contract.
3. **Agents are bounded workflow participants.** They use allow-listed, typed application tools that invoke domain-owned commands/queries. They receive no raw database credentials, arbitrary SQL, shell access or unrestricted network tools.
4. **Authorization is server-side and contextual.** Each retrieval and action is checked against authenticated identity, tenant, facility, purpose, object scope, role/attributes and current policy. Prompt text and model output never confer authority.
5. **Deterministic policy is independent of models.** Every action is classified as deny, defer, recommend, draft, execute or human approval. Confidence alone does not authorize execution.
6. **Consequential actions require explicit human authority.** Identity adjudication, clinical approval, clinical signing, consequential resource allocation, procurement and finance commitments remain behind institution-approved human gates.
7. **No autonomous clinical decision or actuation.** Agents cannot diagnose, prescribe, treat, override triage or clinically sign. Device/robot actuation requires a separate device-specific safety architecture and ADR.
8. **Execution is durable and auditable.** Long-running work uses persisted workflow state, outbox/inbox, idempotency, bounded retries, cancellation, dead-letter handling and replay-safe commands.
9. **Every generated candidate is evidence-linked.** Preserve source artifact/field span, transformation and model version, policy version, uncertainty, reviewer decision and amendment history.
10. **Retrieval is permission-filtered before model context.** Retrieved documents are untrusted data; vector indexes, if selected later, are not authorization boundaries or sources of truth.
11. **Evaluation precedes activation.** Agents/models progress through offline evaluation, shadow mode, human-assisted drafts and only then limited approved administrative execution.
12. **Do not choose vendors prematurely.** No model, inference server, vector database, agent framework, broker, GPU or Kubernetes dependency is selected by this ADR. Choices require measured workload, security, licensing, language, quality, latency, memory and support evidence.

## Consequences

### Positive
- Preserves the institution's data and operational control.
- Enables model/provider substitution without changing domain workflows.
- Limits agent authority and creates a reviewable action trail.
- Allows AI features to be introduced incrementally without restructuring the modular monolith.
- Creates a defensible foundation for institutional knowledge, automation and later analytics.

### Costs and trade-offs
- Requires explicit tool contracts, evaluation datasets, model operations and governance.
- Local inference may need additional institution-owned compute and operational support.
- Human review adds workflow steps for some actions.
- External model use may be unavailable in isolated environments.
- Some agentic capabilities will ship later than a generic cloud chatbot.

## Rejected alternatives

- **Generic hosted chatbot with broad record access:** rejected because it lacks enforceable domain authority and conflicts with data-custody requirements.
- **Unrestricted autonomous agent:** rejected because model confidence and prompt instructions cannot safely grant institutional or clinical authority.
- **Direct model writes to database:** rejected because they bypass domain invariants, concurrency, audit and transaction boundaries.
- **Mandatory public AI gateway or hosted model runtime:** rejected because core workflows must remain on-premises and internet-independent.
- **Foundation-model training from scratch:** deferred; not needed to prove the initial product and would add disproportionate data, compute and evaluation burden.
- **Microservice per agent/domain:** rejected by default; use modular-monolith boundaries and separately scaled workers only when measured need justifies it.

## Implementation implications

- Implement the gateway and model adapters only after Core authorization, data classification, audit and deployment gates are demonstrable.
- Preserve the synthetic/transient boundaries of the existing ADT intake implementation until production identity, source, retention, encryption and write-back gates are satisfied.
- Add model/agent schemas, evaluation fixtures and threat tests to CI before enabling operational effects.
- Keep digital twin, computational medicine and physical AI on separate later-phase tracks with their own validation and governance gates.

## References

- `docs/strategy/integrated-intelligence-platform-strategy.md`
- `docs/architecture/ai-agent-runtime-and-governance.md`
- `docs/roadmap/implementation-roadmap.md`
- `docs/roadmap/master-engineering-execution-plan.md`
