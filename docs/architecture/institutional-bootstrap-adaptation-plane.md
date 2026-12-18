# MEDFLOW — Institutional Bootstrap & Adaptation Plane (IBAP)

**Status:** architecture and executable discovery slice; not a production installer.  
**Deployment target:** institution-controlled on-premises infrastructure in Mexico.  
**Profile contract:** `medflow.institution-profile.v1`.  
**Code boundary:** `src/institutional-bootstrap/`; independent of clinical Core write models.

## 1. Objective

MEDFLOW must install as one governed product and adapt through versioned institutional profiles, not customer-specific code forks. The bootstrap plane discovers the infrastructure and declared capabilities of a hospital, proposes a configuration, validates compatibility and produces an auditable commissioning checklist.

The phrase **first-minute adaptation** describes fast initial readiness and discovery—not automatic activation of every hospital workflow or permission to access production clinical records.

## 2. Logical architecture

```text
Signed MEDFLOW release + pinned dependencies + SBOM
                    |
        Local installer / deployment runner
                    |
       Bootstrap & preflight controller
          |         |          |
   Host/runtime   Institution   Network/config
    checks        profile       checks
          |         |          |
          +---- Profile validator ----+
                    |
        Discovery adapters (read-only)
         |          |          |
      FHIR        OIDC        HL7v2 / DICOM
    metadata    discovery     operator-led
         |          |          |
         +--- capability inventory ---+
                    |
         Mapping and compatibility review
                    |
         Versioned institution profile
                    |
      Approval / staged activation gates
                    |
       MEDFLOW modules + adapters + policies
                    |
      Local health, audit, recovery, evidence
```

IBAP is an administration and configuration plane. It does not become a second clinical system of record and does not own patient or encounter data.

## 3. Bootstrap lifecycle

| Phase | Expected result | Automation boundary |
|---|---|---|
| 0. Package verification | Release version, checksum/signature, dependency and SBOM evidence | Reject untrusted or mismatched artifacts |
| 1. Host preflight | OS/container runtime, CPU/RAM/disk, writable paths, DNS/TLS/time and database reachability checks | Read-only checks; no changes to host policy |
| 2. Institution identity | Institution code, country, timezone, deployment mode and environment | Operator-confirmed; never infer institution identity from IP address |
| 3. Facility topology | Facilities, departments, service aliases, optional campus/location references | Import proposal only; institutional owner confirms names and hierarchy |
| 4. System inventory | HIS/EHR, LIS, RIS/PACS, pharmacy, HR, identity and reporting systems | Explicitly supplied endpoints and owners; no port scanning or credential guessing |
| 5. Capability discovery | Protocol version, resources, supported interactions and metadata | Read-only, allowlisted, bounded requests; no patient queries |
| 6. Mapping | External code, service, facility and identifier mappings | Human approval; ambiguous identity matches remain unresolved |
| 7. Commissioning | Module readiness, adapter tests, role bindings, backup and downtime plan | No production activation until institution signs off |

The intended user experience is a small guided flow: install package, enter institution identity, import the facility/service profile, register system endpoints, review the compatibility report, then commission the selected workflows. The first-minute target applies to local startup, configuration validation and initial metadata checks when all prerequisites are available. It is not a promise to complete institutional governance, integrations, data migration or staff onboarding in one minute.

## 4. Institutional profile contract

The v1 JSON Schema is at `contracts/institutional-bootstrap/v1/institution-profile.schema.json`; an explicitly synthetic sample is at `deployment/profiles/synthetic-reference.json`.

The profile declares:
- institution code, display name, jurisdiction and timezone;
- facilities and their department hierarchy;
- candidate external systems, protocol, endpoint and accountable owner;
- non-secret credential references (never credential values);
- requested modules;
- allowed FHIR origins and default safety policy.

Profiles are schema-versioned, validated as strict objects, and should be stored as immutable revisions with author, reviewer, timestamp and content hash when persistent configuration administration is introduced. Never silently overwrite a profile already used by a commissioned deployment.

### Configuration inheritance

Use three layers:
1. **Product defaults** — safe baseline shipped by MEDFLOW.
2. **Institution profile** — institution-wide facilities, systems, terminology and approved defaults.
3. **Facility/workflow overrides** — explicit narrower settings, inheriting only when no conflict exists.

Resolve configuration deterministically: explicit override > institution value > product default. A child override cannot weaken a hard product safety constraint. Record the source and version of every resolved setting. Do not use environment variables as the long-lived home for institutional workflow configuration; reserve them for runtime secrets and deployment-specific connection values.

## 5. Interoperability discovery

### FHIR

FHIR defines the `CapabilityStatement` resource as a statement of actual server functionality. The standard capabilities interaction uses:

```http
GET [base]/metadata
Accept: application/fhir+json
```

IBAP v0.1 implements a bounded probe that:
- requires an exact operator-approved origin in `integration_policy.allowed_fhir_origins`;
- requires HTTPS (HTTP is permitted only for explicit loopback tests);
- sends GET to the metadata endpoint and rejects redirects;
- uses no bearer token and requests no Patient, Encounter or other clinical resource;
- applies a timeout and response-size ceiling;
- extracts only FHIR version, software label, resource types and interaction codes.

A CapabilityStatement is useful for initial compatibility discovery, but it is not proof that a particular workflow, profile, mapping or write transaction is supported. Validate implementation guides, profile constraints, terminology, authorization scopes, error behavior, rate limits and real test exchanges separately.

### IHE and OpenHIE

Use OpenHIE as a reference for separating domain registries from the interoperability layer and point-of-service systems. Keep institutional facility, workforce, patient-identity and terminology registries distinct from the systems that consume them.

Prefer existing IHE profiles where they match the agreed use case, for example:
- MHD for mobile access to health documents;
- PIXm and PDQm for cross-reference and demographic query use cases;
- ATNA for node authentication and audit-trail patterns.

A profile is not an automatic connector. Select the exact actor, transaction, option and national/regional constraint in an institution-specific interface agreement.

### Non-FHIR systems

HL7 v2, DICOM/DICOMweb, SFTP and proprietary APIs require protocol-specific adapters and test fixtures. v0.1 records these systems but does not attempt active discovery. Never use a generic HTTP probe to claim that an HL7, DICOM, laboratory or pharmacy integration is compatible.

## 6. Safety and security invariants

- No automatic network/port scanning, service enumeration or credential guessing.
- No secrets in JSON profiles, Git, generated reports, URLs, logs or browser storage. Store a reference such as `secret://integrations/his/oauth-client`; resolve it through an institution-managed secret provider at runtime.
- Discovery is disabled unless the endpoint is explicitly registered and the origin is allowlisted.
- No automatic patient matching, record merge, clinical write-back, order transmission, prescribing, triage override or clinical signing.
- A discovery result is technical evidence only. It cannot grant an application permission or establish an institutional source of truth.
- Every integration needs a named owner, direction, source-of-truth declaration, data classification, purpose, freshness expectation, downtime behavior and reconciliation plan before activation.
- No PHI is used by commissioning probes or synthetic acceptance tests.
- Failed, ambiguous or unavailable discovery produces `unknown/pending`, never a silently assumed capability.
- Production rollout requires institution-approved identity, role bindings, network/security review, data governance, workflow owners, backup/restore, downtime and support acceptance.

## 7. Installation distribution

The repository adds a non-root Node container and a loopback-only Compose file for the **synthetic demonstration**. It is intentionally not presented as the production hospital stack: it has no institutional IdP, persistent production database, secret provider or approved integrations.

The production package must evolve to include:
- signed, immutable release artifacts and an SBOM;
- pinned runtime/container versions and vulnerability policy;
- environment-specific installer manifests;
- a separately privileged, checksum-verified migration job;
- institution-managed PostgreSQL, object storage, IdP, keys and backups;
- readiness checks against required dependencies (distinct from process liveness);
- upgrade/rollback or forward-fix instructions, backup verification and recovery drills;
- export/exit tooling and a documented local support boundary.

The first operational topology remains a modular monolith with local workers. Do not introduce Kubernetes or microservices merely to make the installer appear modern; select them only when hospital infrastructure, scale, fault isolation and operator capability justify them.

## 8. Executable scope in this increment

- Strict institution profile schema and duplicate-ID checks.
- CLI `npm run medflow:bootstrap:check` for validation and commissioning status.
- CLI `npm run medflow:bootstrap:probe -- --system-id HIS-01` for FHIR-only, read-only metadata discovery from a profile.
- Integration allowlist, HTTPS, redirect rejection, timeout and response-size tests.
- Loopback-bound synthetic Compose quick start.
- No persistent profile registry, setup UI, automatic mapping, IdP provisioning, production migration runner, non-FHIR connector or write-back.

## 9. Acceptance gates for the next increments

1. Installer repeatability: clean install, re-run, upgrade, rollback/forward-fix, partial failure and no internet-egress test.
2. Host compatibility: declared minimum CPU/RAM/disk, supported Linux distributions, containerd/Docker versions, reverse proxy and TLS.
3. Identity bootstrap: OIDC discovery with explicit issuer/audience/JWKS validation, tenant/facility provisioning and least-privilege role templates.
4. Facility/service import: versioned CSV/FHIR Location ingestion, duplicate detection and review workflow.
5. Integration workbench: FHIR profile/ImplementationGuide validation, IHE actor/transaction selection, HL7 v2 and DICOM conformance tests.
6. Configuration registry: immutable profile versions, signed approvals, diff, staged promotion and rollback.
7. Production commissioning: network segmentation, secrets, backups, restore drills, downtime simulation, audit export and acceptance by institutional owners.

## References

- HL7 FHIR R5, [HTTP capabilities interaction](https://fhir.hl7.org/fhir/http.html).
- HL7 FHIR R5, [CapabilityStatement](https://hl7.org/fhir/R5/capabilitystatement.html).
- OpenHIE, [Framework and architecture components](https://ohie.org/framework/) and [architecture specification](https://guides.ohie.org/arch-spec/architecture-specification/overview-of-the-architecture).
- IHE IT Infrastructure, [Technical Framework and profiles](https://profiles.ihe.net/ITI/).
- OpenHIM, [Interoperability Layer design overview](https://openhim.org/docs/dev-guide/design-overview/).


## Persistent registry and setup wizard increment (v0.2)

The authenticated setup workspace is served at `/core/institution-setup.html`. Its client uses the same OIDC Authorization Code + PKCE flow as the identity-review application, but has its own exact callback path. The client supplies tenant and facility selectors; the Core independently resolves the principal, active membership, facility membership, role binding, purpose and permission.

The `organization` schema now owns:
- `institution_profiles`: profile identity, latest revision number and currently active registry revision;
- `institution_profile_revisions`: immutable JSON profile body, schema version, SHA-256, author, independent approver, activator and lifecycle status;
- `institution_profile_transitions`: append-only state history;
- `institution_profile_idempotency`: actor-scoped command replay records.

The profile body is immutable after insertion. Supported transitions are `draft → approved → active`, with the previous active version moved to `superseded`. Approval rejects the author as reviewer. All mutations, version checks, idempotency results, audit records and transition history commit in one PostgreSQL transaction under tenant/facility/purpose RLS.

The setup screen constructs one facility through guided fields. Its JSON editor can validate a larger topology payload, but persistence and activation remain scoped to the tenant/facility selected in the authenticated IAM context; it does not provision or activate any additional facility. An organization-wide registry scope and coordinated multi-facility promotion remain future work. Validation is non-persistent. Save creates a draft, revision creates the next version, and independent review/activation are explicit actions. A profile marked `production` cannot yet be activated: a production commissioning workflow and its acceptance evidence are not implemented.

This is not a module orchestration runtime. No profile setting automatically grants access, changes the Core data model, applies a clinical workflow, creates external credentials or enables connector traffic. The next increment must add signed configuration promotion, facility-wide governance semantics, profile diff/rollback, policy compatibility checks and commissioning evidence before production activation is reconsidered.
