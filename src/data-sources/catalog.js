const DATA_SOURCES = [
  {
    id: "synthea",
    name: "Synthea / SyntheticMass",
    provider: "The MITRE Corporation / Synthea community",
    accessClass: "SYNTHETIC_PUBLIC",
    dataPlane: "SYNTHETIC_SANDBOX",
    connectionMode: "LOCAL_GENERATION_OR_PUBLIC_DOWNLOAD",
    sourceUrl: "https://synthetichealth.github.io/downloads.html",
    documentationUrl: "https://github.com/synthetichealth/synthea",
    versionPolicy: "Pin generator release, modules, configuration and random seed.",
    supportedFormats: ["FHIR R4", "FHIR STU3", "FHIR DSTU2", "Bulk FHIR NDJSON", "CSV", "C-CDA"],
    allowedFileSuffixes: [".ndjson", ".json", ".csv", ".xml", ".zip", ".gz"],
    maxPackageBytes: 32212254720,
    intendedUse: "Synthetic longitudinal clinical journeys and FHIR integration tests.",
    limitations: [
      "Default population assumptions are not representative of Mexico or Querétaro.",
      "Synthetic records do not establish clinical validity or a real hospital demand baseline.",
      "Use the isolated synthetic plane; never load this package into the institutional clinical Core."
    ],
    publishedLicense: "SyntheticMass download page states the data are free from cost, privacy and security restrictions; preserve the cited Synthea publication and release metadata.",
    licenseReviewStatus: "SOURCE_TERMS_RECORDED_REVIEW_REQUIRED",
    authorizationDatasetKey: null,
    requiredAuthorizationChecks: []
  },
  {
    id: "dgis_hospital_discharges",
    name: "DGIS / SINBA hospital discharges",
    provider: "Secretaría de Salud — Dirección General de Información en Salud",
    accessClass: "PUBLIC_AGGREGATE",
    dataPlane: "RESEARCH_STAGING",
    connectionMode: "OFFICIAL_CUBE_EXPORT",
    sourceUrl: "https://dgis.salud.gob.mx/contenidos/basesdedatos/bdc_egresoshosp_gobmx.html",
    documentationUrl: "https://dgis.salud.gob.mx/contenidos/basesdedatos/bdc_egresoshosp_gobmx.html",
    versionPolicy: "Record cube, institution, years, geography, dimensions and preliminary/definitive release state.",
    supportedFormats: ["CSV", "XLSX", "XLS", "ZIP"],
    allowedFileSuffixes: [".csv", ".xlsx", ".xls", ".zip", ".txt"],
    maxPackageBytes: 5368709120,
    intendedUse: "Aggregate morbidity, discharge and length-of-stay calibration by published geography and period.",
    limitations: [
      "This is an INSP/UISP standardized compilation sourced from DGIS annual releases, not a direct raw DGIS portal export.",
      "The cataloged sector series covers 2004–2024; it must not be mixed with SSA-only or later preliminary series without a documented reconciliation.",
      "The dataset is not a current hospital census, an exact local facility feed or a clinical EHR.",
      "Use requires the RIISP source citation and review of the displayed reuse conditions."
    ],
    publishedLicense: "RIISP states that the microdata are available for free access and reuse with the required INSP/UISP citation; review the displayed conditions for the pinned release.",
    licenseReviewStatus: "REVIEW_REQUIRED",
    authorizationDatasetKey: null,
    requiredAuthorizationChecks: []
  },
  {
    id: "dgis_resources",
    name: "DGIS resources in health",
    provider: "Secretaría de Salud — Dirección General de Información en Salud",
    accessClass: "PUBLIC_AGGREGATE",
    dataPlane: "RESEARCH_STAGING",
    connectionMode: "OFFICIAL_CUBE_EXPORT",
    sourceUrl: "https://dgis.salud.gob.mx/contenidos/basesdedatos/bdc_recursos_gobmx.html",
    documentationUrl: "https://dgis.salud.gob.mx/contenidos/basesdedatos/bdc_recursos_gobmx.html",
    versionPolicy: "Record cube, institution, year, geography, extraction date and evidence status.",
    supportedFormats: ["CSV", "XLSX", "XLS", "ZIP"],
    allowedFileSuffixes: [".csv", ".xlsx", ".xls", ".zip", ".txt"],
    maxPackageBytes: 5368709120,
    intendedUse: "Historical benchmark of physical, material, human and financial resources.",
    limitations: [
      "DGIS reports SSA/SESA resources for 2001–2017/2018 and sector resources for 2012–2017.",
      "These series are historical and must not be presented as current facility capacity or staffing.",
      "Installed equipment counts do not establish that equipment is functional or available."
    ],
    publishedLicense: "Confirm terms attached to the exact DGIS product/export before downstream reuse.",
    licenseReviewStatus: "REVIEW_REQUIRED",
    authorizationDatasetKey: null,
    requiredAuthorizationChecks: []
  },
  {
    id: "ensanut",
    name: "ENSANUT microdata and survey documentation",
    provider: "Instituto Nacional de Salud Pública",
    accessClass: "PUBLIC_RESEARCH_MICRODATA",
    dataPlane: "RESEARCH_STAGING",
    connectionMode: "SURVEY_RELEASE_DOWNLOAD",
    sourceUrl: "https://ensanut.insp.mx/encuestas/ensanutcontinua2024/descargas.php",
    documentationUrl: "https://ensanut.insp.mx/preguntas_frecuentes.php",
    versionPolicy: "Pin survey cycle, component, dataset release, questionnaire, codebook and weighting documentation.",
    supportedFormats: ["CSV", "DTA", "SAV", "SAS7BDAT", "XPT", "XLSX", "ZIP"],
    allowedFileSuffixes: [".csv", ".dta", ".sav", ".sas7bdat", ".xpt", ".xlsx", ".zip", ".txt", ".pdf", ".docx"],
    maxPackageBytes: 21474836480,
    intendedUse: "Population-health epidemiology and survey-weighted estimates, not hospital encounter simulation.",
    limitations: [
      "Preserve sampling weights, strata, primary sampling units, survey universe, nonresponse and variance methodology.",
      "Do not treat survey respondents as a longitudinal EHR or facility catchment roster.",
      "Public download availability does not itself approve every secondary use or PISET import."
    ],
    publishedLicense: "Review notices and reuse conditions for the exact ENSANUT cycle and component.",
    licenseReviewStatus: "REVIEW_REQUIRED",
    authorizationDatasetKey: null,
    requiredAuthorizationChecks: []
  },
  {
    id: "mimic_iv",
    name: "MIMIC-IV",
    provider: "PhysioNet / MIT Laboratory for Computational Physiology",
    accessClass: "CREDENTIALLED_RESEARCH",
    dataPlane: "RESTRICTED_LOCAL_RESEARCH",
    connectionMode: "LOCAL_CREDENTIALLED_PACKAGE",
    sourceUrl: "https://physionet.org/content/mimiciv/3.1/",
    documentationUrl: "https://physionet.org/content/mimiciv/3.1/",
    versionPolicy: "Pin the PhysioNet version and DOI; never silently follow latest.",
    supportedFormats: ["CSV.GZ", "CSV", "ZIP"],
    allowedFileSuffixes: [".csv.gz", ".csv", ".zip", ".gz", ".txt", ".md"],
    maxPackageBytes: 128849018880,
    intendedUse: "Restricted secondary research and local validation of relational clinical-data pipelines.",
    limitations: [
      "Credentialled access, approved CITI Data or Specimens Only Research training and an accepted PhysioNet DUA are required.",
      "Each person needs individual access; credentials or data must not be shared.",
      "De-identified clinical data remain restricted research data, not a hospital demo dataset or Mexican population baseline.",
      "Keep raw data and derived exports in institution-controlled local storage; no raw tables or extracts in CI, GitHub or public demo."
    ],
    publishedLicense: "PhysioNet Credentialed Health Data License 1.5.0 and Credentialed Health Data Use Agreement 1.5.0.",
    licenseReviewStatus: "RESTRICTED_DUA_REQUIRED",
    authorizationDatasetKey: "mimiciv",
    requiredAuthorizationChecks: ["credentialedUser", "citiTrainingCompleted", "dataUseAgreementAccepted", "nonRedistributionAcknowledged"]
  },
  {
    id: "eicu_crd",
    name: "eICU Collaborative Research Database",
    provider: "PhysioNet / MIT Laboratory for Computational Physiology",
    accessClass: "CREDENTIALLED_RESEARCH",
    dataPlane: "RESTRICTED_LOCAL_RESEARCH",
    connectionMode: "LOCAL_CREDENTIALLED_PACKAGE",
    sourceUrl: "https://physionet.org/content/eicu-crd/2.0/",
    documentationUrl: "https://physionet.org/content/eicu-crd/2.0/",
    versionPolicy: "Pin version 2.0 and record DOI 10.13026/C2WM1R.",
    supportedFormats: ["CSV.GZ", "CSV", "ZIP"],
    allowedFileSuffixes: [".csv.gz", ".csv", ".zip", ".gz"],
    maxPackageBytes: 128849018880,
    intendedUse: "Restricted multi-centre critical-care research and validation of relational import pipelines.",
    limitations: [
      "Credentialled access, approved CITI Data or Specimens Only Research training and an accepted PhysioNet DUA are required.",
      "Each person needs individual access; credentials or data must not be shared.",
      "The dataset represents participating United States ICUs and cannot calibrate Querétaro hospital operations directly.",
      "Interface availability varies by ICU; missing fields do not prove that a clinical event did not occur."
    ],
    publishedLicense: "PhysioNet Credentialed Health Data License 1.5.0 and Credentialed Health Data Use Agreement 1.5.0.",
    licenseReviewStatus: "RESTRICTED_DUA_REQUIRED",
    authorizationDatasetKey: "eicu-crd",
    requiredAuthorizationChecks: ["credentialedUser", "citiTrainingCompleted", "dataUseAgreementAccepted", "nonRedistributionAcknowledged"]
  },
  {
    id: "eicu_demo",
    name: "eICU Collaborative Research Database Demo",
    provider: "PhysioNet / MIT Laboratory for Computational Physiology",
    accessClass: "PUBLIC_RESEARCH_SAMPLE",
    dataPlane: "RESEARCH_STAGING",
    connectionMode: "PUBLIC_DOWNLOAD",
    sourceUrl: "https://physionet.org/content/eicu-crd-demo/2.0.1/",
    documentationUrl: "https://physionet.org/content/eicu-crd-demo/2.0.1/",
    versionPolicy: "Pin demo version 2.0.1 and cite DOI 10.13026/4mxk-na84.",
    supportedFormats: ["CSV.GZ", "CSV", "SQLITE3.GZ", "ZIP"],
    allowedFileSuffixes: [".csv.gz", ".csv", ".sqlite3.gz", ".zip", ".gz", ".txt", ".md"],
    maxPackageBytes: 1073741824,
    intendedUse: "Public structural sample for importer, schema and query tests before restricted eICU access.",
    limitations: [
      "This is a small de-identified sample, not the full multi-centre dataset.",
      "Hospital and unit identifiers are removed; it cannot support facility-specific comparisons.",
      "Respect the Open Data Commons Open Database License 1.0 and attribution/share-alike obligations.",
      "Not a Mexican population baseline, real hospital census or clinical deployment source."
    ],
    publishedLicense: "Open Data Commons Open Database License v1.0.",
    licenseReviewStatus: "ODBL_1_0_ATTRIBUTION_AND_SHARE_ALIKE_REVIEW",
    authorizationDatasetKey: null,
    requiredAuthorizationChecks: []
  },
  {
    id: "cms_synpuf",
    name: "CMS Medicare Claims Synthetic Public Use Files",
    provider: "Centers for Medicare & Medicaid Services",
    accessClass: "PUBLIC_SYNTHETIC_CLAIMS",
    dataPlane: "RESEARCH_STAGING",
    connectionMode: "PUBLIC_DOWNLOAD",
    sourceUrl: "https://www.cms.gov/data-research/statistics-trends-and-reports/medicare-claims-synthetic-public-use-files",
    documentationUrl: "https://www.cms.gov/data-research/statistics-trends-and-reports/medicare-claims-synthetic-public-use-files",
    versionPolicy: "Pin the CMS release, file family, synthetic beneficiary scope and documentation.",
    supportedFormats: ["CSV", "SAS7BDAT", "ZIP"],
    allowedFileSuffixes: [".csv", ".sas7bdat", ".zip", ".txt"],
    maxPackageBytes: 10737418240,
    intendedUse: "Synthetic claims workflow and payer/admin pipeline tests.",
    limitations: [
      "Synthetic claims are not a clinical EHR or a Mexican payer model.",
      "The files include fewer fields than the corresponding CMS limited data sets.",
      "Do not infer real Medicare utilization or hospital performance from synthetic claims."
    ],
    publishedLicense: "Review the current CMS product terms and file documentation for the selected release.",
    licenseReviewStatus: "REVIEW_REQUIRED",
    authorizationDatasetKey: null,
    requiredAuthorizationChecks: []
  },
  {
    id: "ohdsi_eunomia",
    name: "OHDSI Eunomia sample OMOP CDM",
    provider: "Observational Health Data Sciences and Informatics community",
    accessClass: "PUBLIC_SYNTHETIC_SAMPLE",
    dataPlane: "RESEARCH_STAGING",
    connectionMode: "PACKAGE_OR_LOCAL_DATABASE",
    sourceUrl: "https://ohdsi.github.io/Eunomia/",
    documentationUrl: "https://ohdsi.github.io/Eunomia/",
    versionPolicy: "Pin Eunomia release, database package and OMOP CDM version.",
    supportedFormats: ["SQLITE", "CSV", "ZIP"],
    allowedFileSuffixes: [".sqlite", ".sqlite3", ".csv", ".zip", ".gz"],
    maxPackageBytes: 2147483648,
    intendedUse: "OMOP CDM vocabulary, cohort and SQL adapter smoke tests.",
    limitations: [
      "Small demonstration data are not suitable for sustained database performance tests.",
      "The sample is not a Mexican population baseline, hospital census or clinical reference standard.",
      "Preserve the database package's license and provenance independently of OMOP conventions."
    ],
    publishedLicense: "Review the pinned Eunomia release and bundled database terms before redistribution.",
    licenseReviewStatus: "REVIEW_REQUIRED",
    authorizationDatasetKey: null,
    requiredAuthorizationChecks: []
  }
];

const clone = value => structuredClone(value);

export function getDataSourceCatalog() {
  return DATA_SOURCES.map(clone);
}

export function getDataSourceDefinition(sourceId) {
  const source = DATA_SOURCES.find(item => item.id === sourceId);
  return source ? clone(source) : null;
}

export function buildDataSourceRegistry() {
  return {
    schemaVersion: "medflow.data-source-registry.v1",
    generatedAt: new Date().toISOString(),
    connectedSources: 0,
    sources: DATA_SOURCES.map(source => ({
      id: source.id,
      name: source.name,
      provider: source.provider,
      accessClass: source.accessClass,
      dataPlane: source.dataPlane,
      connectionMode: source.connectionMode,
      sourceUrl: source.sourceUrl,
      documentationUrl: source.documentationUrl,
      versionPolicy: source.versionPolicy,
      supportedFormats: [...source.supportedFormats],
      intendedUse: source.intendedUse,
      limitations: [...source.limitations],
      publishedLicense: source.publishedLicense,
      licenseReviewStatus: source.licenseReviewStatus,
      accessStatus: source.accessClass === "CREDENTIALLED_RESEARCH" ? "CREDENTIALS_AND_DUA_REQUIRED" : "PUBLIC_SOURCE_ACCESS",
      connectionStatus: "NOT_CONNECTED",
      institutionalImportAllowed: false,
      clinicalCoreWritebackAllowed: false,
      modelTrainingStatus: "NOT_ASSESSED"
    }))
  };
}
