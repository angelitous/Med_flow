import test from "node:test";
import assert from "node:assert/strict";
import { buildDataSourceRegistry, getDataSourceCatalog, getDataSourceDefinition } from "../../src/data-sources/catalog.js";
import { createDataSourceService } from "../../src/data-sources/service.js";

test("catalog registers public health, demographic, synthetic, survey and restricted sources", () => {
  const catalog = getDataSourceCatalog();
  const ids = catalog.map(source => source.id);
  assert.deepEqual(ids, [
    "synthea",
    "dgis_hospital_discharges",
    "dgis_egresos_records_2023",
    "dgis_egresos_records_2024",
    "dgis_egresos_records_2025",
    "sinba_egresos_2025",
    "sinba_urgencias_2025",
    "sinba_sis_consolidated_2025",
    "sinba_sis_consolidated_2026",
    "dgis_resources",
    "clues_official_catalog_2026_09",
    "clues_annual_2023",
    "clues_annual_2024",
    "clues_annual_2025",
    "clues_monthly_2026_11",
    "dgis_resources_sectorial_2025",
    "dgis_resources_ssa_imb_2025",
    "conapo_municipal_projections_2020_2040",
    "ensanut",
    "mimic_iv",
    "eicu_crd",
    "eicu_demo",
    "cms_synpuf",
    "ohdsi_eunomia"
  ]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(catalog.find(source => source.id === "mimic_iv").accessClass, "CREDENTIALLED_RESEARCH");
  assert.equal(catalog.find(source => source.id === "eicu_demo").accessClass, "PUBLIC_RESEARCH_SAMPLE");
  assert.equal(catalog.find(source => source.id === "dgis_resources").dataPlane, "RESEARCH_STAGING");
  for (const id of ["sinba_egresos_2025", "sinba_urgencias_2025"]) {
    const source = catalog.find(item => item.id === id);
    assert.equal(source.dataValidationStatus, "CUBE_LABEL_AND_VALIDATION_CAVEAT_CONFLICT_SLICE_LEVEL_RECONCILIATION_REQUIRED");
    assert.equal(source.statusScope, "PRODUCT_AND_INSTITUTIONAL_SLICE");
    assert.match(source.statusResolutionPolicy, /hashed official validation evidence/i);
  }
  assert.equal(catalog.find(source => source.id === "sinba_urgencias_2025").publicationLabel, "DEFINITIVA");
  assert.equal(catalog.find(source => source.id === "sinba_urgencias_2025").institutionalUniverse, "RELEASE_METADATA_REQUIRED");
  for (const id of ["sinba_sis_consolidated_2025", "sinba_sis_consolidated_2026"]) {
    const source = catalog.find(item => item.id === id);
    assert.equal(source.publicationLabel, "PRELIMINAR");
    assert.equal(source.dataValidationStatus, "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION");
    assert.equal(source.institutionalUniverse, "RELEASE_METADATA_REQUIRED");
    assert.equal(source.measurementCadence, "MONTHLY");
    assert.equal(source.latestKnownPublicationRevision, "2026-12-15");
    assert.match(source.nonAdditiveMeasureRule, /never sum/i);
  }
  assert.equal(catalog.find(source => source.id === "sinba_sis_consolidated_2025").referencePeriod.startsWith("2025"), true);
  assert.equal(catalog.find(source => source.id === "sinba_sis_consolidated_2026").referencePeriod.startsWith("2026"), true);
  const currentClues = catalog.find(source => source.id === "clues_official_catalog_2026_09");
  assert.equal(currentClues.latestKnownPublicationRevision, "2026-10-27");
  assert.equal(currentClues.supportedFormats.includes("XLSX"), true);
  assert.equal(currentClues.institutionalImportAllowed, undefined);
  assert.match(currentClues.sourceUrl, /ESTABLECIMIENTO_SALUD_202609\.xlsx/);
    assert.equal(catalog.find(source => source.id === "clues_annual_2025").referencePeriod, "2025-12-31 annual establishment closing");
  assert.equal(catalog.find(source => source.id === "clues_monthly_2026_11").supportedFormats.includes("XLSX"), true);
  assert.equal(catalog.find(source => source.id === "dgis_resources_sectorial_2025").latestKnownPublicationRevision, "2026-09-23");
  assert.equal(catalog.find(source => source.id === "dgis_resources_sectorial_2025").institutionalUniverse, "SECTOR_WIDE_AS_PUBLISHED");
  assert.equal(catalog.find(source => source.id === "dgis_resources_ssa_imb_2025").institutionalUniverse, "SSA_AND_IMSS_BIENESTAR_ONLY");
  assert.equal(catalog.find(source => source.id === "dgis_resources_ssa_imb_2025").referencePeriod, "2025 SSA and IMSS-Bienestar resource reporting");
  assert.equal(catalog.find(source => source.id === "conapo_municipal_projections_2020_2040").licenseReviewStatus, "CC_BY_4_0_ATTRIBUTION_REQUIRED");
  for (const [id, revision] of [
    ["dgis_egresos_records_2023", "2024-05-31"],
    ["dgis_egresos_records_2024", "2025-05-22"],
    ["dgis_egresos_records_2025", "2026-06-05"]
  ]) {
    const source = catalog.find(item => item.id === id);
    assert.equal(source.latestKnownPublicationRevision, revision);
    assert.equal(source.accessClass, "PUBLIC_MICRODATA_RESTRICTED_HANDLING");
    assert.equal(source.dataPlane, "RESEARCH_STAGING");
  }
  assert.equal(catalog.find(item => item.id === "dgis_egresos_records_2025").dataValidationStatus, "CUBE_LABEL_AND_VALIDATION_CAVEAT_CONFLICT_SLICE_LEVEL_RECONCILIATION_REQUIRED");
  assert.equal(catalog.find(item => item.id === "clues_annual_2023").latestKnownPublicationRevision, "2024-04-23");
  assert.equal(catalog.find(item => item.id === "clues_annual_2024").latestKnownPublicationRevision, "2025-10-13");
});

test("registry does not claim unconnected sources or clinical Core eligibility", () => {
  const registry = buildDataSourceRegistry();
  assert.equal(registry.connectedSources, 0);
  assert.equal(registry.sources.length, 24);
  assert.ok(registry.sources.every(source => source.connectionStatus === "NOT_CONNECTED"));
  assert.ok(registry.sources.every(source => source.institutionalImportAllowed === false));
  assert.ok(registry.sources.every(source => source.clinicalCoreWritebackAllowed === false));
  const sis2025 = registry.sources.find(source => source.id === "sinba_sis_consolidated_2025");
  const sis2026 = registry.sources.find(source => source.id === "sinba_sis_consolidated_2026");
  assert.equal(sis2025.referencePeriod.startsWith("2025"), true);
  assert.equal(sis2026.referencePeriod.startsWith("2026"), true);
  assert.equal(sis2026.publicationLabel, "PRELIMINAR");
  assert.equal(sis2026.dataValidationStatus, "PRELIMINARY_PENDING_ENTITY_AND_FEDERAL_PROGRAM_VALIDATION");
  assert.equal(sis2026.measurementCadence, "MONTHLY");
  assert.match(sis2026.nonAdditiveMeasureRule, /never sum/i);
  assert.equal(registry.sources.find(source => source.id === "sinba_egresos_2025").connectionStatus, "NOT_CONNECTED");
  assert.equal(registry.sources.find(source => source.id === "sinba_egresos_2025").institutionalImportAllowed, false);
  const egresos = registry.sources.find(source => source.id === "sinba_egresos_2025");
  const urgencias = registry.sources.find(source => source.id === "sinba_urgencias_2025");
  assert.equal(egresos.statusScope, "PRODUCT_AND_INSTITUTIONAL_SLICE");
  assert.match(egresos.statusResolutionPolicy, /institutional product slice/i);
  assert.equal(urgencias.statusScope, "PRODUCT_AND_INSTITUTIONAL_SLICE");
  assert.equal(urgencias.clinicalCoreWritebackAllowed, false);
  assert.equal(registry.sources.find(source => source.id === "sinba_sis_consolidated_2026").connectionStatus, "NOT_CONNECTED");
  assert.equal(registry.sources.find(source => source.id === "sinba_sis_consolidated_2026").institutionalImportAllowed, false);
  assert.equal(registry.sources.find(source => source.id === "dgis_resources_sectorial_2025").institutionalUniverse, "SECTOR_WIDE_AS_PUBLISHED");
  assert.equal(registry.sources.find(source => source.id === "dgis_resources_ssa_imb_2025").institutionalUniverse, "SSA_AND_IMSS_BIENESTAR_ONLY");
  assert.equal(registry.sources.find(source => source.id === "dgis_resources_sectorial_2025").latestKnownPublicationRevision, "2026-09-23");
  assert.equal(registry.sources.find(source => source.id === "mimic_iv").accessStatus, "CREDENTIALS_AND_DUA_REQUIRED");
});

test("source lookup returns independent copies and unknown sources are not resolved", () => {
  const source = getDataSourceDefinition("synthea");
  source.limitations.push("mutated");
  assert.equal(getDataSourceDefinition("synthea").limitations.includes("mutated"), false);
  assert.equal(getDataSourceDefinition("not-a-source"), null);
});

test("read-only data-source service exposes catalog and details but rejects writes", () => {
  const service = createDataSourceService();
  const registry = service.handle("GET", "/api/data-sources");
  assert.equal(registry.status, 200);
  assert.equal(registry.data.sources.length, 19);
  const sis = service.handle("GET", "/api/data-sources/sinba_sis_consolidated_2025");
  assert.equal(sis.status, 200);
  assert.equal(sis.data.connectionStatus, "NOT_CONNECTED");
  assert.equal(sis.data.institutionalImportAllowed, false);
  const clues = service.handle("GET", "/api/data-sources/clues_monthly_2026_11");
  assert.equal(clues.status, 200);
  assert.equal(clues.data.connectionStatus, "NOT_CONNECTED");
  assert.equal(clues.data.institutionalImportAllowed, false);
  const conapo = service.handle("GET", "/api/data-sources/conapo_municipal_projections_2020_2040");
  assert.equal(conapo.status, 200);
  assert.equal(conapo.data.licenseReviewStatus, "CC_BY_4_0_ATTRIBUTION_REQUIRED");
  const detail = service.handle("GET", "/api/data-sources/mimic_iv");
  assert.equal(detail.status, 200);
  assert.equal(detail.data.accessStatus, "CREDENTIALS_AND_DUA_REQUIRED");
  assert.equal(service.handle("POST", "/api/data-sources").status, 405);
  assert.equal(service.handle("GET", "/api/data-sources/unknown").status, 404);
  assert.equal(service.handle("GET", "/api/other"), null);
});
