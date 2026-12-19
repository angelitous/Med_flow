---
agent: 'agent'
description: 'Investigate MEDFLOW HPSIE defects using reproducible evidence and regression tests'
---

# HPSIE bug investigation

Issue / failing behavior: ${input:failure:Paste the synthetic failure description, failing test or CI run link.}

Affected module / branch / commit: ${input:location:Provide the known module, branch and commit SHA.}

## Mandatory investigation sequence

1. Reproduce the failure from an approved synthetic fixture, exact commit, configuration and deterministic test command. If execution is unavailable, state that reproduction is not yet verified; do not claim it was reproduced.
2. Preserve input hashes, configuration revision, adapter/model version, environment and execution metadata. Never include PHI, secrets or raw patient audio in issues or logs.
3. Identify the owning MEDFLOW domain and classify the bug: CODE_DEFECT, ALGORITHM_DEFECT, AUDIO_SIGNAL_DEFECT, MODEL_BEHAVIOR, CLINICAL_SEMANTIC_DEFECT, DATA_DEFECT, API_DEFECT, SECURITY_DEFECT, CONFIGURATION_DEFECT or SCIENTIFIC_UNCERTAINTY.
4. Read the applicable architecture, ADR, requirement and contract. For algorithmic assumptions, inspect primary research; for library/runtime behavior, inspect version-matched official technical documentation. Do not force a paper to justify a regular code defect.
5. Construct a minimal counterexample and write a regression test before the correction.
6. Identify the root cause. Separate observation from hypothesis; do not patch symptoms or add arbitrary thresholds.
7. Implement the smallest domain-owned correction. Preserve source, audit, idempotency, authorization and recovery invariants.
8. Run the focused test and broader relevant tests in deterministic CI. If the agent cannot execute tools, request/await CI evidence and do not state tests passed.
9. Re-run affected benchmark/ablation on the frozen evaluation set when model or algorithm behavior changed. Report regression effects and confidence intervals.
10. Request a reviewer who did not implement the change. Update claim/requirement/test/experiment/validation lineage.

## Output

Provide reproduction status, classification, evidence, root cause, counterexample, regression test, minimal fix, tests/CI evidence, benchmark impact, security/failure analysis, independent reviewer and residual uncertainty. A bug remains open when its root cause or required validation is unresolved.
