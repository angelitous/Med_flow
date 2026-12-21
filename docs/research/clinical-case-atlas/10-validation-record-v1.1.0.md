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
