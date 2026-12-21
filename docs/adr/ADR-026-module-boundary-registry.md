# ADR-026 — Machine-readable module boundary and implementation registry

- **Status:** Accepted as a repository inventory and contract gate; dependency-graph enforcement is deferred.
- **Date:** 2026-12-21
- **Scope:** Phase C; code ownership, database schema ownership and cross-context interaction rules.
- **Related:** ADR-009, ADR-010, ADR-011; `docs/architecture/domain-catalog.yaml`; `docs/architecture/core-domain-boundaries.md`.

## Context

The repository contains a strategic target domain catalogue, an existing modular-monolith decision, multiple source modules and database schemas, and several target domains that are not yet implemented as dedicated write models.

The strategic domain catalogue and the live repository implementation map answer different questions. Combining them would make planned contexts appear implemented and could conceal ownership ambiguity.

## Decision

1. Keep `docs/architecture/domain-catalog.yaml` as the target bounded-context catalogue.
2. Add `docs/architecture/module-boundary-registry.v1.json` as the current implementation inventory.
3. Use lifecycle states `partial` and `planned`. A module is partial when a code/data slice exists but its complete hospital responsibility is not implemented or commissioned.
4. Assign each current database schema to exactly one owning module in the registry. A module's code paths, data schemas, responsibility and limitations must be explicit.
5. Permit cross-context interaction only through an owning application port, a versioned domain event, a read-only projection or an explicit platform adapter.
6. Prohibit cross-context direct SQL mutation and hidden shared mutable business entities.
7. Keep synthetic demo and simulation modules explicitly separate from institutional identity and clinical authority.
8. Validate the registry schema, source-path existence, unique module IDs, unique database-schema ownership and planned-module constraints in CI.
9. Defer blanket JavaScript import-edge enforcement until the actual dependency graph is inspected and explicit approved edges are recorded; do not introduce a naive rule that breaks legitimate adapter/event-port dependencies.

## Alternatives considered

- Treat every item in `domain-catalog.yaml` as implemented: rejected because the current tree lacks dedicated source/data modules for several target domains.
- Use directory names alone as ownership: rejected because cross-cutting adapters and audit writes do not map cleanly to one folder.
- Split every context into a microservice now: rejected by ADR-011; there is no measured scaling or operations requirement that justifies it.

## Consequences

Positive:
- The strategic target and current implementation state are independently visible.
- New schemas cannot be claimed without assigning one owner.
- CI catches missing code roots and unowned/duplicate database namespaces.

Costs and limits:
- Registry updates are part of code review when modules or schemas change.
- The current test validates registry integrity, not every runtime import or SQL write.
- Some contexts intentionally remain partial because audit code and some cross-cutting behavior are not yet organized into standalone modules.

## Verification

- Ajv Draft 2020-12 schema compilation.
- Unique module identifier and schema-owner assertions.
- Every registered source path exists in the repository.
- Planned modules have no code paths or database schemas.
- Every RLS inventory table points to a registered module owner and existing migration.

## References

- MEDFLOW ADR-011 — modular monolith and Ports and Adapters.
- MEDFLOW Engineering Contracts Standard: https://github.com/angelitous/Med_flow/blob/security/hospital-cyber-resilience-20261221/docs/architecture/contracts-and-pathway-engineering-standard.md
- OWASP ASVS 5.0.0: https://asvs.owasp.org/
- RFC 9700, OAuth 2.0 Security Best Current Practice: https://www.rfc-editor.org/rfc/rfc9700
