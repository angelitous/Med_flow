import {
  NETWORK_CLASSIFICATION,
  NETWORK_MODEL_VERSION,
  NETWORK_SCENARIOS,
  QUERETARO_HOSPITAL_PROFILES
} from "./network-catalog.js";
import { assertBedPatientConservation } from "./invariants.js";
import { createSyntheticResidentSample, getQueretaroPopulationFrame } from "./population.js";

const PREFIX = "/api/synthetic-hospital/network";
const clone = value => structuredClone(value);
const round = value => Math.round(value * 100) / 100;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function domainError(message, status = 400, code = "INVALID_REQUEST") {
  return Object.assign(new Error(message), { status, code });
}

function response(kind, data, status = 200) {
  return {
    status,
    body: {
      kind,
      version: NETWORK_MODEL_VERSION,
      environment: NETWORK_CLASSIFICATION,
      data
    }
  };
}

function assertAllowedKeys(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw domainError(label + " debe ser un objeto JSON.", 400, "INVALID_BODY");
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw domainError("Campo no permitido: " + key, 400, "UNKNOWN_FIELD");
    }
  }
}

function hashText(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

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

function allocateCounts(total, entries) {
  const fixed = entries.reduce((sum, entry) => sum + (Number.isInteger(entry.fixedBeds) ? entry.fixedBeds : 0), 0);
  if (fixed > total) throw new Error("Fixed department beds exceed hospital capacity.");
  const variable = entries.filter(entry => !Number.isInteger(entry.fixedBeds));
  const weightTotal = variable.reduce((sum, entry) => sum + entry.bedWeight, 0);
  if (variable.length && weightTotal <= 0) throw new Error("Department bed weights must be positive.");

  const allocation = new Map();
  for (const entry of entries) {
    if (Number.isInteger(entry.fixedBeds)) allocation.set(entry.id, entry.fixedBeds);
  }
  let assigned = fixed;
  for (let index = 0; index < variable.length; index += 1) {
    const entry = variable[index];
    const beds = index === variable.length - 1
      ? total - assigned
      : Math.floor((total - fixed) * entry.bedWeight / weightTotal);
    allocation.set(entry.id, beds);
    assigned += beds;
  }
  return allocation;
}

function workforceDistribution(profile) {
  const weights = [
    ["medical", 0.18],
    ["nursing", 0.34],
    ["diagnostics", 0.10],
    ["administration", 0.10],
    ["operations", 0.13],
    ["support", 0.15]
  ];
  let assigned = 0;
  return weights.map(([role, weight], index) => {
    const count = index === weights.length - 1
      ? profile.workforce.total - assigned
      : Math.floor(profile.workforce.total * weight);
    assigned += count;
    return { role, count };
  });
}

function createInitialHospitalState(profile, networkSeed) {
  const random = seededRandom((networkSeed ^ hashText(profile.id)) >>> 0);
  const allocations = allocateCounts(profile.capacity.censableBeds, profile.departmentModel);
  const beds = [];
  let bedSequence = 0;

  for (const department of profile.departmentModel) {
    const count = allocations.get(department.id) || 0;
    for (let index = 0; index < count; index += 1) {
      bedSequence += 1;
      beds.push({
        id: profile.providerCode + "-" + profile.id.slice(-3).toUpperCase() + "-" + String(bedSequence).padStart(4, "0"),
        departmentId: department.id,
        departmentName: department.name,
        status: "available",
        patientId: null,
        synthetic: true
      });
    }
  }

  const occupiedTarget = Math.round(profile.capacity.censableBeds * profile.initialOccupancy);
  const cleaningTarget = Math.floor(profile.capacity.censableBeds * 0.025);
  const maintenanceTarget = Math.floor(profile.capacity.censableBeds * 0.015);
  const reservedTarget = Math.floor(profile.capacity.censableBeds * 0.01);
  const patients = [];
  let patientSequence = 0;

  function nextPatientId(kind) {
    patientSequence += 1;
    return "SYN-" + profile.providerCode + "-" + kind + "-" + String(patientSequence).padStart(6, "0");
  }

  const bedOrder = beds
    .map(bed => ({ bed, sortKey: random() }))
    .sort((left, right) => left.sortKey - right.sortKey)
    .map(item => item.bed);
  for (let index = 0; index < bedOrder.length; index += 1) {
    const bed = bedOrder[index];
    if (index < occupiedTarget) {
      const patientId = nextPatientId("PAT");
      bed.status = "occupied";
      bed.patientId = patientId;
      patients.push({
        id: patientId,
        encounterId: "SYN-ENC-" + patientId,
        hospitalId: profile.id,
        careSetting: "inpatient",
        status: "admitted",
        departmentId: bed.departmentId,
        bedId: bed.id,
        synthetic: true
      });
    } else if (index < occupiedTarget + cleaningTarget) {
      bed.status = "cleaning";
    } else if (index < occupiedTarget + cleaningTarget + maintenanceTarget) {
      bed.status = "maintenance";
    } else if (index < occupiedTarget + cleaningTarget + maintenanceTarget + reservedTarget) {
      bed.status = "reserved";
    }
  }

  for (let index = 0; index < profile.emergencyCensus; index += 1) {
    const patientId = nextPatientId("ED");
    patients.push({
      id: patientId,
      encounterId: "SYN-ENC-" + patientId,
      hospitalId: profile.id,
      careSetting: "emergency",
      status: ["waiting", "triage", "assessment"][index % 3],
      departmentId: "ED",
      bedId: null,
      synthetic: true
    });
  }

  const outpatientCount = profile.activity.outpatientConsultations.value;
  for (let index = 0; index < outpatientCount; index += 1) {
    const patientId = nextPatientId("OUT");
    patients.push({
      id: patientId,
      encounterId: "SYN-ENC-" + patientId,
      hospitalId: profile.id,
      careSetting: "outpatient",
      status: index % 5 === 0 ? "scheduled" : "completed",
      departmentId: "OUT",
      bedId: null,
      synthetic: true
    });
  }

  const workforce = [];
  let staffSequence = 0;
  const roleCounts = workforceDistribution(profile);
  for (const role of roleCounts) {
    for (let index = 0; index < role.count; index += 1) {
      staffSequence += 1;
      const onDuty = random() < profile.workforce.shiftShare;
      workforce.push({
        id: "SYN-" + profile.providerCode + "-STAFF-" + String(staffSequence).padStart(5, "0"),
        hospitalId: profile.id,
        role: role.role,
        status: !onDuty ? "off_duty" : random() < 0.28 ? "busy" : "available",
        onDuty,
        synthetic: true
      });
    }
  }

  const bedMetrics = summarizeBeds(beds);
  const staffMetrics = summarizeWorkforce(workforce);
  const departments = profile.departmentModel.map(item => ({
    id: item.id,
    name: item.name,
    modeledBedCapacity: allocations.get(item.id) || 0,
    occupiedBeds: beds.filter(bed => bed.departmentId === item.id && bed.status === "occupied").length,
    availableBeds: beds.filter(bed => bed.departmentId === item.id && bed.status === "available").length,
    allocationClassification: "SYNTHETIC_ASSUMPTION"
  }));

  return {
    profile,
    beds,
    patients,
    workforce,
    departments,
    bedMetrics,
    staffMetrics,
    patientSequence,
    latestMetrics: null,
    events: [],
    stateVersion: 0
  };
}

function summarizeBeds(beds) {
  const result = {
    total: beds.length,
    occupied: 0,
    available: 0,
    reserved: 0,
    cleaning: 0,
    maintenance: 0
  };
  for (const bed of beds) {
    if (Object.hasOwn(result, bed.status)) result[bed.status] += 1;
  }
  result.occupancyPct = result.total ? round(result.occupied / result.total * 100) : 0;
  return result;
}

function refreshHospitalInventory(state) {
  assertBedPatientConservation({ patients: state.patients, beds: state.beds });
  state.bedMetrics = summarizeBeds(state.beds);
  for (const department of state.departments) {
    department.occupiedBeds = state.beds.filter(bed =>
      bed.departmentId === department.id && bed.status === "occupied"
    ).length;
    department.availableBeds = state.beds.filter(bed =>
      bed.departmentId === department.id && bed.status === "available"
    ).length;
  }
  return state.bedMetrics;
}

function assertNetworkConservation(states) {
  const patientIds = new Set();
  for (const state of states.values()) {
    refreshHospitalInventory(state);
    for (const patient of state.patients) {
      if (patientIds.has(patient.id)) throw new Error("DUPLICATE_NETWORK_PATIENT:" + patient.id);
      patientIds.add(patient.id);
    }
  }
  return { hospitalCount: states.size, uniquePatients: patientIds.size };
}

function summarizeWorkforce(workforce) {
  const byRole = {};
  const onDutyByRole = {};
  for (const member of workforce) {
    byRole[member.role] = (byRole[member.role] || 0) + 1;
    if (member.onDuty) onDutyByRole[member.role] = (onDutyByRole[member.role] || 0) + 1;
  }
  return {
    total: workforce.length,
    onDuty: workforce.filter(member => member.onDuty).length,
    byRole,
    onDutyByRole,
    sourceClassification: workforce.length ? workforce[0].synthetic ? "SYNTHETIC_ONLY" : "UNKNOWN" : "SYNTHETIC_ONLY"
  };
}

function summarizeHospital(profile, state) {
  const encounterCounts = state.patients.reduce((counts, patient) => {
    counts[patient.careSetting] = (counts[patient.careSetting] || 0) + 1;
    return counts;
  }, {});
  return {
    id: profile.id,
    name: profile.name,
    shortName: profile.shortName,
    provider: profile.provider,
    providerCode: profile.providerCode,
    municipality: profile.municipality,
    hospitalType: profile.hospitalType,
    capacity: clone(profile.capacity),
    workforce: {
      total: profile.workforce.total,
      basis: profile.workforce.basis,
      method: profile.workforce.method,
      modeledOnDuty: state.staffMetrics.onDuty,
      distribution: clone(state.staffMetrics.byRole),
      onDutyDistribution: clone(state.staffMetrics.onDutyByRole)
    },
    infrastructure: {
      censableBeds: profile.capacity.censableBeds,
      consultationRooms: profile.capacity.consultationRooms,
      operatingRooms: profile.capacity.operatingRooms,
      departments: state.departments.length
    },
    bedInventory: clone(state.bedMetrics),
    encounterCounts,
    activityPer24Hours: Object.fromEntries(
      Object.entries(profile.activity).map(([key, item]) => [key, {
        value: item.value,
        classification: item.classification,
        basis: item.method || item.source || null
      }])
    ),
    campusModel: clone(profile.campusModel),
    latestMetrics: clone(state.latestMetrics),
    stateVersion: state.stateVersion,
    classification: NETWORK_CLASSIFICATION
  };
}

function makeEvents(profile, arrivals, horizonHours, random, limit = 600) {
  const types = [
    "patient.arrived",
    "triage.started",
    "assessment.completed",
    "diagnostic.ordered",
    "patient.admission_requested"
  ];
  const events = [];
  const eventCount = Math.min(arrivals * types.length, limit);
  for (let index = 0; index < eventCount; index += 1) {
    const minute = Math.floor(random() * horizonHours * 60);
    events.push({
      eventId: profile.id + ":SIM-EVENT:" + String(index + 1).padStart(6, "0"),
      hospitalId: profile.id,
      minute,
      eventType: types[index % types.length],
      patientRef: "SYN-" + profile.providerCode + "-FLOW-" + String(Math.floor(index / types.length) + 1).padStart(6, "0"),
      classification: NETWORK_CLASSIFICATION
    });
  }
  events.sort((left, right) => left.minute - right.minute || left.eventId.localeCompare(right.eventId));
  return events;
}

const DIAGNOSTIC_SLOTS_PER_TECHNICIAN_HOUR = 6;

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function quantile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
}

function simulateNetworkAdmissionQueue({
  admissionRequests,
  scheduledDischarges,
  initiallyAvailableBeds,
  horizonMinutes
}) {
  const events = [
    ...admissionRequests.map((request, sequence) => ({
      type: "admission_request",
      minute: request.minute,
      sequence,
      request
    })),
    ...scheduledDischarges.map((minute, sequence) => ({
      type: "bed_release",
      source: "existing_inpatient",
      minute,
      sequence: admissionRequests.length + sequence
    }))
  ];
  const queue = [];
  const admissionWaits = [];
  let freeBeds = initiallyAvailableBeds;
  let accepted = 0;
  let completedDischarges = 0;
  let existingInpatientDischarges = 0;
  let simulatedAdmissionDischarges = 0;
  let peakQueue = 0;
  let nextEventSequence = events.length;

  function scheduleRelease(request, admissionMinute) {
    const releaseMinute = admissionMinute + request.losMinutes;
    if (releaseMinute <= horizonMinutes) {
      events.push({
        type: "bed_release",
        source: "simulated_admission",
        minute: releaseMinute,
        sequence: nextEventSequence++
      });
    }
  }

  function admit(request, minute) {
    accepted += 1;
    admissionWaits.push(Math.max(0, minute - request.minute));
    scheduleRelease(request, minute);
  }

  while (events.length) {
    events.sort((left, right) =>
      left.minute - right.minute ||
      (left.type === right.type ? 0 : left.type === "bed_release" ? -1 : 1) ||
      left.sequence - right.sequence
    );
    const event = events.shift();
    if (event.minute > horizonMinutes) continue;

    if (event.type === "bed_release") {
      completedDischarges += 1;
      if (event.source === "simulated_admission") simulatedAdmissionDischarges += 1;
      else existingInpatientDischarges += 1;
      freeBeds += 1;
      if (queue.length) {
        const next = queue.shift();
        freeBeds -= 1;
        admit(next, event.minute);
      }
      continue;
    }

    if (freeBeds > 0) {
      freeBeds -= 1;
      admit(event.request, event.minute);
    } else {
      queue.push(event.request);
      peakQueue = Math.max(peakQueue, queue.length);
    }
  }

  return {
    admissionsRequested: admissionRequests.length,
    admissionsAccepted: accepted,
    boardingPatients: queue.length,
    peakBoardingPatients: peakQueue,
    dischargesCompleted: completedDischarges,
    existingInpatientDischarges,
    simulatedAdmissionDischarges,
    accessibleBedsAtHorizon: freeBeds,
    meanAdmissionWaitMinutes: round(average(admissionWaits)),
    p90AdmissionWaitMinutes: round(quantile(admissionWaits, 0.9))
  };
}

function simulateOne(profile, state, scenario, seed, horizonHours) {
  const random = seededRandom((seed ^ hashText(profile.id)) >>> 0);
  const period = horizonHours / 24;
  const demandVariation = 0.94 + random() * 0.12;
  const staffFactor = scenario.staffAvailability;
  const demandFactor = scenario.demandMultiplier;
  const activity = profile.activity;

  const outpatientDemand = Math.round(activity.outpatientConsultations.value * period * demandVariation * demandFactor);
  const outpatientCapacity = Math.round(activity.outpatientConsultations.value * period * 1.08 * staffFactor);
  const outpatientCompleted = Math.min(outpatientDemand, outpatientCapacity);

  const emergencyArrivals = Math.round(activity.emergencyVisits.value * period * (0.94 + random() * 0.12) * demandFactor);
  const emergencyCapacity = Math.round(activity.emergencyVisits.value * period * 1.04 * staffFactor);
  const emergencyServed = Math.min(emergencyArrivals, emergencyCapacity);
  const emergencyBacklog = Math.max(0, emergencyArrivals - emergencyServed);

  const admissionRate = profile.providerCode === "IMSS" ? 0.3 : 0.2;
  const admissionRequests = Math.round(emergencyArrivals * admissionRate * scenario.admissionMultiplier);
  const requestRandom = seededRandom((seed ^ hashText(profile.id) ^ 0x0AD17A11) >>> 0);
  const dischargeRandom = seededRandom((seed ^ hashText(profile.id) ^ 0x0D15C4A6) >>> 0);
  const horizonMinutes = horizonHours * 60;
  const scheduledAdmissionRequests = Array.from({ length: admissionRequests }, (_, index) => ({
    id: profile.id + ":ADM:" + String(index + 1).padStart(6, "0"),
    minute: requestRandom() * horizonMinutes,
    losMinutes: 90 + requestRandom() * 240
  }));
  const plannedDischarges = Math.min(
    state.bedMetrics.occupied,
    Math.round(activity.discharges.value * period * (0.96 + dischargeRandom() * 0.08))
  );
  const scheduledDischarges = Array.from({ length: plannedDischarges }, () =>
    dischargeRandom() * horizonMinutes
  ).sort((left, right) => left - right);
  const availableAtStart = state.bedMetrics.available;
  const accessibleBeds = Math.floor(availableAtStart * scenario.bedAvailabilityMultiplier);
  const admissionFlow = simulateNetworkAdmissionQueue({
    admissionRequests: scheduledAdmissionRequests,
    scheduledDischarges,
    initiallyAvailableBeds: accessibleBeds,
    horizonMinutes
  });
  const discharges = admissionFlow.dischargesCompleted;
  const admissionsAccepted = admissionFlow.admissionsAccepted;
  const boardingPatients = admissionFlow.boardingPatients;
  const occupiedBedsEnd = clamp(
    state.bedMetrics.occupied - discharges + admissionsAccepted,
    0,
    profile.capacity.censableBeds
  );

  const laboratoryOrders = Math.round(activity.laboratoryTests.value * period * demandFactor);
  const imagingOrders = Math.round(activity.imagingStudies.value * period * demandFactor);
  const diagnosticTechniciansOnDuty = Math.floor(
    (state.staffMetrics.onDutyByRole.diagnostics || 0) * staffFactor
  );
  const diagnosticCapacitySlots = Math.max(0, Math.floor(
    diagnosticTechniciansOnDuty * horizonHours * DIAGNOSTIC_SLOTS_PER_TECHNICIAN_HOUR /
    scenario.diagnosticMultiplier
  ));
  const totalDiagnosticOrders = laboratoryOrders + imagingOrders;
  const totalDiagnosticCompleted = Math.min(totalDiagnosticOrders, diagnosticCapacitySlots);
  let laboratoryCompleted = totalDiagnosticOrders
    ? Math.min(laboratoryOrders, Math.floor(totalDiagnosticCompleted * laboratoryOrders / totalDiagnosticOrders))
    : 0;
  let imagingCompleted = Math.min(imagingOrders, totalDiagnosticCompleted - laboratoryCompleted);
  const unallocatedDiagnosticSlots = totalDiagnosticCompleted - laboratoryCompleted - imagingCompleted;
  laboratoryCompleted += Math.min(laboratoryOrders - laboratoryCompleted, unallocatedDiagnosticSlots);

  const surgeriesRequested = Math.round(activity.surgeries.value * period * demandFactor);
  const surgeriesCapacity = Math.round(activity.surgeries.value * period * staffFactor);
  const surgeriesCompleted = Math.min(surgeriesRequested, surgeriesCapacity);
  const staffOnDuty = Math.round(state.staffMetrics.onDuty * staffFactor);
  const staffUtilizationPct = round(clamp(
    62 + (demandFactor - 1) * 42 + (1 - staffFactor) * 45 + (scenario.diagnosticMultiplier - 1) * 8,
    15,
    100
  ));
  const averageEmergencyWaitMinutes = round(
    14 + emergencyBacklog * 0.9 + (1 - staffFactor) * 24 + random() * 8
  );
  const diagnosticTurnaroundMinutes = round(
    (profile.providerCode === "IMSS" ? 52 : 68) * scenario.diagnosticMultiplier /
      Math.max(0.5, staffFactor) +
      Math.max(0, totalDiagnosticOrders - laboratoryCompleted - imagingCompleted) * 0.025
  );

  const metrics = {
    outpatientDemand,
    outpatientCompleted,
    outpatientBacklog: Math.max(0, outpatientDemand - outpatientCompleted),
    emergencyArrivals,
    emergencyServed,
    emergencyBacklog,
    admissionRequests,
    admissionsAccepted,
    boardingPatients,
    peakBoardingPatients: admissionFlow.peakBoardingPatients,
    admissionWaitMinutes: admissionFlow.meanAdmissionWaitMinutes,
    admissionWaitP90Minutes: admissionFlow.p90AdmissionWaitMinutes,
    accessibleBedsAtHorizon: admissionFlow.accessibleBedsAtHorizon,
    discharges,
    existingInpatientDischarges: admissionFlow.existingInpatientDischarges,
    simulatedAdmissionDischarges: admissionFlow.simulatedAdmissionDischarges,
    occupiedBedsEnd,
    availableBedsEnd: profile.capacity.censableBeds - occupiedBedsEnd -
      state.bedMetrics.cleaning - state.bedMetrics.maintenance - state.bedMetrics.reserved,
    occupancyPctEnd: round(occupiedBedsEnd / profile.capacity.censableBeds * 100),
    laboratoryOrders,
    laboratoryCompleted,
    laboratoryBacklog: Math.max(0, laboratoryOrders - laboratoryCompleted),
    imagingOrders,
    imagingCompleted,
    diagnosticTechniciansOnDuty,
    diagnosticSlotsPerTechnicianHour: DIAGNOSTIC_SLOTS_PER_TECHNICIAN_HOUR,
    diagnosticCapacitySlots,
    diagnosticCompletedTotal: laboratoryCompleted + imagingCompleted,
    imagingBacklog: Math.max(0, imagingOrders - imagingCompleted),
    surgeriesRequested,
    surgeriesCompleted,
    surgeryBacklog: Math.max(0, surgeriesRequested - surgeriesCompleted),
    staffOnDuty,
    staffUtilizationPct,
    averageEmergencyWaitMinutes,
    diagnosticTurnaroundMinutes
  };

  return {
    metrics,
    events: makeEvents(profile, emergencyArrivals, horizonHours, random),
    evidence: {
      classification: NETWORK_CLASSIFICATION,
      publishedInputsRetained: true,
      modeledInputsClearlyMarked: true,
      simulationMethod: "AGGREGATED_DISCRETE_EVENT_ADMISSION_QUEUE",
      diagnosticCapacity: {
        slotsPerTechnicianHour: DIAGNOSTIC_SLOTS_PER_TECHNICIAN_HOUR,
        classification: "SYNTHETIC_ASSUMPTION"
      },
      calibration: "NOT_CALIBRATED",
      clinicalUse: false
    }
  };
}

function meanMetricRuns(runs) {
  const keys = Object.keys(runs[0].metrics);
  return Object.fromEntries(keys.map(key => [
    key,
    round(runs.reduce((sum, run) => sum + run.metrics[key], 0) / runs.length)
  ]));
}

function syncBedInventory(state, targetOccupied) {
  const beds = state.beds;
  let currentOccupied = beds.filter(bed => bed.status === "occupied").length;
  const target = clamp(Math.round(targetOccupied), 0, beds.length);
  if (target > currentOccupied) {
    for (const bed of beds) {
      if (currentOccupied >= target) break;
      if (bed.status !== "available") continue;
      state.patientSequence += 1;
      const patientId = "SYN-" + state.profile.providerCode + "-ADM-" + String(state.patientSequence).padStart(6, "0");
      bed.status = "occupied";
      bed.patientId = patientId;
      state.patients.push({
        id: patientId,
        encounterId: "SYN-ENC-" + patientId,
        hospitalId: state.profile.id,
        careSetting: "inpatient",
        status: "admitted",
        departmentId: bed.departmentId,
        bedId: bed.id,
        synthetic: true
      });
      currentOccupied += 1;
    }
  } else if (target < currentOccupied) {
    for (let index = beds.length - 1; index >= 0 && currentOccupied > target; index -= 1) {
      const bed = beds[index];
      if (bed.status !== "occupied") continue;
      const patient = state.patients.find(item => item.bedId === bed.id);
      if (patient) {
        patient.status = "discharged";
        patient.bedId = null;
      }
      bed.status = "available";
      bed.patientId = null;
      currentOccupied -= 1;
    }
  }
  state.bedMetrics = summarizeBeds(beds);
  for (const department of state.departments) {
    department.occupiedBeds = beds.filter(bed =>
      bed.departmentId === department.id && bed.status === "occupied"
    ).length;
    department.availableBeds = beds.filter(bed =>
      bed.departmentId === department.id && bed.status === "available"
    ).length;
  }
}

function validateRun(body, defaultSeed) {
  assertAllowedKeys(body, ["scenarioId", "seed", "replications", "horizonHours"], "run");
  const scenarioId = body.scenarioId === undefined ? "baseline" : body.scenarioId;
  if (typeof scenarioId !== "string" || !NETWORK_SCENARIOS.some(item => item.id === scenarioId)) {
    throw domainError("scenarioId no corresponde a un escenario de red conocido.", 400, "UNKNOWN_SCENARIO");
  }
  const seed = body.seed === undefined ? defaultSeed : body.seed;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
    throw domainError("La semilla debe ser un entero entre 0 y 4294967295.", 400, "INVALID_SEED");
  }
  const replications = body.replications === undefined ? 10 : body.replications;
  if (!Number.isInteger(replications) || replications < 1 || replications > 50) {
    throw domainError("Las réplicas deben estar entre 1 y 50.", 400, "INVALID_REPLICATIONS");
  }
  const horizonHours = body.horizonHours === undefined ? 24 : body.horizonHours;
  if (!Number.isInteger(horizonHours) || horizonHours < 1 || horizonHours > 168) {
    throw domainError("horizonHours debe ser un entero entre 1 y 168.", 400, "INVALID_HORIZON");
  }
  return { scenarioId, seed, replications, horizonHours };
}

export function createSyntheticHospitalNetworkService({ seed = 20261223 } = {}) {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
    throw new TypeError("A valid unsigned 32-bit network seed is required.");
  }

  const baseSeed = seed;
  let states = new Map();
  let history = [];
  let transfers = [];
  let transferCommands = new Map();
  let transferSequence = 0;
  let runSequence = 0;

  function resetState() {
    states = new Map(QUERETARO_HOSPITAL_PROFILES.map(profile => [
      profile.id,
      createInitialHospitalState(profile, baseSeed)
    ]));
    history = [];
    transfers = [];
    transferCommands = new Map();
    transferSequence = 0;
    runSequence = 0;
    assertNetworkConservation(states);
  }

  function hospitalSummaries() {
    return QUERETARO_HOSPITAL_PROFILES.map(profile =>
      summarizeHospital(profile, states.get(profile.id))
    );
  }

  function overview() {
    const hospitals = hospitalSummaries();
    const total = key => hospitals.reduce((sum, item) => sum + item.infrastructure[key], 0);
    const beds = hospitals.reduce((sum, item) => sum + item.bedInventory.total, 0);
    const occupied = hospitals.reduce((sum, item) => sum + item.bedInventory.occupied, 0);
    return {
      population: getQueretaroPopulationFrame(),
      network: {
        id: "SYN-QRO-PUBLIC-NETWORK-01",
        name: "Red hospitalaria pública sintética de Querétaro",
        hospitalCount: hospitals.length,
        classification: NETWORK_CLASSIFICATION,
        modelVersion: NETWORK_MODEL_VERSION,
        stateVersion: history.length,
        completedTransfers: transfers.length
      },
      capacity: {
        censableBeds: total("censableBeds"),
        occupiedBeds: occupied,
        availableBeds: beds - occupied - hospitals.reduce((sum, item) =>
          sum + item.bedInventory.cleaning + item.bedInventory.maintenance + item.bedInventory.reserved, 0),
        occupancyPct: beds ? round(occupied / beds * 100) : 0,
        consultationRooms: total("consultationRooms"),
        operatingRooms: total("operatingRooms"),
        modeledDepartments: hospitals.reduce((sum, item) => sum + item.infrastructure.departments, 0)
      },
      workforce: {
        reportedPersonnel: QUERETARO_HOSPITAL_PROFILES.reduce((sum, profile) =>
          sum + (profile.capacity.reportedWorkforceTotal || 0), 0),
        modeledPersonnel: QUERETARO_HOSPITAL_PROFILES.reduce((sum, profile) =>
          sum + (profile.capacity.reportedWorkforceTotal ? 0 : profile.workforce.total), 0),
        totalSyntheticRoster: hospitals.reduce((sum, item) => sum + item.workforce.total, 0),
        onDutySyntheticRoster: hospitals.reduce((sum, item) => sum + item.workforce.modeledOnDuty, 0)
      },
      activityPer24Hours: {
        outpatientConsultations: hospitals.reduce((sum, item) => sum + item.activityPer24Hours.outpatientConsultations.value, 0),
        emergencyVisits: hospitals.reduce((sum, item) => sum + item.activityPer24Hours.emergencyVisits.value, 0),
        surgeries: hospitals.reduce((sum, item) => sum + item.activityPer24Hours.surgeries.value, 0),
        laboratoryTests: hospitals.reduce((sum, item) => sum + item.activityPer24Hours.laboratoryTests.value, 0),
        imagingStudies: hospitals.reduce((sum, item) => sum + item.activityPer24Hours.imagingStudies.value, 0)
      },
      hospitals,
      boundaries: [
        "Three selected public-hospital profiles; this is not a complete directory of every public hospital in Querétaro.",
        "All patient, staff, encounter, bed-state and event records generated by the service are synthetic.",
        "Published capacities are retained with provenance; unreported details are explicit synthetic assumptions.",
        "The current model does not reproduce real floor plans, real patient flows or actual staffing rosters.",
        "No clinical Core write-back, external integration or patient-care use is enabled."
      ]
    };
  }


  function compare(body) {
    assertAllowedKeys(body || {}, [
      "baselineScenarioId", "scenarioIds", "seed", "replications", "horizonHours"
    ], "compare");
    const baselineScenarioId = body.baselineScenarioId || "baseline";
    const scenarioIds = body.scenarioIds === undefined
      ? NETWORK_SCENARIOS.filter(item => item.id !== baselineScenarioId).map(item => item.id)
      : body.scenarioIds;
    if (!Array.isArray(scenarioIds) || scenarioIds.length < 1 || scenarioIds.length > NETWORK_SCENARIOS.length - 1) {
      throw domainError("scenarioIds debe contener entre 1 y " + (NETWORK_SCENARIOS.length - 1) + " escenarios.", 400, "INVALID_SCENARIOS");
    }
    const uniqueIds = new Set(scenarioIds);
    if (uniqueIds.size !== scenarioIds.length || uniqueIds.has(baselineScenarioId)) {
      throw domainError("scenarioIds debe ser único y no incluir el escenario base.", 400, "INVALID_SCENARIOS");
    }
    const validated = validateRun({
      scenarioId: baselineScenarioId,
      seed: body.seed,
      replications: body.replications,
      horizonHours: body.horizonHours
    }, baseSeed);
    const baselineScenario = NETWORK_SCENARIOS.find(item => item.id === baselineScenarioId);
    const candidateScenarios = scenarioIds.map(id => NETWORK_SCENARIOS.find(item => item.id === id));
    if (!baselineScenario || candidateScenarios.some(item => !item)) {
      throw domainError("Uno o más escenarios no están registrados.", 400, "UNKNOWN_SCENARIO");
    }

    const hospitalComparisons = QUERETARO_HOSPITAL_PROFILES.map(profile => {
      const state = states.get(profile.id);
      const scenarios = [baselineScenario, ...candidateScenarios];
      const replicationResults = new Map(scenarios.map(item => [item.id, []]));
      for (let index = 0; index < validated.replications; index += 1) {
        const replicationSeed = (validated.seed + Math.imul(index, 2654435761)) >>> 0;
        for (const scenario of scenarios) {
          replicationResults.get(scenario.id).push(
            simulateOne(profile, state, scenario, replicationSeed, validated.horizonHours)
          );
        }
      }
      const baselineRuns = replicationResults.get(baselineScenarioId);
      const baselineMetrics = meanMetricRuns(baselineRuns);
      const candidates = candidateScenarios.map(scenario => {
        const candidateRuns = replicationResults.get(scenario.id);
        const candidateMetrics = meanMetricRuns(candidateRuns);
        const metricKeys = Object.keys(baselineRuns[0].metrics);
        const pairedMeanDifferences = Object.fromEntries(metricKeys.map(key => [
          key,
          round(average(candidateRuns.map((run, index) =>
            run.metrics[key] - baselineRuns[index].metrics[key]
          )))
        ]));
        return {
          scenarioId: scenario.id,
          scenarioName: scenario.label,
          metrics: candidateMetrics,
          pairedMeanDifferences
        };
      });
      return {
        hospitalId: profile.id,
        hospitalName: profile.name,
        baseline: { scenarioId: baselineScenario.id, metrics: baselineMetrics },
        candidates
      };
    });

    return response("synthetic-hospital-network-comparison", {
      method: "COMMON_RANDOM_NUMBERS",
      seed: validated.seed,
      replications: validated.replications,
      horizonHours: validated.horizonHours,
      baselineScenarioId,
      scenarioIds,
      randomization: {
        replicationSeedSchedule: "seed + imul(replicationIndex, 2654435761) modulo 2^32",
        hospitalStreams: "profile-keyed pseudorandom streams reused unchanged across scenarios",
        pairedReplicationDifferences: true
      },
      hospitals: hospitalComparisons,
      evidence: {
        classification: NETWORK_CLASSIFICATION,
        calibration: "NOT_CALIBRATED",
        clinicalUse: false,
        note: "Scenario contrasts share replication seeds and hospital-specific random streams; this reduces between-scenario Monte Carlo noise but does not establish real-world validity."
      }
    });
  }

  function run(body) {
    const input = validateRun(body || {}, baseSeed);
    const scenario = NETWORK_SCENARIOS.find(item => item.id === input.scenarioId);
    const results = [];

    for (const profile of QUERETARO_HOSPITAL_PROFILES) {
      const state = states.get(profile.id);
      const replications = [];
      for (let index = 0; index < input.replications; index += 1) {
        const replicationSeed = (input.seed + Math.imul(index, 2654435761)) >>> 0;
        replications.push(simulateOne(profile, state, scenario, replicationSeed, input.horizonHours));
      }
      const metrics = meanMetricRuns(replications);
      syncBedInventory(state, metrics.occupiedBedsEnd);
      state.latestMetrics = clone(metrics);
      state.events = clone(replications[0].events);
      state.stateVersion += 1;
      results.push({
        hospitalId: profile.id,
        hospitalName: profile.name,
        providerCode: profile.providerCode,
        metrics,
        firstReplicationEvents: replications[0].events.length,
        replicationCount: input.replications,
        evidence: clone(replications[0].evidence)
      });
    }

    runSequence += 1;
    const record = {
      runId: "QRO-NET-SIM-" + String(runSequence).padStart(5, "0"),
      scenarioId: input.scenarioId,
      scenarioName: scenario.label,
      seed: input.seed,
      replications: input.replications,
      horizonHours: input.horizonHours,
      createdAt: new Date().toISOString(),
      hospitals: results,
      network: {
        totalEmergencyArrivals: results.reduce((sum, item) => sum + item.metrics.emergencyArrivals, 0),
        totalAdmissionsRequested: results.reduce((sum, item) => sum + item.metrics.admissionRequests, 0),
        totalBoardingPatients: results.reduce((sum, item) => sum + item.metrics.boardingPatients, 0),
        totalOutpatientBacklog: results.reduce((sum, item) => sum + item.metrics.outpatientBacklog, 0),
        totalDiagnosticBacklog: results.reduce((sum, item) => sum + item.metrics.laboratoryBacklog + item.metrics.imagingBacklog, 0)
      },
      evidence: {
        classification: NETWORK_CLASSIFICATION,
        calibration: "NOT_CALIBRATED",
        clinicalUse: false,
        note: "Replicated operational sensitivity simulation. These outputs are not observed hospital KPIs or forecasts."
      }
    };
    history = [record, ...history].slice(0, 30);
    assertNetworkConservation(states);
    return response("synthetic-hospital-network-run", record, 201);
  }

  function transferPatient(body) {
    assertAllowedKeys(body, [
      "commandId", "patientId", "originHospitalId", "destinationHospitalId",
      "destinationDepartmentId", "minute"
    ], "transfer");
    if (typeof body.commandId !== "string" || body.commandId.length < 8 || body.commandId.length > 120) {
      throw domainError("commandId debe contener entre 8 y 120 caracteres.", 400, "INVALID_COMMAND_ID");
    }
    if (typeof body.patientId !== "string" || !body.patientId) {
      throw domainError("patientId es obligatorio.", 400, "PATIENT_REQUIRED");
    }
    if (typeof body.originHospitalId !== "string" || typeof body.destinationHospitalId !== "string" ||
        body.originHospitalId === body.destinationHospitalId) {
      throw domainError("El hospital de origen y destino deben ser distintos.", 400, "INVALID_TRANSFER_ROUTE");
    }
    const minute = body.minute === undefined ? 0 : body.minute;
    if (!Number.isFinite(minute) || minute < 0) {
      throw domainError("minute debe ser un valor numérico no negativo.", 400, "INVALID_TRANSFER_TIME");
    }

    const signature = JSON.stringify([
      body.patientId, body.originHospitalId, body.destinationHospitalId,
      body.destinationDepartmentId || null, minute
    ]);
    const prior = transferCommands.get(body.commandId);
    if (prior) {
      if (prior.signature !== signature) {
        throw domainError("commandId ya fue usado para una transferencia diferente.", 409, "IDEMPOTENCY_CONFLICT");
      }
      return response("synthetic-hospital-network-transfer", { ...clone(prior.result), duplicate: true });
    }

    const origin = states.get(body.originHospitalId);
    const destination = states.get(body.destinationHospitalId);
    if (!origin || !destination) throw domainError("Hospital de origen o destino desconocido.", 404, "HOSPITAL_NOT_FOUND");

    const patientIndex = origin.patients.findIndex(item =>
      item.id === body.patientId && item.careSetting === "inpatient" &&
      item.status === "admitted" && typeof item.bedId === "string"
    );
    if (patientIndex < 0) {
      throw domainError("El paciente debe estar hospitalizado y anclado a una cama en el hospital de origen.", 409, "PATIENT_NOT_TRANSFERABLE");
    }
    const patient = origin.patients[patientIndex];
    const originBed = origin.beds.find(item => item.id === patient.bedId);
    if (!originBed || originBed.status !== "occupied" || originBed.patientId !== patient.id) {
      throw domainError("La relación paciente-cama de origen no es consistente.", 409, "BED_ASSIGNMENT_INCONSISTENT");
    }
    const destinationBed = destination.beds
      .filter(item => item.status === "available" &&
        (!body.destinationDepartmentId || item.departmentId === body.destinationDepartmentId))
      .sort((left, right) => left.id.localeCompare(right.id))[0];
    if (!destinationBed) {
      throw domainError("El hospital de destino no tiene camas disponibles para el servicio solicitado.", 409, "DESTINATION_CAPACITY_UNAVAILABLE");
    }

    transferSequence += 1;
    const transferId = "QRO-NET-TRF-" + String(transferSequence).padStart(6, "0");
    const movedPatient = {
      ...patient,
      hospitalId: destination.profile.id,
      departmentId: destinationBed.departmentId,
      bedId: destinationBed.id,
      transferredFromHospitalId: origin.profile.id,
      transferredAtMinute: round(minute),
      transferId,
      synthetic: true
    };

    origin.patients.splice(patientIndex, 1);
    originBed.status = "cleaning";
    originBed.patientId = null;
    destinationBed.status = "occupied";
    destinationBed.patientId = movedPatient.id;
    destination.patients.push(movedPatient);

    const transferData = {
      transferId,
      patientId: movedPatient.id,
      originHospitalId: origin.profile.id,
      destinationHospitalId: destination.profile.id
    };
    origin.events.push({
      eventId: transferId + ":OUT",
      hospitalId: origin.profile.id,
      minute: round(minute),
      eventType: "patient.transferred_out",
      patientRef: movedPatient.id,
      data: clone(transferData),
      classification: NETWORK_CLASSIFICATION
    });
    destination.events.push({
      eventId: transferId + ":IN",
      hospitalId: destination.profile.id,
      minute: round(minute),
      eventType: "patient.transferred_in",
      patientRef: movedPatient.id,
      data: clone(transferData),
      classification: NETWORK_CLASSIFICATION
    });
    origin.events = origin.events.slice(-1000);
    destination.events = destination.events.slice(-1000);
    origin.stateVersion += 1;
    destination.stateVersion += 1;

    const result = {
      ...transferData,
      commandId: body.commandId,
      originBedId: originBed.id,
      destinationBedId: destinationBed.id,
      destinationDepartmentId: destinationBed.departmentId,
      minute: round(minute),
      status: "completed",
      classification: NETWORK_CLASSIFICATION,
      conservation: assertNetworkConservation(states)
    };
    transfers = [result, ...transfers].slice(0, 1000);
    transferCommands.set(body.commandId, { signature, result: clone(result) });
    return response("synthetic-hospital-network-transfer", result, 201);
  }

  function reset(body) {
    assertAllowedKeys(body || {}, [], "reset");
    resetState();
    return response("synthetic-hospital-network-reset", {
      reset: true,
      overview: overview()
    });
  }

  function handle(method, pathname, body) {
    if (method === "GET" && pathname === PREFIX + "/manifest") {
      return response("synthetic-hospital-network-manifest", {
        modelVersion: NETWORK_MODEL_VERSION,
        classification: NETWORK_CLASSIFICATION,
        populationFrame: getQueretaroPopulationFrame(),
        defaultSeed: baseSeed,
        scenarios: clone(NETWORK_SCENARIOS),
        hospitals: QUERETARO_HOSPITAL_PROFILES.map(profile => ({
          id: profile.id,
          name: profile.name,
          provider: profile.provider,
          capacity: clone(profile.capacity),
          workforce: clone(profile.workforce),
          sourceReferences: clone(profile.sourceReferences),
          modelingBoundary: profile.campusModel
        })),
        controls: {
          maxReplications: 50,
          maxHorizonHours: 168,
          writesToClinicalCore: false,
          externalIntegrations: false,
          acceptsPatientSuppliedRecords: false,
          transferEndpoint: PREFIX + "/transfers",
          scenarioComparisonEndpoint: PREFIX + "/compare",
          transferRequiresAdmittedPatientAndDestinationBed: true,
          bedPatientConservationEnforced: true
        }
      });
    }

    if (method === "GET" && pathname === PREFIX + "/population") {
      return response("synthetic-hospital-network-population", getQueretaroPopulationFrame());
    }

    if (method === "POST" && pathname === PREFIX + "/population/sample") {
      assertAllowedKeys(body || {}, ["size", "seed"], "populationSample");
      const size = body?.size === undefined ? 144 : body.size;
      const sampleSeed = body?.seed === undefined ? baseSeed : body.seed;
      let sample;
      try {
        sample = createSyntheticResidentSample({ size, seed: sampleSeed });
      } catch (error) {
        throw domainError(error.message, 400, "INVALID_POPULATION_SAMPLE");
      }
      return response("synthetic-hospital-network-population-sample", sample, 201);
    }

    if (method === "GET" && pathname === PREFIX + "/overview") {
      return response("synthetic-hospital-network-overview", overview());
    }

    if (method === "GET" && pathname === PREFIX + "/hospitals") {
      return response("synthetic-hospital-network-hospitals", hospitalSummaries());
    }

    if (method === "GET" && pathname === PREFIX + "/runs") {
      return response("synthetic-hospital-network-runs", history.map(item => ({
        runId: item.runId,
        scenarioId: item.scenarioId,
        scenarioName: item.scenarioName,
        seed: item.seed,
        replications: item.replications,
        horizonHours: item.horizonHours,
        createdAt: item.createdAt,
        hospitalCount: item.hospitals.length,
        network: clone(item.network)
      })));
    }

    if (method === "GET" && pathname === PREFIX + "/transfers") {
      return response("synthetic-hospital-network-transfers", clone(transfers));
    }
    if (method === "POST" && pathname === PREFIX + "/transfers") return transferPatient(body);

    if (method === "POST" && pathname === PREFIX + "/run") return run(body);
    if (method === "POST" && pathname === PREFIX + "/compare") return compare(body);
    if (method === "POST" && pathname === PREFIX + "/reset") return reset(body);

    const match = pathname.match(/^\/api\/synthetic-hospital\/network\/hospitals\/([a-z0-9-]+)(?:\/(state|beds|patients|staff|departments|events))?$/);
    if (match) {
      if (method !== "GET") throw domainError("Este recurso solo admite GET.", 405, "METHOD_NOT_ALLOWED");
      const [, hospitalId, resource] = match;
      const profile = QUERETARO_HOSPITAL_PROFILES.find(item => item.id === hospitalId);
      if (!profile) throw domainError("Hospital sintético no encontrado.", 404, "HOSPITAL_NOT_FOUND");
      const state = states.get(hospitalId);

      if (!resource) return response("synthetic-hospital-network-hospital", summarizeHospital(profile, state));
      if (resource === "state") {
        return response("synthetic-hospital-network-hospital-state", {
          hospital: summarizeHospital(profile, state),
          departments: clone(state.departments),
          bedInventory: clone(state.bedMetrics),
          workforce: clone(state.staffMetrics),
          latestMetrics: clone(state.latestMetrics),
          events: state.events.slice(-200),
          stateVersion: state.stateVersion
        });
      }
      if (resource === "beds") return response("synthetic-hospital-network-beds", state.beds);
      if (resource === "patients") return response("synthetic-hospital-network-patients", state.patients);
      if (resource === "staff") {
        return response("synthetic-hospital-network-staff-summary", {
          ...clone(state.staffMetrics),
          sample: clone(state.workforce.slice(0, 100)),
          sampleLimit: 100,
          note: "El total y la distribución cubren la plantilla sintética completa; la lista es una muestra para evitar respuestas excesivas."
        });
      }
      if (resource === "departments") return response("synthetic-hospital-network-departments", state.departments);
      if (resource === "events") return response("synthetic-hospital-network-events", state.events.slice(-500));
    }

    if (pathname.startsWith(PREFIX + "/")) {
      throw domainError("Endpoint de red hospitalaria no encontrado.", 404, "NOT_FOUND");
    }
    return null;
  }

  resetState();

  return {
    handle,
    getOverview: overview,
    getHospitals: hospitalSummaries
  };
}
