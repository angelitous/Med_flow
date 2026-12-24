# Critical-care dataset registry and acquisition governance

**Registry state:** discovery only. The nine entries are metadata records, not statements that MEDFLOW has downloaded, licensed or validated any dataset. Every entry currently has `acquisitionStatus=not_acquired`.

## Dataset selection

| Dataset/version | Setting and role | Access | Rights boundary |
|---|---|---|---|
| MC-MED 1.0.1 | Adult ED; primary multimodal monitoring source | PhysioNet credentialing, training and DUA; Nightingale terms | Scientific research only under current terms; written permission before commercial use |
| MIMIC-IV-ED 2.2 | ED EHR/triage; secondary comparator | PhysioNet credentialing, CITI and DUA | Scientific research only under current DUA |
| MIMIC-IV-ECG 1.0 | Discrete diagnostic ECGs; signal pretraining only | Open under ODbL 1.0 | Review ODbL obligations before distributing adapted databases; does not grant access to MIMIC-IV tables |
| PTB-XL 1.0.3 | 12-lead diagnostic ECG; signal pretraining | Open, CC BY 4.0 | Attribution and change notice required |
| PhysioNet Challenge 2019 1.0.0 | ICU sepsis benchmark; separate endpoint | Open, CC BY 4.0 | Attribution and change notice required; challenge labels are not a generic deterioration label |
| HiRID 1.1.1 | ICU external validation | Credentialing, CITI, DUA and contributor approval | Research agreement only; contributor approval is additional |
| eICU-CRD 2.0 | Multicenter ICU external validation | Credentialing, CITI and DUA | Scientific research only under current DUA |
| AmsterdamUMCdb 1.5.0 | ICU/HDU external validation | Approved project access request and signed EULA | Non-commercial scientific research only under current EULA; no commercial product use or redistribution |
| VitalDB Open Dataset | Perioperative signals; signal-processing methodology | Open, CC BY 4.0 | Attribution and change notice required |

Exact DOI, version, source URL and licence records are stored in `data/datasets/registry.v1.json`. Re-check version, DUA and terms at each acquisition: a version number or open download endpoint is not a grant of every use right.

## Engineering decisions

1. **MC-MED is the primary ED physiology candidate**, not automatically the first downloaded source. Its current terms require credentialed research access and non-commercial use; it must not flow into a commercial MEDFLOW product without separate written permission.
2. **PTB-XL is a lower-friction ECG signal engineering source** under CC BY 4.0. It provides diagnostic 12-lead ECGs, not continuous ED monitoring or a deterioration outcome.
3. **PhysioNet Challenge 2019 remains a sepsis-specific benchmark.** Preserve its endpoint and scoring semantics; do not relabel it as generic deterioration.
4. **HiRID, eICU and AmsterdamUMCdb are ICU/HDU external-setting sources**, not substitutes for ED cohort validation. AmsterdamUMCdb's current EULA limits both access and resulting work to lawful non-commercial scientific research; keep it outside commercial product development.
5. **MIMIC-IV-ECG is open under ODbL 1.0**, but its 90.4 GB uncompressed footprint makes a full local mirror inappropriate for the current engineering environment. Any adapted database or redistributed derivative requires a separate ODbL review. Joining its records to MIMIC-IV clinical tables is a separate access and linkage decision.
6. **VitalDB is perioperative.** It can inform signal-processing methodology but cannot establish ED deterioration performance.

## Registry-bound acquisition contract

`src/clinical-learning/dataset-registry.js` provides a fail-closed selection workflow:

- exact dataset ID and version must exist in the registry;
- only one dataset version may be selected in this increment; multi-dataset harmonization requires a separate protocol;
- only `scientific_research` or `academic_benchmark` purposes are accepted;
- credentialed / contributor / request-based sources require current approved authorization and evidence matching the listed access conditions;
- an acquired source needs a verified acquisition manifest with dataset/version, inventory SHA-256, source-manifest SHA-256, file count, byte count, opaque artifact reference, verification time and verifier;
- selection records licence/access constraints and receives a content hash;
- clinical dataset snapshots must embed the selection, and the existing institutional Ed25519 signature binds it into the dataset manifest;
- synthetic datasets remain independent and never need or receive a clinical source selection.

The registry does not download data, prove that a user has access, validate underlying file checksums itself, or create a commercial licence. The acquisition workflow that supplies `verified=true` must independently compute and verify inventory hashes against source files. Test fixtures are not access approvals.

## Split and leakage rules

- Split by patient partition key, never by row, measurement, ECG, waveform segment or encounter alone.
- All visits and segments from one patient must remain in one split for an ordinary patient-independent evaluation.
- Use each dataset's documented patient folds where those are the declared benchmark; do not mix official train/test folds with row-level random splits.
- Do not call patient-shifted dates a cross-patient prospective calendar split. MC-MED dates are shifted independently per patient; its provided chronological split stays labelled dataset-defined until its construction semantics are fully established.
- Keep ED, ICU/HDU and perioperative cohorts separate in reports. An external ICU set measures transportability to another setting; it is not direct validation in adult ED.
- No two datasets may be concatenated in this increment. A future harmonization ADR must define variable mapping, units, measurement frequency, censoring, source/site holdouts, duplicate linkage and licence compatibility before cross-source training.

## Current status

No patient data were downloaded, mounted, parsed or used for model fitting by adding this registry. No cohort labels, model metrics, external validation results or clinical claims are created by registry validation.
