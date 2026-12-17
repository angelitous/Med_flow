# MEDFLOW evidence register

**Review date:** 2026-12-16  
**Scope:** architecture and engineering baseline for an on-premises integrated hospital operating system in Mexico.  
**Classification:** research/evidence register; not legal advice, clinical validation, certification or proof of product conformity.

## Evidence interpretation rules

- **Normative standard / official regulation:** defines requirements or a legal obligation within its stated scope. It does not certify MEDFLOW by being cited.
- **Official technical specification:** defines an interface or data model; it does not prove a particular institution supports it.
- **Scientific or observational evidence:** transferability depends on population, methodology and setting.
- **Industrial engineering guidance:** informs design but is not equivalent to clinical evidence or a binding standard.
- **Engineering hypothesis:** a proposed design that must be validated with MEDFLOW workloads and institutional conditions.

Every architecture claim must identify its applicability conditions, known limitations and validation method. Re-check current legal and standards status before each institutional pilot and at least during each major release.

## Primary evidence

| ID | Source / status | Evidence supported | Limitations and MEDFLOW application |
|---|---|---|---|
| E-001 | ISO/IEC/IEEE 15288:2023, Edition 2, published May 2023. [ISO](https://www.iso.org/standard/81702.html) | Common system life-cycle process framework covering conception, development, production, utilization, support and retirement. | It does not prescribe a specific lifecycle model, architecture, method or modelling technique. Use for lifecycle governance and traceability, not as proof that MEDFLOW follows the standard. |
| E-002 | ISO/IEC/IEEE 42010:2022, Edition 2, published November 2022. [ISO](https://www.iso.org/standard/74393.html) | Requirements for architecture descriptions and their structure/expression across systems, enterprises and products. | It specifies architecture-description requirements, not what architecture to choose. Use for viewpoints, concerns, stakeholders and architecture records. |
| E-003 | IEC 80001-1:2021. [ISO/IEC catalogue](https://www.iso.org/standard/72058.html) | Organizational risk-management framework before, during and after connecting health IT systems to IT networks incorporating medical devices; balances safety, effectiveness and security. | Applicability depends on the actual connected network and medical-device boundary. It is not an assertion that every MEDFLOW module is a medical device or that MEDFLOW is conformant. |
| E-004 | IEC 62304:2006 + Amendment 1:2015; current edition confirmation shown by IEC/ISO catalogue in 2023. [ISO](https://www.iso.org/standard/38421.html) | Software life-cycle processes for medical-device software. | Apply only after intended-use and regulatory scope assessment. It does not itself cover the complete device validation or risk-management system. |
| E-005 | ISO 14971:2019, reviewed and confirmed in 2025. [ISO](https://www.iso.org/standard/72704.html) | Risk-management process for medical devices across the lifecycle. | Conditional on medical-device scope; not a generic product quality certificate. |
| E-006 | NOM-004-SSA3-2012, displayed as vigente in the official Mexican standards registry on 2026-12-16. [SIDOF official text](https://sidof.segob.gob.mx/notas/docFuente/5272787) · [PLATIICA registry](https://platiica.economia.gob.mx/normalizacion/NOM-004-SSA3-2012/) | Clinical-record integration, content, use, handling, archive, conservation, ownership/titularity and confidentiality. Applies to healthcare personnel and providers in public, social and private sectors. | MEDFLOW customer configuration and legal review must map each required document, note, signature, retention and custody obligation. Do not claim compliance based on a checklist alone. |
| E-007 | NOM-024-SSA3-2012, displayed as vigente in the official Mexican standards registry on 2026-12-16. [PLATIICA registry](https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/) | Electronic health-information registration systems and information exchange within the scope stated in the standard. | Determine whether the specific product, deployment and customer obligations are in scope; map applicable catalogues, security, exchange and conformance requirements. Status must be rechecked before deployment. |
| E-008 | DOF decree published 20 March 2025. [Official decree](https://dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025) | Re-issued the LGPDPPSO for data held by obligated public entities and LFPDPPP for data held by private parties; the decree's transitional provisions abrogated the earlier 2017 and 2010 laws from its entry into force. | Determine controller/processor roles, legal basis, sensitive-data duties, authority, state-level rules and institution-specific obligations with qualified counsel. Do not use obsolete law names or assume one supervisory authority applies to every customer. |
| E-009 | HL7 FHIR publication directory, checked 2026-12-16. [HL7](https://www.hl7.org/fhir/directory.html) | R5 (5.0.0, published 2023-03-26) is the current published core release shown; the R6 sequence is marked work in progress, with ballot/snapshot builds. | Production integration must use the partner's agreed FHIR release and implementation guide/profile. Some valid partner implementations remain on R4. Do not impose R5 solely because it is the current published release. |
| E-010 | JSON Schema Draft 2020-12 release notes and validation specification. [Release notes](https://json-schema.org/draft/2020-12/release-notes) · [Validation spec](https://json-schema.org/draft/2020-12/json-schema-validation) | The `format` keyword is split into annotation and assertion vocabularies; validators must implement/enable assertion semantics to fail invalid formats. | Parsing a schema JSON file is not instance validation. MEDFLOW needs a real Draft 2020-12 validator and positive/negative fixtures in CI. |
| E-011 | Ajv v8 official documentation and package metadata. [JSON Schema support](https://ajv.js.org/json-schema.html) · [ajv-formats](https://ajv.js.org/packages/ajv-formats.html) · [npm Ajv 8.20.0](https://www.npmjs.com/package/ajv) · [npm ajv-formats 3.0.1](https://www.npmjs.com/package/ajv-formats) | Ajv supports Draft 2020-12 via a distinct implementation; ajv-formats supplies date-time, uri and other standard format validators. | Proposed validator choice in ADR-010. Pin exact dependencies, commit lockfile, enable format validation, generate SBOM and validate with actual fixtures before claiming contract conformance. |
| E-012 | CloudEvents specification. [Specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md) | Defines standard event context attributes including `specversion`, `id`, `source` and `type`; producer uniqueness uses source + id. | CloudEvents does not supply MEDFLOW authorization, transaction atomicity, exactly-once delivery, global ordering or PHI security. Use opaque payload references and separate application guarantees. |
| E-013 | NIST Cybersecurity Framework 2.0, February 2024. [NIST](https://www.nist.gov/cyberframework) | Risk-management outcome taxonomy for governance, identification, protection, detection, response and recovery. | It is not a prescriptive control implementation or product certification. Tailor to institutional risk and applicable controls. |
| E-014 | NIST SP 800-207, Zero Trust Architecture, August 2020. [NIST](https://csrc.nist.gov/pubs/sp/800/207/final) | Network location alone must not confer implicit trust; subject/device are authenticated and authorized before resource access. | Use as a security architecture principle; map to the hospital's identity, device, network and access tooling. |
| E-015 | Google SRE guidance on overload, backoff and graceful degradation. [Google SRE book](https://sre.google/sre-book/addressing-cascading-failures/) | Describes overload, resource exhaustion, load shedding and exponential backoff as controls against cascading failures. | Industrial guidance, not a hospital clinical standard. Validate queue bounds, concurrency and graceful degradation in MEDFLOW load/fault tests. |

## Evidence gaps

1. No institution-specific discovery has established the real HIS/EHR/LIS/RIS/PACS interfaces, profiles, source-of-truth or data quality.
2. No representative hospital workload has established throughput, latency, storage growth, concurrency or resource limits.
3. No hardware platform has passed installation, soak, outage, backup or restore tests.
4. No legal opinion has determined controller/processor roles, public/private and federal/state obligations, lawful purposes, retention or transfer conditions for a specific deployment.
5. No intended-use assessment has determined whether a proposed clinical feature falls within medical-device software regulation.
6. No clinical evaluation, usability study or institutional safety case has validated the product for patient care.
7. No independent security assessment has tested a production identity, authorization, encryption, network or key-management implementation.

## Decision rule

Evidence gaps are not filled by a technology choice. Keep the affected feature disabled, synthetic-only or non-authoritative until the required evidence class and acceptance test exist. Update this register when a source changes, a customer-specific interpretation is obtained or an experiment produces new evidence.
