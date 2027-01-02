# ADR-059 — Institutional clinical authority source registry and human verification

- **Status:** Proposed; synthetic PostgreSQL integration is implemented, but real institutional authority content and clinical/legal approval are not.
- **Date:** 2026-12-26
- **Owners:** Clinical Documentation / Institutional Governance
- **Related:** ADR-058, migration 0054, clinical-documentation domain, Mexico health-data regulatory matrix.

## Context

The clinical-documentation configuration registry introduced versioned templates and policy records with issuer/title/reference/URI metadata. Those fields were assertions supplied by an authorized configuration author; they did not prove that a source publication existed, that the bytes matched the named publication, or that an institutional authority had checked its applicability.

A URL plus an authority string is not an authenticity guarantee. A SHA-256 digest proves equality with the bytes hashed, not the provenance of those bytes. MEDFLOW therefore needs to preserve the distinction between (a) identifying a claimed authority, (b) a human institutional verifier comparing a controlled copy with an authoritative register/publication, and (c) an institution activating the verified source for its own policy use.

## Decision

Introduce a separate, tenant/facility/purpose-scoped authority-source registry owned by Clinical Documentation. Do not seed default Mexican or international law, norms, standards, guidelines, or institutional policies.

Each authority source has:
- a stable \`source_code\` and immutable numbered revisions;
- source type and jurisdiction;
- stable instrument identifier, title and issuing authority;
- official HTTPS URI;
- an opaque institutional document-register reference;
- SHA-256 of the exact copy reviewed by the institution;
- publication and effective dates;
- optional article, section, numeral or page locator on a consuming policy.

A source revision follows \`draft → verified → active → superseded\`, with exceptional \`suspended\`/\`withdrawn\` terminal states. Verification records a permitted method, an opaque evidence reference, a human comparison note, verifier identity and timestamp. The creator cannot verify their own source. Activation is a separate authorized action. Verification evidence becomes immutable after verification; all lifecycle changes are append-only in a transition log.

Clinical policy revisions must bind an exact \`authority_source_id\`, \`authority_source_version\` and a specific locator. During policy creation/revision, approval, activation and clinical-document resolution, MEDFLOW checks that the source is registered, independently verified, active and currently effective, and that the policy class and source metadata agree. Document snapshots retain the source identifier, revision, digest, locator, verification method/evidence and verifier/activation provenance.

When a source is superseded, suspended or withdrawn, it is no longer eligible for new policy resolution. Historical documents are not rewritten: their immutable revision snapshots preserve the source revision that was used at that time. A replacement source or revision requires a new policy revision and its own approval/activation.

## Verification boundary

MEDFLOW does not currently download, archive, parse, or cryptographically validate official legal publications. An institution's designated reviewer must access the authoritative register or gazette, compare the exact bytes and metadata, place the reviewed copy in its controlled document repository, and enter the resulting reference and digest. \`official_registry\` and \`official_gazette\` verification methods are restricted to government-controlled \`.gob.mx\` hosts; institutional register and signed institutional copy methods require institution-controlled evidence references.

This is a human attestation with audit provenance, not a qualified electronic signature, trusted timestamp, legal opinion, regulator-issued conformance report, or automated determination of applicability. A source may be published and current but not apply to a given institution, role, service, purpose or clinical document.

## Consequences

Positive:
- Policy metadata cannot silently drift away from its specific registered authority source.
- A separate reviewer and activation actor are accountable.
- Changes or withdrawal of a source fail closed for new clinical documents.
- Each signed/drafted clinical revision can retain a reproducible source snapshot.
- The registry can serve institutional, state, federal and professional sources without mixing their jurisdictional authority classes.

Trade-offs / limitations:
- Every institution must own its source register, document custody, review roles and renewal process.
- The application does not independently prove legal authenticity or applicability.
- Hashes and opaque references are useful only if the institution retains the corresponding source bytes and evidence.
- Automated monitoring, retrieval, digital-signature validation, authoritative change detection and legal mapping remain separate future capabilities.
- No real source is pre-approved by this change.

## Validation and release gate

Migration 0054 adds versioned source, revision and transition tables, RLS, immutable guards and audit/resource/command permissions. PostgreSQL integration must exercise source creation, self-verification rejection, independent verification, activation, source supersession, policy binding, document snapshotting, source withdrawal and fail-closed document creation.

Real institutional use remains blocked until the responsible hospital departments determine applicable instruments, verify and retain exact source copies, approve policy content, and separately sign off clinical, legal, privacy, security and operational acceptance.
