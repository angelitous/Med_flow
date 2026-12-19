---
agent: 'agent'
description: 'Evaluate primary scientific evidence for a MEDFLOW HPSIE architecture or algorithm decision'
---

# HPSIE scientific literature review

Research question / proposed decision: ${input:question:State the exact technical or clinical speech question.}

Target workflow and population: ${input:workflow:Dictation, patient interview, nursing assessment, handoff, multi-speaker conversation, etc.}

Target language and locale: Spanish (Mexico / es-MX) unless explicitly justified otherwise.

Review the active MEDFLOW architecture, current ADRs, requirements and `docs/research/hpsie/evidence-claims.v1.json` before recommending a design.

## Required method

1. Search for original publications, official standards, original model documentation and authoritative dataset/license records. Prefer primary evidence over secondary summaries.
2. Verify bibliographic identity, DOI/URL, publication date and publication status. Separate peer-reviewed article, conference paper, preprint, technical report, official model card, dataset record and vendor claim.
3. Extract the research question, architecture, dataset, language, population, environment, methodology, baselines, metrics, quantitative results, ablations and limitations. If a field is not reported, state "not reported"; do not infer it.
4. Assess external validity for Mexican clinical Spanish, including accent, speech task, speaker overlap, room noise, microphone/channel, clinical vocabulary and institution type.
5. Distinguish what the publication actually demonstrates from the MEDFLOW hypothesis that remains to be tested.
6. Identify contradictory findings, risk of bias, dataset leakage, small samples, licensing restrictions and model/data version drift.
7. Translate only supported findings into proposed claims, ADR decisions, requirement IDs, contracts, implementation implications, tests and experiments.
8. Do not select a model based on a leaderboard or aggregate WER alone. Add clinical omission/insertion, medication, negation, numbers/units, laterality, review burden and latency outcomes where relevant.

## Output

- Executive conclusion with confidence and unresolved uncertainty.
- Evidence table with stable evidence IDs and complete bibliographic identity.
- Claim ledger additions/changes with explicit maturity: research, specified, implemented, experimentally_validated or institutionally_approved.
- Transferability and licensing assessment.
- Architecture options and trade-offs, including rejected alternatives.
- Proposed ADR/requirement/contract/test/experiment links.
- Reproducible references (DOI or canonical URL).

Do not fabricate citations, methods, sample sizes, metrics or results. Do not claim clinical safety, superiority or regulatory status without institution-specific validation. Keep all examples synthetic and do not request PHI.
