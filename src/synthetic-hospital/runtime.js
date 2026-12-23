import { HOSPITAL_MODEL } from "./catalog.js";
import { assertBedPatientConservation } from "./invariants.js";

const clone = value => structuredClone(value);
const INPATIENT_DEPARTMENTS = new Set(["IM", "CARD", "NEURO", "MAT", "PED", "NEO", "ONCO", "REHAB"]);
const EVENT_PRIORITY = {
  arrival: 0,
  assessment_started: 10,
  assessment_completed: 20,
  diagnostic_requested: 30,
  diagnostic_completed: 40,
  admission_requested: 50,
  discharge_completed: 60,
  bed_cleaning_completed: 70
};
const TASK_TRANSITIONS = {
  open: new Set(["in_progress", "blocked", "cancelled"]),
  in_progress: new Set(["completed", "blocked", "waiting", "cancelled", "open"]),
  waiting: new Set(["in_progress", "blocked", "cancelled"]),
  blocked: new Set(["open", "in_progress", "cancelled"]),
  waiting_review: new Set(["completed", "in_progress", "blocked", "cancelled"]),
  completed: new Set(),
  cancelled: new Set()
};

function makeStaff(idPrefix, group, count, departmentId) {
  return Array.from({ length: count }, (_, index) => ({
    id: idPrefix + "-" + String(index + 1).padStart(3, "0"),
    group,
    departmentId,
    status: "available",
    activeTaskId: null,
    activeSinceMinute: null,
    assignments: 0,
    workloadMinutes: 0,
    synthetic: true
  }));
}

function statusCounts(items, field = "status") {
  return items.reduce((counts, item) => {
    const key = item[field] || "unknown";
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function domainError(message, status = 409, code = "STATE_CONFLICT") {
  return Object.assign(new Error(message), { status, code });
}

function normalizeEvent(event, fallbackSequence) {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw domainError("El evento debe ser un objeto.", 400, "INVALID_EVENT");
  }
  if (!Number.isFinite(event.minute) || event.minute < 0) {
    throw domainError("El minuto del evento no es válido.", 400, "INVALID_EVENT_TIME");
  }
  if (typeof event.type !== "string" || !event.type) {
    throw domainError("El tipo del evento es obligatorio.", 400, "INVALID_EVENT_TYPE");
  }
  const patientId = event.patientId || null;
  return {
    ...clone(event),
    eventId: event.eventId || (String(patientId || "SYSTEM") + ":" + event.type + ":" + String(event.minute)),
    sequence: Number.isInteger(event.sequence) ? event.sequence : fallbackSequence
  };
}

export function createSyntheticHospitalRuntime({
  dataset,
  scenarioId = "initial",
  seed = dataset?.seed ?? 20261218,
  parameters = {},
  horizonMinutes = 480
} = {}) {
  if (!dataset || !Array.isArray(dataset.patients) || !Array.isArray(dataset.beds)) {
    throw new TypeError("A synthetic hospital dataset with patients and beds is required.");
  }

  const patients = new Map(dataset.patients.map(item => [item.id, clone(item)]));
  const beds = new Map(dataset.beds.map(item => [item.id, clone(item)]));
  const tasks = new Map();
  const eventLog = [];
  const processedEventIds = new Set();
  const commandResults = new Map();
  const floorDepartments = new Map();
  const floorById = new Map();
  const departmentById = new Map(HOSPITAL_MODEL.departments.map(item => [item.id, item]));
  let taskSequence = 0;
  let version = 0;
  let eventSequence = 0;
  let clockMinute = 0;
  let admissionCount = 0;

  for (const building of HOSPITAL_MODEL.buildings) {
    for (const floor of building.floors) {
      floorById.set(floor.id, floor);
      floorDepartments.set(floor.id, new Set(floor.departments));
    }
  }

  const staff = [
    ...makeStaff("SYN-ED-DOC", "ED_PHYSICIAN", Math.max(1, parameters.clinicians || 9), "ED"),
    ...makeStaff("SYN-ED-NURSE", "TRIAGE_NURSE", 4, "ED"),
    ...makeStaff("SYN-LAB-TECH", "LAB_TECHNICIAN", 8, "LAB"),
    ...makeStaff("SYN-BED-COORD", "BED_COORDINATOR", 4, "ED"),
    ...makeStaff("SYN-WARD-NURSE", "WARD_NURSE", 12, "IM")
  ];
  const staffById = new Map(staff.map(item => [item.id, item]));

  const counters = {
    arrivals: 0,
    consultationsCompleted: 0,
    diagnosticOrders: 0,
    diagnosticsCompleted: 0,
    admissionRequests: 0,
    admissionsAccepted: 0,
    boardingPatients: 0,
    discharges: 0,
    bedsCleaned: 0,
    resourceConflicts: 0,
    commandsAccepted: 0
  };

  function appendEvent(type, minute, data = {}, source = "projection", eventId = null) {
    version += 1;
    eventSequence += 1;
    const record = {
      sequence: eventSequence,
      eventId: eventId || "RUNTIME-" + String(eventSequence).padStart(6, "0"),
      type,
      minute: round(minute),
      source,
      stateVersion: version,
      data: clone(data),
      classification: "SYNTHETIC_ONLY"
    };
    eventLog.push(record);
    if (eventLog.length > 5000) eventLog.shift();
    return record;
  }

  function addTask({
    taskType,
    title,
    patientId,
    departmentId,
    ownerRole,
    status = "open",
    createdAtMinute = clockMinute,
    assignedStaffId = null,
    blocker = null,
    notes = null
  }) {
    taskSequence += 1;
    const task = {
      id: "SYN-TASK-" + String(taskSequence).padStart(6, "0"),
      taskType,
      title,
      patientId: patientId || null,
      departmentId: departmentId || null,
      ownerRole,
      status,
      assignedStaffId,
      blocker,
      notes,
      createdAtMinute: round(createdAtMinute),
      updatedAtMinute: round(createdAtMinute),
      synthetic: true
    };
    tasks.set(task.id, task);
    if (patientId && patients.has(patientId)) {
      const patient = patients.get(patientId);
      patient.taskIds = patient.taskIds || [];
      patient.taskIds.push(task.id);
    }
    return task;
  }

  function taskForPatient(patientId, taskType) {
    return [...tasks.values()].find(item =>
      item.patientId === patientId &&
      item.taskType === taskType &&
      item.status !== "completed" &&
      item.status !== "cancelled"
    ) || null;
  }

  function assignStaff(group, task, minute) {
    const selected = staff.find(item => item.group === group && item.status === "available");
    if (!selected) {
      counters.resourceConflicts += 1;
      if (task) {
        task.status = "waiting";
        task.blocker = "STAFF_CAPACITY";
        task.notes = "No hay recurso sintético disponible en el grupo " + group + ".";
        task.updatedAtMinute = round(minute);
      }
      return null;
    }
    selected.status = "busy";
    selected.activeTaskId = task?.id || null;
    selected.activeSinceMinute = minute;
    selected.assignments += 1;
    if (task) {
      task.assignedStaffId = selected.id;
      task.status = "in_progress";
      task.blocker = null;
      task.updatedAtMinute = round(minute);
    }
    return selected;
  }

  function releaseStaff(staffId, minute) {
    const member = staffById.get(staffId);
    if (!member || member.status !== "busy") return false;
    const started = Number(member.activeSinceMinute ?? minute);
    member.workloadMinutes = round(member.workloadMinutes + Math.max(0, minute - started));
    member.status = "available";
    member.activeTaskId = null;
    member.activeSinceMinute = null;
    return true;
  }

  function departmentHasBed(floorId, departmentId) {
    return floorDepartments.get(floorId)?.has(departmentId) || false;
  }

  function findAvailableBed(departmentId) {
    const candidates = [...beds.values()]
      .filter(bed =>
        bed.status === "available" &&
        departmentHasBed(bed.floorId, departmentId)
      )
      .sort((left, right) => left.id.localeCompare(right.id));
    return candidates[0] || null;
  }

  function assignBed(patient, bed, departmentId, minute, source) {
    if (!patient || !bed) throw domainError("Paciente o cama no encontrado.", 404, "RESOURCE_NOT_FOUND");
    if (bed.status !== "available") throw domainError("La cama no está disponible.", 409, "BED_NOT_AVAILABLE");
    if (!departmentById.has(departmentId) || !INPATIENT_DEPARTMENTS.has(departmentId)) {
      throw domainError("El destino no es un servicio de hospitalización permitido en el modelo.", 400, "INVALID_DESTINATION");
    }
    if (!departmentHasBed(bed.floorId, departmentId)) {
      throw domainError("La cama no pertenece al servicio de destino.", 409, "BED_DEPARTMENT_MISMATCH");
    }
    if (patient.bedId) throw domainError("El paciente ya tiene una cama asignada.", 409, "PATIENT_ALREADY_BEDDED");

    bed.status = "occupied";
    bed.patientId = patient.id;
    patient.bedId = bed.id;
    patient.departmentId = departmentId;
    patient.status = "admitted";
    patient.admittedAtMinute = round(minute);
    patient.updatedAtMinute = round(minute);
    counters.admissionsAccepted += 1;
    if (patient.statusBeforeBoarding === "boarding") {
      counters.boardingPatients = Math.max(0, counters.boardingPatients - 1);
    }

    const placementTask = taskForPatient(patient.id, "bed_placement");
    if (placementTask) {
      placementTask.status = "completed";
      placementTask.blocker = null;
      placementTask.updatedAtMinute = round(minute);
      placementTask.notes = "Cama " + bed.id + " asignada en el modelo sintético.";
    }
    const nurseTask = addTask({
      taskType: "inpatient_handoff",
      title: "Recepción de paciente en hospitalización",
      patientId: patient.id,
      departmentId,
      ownerRole: "nursing",
      status: "open",
      createdAtMinute: minute
    });
    const nurse = assignStaff("WARD_NURSE", nurseTask, minute);
    if (!nurse) nurseTask.blocker = "WARD_NURSING_CAPACITY";

    appendEvent("bed.assigned", minute, {
      patientId: patient.id,
      bedId: bed.id,
      departmentId,
      taskId: placementTask?.id || null,
      source
    }, source);
    return { bed, nurseTask, nurse };
  }

  function dischargePatient(patient, minute, source = "simulation") {
    if (!patient || patient.status !== "admitted" || !patient.bedId) {
      throw domainError("Solo se puede egresar un paciente sintético hospitalizado con cama activa.", 409, "PATIENT_NOT_ADMITTED");
    }
    const bed = beds.get(patient.bedId);
    if (!bed || bed.status !== "occupied" || bed.patientId !== patient.id) {
      throw domainError("La relación paciente-cama no es consistente.", 409, "BED_ASSIGNMENT_INCONSISTENT");
    }

    const nurseTask = taskForPatient(patient.id, "inpatient_handoff");
    if (nurseTask) {
      nurseTask.status = "completed";
      nurseTask.updatedAtMinute = round(minute);
      releaseStaff(nurseTask.assignedStaffId, minute);
    }

    patient.status = "discharged";
    patient.dischargedAtMinute = round(minute);
    patient.updatedAtMinute = round(minute);
    patient.bedId = null;
    bed.status = "cleaning";
    bed.patientId = null;
    counters.discharges += 1;

    const cleaningTask = addTask({
      taskType: "bed_cleaning",
      title: "Limpieza y liberación de cama " + bed.id,
      patientId: patient.id,
      departmentId: patient.departmentId,
      ownerRole: "bed_management",
      status: "in_progress",
      createdAtMinute: minute
    });
    appendEvent("patient.discharged", minute, {
      patientId: patient.id,
      bedId: bed.id,
      taskId: cleaningTask.id
    }, source);

    return {
      cleaningTask,
      bed,
      cleanupEvent: {
        eventId: "BED-CLEAN-" + bed.id + "-" + String(Math.round(minute * 100)),
        sequence: eventSequence + 1,
        minute: minute + 30,
        patientId: patient.id,
        type: "bed_cleaning_completed",
        bedId: bed.id,
        taskId: cleaningTask.id,
        source
      }
    };
  }

  function applySimulationEvent(event, pending) {
    const id = event.eventId;
    if (processedEventIds.has(id)) return { duplicate: true, eventId: id };
    clockMinute = Math.max(clockMinute, event.minute);
    const patientId = event.patientId || null;
    let patient = patientId ? patients.get(patientId) : null;

    switch (event.type) {
      case "arrival": {
        if (patient) throw domainError("El identificador de paciente simulado ya existe.", 409, "DUPLICATE_PATIENT");
        patient = {
          id: patientId,
          encounterId: "SYN-ENC-" + patientId,
          departmentId: "ED",
          status: "waiting",
          arrivalOffsetMinutes: round(event.minute),
          bedId: null,
          synthetic: true,
          taskIds: [],
          source: "scenario:" + scenarioId
        };
        patients.set(patientId, patient);
        const task = addTask({
          taskType: "initial_assessment",
          title: "Valoración inicial de urgencias",
          patientId,
          departmentId: "ED",
          ownerRole: "medical",
          status: "open",
          createdAtMinute: event.minute
        });
        counters.arrivals += 1;
        appendEvent("patient.arrived", event.minute, { patientId, taskId: task.id }, "simulation", id);
        break;
      }
      case "assessment_started": {
        if (!patient) throw domainError("La valoración no puede iniciar sin llegada previa.", 409, "PATIENT_NOT_FOUND");
        const task = taskForPatient(patientId, "initial_assessment");
        const physician = assignStaff("ED_PHYSICIAN", task, event.minute);
        patient.status = "assessment";
        patient.assessmentStartedAtMinute = round(event.minute);
        patient.assignedPhysicianId = physician?.id || null;
        appendEvent("assessment.started", event.minute, {
          patientId,
          taskId: task?.id || null,
          staffId: physician?.id || null
        }, "simulation", id);
        break;
      }
      case "assessment_completed": {
        if (!patient) throw domainError("La valoración no tiene un paciente de referencia.", 409, "PATIENT_NOT_FOUND");
        const task = taskForPatient(patientId, "initial_assessment");
        if (task) {
          task.status = "completed";
          task.updatedAtMinute = round(event.minute);
          task.notes = "Valoración operativa simulada finalizada.";
        }
        releaseStaff(patient.assignedPhysicianId, event.minute);
        patient.assignedPhysicianId = null;
        patient.status = "post_assessment";
        patient.assessmentCompletedAtMinute = round(event.minute);
        counters.consultationsCompleted += 1;
        appendEvent("assessment.completed", event.minute, { patientId, taskId: task?.id || null }, "simulation", id);
        break;
      }
      case "diagnostic_requested": {
        if (!patient) throw domainError("La solicitud diagnóstica no tiene paciente.", 409, "PATIENT_NOT_FOUND");
        const task = addTask({
          taskType: "diagnostic_result",
          title: "Procesar resultado diagnóstico sintético",
          patientId,
          departmentId: "LAB",
          ownerRole: "diagnostics",
          status: "in_progress",
          createdAtMinute: event.minute
        });
        const technician = assignStaff("LAB_TECHNICIAN", task, event.minute);
        patient.status = "diagnostics";
        patient.diagnosticTaskId = task.id;
        patient.assignedDiagnosticStaffId = technician?.id || null;
        counters.diagnosticOrders += 1;
        appendEvent("diagnostic.ordered", event.minute, {
          patientId,
          taskId: task.id,
          staffId: technician?.id || null
        }, "simulation", id);
        break;
      }
      case "diagnostic_completed": {
        if (!patient) throw domainError("El resultado diagnóstico no tiene paciente.", 409, "PATIENT_NOT_FOUND");
        const task = patient.diagnosticTaskId ? tasks.get(patient.diagnosticTaskId) : null;
        if (task) {
          task.status = "completed";
          task.updatedAtMinute = round(event.minute);
          task.notes = event.delayed ? "Resultado con retraso en el escenario sintético." : "Resultado disponible en el escenario sintético.";
        }
        releaseStaff(patient.assignedDiagnosticStaffId, event.minute);
        patient.assignedDiagnosticStaffId = null;
        patient.status = "post_diagnostics";
        patient.diagnosticsCompletedAtMinute = round(event.minute);
        counters.diagnosticsCompleted += 1;
        appendEvent("diagnostic.completed", event.minute, {
          patientId,
          taskId: task?.id || null,
          delayed: Boolean(event.delayed)
        }, "simulation", id);
        break;
      }
      case "admission_requested": {
        if (!patient) throw domainError("La solicitud de ingreso no tiene paciente.", 409, "PATIENT_NOT_FOUND");
        counters.admissionRequests += 1;
        const departmentId = event.targetDepartmentId || "IM";
        const placementTask = addTask({
          taskType: "bed_placement",
          title: "Asignar cama para ingreso hospitalario",
          patientId,
          departmentId,
          ownerRole: "bed_management",
          status: "open",
          createdAtMinute: event.minute
        });
        const bed = findAvailableBed(departmentId);
        if (admissionCount >= (parameters.availableBeds ?? 124) || !bed) {
          patient.statusBeforeBoarding = "boarding";
          patient.status = "boarding";
          patient.boardingSinceMinute = round(event.minute);
          patient.targetDepartmentId = departmentId;
          placementTask.status = "blocked";
          placementTask.blocker = admissionCount >= (parameters.availableBeds ?? 124)
            ? "SCENARIO_ADMISSION_CAPACITY"
            : "NO_AVAILABLE_BED_IN_TARGET_DEPARTMENT";
          placementTask.notes = "El paciente permanece en espera de una cama compatible.";
          counters.boardingPatients += 1;
          appendEvent("patient.boarding", event.minute, {
            patientId,
            departmentId,
            taskId: placementTask.id,
            blocker: placementTask.blocker
          }, "simulation", id);
          break;
        }

        admissionCount += 1;
        assignBed(patient, bed, departmentId, event.minute, "simulation");
        if (Number.isFinite(event.plannedLosMinutes) && event.plannedLosMinutes > 0) {
          pending.push({
            eventId: "DISCHARGE-" + patientId,
            sequence: event.sequence + 0.1,
            minute: event.minute + event.plannedLosMinutes,
            patientId,
            type: "discharge_completed",
            source: "projection"
          });
        }
        break;
      }
      case "discharge_completed": {
        if (!patient) throw domainError("El egreso no tiene paciente.", 409, "PATIENT_NOT_FOUND");
        const outcome = dischargePatient(patient, event.minute, event.source || "projection");
        if (outcome.cleanupEvent.minute <= horizonMinutes) pending.push(outcome.cleanupEvent);
        break;
      }
      case "bed_cleaning_completed": {
        const bed = beds.get(event.bedId);
        if (!bed || bed.status !== "cleaning") {
          appendEvent("bed.cleaning_rejected", event.minute, { bedId: event.bedId }, "projection", id);
          break;
        }
        bed.status = "available";
        bed.patientId = null;
        const task = event.taskId ? tasks.get(event.taskId) : null;
        if (task) {
          task.status = "completed";
          task.updatedAtMinute = round(event.minute);
        }
        counters.bedsCleaned += 1;
        appendEvent("bed.available", event.minute, { bedId: bed.id, taskId: task?.id || null }, "projection", id);
        break;
      }
      default:
        appendEvent("event.ignored", event.minute, { eventType: event.type, patientId }, "simulation", id);
        break;
    }
    processedEventIds.add(id);
    return { duplicate: false, eventId: id, stateVersion: version };
  }

  function replay(events = []) {
    if (!Array.isArray(events)) throw domainError("events debe ser un arreglo.", 400, "INVALID_EVENTS");
    const pending = events.map((item, index) => normalizeEvent(item, index));
    let processed = 0;
    while (pending.length) {
      pending.sort((left, right) =>
        left.minute - right.minute ||
        (EVENT_PRIORITY[left.type] ?? 100) - (EVENT_PRIORITY[right.type] ?? 100) ||
        left.sequence - right.sequence
      );
      const event = pending.shift();
      if (event.minute > horizonMinutes) continue;
      const outcome = applySimulationEvent(event, pending);
      if (!outcome.duplicate) processed += 1;
    }
    clockMinute = horizonMinutes;
    return {
      processedEvents: processed,
      totalEvents: eventLog.length,
      stateVersion: version,
      snapshot: getSnapshot()
    };
  }

  function updateTask(command) {
    const task = tasks.get(command.taskId);
    if (!task) throw domainError("La tarea sintética no existe.", 404, "TASK_NOT_FOUND");
    if (!TASK_TRANSITIONS[task.status]?.has(command.status)) {
      throw domainError("Transición de tarea no permitida: " + task.status + " → " + command.status, 409, "INVALID_TASK_TRANSITION");
    }
    task.status = command.status;
    task.notes = command.note || task.notes;
    task.updatedAtMinute = clockMinute;
    task.blocker = command.status === "blocked" ? (command.blocker || "MANUAL_BLOCK") : null;
    appendEvent("task.updated", clockMinute, {
      taskId: task.id,
      patientId: task.patientId,
      status: task.status,
      actorRole: command.actorRole
    }, "command", command.commandId);
    return clone(task);
  }

  function applyCommand(command) {
    if (!command || typeof command !== "object" || Array.isArray(command)) {
      throw domainError("El comando debe ser un objeto.", 400, "INVALID_COMMAND");
    }
    if (typeof command.commandId !== "string" || command.commandId.length < 8 || command.commandId.length > 120) {
      throw domainError("commandId debe contener entre 8 y 120 caracteres.", 400, "INVALID_COMMAND_ID");
    }
    if (!Number.isInteger(command.expectedVersion) || command.expectedVersion < 0) {
      throw domainError("expectedVersion debe ser un entero no negativo.", 400, "INVALID_EXPECTED_VERSION");
    }
    if (commandResults.has(command.commandId)) {
      return { ...clone(commandResults.get(command.commandId)), duplicate: true };
    }
    if (command.expectedVersion !== version) {
      throw domainError("El estado cambió. Actualiza la vista antes de reintentar.", 409, "VERSION_CONFLICT");
    }

    let result;
    switch (command.type) {
      case "bed.assign": {
        const patient = patients.get(command.patientId);
        const bed = beds.get(command.bedId);
        if (!patient) throw domainError("Paciente sintético no encontrado.", 404, "PATIENT_NOT_FOUND");
        if (patient.status !== "boarding") throw domainError("Solo se permite asignar cama a un paciente en boarding.", 409, "PATIENT_NOT_BOARDING");
        if (!bed) throw domainError("Cama sintética no encontrada.", 404, "BED_NOT_FOUND");
        result = assignBed(patient, bed, command.departmentId, clockMinute, "command");
        appendEvent("command.bed_assigned", clockMinute, {
          commandId: command.commandId,
          patientId: patient.id,
          bedId: bed.id,
          departmentId: command.departmentId,
          actorRole: command.actorRole
        }, "command", command.commandId);
        break;
      }
      case "patient.discharge": {
        const patient = patients.get(command.patientId);
        if (!patient) throw domainError("Paciente sintético no encontrado.", 404, "PATIENT_NOT_FOUND");
        const outcome = dischargePatient(patient, clockMinute, "command");
        if (outcome.cleanupEvent.minute <= horizonMinutes) {
          const cleanup = normalizeEvent(outcome.cleanupEvent, eventSequence + 1);
          const pending = [cleanup];
          applySimulationEvent(pending[0], []);
        }
        result = { patient: clone(patient), bed: clone(outcome.bed), cleaningTask: clone(outcome.cleaningTask) };
        appendEvent("command.patient_discharged", clockMinute, {
          commandId: command.commandId,
          patientId: patient.id,
          bedId: outcome.bed.id,
          actorRole: command.actorRole
        }, "command", command.commandId + ":audit");
        break;
      }
      case "task.update":
        result = updateTask(command);
        break;
      case "staff.setAvailability": {
        const member = staffById.get(command.staffId);
        if (!member) throw domainError("Recurso de personal no encontrado.", 404, "STAFF_NOT_FOUND");
        if (typeof command.isAvailable !== "boolean") {
          throw domainError("isAvailable debe ser booleano.", 400, "INVALID_AVAILABILITY");
        }
        if (member.activeTaskId) {
          throw domainError("No se puede modificar la disponibilidad de un recurso con una tarea activa.", 409, "STAFF_HAS_ACTIVE_TASK");
        }
        member.status = command.isAvailable ? "available" : "off_duty";
        appendEvent("staff.availability_changed", clockMinute, {
          staffId: member.id,
          isAvailable: command.isAvailable,
          actorRole: command.actorRole
        }, "command", command.commandId);
        result = clone(member);
        break;
      }
      default:
        throw domainError("Tipo de comando no reconocido.", 400, "UNKNOWN_COMMAND");
    }

    counters.commandsAccepted += 1;
    const response = {
      commandId: command.commandId,
      commandType: command.type,
      result: clone(result),
      stateVersion: version
    };
    commandResults.set(command.commandId, clone(response));
    return response;
  }

  function getBedCounts() {
    const counts = {
      total: beds.size,
      occupied: 0,
      available: 0,
      reserved: 0,
      cleaning: 0,
      maintenance: 0
    };
    for (const bed of beds.values()) {
      counts[bed.status] = (counts[bed.status] || 0) + 1;
    }
    return {
      ...counts,
      occupancyPct: counts.total ? round(counts.occupied / counts.total * 100) : 0
    };
  }

  function getSnapshot() {
    assertBedPatientConservation({ patients: [...patients.values()], beds: [...beds.values()] });
    const patientList = [...patients.values()];
    const bedList = [...beds.values()];
    const taskList = [...tasks.values()];
    const staffList = [...staff];
    const patientsByDepartment = {};
    for (const patient of patientList) {
      const key = patient.departmentId || "UNASSIGNED";
      patientsByDepartment[key] = (patientsByDepartment[key] || 0) + 1;
    }
    const bedsByDepartment = {};
    for (const bed of bedList) {
      if (bed.status !== "occupied" || !bed.patientId) continue;
      const patient = patients.get(bed.patientId);
      const key = patient?.departmentId || "UNASSIGNED";
      bedsByDepartment[key] = (bedsByDepartment[key] || 0) + 1;
    }
    const busyStaff = staffList.filter(item => item.status === "busy").length;
    return {
      stateVersion: version,
      scenarioId,
      seed,
      clockMinute: round(clockMinute),
      horizonMinutes,
      counters: clone(counters),
      bedMetrics: getBedCounts(),
      patientStatuses: statusCounts(patientList),
      patientsByDepartment,
      bedsByDepartment,
      taskStatuses: statusCounts(taskList),
      staff: {
        total: staffList.length,
        available: staffList.filter(item => item.status === "available").length,
        busy: busyStaff,
        offDuty: staffList.filter(item => item.status === "off_duty").length,
        byGroup: staffList.reduce((groups, member) => {
          groups[member.group] = groups[member.group] || { total: 0, available: 0, busy: 0, assignments: 0, workloadMinutes: 0 };
          groups[member.group].total += 1;
          if (member.status === "available") groups[member.group].available += 1;
          if (member.status === "busy") groups[member.group].busy += 1;
          groups[member.group].assignments += member.assignments;
          groups[member.group].workloadMinutes = round(groups[member.group].workloadMinutes + member.workloadMinutes);
          return groups;
        }, {})
      },
      totals: {
        patients: patientList.length,
        beds: bedList.length,
        tasks: taskList.length,
        events: eventLog.length,
        departments: HOSPITAL_MODEL.departments.length
      },
      admissionCapacityLimit: parameters.availableBeds ?? null,
      admissionsAcceptedInScenario: admissionCount,
      evidence: {
        classification: "SYNTHETIC_ONLY",
        persistence: "IN_MEMORY",
        calibration: "NOT_CALIBRATED",
        clinicalUse: false,
        externalWrites: false
      }
    };
  }

  for (const patient of patients.values()) {
    if (patient.status === "discharged") continue;
    const taskType = patient.status === "admitted"
      ? "inpatient_handoff"
      : patient.status === "diagnostics"
        ? "diagnostic_result"
        : patient.status === "discharge_planning"
          ? "discharge_planning"
          : "initial_assessment";
    addTask({
      taskType,
      title: taskType === "inpatient_handoff"
        ? "Continuidad de atención en hospitalización"
        : taskType === "diagnostic_result"
          ? "Seguimiento de resultado diagnóstico"
          : taskType === "discharge_planning"
            ? "Preparación administrativa de egreso"
            : "Revisión inicial del episodio sintético",
      patientId: patient.id,
      departmentId: patient.departmentId,
      ownerRole: taskType === "diagnostic_result" ? "diagnostics" : taskType === "inpatient_handoff" ? "nursing" : "medical",
      status: "open",
      createdAtMinute: patient.arrivalOffsetMinutes || 0
    });
  }

  return {
    replay,
    applyCommand,
    getSnapshot,
    getPatients: () => clone([...patients.values()]),
    getBeds: filters => {
      const values = [...beds.values()];
      return clone(values.filter(item =>
        (!filters?.status || item.status === filters.status) &&
        (!filters?.buildingId || item.buildingId === filters.buildingId) &&
        (!filters?.floorId || item.floorId === filters.floorId)
      ));
    },
    getStaff: () => clone(staff),
    getTasks: filters => {
      const values = [...tasks.values()];
      return clone(values.filter(item =>
        (!filters?.status || item.status === filters.status) &&
        (!filters?.patientId || item.patientId === filters.patientId) &&
        (!filters?.departmentId || item.departmentId === filters.departmentId)
      ));
    },
    getEvents: (limit = 250) => clone(eventLog.slice(-Math.max(1, Math.min(1000, limit)))),
    getDataset: () => clone({ seed: dataset.seed, classification: dataset.classification })
  };
}
