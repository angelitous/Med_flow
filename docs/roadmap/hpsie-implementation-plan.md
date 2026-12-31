# HPSIE — staged implementation plan

- **Plan version:** 0.1.0
- **Status:** proposed
- **Date:** 2026-12-18
- **Current reconciliation branch:** `feat/hpsie-foundation-current-train-20261231`
- **Parent integration branch:** `integration/clinical-contract-mobile-first-20261225`
- **Parent validated head:** `358e75c6cad8379ab3600f656b3c311c5869f9f8` (PR #108)
- **Source HPSIE heads ported:** Stage 1 `e1135c1a30a7f5f39cbaeda5a1892040eedfbe0f`; Stage 2 `c476d3fb50fecb3550d3dca5706d8de828bc0541`
- **Reconciliation:** Stage 1 and Stage 2 artifacts are being re-applied as additive files on the current validated integration train. The original stacked PRs #32/#34 remain separate historical drafts until this current-train port is validated and reviewed.

## 1. Stage 0 — repository and PR reconciliation

**Status: complete as a historical audit; current-train branch reconciliation is now explicit.**

- Verified target repository angelitous/Med_flow and default branch main.
- Reconciled open/closed stacked PRs and branch heads.
- The historical HPSIE foundation (PR #32) and Stage 2 agent-governance PR (#34) were based on an older PR #27 / PR #24 stack that is now divergent from the current platform train.
- The current parent for new HPSIE work is the validated clinical integration PR #108 branch; no parent changes are merged to `main`.
- Port the 10 Stage 1 files and 21 Stage 2 files as additive artifacts. Preserve the existing Capture v1 voice contracts and verify their exact blob fingerprints in CI.
- Reconcile workflow branch filters to push on this current HPSIE branch and run on pull requests targeting `integration/clinical-contract-mobile-first-20261225`.
- Keep the original PRs #32/#34 as historical drafts until the ported branch passes current-train CI and is independently reviewed.

Stage 0 does not mean the stacked PR chain is merged or that PR #24/#27 is production-ready.

## 2. Stage 1 — scientific governance and evidence traceability

**Deliverables**
- Targeted ASR evidence review with research question, model, dataset/language, methods, baselines, metrics, results, ablation status, limitations, Mexican Spanish transfer and implementation implications.
- Machine-checkable evidence/claim ledger.
- ADR-024 proposal.
- Requirements baseline with stable IDs.
- Pipeline architecture specification with stage input/output, failure states, provenance and acceptance.
- Contract compatibility guard for the inherited v1 voice schemas.

**Exit criteria**
- Every claim has a primary-source or authoritative-record reference, evidence class and explicit transferability assessment.
- Every requirement maps to ADR and contract; later implementation/test/experiment/validation links remain explicitly pending.
- Existing v1 contract fingerprints match the current integration parent.
- The ported evidence/research/traceability workflows pass on the current-train branch.
- Independent research/architecture review requested.

## 3. Stage 2 — development agents and GitHub governance

**Deliverables**
- Repository-wide agent instructions (AGENTS.md and Copilot instructions).
- W00–W10 scoped custom agent profiles in .github/agents.
- Deterministic evidence traceability and contract compatibility checks.
- A least-privilege GitHub Actions workflow for these checks.
- No model inference, model weight download or external ASR call in ordinary PR CI.

**Exit criteria**
- Agent profiles are scoped to repository development/review and do not claim to sandbox runtime services.
- Auditor and security reviewer have read/search-only tool profiles.
- No PR workflow uses privileged pull_request_target to execute untrusted code.
- Workflow token permission is contents: read; actions are pinned to commit SHA.
- CI reports all unimplemented traceability stages as pending, not validated.

**Important limitation:** Copilot custom-agent profiles define roles and tool availability in supported Copilot environments; they do not by themselves create a continuously running agent fleet or a hospital runtime worker. Automatic invocation depends on supported GitHub/Copilot capabilities and explicit repository/user configuration. Runtime work remains in MEDFLOW Workflow.

## 4. Stage 3 — Capture v1 and media custody integration

**Deliverables**
- Contract conformance tests for the existing voice capture and extraction candidate schemas.
- Typed application ports over existing Capture media-object custody.
- Authorization/policy/notice/retention integration before microphone activation.
- Failure tests for quarantine, interrupted capture, object hash mismatch and unavailable key provider.
- No schema mutation unless a separately reviewed ADR and migration plan are accepted.

**Dependencies**
- PR #24 media object backup/restore and KMS/HSM key recovery remain production blockers.
- Core identity/encounter and W6 clinical document lifecycle dependencies must be present on the final integrated base.

## 5. Stage 4 — local ASR baseline and model adapters

**Deliverables**
- Provider-neutral ASR adapter and model registry interfaces.
- Local-only adapters for two independently developed engines.
- First candidate pair: OpenAI Whisper multilingual and Qwen3-ASR; checkpoint revisions and runtime images pinned.
- Model license and weight provenance audit.
- Synthetic audio smoke tests and safe timeout/OOM/cancel behavior.
- Transcript hypotheses stored as immutable, versioned candidates.

**Exit criteria**
- No external egress by default.
- No model worker direct database access.
- No production patient audio.
- No clinical concept extraction or domain write in this stage.
- No baseline selection before paired benchmark results.

## 6. Stage 5 — reproducible benchmark infrastructure

**Deliverables**
- Lawful dataset acquisition register and license review.
- Immutable manifests, SHA-256, preprocessing versions, speaker pseudonyms and speaker-level splits.
- Separate dictation, interview, nursing, handoff and multi-speaker evaluation tasks.
- Human reference transcript protocol, adjudication and locked test set.
- Paired comparison, confidence intervals, leakage checks and benchmark report schema.

**Potential datasets**
- Common Voice 28 Spanish and Common Voice 26 Mexican Spanish subsets.
- CIEMPIESS / CIEMPIESS Light / Balance / Experimentation and CHM150 under applicable LDC terms.
- MLS Spanish (CC BY 4.0) and FLEURS for general multilingual speech.
- CALLHOME Spanish under LDC terms.
- MEDMEX only after the paid MDC Data Licence Agreement is reviewed and approved.
- TEME-v1 only after audio provenance and license are verified.
- A new MEDFLOW corpus only under approved institutional research/recording governance.

## 7. Stage 6 — error detection and acoustic verification

**Deliverables**
- audio quality indicators and VAD/segment quality report;
- no-speech/low-speech and non-speech hallucination test suite;
- transcript alignment and per-engine disagreement report;
- optional phone/entropy/posterior evidence only where the adapter actually exposes those features;
- ROVER/consensus experiments on frozen outputs;
- regression tests for false suppression and false insertion.

**Exit criteria**
- Alignment is explicitly non-verifying.
- Disagreement routes uncertainty to review and never writes clinical facts.
- Every result links to exact source hash and model/config.

## 8. Stage 7 — confidence calibration and selective review

**Deliverables**
- independent calibration split;
- model/task-specific calibrators;
- calibration curves, Brier/log loss where appropriate, ECE with binning specification and risk-coverage report;
- field-specific abstention and review routing;
- drift/recalibration trigger criteria.

**Exit criteria**
- Calibrated values are not presented as clinical truth.
- Thresholds require clinical governance.
- Coverage and residual critical error are reported together.

## 9. Stage 8 — clinical language and structured extraction

**Deliverables**
- one narrow bounded task, initially subject to workflow/clinical approval;
- Spanish-Mexico terminology and normalization resource with versioning;
- negation, uncertainty, temporality, laterality, medication, dose, route, frequency, decimals and units;
- typed candidate extraction using existing v1 contract semantics;
- deterministic validation and explicit unknown/clarification state.

**Exit criteria**
- no direct database writes from extraction/model workers;
- no silent correction or completion of missing clinical facts;
- exact transcript/source spans and model/terminology versions preserved;
- high-risk fields require explicit human confirmation.

## 10. Stage 9 — human review and auditable documentation integration

**Deliverables**
- field-level review UI and server-side authorization;
- approve/reject/correct/clarify transitions;
- typed domain command through the owning Clinical Documentation use case;
- expected-version and idempotency checks;
- audit, outbox and amendment lineage;
- reviewer burden and post-review residual-error evaluation.

**Exit criteria**
- no model can sign a clinical document, prescribe, diagnose, override triage or modify an approved fact;
- reviewer identity and authority are verified by MEDFLOW Core;
- approved records remain append-only through amendments.

## 11. Stage 10 — security, recovery and institutional pilot

**Deliverables**
- threat model, data-flow assessment and software/model supply-chain inventory;
- audio object backup/restore and key-recovery drill;
- on-prem/offline performance and capacity validation;
- incident response, kill switch, adapter revocation and rollback;
- independent penetration/security/privacy review;
- human factors, usability, clinical safety case and institutional acceptance;
- shadow-mode pilot followed by tightly scoped human-assisted draft mode only after approval.

**No production gate is implied by Stage 10 code completion alone.** The institution determines whether the intended use is authorized.

## 12. Release and branch strategy

- HPSIE work is stacked on the current MEDFLOW integration train, with PR #108 as the parent integration branch until it is merged or superseded.
- The current HPSIE foundation port targets `integration/clinical-contract-mobile-first-20261225`; it must not target `main`.
- Each subsequent HPSIE runtime stage receives its own issue/branch/PR and evidence report, stacked on the reviewed current-train foundation.
- Stage 3 remains architecture-only until its compatibility ADR is independently reviewed and accepted. No audio storage schema, adapter or route changes are authorized before that gate.
- The current foundation branch must not absorb model runtime, UI, audio schema changes or clinical auto-write prematurely.
- No implementing author reviews their own PR as the sole reviewer; independent review and deterministic CI are required.

## 13. Current blockers inherited from MEDFLOW

1. PR #24's encrypted media backup/restore and KMS/HSM key recovery evidence.
2. Formal institution-specific privacy/legal and capture policy approval.
3. Clinical document lifecycle and professional attestation integration.
4. Lawful evaluation corpus and Spanish-Mexico clinical reference annotations.
5. Hardware profile and on-prem capacity requirements.
6. Branch protection/rulesets and required review configuration must be verified at repository settings level; code-based profiles do not enforce these alone.

## 14. Definition of done for the current foundation branch

- The scientific/architecture/requirements baseline is versioned.
- The evidence claim ledger is machine-checkable.
- The two voice v1 contracts are protected from silent modification.
- Eleven worker profiles and central instructions are committed.
- CI deterministically checks the above without expensive model inference.
- A draft PR is opened against `integration/clinical-contract-mobile-first-20261225` (PR #108's branch), with no merge.
