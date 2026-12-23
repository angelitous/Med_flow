# Querétaro state synthetic population frame

## Decision and intended use

MEDFLOW now represents the statewide resident population using an aggregate, weighted synthetic frame anchored to INEGI's 2025 Encuesta Intercensal (EIC 2025). The frame is a demographic denominator for population-level simulation and capacity sensitivity analysis. It is **not** a named-person census, patient registry, epidemiological case registry, forecast or source of observed hospital utilization.

The frame is statewide (Querétaro, entity code 22). It does not yet allocate residents among the 18 municipalities because a municipality-level EIC 2025 table has not been ingested into this model. It does not assign people to SESEQ, IMSS or ISSSTE catchments.

## Population denominator

| Component | Value | Evidence status |
|---|---:|---|
| Residents in private dwellings | 2,599,947 | INEGI EIC 2025 published estimate |
| Residents in collective dwellings | approximately 6,900 | INEGI EIC 2025 rounded to 0.1 thousand |
| Total resident population represented | approximately 2,606,847 | Sum of the two components; approximate because the collective-dwelling component is rounded |

The private-dwelling count is the exact value reported in the EIC 2025 Querétaro press release. The collective-dwelling component is published as 6.9 thousand, not as an exact unit count; therefore the total must not be presented as an exact census count.

## Demographic construction

The EIC 2025 reports the private-dwelling population as 51.8% women and 48.2% men, with a median age of 32. Its 18 five-year age bands (0–4 through 85+) publish separate rounded shares for men and women.

The module `src/synthetic-hospital/population.js` performs integer allocation as follows:

1. Allocate the 2,599,947 private-dwelling residents between male and female margins using the reported 48.2%/51.8% shares and the largest-remainder method.
2. Allocate each sex margin among its 18 age bands using the age-by-sex shares reported by INEGI. These rounded percentages are normalized within each sex to preserve the published sex totals.
3. Keep the approximately 6,900 collective-dwelling residents in a separate, unstratified bucket. The private-dwelling age-sex profile is not silently applied to this group.
4. Reconcile all 36 age-sex cells exactly to 2,599,947.

This is a deterministic integerized representation of rounded survey percentages. It does not recover microdata or identify individual residents.

## Tripled synthetic sample

The operational hospital demonstration now uses 144 synthetic records instead of 48 (3×). Separately, the population module can return a 144-record stratified resident-demographic sample with expansion weights. Each record contains only a generated ID, state-level geography, sex, five-year age band, a synthetic flag and an expansion weight.

The sample's expansion weights sum to the private-dwelling population denominator. The sample is not a full enumeration of 2.6 million records and does not represent patient encounters, diagnoses, hospital admissions or clinical histories. The collective-dwelling group is kept outside the age-sex weighted sample.

## Operational boundary

- Resident population does not equal active hospital patients.
- Population estimates do not automatically scale beds, staff, admissions, visits, surgeries or laboratory demand.
- The three hospital profiles retain their separately sourced or modeled capacity values; the 501-bed aggregate is unchanged by adding the population frame.
- No municipality allocation, insurer assignment, provider catchment, utilization rate, disease prevalence or incidence is inferred from the population total.
- The frame generates no names, addresses, birth dates, CURP, diagnoses, encounters, patient identifiers or PHI.
- Any future municipality or catchment allocation must use a documented official data product with matching geographic definitions and reference dates.

## API

- `GET /api/synthetic-hospital/population` returns the aggregate state frame.
- `POST /api/synthetic-hospital/population/sample` returns a bounded synthetic demographic sample. The default size is 144; allowed size is 36–5,000 and a seed is required for reproducibility.
- `GET /api/synthetic-hospital/network/population` exposes the same frame through the network service.
- `POST /api/synthetic-hospital/network/population/sample` generates the same bounded sample via the network service.

## Verification

The population tests verify the denominator decomposition, all 36 age-sex cells, sex-margin conservation, sample determinism, unique synthetic identifiers, absence of person-identifying/clinical fields and expansion-weight conservation. The hospital-network experiment runner also asserts that population coverage does not change the 501-bed operational capacity.

## Primary source

INEGI. *Encuesta Intercensal 2025 — Querétaro*, Comunicado de prensa 76/26, published 22 September 2026. Reference date 15 October 2025. [Official Querétaro results PDF](https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/ei/EIC2025-def_QRO.pdf). The release reports 2,599,947 residents in private dwellings, 6.9 thousand in collective dwellings, 51.8% women, 48.2% men, median age 32, and the age-sex distribution used by the model.

**Status:** `SYNTHETIC_POPULATION_FRAME / NOT_A_PATIENT_REGISTRY / NOT_CALIBRATED`.
