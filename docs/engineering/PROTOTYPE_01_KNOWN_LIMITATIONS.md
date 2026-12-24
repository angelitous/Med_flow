# MEDFLOW Prototype 0.1 — Known Limitations (Baseline)

**Baseline candidate:** PR #99 HEAD \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`

These limitations are active until closed by executable evidence.

## Product and data

- The institutional Core and synthetic demo are deliberately separated.
- The command center and three-hospital network use separate volatile state; one local process and one reset endpoint do not make them one source of truth.
- The synthetic network has three hospital profiles and model reference capacities of 120, 291 and 90 beds (501 total). This is not a live census or a verified current inventory.
- Some staffing, throughput, service allocation, arrival, waiting-time and workload values are scenario assumptions, not observed hospital measurements.
- The health-system extract is partial. Its current manifest does not capture the official source URL needed for external reproduction and does not establish all health facilities/catchments in Querétaro.
- The current synthetic demo is reset on server restart; it is not an operational persistence layer.
- Some command-center pages still display fixed demonstration data; do not represent them as connected hospital services.

## Clinical workflow and intelligence

- A complete registration-to-discharge lifecycle is not yet exposed as a single durable, auditable workflow in all three synthetic hospitals.
- The network supports simulated admissions/boarding metrics and explicit transfers, but it does not replace a per-encounter care record.
- Clinical evidence maturity is a review signal, not a diagnosis, probability, treatment recommendation or autonomous action.
- The adaptive clinical-learning runtime and diagnostic maturity gate are staged in dependent PRs and remain research/synthetic-only.
- Synthetic testing does not prove diagnostic accuracy, patient benefit, safety or external generalizability.

## Interoperability and governance

- FHIR R4 / HL7 adapter code and contract tests do not by themselves prove complete FHIR conformance or a production institutional integration.
- No live HIS/ADT, LIS, RIS/PACS, pharmacy or public-sector data integration was performed in this audit.
- PISET's persisted aggregate import/review path is separate from the volatile synthetic network; it is not yet a single real-time source of multi-hospital operational metrics.
- The role selector in the demo is not OIDC, IAM or RBAC.
- The synthetic dataset is not calibrated to actual Querétaro institutional capacity, catchments or patient flow.

## Security, performance and release

- No independent penetration test or formal ASVS 5.0.0 assessment has been completed.
- ZAP artifacts have scanner errors/warnings that require triage; Trivy logs mention suppressed/ignored findings.
- k6 has a short, read-only synthetic burst only; the exported threshold state conflicts with the successful workflow.
- There is no demonstrated 20-VU 10-minute sustained profile, 40/60-VU stress, 30-minute soak or persistent dataset-volume test.
- Database/API/worker restart recovery and complete backup restoration for the prototype workflow are not proven.
- The per-critical-domain 85% line-coverage requirement has not been verified separately from the 88.46% global line coverage.
- The user’s Windows workspace was not used for the baseline CI run; no local installation claim is made.
- The first institutional demo runbook says Node 20 or later, while package metadata requires Node >=22. The runbook must be corrected.
- NOM-004 and NOM-024 are currently listed as vigente in the official standards catalogue, while the 2026 National Infrastructure of Quality programme includes modification activities. Regulatory tracking is required.

## Prohibited claims

Until all gates are independently closed, do not describe MEDFLOW as:

- production-ready or institutionally commissioned;
- legally compliant, NOM-certified, FHIR-conformant or ASVS-certified;
- clinically validated, a diagnostic AI system or an autonomous decision-maker;
- a real-time digital twin of a named hospital;
- a verified census of Querétaro's hospitals or public-health system;
- proven to improve outcomes, mortality, access, efficiency or resource allocation.

Only synthetic software-behavior evidence may be described as demonstrated.
