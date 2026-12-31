# MEDFLOW engineering instructions

- Treat this repository's current branch documents as authoritative; inspect parent PR dependencies before changing code.
- Preserve the modular-monolith / Ports-and-Adapters architecture and domain ownership. Do not create a second HPSIE runtime, media store, database, or queue.
- Read applicable ADRs, requirements and contracts before implementation. ADR-024 is proposed and does not authorize production operation.
- Keep voice source audio in Capture-owned encrypted object custody outside PostgreSQL. Use existing durable Workflow for retries, leases, cancellation and recovery.
- External model inference is disabled by default. Local on-prem inference is the target, but no model is selected until a reproducible Spanish-Mexico benchmark and license review are complete.
- Models produce untrusted candidates only. No model or agent may diagnose, prescribe, treat, sign, override triage, identify a patient by voice or write clinical records directly.
- Preserve exact transcript/audio spans, timestamps, source hashes, model and terminology versions, uncertainty and human-review lineage. Do not silently infer missing values or normalize away negation, temporality, laterality, quantities, units or speaker uncertainty.
- Use synthetic-only test fixtures. Never put PHI, secrets, raw audio, model weights or licensed datasets in Git.
- Do not modify inherited voice v1 schemas without a new ADR and an explicit consumer/migration analysis.
- Do not introduce model downloads or inference in ordinary PR CI. Keep workflows deterministic, pinned and least-privileged.
- No self-merge. The author of a module cannot be its sole reviewer.
- Use the evidence ledger and stable HPSIE requirement IDs. Mark missing implementation, tests, experiments and validation reports as pending.
- Follow repository style, run relevant deterministic tests where authorized, and report exactly what was and was not validated.
