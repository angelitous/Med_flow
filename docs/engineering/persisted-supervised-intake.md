# MEDFLOW — Persisted Supervised Intake (Core Capture Slice)

**Status:** Implemented on `feat/persisted-supervised-intake-core`; validation is subject to branch CI and the disposable PostgreSQL integration environment.  
**Data mode:** Synthetic-only.  
**Persistence:** PostgreSQL Core under institutional identity, purpose/facility scope, RLS, audit and transactional outbox.

## 1. Purpose

This slice moves the first structured intake candidate package from a transient preview into the authenticated PostgreSQL Core without changing the patient master or approved clinical record.

It deliberately bridges the existing opaque Core patient identifier to a reviewable set of candidate fields. The legacy ADT demo still uses `DEMO-*` in-memory records; it is not linked by matching names or display strings.

## 2. API

All routes require a verified institutional OIDC access token plus the tenant, facility and purpose request context.

### Create an import

`POST /core/v1/intake-imports`

Required header: `Idempotency-Key`.

The body requires:
- `patient_id`: existing opaque Core patient UUID;
- optional `encounter_id`: an encounter UUID belonging to that patient in the active facility;
- `synthetic: true`;
- one to five supported fields, each with a typed value and its own source system, source record ID, source version and observed timestamp.

The current accepted synthetic field namespace is intentionally narrow:
- `name`: `Paciente DEMO-...`;
- `age`: integer from 0 to 130;
- `sex`: `F`, `M` or `U`;
- `encounter`: `ENC-DEMO-...`;
- `service`: `Servicio DEMO-...`.

Real names, external source identifiers and arbitrary values are rejected. The endpoint is not a PHI ingestion endpoint.

### Read an import

`GET /core/v1/intake-imports/{import_id}`

Returns import metadata and field-level candidates/provenance only when the caller has `capture.import.read` and the patient is visible under the current facility and purpose.

### Review one candidate

`PATCH /core/v1/intake-imports/{import_id}/fields/{field_key}`

Body:
```json
{
  "review_status": "accepted",
  "expected_version": 1
}
```

Allowed review outcomes are `accepted` and `rejected`. Each command requires an `Idempotency-Key` and the current `expected_version`. Import-level row locking and version checks serialize concurrent reviews.

## 3. State model

Import state:
- `pending_human_review`: no candidate has been reviewed;
- `partially_reviewed`: at least one candidate is reviewed and at least one remains pending;
- `reviewed`: every field has an explicit accepted/rejected decision.

Field state:
- `candidate`;
- `accepted`;
- `rejected`.

A field-level `accepted` decision means only that the reviewer accepted that candidate for this intake review. **It does not update patient demographics, verify patient identity, approve a clinical note, create a diagnosis, or write back to an external HIS/EHR.** Promotion to a domain-owned patient or clinical record requires a separate governed workflow and data model.

Comparison state is initially `not_compared`: the Core patient aggregate intentionally stores opaque identity references and no demographics, so MEDFLOW must not imply a comparison against facts it does not hold.

## 4. Persistence and controls

- `capture.intake_imports` and `capture.intake_candidates` are tenant/facility/purpose scoped with forced RLS.
- Candidate values are stored separately from patient master data.
- Per-field source provenance is retained.
- Idempotency records store only the response identifiers/metadata, not a second copy of candidate values.
- Creation and review events use the transactional outbox with the `capture_import` aggregate.
- Access events record create/read/review actions without copying candidate values into the audit record.
- Server-side permissions are independently granted for create, read and review.
- Source fields and candidate value classes are constrained by application contracts and database checks.
- Review updates are limited by database grants and a trigger to version/state changes.

## 5. Verification

The disposable PostgreSQL integration suite covers:
- role grants for capture permissions;
- patient and encounter association;
- create and idempotent replay;
- field-level provenance readback;
- partial and completed review states;
- stale-version rejection;
- facility-scope denial;
- HTTP create/read/review routes.

The ordinary test suite also validates the synthetic-only input contract.

## 6. Deliberate exclusions / production gates

This increment does not implement:
- OCR, ASR, LLM extraction or confidence scoring;
- raw file upload, original media storage or object-store custody;
- real HIS/EHR/FHIR/HL7 connectors;
- patient identity matching, merge or adjudication;
- import-to-patient-demographic or clinical-record promotion;
- PHI processing, production encryption/key management or retention workflows.

Before real data or media are enabled, MEDFLOW still requires an institution-approved identity model, data classification and purpose assessment, encrypted object custody, key management, source contracts, retention/deletion, privacy/legal review, security assessment, operational monitoring, clinical governance where applicable and an explicit production acceptance decision.

The existing transient ADT demo preview remains synthetic-only and separate. This Core slice is also synthetic-only; it must not be described as production patient intake.
