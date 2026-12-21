# MEDFLOW AI Engineering — executable prompt evaluation slice

Dependency-free Node.js evaluator for **precomputed synthetic outputs**.

## Run

```bash
node --test simulation/ai-engineering/prompt-evaluation.test.js
node simulation/ai-engineering/evaluate.js simulation/ai-engineering/fixtures/prompt-eval-demo.json
```

## Tested

- Dataset contract and duplicate case-ID rejection.
- Scalar field-value validation.
- Exact field precision/recall/F1.
- Omission and unsupported extra-field rates.
- Schema-valid rate and abstention metrics.
- Locked test-set protection during candidate selection.
- Explicit preregistered gates and deterministic tie-breaking.

## Critical limitation

The fixture uses hand-authored outputs labelled `synthetic-fixture-not-a-model`. It is a smoke test of the evaluator, **not** an LLM experiment, prompt optimization result, model benchmark, clinical validation or security certification. This evaluator does not call a model, run DSPy/MIPRO, calculate confidence intervals, judge semantic equivalence, validate citations, enforce Core authorization or execute workflow tools.

A future institution-approved runner must export real model responses with exact model revision, prompt hash, decoding settings, dataset hash, timestamp, runtime and hardware metadata. Never place PHI in these fixtures.
