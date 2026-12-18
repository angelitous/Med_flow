# Durable Clinical Documentation Lifecycle

**Status:** synthetic, PostgreSQL-backed development slice. It is not an EHR, clinical validation, digital signature service or permission to process PHI.

## Ownership and lifecycle

The Clinical Documentation domain owns a document aggregate and immutable revisions:

1. **Draft:** an authorized author creates a typed draft linked to an existing patient and encounter. Only synthetic content is accepted in this development slice.
2. **Revision:** content is stored as a versioned immutable JSON revision with canonical SHA-256 and an evidence-manifest hash. A revision never overwrites a prior revision.
3. **Evidence:** each revision may link only to task evidence already verified by Capture/Identity. Evidence sources are revalidated before submit, review and sign. The revision stores references and hashes, not source media bytes or copies of candidate values.
4. **Submit:** an author submits a current revision for independent review.
5. **Review:** a different authorized actor approves the exact revision hash or requests changes. Self-review is rejected even when the author also has a generic review permission.
6. **Sign:** only a separate institutional attestation verifier may validate a signer against the exact revision content and evidence-manifest hashes. The client cannot submit a `verified` flag. Without a verifier the endpoint fails closed.
7. **Amend:** a signed document is never edited. An amendment appends a new revision with a required reason code and preserves the prior signature on the previous revision.

## Core routes

- `POST /core/v1/encounters/{encounter_id}/clinical-documents`
- `GET /core/v1/clinical-documents/{document_id}`
- `PATCH /core/v1/clinical-documents/{document_id}` — revise an editable draft.
- `POST /core/v1/clinical-documents/{document_id}/submit`
- `POST /core/v1/clinical-documents/{document_id}/review`
- `POST /core/v1/clinical-documents/{document_id}/sign`
- `POST /core/v1/clinical-documents/{document_id}/amend`

Every mutation requires a valid Idempotency-Key and expected record version when the resource is mutable. Commands write audit and transactional outbox events in the same database transaction.

## Signature boundary

The sign repository accepts an injected `verifyClinicalAttestation` port. A successful verifier must return the same institutional issuer/subject as the authenticated actor, opaque credential and attestation references, provider code, verification time and exact content/evidence hashes. A browser-supplied boolean or document status is never an attestation.

The normal Core server does not configure an institutional verifier, so signing returns `CLINICAL_ATTESTATION_NOT_CONFIGURED`. CI injects a synthetic verifier only in tests. This does not implement e.firma, NOM-151, an institutional PKI, a professional credential registry or legal non-repudiation. Those require an institution-selected, validated provider and governance.

## Data boundaries

- The current contract hard-requires `synthetic: true`.
- No names, clinical content or document bytes are included in outbox envelopes.
- Clinical revisions and evidence manifests are immutable; document content is kept only in the owning clinical schema.
- Evidence references resolve to Capture media, accepted Capture fields or second-actor identity decisions.
- Patient access scope, tenant, facility and purpose are enforced with RLS.
- A signed revision remains signed when a new amendment is appended; the new revision is not signed or approved automatically.

## Remaining production gates

Institutional attestation provider, trusted professional credential/authority registry, signing-key custody, immutable archival/time-stamp policy, validated document templates, clinical governance, privacy/legal assessment, real-data approval, backup/restore and institutional security review remain outstanding.
