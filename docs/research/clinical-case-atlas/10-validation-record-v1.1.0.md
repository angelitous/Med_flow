# Clinical Case Atlas v1.1.0 — validation record

**Date:** 21 December 2026  
**Branch:** `research/clinical-case-atlas-20261221`  
**Scope:** synthetic-only clinical case atlas, schema, temporal audit, source inventory, adjudication lineage and corpus regression tests.

## Changes in this release

- Added case 0026: anti-GBM pulmonary-renal syndrome with bronchoscopy-supported diffuse alveolar hemorrhage, progressive glomerular renal injury, anti-GBM serology, renal biopsy, respiratory support, plasma exchange, hemodialysis and follow-up.
- Preserved temporal availability: initial syndrome under evaluation; anti-GBM report available 8 December; biopsy report available 9 December; dialysis requirement appears during the admission.
- Synchronized fixture blob hashes in manifest, adjudication and source inventory.
- Normalized pre-existing schema drift in cases 0023–0025: care setting enums and suspected-problem status.
- Replaced hard-coded case-tier and temporal-audit counts with manifest-driven assertions, and expanded the specialty-source test to include cases 0023–0026.

## First CI finding and corrections

The first full test run after the initial case integration reported three failing tests:
1. Corpus schema validation: case 0026 had a noncanonical schema version and overlong family identifier; cases 0023–0025 also contained enum drift.
2. Complexity-tier test: fixed expected array did not account for the expanded corpus.
3. Temporal-audit test: fixed expected reviewed count did not match the manifest.

The corrections were committed in `3bd063bb3ec8bde338922d746f7786d591eaf403`. The Actions suite has not yet reported a completed run for that corrective commit at the time this record was written; its result must be checked before treating the regression gate as green.

## Current corpus state

- 26 synthetic cases
- 99 clinical notes
- 300 evidence records
- 42 follow-up records
- 23 cases marked as having a completed problem-reference temporal audit
- 3 compressed seed cases still pending manual temporal audit
- 26 pending adjudication records and 26 source inventory records

All fixtures remain drafts. No record is clinically adjudicated, no educational release is authorized, and synthetic data are not permitted for clinical use.

## Non-claims

Passing JSON/schema/chronology tests does not establish physiological plausibility, guideline concordance, pharmacotherapy correctness, linguistic quality or clinical safety. Independent specialty review and artifact-level source audit remain release gates.


## Follow-up temporal correction after CI run

The corrected full-suite run initially reached 252/254 passing tests. The two remaining failures were traceable to reviewed fixtures:
- Case 0024 had two problem rows at 06:00 citing an Hb fractionation result at 07:00 and vital signs recorded at 06:10. Those later references were removed; the already available history at 05:30 remains the support for HbSS history and the presenting pain crisis.
- Case 0025's initial differential note at 11:00 on 12 September cited an etiologic panel released on 13 September. That future-result reference was removed; the contemporaneous history and initial laboratory panel remain cited.

Fixture and governance hashes were synchronized. The full CI suite must be rerun to verify that these two corrections clear the remaining failures.


## CI and security findings for v1.1.0 (21 December 2026)

The branch head before v1.2.0 was `8d4b0ed139a178385c9ed38c8d0922e546c6ef42`, associated with PR #41.

- GitHub Actions tests completed successfully for push and pull-request events; the pull-request run reported 258/258 tests passing.
- Biome, Actionlint, ShellCheck and Hadolint passed.
- CodeQL, dependency audit, Gitleaks and supply-chain checks passed.
- Isolated adversarial checks, OWASP ZAP active scan and bounded 20-VU k6 run completed. k6 recorded 5,623 iterations, 16,869/16,869 checks successful, 0.00% failed HTTP requests, p95 0.956 ms and p99 1.31 ms on isolated synthetic DEMO. These figures are not hospital capacity estimates.
- ZAP 2.17.1 reported one Medium alert, `CSP: style-src unsafe-inline`, with four instances on DEMO pages. No High or Low alert was reported.
- v1.2.0 removes `unsafe-inline` from DEMO CSP, replaces inline progress widths with native progress controls, removes dynamic style-attribute writes and adds a CSP regression assertion.
- CSP remediation remains pending the new GitHub Actions test and isolated ZAP scan. No claim of zero alerts is made before rerun.
- Findings apply only to an ephemeral synthetic service on an isolated internal Docker network; not production-hospital penetration testing.

## v1.2.0 corpus change
- Added case 0027: catastrophic APS with persistent aPL, influenza A trigger, pulmonary/renal/splenic/cerebral/cutaneous thromboses, skin histology, pre-TPE ADAMTS13 sample, anti-Xa, synthetic combined therapy and 12-week follow-up.
- Corpus target: 27 cases, 104 notes, 328 evidence records, 44 follow-ups; 24 problem-reference temporal audits reviewed and 3 compressed seed cases pending.
- All records remain synthetic drafts, with independent adjudication pending. No clinical use or educational release is authorized.
