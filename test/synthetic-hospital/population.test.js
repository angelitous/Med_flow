import test from "node:test";
import assert from "node:assert/strict";
import {
  createSyntheticResidentSample,
  getQueretaroPopulationFrame
} from "../../src/synthetic-hospital/population.js";

test("Querétaro EIC 2025 population frame reconciles exact and approximate resident denominators", () => {
  const frame = getQueretaroPopulationFrame();
  assert.equal(frame.reference.program, "Encuesta Intercensal 2025");
  assert.equal(frame.reference.publicationDate, "2026-09-22");
  assert.equal(frame.population.privateDwellingsResidents, 2599947);
  assert.equal(frame.population.collectiveDwellingsResidentsApprox, 6900);
  assert.equal(frame.population.totalResidentsApprox, 2606847);
  assert.equal(frame.population.collectivePopulationIsApproximate, true);
  assert.equal(frame.geography.level, "STATE");
  assert.equal(frame.municipalAllocation.status, "NOT_IMPLEMENTED");
});

test("36 age-sex cohort cells reconcile exactly to the private-dwelling population and sex margins", () => {
  const frame = getQueretaroPopulationFrame();
  const cohorts = frame.demographicStructure.ageSexCohorts;
  assert.equal(cohorts.length, 18);
  assert.equal(cohorts.length * 2, 36);
  assert.ok(cohorts.every(item => Number.isSafeInteger(item.male) && Number.isSafeInteger(item.female)));
  assert.equal(cohorts.reduce((sum, item) => sum + item.total, 0), 2599947);
  assert.equal(cohorts.reduce((sum, item) => sum + item.male, 0),
    frame.demographicStructure.privateDwellingsSexCounts.male);
  assert.equal(cohorts.reduce((sum, item) => sum + item.female, 0),
    frame.demographicStructure.privateDwellingsSexCounts.female);
  assert.equal(
    frame.demographicStructure.privateDwellingsSexCounts.male +
    frame.demographicStructure.privateDwellingsSexCounts.female,
    2599947
  );
  assert.equal(frame.demographicStructure.ageMedianYears, 32);
});

test("tripled 144-record synthetic resident sample is stratified and expansion weights reconcile", () => {
  const first = createSyntheticResidentSample({ size: 144, seed: 20261223 });
  const repeated = createSyntheticResidentSample({ size: 144, seed: 20261223 });
  assert.deepEqual(first, repeated);
  assert.equal(first.sampleSize, 144);
  assert.equal(first.records.length, 144);
  assert.equal(new Set(first.records.map(item => item.id)).size, 144);
  assert.ok(first.records.every(item => item.synthetic === true));
  assert.ok(first.records.every(item => item.recordType === "RESIDENT_DEMOGRAPHIC_SAMPLE"));
  assert.ok(first.records.every(item => Number.isFinite(item.expansionWeight) && item.expansionWeight > 0));
  assert.ok(first.records.every(item =>
    !Object.hasOwn(item, "name") &&
    !Object.hasOwn(item, "dateOfBirth") &&
    !Object.hasOwn(item, "diagnosis") &&
    !Object.hasOwn(item, "patientId") &&
    !Object.hasOwn(item, "encounterId") &&
    !Object.hasOwn(item, "address")
  ));
  const represented = first.records.reduce((sum, item) => sum + item.expansionWeight, 0);
  assert.ok(Math.abs(represented - 2599947) < 0.001);
  assert.equal(first.excludedApproximateCollectiveResidents, 6900);
});

test("population sample rejects oversize, undersize and unsafe seeds", () => {
  assert.throws(() => createSyntheticResidentSample({ size: 35 }), /between 36 and 5000/i);
  assert.throws(() => createSyntheticResidentSample({ size: 5001 }), /between 36 and 5000/i);
  assert.throws(() => createSyntheticResidentSample({ size: 144, seed: -1 }), /unsigned 32-bit/i);
});
