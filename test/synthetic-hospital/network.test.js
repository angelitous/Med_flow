import test from "node:test";
import assert from "node:assert/strict";
import { createSyntheticHospitalNetworkService } from "../../src/synthetic-hospital/network-service.js";
import { createSyntheticHospitalService } from "../../src/synthetic-hospital/service.js";

const PREFIX = "/api/synthetic-hospital/network";

function get(service, path) {
  return service.handle("GET", PREFIX + path);
}

function post(service, path, body) {
  return service.handle("POST", PREFIX + path, body);
}

test("network exposes three independently identified public hospital profiles at published capacity scale", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 20261223 });
  const result = get(service, "/overview");
  const data = result.body.data;

  assert.equal(result.status, 200);
  assert.equal(result.body.environment, "SYNTHETIC_ONLY");
  assert.equal(data.network.hospitalCount, 3);
  assert.equal(data.capacity.censableBeds, 501);
  assert.equal(data.capacity.consultationRooms, 117);
  assert.equal(data.capacity.operatingRooms, 22);
  assert.equal(data.workforce.reportedPersonnel, 2089);
  assert.equal(data.workforce.modeledPersonnel, 1508);
  assert.equal(data.hospitals.length, 3);
  assert.equal(new Set(data.hospitals.map(item => item.id)).size, 3);
  assert.ok(data.boundaries.some(item => item.includes("not a complete directory")));
});

test("hospital-specific bed, patient and staff inventories reconcile to each profile", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 91 });
  const hospitals = get(service, "/hospitals").body.data;
  const expectedBeds = {
    "qro-seseq-hospital-general": 120,
    "qro-imss-hgr-1": 291,
    "qro-issste-hg": 90
  };

  for (const hospital of hospitals) {
    const beds = get(service, "/hospitals/" + hospital.id + "/beds").body.data;
    const state = get(service, "/hospitals/" + hospital.id + "/state").body.data;
    const patients = get(service, "/hospitals/" + hospital.id + "/patients").body.data;
    const staff = get(service, "/hospitals/" + hospital.id + "/staff").body.data;

    assert.equal(beds.length, expectedBeds[hospital.id]);
    assert.equal(state.bedInventory.total, expectedBeds[hospital.id]);
    assert.equal(beds.every(item => item.synthetic === true), true);
    assert.equal(patients.every(item => item.synthetic === true), true);
    assert.equal(staff.total, hospital.workforce.total);
    assert.equal(staff.sample.length, Math.min(100, staff.total));
    assert.equal(staff.sample.every(item => item.synthetic === true), true);
    assert.equal(
      beds.filter(item => item.status === "occupied").length,
      state.bedInventory.occupied
    );
    assert.equal(
      beds.length,
      state.bedInventory.total
    );
  }

  const imss = hospitals.find(item => item.id === "qro-imss-hgr-1");
  assert.equal(imss.capacity.censableBeds, 291);
  assert.equal(imss.capacity.reportedWorkforceTotal, 2089);
  assert.equal(imss.workforce.basis, "INSTITUTION_PUBLISHED_REFERENCE");
});

test("network simulation runs every hospital, preserves reproducibility and records separate projections", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 99 });
  const payload = {
    scenarioId: "demand-surge",
    seed: 12345,
    replications: 3,
    horizonHours: 24
  };
  const first = post(service, "/run", payload);
  const firstMetrics = first.body.data.hospitals.map(item => item.metrics);

  assert.equal(first.status, 201);
  assert.equal(first.body.data.hospitals.length, 3);
  assert.equal(first.body.data.replications, 3);
  assert.ok(first.body.data.network.totalEmergencyArrivals > 0);
  assert.ok(first.body.data.network.totalOutpatientBacklog > 0);
  assert.ok(first.body.data.hospitals.every(item =>
    item.evidence.classification === "SYNTHETIC_ONLY" &&
    item.metrics.occupiedBedsEnd >= 0 &&
    item.metrics.occupiedBedsEnd <=
      ({ "qro-seseq-hospital-general": 120, "qro-imss-hgr-1": 291, "qro-issste-hg": 90 }[item.hospitalId])
  ));

  const histories = get(service, "/runs").body.data;
  assert.equal(histories.length, 1);
  assert.equal(histories[0].hospitalCount, 3);

  post(service, "/reset", {});
  const second = post(service, "/run", payload);
  const secondMetrics = second.body.data.hospitals.map(item => item.metrics);
  assert.deepEqual(secondMetrics, firstMetrics);
});

test("demand surge creates more pressure than baseline under the same random seed", () => {
  const baselineService = createSyntheticHospitalNetworkService({ seed: 17 });
  const surgeService = createSyntheticHospitalNetworkService({ seed: 17 });
  const baseline = post(baselineService, "/run", {
    scenarioId: "baseline",
    seed: 700,
    replications: 1,
    horizonHours: 24
  }).body.data;
  const surge = post(surgeService, "/run", {
    scenarioId: "demand-surge",
    seed: 700,
    replications: 1,
    horizonHours: 24
  }).body.data;

  for (let index = 0; index < 3; index += 1) {
    assert.ok(
      surge.hospitals[index].metrics.outpatientDemand >
      baseline.hospitals[index].metrics.outpatientDemand
    );
    assert.ok(
      surge.hospitals[index].metrics.emergencyArrivals >
      baseline.hospitals[index].metrics.emergencyArrivals
    );
  }
});

test("strict validation and unknown hospital routes fail closed", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 11 });
  assert.throws(() => post(service, "/run", { scenarioId: "made-up" }), /scenarioId/);
  assert.throws(() => post(service, "/run", { scenarioId: "baseline", unexpected: true }), /Campo no permitido/);
  assert.throws(() => post(service, "/run", { scenarioId: "baseline", replications: 51 }), /réplicas/);
  assert.throws(() => post(service, "/run", { scenarioId: "baseline", horizonHours: 169 }), /horizonHours/);

  assert.throws(
    () => get(service, "/hospitals/not-a-real-hospital"),
    error => error.status === 404 && error.code === "HOSPITAL_NOT_FOUND"
  );
  assert.throws(
    () => get(service, "/not-a-route"),
    error => error.status === 404 && error.code === "NOT_FOUND"
  );
});

test("manifest preserves field-level provenance and synthetic assumptions", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 22 });
  const manifest = get(service, "/manifest").body.data;
  const imss = manifest.hospitals.find(item => item.id === "qro-imss-hgr-1");
  const seseq = manifest.hospitals.find(item => item.id === "qro-seseq-hospital-general");
  const issste = manifest.hospitals.find(item => item.id === "qro-issste-hg");

  assert.equal(manifest.classification, "SYNTHETIC_ONLY");
  assert.ok(imss.sourceReferences.some(item => item.field === "reportedWorkforceTotal" && item.value === 2089));
  assert.ok(seseq.sourceReferences.some(item => item.field === "censableBeds" && item.value === 120));
  assert.ok(issste.sourceReferences.some(item => item.field === "censableBeds" && item.value === 90));
  assert.equal(seseq.workforce.basis, "SYNTHETIC_SCALED_ESTIMATE");
  assert.equal(manifest.controls.writesToClinicalCore, false);
  assert.equal(manifest.controls.acceptsPatientSuppliedRecords, false);
});

test("network transfer moves one inpatient between hospitals and preserves the global patient-bed bijection", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 20261223 });
  const hospitals = get(service, "/hospitals").body.data;
  const origin = hospitals.find(item => item.id === "qro-seseq-hospital-general");
  const destination = hospitals.find(item => item.id === "qro-imss-hgr-1");
  const patient = get(service, "/hospitals/" + origin.id + "/patients").body.data
    .find(item => item.careSetting === "inpatient" && item.status === "admitted" && item.bedId);
  assert.ok(patient, "origin must have a transferable inpatient");

  const beforeTotal = hospitals.reduce((sum, hospital) =>
    sum + get(service, "/hospitals/" + hospital.id + "/patients").body.data.length, 0);
  const result = post(service, "/transfers", {
    commandId: "transfer-command-0001",
    patientId: patient.id,
    originHospitalId: origin.id,
    destinationHospitalId: destination.id,
    minute: 42
  });
  assert.equal(result.status, 201);
  assert.equal(result.body.data.status, "completed");

  const originPatients = get(service, "/hospitals/" + origin.id + "/patients").body.data;
  const destinationPatients = get(service, "/hospitals/" + destination.id + "/patients").body.data;
  const originBed = get(service, "/hospitals/" + origin.id + "/beds").body.data
    .find(item => item.id === result.body.data.originBedId);
  const destinationBed = get(service, "/hospitals/" + destination.id + "/beds").body.data
    .find(item => item.id === result.body.data.destinationBedId);
  assert.equal(originPatients.some(item => item.id === patient.id), false);
  assert.equal(destinationPatients.filter(item => item.id === patient.id).length, 1);
  assert.equal(originBed.status, "cleaning");
  assert.equal(originBed.patientId, null);
  assert.equal(destinationBed.status, "occupied");
  assert.equal(destinationBed.patientId, patient.id);
  assert.equal(destinationPatients.find(item => item.id === patient.id).hospitalId, destination.id);

  const afterHospitals = get(service, "/hospitals").body.data;
  const afterTotal = afterHospitals.reduce((sum, hospital) =>
    sum + get(service, "/hospitals/" + hospital.id + "/patients").body.data.length, 0);
  assert.equal(afterTotal, beforeTotal);
  assert.equal(result.body.data.conservation.hospitalCount, 3);
  assert.equal(get(service, "/transfers").body.data.length, 1);
});

test("network transfer command is idempotent and rejects command-id payload changes", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 33 });
  const hospitals = get(service, "/hospitals").body.data;
  const patient = get(service, "/hospitals/" + hospitals[0].id + "/patients").body.data
    .find(item => item.careSetting === "inpatient" && item.status === "admitted" && item.bedId);
  const payload = {
    commandId: "transfer-command-0002",
    patientId: patient.id,
    originHospitalId: hospitals[0].id,
    destinationHospitalId: hospitals[1].id,
    minute: 12
  };
  const first = post(service, "/transfers", payload);
  const second = post(service, "/transfers", payload);
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(second.body.data.duplicate, true);
  assert.equal(get(service, "/transfers").body.data.length, 1);
  assert.throws(() => post(service, "/transfers", {
    ...payload,
    patientId: "SYN-OTHER-PATIENT"
  }), error => error.code === "IDEMPOTENCY_CONFLICT");
});

test("network transfer fails closed when the destination has no matching available bed", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 44 });
  const hospitals = get(service, "/hospitals").body.data;
  const patient = get(service, "/hospitals/" + hospitals[0].id + "/patients").body.data
    .find(item => item.careSetting === "inpatient" && item.status === "admitted" && item.bedId);
  assert.ok(patient);
  assert.throws(() => post(service, "/transfers", {
    commandId: "transfer-command-0003",
    patientId: patient.id,
    originHospitalId: hospitals[0].id,
    destinationHospitalId: hospitals[1].id,
    destinationDepartmentId: "NO-SUCH-DEPARTMENT"
  }), error => error.code === "DESTINATION_CAPACITY_UNAVAILABLE");
});

test("network admission boarding is generated by timed requests and bed-release events", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 812 });
  const result = post(service, "/run", {
    scenarioId: "bed-saturation",
    seed: 551,
    replications: 3,
    horizonHours: 24
  }).body.data;
  for (const hospital of result.hospitals) {
    const metrics = hospital.metrics;
    assert.ok(metrics.admissionsAccepted <= metrics.admissionRequests);
    assert.ok(Math.abs(metrics.admissionsAccepted + metrics.boardingPatients - metrics.admissionRequests) < 0.02);
    assert.ok(metrics.peakBoardingPatients >= metrics.boardingPatients);
    assert.ok(metrics.admissionWaitMinutes >= 0);
    assert.ok(metrics.discharges >= 0);
    assert.equal(metrics.discharges, metrics.existingInpatientDischarges + metrics.simulatedAdmissionDischarges);
    assert.equal(metrics.diagnosticCompletedTotal, metrics.laboratoryCompleted + metrics.imagingCompleted);
    const hospitalState = get(service, "/hospitals/" + hospital.hospitalId + "/state").body.data;
    assert.equal(hospitalState.bedInventory.occupied, Math.round(metrics.occupiedBedsEnd));
    const beds = get(service, "/hospitals/" + hospital.hospitalId + "/beds").body.data;
    const patients = get(service, "/hospitals/" + hospital.hospitalId + "/patients").body.data;
    const admitted = new Map(patients.filter(item => item.bedId).map(item => [item.id, item.bedId]));
    assert.ok(beds.filter(item => item.status === "occupied").every(bed => admitted.get(bed.patientId) === bed.id));
  }
});

test("laboratory and imaging completions share a finite technician capacity", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 991 });
  const result = post(service, "/run", {
    scenarioId: "diagnostics-delay",
    seed: 992,
    replications: 2,
    horizonHours: 24
  }).body.data;
  for (const hospital of result.hospitals) {
    const metrics = hospital.metrics;
    assert.ok(metrics.diagnosticTechniciansOnDuty >= 0);
    assert.ok(metrics.diagnosticCapacitySlots >= 0);
    assert.ok(metrics.diagnosticCompletedTotal <= metrics.diagnosticCapacitySlots);
    assert.equal(metrics.diagnosticSlotsPerTechnicianHour, 6);
  }
});

test("network scenario comparison uses common random numbers and paired replications", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 123 });
  const payload = {
    baselineScenarioId: "baseline",
    scenarioIds: ["demand-surge", "staff-shortage"],
    seed: 789,
    replications: 4,
    horizonHours: 24
  };
  const first = post(service, "/compare", payload);
  const second = post(service, "/compare", payload);
  assert.equal(first.status, 200);
  assert.equal(first.body.data.method, "COMMON_RANDOM_NUMBERS");
  assert.deepEqual(first.body.data.hospitals, second.body.data.hospitals);
  assert.equal(first.body.data.hospitals.length, 3);
  for (const hospital of first.body.data.hospitals) {
    assert.equal(hospital.candidates.length, 2);
    assert.ok(Object.hasOwn(hospital.candidates[0].pairedMeanDifferences, "boardingPatients"));
  }
});

test("network comparison rejects duplicate or baseline scenario ids", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 5 });
  assert.throws(() => post(service, "/compare", {
    baselineScenarioId: "baseline",
    scenarioIds: ["baseline"]
  }), error => error.code === "INVALID_SCENARIOS");
  assert.throws(() => post(service, "/compare", {
    baselineScenarioId: "baseline",
    scenarioIds: ["demand-surge", "demand-surge"]
  }), error => error.code === "INVALID_SCENARIOS");
});

test("network endpoints are mounted through the primary synthetic hospital service", () => {
  const service = createSyntheticHospitalService({ seed: 20261223 });
  const response = service.handle(
    "GET",
    "/api/synthetic-hospital/network/overview"
  );
  assert.equal(response.status, 200);
  assert.equal(response.body.environment, "SYNTHETIC_ONLY");
  assert.equal(response.body.data.network.hospitalCount, 3);
  assert.equal(response.body.data.capacity.censableBeds, 501);
});

test("network exposes the EIC 2025 state population frame without turning residents into inpatients", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 71 });
  const population = get(service, "/population").body.data;
  const overview = get(service, "/overview").body.data;
  assert.equal(population.population.totalResidentsApprox, 2606847);
  assert.equal(population.population.privateDwellingsResidents, 2599947);
  assert.equal(overview.population.population.totalResidentsApprox, 2606847);
  assert.equal(overview.capacity.censableBeds, 501);
  assert.notEqual(population.population.totalResidentsApprox, overview.capacity.censableBeds);
});

test("network can return a bounded 144-person weighted synthetic demographic sample", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 72 });
  const result = post(service, "/population/sample", { size: 144, seed: 20261223 });
  assert.equal(result.status, 201);
  assert.equal(result.body.data.records.length, 144);
  assert.equal(result.body.data.sampleSize, 144);
  assert.equal(result.body.data.classification, "SYNTHETIC_ONLY");
});

test("compound saturation stresses demand, workforce, admissions, diagnostics and accessible beds together", () => {
  const service = createSyntheticHospitalNetworkService({ seed: 20261223 });
  const manifest = get(service, "/manifest").body.data;
  const scenario = manifest.scenarios.find(item => item.id === "compound-saturation");

  assert.deepEqual(
    {
      demandMultiplier: scenario.demandMultiplier,
      staffAvailability: scenario.staffAvailability,
      admissionMultiplier: scenario.admissionMultiplier,
      diagnosticMultiplier: scenario.diagnosticMultiplier,
      bedAvailabilityMultiplier: scenario.bedAvailabilityMultiplier
    },
    {
      demandMultiplier: 2,
      staffAvailability: 0.55,
      admissionMultiplier: 1.6,
      diagnosticMultiplier: 2,
      bedAvailabilityMultiplier: 0.1
    }
  );

  const comparison = post(service, "/compare", {
    baselineScenarioId: "baseline",
    scenarioIds: ["compound-saturation"],
    seed: 20261223,
    replications: 8,
    horizonHours: 24
  });
  assert.equal(comparison.status, 200);
  assert.equal(comparison.body.data.method, "COMMON_RANDOM_NUMBERS");
  assert.equal(comparison.body.data.replications, 8);
  assert.equal(comparison.body.data.hospitals.length, 3);

  for (const hospital of comparison.body.data.hospitals) {
    const candidate = hospital.candidates[0];
    const delta = candidate.pairedMeanDifferences;
    assert.equal(candidate.scenarioId, "compound-saturation");
    assert.ok(delta.outpatientDemand > 0);
    assert.ok(delta.outpatientBacklog > 0);
    assert.ok(delta.admissionRequests > 0);
    assert.ok(delta.laboratoryBacklog + delta.imagingBacklog > 0);
    assert.ok(delta.staffOnDuty < 0);
    assert.ok(delta.accessibleBedsAtHorizon < 0);
  }
  assert.equal(comparison.body.data.evidence.classification, "SYNTHETIC_ONLY");
  assert.equal(comparison.body.data.evidence.clinicalUse, false);
});
