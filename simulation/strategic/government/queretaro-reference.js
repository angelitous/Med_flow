export const QUERETARO_STATE_REFERENCE = Object.freeze({
  stateCode: "22",
  stateName: "Querétaro",
  censusYear: 2020,
  censusPopulation: 2368467,
  latestStatePopulationReferenceYear: 2025,
  latestStatePopulationReference: 2606836,
  latestStatePopulationReferenceUpdatedAt: "2026-06-01",
  municipal2025AllocationMethod: "2020 municipal census shares proportionally allocated to the 2025 state-level reference; this is a derived estimate, not an official municipal count."
});

export const QUERETARO_MUNICIPALITIES = Object.freeze([
  { code: "22001", municipalityCode: "001", name: "Amealco de Bonfil", population2020: 66841, annualGrowth2010To2020Pct: 0.7 },
  { code: "22002", municipalityCode: "002", name: "Pinal de Amoles", population2020: 27365, annualGrowth2010To2020Pct: 0.1 },
  { code: "22003", municipalityCode: "003", name: "Arroyo Seco", population2020: 13142, annualGrowth2010To2020Pct: 0.2 },
  { code: "22004", municipalityCode: "004", name: "Cadereyta de Montes", population2020: 69075, annualGrowth2010To2020Pct: 0.8 },
  { code: "22005", municipalityCode: "005", name: "Colón", population2020: 67121, annualGrowth2010To2020Pct: 1.5 },
  { code: "22006", municipalityCode: "006", name: "Corregidora", population2020: 212567, annualGrowth2010To2020Pct: 4.1 },
  { code: "22007", municipalityCode: "007", name: "Ezequiel Montes", population2020: 45141, annualGrowth2010To2020Pct: 1.7 },
  { code: "22008", municipalityCode: "008", name: "Huimilpan", population2020: 36808, annualGrowth2010To2020Pct: 0.4 },
  { code: "22009", municipalityCode: "009", name: "Jalpan de Serra", population2020: 27343, annualGrowth2010To2020Pct: 0.7 },
  { code: "22010", municipalityCode: "010", name: "Landa de Matamoros", population2020: 18794, annualGrowth2010To2020Pct: -0.6 },
  { code: "22011", municipalityCode: "011", name: "El Marqués", population2020: 231668, annualGrowth2010To2020Pct: 7.3 },
  { code: "22012", municipalityCode: "012", name: "Pedro Escobedo", population2020: 77404, annualGrowth2010To2020Pct: 2.0 },
  { code: "22013", municipalityCode: "013", name: "Peñamiller", population2020: 19141, annualGrowth2010To2020Pct: 0.4 },
  { code: "22014", municipalityCode: "014", name: "Querétaro", population2020: 1049777, annualGrowth2010To2020Pct: 2.8 },
  { code: "22015", municipalityCode: "015", name: "San Joaquín", population2020: 8359, annualGrowth2010To2020Pct: -0.6 },
  { code: "22016", municipalityCode: "016", name: "San Juan del Río", population2020: 297804, annualGrowth2010To2020Pct: 2.2 },
  { code: "22017", municipalityCode: "017", name: "Tequisquiapan", population2020: 72201, annualGrowth2010To2020Pct: 1.3 },
  { code: "22018", municipalityCode: "018", name: "Tolimán", population2020: 27916, annualGrowth2010To2020Pct: 0.6 }
]);

export const GOVERNMENT_SIMULATION_SOURCES = Object.freeze([
  {
    id: "INEGI_CPV_2020_QRO",
    steward: "INEGI",
    title: "Principales resultados del Censo de Población y Vivienda 2020: Querétaro",
    url: "https://inegi.org.mx/contenidos/productos/prod_serv/contenidos/espanol/bvinegi/productos/nueva_estruc/702825198282.pdf",
    temporalCoverage: "Census 2020; municipal annual average population growth 2010–2020",
    geographicCoverage: "Querétaro state and its 18 municipalities",
    indicatorsUsed: ["municipal_population_2020", "municipal_population_growth_2010_2020"],
    useStatus: "integrated_public_observation",
    caveat: "Historical census reference. The 2010–2020 growth rates are not official forecasts."
  },
  {
    id: "INEGI_MEXICO_EN_CIFRAS_QRO",
    steward: "INEGI",
    title: "México en Cifras: Querétaro (reference updated 2026-06-01)",
    url: "https://www.inegi.org.mx/app/areasgeograficas/?ag=22",
    temporalCoverage: "State population reference year 2025",
    geographicCoverage: "Querétaro state aggregate",
    indicatorsUsed: ["state_population_2025"],
    useStatus: "integrated_public_observation",
    caveat: "The state-level 2025 total is not treated as an observed 2025 population count for each municipality."
  },
  {
    id: "INEGI_GEO_CATALOG",
    steward: "INEGI",
    title: "Catálogo Único de Claves Geoestadísticas",
    url: "https://www.inegi.org.mx/servicios/catalogounico.html",
    temporalCoverage: "Current catalog publication and equivalence tables",
    geographicCoverage: "National; state and municipal geo-statistical keys",
    indicatorsUsed: ["municipality_geostatistical_key"],
    useStatus: "integrated_geographic_crosswalk",
    caveat: "Use current catalog version and equivalence tables when refreshing identifiers."
  },
  {
    id: "DGIS_SINBA_CUBES",
    steward: "Secretaría de Salud / DGIS",
    title: "SINBA Cubos dinámicos: establecimientos, recursos, egresos y servicios",
    url: "https://sinba.salud.gob.mx/cubosdinamicos",
    temporalCoverage: "Dataset-specific; establishment cube documentation surfaced for historical series",
    geographicCoverage: "National with state/municipality dimensions where available",
    indicatorsUsed: ["health_establishments", "physical_resources", "hospital_discharges", "services"],
    useStatus: "candidate_source_pending_extraction",
    caveat: "No DGIS values are embedded in this initial fixture. Validate data vintage, institutional coverage, definitions and missingness before use."
  },
  {
    id: "CONAPO_POPULATION_PROJECTIONS",
    steward: "CONAPO",
    title: "Consejo Nacional de Población: demographic projections",
    url: "https://www.gob.mx/conapo",
    temporalCoverage: "Must be selected from the latest published projection vintage",
    geographicCoverage: "Dataset-dependent",
    indicatorsUsed: ["population_projection", "age_structure", "migration"],
    useStatus: "candidate_source_pending_dataset_selection",
    caveat: "Do not infer projection values from portal summaries. Pin a downloadable dataset, vintage, methodology and geographic granularity before integrating."
  },
  {
    id: "SHCP_TRANSPARENCIA_PRESUPUESTARIA",
    steward: "SHCP",
    title: "Transparencia Presupuestaria",
    url: "https://www.transparenciapresupuestaria.gob.mx/",
    temporalCoverage: "Budget-year and program-specific",
    geographicCoverage: "Federal and, where published, subnational",
    indicatorsUsed: ["public_budget", "health_spending", "investment"],
    useStatus: "candidate_source_pending_extraction",
    caveat: "No public budget values are used as hospital procurement budgets in this prototype."
  }
]);

export function allocateMunicipalPopulation2025() {
  const stateTotal = QUERETARO_STATE_REFERENCE.latestStatePopulationReference;
  const censusTotal = QUERETARO_STATE_REFERENCE.censusPopulation;
  const raw = QUERETARO_MUNICIPALITIES.map(municipality => {
    const exact = stateTotal * municipality.population2020 / censusTotal;
    return {
      ...municipality,
      populationShare2020: municipality.population2020 / censusTotal,
      population2025Estimate: Math.floor(exact),
      allocationRemainder: exact - Math.floor(exact)
    };
  });
  let remaining = stateTotal - raw.reduce((sum, item) => sum + item.population2025Estimate, 0);
  const ranked = [...raw].sort((a, b) =>
    b.allocationRemainder - a.allocationRemainder || a.code.localeCompare(b.code)
  );
  for (let index = 0; index < remaining; index++) {
    ranked[index].population2025Estimate++;
  }
  const remainderByCode = new Map(ranked.map(item => [item.code, item.population2025Estimate]));
  return raw.map(({ allocationRemainder, ...item }) => ({
    ...item,
    population2025Estimate: remainderByCode.get(item.code),
    population2025EstimateType: "derived_estimate_not_official_municipal_count",
    allocationMethod: QUERETARO_STATE_REFERENCE.municipal2025AllocationMethod,
    populationGrowth2010To2020Rate: item.annualGrowth2010To2020Pct / 100
  }));
}
