# ADR-021 — Source-linked clinical evolution and contextual intelligence

- **Status:** Proposed engineering baseline; requires clinical governance, privacy and institutional approval.
- **Date:** 2026-12-18
- **Related:** ADR-014, ADR-019, ADR-020; NOM-004-SSA3-2012; clinical evolution/context intelligence architecture.

## Context

MEDFLOW must support voice, free text, structured forms and reconstructed notes while preserving source fidelity. The goal is richer, longitudinal clinical understanding, but more text or more mandatory fields do not automatically improve diagnostic reasoning. Published evidence identifies risks from stale copy-forward, contradictory notes, note bloat, hard stops and universal diagnostic checklists. Newer LLM summary studies show promise for draft creation but report residual hallucinations/omissions and require source verification and clinician oversight.

## Decision

1. Separate immutable source evidence, normalized fact candidates, professional interpretation and attested clinical documents.
2. Support explicit push-to-talk, manual writing, structured input, hybrid reconstruction and manual-only workflows.
3. Reconstruction may organize and improve language but may not invent clinical facts, examination, negative findings, diagnosis or treatment.
4. Every extracted/reused fact carries source, actor, source version, clinical/effective time, record time, status, uncertainty and reviewer disposition.
5. Use a versioned, adaptive note policy by document type, setting, service, role, patient context and institution rule; map applicable requirements to NOM-004.
6. Present a longitudinal problem-oriented timeline with temporal status, source freshness and contradiction display. Never silently reconcile disputed facts.
7. Distinguish patient-specific clinical state, general clinical knowledge and research phenotypes. A mention or model prediction is not a confirmed diagnosis.
8. AI may assemble context, retrieve approved evidence, identify gaps and propose draft wording. It has no direct database writes, clinical signature authority, or ability to diagnose/prescribe/treat/triage independently.
9. Use hard requirements only for transaction integrity and clearly defined risk-critical prerequisites. Use contextual prompts for the rest. Preserve unknown, not assessed, not applicable, declined and unavailable as explicit states.
10. Emergency workflows bypass ordinary documentation-completeness gates; follow-up tasks preserve missing context without delaying immediate care.
11. Quality improvement uses balanced service/team indicators, case-mix and non-punitive feedback. No raw individual score or financial incentive based solely on note length, field count, diagnosis count, request volume or AI confidence.
12. Release clinical AI through offline evaluation, source-linked draft, human review and prospective shadow mode before any narrowly approved workflow automation.

## Consequences

### Positive
- Makes clinical changes and source evidence easier to review.
- Reduces duplicate re-entry while preserving history and correction lineage.
- Supports more complete consults and daily evolution without forcing irrelevant fields.
- Provides an auditable path from voice/text capture to signed note.
- Enables future clinical research without treating generated output as ground truth.

### Costs and risks
- Requires typed source provenance, temporal data model, note policy governance and UI support for corrections.
- Human review remains necessary and limits the amount of immediate automation.
- Clinical performance varies by service, population, language and noise; a local benchmark is mandatory.
- Overly strict templates can create delay and defensive documentation; overly permissive templates can omit important context.
- Longitudinal knowledge graph and disease cohorts require terminology governance and validation.

## Rejected alternatives

- One mandatory large template for every note: rejected because clinical relevance varies by context and the evidence warns about burden and note bloat.
- Transcript-to-signed-note: rejected because ASR and generated summaries retain omission and hallucination risk.
- Raw field-count or word-count score: rejected because it measures document volume, not clinical interpretation or patient outcome.
- AI-generated confirmed diagnosis: rejected because model extraction is not clinical confirmation.
- Destructive update of signed notes: rejected because corrections require linked amendment lineage.

## Acceptance evidence before production

- Clinical review of note templates and field criticality by service.
- NOM-004 mapping and applicable institutional legal review.
- Clinician-adjudicated dataset and clinical-error benchmark.
- Evidence-linked source review usability test, role-specific.
- Hard-stop/emergency bypass and workflow delay evaluation.
- Prospective shadow-mode and patient-safety sign-off.
- Key, backup, privacy, retention and restore gate for source audio/media.
