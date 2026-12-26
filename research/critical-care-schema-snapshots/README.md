# Critical-care SQL schema snapshots

These SQL files are unmodified snapshots from the MIT Laboratory for Computational Physiology's public repositories. They are vendored to make schema validation offline, reproducible and independent from mutable upstream branches.

## Pinned sources

- MIMIC-IV 3.1: `MIT-LCP/mimic-code` at `ce13daa43868abe47202168072c609c1c93960e7`.
- MIMIC-IV-ED 2.2: the same `mimic-code` commit.
- eICU-CRD 2.0: `MIT-LCP/eicu-code` at `34cece8c70771a3fab48da84d4c47f0e133ca021`.

Exact upstream paths, blob object IDs and destination paths are recorded in `SOURCE-PROVENANCE.json`. All vendored SQL snapshots are byte-for-byte source copies. MEDFLOW's test harness rewrites only MIMIC schema identifiers to unpredictable, disposable test schemas before executing them.

## Scope

- MIMIC-IV: PostgreSQL table DDL and the primary/foreign-key constraint script.
- MIMIC-IV-ED: PostgreSQL table DDL and primary/foreign-key constraint script. MEDFLOW currently emits four selected ED tables; source-only `medrecon` and `pyxis` are not claimed as generated.
- eICU-CRD: unmodified PostgreSQL table DDL, official index/primary-key script, and optional foreign-key script (`postgres_create_tables.sql`, `postgres_add_indexes.sql`, `postgres_add_constraints.sql`).

The eICU staging sequence is create tables, import synthetic rows, add official indexes/primary keys, then apply optional foreign keys. That FK script redeclares `patient` primary key under a different name, so the harness replaces the existing same-column key before applying all foreign keys. The upstream eICU `postgres_checks.sql` is intentionally excluded as a v2.0 row-count oracle: that file states its checks were designed for eICU-CRD v1.2. No real patient data or restricted dataset rows are present in this repository.

## Licensing

Both upstream repositories carry the MIT License. Their license texts are included as `LICENSE-MIT-mimic-code.txt` and `LICENSE-MIT-eicu-code.txt`. Preserve the applicable copyright and permission notices when redistributing these snapshots.
