const HORIZON_MINUTES = 480;
const INPATIENT_DEPARTMENTS = ["IM", "CARD", "NEURO", "MAT", "PED", "NEO", "ONCO", "REHAB"];

export const HOSPITAL_SCENARIOS = [
  {
    id: "baseline",
    label: "Operación base",
    description: "Demanda y recursos de referencia para un turno simulado de ocho horas.",
    parameters: { arrivalsPerHour: 5.2, clinicians: 9, meanConsultMinutes: 42, admissionProbability: 0.18, availableBeds: 124, meanDiagnosticMinutes: 48 }
  },
  {
    id: "ed-surge",
    label: "Sobrecarga de urgencias",
    description: "Aumenta la llegada de pacientes manteniendo la plantilla y capacidad diagnóstica.",
    parameters: { arrivalsPerHour: 9.2, clinicians: 9, meanConsultMinutes: 42, admissionProbability: 0.22, availableBeds: 124, meanDiagnosticMinutes: 48 }
  },
  {
    id: "staff-shortage",
    label: "Reducción de personal",
    description: "Reduce el número de profesionales disponibles para atender la demanda.",
    parameters: { arrivalsPerHour: 5.2, clinicians: 5, meanConsultMinutes: 42, admissionProbability: 0.18, availableBeds: 124, meanDiagnosticMinutes: 48 }
  },
  {
    id: "bed-saturation",
    label: "Saturación de camas",
    description: "Mantiene la demanda, pero reduce las camas disponibles para nuevos ingresos.",
    parameters: { arrivalsPerHour: 6.0, clinicians: 9, meanConsultMinutes: 42, admissionProbability: 0.22, availableBeds: 10, meanDiagnosticMinutes: 48 }
  },
  {
    id: "diagnostics-delay",
    label: "Retraso diagnóstico",
    description: "Incrementa el tiempo de respuesta de laboratorio e imagenología.",
    parameters: { arrivalsPerHour: 6.0, clinicians: 9, meanConsultMinutes: 42, admissionProbability: 0.18, availableBeds: 124, meanDiagnosticMinutes: 180 }
  }
];

function randomFromSeed(seed) {
  let state = Number(seed) >>> 0;
  return function random() {
    state = (state + 0x6D2B79F5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function exponential(random, mean) {
  return -Math.log(Math.max(1e-12, 1 - random())) * mean;
}

function average(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function quantile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1)];
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function clockAt(minute) {
  const hours = Math.floor(minute / 60);
  const minutes = Math.floor(minute % 60);
  return String(hours).padStart(2, "0") + ":" + String(minutes).padStart(2, "0");
}

function simulateReplication(scenario, seed, replication) {
  const random = randomFromSeed(seed);
  const parameters = scenario.parameters;
  const serverAvailability = Array(parameters.clinicians).fill(0);
  const waitTimes = [];
  const diagnosticTimes = [];
  const events = [];
  let arrivals = 0;
  let completed = 0;
  let admissions = 0;
  let busyMinutes = 0;
  let time = exponential(random, 60 / parameters.arrivalsPerHour);
  let patientSequence = 0;

  while (time < HORIZON_MINUTES) {
    patientSequence += 1;
    arrivals += 1;
    const patientId = "SIM-" + String(replication + 1).padStart(2, "0") + "-" + String(patientSequence).padStart(3, "0");
    let serverIndex = 0;
    for (let index = 1; index < serverAvailability.length; index += 1) {
      if (serverAvailability[index] < serverAvailability[serverIndex]) serverIndex = index;
    }

    const serviceStart = Math.max(time, serverAvailability[serverIndex]);
    const wait = serviceStart - time;
    const serviceDuration = Math.max(5, exponential(random, parameters.meanConsultMinutes));
    const serviceEnd = serviceStart + serviceDuration;
    serverAvailability[serverIndex] = serviceEnd;
    waitTimes.push(wait);
    busyMinutes += Math.max(0, Math.min(serviceEnd, HORIZON_MINUTES) - serviceStart);
    if (serviceEnd <= HORIZON_MINUTES) completed += 1;

    const hasDiagnostics = random() < 0.58;
    let diagnosticDelay = 0;
    if (hasDiagnostics) {
      diagnosticDelay = exponential(random, parameters.meanDiagnosticMinutes);
      diagnosticTimes.push(diagnosticDelay);
    }

    const admissionRequested = random() < parameters.admissionProbability;
    if (admissionRequested) admissions += 1;

    const addEvent = (eventMinute, type, label, extra = {}) => {
      if (eventMinute > HORIZON_MINUTES) return;
      events.push({
        eventId: patientId + ":" + type,
        sequence: events.length,
        minute: round(eventMinute),
        time: clockAt(eventMinute),
        patientId,
        type,
        label,
        ...extra
      });
    };

    addEvent(time, "arrival", "Llegada a urgencias");
    addEvent(Math.max(serviceStart, time), "assessment_started", "Inicio de valoración");
    addEvent(serviceEnd, "assessment_completed", "Fin de valoración operativa");

    if (hasDiagnostics) {
      addEvent(serviceEnd, "diagnostic_requested", "Solicitud de diagnóstico sintético");
      addEvent(
        serviceEnd + diagnosticDelay,
        "diagnostic_completed",
        diagnosticDelay > 90 ? "Resultado diagnóstico con retraso simulado" : "Resultado diagnóstico disponible",
        { delayed: diagnosticDelay > 90 }
      );
    }

    if (admissionRequested) {
      const targetDepartmentId = INPATIENT_DEPARTMENTS[Math.floor(random() * INPATIENT_DEPARTMENTS.length)];
      const plannedLosMinutes = 90 + Math.floor(random() * 240);
      const admissionMinute = hasDiagnostics
        ? serviceEnd + diagnosticDelay + 0.01
        : serviceEnd + 0.01;
      addEvent(admissionMinute, "admission_requested", "Solicitud de ingreso hospitalario", {
        targetDepartmentId,
        plannedLosMinutes
      });
    }

    time += exponential(random, 60 / parameters.arrivalsPerHour);
  }

  const boarding = Math.max(0, admissions - parameters.availableBeds);
  return {
    arrivals,
    completed,
    averageWaitMinutes: round(average(waitTimes)),
    waitP90Minutes: round(quantile(waitTimes, 0.9)),
    waitsOver60Minutes: waitTimes.filter(value => value > 60).length,
    admissions,
    boardingPatients: boarding,
    delayedDiagnostics: diagnosticTimes.filter(value => value > 90).length,
    clinicianUtilizationPct: round(Math.min(100, busyMinutes / (parameters.clinicians * HORIZON_MINUTES) * 100)),
    diagnosticOrders: diagnosticTimes.length,
    events: events.sort((a, b) => a.minute - b.minute || a.sequence - b.sequence),
    waitTimes
  };
}

export function runScenarioSimulation({ scenarioId, seed = 20261218, replications = 30 } = {}) {
  const scenario = HOSPITAL_SCENARIOS.find(item => item.id === scenarioId);
  if (!scenario) throw Object.assign(new Error("Escenario sintético desconocido"), { status: 400, code: "UNKNOWN_SCENARIO" });
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 4294967295) {
    throw Object.assign(new Error("La semilla debe ser un entero entre 0 y 4294967295"), { status: 400, code: "INVALID_SEED" });
  }
  if (!Number.isInteger(replications) || replications < 1 || replications > 100) {
    throw Object.assign(new Error("Las réplicas deben estar entre 1 y 100"), { status: 400, code: "INVALID_REPLICATIONS" });
  }

  const results = [];
  for (let index = 0; index < replications; index += 1) {
    const replicationSeed = (seed + Math.imul(index, 2654435761)) >>> 0;
    results.push(simulateReplication(scenario, replicationSeed, index));
  }

  const metrics = {
    arrivalsMean: round(average(results.map(item => item.arrivals))),
    completedMean: round(average(results.map(item => item.completed))),
    averageWaitMinutesMean: round(average(results.map(item => item.averageWaitMinutes))),
    waitP90MinutesMean: round(average(results.map(item => item.waitP90Minutes))),
    waitsOver60MinutesMean: round(average(results.map(item => item.waitsOver60Minutes))),
    admissionsMean: round(average(results.map(item => item.admissions))),
    boardingPatientsMean: round(average(results.map(item => item.boardingPatients))),
    delayedDiagnosticsMean: round(average(results.map(item => item.delayedDiagnostics))),
    clinicianUtilizationPctMean: round(average(results.map(item => item.clinicianUtilizationPct))),
    diagnosticOrdersMean: round(average(results.map(item => item.diagnosticOrders)))
  };

  return {
    scenarioId,
    scenarioName: scenario.label,
    description: scenario.description,
    seed,
    replications,
    horizonMinutes: HORIZON_MINUTES,
    parameters: { ...scenario.parameters },
    metrics,
    events: results[0].events,
    replicationSummary: results.map((item, index) => ({
      replication: index + 1,
      arrivals: item.arrivals,
      averageWaitMinutes: item.averageWaitMinutes,
      boardingPatients: item.boardingPatients,
      clinicianUtilizationPct: item.clinicianUtilizationPct
    })),
    evidence: {
      classification: "SYNTHETIC_ONLY",
      calibration: "NOT_CALIBRATED",
      clinicalUse: false,
      interpretation: "Exploración de comportamiento operativo bajo parámetros hipotéticos; no son mediciones hospitalarias."
    }
  };
}

export function compareScenarios({ seed = 20261218, replications = 20 } = {}) {
  const results = HOSPITAL_SCENARIOS.map(scenario => runScenarioSimulation({
    scenarioId: scenario.id,
    seed,
    replications
  }));
  return {
    seed,
    replications,
    scenarios: results.map(result => ({
      scenarioId: result.scenarioId,
      scenarioName: result.scenarioName,
      metrics: result.metrics
    })),
    evidence: {
      classification: "SYNTHETIC_ONLY",
      calibration: "NOT_CALIBRATED",
      clinicalUse: false
    }
  };
}
