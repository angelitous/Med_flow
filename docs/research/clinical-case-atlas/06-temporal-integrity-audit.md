# Temporal integrity semantics and audit

**Version:** 0.4.2  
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
A note cannot state or rely on a result before it became available. The validator enforces:
- no note before encounter start;
- no note citing a future source result as an already-known fact;
- notes are chronological;
- generated notes remain drafts pending professional review.

A narrow microbiology exception applies to **plan sections only**: a plan can reference a culture/hemoculture/urine culture that was already collected by the note time, even if the final result has not been released. It must remain a prospective instruction such as “seguir cultivos” or “revisar antibiograma al liberarse”. It cannot assert the final organism, growth, susceptibility, resistance, or an already-known positive/negative result. Automated tests check both the permitted pending-culture reference and rejection of a premature positive organism/antibiogram claim.

### Timeline events
A timeline entry records the clinical event time, not necessarily the time that all linked evidence was transcribed or finalized. A presentation can cite a vital-sign observation captured minutes later, and a procedure can link to a report signed after the procedure.

The validator therefore permits clinical-event timestamps to precede the final source-record/result timestamp when the event time is the actual clinical time. It enforces that an event explicitly typed as **result** cannot precede the evidence's result-availability time.

### Serial observations
Repeated laboratory measurements, vital signs, cultures and imaging assessments remain distinct evidence items. A note must never overwrite one value with another or collapse a preliminary result into a final result.

## 3. Audit findings and corrections

The earlier temporal audit found:
- several expanded notes citing imaging, microbiology or staging results released after note authorship. The sources and note-authorship times were reconciled; the initial oncology note was restricted to the evidence available before histology and staging.
- presentation/assessment events preceding later capture of their linked measurements. Those are different clinical and record timestamps, so timeline event time was preserved and result-event checks were made type-specific.
- the initial MCRC unavailable-vitals section carrying unrelated later colonoscopy, pathology and CT refs. Those refs were removed, the state was changed to unavailable, and a reason was added.

For the DKA case, two early **plan** sections cited a microbiology item before its final result time. Review of the case record confirmed the plan referred to cultures already collected and awaiting growth/susceptibility, not a positive final organism result. The validator now allows this narrow prospective plan reference while still rejecting a note that claims E. coli/positive culture or susceptibility before the laboratory releases that result. No clinical finding was backdated and the final result timestamp remains unchanged.

Case 0026 preserves separate serology-collection, antibody-result and biopsy-report timestamps; anti-GBM diagnosis is not backdated. The three newly added complex cases also gained explicit initial-history states for family history, personal history, review of systems, medications/allergies and prognosis where these data were not assessed or were unavailable. They are not silently converted to negative findings.

## 4. Current scope and limitations

The automated suite tests the temporal distinctions described above. A passing test means the implemented invariants held for the tested corpus; it does not prove all clinical narratives are physiologically plausible, therapeutically appropriate, causally complete or legally valid. Independent specialty adjudication remains mandatory before educational release or gold-standard use.


## Additional correction — cases 0024 and 0025 (21 Dec 2026)

- **Case 0024 (HbSS):** the initial HbSS history and vaso-occlusive pain syndrome were already supported by the history taken at 05:30. References to baseline hemoglobin fractionation released at 07:00 and vital signs captured at 06:10 were removed from problem rows recorded at 06:00. Those later data remain available to subsequent notes.
- **Case 0025 (acute liver failure):** the initial differential note was authored on 12 September at 11:00 and described etiologies under evaluation. The viral/autoimmune panel was not released until 13 September at 08:00. Its future-result reference was removed from the initial differential; the history and initial liver panel still support an open differential. Later notes can cite the final etiologic workup.
- No diagnosis was backdated. The audit marker remains `reviewed` because the source references were reconciled to the actual availability timestamps.


## Additional temporal invariants — case 0027 CAPS

- Prior DVT and historical solid-phase aPL panels support APS history but are not added as current-episode timeline events.
- The first acute note precedes MRI, echo, acute aPL and skin pathology results; it retains CAPS as a differential, not a confirmed label.
- Acute aPL results are released 11 August and skin histology later that day. CAPS is first recorded after these and other organ findings are available.
- ADAMTS13 is collected before first TPE; the final result is released 13 August. Early notes cite collection, not the later result.
- INR/TTPa under VKA are not direct measures of heparin intensity. Anti-Xa is a separate record.
- The 12-week repeat aPL assay is cited only in November follow-up and is not back-projected into acute or discharge notes.
