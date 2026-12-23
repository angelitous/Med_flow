import test from "node:test";
import assert from "node:assert/strict";
import { createHealthSystemService } from "../../src/health-system/service.js";

test("health system service exposes all municipalities, jurisdictions and source limitations", () => {
  const service = createHealthSystemService();
  const overview = service.handle("GET", "/api/health-system/overview");
  const municipalities = service.handle("GET", "/api/health-system/municipalities");
  const jurisdictions = service.handle("GET", "/api/health-system/jurisdictions");
  assert.equal(overview.status, 200);
  assert.equal(overview.body.data.municipalityCount, 18);
  assert.equal(overview.body.data.jurisdictionCount, 4);
  assert.equal(overview.body.data.censusPopulation2020, 2368467);
  assert.equal(municipalities.body.data.length, 18);
  assert.equal(jurisdictions.body.data.length, 4);
  assert.equal(overview.body.data.completeness, "PARTIAL_SEED_ONLY");
});

test("facility capacities remain null unless facility-level capacity evidence exists", () => {
  const service = createHealthSystemService();
  const facilities = service.handle("GET", "/api/health-system/facilities").body.data;
  assert.ok(facilities.some(item => item.clues === "QTSSA001752"));
  assert.ok(facilities.every(item => item.capacity.censableBeds === null));
  const hospital = service.handle("GET", "/api/health-system/facilities/QTSSA001752");
  assert.equal(hospital.body.data.municipality, "Querétaro");
  assert.equal(hospital.body.data.jurisdictionId, "JS-01");
});

test("catchments remain empty until source-backed assignments are imported", () => {
  const service = createHealthSystemService();
  assert.equal(service.handle("GET", "/api/health-system/catchments").body.data.length, 0);
  assert.equal(service.getOverview().populationAssociation, "NOT_ESTABLISHED_UNLESS_SOURCE_ASSIGNMENT_IMPORTED");
});

test("institutional resource scopes are not converted into facility capacity", () => {
  const service = createHealthSystemService();
  const resources = service.handle("GET", "/api/health-system/resources").body.data;
  const imss = resources.find(item => item.id === "IMSS-QRO-2026");
  const issste = resources.find(item => item.id === "ISSSTE-REGION-II-2025");
  assert.equal(imss.metrics.populationServed, 1600000);
  assert.equal(issste.metrics.censableBeds, 90);
  assert.equal(issste.scopeType, "INSTITUTIONAL_REGIONAL_RESOURCE_POOL");
  assert.ok(service.getRegistry().establishments.every(item => item.capacity.censableBeds === null));
});

test("health system API is read-only and returns explicit not-found responses", () => {
  const service = createHealthSystemService();
  assert.equal(service.handle("POST", "/api/health-system/facilities"), null);
  assert.equal(service.handle("GET", "/api/health-system/missing").status, 404);
  assert.equal(service.handle("GET", "/api/health-system/facilities/UNKNOWN").status, 404);
});
 
test("service exposes explicit infrastructure evidence and referral collections", () => {
  const service = createHealthSystemService();
  const infrastructure = service.handle("GET", "/api/health-system/infrastructure-observations").body.data;
  assert.equal(infrastructure.length, 2);
  assert.ok(infrastructure.every(item => item.evidenceStatus === "PUBLISHED_HISTORICAL"));
  assert.deepEqual(service.handle("GET", "/api/health-system/referrals").body.data, []);
});
 
test("facility listing supports municipality, institution, facility type and jurisdiction filters", () => {
  const service = createHealthSystemService();
  const result = service.handle(
    "GET",
    "/api/health-system/facilities?municipalityCode=014&institution=SESEQ&jurisdictionId=JS-01"
  );
  assert.ok(result.body.data.length > 0);
  assert.ok(result.body.data.every(item =>
    item.municipalityCode === "014" && item.institution === "SESEQ" && item.jurisdictionId === "JS-01"
  ));
});
