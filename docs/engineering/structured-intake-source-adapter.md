# MEDFLOW — Structured Intake Source Adapter

**Status:** Implemented as a synthetic-only preview adapter on `feat/structured-intake-provenance-adapter`.
**Persistence:** None. The preview is transient and does not update the patient, encounter, bed, clinical record, audit store or outbox.
**Interoperability:** No production HIS/EHR connector is configured.

## Scope

The first adapter accepts a small, versioned JSON envelope and evaluates field-level candidate values against an existing synthetic patient reference. It is deliberately a preview stage, not an identity-resolution service or a clinical-record import.

The current allow-list is limited to:
- `name`
- `age`
- `sex`
- `encounter`
- `service`

The payload must declare `synthetic: true`. Patient references must use the `DEMO-` namespace. Source systems and record identifiers must also use reserved DEMO namespaces. Every provided field carries its own source system, source record identifier, source version and observed timestamp.

## Processing

1. The operator selects the target synthetic patient in the ADT intake workspace.
2. The browser reads a JSON file (8 KiB maximum) and sends it to `POST /api/intake/import-preview`.
3. The adapter rejects unknown keys, unsupported fields, invalid values, missing provenance, non-synthetic packages and patient-reference mismatches.
4. The server compares each candidate with the current synthetic registry value. It returns `match` or `discrepancy`; all returned fields remain in `candidate` review state.
5. The UI displays the field source and the comparison result. No candidate is auto-accepted and no existing value is overwritten.

The comparison is a normalized string/numeric equality check. A match does not establish identity, clinical correctness, source authority or legal validity. No confidence score is fabricated.

## Security and data boundary

- Demo role authorization is enforced server-side; clinical read permission does not imply admission import permission.
- Request size is bounded by the existing 8 KiB JSON body limit.
- Exact-key validation prevents hidden or arbitrary fields from being accepted.
- There is no file persistence, OCR, NLP, LLM extraction, external network call or write-back.
- The adapter must receive synthetic examples only. Do not upload real patient data or PHI.
- Imported values are returned as transient candidates, not written to PostgreSQL, logs, audit events or outbox messages.

## Production gates

Before any real source is enabled, MEDFLOW still needs:
- a governed patient identity model and institutional matching/adjudication workflow;
- customer-approved FHIR/HL7 v2 or vendor-specific source contracts and conformance fixtures;
- institution-bound credentials, trust-store/certificate handling, network allow-lists and outbound policy;
- field-level source precedence, correction and conflict resolution policy;
- protected transient processing and an approved encryption/key-management design for any retained PHI;
- purpose/facility/tenant scoping, explicit permissions, audit review, retention and deletion controls;
- failure/retry/replay semantics and integration monitoring;
- end-to-end PostgreSQL command transactions for any approved write-back, including idempotency, RLS, audit and metadata-only outbox;
- interoperability, privacy, security and clinical governance approval.

The persisted Core currently mints opaque patient references and intentionally does not accept demographic or external patient identifiers. This adapter does not bypass that boundary.
