# MEDFLOW — ADT Auto-fill Intake Workspace

**Status:** Demonstration interface implemented on `feat/adt-autofill-intake-workspace`. Synthetic in-memory mode only.

## User workflow

The Patient Flow workspace includes a supervised admission form. The operator selects a patient record already marked as pending admission. MEDFLOW then loads existing values into read-only fields: patient reference, registered name, age, recorded sex, encounter reference and current service. The UI labels the source of each field as the synthetic institutional registry or ADT demo record.

The operator supplies the fields that cannot be derived from the existing record: admission type, origin and destination bed. Bed options are filtered to available beds in the patient's current service. A cross-service allocation is rejected and must use a separately authorized transfer workflow.

The operator must acknowledge three independent review gates before submitting: identity comparison, administrative admission data, and destination/bed availability. The server repeats these validations and authorization checks; the UI alone is not trusted.

## Demo API

`POST /api/admissions`

Payload fields:
- `patient_id`, `bed_id`
- `admission_type`: urgent, scheduled or transfer
- `origin`: emergency, outpatient or internal_transfer
- `identity_confirmed`, `destination_confirmed`, `administrative_data_confirmed`: all must be true

Server checks:
- only director, admissions or nurse demo roles may submit;
- patient must exist and still be pending admission;
- bed must exist, be available and belong to the patient's current service;
- a second admission for the same patient is rejected;
- the bed census, patient demo row, admission counters and demo activity are updated in the same process request.

## Auto-fill trust boundary

This is deterministic prepopulation from an existing synthetic registry record. It is not AI extraction, OCR, voice transcription, identity matching, external HIS/EHR lookup or clinical decision support. It never fabricates missing information. Source values are read-only and explicitly labeled; user-entered operational fields remain separate.

The current endpoint is `/api/admissions`, not the authenticated PostgreSQL `/core/v1/*` core API. Its persistence is volatile memory and resets with the demo process. It is not suitable for real patient data.

## Next production integration gate

Build source adapters that return typed values with source system, source record/version, observed timestamp, field-level confidence/quality and retrieval status. Keep extracted candidate values in a pending state; require human review for identity ambiguity and all clinical facts. Then implement a governed PostgreSQL admission command that atomically creates/links patient identity and encounter, assigns a bed, writes audit and outbox, applies idempotency and RLS, and emits an evidence/provenance record. No real-system connector should be represented as active until it is configured and tested by the institution.
