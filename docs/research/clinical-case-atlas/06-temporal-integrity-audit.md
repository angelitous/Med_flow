# Temporal integrity semantics and audit

**Version:** 0.4  
**Scope:** synthetic longitudinal corpus engineering. This document defines what time fields mean; it is not a full clinical causality model.

## 1. Distinct clocks

A clinical record may contain at least four distinct times:

1. **Clinical effective time:** when the patient experienced a symptom, a clinician performed an assessment, or a treatment/procedure occurred.
2. **Collection/acquisition time:** when the specimen, image, measurement or observation was obtained.
3. **Result-availability time:** when the laboratory, radiologist, microbiologist or other source released the result for use.
4. **Record-authorship time:** when a professional created the note or attested to the information.

These times are not interchangeable. A patient can present at 07:30, have vital signs recorded at 07:41, and have laboratory results at 08:40. A later chart entry may document an earlier clinical event. This is not an error if the distinction is retained.

## 2. Assertions and constraints

### Notes
A note can only cite evidence that was available at the time the note was authored. If a value was collected earlier but resulted later, a note authored before that result cannot present it as a known result. The later result should appear in a subsequent note, amendment, or addendum with its actual timestamp.

The validator therefore enforces:
- no note before encounter start;
- no note citing evidence with `resulted_at > authored_at`;
- notes are chronological;
- generated notes remain drafts pending professional review.

### Timeline events
A timeline entry records the time of the clinical event, not necessarily when all supporting evidence was transcribed or finalized. A presentation event may cite a source observation captured minutes after arrival. A procedure event may link to a procedure report signed after the procedure. The timeline can include source references recorded later, while retaining their own acquisition/result timestamps.

The validator enforces only that an event explicitly typed as a **result** cannot precede the evidence's result-availability time. It does not infer that all source data must have been finalized at the instant of presentation or treatment.

### Serial observations
Repeated laboratory measurements, vital signs, cultures and imaging assessments remain distinct evidence items. A note must never overwrite one value with another or collapse a preliminary result into a final result.

## 3. Audit findings from the expanded corpus

The audit identified two different defects:
- Some expanded case notes cited imaging, microbiology or staging results that became available after the note's authoring time. Those note sources and/or authored times were corrected; the initial oncology note was restricted to the evidence that existed before histology and staging.
- Several timeline presentation/assessment events preceded the final capture/result time of linked measurements. This reflected the distinction between clinical occurrence and later source documentation, so the validator was refined rather than falsifying the presentation time.

The audit also found one unavailable oncology vital-sign section that incorrectly carried later colonoscopy, pathology and CT evidence references. The state was changed to unavailable, its evidence references were removed, and a reason was added.

## 4. Known unresolved temporal review

The initial compressed DKA case still contains two note-to-evidence timing conflicts in its current seed fixture. They must be corrected at the record level before the suite is considered green. Do not weaken the note rule or treat the conflicts as accepted. The validator error identifies the note, evidence item, section and both timestamps to make correction deterministic.

## 5. Scope limit

Temporal validation does not prove clinical causality, treatment appropriateness, physiologic plausibility, or legal validity. It verifies only explicit temporal invariants. Clinical adjudication remains independent and mandatory.
