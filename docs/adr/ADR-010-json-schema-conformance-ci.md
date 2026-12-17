# ADR-010 — Executable JSON Schema conformance in CI

- **ADR ID:** ADR-010
- **Date:** 2026-12-16
- **Status:** Accepted target; implementation pending dependency lock and CI integration
- **Related:** ADR-009; `contracts/v1/`; `contracts/v2/`; `test/architecture/contracts-and-pathways.test.js`

## Context

The current architecture test parses schema files as JSON and checks a few properties. It does not compile schemas against their declared dialect or validate positive and negative instances. This is insufficient for the contract requirements in the master engineering protocol.

MEDFLOW schemas declare JSON Schema Draft 2020-12. In this dialect, `format` may be annotation-only unless format assertion is explicitly enabled. A schema containing `format: date-time` does not automatically prove timestamp validation.

## Decision

1. Use Ajv 8 with the dedicated Draft 2020-12 implementation (`ajv/dist/2020`) as the executable validator.
2. Use `ajv-formats` for supported standard format validators, with validation enabled in CI. Candidate exact versions verified on 2026-12-16: Ajv 8.20.0 and ajv-formats 3.0.1. Pin exact versions and commit a package lock before enabling the gate.
3. Compile every registered schema in CI with strict mode. A schema compilation error is a CI failure.
4. Validate positive and negative instances for every contract, not merely JSON parseability.
5. Include boundary, unknown-property, missing-required-field, invalid-enum, invalid-date-time, length, regex, nullability and additional-properties cases as relevant.
6. Add compatibility checks between registered versions and known producers/consumers. Do not activate v2 until adapters and migration tests are implemented.
7. Save a machine-readable validation report as a CI artifact. Record schema ID, schema version, validator version and fixture hash.

## Alternatives

- JSON.parse plus hand-written property assertions: rejected; does not validate JSON Schema semantics.
- Hand-write a partial schema validator: rejected; risks divergence from the dialect and edge cases.
- AJV draft-07 default implementation: rejected for the current 2020-12 schemas; the library documents a separate implementation for Draft 2020-12.
- Ajv 8 Draft 2020-12 + formats: selected.

## Security and operational implications

Schemas and fixtures are untrusted input at system boundaries. Validator dependencies must be pinned, vulnerability-scanned, included in the SBOM and updated through reviewed dependency changes. Do not dynamically download schemas or remote references at runtime. Compile the approved local schema registry during build/startup and bound payload size/depth at the API boundary.

## Acceptance criteria

- All registered v1 and v2 schemas compile under the selected 2020-12 implementation.
- For each schema, at least one positive fixture and negative fixtures for every required invariant are executed.
- An invalid `date-time` string fails when the schema declares format assertion/CI explicitly enforces the validator's format checking.
- Unknown fields fail where `additionalProperties: false` applies.
- The CI run exposes exact schema and validator versions.
- Breaking schema changes fail compatibility checks until migration/adapter evidence is supplied.
- Dependency versions are exact and lockfile/SBOM are committed.

## Limitations

Ajv validation proves structural conformance to a schema, not clinical meaning, authorization, source authenticity, transaction isolation, workflow correctness or regulatory compliance. Those require separate application, integration, security and institutional tests.

## Reversal conditions

Replace the validator only if another implementation demonstrably supports Draft 2020-12 semantics, full required vocabularies and CI diagnostics, and passes the same conformance suite.

## References

- [JSON Schema 2020-12 release notes](https://json-schema.org/draft/2020-12/release-notes)
- [JSON Schema 2020-12 Validation](https://json-schema.org/draft/2020-12/json-schema-validation)
- [Ajv JSON Schema version support](https://ajv.js.org/json-schema.html)
- [Ajv formats](https://ajv.js.org/packages/ajv-formats.html)
- [Ajv 8.20.0 package metadata](https://www.npmjs.com/package/ajv)
- [ajv-formats 3.0.1 package metadata](https://www.npmjs.com/package/ajv-formats)
