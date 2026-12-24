import test from "node:test";
import assert from "node:assert/strict";
import { buildDataSourceRegistry, getDataSourceCatalog, getDataSourceDefinition } from "../../src/data-sources/catalog.js";
import { createDataSourceService } from "../../src/data-sources/service.js";

test("catalog registers synthetic, Mexican public, survey, restricted and reusable sample sources", () => {
  const catalog = getDataSourceCatalog();
  const ids = catalog.map(source => source.id);
  assert.deepEqual(ids, [
    "synthea", "dgis_hospital_discharges", "dgis_resources", "ensanut",
    "mimic_iv", "eicu_crd", "eicu_demo", "cms_synpuf", "ohdsi_eunomia"
  ]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(catalog.find(source => source.id === "mimic_iv").accessClass, "CREDENTIALLED_RESEARCH");
  assert.equal(catalog.find(source => source.id === "eicu_demo").accessClass, "PUBLIC_RESEARCH_SAMPLE");
  assert.equal(catalog.find(source => source.id === "dgis_resources").dataPlane, "RESEARCH_STAGING");
});

test("registry does not claim unconnected sources or clinical Core eligibility", () => {
  const registry = buildDataSourceRegistry();
  assert.equal(registry.connectedSources, 0);
  assert.equal(registry.sources.length, 9);
  assert.ok(registry.sources.every(source => source.connectionStatus === "NOT_CONNECTED"));
  assert.ok(registry.sources.every(source => source.institutionalImportAllowed === false));
  assert.ok(registry.sources.every(source => source.clinicalCoreWritebackAllowed === false));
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
  assert.equal(registry.data.sources.length, 9);
  const detail = service.handle("GET", "/api/data-sources/mimic_iv");
  assert.equal(detail.status, 200);
  assert.equal(detail.data.accessStatus, "CREDENTIALS_AND_DUA_REQUIRED");
  assert.equal(service.handle("POST", "/api/data-sources").status, 405);
  assert.equal(service.handle("GET", "/api/data-sources/unknown").status, 404);
  assert.equal(service.handle("GET", "/api/other"), null);
});
