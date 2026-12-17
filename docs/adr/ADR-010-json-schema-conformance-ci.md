# ADR-010 — Executable JSON Schema conformance in CI

- **ADR ID:** ADR-010
- **Date:** 2026-12-16
- **Status:** Implemented in CI for current v1/v2 registry; compatibility gate, SBOM and machine-readable report remain pending
- **Related:** ADR-009; `contracts/v1/`; `contracts/v2/`; `test/contracts/schema-validation.test.js`

## Context

The previous architecture test parsed schema files as JSON and checked a few properties. It did not compile schemas against their declared dialect or validate positive and negative instances. This was insufficient for the master engineering protocol.

MEDFLOW schemas declare JSON Schema Draft 2020-12. In this dialect, `format` may be annotation-only unless format assertion is explicitly enabled. A schema containing `format: date-time` does not automatically prove timestamp validation.

## Decision

1. Use Ajv 8 with the dedicated Draft 2020-12 implementation (`ajv/dist/2020`) as the executable validator.
2. Use `ajv-formats` for standard format validators with validation enabled. Direct dependency versions are pinned to Ajv 8.20.0 and ajv-formats 3.0.1 in `package.json` and `package-lock.json`.
3. Compile every registered schema in CI with strict mode. A schema compilation error is a CI failure.
4. Validate positive and negative instances for all five v1 schemas and both proposed v2 schemas, not merely JSON parseability.
5. Include unknown-property, missing-required-field, invalid-enum, invalid-date-time, length, regex, nullability and additional-properties cases as relevant.
6. V2 remains a proposed profile and is not activated for external production exchange until v1-to-v2 adapters, producer/consumer compatibility tests and migration are implemented.
7. CI currently records test output in the GitHub Actions log. A structured machine-readable validation artifact and schema/fixture hash attestation remain planned.

## Alternatives

- JSON.parse plus hand-written property assertions: rejected; does not validate JSON Schema semantics.
- Hand-write a partial schema validator: rejected; risks divergence from the dialect and edge cases.
- Ajv draft-07 default implementation: rejected for the current 2020-12 schemas; the library documents a separate implementation for Draft 2020-12.
- Ajv 8 Draft 2020-12 + formats: selected and implemented.

## Security and operational implications

Schemas and fixtures are untrusted input at system boundaries. Validator dependencies are exact-pinned and locked; they must be vulnerability-scanned and included in the SBOM. Do not dynamically download schemas or remote references at runtime. Compile the approved local schema registry during build/startup and bound payload size/depth at the API boundary. CI uses `npm ci` from the committed lockfile and `--ignore-scripts`.

## Verification evidence

- Workflow: [MEDFLOW GitHub Actions](https://github.com/angelitous/Med_flow/actions)
- Validator: `test/contracts/schema-validation.test.js`
- Tested schema set: five v1 contracts and two proposed v2 contracts.
- Test cases include positive examples and negative examples for format, required attributes, enums, hashes, unknown fields and policy keys.
- Current verification: [GitHub Actions run 49955793745](https://github.com/angelitous/Med_flow/actions/runs/49955793745), PR merge ref `5809757173da9adeeda1aa7f71df0935dac5192d`, feature head `2311cab5826a5e36a873f2b54e5aba157e41ea65`. The run completed `npm ci --ignore-scripts --no-audit --no-fund` and `npm test`; TAP reports 56 passed, 0 failed and 0 skipped. The same workflow then completed the simulation and uploaded its five output files. This closes the current-lockfile CI verification item for the inspected run; it does not activate v2 or close the remaining release gates.

## Acceptance criteria

- [x] All registered v1/v2 schemas compile under Draft 2020-12 strict mode.
- [x] At least one positive and multiple negative fixtures execute for every registered schema.
- [x] Invalid `date-time` strings fail because format validation is enabled.
- [x] Unknown fields fail where `additionalProperties: false` applies.
- [x] Exact direct dependency versions and transitive package lock are committed.
- [x] Current PR-head CI passes using `npm ci` with the committed lockfile (run 49955793745; 56/56 tests, no skips).
- [ ] A machine-readable validation report is retained as a CI artifact and identifies schema, validator and fixture hashes.
- [ ] Compatibility tests prove v1/v2 adapters and known producer/consumer behavior before v2 activation.
- [ ] Dependency audit and SBOM generation are integrated into release CI.

## Limitations

Ajv validation proves structural conformance to a schema, not clinical meaning, authorization, source authenticity, transaction isolation, workflow correctness, patient safety or regulatory compliance. Those require separate application, integration, security and institutional tests.

## Reversal conditions

Replace the validator only if another implementation demonstrably supports Draft 2020-12 semantics, the required vocabularies and CI diagnostics, and passes the same conformance suite.

## References

- [JSON Schema 2020-12 release notes](https://json-schema.org/draft/2020-12/release-notes)
- [JSON Schema 2020-12 Validation](https://json-schema.org/draft/2020-12/json-schema-validation)
- [Ajv JSON Schema version support](https://ajv.js.org/json-schema.html)
- [Ajv formats](https://ajv.js.org/packages/ajv-formats.html)
- [Ajv 8.20.0 package metadata](https://www.npmjs.com/package/ajv)
- [ajv-formats 3.0.1 package metadata](https://www.npmjs.com/package/ajv-formats)
