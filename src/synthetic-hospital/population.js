const PRIVATE_DWELLINGS_POPULATION = 2599947;
const COLLECTIVE_DWELLINGS_POPULATION_APPROX = 6900;
const TOTAL_RESIDENTS_APPROX = PRIVATE_DWELLINGS_POPULATION + COLLECTIVE_DWELLINGS_POPULATION_APPROX;

const SEX_SHARES = [
  { id: "male", label: "Hombres", weight: 48.2 },
  { id: "female", label: "Mujeres", weight: 51.8 }
];

const AGE_SEX_SHARES = [
  { ageBand: "0-4", male: 2.7, female: 2.6 },
  { ageBand: "5-9", male: 3.6, female: 3.5 },
  { ageBand: "10-14", male: 4.1, female: 3.9 },
  { ageBand: "15-19", male: 4.3, female: 4.1 },
  { ageBand: "20-24", male: 4.1, female: 4.2 },
  { ageBand: "25-29", male: 4.0, female: 4.3 },
  { ageBand: "30-34", male: 4.1, female: 4.4 },
  { ageBand: "35-39", male: 3.8, female: 4.2 },
  { ageBand: "40-44", male: 3.6, female: 4.0 },
  { ageBand: "45-49", male: 3.1, female: 3.6 },
  { ageBand: "50-54", male: 3.0, female: 3.3 },
  { ageBand: "55-59", male: 2.2, female: 2.6 },
  { ageBand: "60-64", male: 1.9, female: 2.1 },
  { ageBand: "65-69", male: 1.4, female: 1.9 },
  { ageBand: "70-74", male: 1.0, female: 1.1 },
  { ageBand: "75-79", male: 0.6, female: 0.8 },
  { ageBand: "80-84", male: 0.5, female: 0.5 },
  { ageBand: "85+", male: 0.3, female: 0.5 }
];

const SOURCE = {
  institution: "INEGI",
  program: "Encuesta Intercensal 2025",
  publicationDate: "2026-09-22",
  referenceDate: "2025-10-15",
  url: "https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/ei/EIC2025-def_QRO.pdf",
  state: "Querétaro",
  stateCode: "22"
};

function allocateLargestRemainder(total, entries) {
  if (!Number.isSafeInteger(total) || total < 0 || !Array.isArray(entries) || entries.length === 0) {
    throw new TypeError("Invalid total or allocation entries.");
  }
  const weightTotal = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (!Number.isFinite(weightTotal) || weightTotal <= 0 ||
      entries.some(entry => !Number.isFinite(entry.weight) || entry.weight < 0)) {
    throw new TypeError("Allocation weights must be finite and non-negative.");
  }

  const allocations = entries.map(entry => {
    const exact = total * entry.weight / weightTotal;
    const count = Math.floor(exact);
    return { id: entry.id, count, remainder: exact - count };
  });
  let unallocated = total - allocations.reduce((sum, item) => sum + item.count, 0);
  const priority = [...allocations].sort((left, right) =>
    right.remainder - left.remainder || left.id.localeCompare(right.id)
  );
  for (let index = 0; index < unallocated; index += 1) {
    priority[index].count += 1;
  }
  return new Map(allocations.map(item => [item.id, item.count]));
}

function buildPopulationFrame() {
  const sexCounts = allocateLargestRemainder(PRIVATE_DWELLINGS_POPULATION, SEX_SHARES);
  const maleAgeCounts = allocateLargestRemainder(
    sexCounts.get("male"),
    AGE_SEX_SHARES.map(item => ({ id: item.ageBand, weight: item.male }))
  );
  const femaleAgeCounts = allocateLargestRemainder(
    sexCounts.get("female"),
    AGE_SEX_SHARES.map(item => ({ id: item.ageBand, weight: item.female }))
  );

  const ageSexCohorts = AGE_SEX_SHARES.map(item => ({
    ageBand: item.ageBand,
    male: maleAgeCounts.get(item.ageBand),
    female: femaleAgeCounts.get(item.ageBand),
    total: maleAgeCounts.get(item.ageBand) + femaleAgeCounts.get(item.ageBand)
  }));
  const ageCohorts = ageSexCohorts.map(item => ({
    ageBand: item.ageBand,
    population: item.total
  }));

  return {
    modelVersion: "1.0.0",
    classification: "SYNTHETIC_POPULATION_FRAME",
    geography: {
      country: "México",
      entity: "Querétaro",
      entityCode: "22",
      level: "STATE"
    },
    reference: SOURCE,
    population: {
      privateDwellingsResidents: PRIVATE_DWELLINGS_POPULATION,
      collectiveDwellingsResidentsApprox: COLLECTIVE_DWELLINGS_POPULATION_APPROX,
      totalResidentsApprox: TOTAL_RESIDENTS_APPROX,
      totalMethod: "private-dwelling estimate + collective-dwelling count rounded by INEGI to 6.9 thousand",
      collectivePopulationIsApproximate: true
    },
    demographicStructure: {
      privateDwellingsSexSharesPct: { male: 48.2, female: 51.8 },
      privateDwellingsSexCounts: {
        male: sexCounts.get("male"),
        female: sexCounts.get("female")
      },
      ageMedianYears: 32,
      ageSexCohorts,
      ageCohorts,
      allocationMethod: "largest-remainder integer allocation; rounded published age-sex shares are normalized within each sex to preserve the published 48.2/51.8 sex margins",
      scope: "Age-sex cohort counts apply to residents in private dwellings only. Collective-dwelling residents remain an unstratified approximate bucket."
    },
    surveyIndicators: {
      healthServiceAffiliationPct: 77.7,
      disabilityPct: 3.9,
      reportedMentalConditionPct: 1.0,
      sourceScope: "INEGI EIC 2025 reported state-level indicators; rates are not assigned to individuals."
    },
    municipalAllocation: {
      status: "NOT_IMPLEMENTED",
      reason: "This frame does not infer 2025 municipality totals from 2020 census shares. A municipality-level EIC 2025 table must be ingested before municipal allocation is represented."
    },
    constraints: [
      "This is an aggregate synthetic population frame, not a named-person census or patient registry.",
      "No real person identifiers, names, addresses, diagnoses, encounters or clinical records are generated.",
      "The 6.9 thousand collective-dwelling population figure is rounded and therefore approximate.",
      "The survey's sex and age structure is applied only to the private-dwelling population denominator.",
      "Hospital beds, admissions, visits and transfers are separate operational quantities and are not multiplied by resident population."
    ]
  };
}

const POPULATION_FRAME = buildPopulationFrame();

function seededRandom(seed) {
  let state = Number(seed) >>> 0;
  return function random() {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function getQueretaroPopulationFrame() {
  return structuredClone(POPULATION_FRAME);
}

export function createSyntheticResidentSample({ size = 144, seed = 20261223 } = {}) {
  const cohorts = POPULATION_FRAME.demographicStructure.ageSexCohorts.flatMap(item => [
    { id: item.ageBand + ":male", ageBand: item.ageBand, sex: "male", population: item.male },
    { id: item.ageBand + ":female", ageBand: item.ageBand, sex: "female", population: item.female }
  ]);
  if (!Number.isInteger(size) || size < cohorts.length || size > 5000) {
    throw new RangeError("Sample size must be an integer between " + cohorts.length + " and 5000.");
  }
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
    throw new RangeError("Sample seed must be an unsigned 32-bit integer.");
  }

  const extras = allocateLargestRemainder(
    size - cohorts.length,
    cohorts.map(item => ({ id: item.id, weight: item.population }))
  );
  const records = [];
  let sequence = 0;
  for (const cohort of cohorts) {
    const cohortSampleSize = 1 + extras.get(cohort.id);
    const expansionWeight = cohort.population / cohortSampleSize;
    for (let index = 0; index < cohortSampleSize; index += 1) {
      sequence += 1;
      records.push({
        id: "SYN-QRO-RES-" + String(sequence).padStart(4, "0"),
        geographyLevel: "STATE_AGGREGATE",
        geographyCode: SOURCE.stateCode,
        ageBand: cohort.ageBand,
        sex: cohort.sex,
        synthetic: true,
        recordType: "RESIDENT_DEMOGRAPHIC_SAMPLE",
        expansionWeight,
        populationFrameVersion: POPULATION_FRAME.modelVersion
      });
    }
  }

  const random = seededRandom(seed);
  for (let index = records.length - 1; index > 0; index -= 1) {
    const target = Math.floor(random() * (index + 1));
    [records[index], records[target]] = [records[target], records[index]];
  }

  return {
    classification: "SYNTHETIC_ONLY",
    sampleMethod: "STRATIFIED_SYNTHETIC_SAMPLE_WITH_EXPANSION_WEIGHTS",
    sampleSize: size,
    seed,
    representedPopulation: POPULATION_FRAME.population.privateDwellingsResidents,
    excludedApproximateCollectiveResidents: POPULATION_FRAME.population.collectiveDwellingsResidentsApprox,
    records
  };
}
