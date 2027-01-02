# MEDFLOW — repository agent operating contract

This repository builds MEDFLOW, an institution-controlled hospital operating system. It is not a collection of independent demos. Every agent must preserve the current repository architecture and work only within an explicitly scoped issue, branch and pull request.

## Authority and architecture

1. Read the current branch versions of the relevant architecture, domain catalogue, contracts, ADRs and roadmap before proposing or changing implementation.
2. Architecture authority is held by the existing MEDFLOW Core modular monolith, domain-owned modules, Ports and Adapters, institutional identity, Capture, Workflow, Clinical Documentation, AI Gateway and Audit/Governance.
3. HPSIE is an internal Voice Intelligence capability. Never create an HPSIE repository, independent hospital service, database, media store, queue or competing worker control plane.
4. Treat ADR-014, ADR-015, ADR-020 and the proposed ADR-024 as governing references. ADR-024 is proposed, not accepted; do not present it as institutionally approved.
5. The two existing voice contracts are inherited v1 interfaces. Do not edit them without a new ADR, backward-compatibility analysis, migration/consumer plan and independent review.
6. Reuse existing Capture media custody and existing durable MEDFLOW Workflow. Domain writes must pass through owning typed commands; cross-domain SQL writes are prohibited.

## Clinical safety and data handling

- All patient data, audio, transcripts, derived features and prompts containing patient context are sensitive. Do not place PHI in source control, fixtures, issues, PRs, logs, telemetry, model prompts or external services.
- Use synthetic or specifically authorized/de-identified material only. Publicly accessible data is not automatically licensed for any intended use.
- No model may diagnose, prescribe, treat, sign a clinical document, override triage, establish patient identity or independently persist a clinical fact.
- Every clinical output remains a candidate. Preserve exact source spans, timestamps, model/adapter/version, terminology version, uncertainty, review state and professional approval lineage.
- Preserve negation, uncertainty, temporality, laterality, speaker attribution, values, decimals, units and medication details. Never invent or silently normalize a clinical fact.
- Human review is field-level for material candidates. High-risk fields require explicit professional confirmation.
- Audio custody follows ADR-015: encrypted immutable objects outside PostgreSQL, opaque references and hashes in structured records, and retention decided by institution policy.
- Explicit push-to-talk is the initial capture modality. No always-on ambient recording by default. Policy, notice, identity and manual fallback must precede capture.

## Engineering execution

1. Reconcile the active branch and stacked PR dependency graph. Never assume `main` contains unmerged parent PR work.
2. Work only on the scoped branch. Do not push to parent branches or modify unrelated files.
3. Establish a reproducible failing test or minimal counterexample before bug fixes. Classify the defect and follow the repository's bug-investigation protocol.
4. Every behavioral change requires tests, including negative authorization and retry/recovery cases where relevant. Keep tests deterministic and synthetic.
5. Keep expensive ASR inference, dataset downloads and model-weight acquisition out of ordinary PR CI.
6. Pin dependencies, model revisions, dataset versions and relevant preprocessing/configuration hashes. Never invent source citations or benchmark results.
7. Do not weaken branch protection, CI permissions, security workflows or required reviews. No agent may merge its own work.
8. The implementer cannot be the sole independent reviewer. Use a distinct reviewer with read-only tools.
9. Do not mark work validated when only specified or unit-tested. Experimental validation requires frozen data, configuration, protocol, results and a report.
10. Report blockers and uncertainty explicitly. A failed dependency or missing evidence is not permission to bypass architecture.

## HPSIE traceability

Research-backed decisions follow:

`PAPER / STANDARD → CLAIM → EVIDENCE REVIEW → ADR → REQUIREMENT → CONTRACT → IMPLEMENTATION → TEST → EXPERIMENT → VALIDATION REPORT`

Use stable IDs from `docs/research/hpsie/evidence-claims.v1.json` and `docs/requirements/hpsie-voice-intelligence-requirements.md`. A traceability gap must remain visible as pending, not be backfilled with a fabricated reference.

## Worker separation

W00–W10 are repository development/review personas. They are not MEDFLOW runtime services and must never receive production credentials or patient data. Runtime ASR/media jobs remain inside MEDFLOW Workflow, use typed application ports and are authorized by Core.

## Delivery format

Every implementation PR must include scope, architectural ownership, evidence/ADR links, files changed, contract compatibility, tests and CI outcomes, security/failure behavior, known limitations, rollout/rollback and remaining production gates. Keep PRs narrow and stacked in dependency order.
