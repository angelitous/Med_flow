export const QUERETARO_STATE_REFERENCE = Object.freeze({
  stateCode: "22",
  stateName: "Querétaro",
  censusYear: 2020,
  censusPopulation: 2368467,
  latestStatePopulationReferenceYear: 2025,
  latestStatePopulationReference: 2606836,
  latestStatePopulationReferenceUpdatedAt: "2026-06-01",
  eic2025ReferenceDate: "2025-10-15",
  eic2025PublicationDate: "2026-09-22",
  eic2020To2025AnnualPrivateDwellingsGrowthRate: 0.017,
  eic2025PopulationPrivateDwellings: 2599947,
  eic2025PopulationCollectiveDwellings: 6889,
  eic2025PopulationCollectiveDwellingsMethod: "Derived as the state total population reference (2,606,836) minus the sum of municipal EIC 2025 estimates for residents in occupied private dwellings (2,599,947); the EIC state release reports the residual as approximately 6.9 thousand people in collective dwellings.",
  eic2025MunicipalPopulationBasis: "Estimated residents in occupied private dwellings by municipality; collective-dwelling residents are included in the state total but are not allocated to municipalities in this baseline."
});

export const QUERETARO_MUNICIPALITIES = Object.freeze([
  { code: "22001", municipalityCode: "001", name: "Amealco de Bonfil", population2020: 66841, population2025PrivateDwellings: 72991, annualGrowth2010To2020Pct: 0.7, surfaceKm2: 713.3, economicRegion: "Sur" },
  { code: "22002", municipalityCode: "002", name: "Pinal de Amoles", population2020: 27365, population2025PrivateDwellings: 23498, annualGrowth2010To2020Pct: 0.1, surfaceKm2: 712.1, economicRegion: "Sierra Gorda" },
  { code: "22003", municipalityCode: "003", name: "Arroyo Seco", population2020: 13142, population2025PrivateDwellings: 12680, annualGrowth2010To2020Pct: 0.2, surfaceKm2: 732.1, economicRegion: "Sierra Gorda" },
  { code: "22004", municipalityCode: "004", name: "Cadereyta de Montes", population2020: 69075, population2025PrivateDwellings: 69396, annualGrowth2010To2020Pct: 0.8, surfaceKm2: 1347.4, economicRegion: "Semidesierto" },
  { code: "22005", municipalityCode: "005", name: "Colón", population2020: 67121, population2025PrivateDwellings: 74622, annualGrowth2010To2020Pct: 1.5, surfaceKm2: 810.3, economicRegion: "Semidesierto" },
  { code: "22006", municipalityCode: "006", name: "Corregidora", population2020: 212567, population2025PrivateDwellings: 242362, annualGrowth2010To2020Pct: 4.1, surfaceKm2: 234.9, economicRegion: "Centro" },
  { code: "22007", municipalityCode: "007", name: "Ezequiel Montes", population2020: 45141, population2025PrivateDwellings: 52896, annualGrowth2010To2020Pct: 1.7, surfaceKm2: 300.2, economicRegion: "Sur" },
  { code: "22008", municipalityCode: "008", name: "Huimilpan", population2020: 36808, population2025PrivateDwellings: 39496, annualGrowth2010To2020Pct: 0.4, surfaceKm2: 388.1, economicRegion: "Centro" },
  { code: "22009", municipalityCode: "009", name: "Jalpan de Serra", population2020: 27343, population2025PrivateDwellings: 27760, annualGrowth2010To2020Pct: 0.7, surfaceKm2: 1186.2, economicRegion: "Sierra Gorda" },
  { code: "22010", municipalityCode: "010", name: "Landa de Matamoros", population2020: 18794, population2025PrivateDwellings: 18347, annualGrowth2010To2020Pct: -0.6, surfaceKm2: 719.4, economicRegion: "Sierra Gorda" },
  { code: "22011", municipalityCode: "011", name: "El Marqués", population2020: 231668, population2025PrivateDwellings: 327130, annualGrowth2010To2020Pct: 7.3, surfaceKm2: 747.6, economicRegion: "Centro" },
  { code: "22012", municipalityCode: "012", name: "Pedro Escobedo", population2020: 77404, population2025PrivateDwellings: 80686, annualGrowth2010To2020Pct: 2.0, surfaceKm2: 323.2, economicRegion: "Sur" },
  { code: "22013", municipalityCode: "013", name: "Peñamiller", population2020: 19141, population2025PrivateDwellings: 20142, annualGrowth2010To2020Pct: 0.4, surfaceKm2: 695.0, economicRegion: "Semidesierto" },
  { code: "22014", municipalityCode: "014", name: "Querétaro", population2020: 1049777, population2025PrivateDwellings: 1091777, annualGrowth2010To2020Pct: 2.8, surfaceKm2: 682.7, economicRegion: "Centro" },
  { code: "22015", municipalityCode: "015", name: "San Joaquín", population2020: 8359, population2025PrivateDwellings: 8778, annualGrowth2010To2020Pct: -0.6, surfaceKm2: 276.8, economicRegion: "Semidesierto" },
  { code: "22016", municipalityCode: "016", name: "San Juan del Río", population2020: 297804, population2025PrivateDwellings: 323961, annualGrowth2010To2020Pct: 2.2, surfaceKm2: 770.9, economicRegion: "Sur" },
  { code: "22017", municipalityCode: "017", name: "Tequisquiapan", population2020: 72201, population2025PrivateDwellings: 84432, annualGrowth2010To2020Pct: 1.3, surfaceKm2: 369.6, economicRegion: "Sur" },
  { code: "22018", municipalityCode: "018", name: "Tolimán", population2020: 27916, population2025PrivateDwellings: 28993, annualGrowth2010To2020Pct: 0.6, surfaceKm2: 680.7, economicRegion: "Semidesierto" }
]);

export const GOVERNMENT_SIMULATION_SOURCES = Object.freeze([
  {
    id: "INEGI_EIC_2025_QRO",
    steward: "INEGI",
    title: "Encuesta Intercensal 2025 — municipal population estimates for Querétaro",
    url: "https://www.inegi.org.mx/programas/eic/2025/#tabulados",
    supportingPublicationUrl: "https://site.legislaturaqueretaro.gob.mx/CloudPLQ/SerPar/Gacetas/G062_TI_61.pdf#page=59",
    publicationDate: "2026-09-22",
    referenceDate: "2025-10-15",
    tabulationQueryDate: "2026-11-04",
    temporalCoverage: "EIC 2025",
    geographicCoverage: "Querétaro state and its 18 municipalities",
    indicatorsUsed: ["municipal_population_private_dwellings_2025", "state_private_dwellings_growth_rate_2020_2025"],
    useStatus: "integrated_public_observation",
    caveat: "Municipal values estimate residents of occupied private dwellings. The state aggregate includes 6,889 residents in collective dwellings, which are not allocated to municipal planning nodes in this baseline."
  },
  {
    id: "INEGI_MUNICIPAL_SURFACE_2025_QRO",
    steward: "INEGI",
    title: "Superficie continental municipal de Querétaro (2025)",
    url: "https://site.legislaturaqueretaro.gob.mx/CloudPLQ/SerPar/Gacetas/G062_TI_61.pdf#page=59",
    temporalCoverage: "Municipal surface-area indicator, reference year 2025",
    geographicCoverage: "Querétaro state and its 18 municipalities",
    indicatorsUsed: ["municipal_continental_surface_km2_2025"],
    useStatus: "integrated_public_observation_reproduced_in_state_legislative_annex",
    caveat: "INEGI geographic/environmental indicator reproduced in the 2026 Querétaro legislative annex; retain the stated unit km2 and the reference year."
  },
  {
    id: "INEGI_CPV_2020_QRO",
    steward: "INEGI",
    title: "Principales resultados del Censo de Población y Vivienda 2020: Querétaro",
    url: "https://inegi.org.mx/contenidos/productos/prod_serv/contenidos/espanol/bvinegi/productos/nueva_estruc/702825198282.pdf",
    temporalCoverage: "Census 2020; municipal annual average population growth 2010–2020",
    geographicCoverage: "Querétaro state and its 18 municipalities",
    indicatorsUsed: ["municipal_population_2020", "municipal_population_growth_2010_2020"],
    useStatus: "integrated_public_observation",
    caveat: "Historical municipal total-population reference. These rates are not official forecasts and are not directly comparable to EIC 2025 private-dwelling estimates; extrapolating them onto the EIC baseline is labeled as sensitivity only."
  },
  {
    id: "INEGI_MEXICO_EN_CIFRAS_QRO",
    steward: "INEGI",
    title: "México en Cifras: Querétaro (reference updated 2026-06-01)",
    url: "https://www.inegi.org.mx/app/areasgeograficas/?ag=22",
    temporalCoverage: "State population reference year 2025",
    geographicCoverage: "Querétaro state aggregate",
    indicatorsUsed: ["state_population_2025_total"],
    useStatus: "integrated_public_observation",
    caveat: "The state total of 2,606,836 includes 2,599,947 residents in occupied private dwellings and 6,889 residents in collective dwellings; see the EIC 2025 state release."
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
    id: "QRO_ECONOMIC_REGIONS_LEGISLATIVE_2026",
    steward: "Legislatura del Estado de Querétaro",
    title: "Componente Municipal de Región Económica (CMR) para los 18 municipios",
    url: "https://site.legislaturaqueretaro.gob.mx/CloudPLQ/SerPar/Gacetas/G062_TI_61.pdf#page=59",
    temporalCoverage: "Legislative fiscal-allocation annex published 2026-12-12",
    geographicCoverage: "Querétaro state and its 18 municipalities",
    indicatorsUsed: ["municipal_economic_region"],
    useStatus: "integrated_public_administrative_classification",
    caveat: "The four regional labels are used only as a territorial stratification variable. They are not health service catchments, hospital referral regions or evidence of actual travel connectivity."
  },
  {
    id: "DGIS_CLUES_ANNUAL_2025",
    steward: "Dirección General de Información en Salud",
    title: "CLUES annual closing 2025 (CSV revision 2026-05-12)",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/CLUES_2025.csv?V=2026.05.12",
    temporalCoverage: "2025-12-31 annual closing",
    geographicCoverage: "National; state, municipality and locality",
    indicatorsUsed: ["health_establishment_registry", "institution", "facility_type", "operating_status"],
    format: "CSV",
    useStatus: "downloadable_public_reference_importer_ready_not_yet_ingested",
    caveat: "Nominal facility registry; importer retains municipal aggregates only and does not retain facility keys, names, addresses or responsible-person contacts."
  },
  {
    id: "DGIS_CLUES_MONTHLY_2026_11",
    steward: "Dirección General de Información en Salud",
    title: "CLUES monthly establishment snapshot 2026-11 (XLSX)",
    url: "https://gobi.salud.gob.mx/historico_clues/ESTABLECIMIENTO_SALUD_202611.xlsx?v=1.1",
    temporalCoverage: "November 2026 monthly cut",
    geographicCoverage: "National; state, municipality and locality",
    indicatorsUsed: ["health_establishment_registry", "institution", "facility_type", "operating_status"],
    format: "XLSX",
    useStatus: "downloadable_current_reference_importer_ready_not_yet_ingested",
    caveat: "More current than the annual CSV. A bounded offline XLSX importer is implemented, but no source workbook has yet been ingested; an explicit sheet/header/column mapping is required."
  },
  {
    id: "DGIS_RESOURCES_SECTORIAL_2025",
    steward: "Dirección General de Información en Salud",
    title: "Recursos en Salud Sectorial 2025 (ZIP revision 2026-09-23)",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Recursos_Salud_Sectorial_2025.zip?V=2026.09.23",
    temporalCoverage: "2025 sector-wide resource reporting",
    geographicCoverage: "National; institution and geography dimensions vary by workbook",
    indicatorsUsed: ["physical_resources", "human_resources", "medical_equipment", "financial_resources"],
    format: "ZIP",
    useStatus: "downloadable_public_aggregate_importer_ready_not_yet_ingested",
    caveat: "Check institution, year and definition coverage. Installed counts are not proof of functional capacity, available beds or effective staff."
  },
  {
    id: "DGIS_RESOURCES_SSA_IMSSB_2025",
    steward: "Dirección General de Información en Salud",
    title: "Recursos en Salud SSA e IMSS-Bienestar 2025 (ZIP revision 2026-09-29)",
    url: "https://www.dgis.salud.gob.mx/descargas/datosabiertos/recursosSalud/Recursos_Secretaria_Salud_2025.zip?V=2026.09.29",
    temporalCoverage: "2025 SSA and IMSS-Bienestar resource reporting",
    geographicCoverage: "National; institutional and geographic coverage varies by workbook",
    indicatorsUsed: ["physical_resources", "human_resources", "medical_equipment", "financial_resources"],
    format: "ZIP",
    useStatus: "downloadable_public_aggregate_importer_ready_not_yet_ingested",
    caveat: "This is not the complete sector-wide universe. Reconcile institution transfers and CLUES keys before longitudinal comparison."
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
    id: "CONAPO_MUNICIPAL_PROJECTIONS_2020_2040",
    steward: "Secretaría General del Consejo Nacional de Población",
    title: "Reconstrucción y proyecciones de la población de los municipios de México 1990–2040 (vintage 2024)",
    url: "https://www.datos.gob.mx/dataset/proyecciones-de-poblacion/resource/3c3092be-583e-4490-8c23-67ef9a64b198",
    supportingDocumentationUrl: "https://www.gob.mx/conapo/documentos/reconstruccion-y-proyecciones-de-la-poblacion-de-los-municipios-de-mexico-1990-2040",
    publicationDate: "2024-05-09",
    dataRevision: "2024-05-11",
    metadataUpdatedAt: "2025-10-27",
    temporalCoverage: "Historical reconstruction 1990–2020; projections 2021–2040",
    geographicCoverage: "2,475 municipalities; municipality, sex and quinquennial age groups through 85+",
    indicatorsUsed: ["municipal_population_projection", "municipal_sex_age_structure", "demographic_reconstruction"],
    format: "CSV",
    publishedLicense: "Creative Commons Attribution 4.0 International",
    useStatus: "downloadable_pinned_release_importer_ready_not_yet_ingested",
    caveat: "The historical reconstruction is modeled, not raw annual census observation. Future years are projections. Keep this demographic universe separate from INEGI EIC 2025 private-dwelling estimates until reference-date and population-universe reconciliation is documented."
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

export function getMunicipalPopulationEIC2025() {
  return QUERETARO_MUNICIPALITIES.map(municipality => ({
    ...municipality,
    population2025Estimate: municipality.population2025PrivateDwellings,
    population2025EstimateType: "official_eic2025_estimate_private_dwellings",
    population2025EstimateSourceId: "INEGI_EIC_2025_QRO",
    populationGrowth2010To2020Rate: municipality.annualGrowth2010To2020Pct / 100,
    populationDensity2025PerKm2: municipality.population2025PrivateDwellings / municipality.surfaceKm2,
    surfaceAreaSourceId: "INEGI_MUNICIPAL_SURFACE_2025_QRO",
    economicRegionSourceId: "QRO_ECONOMIC_REGIONS_LEGISLATIVE_2026"
  }));
}
