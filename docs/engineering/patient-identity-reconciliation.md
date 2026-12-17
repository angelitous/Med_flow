# MEDFLOW — Patient Identity Reconciliation Core

**Status:** First persisted reconciliation vertical slice implemented on \`feat/patient-identity-reconciliation-core\`.
**Validation boundary:** synthetic PostgreSQL integration fixtures only. No institution is provisioned and no live HIS/EHR source is connected.

## 1. Purpose and non-goals

This module links an externally issued identifier to an existing opaque MEDFLOW patient reference after human adjudication. It does not create a patient from an external identifier, infer that two records are the same person, merge patient records, overwrite demographics or automatically mark the overall patient identity as verified.

The accepted identifier link means only that an authorized second reviewer approved that specific identifier-to-patient association under the current institution, facility and purpose context. The patient aggregate remains \`identity_state = unresolved\`; a broader identity-verification policy is a separate workflow.

## 2. Data protection model

The request carries the external identifier over the authenticated API boundary. The application:
1. validates the identifier system URI, type, value length and opaque source-record reference;
2. applies only Unicode NFC normalization and outer whitespace trimming; case and punctuation are preserved;
3. computes HMAC-SHA-256 using an institution-managed secret and a message domain-separated by tenant, system and identifier type;
4. queries persisted fingerprints under the active and retained key versions;
5. never writes the raw identifier to PostgreSQL, audit events, outbox events or command responses.

Persisted identifier data contains only the keyed HMAC, key version, identifier system/type, opaque source-record reference, patient reference and reviewer attribution. A keyed HMAC remains pseudonymous sensitive data; it is not anonymization and must be protected as identity data.

No free-text notes are accepted in the command. Source references are restricted to a bounded opaque-reference character set to reduce accidental capture of names or other personal data.

## 3. Key configuration

Configure these variables in the institution's secret manager and inject them into the Core process:

- \`MEDFLOW_IDENTITY_HMAC_KEYS_JSON\`: JSON object mapping key versions to 64-character hexadecimal encodings of 32-byte secrets.
- \`MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION\`: the version used for newly accepted identifier links.

Example shape (replace the placeholder with a secret generated and held by the institution; never commit the actual secret):

\`\`\`json
{
  "v1": "<64-hex-character-secret>"
}
\`\`\`

The keyring accepts one active key and up to seven retained previous versions. Matching computes fingerprints for every retained version; new accepted links are written under the active version. During rotation, retain previous keys until a separate, institution-approved re-key or re-enrollment process has been completed. This increment does not implement automatic re-HMAC migration, escrow, KMS integration or key destruction workflows. Removing a retained key prematurely can make older identifier links undiscoverable; do not do so.

## 4. Matching outcomes

- \`unmatched\`: no retained fingerprint was found in the current tenant and authorized facility/purpose visibility; creates a \`pending\` case.
- \`same_patient\`: the identifier is already linked to the selected patient; returns \`already_linked\` and does not create another case.
- \`other_patient\`: the same identifier is already linked to one other patient visible in the current context; creates a \`conflict\` case with that patient reference.
- \`multiple_patients\`: more than one existing patient link was found across retained key versions; creates a \`conflict\` case without choosing a winner.

A match outside the current facility/purpose scope is not disclosed. The tenant-wide unique constraint still prevents a later acceptance from linking the same system/type/fingerprint/key-version combination to a second patient; that attempt returns a conflict instead of exposing the other record.

## 5. Human adjudication

The proposal and review permissions are distinct:
- \`patient.identity.match\`: submit candidate identifiers.
- \`patient.identity.adjudicate\`: read the review queue and adjudicate cases.

The proposer cannot adjudicate their own case. PostgreSQL RLS and triggers enforce the separation as well as the repository logic.

Permitted decisions:
- \`accept_identifier\`: only for a \`pending/unmatched\` case; appends a tokenized identifier link and marks the case accepted.
- \`reject_candidate\`: for a pending or conflicted case.
- \`escalate_conflict\`: only for a conflicted case; it never changes the identifier link.

A conflict cannot be accepted against another patient by this API. Patient merges, survivorship rules, duplicate unification and demographic corrections require a separately governed workflow.

## 6. API

All routes require the existing bearer OIDC access token and institutional selectors:
- \`x-medflow-tenant-id\`
- \`x-medflow-facility-id\`
- \`x-medflow-purpose\`
- \`Idempotency-Key\` for command routes

### Create a candidate

\`POST /core/v1/patients/{patient_id}/identity-cases\`

\`\`\`json
{
  "identifier_system": "https://hospital.example.org/mrn",
  "identifier_type": "mrn",
  "identifier_value": "SYNTHETIC-MRN-001",
  "source_record_ref": "SRC-HIS-0001",
  "expected_version": 1
}
\`\`\`

The response returns the case state, opaque patient references, source reference and record versions; it never returns the identifier value or HMAC.

### Review queue

\`GET /core/v1/identity-cases?limit=100\`

Returns cases visible under the adjudicator's tenant, facility, purpose and patient access scopes.

### Adjudicate

\`POST /core/v1/identity-cases/{case_id}/decision\`

\`\`\`json
{
  "decision": "accept_identifier",
  "expected_version": 1,
  "reason_code": "source_verified"
}
\`\`\`

The reason code must be from the governed allow-list. No free-text reason is persisted.

## 7. Transactional and authorization guarantees

- RLS is forced on identifier links, match cases and decision history.
- Case and patient records are scoped by tenant, facility and purpose.
- Candidate creation and adjudication are idempotent and use optimistic record versions.
- A case can have only one terminal transition; decision history is append-only for the runtime role.
- Patient aggregate record version, audit row, metadata-only outbox event and idempotency response commit in the same PostgreSQL transaction.
- Patient version guard permits only a version increment from these identity commands; demographic, status and overall identity-state fields cannot be altered.
- The external identifier token has a tenant-wide unique constraint for each system/type/key-version combination.
- Outbox events contain opaque references and metadata only; no source value or HMAC is included.
- No merge or automatic identity verification is exposed.

## 8. Verification scope and remaining gates

The PostgreSQL integration suite uses synthetic tenant, facility, actor, patient and identifier fixtures. It exercises same-person linking, self-review denial, different-person conflict, escalation, versioning, idempotent replay, key rotation lookup, API routes, RLS, audit and outbox behavior.

Before any institution uses real identifiers, complete:
- institution-specific identity policy and permitted identifier-system registry;
- reviewed normalization rules per source system (this increment deliberately uses conservative normalization);
- secrets-management/KMS, backup and rotation/recovery operations;
- TLS and network boundary verification, rate limiting and abuse monitoring;
- privacy impact, data classification, retention, correction and disclosure workflows;
- reconciliation error handling, duplicate investigation and controlled merge/survivorship design;
- independent security assessment and institutional approval.

The code is an engineering vertical slice, not a clinical identity proofing service, legal compliance certification or production-readiness claim.
